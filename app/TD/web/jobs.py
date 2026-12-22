"""串行视频任务队列、ffmpeg 进度及取消。"""
from __future__ import annotations

import copy
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from video_light import find_ffmpeg, run_one

try:
    from .store import ACCOUNT_TO_MODE, normalize_profile
except ImportError:  # 直接以 web/ 为 sys.path 运行时
    from store import ACCOUNT_TO_MODE, normalize_profile  # type: ignore[no-redef]


def name_code_now() -> str:
    """本机当前时间的 10 位编码：YYMMDDHHMM。"""
    return datetime.now().strftime("%y%m%d%H%M")


def same_file(a: Path, b: Path) -> bool:
    try:
        return os.path.samefile(a, b)
    except OSError:
        return False


@dataclass
class Job:
    id: str
    src: str
    name: str
    account: str
    output_dir: str
    overrides: dict[str, Any] = field(default_factory=dict)
    # 2.2 起任务携带处理配置；account 仅保留给历史记录与重试。
    profile: dict[str, Any] = field(default_factory=dict)
    name_code: str | None = None
    status: str = "pending"
    stage: str = ""
    pct: float = 0.0
    eta_s: float | None = None
    out: str | None = None
    result: dict[str, Any] | None = None
    error: str | None = None
    elapsed_s: float = 0.0
    audio_gap_s: float | None = None
    created: float = field(default_factory=time.time)
    cancel_event: threading.Event = field(default_factory=threading.Event,
                                           repr=False)
    process: subprocess.Popen | None = field(default=None, repr=False)
    pid: int | None = field(default=None, repr=False)
    lock: threading.RLock = field(default_factory=threading.RLock, repr=False)

    def public(self) -> dict[str, Any]:
        with self.lock:
            return {
                "id": self.id, "src": self.src, "name": self.name,
                "status": self.status, "stage": self.stage,
                "pct": round(float(self.pct), 1), "eta_s": self.eta_s,
                "out": self.out, "result": copy.deepcopy(self.result),
                "error": self.error, "elapsed_s": round(self.elapsed_s, 1),
                "audio_gap_s": self.audio_gap_s,
            }


