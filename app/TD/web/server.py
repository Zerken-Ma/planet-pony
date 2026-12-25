"""PlanetPony local web server (stdlib only)."""
from __future__ import annotations

import json
import mimetypes
import os
import re
import secrets
import socket
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from .store import MEMBER_ID, WORK_ROOT as ROOT, APP_ROOT
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from video_light import find_ffmpeg, probe  # noqa: E402
from .dialogs import pick_folder  # noqa: E402
from .jobs import JobManager  # noqa: E402
from .store import list_history, load_ui, save_ui  # noqa: E402
from .store import load_profile, save_profile  # noqa: E402
from .copywriter import (CopyBatchQueue, CopyError, VariantPoolQueue, generate_copy,
                             public_settings, rewrite_copy, test_provider)  # noqa: E402
from .fetcher import DownloadError, DownloadQueue  # noqa: E402
from .autoflow import AutoFlowError, AutoFlowQueue  # noqa: E402
from .portal import (MAX_UPLOAD_BODY, MAX_UPLOAD_BYTES, PortalError,  # noqa: E402
                        PortalService)

HOST = "127.0.0.1"
DEFAULT_PORT = 8765
try:  # 3.3：端口可用环境变量固定，便于隔离测试与运维托管
    DEFAULT_PORT = int((os.environ.get("TK_DEDUP_PORT") or "8765").strip())
except (TypeError, ValueError):
    DEFAULT_PORT = 8765
STATIC_DIR = Path(__file__).resolve().parent / "static"
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm"}
_manager = JobManager(ROOT, workers=1)
_copy_batches = CopyBatchQueue()
_copy_variants = VariantPoolQueue()
_downloads = DownloadQueue()
from .localflow import upload_paths
from .archive import Archive
from . import ark_api
from .copywriter import translate_variants
_ark_archive = Archive(ROOT / "web"/ "data" / "history.ark")
_autoflows = AutoFlowQueue(_downloads, _manager, generate_copy, ROOT / "out",
                           variant_pool=_copy_variants,archive=_ark_archive)
_portal = PortalService(ROOT, ROOT / "out", _copy_variants, _downloads, _manager)
_ui = load_ui()
_port = DEFAULT_PORT
_API_TOKEN = secrets.token_urlsafe(24)
_MAX_BODY_BYTES = 1024 * 1024
_BODY_READ_TIMEOUT = 5.0  # 整个请求正文的读取时限（秒）

# ---- 3.3：受控反代与浏览器上传/下载 ----
VERSION = "3.3.1"
APP_BASE_PATH = os.environ.get("TK_DEDUP_BASE_PATH", "").strip().strip("/")
APP_BASE_PATH = "/" + APP_BASE_PATH if APP_BASE_PATH else ""
# 只有配置了这个共享密钥才会进入门户模式；默认单机模式行为完全不变。
# 契约 §4：唯一请求头 X-TK-Portal-Secret，BFF 注入并剥离外来同名头。
PORTAL_SECRET = os.environ.get("TK_DEDUP_PORTAL_SECRET", "").strip()
# 门户模式下本进程只做子服务：除 /internal/v1 外一律 404，不下发页面、api-token 或旧 /api。
PORTAL_ONLY = bool(PORTAL_SECRET)
# 默认仍禁止被 iframe 嵌套；接入门户时由运维显式放开到门户来源。
FRAME_ANCESTORS = os.environ.get("TK_DEDUP_FRAME_ANCESTORS", "").strip()
UPLOAD_DIR = ROOT / "web" / "data" / "uploads"
_MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024
_UPLOAD_READ_TIMEOUT = 600.0
_FILE_ROOTS = (UPLOAD_DIR, ROOT / "out")


def _json_bytes(value: dict) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _natural_key(value: str):
    return [int(part) if part.isdigit() else part.casefold()
            for part in re.split(r"(\d+)", value)]


def _error(message: str) -> dict:
    return {"ok": False, "error": str(message).replace(_API_TOKEN, "[已隐藏]")[:600]}


class _BodyTooLarge(Exception):
    pass


def _body(handler: BaseHTTPRequestHandler, *, limit: int = _MAX_BODY_BYTES) -> dict:
    lengths = handler.headers.get_all("Content-Length", [])
    if len(lengths) != 1 or handler.headers.get_all("Transfer-Encoding"):
        raise ValueError("请求正文长度无效")
    length_text = lengths[0].strip()
    if not re.fullmatch(r"[0-9]+", length_text):
        raise ValueError("请求正文长度无效")
    length_text = length_text.lstrip("0") or "0"
    if len(length_text) > len(str(limit)) or int(length_text) > limit:
        raise _BodyTooLarge
    length = int(length_text)
    clock = time.monotonic
    deadline = clock() + _BODY_READ_TIMEOUT
    raw = bytearray()
    old_timeout = handler.connection.gettimeout()
    try:
        while len(raw) < length:
            remaining = deadline - clock()
            if remaining <= 0:
                raise TimeoutError
            handler.connection.settimeout(remaining)
            # read1 最多等待一次底层读取；逐段重设剩余时间，慢速分段也不能延长时限。
            part = handler.rfile.read1(length - len(raw))
            if not part:
                raise ValueError("请求正文不完整")
            raw.extend(part)
    except TimeoutError:
        raise ValueError("读取请求正文超时") from None
    finally:
        handler.connection.settimeout(old_timeout)
    try:
        value = json.loads(raw.decode("utf-8") or "{}")
        if not isinstance(value, dict):
            raise ValueError
        return value
    except (ValueError, RecursionError):
        raise ValueError("请求 JSON 无效") from None


