"""一键生成默认流程：导入授权素材→ 画面优化 → 抽帧生成英文推荐文案。

每条分享文本对应一个 flow，由单个 worker 串行执行；三个阶段分别复用现有的
下载队列、优化队列与文案生成函数，不重复实现任何业务逻辑。
"""
from __future__ import annotations

import re
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from video_light import find_ffmpeg, probe
from .fetcher import DownloadError, _shares
from .store import load_profile, normalize_profile

FLOW_LIMIT = 20
TERMINAL = frozenset({"done", "failed", "cancelled"})
_ID = re.compile(r"f_[0-9a-f]{32}")


class AutoFlowError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


@dataclass
class _Flow:
    id: str
    share: str
    profile: dict
    output_dir: Path
    status: str = "pending"
    stage: str = ""
    pct: float = 0.0
    message: str = "排队中"
    path: str | None = None
    out: str | None = None
    translation: dict | None = None
    local: bool = False
    video_only: bool = False
    models: dict = field(default_factory=dict)
    download_id: str | None = None
    job_id: str | None = None
    copy: dict | None = None
    # 3.2 文案池（与 copy 并存）：{batch_id,total,index,result,original,mode,replenishing}
    variants: dict | None = None
    # 建池失败回退单条时记录原因；正常为 None。
    variant_fallback: str | None = None
    error: str | None = None
    # 优化产物的视频信息，供前端素材列表显示；探测失败保持 0。
    duration: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 0.0
    created: float = field(default_factory=time.monotonic)
    stop: threading.Event = field(default_factory=threading.Event, repr=False)

    def public(self) -> dict:
        return {
            "id": self.id, "share": self.share, "status": self.status, "stage": self.stage,
            "pct": round(self.pct, 1), "message": self.message, "path": self.path,
            "out": self.out, "download_id": self.download_id, "job_id": self.job_id,
            "copy": self.copy, "variants": self.variants, "error": self.error,
            "variant_fallback": self.variant_fallback, "local": self.local, "video_only": self.video_only,
            "translation": self.translation, "models":self.models, "processing": self.profile.get("mode","balanced"),
            "duration": round(self.duration, 3), "width": self.width,
            "height": self.height, "fps": round(self.fps, 3),
            "elapsed_s": round(time.monotonic() - self.created, 1),
        }


