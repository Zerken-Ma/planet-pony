"""PathPony 门户私有 API（契约 §4）：/internal/v1。

只允许回环调用，鉴权由 BFF 注入的 X-TK-Portal-Secret 承担；浏览器永远不直连本端口。
所有返回均为契约字段裸对象，不暴露本机绝对路径、网关 Key 或上游日志原文。
"""
from __future__ import annotations

import hashlib
import json
import re
import secrets
import threading
import time
from pathlib import Path

MAX_UPLOAD_BYTES = 256 * 1024 * 1024
MAX_UPLOAD_BODY = 260 * 1024 * 1024
_UPLOAD_TTL = 24 * 3600
_JOB_LIMIT = 64
_VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm"}
_DOUYIN_HOSTS = ("douyin.com", "iesdouyin.com")


class PortalError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _iso(ts: float | None) -> str | None:
    if ts is None:
        return None
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))


def _safe_name(raw: str) -> str:
    name = Path(str(raw or "").replace("\\", "/")).name
    name = re.sub(r"[^A-Za-z0-9._-]", "_", name).lstrip(".")[:120]
    if not name or Path(name).suffix.casefold() not in _VIDEO_EXT:
        raise PortalError(415, "unsupported_media", "只接受常见视频文件")
    return name


class PortalJob:
    def __init__(self, job_id: str, owner: str, source: dict, lang: str) -> None:
        self.id = job_id
        self.owner = owner
        self.source = source
        self.lang = lang
        self.state = "queued"
        self.stage = "queued"
        self.progress: float | None = 0.0
        self.analysis: dict | None = None
        self.copy_pool: dict | None = None
        self.artifact: dict | None = None
        self.error: dict | None = None
        self.updated = time.time()
        self.lock = threading.RLock()
        self.generating = False
        self.translating: set[str] = set()

    def public(self) -> dict:
        with self.lock:
            return {"jobId": self.id, "state": self.state, "stage": self.stage,
                    "progress": self.progress, "updatedAt": _iso(self.updated),
                    "analysis": dict(self.analysis) if self.analysis else None,
                    "copyPool": dict(self.copy_pool) if self.copy_pool else None,
                    "artifact": dict(self.artifact) if self.artifact else None,
                    "error": dict(self.error) if self.error else None}