class JobManager:
    def __init__(self, root: Path, workers: int = 1) -> None:
        self.root = Path(root).resolve()
        self.workers = max(1, int(workers))
        self._jobs: list[Job] = []
        self._by_id: dict[str, Job] = {}
        self._queue: queue.Queue[Job | None] = queue.Queue()
        self._lock = threading.RLock()
        self._next = 1
        self.ff: str | None = None
        self.fp: str | None = None
        self._worker_threads = [threading.Thread(target=self._worker,
                                                  daemon=True,
                                                  name=f"tk-worker-{i}")
                                for i in range(self.workers)]
        for thread in self._worker_threads:
            thread.start()

    def _id(self) -> str:
        with self._lock:
            value = f"j_{self._next:04d}"
            self._next += 1
            return value

    def submit(self, files: list[str], output_dir: str, profile: dict[str, Any] | str | None = None,
               overrides: dict[str, Any] | None = None) -> list[str]:
        # 第三个参数按类型分流：dict = 2.2 的处理配置；str = 旧的账号 a|b|c。
        if isinstance(profile, dict):
            plan_profile = normalize_profile(profile)
        elif profile is not None and not isinstance(profile, str):
            raise ValueError("处理方式无效")
        else:
            legacy = str(profile or "b").strip().lower()
            if legacy not in ACCOUNT_TO_MODE:
                raise ValueError("处理方式无效")
            plan_profile = normalize_profile({"mode": ACCOUNT_TO_MODE[legacy]})
        sources: list[tuple[str, str]] = []
        for raw in files:
            src = Path(str(raw))
            try:
                src = src.expanduser()
                resolved = src.resolve(strict=True)
                if not resolved.is_file():
                    raise OSError
            except (OSError, RuntimeError, ValueError):
                raise ValueError(f"文件不存在：{src}") from None
            sources.append((str(resolved), src.name))

        if not sources:
            return []
        try:
            out = Path(output_dir).expanduser()
            out.mkdir(parents=True, exist_ok=True)
            out = out.resolve(strict=True)
            # 随机且排他创建；关闭后只删除本次创建的文件。
            with tempfile.NamedTemporaryFile(prefix=".pony-write-test-", dir=out):
                pass
        except (OSError, RuntimeError, ValueError):
            raise ValueError("输出目录不可写") from None

        with self._lock:
            jobs = [Job(self._id(), src, name, plan_profile["mode"], str(out),
                        dict(overrides or {}), dict(plan_profile), name_code_now())
                    for src, name in sources]
            self._jobs.extend(jobs)
            self._by_id.update((job.id, job) for job in jobs)
            for job in jobs:
                self._queue.put(job)
        return [job.id for job in jobs]

    def all_public(self) -> list[dict[str, Any]]:
        with self._lock:
            return [job.public() for job in self._jobs]

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return self._by_id.get(str(job_id))

    def busy(self) -> bool:
        with self._lock:
            return any(j.status == "running" for j in self._jobs)

    def queue_len(self) -> int:
        with self._lock:
            return sum(1 for j in self._jobs if j.status == "pending")

    def cancel(self, job_id: str) -> None:
        job = self.get(job_id)
        if job is None:
            raise ValueError("任务不存在")
        with job.lock:
            if job.status in {"done", "failed", "cancelled"}:
                raise ValueError("任务已结束")
            job.cancel_event.set()
            if job.status == "pending":
                job.status = "cancelled"
                job.stage = ""
                job.elapsed_s = 0.0
                return
            proc = job.process
            pid = job.pid
            # 先对 API 暴露终态；worker 随后等待 taskkill/管道收尾。
            job.status = "cancelled"
            job.stage = ""
            job.eta_s = None
        if proc is not None and proc.pid:
            self._kill_tree(proc.pid)
        elif pid:
            self._kill_tree(pid)

    @staticmethod
    def _kill_tree(pid: int) -> None:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)],
                           capture_output=True, check=False)
        else:
            try:
                os.kill(pid, 9)
            except OSError:
                pass

    def retry(self, job_id: str) -> Job:
        old = self.get(job_id)
        if old is None:
            raise ValueError("任务不存在")
        with old.lock:
            if old.status not in {"failed", "cancelled"}:
                raise ValueError("仅失败或已取消任务可重试")
            # 沿用原任务的处理配置与覆盖项，重试结果才与原任务一致。
            src, out, profile, overrides = (old.src, old.output_dir,
                                            dict(old.profile), dict(old.overrides))
        return self._submit_one(src, out, profile, overrides)

    def _submit_one(self, src: str, out: str, profile: dict[str, Any],
                    overrides: dict[str, Any]) -> Job:
        ids = self.submit([src], out, profile, overrides)
        return self.get(ids[0])  # type: ignore[return-value]

    def _worker(self) -> None:
        while True:
            job = self._queue.get()
            if job is None:
                self._queue.task_done()
                return
            try:
                self._run(job)
            except Exception as exc:  # 单任务异常不得崩服务
                with job.lock:
                    if job.status not in {"cancelled", "done"}:
                        job.status = "failed"
                        job.stage = ""
                        job.error = f"{type(exc).__name__}: {exc}"[:600]
                        job.elapsed_s = round(time.time() - job.created, 1)
            finally:
                self._queue.task_done()

    def _set_progress(self, job: Job, data: dict[str, Any]) -> None:
        with job.lock:
            if job.cancel_event.is_set():
                return
            if data.get("pid"):
                job.pid = int(data["pid"])
            job.stage = str(data.get("stage") or job.stage or "encode")
            job.pct = max(job.pct, min(100.0, float(data.get("pct", job.pct))))
            eta = data.get("eta_s")
            job.eta_s = round(float(eta), 1) if eta is not None else None
            job.elapsed_s = round(time.time() - job.created, 1)

    def _run(self, job: Job) -> None:
        with job.lock:
            if job.cancel_event.is_set() or job.status == "cancelled":
                return
            job.status = "running"
            job.stage = "encode"
        src = Path(job.src)
        out_dir = Path(job.output_dir)
        profile = normalize_profile(job.profile)
        if profile["mode"] == "none":
            # 「不做处理」：不生成第二条视频。out 指向源文件本身，供后续文案等环节使用。
            with job.lock:
                job.process = None
                job.elapsed_s = round(time.time() - job.created, 1)
                job.status = "cancelled" if job.cancel_event.is_set() else "done"
                job.stage, job.eta_s = "", None
                job.pct = 100.0
                job.out = str(src) if job.status == "done" else None
                job.result = None
            return
        if self.ff is None or self.fp is None:
            self.ff, self.fp = find_ffmpeg(None)

        def progress(data: dict[str, Any]) -> None:
            self._set_progress(job, data)
            # 取消可能恰好发生在 Popen 后、首次进度回调前；回调拿到 PID 后立即补杀。
            if job.cancel_event.is_set() and data.get("pid"):
                self._kill_tree(int(data["pid"]))
        try:
            rec = run_one(src,out_dir,profile,self.ff,self.fp,progress,job.cancel_event)
        except Exception:
            with job.lock:
                job.process = None
            raise
        with job.lock:
            job.process = None
            job.elapsed_s = round(time.time() - job.created, 1)
            if job.cancel_event.is_set():
                job.status = "cancelled"
                job.stage = ""
                job.eta_s = None
                return
            job.pct = 100.0
            job.stage = ""
            job.eta_s = None
            job.out = rec.get("output") if rec.get("ok") else None
            job.result = {"verdict": rec.get("verdict")}
            job.audio_gap_s = rec.get("audio_gap_s")
            if rec.get("ok"):
                job.status = "done"
            else:
                job.status = "failed"
                job.error = str(rec.get("error") or "处理失败")[:600]
        if job.status == "done":
            # 副本规则（契约 §3）：一键流程始终不复制；手动流程里源文件已在输出目录时
            # 它本身就是「原视频」，不再复制；源文件在别处时仍保留一份备份。
            if job.overrides.get("keep_original", True) and not same_file(src, out_dir / src.name):
                try:
                    original = out_dir / f"ORIGINAL_{src.name}"
                    if not original.exists():
                        shutil.copy2(src, original)
                except OSError:
                    # 改版已经成功；原版副本失败不应让任务重新失败。
                    pass
            self._save_history(job)

    @staticmethod
    def _save_history(job: Job) -> None:
        try:
            from .store import add_history
        except ImportError:
            from store import add_history
        result = job.result or {}
        add_history({
            "id": "h_" + uuid.uuid4().hex[:12], "ts": time.time(),
            "src": job.src, "out": job.out, "account": job.account,
            "phash": result.get("phash"), "audio": result.get("audio"),
            "verdict": result.get("verdict"), "elapsed_s": job.elapsed_s,
        })