class AutoFlowQueue:
    """进程内一键流程队列；单个惰性 worker 按提交顺序执行。"""

    def __init__(self, downloads, jobs, generate_copy, default_output: Path,
                 *, poll_interval: float = 0.25, variant_pool=None, archive=None) -> None:
        self._archive = archive
        self._downloads = downloads
        self._jobs = jobs
        self._generate_copy = generate_copy
        # 3.2：文案池队列。传入时一键流程直接建 5 条池（前端免二次生成）；为 None 时回退单条。
        self._variant_pool = variant_pool
        self._default_output = Path(default_output)
        self._poll = max(0.05, float(poll_interval))
        self._condition = threading.Condition()
        self._flows: dict[str, _Flow] = {}
        self._worker: threading.Thread | None = None

    # ---- 对外接口 -------------------------------------------------------
    def submit(self, share_urls: object, output_dir: object = "", *, local_paths=None, video_only=False) -> dict:
        if video_only and not local_paths:raise AutoFlowError('仅本机优化需要导入本地文件。')
        if local_paths:
            if share_urls or len(local_paths)>FLOW_LIMIT:
                raise AutoFlowError("本地文件和分享链接请分批提交", 400)
            shares = ["" for _ in local_paths]
        else:
            if not isinstance(share_urls, list) or not 1 <= len(share_urls) <= FLOW_LIMIT:
                raise AutoFlowError("请提交 1–20 条授权分享文本", 400)
            shares = []
            bad = {}
            for position, text in enumerate(share_urls,1):
                if not isinstance(text, str) or len(text)>16384 or len(list(_shares(text)))!=1:
                    bad[position] = f"第 {position} 行无效，每行限一条有效的授权分享链接。"
                    shares.append("")
                else:
                    shares.append(text.strip())
        # 2.2：不再接收 account，一律使用服务端已保存的处理配置（无保存则自然均衡）。
        from .copywriter import _load_settings
        current=_load_settings()
        if video_only and not local_paths:
            raise AutoFlowError("仅本机优化需要导入本地文件。",400)
        if not video_only and not current["providers"]["gemini"].get("connected"):
            raise AutoFlowError("请先在偏好设置中启用视觉模型。",409)
        profile = load_profile()
        dest = Path(str(output_dir or "")).expanduser() if output_dir else self._default_output
        if not dest.is_absolute():
            raise AutoFlowError("输出目录须为本机绝对路径", 400)
        try:
            dest.mkdir(parents=True, exist_ok=True)
            dest = dest.resolve(strict=True)
        except (OSError, RuntimeError, ValueError):
            raise AutoFlowError("输出目录不可写", 400) from None
        # 无 key 时直接拒绝，避免提交后才在下载阶段失败。
        if not local_paths and any(shares) and hasattr(self._downloads, "settings"):
            cfg = self._downloads.settings()
            if isinstance(cfg, dict) and cfg.get("has_key") is False:
                raise AutoFlowError("先到设置里填 TikHub API Key", 409)
        with self._condition:
            excess = len(self._flows) + len(shares) - FLOW_LIMIT
            if excess > 0:
                finished = [key for key, flow in self._flows.items() if flow.status in TERMINAL]
                if len(finished) < excess:
                    raise AutoFlowError("一键流程已满，请等当前流程结束后再试", 409)
                for key in finished[:excess]:
                    del self._flows[key]
            flows = [_Flow("f_" + uuid.uuid4().hex, share, dict(profile), dest) for share in shares]
            if not video_only:
                for flow in flows:
                    flow.models={"vision":current["providers"]["gemini"]["model"], "writer":current["providers"]["deepseek"]["model"],
                                 "translation":_load_settings("translation")["providers"]["deepseek"]["model"],"effort":"auto"}
            if local_paths:
                for flow, path in zip(flows, local_paths):
                    flow.path, flow.local, flow.video_only = path, True, video_only
            else:
                for position, error in bad.items():
                    flow = flows[position-1]
                    flow.status, flow.message, flow.error = "failed","链接无效",error
            self._flows.update((flow.id, flow) for flow in flows)
            if self._worker is None:
                worker = threading.Thread(target=self._run, daemon=True, name="tk-autoflow")
                worker.start()
                self._worker = worker
            self._condition.notify()
        return {"ok": True, "ids": [flow.id for flow in flows], "output_dir": str(dest)}

    def list(self) -> dict:
        with self._condition:
            newest = sorted(self._flows.values(), key=lambda f: f.created, reverse=True)
            return {"ok": True, "flows": [flow.public() for flow in newest[:FLOW_LIMIT]]}

    def detail(self, flow_id: object) -> dict:
        with self._condition:
            return {"ok": True, **self._lookup(flow_id).public()}

    def cancel(self, flow_id: object) -> dict:
        with self._condition:
            flow = self._lookup(flow_id)
            if flow.status in TERMINAL:
                return {"ok": True}
            flow.stop.set()
            if flow.status == "pending":
                flow.status = "cancelled"
                flow.stage, flow.message = "", "已取消"
            else:
                flow.message = "正在取消…"
            if flow.download_id is not None:
                self._downloads.cancel(flow.download_id)
            if flow.job_id is not None:
                try:
                    self._jobs.cancel(flow.job_id)
                except ValueError:
                    pass  # 优化任务已结束
        return {"ok": True}

    def _lookup(self, flow_id: object) -> _Flow:
        if not isinstance(flow_id, str) or not _ID.fullmatch(flow_id):
            raise AutoFlowError("流程 ID 无效", 400)
        flow = self._flows.get(flow_id)
        if flow is None:
            raise AutoFlowError("流程不存在或已过期", 404)
        return flow

    # ---- worker ---------------------------------------------------------
    def _next(self) -> _Flow | None:
        return next((f for f in self._flows.values() if f.status == "pending"), None)

    def _update(self, flow: _Flow, **fields) -> None:
        with self._condition:
            for key, value in fields.items():
                setattr(flow, key, value)

    def _run(self) -> None:
        while True:
            with self._condition:
                flow = self._condition.wait_for(self._next)
                flow.status, flow.stage, flow.message = "running", "download", "准备下载"
            try:
                if flow.local:
                    self._update(flow, stage="import",message="已导入本机文件")
                self._process(flow)
            except _Stopped:
                self._update(flow, status="cancelled", stage="", message="已取消")
            except (DownloadError, AutoFlowError) as exc:
                self._fail(flow, str(exc.message)[:600])
            except Exception as exc:  # 单条失败不得拖垮 worker
                self._fail(flow, f"流程失败：{type(exc).__name__}: {exc}"[:600])

            finally:
                if self._archive and (flow.out or flow.copy):
                    self._archive.put(flow)

    def _fail(self, flow: _Flow, message: str) -> None:
        with self._condition:
            if flow.status == "cancelled":
                return
            flow.status, flow.stage, flow.message, flow.error = "failed", "", "失败", message

    def _process(self, flow: _Flow) -> None:
        # 1) 下载：复用下载队列，轮询到终态。
        self._check_stop(flow)
        if not flow.local:
            submitted = self._downloads.submit([flow.share], str(flow.output_dir))
            flow.download_id = submitted["ids"][0]
            self._wait_download(flow)
        else:
            self._update(flow, pct=40.0, message="文件已导入")
        self._check_stop(flow)
        profile = normalize_profile(flow.profile)
        if flow.video_only:
            if profile["mode"] == "none":
                profile=normalize_profile({})
                self._update(flow,profile=profile)
            self._dedup(flow,profile)
            self._check_stop(flow)
            self._update(flow,status="done",stage="",pct=100.0,message="本机优化完成")
            return
        if profile["mode"] == "none":
            # 不做处理：只保留原视频，文案直接对原视频生成。
            self._update(flow, out=flow.path, pct=80.0, message="已设为不做处理，保留原视频")
            self._update(flow, **self._video_info(flow.path))
            self._copy(flow, flow.path)
        else:
            # 2/3) 文案只依赖视频内容与分享元数据，与优化互不依赖：
            # 下载完成后先在原视频上并行生成，优化同时进行；页面阶段仍按
            # 下载→优化→文案展示，单条任务仍是串行队列，不改变对外顺序。
            box: dict = {}
            copy_thread = threading.Thread(
                target=self._copy_worker, args=(flow, flow.path, box),
                name="tk-auto-copy", daemon=True)
            copy_thread.start()
            self._dedup(flow, profile)
            self._check_stop(flow)
            self._update(flow, stage="copy", pct=80.0, message="生成文案中")
            copy_thread.join()
            self._check_stop(flow)
            if box.get("stopped"):
                raise _Stopped
            if box.get("error"):
                raise AutoFlowError(f"文案生成失败：{box['error']}"[:600], 502)
            self._update(flow, copy=box["copy"], variants=box.get("variants"))
        self._check_stop(flow)
        self._update(flow, stage="translation", pct=95.0, message="生成粤语对译")
        try:
            if flow.variants:
                tr = self._variant_pool.translate(flow.variants["batch_id"],"yue")
                idx = flow.variants["index"]
                if (tr.get("revision") != flow.variants.get("revision")
                        or tr.get("batch_id") != flow.variants.get("batch_id")):
                    raise ValueError
            else:
                from .copywriter import translate_variants
                tr = translate_variants([flow.copy["result"]], "yue")
                idx = 0
            if not tr.get("ok") or tr.get("target")!="yue" or not tr["captions"][idx].strip():
                raise ValueError
            translation = {"state":"ready", "target":"yue","index":idx,
                           "revision":tr.get("revision"),"caption":tr["captions"][idx]}
        except Exception:
            translation = {"state":"failed","target":"yue"}
        self._check_stop(flow)
        self._update(flow, translation=translation,status="done", stage="", pct=100.0,
                     message="完成" if translation["state"]=="ready" else "成品已生成，译文可重试")

    def _wait_download(self, flow: _Flow) -> None:
        download_id = flow.download_id
        while True:
            self._check_stop(flow)
            info = self._downloads.detail(download_id)
            status = info.get("status")
            if status == "done":
                self._update(flow, path=info.get("path"), pct=40.0, message="下载完成")
                return
            if status in ("failed", "cancelled"):
                raise DownloadError(info.get("error") or "下载未完成", 502)
            pct = 40.0 * min(1.0, max(0.0, float(info.get("pct") or 0.0)) / 100.0)
            state = "解析中" if status == "resolving" else "下载中"
            self._update(flow, pct=pct,
                         message=f"{state} {int(info.get('pct') or 0)}%" if status != "resolving" else state)
            time.sleep(self._poll)

    def _dedup(self, flow: _Flow, profile: dict) -> None:
        self._check_stop(flow)
        self._update(flow, stage="dedup", message="画面优化中")
        ids = self._jobs.submit([flow.path], str(flow.output_dir), profile,
                                {"keep_original": False})
        flow.job_id = ids[0]
        while True:
            self._check_stop(flow)
            job = self._jobs.get(flow.job_id)
            if job is None:
                raise AutoFlowError("优化任务不存在", 500)
            public = job.public()
            if public["status"] == "done":
                self._update(flow, out=public.get("out"), pct=80.0, message="优化完成")
                self._update(flow, **self._video_info(public.get("out")))
                return
            if public["status"] in ("failed", "cancelled"):
                raise AutoFlowError(public.get("error") or "画面优化未完成", 500)
            self._update(flow, pct=40.0 + 40.0 * min(1.0, float(public.get("pct") or 0.0)) / 100.0)
            time.sleep(self._poll)

    def _video_info(self, out: object) -> dict:
        """探测优化产物的时长/分辨率/帧率；复用 JobManager 已找到的 ffprobe。"""
        info = {"duration": 0.0, "width": 0, "height": 0, "fps": 0.0}
        if not isinstance(out, str) or not out:
            return info
        try:
            ffprobe = getattr(self._jobs, "fp", None)
            if not ffprobe:
                _, ffprobe = find_ffmpeg(None)
                if hasattr(self._jobs, "fp"):
                    self._jobs.fp = ffprobe
            media = probe(ffprobe, Path(out))
        except Exception:
            return info  # 探测失败不影响流程，字段保持 0
        return {"duration": float(media.duration), "width": int(media.width),
                "height": int(media.height), "fps": float(media.fps)}

    def _copy_worker(self, flow: _Flow, path: str, box: dict) -> None:
        try:
            box["copy"], box["variants"] = self._copy_or_variants(flow, path)
        except _Stopped:
            box["stopped"] = True
        except Exception as exc:
            box["error"] = (getattr(exc, "message", None) or str(exc) or
                            type(exc).__name__)[:600]

    def _copy_or_variants(self, flow: _Flow, path: str) -> tuple[dict, dict | None]:
        """优先建 5 条文案池；池创建失败则回退到现有单条生成，流程不失败。

        返回 (copy, variants)：copy 始终是「首条」，兼容旧前端；variants 是建池返回的
        完整结构（含 batch_id，供 /api/copy/variants/next 继续取），回退时为 None。
        """
        self._check_stop(flow)
        pool = self._variant_pool
        if pool is not None:
            try:
                created = pool.create(path, mode="video", lang="en")
                result = created.get("result")
                if isinstance(result, dict) and result.get("caption"):
                    self._check_stop(flow)
                    copy = {"result": result, "original": created.get("original"),
                            "mode": created.get("mode", "frames"), "note":created.get("note"), "cached": False}
                    return copy, created
                raise AutoFlowError("文案池未返回首条", 502)
            except _Stopped:
                raise
            except Exception as exc:
                # 建池失败只影响「池」，不能让整条流程失败：回退单条并记下原因。
                message = (getattr(exc, "message", None) or str(exc) or type(exc).__name__)[:300]
                self._update(flow, variant_fallback=f"文案池创建失败，已回退单条生成：{message}")
        return self._copy_payload(flow, path), None

    def _copy(self, flow: _Flow, path: str) -> None:
        self._check_stop(flow)
        self._update(flow, stage="copy", pct=80.0, message="生成文案中")
        copy, variants = self._copy_or_variants(flow, path)
        self._update(flow, copy=copy, variants=variants)

    def _copy_payload(self, flow: _Flow, path: str) -> dict:
        self._check_stop(flow)
        try:
            response = self._generate_copy(path, mode="video", lang="en")
            result = response.get("result")
            original = response.get("original")
            if not original and not flow.local:
                # 原文案翻译是可选步骤，单次失败会被静默吞掉；等 1 秒后重调一次，
                # 第二次命中文案缓存，只补算原文。仍拿不到则保持 original=None。
                if flow.stop.wait(1.0):
                    raise _Stopped
                retry = self._generate_copy(path, mode="video", lang="en")
                original = retry.get("original")
        except _Stopped:
            raise
        except Exception as exc:
            message = getattr(exc, "message", None) or str(exc) or type(exc).__name__
            raise AutoFlowError(f"文案生成失败：{message}"[:600], 502) from None
        if not isinstance(result, dict) or not result.get("caption"):
            raise AutoFlowError("文案生成失败：模型未返回有效文案", 502)
        # 文案阶段收到取消：模型请求已无法中断，跑完后按取消收尾，不算完成。
        self._check_stop(flow)
        return {"result": result, "original": original,
                "mode": response.get("mode", "frames"),
                "cached": response.get("cached") is True}

    def _check_stop(self, flow: _Flow) -> None:
        if flow.stop.is_set():
            raise _Stopped


class _Stopped(Exception):
    pass