class PortalService:
    def __init__(self, root: Path, out_dir: Path, copies, downloads, manager) -> None:
        self.root = Path(root)
        self.out_dir = Path(out_dir)
        self._copies = copies
        self._downloads = downloads
        self._manager = manager
        self._uploads: dict[str, dict] = {}
        self._jobs: dict[str, PortalJob] = {}
        self._lock = threading.RLock()
        self._uploads_dir = self.root / "web" / "data" / "uploads"
        self._uploads_dir.mkdir(parents=True, exist_ok=True)
        self.out_dir.mkdir(parents=True, exist_ok=True)
        self._artifact_paths: dict[str, str] = {}

    # ---------- health ----------
    def health(self) -> dict:
        from .copywriter import public_settings
        providers = public_settings()["providers"]
        return {"status": "ok", "version": "3.3.1",
                "visionModel": providers["gemini"]["model"],
                "writerModel": providers["deepseek"]["model"]}

    # ---------- uploads ----------
    def add_upload(self, path: Path, raw_name: str, owner: str) -> dict:
        name = _safe_name(raw_name)
        try:
            size = path.stat().st_size
        except OSError:
            raise PortalError(400, "upload_failed", "上传文件不可读") from None
        if size <= 0 or size > MAX_UPLOAD_BYTES:
            path.unlink(missing_ok=True)
            raise PortalError(413, "upload_too_large", "文件超过 256 MiB 上限")
        digest = hashlib.sha256()
        with path.open("rb") as file:
            for chunk in iter(lambda: file.read(1 << 20), b""):
                digest.update(chunk)
        final = self._uploads_dir / f"{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(6)}-{name}"
        try:
            path.replace(final)
        except OSError:
            raise PortalError(500, "upload_failed", "上传落盘失败") from None
        upload_id = "u_" + secrets.token_hex(16)
        expires = time.time() + _UPLOAD_TTL
        with self._lock:
            self._uploads[upload_id] = {"id": upload_id, "path": final, "name": name,
                                        "bytes": size, "sha256": digest.hexdigest(),
                                        "expires": expires, "owner": owner}
            self._gc_locked()
        return {"uploadId": upload_id, "name": name, "bytes": size,
                "sha256": digest.hexdigest(), "expiresAt": _iso(expires)}

    def _upload(self, upload_id: object, owner: str) -> dict:
        with self._lock:
            rec = self._uploads.get(str(upload_id or ""))
        if not rec or rec["expires"] < time.time() or not rec["path"].is_file():
            raise PortalError(404, "upload_not_found", "上传文件不存在或已过期")
        if rec["owner"] and owner and rec["owner"] != owner:
            raise PortalError(404, "upload_not_found", "上传文件不存在或已过期")
        return rec

    # ---------- jobs ----------
    def submit(self, payload: dict, owner: str) -> dict:
        if not isinstance(payload, dict):
            raise PortalError(400, "invalid_request", "请求体必须是 JSON 对象")
        source = payload.get("source")
        if not isinstance(source, dict):
            raise PortalError(400, "invalid_source", "source 无效")
        lang = payload.get("lang") or "en"
        if lang not in ("en", "zh"):
            raise PortalError(400, "invalid_lang", "lang 只支持 en/zh")
        kind = source.get("type")
        if kind == "upload":
            rec = self._upload(source.get("uploadId"), owner)
            job_source = {"type": "upload", "path": rec["path"], "name": rec["name"]}
        elif kind == "douyin":
            url = source.get("url")
            if not self._douyin_url(url):
                raise PortalError(400, "invalid_source", "只接受抖音视频分享链接")
            job_source = {"type": "douyin", "url": url}
        else:
            raise PortalError(400, "invalid_source", "source.type 只支持 upload/douyin")
        job_id = "j_" + secrets.token_hex(16)
        job = PortalJob(job_id, owner, job_source, lang)
        with self._lock:
            self._jobs[job_id] = job
            self._gc_locked()
        threading.Thread(target=self._run, args=(job,), daemon=True,
                         name=f"portal-{job_id[:8]}").start()
        return job.public()

    def job(self, job_id: str, owner: str) -> dict:
        return self._lookup(job_id, owner).public()

    def next_copy(self, job_id: str, owner: str) -> dict:
        job = self._lookup(job_id, owner)
        with job.lock:
            if job.state != "succeeded" or not job.copy_pool:
                raise PortalError(409, "job_not_ready", "任务尚未就绪")
            if job.generating:
                raise PortalError(409, "copy_in_progress", "换批正在生成，请稍后读取")
            job.generating = True
            job.copy_pool = {**job.copy_pool, "state": "loading"}
            job.updated = time.time()
        threading.Thread(target=self._regenerate, args=(job,), daemon=True,
                         name=f"portal-next-{job_id[:8]}").start()
        return job.public()

    def translate_copy(self, job_id: str, target: object, owner: str,
                       gateway_key: str = "") -> dict:
        """对已完成任务的多语译文：1 次调用覆盖 5 条正文；失败只标该语言，不动英文。"""
        from . import copywriter
        if not isinstance(target, str) or target not in copywriter.TRANSLATION_LANGUAGES:
            raise PortalError(400, "invalid_target", "target 只支持已启用的译文语言")
        job = self._lookup(job_id, owner)
        with job.lock:
            if job.state != "succeeded" or not job.copy_pool:
                raise PortalError(409, "job_not_ready", "任务尚未就绪")
            pool = job.copy_pool
            if pool.get("state") != "ready":
                raise PortalError(409, "copy_in_progress", "文案仍在生成，请稍后读取")
            variants = [dict(item) for item in (pool.get("variants") or [])]
            if len(variants) != 5:
                raise PortalError(502, "copy_pool_incomplete", "文案池未返回 5 条")
            revision = copywriter.copy_revision(variants)
            if pool.get("revision") != revision:
                pool = {**pool, "revision": revision, "translations": {}}
                job.copy_pool = pool
            ready = all(
                isinstance((item.get("translations") or {}).get(target), dict)
                and item["translations"][target].get("state") == "ready"
                and item["translations"][target].get("revision") == revision
                for item in variants)
            if ready:
                return job.public()
            if target in job.translating:
                raise PortalError(409, "translation_in_progress", "该语言译文正在生成，请稍后重试")
            job.translating.add(target)
            loading: list[dict] = []
            for item in variants:
                translations = dict(item.get("translations") or {})
                translations[target] = {"state": "loading", "revision": revision}
                loading.append({**item, "translations": translations})
            job.copy_pool = {**pool, "variants": loading}
            items = [{"caption": item["caption"], "tags": list(item.get("tags") or [])}
                     for item in variants]
            job.updated = time.time()
        try:
            result = copywriter.translate_variants(items, target,
                                                   gateway_key=gateway_key or None)
        except Exception:
            with job.lock:
                job.translating.discard(target)
                pool = job.copy_pool or {}
                current = pool.get("variants") or []
                if copywriter.copy_revision(current) == revision:
                    failed: list[dict] = []
                    for item in current:
                        translations = dict(item.get("translations") or {})
                        translations[target] = {
                            "state": "failed", "revision": revision,
                            "code": "translation_failed",
                            "message": "译文暂不可用，重试", "retryable": True}
                        failed.append({**item, "translations": translations})
                    job.copy_pool = {**pool, "variants": failed}
                job.updated = time.time()
            return job.public()
        with job.lock:
            job.translating.discard(target)
            pool = job.copy_pool or {}
            current = pool.get("variants") or []
            if pool.get("revision") != revision or copywriter.copy_revision(current) != revision:
                return job.public()
            translated: list[dict] = []
            for index, item in enumerate(current):
                translations = dict(item.get("translations") or {})
                translations[target] = {
                    "state": "ready", "revision": revision,
                    "caption": result["captions"][index],
                    "model": result.get("model"),
                    "cached": result.get("cached") is True}
                translated.append({**item, "translations": translations})
            job.copy_pool = {**pool, "variants": translated}
            job.updated = time.time()
        return job.public()

    def artifact(self, job_id: str, owner: str) -> tuple[Path, str]:
        job = self._lookup(job_id, owner)
        with job.lock:
            artifact = job.artifact
        if not artifact or not artifact.get("ready"):
            raise PortalError(409, "artifact_not_ready", "成品尚未产出")
        path = self._artifact_paths.get(job.id)
        if path is None or not Path(path).is_file():
            raise PortalError(404, "artifact_not_found", "成品不存在或已过期")
        return Path(path), str(artifact["name"])

    # ---------- internals ----------
    def _lookup(self, job_id: str, owner: str) -> PortalJob:
        with self._lock:
            job = self._jobs.get(str(job_id or ""))
        if not job or (job.owner and owner and job.owner != owner):
            raise PortalError(404, "job_not_found", "任务不存在")
        return job

    _artifact_paths: dict[str, str] = {}

    @staticmethod
    def _douyin_url(url: object) -> bool:
        if not isinstance(url, str) or len(url) > 2048:
            return False
        from urllib.parse import urlsplit
        try:
            parts = urlsplit(url.strip())
        except ValueError:
            return False
        host = (parts.hostname or "").casefold()
        return (parts.scheme == "https" and not parts.username and not parts.password
                and any(host == item or host.endswith("." + item) for item in _DOUYIN_HOSTS))

    def _set(self, job: PortalJob, **fields) -> None:
        with job.lock:
            for key, value in fields.items():
                setattr(job, key, value)
            job.updated = time.time()

    def _fail(self, job: PortalJob, code: str, message: str) -> None:
        with job.lock:
            job.state = "failed"
            job.stage = "failed"
            job.error = {"code": code, "message": message}
            job.updated = time.time()

    def _run(self, job: PortalJob) -> None:
        try:
            self._set(job, state="running", stage="import", progress=5)
            path = Path(job.source["path"]) if job.source.get("path") else self._import_douyin(job)
            self._set(job, stage="process", progress=25)
            final = self._process(job, path)
            self._set(job, stage="analyze", progress=55)
            from .copywriter import public_settings
            providers = public_settings()["providers"]
            if not (providers["gemini"]["has_key"] and providers["deepseek"]["has_key"]):
                # 无模型凭据时明确标记“分析未开放”，不伪造摘要/文案/成品。
                raise PortalError(503, "analysis_not_enabled",
                                  "模型未配置，TK 分析未开放；上传与任务记录可用")
            response = self._copies.create(path=str(final), mode="video", lang=job.lang)
            snapshot = self._copies.snapshot(response["batch_id"])
            variants = [{"caption": item["caption"], "tags": list(item["tags"]), "lang": job.lang}
                        for item in snapshot["items"]]
            if len(variants) != 5:
                raise PortalError(502, "copy_pool_incomplete", "文案池未返回 5 条")
            model = providers["gemini"]["model"]
            mode = snapshot.get("mode") or "video"
            note = snapshot.get("note")
            revision = copywriter.copy_revision(variants)
            with job.lock:
                job.analysis = {"model": model, "mode": mode,
                                "summary": snapshot.get("summary") or {},
                                "fallbackReason": note if mode == "frames" else None}
                job.copy_pool = {"batchId": snapshot["batch_id"], "state": "ready",
                                 "revision": revision, "translations": {},
                                 "translationLanguages": list(copywriter.TRANSLATION_LANGUAGES),
                                 "variants": variants,
                                 "originalTranslation": snapshot.get("original")}
                job.stage = "copy"
                job.progress = 85
                job.updated = time.time()
            size = Path(final).stat().st_size
            with job.lock:
                job.artifact = {"ready": True, "name": Path(final).name, "bytes": size,
                                "downloadUrl": f"/internal/v1/jobs/{job.id}/download"}
                self._artifact_paths[job.id] = str(final)
                job.state = "succeeded"
                job.stage = "ready"
                job.progress = 100
                job.updated = time.time()
        except PortalError as exc:
            self._fail(job, exc.code, exc.message)
        except Exception as exc:  # 上游细节不外泄
            code = getattr(exc, "status", None)
            message = getattr(exc, "message", None)
            if code and message:
                self._fail(job, "copy_failed", str(message))
            else:
                self._fail(job, "internal_error", "任务处理失败，请重试或联系管理员")

    def _import_douyin(self, job: PortalJob) -> Path:
        try:
            submitted = self._downloads.submit([job.source["url"]], str(self.out_dir))
        except Exception as exc:  # DownloadError 等
            raise PortalError(409, "import_unavailable",
                              getattr(exc, "message", "链接导入不可用")) from None
        ids = submitted.get("ids") or ([submitted["id"]] if submitted.get("id") else [])
        if not ids:
            raise PortalError(502, "import_failed", "链接导入未启动")
        deadline = time.time() + 300
        while time.time() < deadline:
            detail = self._downloads.detail(ids[0])
            if detail.get("path"):
                return Path(detail["path"])
            if detail.get("error") or detail.get("status") in ("failed", "error", "cancelled"):
                raise PortalError(422, "import_failed", "链接下载失败")
            time.sleep(0.5)
        raise PortalError(504, "import_timeout", "链接下载超时")

    def _process(self, job: PortalJob, source: Path) -> Path:
        try:
            ids = self._manager.submit([str(source)], str(self.out_dir), "b", {})
        except Exception as exc:
            raise PortalError(422, "process_failed",
                              getattr(exc, "message", "视频处理失败")) from None
        if not ids:
            raise PortalError(500, "process_failed", "视频处理未启动")
        deadline = time.time() + 900
        while time.time() < deadline:
            info = self._manager.get(ids[0]).public()
            status = info.get("status")
            if status in ("done", "success", "finished"):
                if not info.get("out"):
                    raise PortalError(500, "process_failed", "处理完成但没有产物")
                return Path(info["out"])
            if status in ("failed", "error", "cancelled"):
                raise PortalError(422, "process_failed", str(info.get("error") or "视频处理失败"))
            time.sleep(0.7)
        raise PortalError(504, "process_timeout", "视频处理超时")

    def _regenerate(self, job: PortalJob) -> None:
        try:
            if not job.copy_pool:
                return
            snapshot = self._copies.snapshot(job.copy_pool["batchId"])
            writer = snapshot.get("writer")
            if not writer:
                raise PortalError(409, "copy_in_progress", "文案池状态异常")
            from .copywriter import regenerate_variants
            pid, item, lang = writer
            fresh = regenerate_variants(snapshot["summary"], pid, item, lang,
                                        snapshot.get("mode") or "video")
            variants = [{"caption": row["caption"], "tags": list(row["tags"]), "lang": lang}
                        for row in fresh]
            if len(variants) != 5:
                raise PortalError(502, "copy_pool_incomplete", "换批未返回 5 条")
            revision = copywriter.copy_revision(variants)
            with job.lock:
                job.copy_pool = {"batchId": snapshot["batch_id"], "state": "ready",
                                 "revision": revision, "translations": {},
                                 "translationLanguages": list(copywriter.TRANSLATION_LANGUAGES),
                                 "variants": variants,
                                 "originalTranslation": snapshot.get("original")}
                job.updated = time.time()
        except Exception:
            with job.lock:
                if job.copy_pool:
                    job.copy_pool = {**job.copy_pool, "state": "ready"}
                job.updated = time.time()
        finally:
            with job.lock:
                job.generating = False

    def _gc_locked(self) -> None:
        now = time.time()
        for key, rec in list(self._uploads.items()):
            if rec["expires"] < now:
                rec["path"].unlink(missing_ok=True)
                self._uploads.pop(key, None)
        if len(self._jobs) <= _JOB_LIMIT:
            return
        finished = [(job.updated, key) for key, job in self._jobs.items()
                    if job.state in ("succeeded", "failed")]
        for _, key in sorted(finished)[:len(self._jobs) - _JOB_LIMIT]:
            self._jobs.pop(key, None)
            self._artifact_paths.pop(key, None)