def _declared_length(handler: BaseHTTPRequestHandler, limit: int) -> int:
    """取并校验 Content-Length；上传只接受定长正文。"""
    values = handler.headers.get_all("Content-Length", [])
    if len(values) != 1 or handler.headers.get_all("Transfer-Encoding"):
        raise ValueError("请求正文长度无效")
    text = values[0].strip()
    if not re.fullmatch(r"[0-9]+", text):
        raise ValueError("请求正文长度无效")
    length = int(text)
    if length <= 0:
        raise ValueError("请求正文为空")
    if length > limit:
        raise _BodyTooLarge
    return length


def _safe_upload_name(raw: str) -> str:
    """把浏览器传来的文件名收敛成安全的本地名，只放行视频扩展名。"""
    name = Path(str(raw or "").replace("\\", "/")).name
    suffix = Path(name).suffix
    if not suffix or suffix.casefold() not in VIDEO_EXT:
        raise ValueError("只接受视频文件：" + " ".join(sorted(VIDEO_EXT)))
    # Preserve names across imports, including Chinese. Never accept directory components.
    stem = re.sub(r"[^\w.-]", "_", Path(name).stem).strip(".")
    stem = stem.encode("utf8")[:110].decode("utf8", "ignore").rstrip(".")
    return (stem or "video") + suffix


def _new_upload_path(name: str) -> Path:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    return UPLOAD_DIR / f"{stamp}-{secrets.token_hex(4)}-{name}"


def _stream_body(handler: BaseHTTPRequestHandler, dest: Path, length: int) -> int:
    """把定长请求体流式落盘，避免大文件进内存。"""
    total = 0
    old_timeout = handler.connection.gettimeout()
    handler.connection.settimeout(_UPLOAD_READ_TIMEOUT)
    try:
        with dest.open("wb") as out:
            left = length
            while left:
                chunk = handler.rfile.read(min(1 << 20, left))
                if not chunk:
                    raise ValueError("上传中断，请重试")
                out.write(chunk)
                total += len(chunk)
                left -= len(chunk)
    finally:
        handler.connection.settimeout(old_timeout)
    return total


def _stream_multipart(handler: BaseHTTPRequestHandler, dest: Path, length: int) -> str:
    """从 multipart/form-data 里流式取出第一个文件段，返回原始文件名。"""
    types = handler.headers.get_all("Content-Type", [])
    match = re.search(r'boundary=(?:"([^"]{1,70})"|([A-Za-z0-9._+-]{1,70}))',
                      types[0]) if len(types) == 1 else None
    if match is None:
        raise ValueError("上传格式无效（缺少 boundary）")
    boundary = (match.group(1) or match.group(2)).encode("ascii")
    dashes = b"--" + boundary
    delimiter = b"\r\n" + dashes
    left = length
    buffer = bytearray()
    old_timeout = handler.connection.gettimeout()
    handler.connection.settimeout(_UPLOAD_READ_TIMEOUT)

    def fill() -> None:
        nonlocal left
        chunk = handler.rfile.read(min(1 << 18, left))
        if not chunk:
            raise ValueError("上传中断，请重试")
        left -= len(chunk)
        buffer.extend(chunk)

    try:
        while dashes not in buffer:
            if left <= 0:
                raise ValueError("上传格式无效（缺少起始分隔）")
            fill()
        del buffer[:buffer.find(dashes) + len(dashes)]
        while b"\r\n\r\n" not in buffer:
            if left <= 0:
                raise ValueError("上传格式无效（缺少分段头）")
            fill()
        head_end = buffer.find(b"\r\n\r\n") + 4
        head = bytes(buffer[:head_end])
        del buffer[:head_end]
        named = re.search(br'filename="([^"\r\n]{1,200})"', head, re.IGNORECASE)
        if named is None:
            raise ValueError("上传格式无效（缺少文件名）")
        if b'name="file"' not in head:
            raise ValueError("上传格式无效（缺少 file 字段）")
        name = named.group(1).decode("utf-8", "replace")
        keep = len(delimiter) - 1
        with dest.open("wb") as out:
            while True:
                found = buffer.find(delimiter)
                if found >= 0:
                    out.write(bytes(buffer[:found]))
                    break
                if len(buffer) > keep:
                    cut = len(buffer) - keep
                    out.write(bytes(buffer[:cut]))
                    del buffer[:cut]
                if left <= 0:
                    raise ValueError("上传格式无效（缺少结束分隔）")
                fill()
    finally:
        handler.connection.settimeout(old_timeout)
    return name


def _file_info(path: Path, ffprobe: str) -> dict:
    result = {
        "path": str(path.resolve()), "name": path.name,
        "size": int(path.stat().st_size), "duration": 0.0,
        "width": 0, "height": 0, "fps": 0.0,
    }
    try:
        info = probe(ffprobe, path)
        result.update(duration=round(float(info.duration), 3),
                      width=int(info.width), height=int(info.height),
                      fps=round(float(info.fps), 3))
    except Exception:
        pass
    return result


def scan_directory(directory: str, recursive: bool) -> list[dict]:
    folder = Path(str(directory)).expanduser()
    if not folder.is_dir():
        raise ValueError("目录不存在")
    try:
        paths = folder.rglob("*") if bool(recursive) else folder.glob("*")
        files = sorted((p for p in paths if p.is_file()
                        and p.suffix.casefold() in VIDEO_EXT),
                       key=lambda p: _natural_key(p.name))
        ffprobe = _manager.fp
        if ffprobe is None:
            _, ffprobe = find_ffmpeg(None)
            _manager.fp = ffprobe
        return [_file_info(path, ffprobe) for path in files]
    except ValueError:
        raise
    except Exception as exc:
        raise RuntimeError(f"扫描失败：{exc}") from exc


def _model_summary() -> dict:
    """当前生效的模型名（不含 key），供页面与健康检查展示。"""
    try:
        return {pid: item["model"] for pid, item in public_settings()["providers"].items()}
    except Exception:
        return {}


def output_folder():
    return str(_ui.get("last_output") or ROOT / "out")

def remember_output(folder):
    target = Path(folder).resolve(strict=True)
    if not target.is_dir() or str(target).startswith(chr(92)*2):
        raise ValueError("请选择本机文件夹。")
    if target.is_relative_to(APP_ROOT.resolve()) and not target.is_relative_to((ROOT/"out").resolve()):
        raise ValueError("请避开程序及成员数据目录，选择自己的导出文件夹。")
    save_ui(last_output=str(target))
    _ui.update(last_output=str(target))
    return str(target)

def own_video(raw):
    # Never allow a whole external directory as a media root.
    if not isinstance(raw,str) or not raw or raw.replace('/',chr(92)).startswith(chr(92)*2) or not Path(raw).is_absolute():
        return False
    candidate = Path(raw).resolve()
    if candidate.suffix.lower() not in VIDEO_EXT or not candidate.is_file():
        return False
    if any(candidate.is_relative_to(r.resolve()) for r in _FILE_ROOTS):
        return True
    if candidate.is_relative_to(APP_ROOT.resolve()) or candidate!=Path(raw):
        return False
    jobs = _autoflows.list()["flows"] + _ark_archive.read()["flows"]
    if any(raw in (j.get("out"),j.get("path")) for j in jobs):
        return True
    if any(raw==j.get("out") for j in _manager.all_public()+list_history(500)):
        return True
    return any(j.get("path")==raw and j.get("status")=="done" for j in _downloads.list()["jobs"])

def _state() -> dict:
    ff = _manager.ff
    if ff is None:
        try:
            ff, _ = find_ffmpeg(None)
            _manager.ff = ff
        except Exception:
            ff = ""
    defaults = {
        "account": str(_ui.get("account") or "b").lower(),
        "crf": 18,
        "bgm": False, "recursive": bool(_ui.get("recursive", False)),
    }
    return {
        "ok": True, "ffmpeg": ff, "python": sys.version.split()[0],
        "version": VERSION, "models": _model_summary(),
        "host": HOST, "port": _port, "workers": _manager.workers,
        "busy": _manager.busy(), "queue_len": _manager.queue_len(),
        "defaults": defaults,
        "last_input": str(_ui.get("last_input") or ""),
        "last_output": str(_ui.get("last_output") or ROOT / "out"),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "PlanetPony/3.3.1"
    timeout = _BODY_READ_TIMEOUT  # 在解析请求头前，也限制套接字空闲读取时间。

    def log_message(self, fmt: str, *args) -> None:
        return

    def parse_request(self) -> bool:
        if not super().parse_request():
            return False
        if APP_BASE_PATH:
            prefix = APP_BASE_PATH
            if self.path in (prefix, prefix + "/"):
                self.path = "/"
            elif self.path.startswith(prefix + "/") or self.path.startswith(prefix + "?"):
                self.path = self.path[len(prefix):]
            else:
                self._send(_error("请求地址无效"), 404)
                return False
        try:
            self._request_url = urlparse(self.path)
        except ValueError:
            self._send(_error("请求地址无效"), 400)
            return False
        if self._request_url.scheme or self._request_url.netloc:
            self._send(_error("请求地址无效"), 400)
            return False
        if PORTAL_ONLY and not self._request_url.path.startswith("/internal/v1/"):
            # 门户子服务不对外提供任何页面或独立版接口，避免误把本机令牌/旧路由暴露给统一应用。
            self._send(_error("接口不存在"), 404)
            return False
        if self._request_url.path.startswith("/api/"):
            return self._check_api()
        if self._request_url.path.startswith("/internal/v1/"):
            return self._check_portal()
        return True

    def end_headers(self) -> None:
        if getattr(self,'manual_frame',False):
            self.send_header("X-Frame-Options","SAMEORIGIN")
            self.send_header("Content-Security-Policy","frame-ancestors 'self'; default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'")
        elif FRAME_ANCESTORS:
            self.send_header("Content-Security-Policy", "frame-ancestors " + FRAME_ANCESTORS)
        else:
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        super().end_headers()

    def _check_portal(self) -> bool:
        """门户模式：只认 BFF 注入的 X-TK-Portal-Secret，恒时比对。"""
        if not PORTAL_SECRET:
            self._send(_error("门户接口未启用"), 404)
            return False
        values = self.headers.get_all("X-TK-Portal-Secret", [])
        if (len(values) != 1 or
                not secrets.compare_digest(values[0].encode("utf-8"),
                                           PORTAL_SECRET.encode("utf-8"))):
            self._send(_error("门户密钥无效"), 403)
            return False
        users = self.headers.get_all("X-TK-Portal-User", [])
        self._portal_user = users[0].strip()[:64] if len(users) == 1 else ""
        # 只给「懒翻译」转发单次个人 Key；不落盘、不写日志、不改变原任务通道。
        gateway_keys = self.headers.get_all("X-TK-Gateway-Key", [])
        key = gateway_keys[0].strip() if len(gateway_keys) == 1 else ""
        if key and (len(key) < 8 or len(key) > 4096 or
                    any(ord(ch) < 33 or ord(ch) == 127 for ch in key)):
            self._send(_error("临时模型 Key 格式无效"), 400)
            return False
        self._gateway_key = key
        types = self.headers.get_all("Content-Type", [])
        ctype = types[0].split(";", 1)[0].strip().lower() if len(types) == 1 else ""
        path = self._request_url.path
        if self.command == "POST":
            if path == "/internal/v1/uploads":
                if ctype != "multipart/form-data":
                    self._send(_error("上传请使用 multipart/form-data"), 415)
                    return False
            elif ctype != "application/json":
                self._send(_error("仅接受 application/json 请求"), 415)
                return False
        return True

    def _check_local_source(self) -> bool:
        port = self.server.server_address[1]
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        sites = self.headers.get_all("Sec-Fetch-Site", [])
        if (len(hosts) != 1 or hosts[0].lower() not in (f"{HOST}:{port}", f"localhost:{port}") or
                (origins and (len(origins) != 1 or origins[0].lower() != f"http://{hosts[0].lower()}")) or
                (sites and sites not in (["same-origin"], ["none"]))):
            self._send(_error("仅允许从本机页面访问"), 403)
            return False
        return True

    def _content_type_ok(self) -> bool:
        """请求体格式校验与鉴权解耦：反代调用也要守住上传/JSON 的格式边界。"""
        if self.command not in ("POST", "PUT"):
            return True
        types = self.headers.get_all("Content-Type", [])
        ctype = types[0].split(";", 1)[0].strip().lower() if len(types) == 1 else ""
        path = self._request_url.path
        if self.command == "PUT":
            if path != "/api/upload":
                self._send(_error("接口不存在"), 404)
                return False
            if ctype not in ("application/octet-stream", ""):
                self._send(_error("上传请使用 application/octet-stream"), 415)
                return False
            return True
        if path == "/api/upload":
            if ctype != "multipart/form-data":
                self._send(_error("上传请使用 multipart/form-data"), 415)
                return False
            return True
        if ctype != "application/json":
            self._send(_error("仅接受 application/json 请求"), 415)
            return False
        return True

    def _check_api(self) -> bool:
        if not self._content_type_ok():
            return False
        if not self._check_local_source():
            return False
        tokens = self.headers.get_all("X-Api-Token", [])
        if len(tokens) != 1 or not secrets.compare_digest(tokens[0].encode("utf-8"), _API_TOKEN.encode("ascii")):
            self._send(_error("请求令牌无效，请刷新页面后重试"), 403)
            return False
        return True

    def _send(self, value: dict, status: int = 200) -> None:
        data = _json_bytes(value)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _send_file(self, path: Path, *, inject_token: bool = False) -> None:
        try:
            data = path.read_bytes()
        except OSError:
            self._send(_error("文件不存在"), 404)
            return
        if inject_token:
            head = re.search(br"</head\s*>", data, re.IGNORECASE)
            if head is None:
                self._send(_error("主页模板缺少 head 标签"), 500)
                return
            meta = f'<meta name="api-token" content="{_API_TOKEN}">\n'.encode("ascii")
            if APP_BASE_PATH:
                meta += f'<meta name="app-base" content="{APP_BASE_PATH}">\n'.encode("ascii")
            data = data[:head.start()] + meta + data[head.start():]
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", f"{content_type}; charset=utf-8"
                         if content_type.startswith("text/") else content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store" if inject_token else "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _serve_file(self, path: Path, *, download: bool, filename: str | None = None) -> None:
        """带 Range 的文件下发（浏览器拖进度条 / 大视频都能用）。"""
        try:
            size = path.stat().st_size
        except OSError:
            self._send(_error("文件不存在"), 404)
            return
        start, end, partial = 0, size - 1, False
        ranges = self.headers.get_all("Range", [])
        if size and len(ranges) == 1:
            found = re.fullmatch(r"bytes=([0-9]*)-([0-9]*)", ranges[0].strip())
            if found and (found.group(1) or found.group(2)):
                if found.group(1):
                    start = int(found.group(1))
                    end = int(found.group(2)) if found.group(2) else size - 1
                else:
                    start = max(0, size - int(found.group(2)))
                end = min(end, size - 1)
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                partial = True
        length = end - start + 1 if size else 0
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.send_response(206 if partial else 200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        if partial:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if download:
            shown = filename or path.name
            ascii_name = re.sub(r"[^A-Za-z0-9._-]", "_", shown)[:80] or "download"
            self.send_header("Content-Disposition",
                             f"attachment; filename=\"{ascii_name}\"; "
                             f"filename*=UTF-8''{quote(shown)}")
        self.end_headers()
        if not size:
            return
        try:
            with path.open("rb") as file:
                file.seek(start)
                left = length
                while left:
                    chunk = file.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (OSError, ConnectionError):
            return

    def _file_api(self, query: str) -> None:
        params = parse_qs(query)
        raw = (params.get("path") or [""])[0].strip()
        if not raw:
            self._send(_error("缺少 path 参数"), 400)
            return
        target = Path(unquote(raw)).expanduser()
        if not target.is_absolute():
            target = ROOT / target
        try:
            resolved = target.resolve()
        except (OSError, RuntimeError):
            self._send(_error("文件不存在"), 404)
            return
        if not any(resolved.is_relative_to(root.resolve()) for root in _FILE_ROOTS):
            self._send(_error("只允许读取本工具的上传目录与 out 产出目录"), 403)
            return
        if not resolved.is_file():
            self._send(_error("文件不存在"), 404)
            return
        self._serve_file(resolved, download=(params.get("download") or ["0"])[0] == "1")

    def _put_upload(self) -> None:
        query = parse_qs(self._request_url.query)
        name = _safe_upload_name(unquote((query.get("name") or [""])[0]))
        length = _declared_length(self, _MAX_UPLOAD_BYTES)
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        tmp = UPLOAD_DIR / ("." + secrets.token_hex(8) + ".part")
        try:
            size = _stream_body(self, tmp, length)
            final = _new_upload_path(name)
            os.replace(tmp, final)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
        result={"ok":True,"path":str(final.resolve()),"name":name,"size":size}
        if query.get("inspect")==["1"]:
            fp=_manager.fp or find_ffmpeg(None)[1]
            result.update(_file_info(final,fp),name=name)
        self._send(result)

    def _post_upload(self) -> None:
        length = _declared_length(self, _MAX_UPLOAD_BYTES)
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        tmp = UPLOAD_DIR / ("." + secrets.token_hex(8) + ".part")
        try:
            raw_name = _stream_multipart(self, tmp, length)
            name = _safe_upload_name(raw_name)
            final = _new_upload_path(name)
            os.replace(tmp, final)
            size = final.stat().st_size
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
        self._send({"ok": True, "path": str(final.resolve()), "name": name, "size": size})

    def _portal_error(self, exc: PortalError) -> dict:
        return {"ok": False, "error": {"code": exc.code, "message": exc.message}}

    def _portal_get(self, path: str) -> None:
        try:
            if path == "/internal/v1/health":
                self._send(_portal.health())
                return
            prefix = "/internal/v1/jobs/"
            if path.startswith(prefix):
                rest = path[len(prefix):]
                if rest.endswith("/download"):
                    job_id = rest[:-len("/download")]
                    if not job_id or "/" in job_id:
                        self._send(_error("接口不存在"), 404)
                        return
                    target, name = _portal.artifact(job_id, self._portal_user)
                    self._serve_file(target, download=True, filename=name)
                    return
                if rest and "/" not in rest:
                    self._send(_portal.job(rest, self._portal_user))
                    return
        except PortalError as exc:
            self._send(self._portal_error(exc), exc.status)
            return
        self._send(_error("接口不存在"), 404)

    def _portal_post(self, path: str, payload: dict) -> None:
        try:
            if path == "/internal/v1/jobs":
                self._send(_portal.submit(payload, self._portal_user), 202)
                return
            found = re.fullmatch(r"/internal/v1/jobs/([^/]+)/copy/(next|translate)", path)
            if found:
                if found.group(2) == "next":
                    self._send(_portal.next_copy(found.group(1), self._portal_user), 202)
                else:
                    target = (payload or {}).get("target")
                    self._send(_portal.translate_copy(
                        found.group(1), target, self._portal_user,
                        getattr(self, "_gateway_key", "")), 200)
                return
        except PortalError as exc:
            self._send(self._portal_error(exc), exc.status)
            return
        self._send(_error("接口不存在"), 404)

    def _portal_upload(self) -> None:
        try:
            length = _declared_length(self, MAX_UPLOAD_BODY)
            UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
            tmp = UPLOAD_DIR / ("." + secrets.token_hex(8) + ".part")
            try:
                raw_name = _stream_multipart(self, tmp, length)
                self._send(_portal.add_upload(tmp, raw_name, self._portal_user), 201)
            except BaseException:
                tmp.unlink(missing_ok=True)
                raise
        except PortalError as exc:
            self._send(self._portal_error(exc), exc.status)
        except _BodyTooLarge:
            self._send(_error("上传超过 260 MiB 请求体上限"), 413)
        except ValueError as exc:
            self._send(_error(str(exc)), 400)
        except Exception:
            self._send(_error("上传失败，请稍后重试"), 500)

    def _copy_api(self, path: str, payload: dict | None = None) -> None:
        try:
            if path == "/api/copy/batch":
                result = (_copy_batches.list() if payload is None else _copy_batches.submit(
                    paths=payload.get("paths"), mode=payload.get("mode", "video"),
                    lang=payload.get("lang", "en"), provider=payload.get("provider"),
                ))
            elif payload is None and path.startswith("/api/copy/batch/"):
                batch_id = path.removeprefix("/api/copy/batch/")
                if not batch_id or "/" in batch_id:
                    raise CopyError("文案批次不存在或已过期", 404)
                result = _copy_batches.detail(batch_id)
            elif path == "/api/copy/batch/cancel":
                _copy_batches.cancel(payload.get("batch_id"))
                result = {"ok": True}
            # 3.2 文案池：子路径必须先于 /api/copy/variants 判断，避免被前缀匹配吃掉。
            elif path == "/api/copy/variants/next":
                result = _copy_variants.next(payload.get("batch_id"))
            elif path == "/api/copy/variants/clear":
                result = _copy_variants.clear(payload.get("batch_id"))
            elif path == "/api/copy/translate-one":
                caption = payload.get("caption")
                result = translate_variants([{"caption":caption}],payload.get("target"))
            elif path == "/api/copy/translate":
                result = _copy_variants.translate(payload.get("batch_id"),
                                                  payload.get("target"))
            elif path == "/api/copy/variants":
                result = _copy_variants.create(
                    path=payload.get("path", ""), mode=payload.get("mode", "frames"),
                    provider=payload.get("provider"), lang=payload.get("lang", "en"),
                )
            elif payload is None:
                result = public_settings()
            elif path == "/api/copy/settings":
                raise CopyError("请在PathPony个人设置中统一管理模型。",409)
            elif path == "/api/copy/test":
                result = test_provider(payload.get("id"))
            elif path == "/api/copy/rewrite":
                result = rewrite_copy(
                    path=payload.get("path", ""), mode=payload.get("mode", "frames"),
                    provider=payload.get("provider"), lang=payload.get("lang", "en"),
                )
            else:
                result = generate_copy(
                    path=payload.get("path", ""), mode=payload.get("mode", "video"),
                    provider=payload.get("provider"), lang=payload.get("lang", "en"),
                    force=payload.get("force", False),
                )
        except CopyError as exc:
            self._send(_error(exc.message), exc.status)
        except Exception:
            self._send(_error("文案服务内部错误，请检查本地设置和缓存目录"), 500)
        else:
            self._send(result)

    def _download_api(self, path: str, payload: dict | None = None) -> None:
        try:
            if path == "/api/download/settings":
                result = _downloads.settings(payload)
            elif payload is not None and path == "/api/download/settings/test":
                result = _downloads.test_settings()
            elif path == "/api/download":
                result = (_downloads.list() if payload is None else
                          _downloads.submit(payload.get("share_urls"), payload.get("output_dir")))
            elif payload is not None and path == "/api/download/cancel":
                result = _downloads.cancel(payload.get("id"))
            elif payload is None:
                job_id = path.removeprefix("/api/download/")
                if not re.fullmatch(r"d_[0-9a-f]{32}", job_id):
                    raise DownloadError("下载任务不存在或已过期", 404)
                result = _downloads.detail(job_id)
            else:
                raise DownloadError("接口不存在", 404)
        except DownloadError as exc:
            self._send(_error(exc.message), exc.status)
        except Exception:
            self._send(_error("链接导入失败，请检查本机设置和磁盘目录"), 500)
        else:
            self._send(result)

    def _process_api(self, payload: dict | None = None) -> None:
        """GET/POST /api/process/settings：读取或保存处理配置（契约 §6）。"""
        try:
            profile = load_profile() if payload is None else save_profile(payload.get("profile"))
        except ValueError as exc:
            self._send(_error(str(exc)), 400)
        except Exception:
            self._send(_error("处理配置保存失败，请检查本机数据目录"), 500)
        else:
            self._send({"ok": True, "profile": profile})

    def _autoflow_api(self, path: str, payload: dict | None = None) -> None:
        try:
            if path == "/api/autoflow":
                result = (_autoflows.list() if payload is None else _autoflows.submit(
                    payload.get("share_urls"), payload.get("output_dir") or output_folder(),
                    video_only=payload.get("video_only") is True,
                    local_paths=upload_paths(payload.get("local_paths"),UPLOAD_DIR,VIDEO_EXT)))
            elif payload is not None and path == "/api/autoflow/cancel":
                _autoflows.cancel(payload.get("id"))
                result = {"ok": True}
            elif payload is None:
                result = _autoflows.detail(path.removeprefix("/api/autoflow/"))
            else:
                raise AutoFlowError("接口不存在", 404)
        except AutoFlowError as exc:
            self._send(_error(exc.message), exc.status)
        except Exception:
            self._send(_error("一键流程失败，请检查本机设置和输出目录"), 500)
        else:
            self._send(result)

    def do_GET(self) -> None:  # noqa: N802
        parsed = self._request_url
        if parsed.path.startswith("/internal/v1/"):
            self._portal_get(parsed.path)
            return
        if parsed.path.startswith("/ark-media/"):
            if not self._check_local_source():
                return
            target=ark_api.resolve_ticket(parsed.path.removeprefix("/ark-media/"))
            if target is None:
                self._send(_error("预览已过期，请重新打开任务"),404)
            else:
                self._serve_file(target, download=parsed.query=="download=1")
            return
        if parsed.path == "/api/file":
            self._file_api(parsed.query)
            return
        if parsed.path == "/api/ark/history":
            self._send(_ark_archive.read())
            return
        if parsed.path == "/api/autoflow" or parsed.path.startswith("/api/autoflow/"):
            self._autoflow_api(parsed.path)
            return
        if parsed.path == "/api/process/settings":
            self._process_api()
            return
        if parsed.path == "/api/download" or parsed.path.startswith("/api/download/"):
            self._download_api(parsed.path)
            return
        if parsed.path == "/api/state":
            self._send(_state())
            return
        if (parsed.path in ("/api/copy/settings", "/api/copy/batch") or
                parsed.path.startswith("/api/copy/batch/")):
            self._copy_api(parsed.path)
            return
        if parsed.path == "/api/jobs":
            self._send({"ok": True, "jobs": _manager.all_public(),
                        "busy": _manager.busy(), "queue_len": _manager.queue_len()})
            return
        if parsed.path == "/api/history":
            try:
                raw = parse_qs(parsed.query).get("limit", ["50"])[0]
                limit = max(1, min(500, int(raw)))
                self._send({"ok": True, "items": list_history(limit)})
            except ValueError:
                self._send(_error("limit 无效"), 400)
            return
        if parsed.path == "/" or parsed.path in {"/index.html", "/style.css", "/app.js","/ark.css",
                "/icons.js","/main.css","/tdcard.js","/tdcard.css","/translator.js","/ark.svg","/pony.webp"}:
            relative = "ark.html" if parsed.path == "/" else parsed.path.lstrip("/")
            path = (STATIC_DIR / relative).resolve()
            inject_token = relative in ("index.html","ark.html")
            if inject_token and not self._check_local_source():
                return
            if STATIC_DIR.resolve() not in path.parents:
                self._send(_error("禁止访问"), 403)
            else:
                self._send_file(path, inject_token=inject_token)
            return
        if parsed.path.startswith("/api/"):
            self._send(_error("接口不存在"), 404)
            return
        self._send(_error("文件不存在"), 404)

    def do_POST(self) -> None:  # noqa: N802
        try:
            path = self._request_url.path
            if path == "/internal/v1/uploads":
                self._portal_upload()
                return
            if path.startswith("/internal/v1/"):
                payload = _body(self)
                self._portal_post(path, payload)
                return
            if path == "/api/upload":
                self._post_upload()
                return
            if not path.startswith("/api/"):
                self._send(_error("接口不存在"), 404)
                return
            payload = _body(self)
            if MEMBER_ID!=1:
                if path=="/api/scan" or (path=="/api/pick-folder" and payload.get("kind")!="output"):
                    raise ValueError("请从本机添加文件，成品存入个人输出目录。")
                if path=="/api/open-folder" and str(payload.get("path"))!=output_folder():
                    raise ValueError("请选择本人的导出目录。")
                if path in ("/api/copy","/api/copy/rewrite","/api/copy/variants","/api/copy/batch","/api/jobs"):
                    paths=payload.get("files") if path=="/api/jobs" else payload.get("paths") if path=="/api/copy/batch" else [payload.get("path")]
                    if not isinstance(paths,list) or any(not own_video(x) for x in paths):
                        raise ValueError("请使用当前成员导入的素材。")
                if path in ("/api/jobs","/api/download","/api/autoflow"):
                    payload["output_dir"]=output_folder()
            needs_ai=(path in ("/api/ark/ask","/api/copy","/api/copy/test","/api/copy/rewrite","/api/copy/batch",
                       "/api/copy/translate","/api/copy/translate-one","/api/copy/variants","/api/copy/variants/next")
                       or (path=="/api/autoflow" and (payload.get("video_only") is not True or not payload.get("local_paths"))))
            if needs_ai and not public_settings()["providers"]["deepseek"]["has_key"]:
                self._send(_error("请先在偏好设置中验证自己的 OneAPI Key 和模型。"),409)
                return
            if path in ("/api/ark/media","/api/ark/ask"):
                try:
                    result = (ark_api.media(payload.get("path"),_FILE_ROOTS,VIDEO_EXT,own_video)
                              if path.endswith("/media") else ark_api.ask(payload))
                except CopyError as exc:
                    self._send(_error(exc.message),exc.status)
                except ValueError as exc:
                    self._send(_error(str(exc)),400)
                except Exception:
                    self._send(_error("本次请求失败，请核对设置后重试。"),502)
                else:
                    self._send(result)
                return
            if path in ("/api/autoflow", "/api/autoflow/cancel"):
                self._autoflow_api(path, payload)
                return
            if path == "/api/process/settings":
                self._process_api(payload)
                return
            if path in ("/api/download", "/api/download/settings", "/api/download/cancel",
                        "/api/download/settings/test"):
                self._download_api(path, payload)
                return
            if path in ("/api/copy/settings", "/api/copy/test", "/api/copy", "/api/copy/rewrite",
                        "/api/copy/batch", "/api/copy/batch/cancel", "/api/copy/translate", "/api/copy/translate-one",
                        "/api/copy/variants", "/api/copy/variants/next", "/api/copy/variants/clear"):
                self._copy_api(path, payload)
                return
            if path == "/api/pick-folder":
                kind = payload.get("kind")
                if kind not in {"input", "output"}:
                    raise ValueError("kind 必须是 input 或 output")
                selected = pick_folder(kind, output_folder() if kind=="output" else payload.get("initial") or "")
                if selected and kind=="output":
                    selected = remember_output(selected)
                self._send({"ok": True, "path": selected})
                return
            if path == "/api/scan":
                directory = str(payload.get("dir") or "")
                files = scan_directory(directory, bool(payload.get("recursive", False)))
                save_ui(last_input=directory, recursive=bool(payload.get("recursive", False)))
                _ui.update(last_input=directory,
                           recursive=bool(payload.get("recursive", False)))
                self._send({"ok": True, "files": files})
                return
            if path == "/api/jobs":
                files = payload.get("files")
                if not isinstance(files, list) or not files:
                    self._send(_error("请选择至少一个视频文件"), 400)
                    return
                output = str(payload.get("output_dir") or "")
                if not output:
                    self._send(_error("请选择输出目录"), 400)
                    return
                # 2.2：优先用请求里的 profile 对象；没有则兼容旧的 account=a|b|c。
                overrides = payload.get("overrides")
                if not isinstance(overrides, dict):
                    overrides = {}
                payload_profile = payload.get("profile")
                if not isinstance(payload_profile, dict):
                    payload_profile = str(payload.get("account") or "b").strip().lower()
                ids = _manager.submit([str(x) for x in files], output, payload_profile, overrides)
                mode = (_manager.get(ids[0]).profile or {}).get("mode", "balanced") if ids else "balanced"
                _ui.update(last_output=output, account=mode)
                save_ui(last_output=output, account=mode)
                self._send({"ok": True, "ids": ids})
                return
            if path == "/api/cancel":
                _manager.cancel(str(payload.get("id") or ""))
                self._send({"ok": True})
                return
            if path == "/api/retry":
                job = _manager.retry(str(payload.get("id") or ""))
                self._send({"ok": True, "id": job.id})
                return
            if path == "/api/open-folder":
                folder = Path(str(payload.get("path") or "")).expanduser()
                if not folder.is_dir():
                    self._send(_error("路径不存在"), 400)
                    return
                if hasattr(os, "startfile"):
                    os.startfile(str(folder))
                else:
                    webbrowser.open(folder.as_uri())
                self._send({"ok": True})
                return
            self._send(_error("接口不存在"), 404)
        except _BodyTooLarge:
            self._send(_error("请求正文过大（上传上限 4 GB）"), 413)
        except ValueError as exc:
            self._send(_error(str(exc)), 400)
        except Exception as exc:  # 单个请求异常也不崩服务
            self._send(_error("处理失败，请检查配置和任务状态。"), 500)

    def do_PUT(self) -> None:  # noqa: N802
        """浏览器直传：PUT /api/upload?name=xxx.mp4，正文就是文件本身。"""
        try:
            if self._request_url.path != "/api/upload":
                self._send(_error("接口不存在"), 404)
                return
            self._put_upload()
        except _BodyTooLarge:
            self._send(_error("上传文件超过 4 GB 上限"), 413)
        except ValueError as exc:
            self._send(_error(str(exc)), 400)
        except Exception:
            self._send(_error("上传失败，请稍后重试"), 500)


def choose_port(start: int = DEFAULT_PORT) -> int:
    for port in range(int(start), int(start) + 21):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((HOST, port))
            except OSError:
                continue
        return port
    raise RuntimeError("8765-8785 端口均不可用")


def main() -> None:
    global _port
    _port = choose_port()
    server = ThreadingHTTPServer((HOST, _port), Handler)
    address = f"http://{HOST}:{_port}/"
    print(f"PlanetPony 网页版已启动：{address}", flush=True)
    if not os.environ.get("TK_DEDUP_NO_BROWSER"):
        try:
            webbrowser.open(address)
        except Exception:
            pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
