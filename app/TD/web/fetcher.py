"""Import user-selected authorized links through the documented TikHub API (stdlib).

Use playback URLs as supplied, without altering watermark, signature or access
parameters. A successfully downloaded MP4 is not a claim about its watermark.
"""
from __future__ import annotations

import hashlib
import http.client
import ipaddress
import json
import os
import re
from . import platform_media as pm
from .vault import seal, unseal
import socket
import stat
import tempfile
import threading
import time
import unicodedata
import uuid
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from urllib.parse import unquote, urlencode, urljoin, urlsplit

from .store import DATA_DIR as _DATA, MEMBER_ID
_API_HOSTS = ("api.tikhub.io", "api.tikhub.dev")
_API_PATH = "/api/v1/douyin/web/fetch_one_video_by_share_url"
_TEST_PATH = "/api/v1/tikhub/user/get_user_info"
_DEFAULT_BASE = "https://" + _API_HOSTS[0]
_CONFIG_BYTES = 32 * 1024
_TEST_TIMEOUT = 15
_MEDIA_HOSTS = {"www.douyin.com", "aweme.snssdk.com"}
_MEDIA_SUFFIXES = ("douyinvod.com", "douyinvod.cn", "zjcdn.com")
_USER_AGENT = "PlanetPony/3.3 (TikHub link importer)"
_MAX_BYTES = 512 * 1024 * 1024
_MAX_JSON = 4 * 1024 * 1024
_CHUNK = 128 * 1024
_RETENTION = 24 * 3600
_MAX_RECORDS = 512
_MAX_METADATA_BYTES = 2 * 1024 * 1024
_MAX_METADATA_PATH = 4096
_MAX_SOURCE_TEXT = 8192
_MAX_SOURCE_TAGS = 128
_MAX_SOURCE_TAG = 128
_METADATA_LOCK = threading.Lock()
_BAD_SOURCE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff\u202a-\u202e\u2066-\u2069]")
_MAX_JOBS = 20
_ALIASES = 8
_API_TIMEOUT = 60
_MEDIA_TIMEOUT = 15 * 60
_IO_IDLE = 15
_DONE = {"done", "failed", "cancelled"}
# Parse the whole candidate before matching authority and path. Do not parse
# a matching substring inside another URL or transmit the surrounding text.
_URL = re.compile(r"(?<![\w/=@%:])https?://[^\s<>\"'，。；！？、【】（）]+", re.I)
_BAD_NAME = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]')


class DownloadError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.message = message
        self.status = status


class _Cancelled(Exception):
    pass


class _Retryable(DownloadError):
    pass


@dataclass(frozen=True)
class _Config:
    base_url: str
    key: str = field(repr=False)
    source: str = "none"
    trends: bool = False


@dataclass(frozen=True)
class _Media:
    aweme_id: str
    title: str
    author: str
    duration: float
    url: str = field(repr=False)
    text: str = ""
    tags: tuple[str, ...] = ()
    # TikHub 一次会返回多个 CDN 候选地址；按原顺序去重保存，403 时轮换到下一个。
    urls: tuple[str, ...] = ()

    public_url: str = ""
    site: str = "douyin"
    audio: str = field(default="",repr=False)
    split: tuple[str,...] = field(default=(),repr=False)

    def source(self) -> dict:
        if self.public_url:
            return dict(text=self.text,tags=list(self.tags),author=self.author,share_url=self.public_url,
                        aweme_id=self.aweme_id,platform=self.site)
        return {"text": self.text, "tags": list(self.tags), "author": self.author,
                "share_url": f"https://www.douyin.com/video/{self.aweme_id}",
                "aweme_id": self.aweme_id}


@dataclass
class _Job:
    id: str
    share: str = field(repr=False)
    dest: Path
    status: str = "pending"
    title: str = ""
    author: str = ""
    duration: float = 0.0
    pct: float = 0.0
    path: str | None = None
    error: str | None = None
    text: str = ""
    tags: tuple[str, ...] = ()
    stop: threading.Event = field(default_factory=threading.Event, repr=False)

    def public(self) -> dict:
        return {"platform":(pm.route(self.share) or ("douyin",))[0], "id": self.id, "status": self.status, "title": self.title,
                "author": self.author, "duration": self.duration, "pct": self.pct,
                "path": self.path, "error": self.error, "text": self.text, "tags": list(self.tags)}


def _json_object(path: Path, limit: int) -> dict:
    try:
        with path.open("rb") as file:
            raw = file.read(limit + 1)
        if len(raw) > limit:
            return {}
        obj = json.loads(raw)
    except (FileNotFoundError, ValueError, RecursionError):
        return {}
    return obj if isinstance(obj, dict) else {}


def _atomic_bytes(path: Path, value: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".tk-import-", delete=False) as file:
            temp = Path(file.name)
            file.write(value)
        os.replace(temp, path)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def _atomic_json(path: Path, value: dict) -> None:
    _atomic_bytes(path, json.dumps(value, ensure_ascii=True, separators=(",", ":")).encode("ascii"))


def _base_url(value: object) -> str:
    if not isinstance(value, str):
        raise DownloadError("TikHub 地址无效", 400)
    clean = value.strip().lower().removesuffix("/")
    if clean not in tuple("https://" + host for host in _API_HOSTS):
        raise DownloadError("仅支持 TikHub 官方 HTTPS 网关", 400)
    return clean


def _valid_key(key: object) -> bool:
    return isinstance(key, str) and len(key) <= 4096 and (not key or bool(re.fullmatch(r"[!-~]+", key)))


def _shares(text: object):
    if not isinstance(text, str) or len(text) > 16384:
        raise DownloadError("每段分享文本须为不超过 16384 字的字符串", 400)
    for match in _URL.finditer(text):
        candidate = match.group().rstrip(",.;!)]}’”")
        if "\\" in candidate or any(ord(ch) < 33 or ord(ch) == 127 for ch in candidate):
            continue
        try:
            url = urlsplit(candidate)
        except ValueError:
            continue
        host = url.netloc.lower()
        parsed=pm.route(candidate)
        if parsed:
            yield parsed[1]
        elif host == "v.douyin.com":
            code = re.fullmatch(r"/([A-Za-z0-9_-]{1,128})/?", url.path)
            if code:
                yield f"https://v.douyin.com/{code[1]}/"
        elif host == "www.douyin.com":
            vid = re.fullmatch(r"/video/([0-9]{1,32})/?", url.path)
            if vid:
                yield f"https://www.douyin.com/video/{vid[1]}"


def _destination(value: object) -> Path:
    if (not isinstance(value, str) or not value.strip() or len(value) > 2048 or
            re.search(r"[\x00-\x1f\ud800-\udfff]", value)):
        raise DownloadError("请选择本机下载文件夹", 400)
    path = Path(value)
    if (not path.is_absolute() or str(path).startswith(("\\\\", "//")) or
            (os.name == "nt" and (not re.fullmatch(r"[A-Za-z]:", path.drive) or
             any(_BAD_NAME.search(part) for part in path.parts[1:])))):
        raise DownloadError("下载文件夹须为本机绝对路径，不支持网络共享", 400)
    return path


def _media_url(url: object, key: str = "", site="douyin") -> str:
    if (not isinstance(url, str) or not 0 < len(url) <= 8192 or not url.isascii() or
            re.search(r"[\x00-\x20\x7f\\#]", url)):
        raise DownloadError("媒体链接格式无效或不是 HTTPS")
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
        allowed = host in _MEDIA_HOSTS or any(host == suffix or host.endswith("." + suffix)
                                              for suffix in _MEDIA_SUFFIXES)
        if site!="douyin":
            allowed=any(host==x or host.endswith("."+x) for x in pm.HOSTS[site])
        if not (parts.scheme == "https" and allowed and parts.netloc.lower() in (host, host + ":443")):
            raise ValueError
    except ValueError:
        raise DownloadError("媒体来源不在允许列表内") from None
    if key and (key in url or key in unquote(url)):
        raise DownloadError("媒体链接包含不应转发的凭据")
    return url


def _public_ip(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        elif ip not in ipaddress.IPv6Network("2000::/3") or ip.sixtofour or ip.teredo:
            return False  # 排除已知的转换、隧道和非全球单播地址范围。
    return ip.is_global and not ip.is_multicast and not ip.is_reserved


def _left(deadline: float) -> float:
    seconds = deadline - time.monotonic()
    if seconds <= 0:
        raise TimeoutError
    return min(seconds, _IO_IDLE)


@contextmanager
def _connected(url: str, headers: dict, deadline: float):
    """Direct HTTPS: validate DNS once, connect to that numeric IP, keep TLS hostname.

    No proxy, browser cookie jar, automatic redirects or TLS exceptions.
    """
    parts = urlsplit(url)
    host = parts.hostname
    addresses = list(dict.fromkeys((family, proto, address)
                     for family, _, proto, _, address in
                     socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)))
    if not addresses or any(not _public_ip(address[0]) for _, _, address in addresses):
        raise DownloadError("远端地址不是允许的公网地址")

    def connect_numeric(_address, _timeout, _source_address):
        last = None
        for family, proto, address in addresses:
            raw = socket.socket(family, socket.SOCK_STREAM, proto)
            try:
                raw.settimeout(_left(deadline))
                raw.connect(address)
                raw.settimeout(_left(deadline))
                return raw
            except OSError as exc:
                last = exc
                raw.close()
        raise last or OSError("connection unavailable")

    conn = http.client.HTTPSConnection(host, timeout=_left(deadline))
    conn._create_connection = connect_numeric
    target = parts.path or "/"
    if parts.query:
        target += "?" + parts.query
    try:
        conn.request("GET", target, headers=headers)
        transport = conn.sock
        transport.settimeout(_left(deadline))
        with conn.getresponse() as response:
            yield response, transport
    finally:
        conn.close()


def _read(response, transport, deadline: float, maximum: int) -> bytes:
    transport.settimeout(_left(deadline))
    return response.read1(maximum)


def _check_cancel(job: _Job) -> None:
    if job.stop.is_set():
        raise _Cancelled


def _content_length(response, maximum: int) -> int | None:
    lengths = response.headers.get_all("Content-Length", [])
    transfer = response.headers.get_all("Transfer-Encoding", [])
    compressed = response.headers.get_all("Content-Encoding", [])
    if ((compressed and compressed != ["identity"]) or
            (transfer and (transfer != ["chunked"] or lengths)) or len(lengths) > 1):
        raise DownloadError("远端响应的编码或长度无效")
    if not lengths:
        return None
    text = lengths[0].strip()
    if not re.fullmatch(r"[0-9]{1,20}", text):
        raise DownloadError("远端声明的文件长度无效")
    count = int(text)
    if count > maximum:
        raise DownloadError("视频超过 512 MiB 上限" if maximum == _MAX_BYTES else "TikHub 响应过大")
    return count


def _clean_text(value: object, limit: int, key: str = "") -> str:
    if not isinstance(value, str):
        return ""
    if key:
        value = value.replace(key, "[已隐藏]")
    return re.sub(r"[\x00-\x1f\x7f\ud800-\udfff\u202a-\u202e\u2066-\u2069]", " ", value).strip()[:limit]


def caption_tags(text: str) -> tuple[str, ...]:
    """Ordered hashtags (including repeats); Unicode letters, marks, and numbers."""
    if _BAD_SOURCE.search(text):
        raise ValueError("unsafe caption")
    tags = []
    urls = iter(_URL.finditer(text))
    url = next(urls, None)
    for match in re.finditer("#", text):
        start = match.start()
        while url is not None and url.end() <= start:
            url = next(urls, None)
        if url is not None and url.start() <= start < url.end():
            continue  # A URL fragment is not a topic.
        end = start + 1
        while end < len(text) and (text[end] == "_" or unicodedata.category(text[end])[0] in "LMN"):
            end += 1
            if end - start > _MAX_SOURCE_TAG:
                raise ValueError("caption hashtag too long")
        if end > start + 1:
            tags.append(text[start:end])
            if len(tags) > _MAX_SOURCE_TAGS:
                raise ValueError("too many caption hashtags")
    return tuple(tags)


def _source_caption(value: object, key: str = "") -> tuple[str, tuple[str, ...]]:
    # Preserve the valid original including line breaks; never pass off a truncation as the original.
    if not isinstance(value, str) or len(value) > _MAX_SOURCE_TEXT or (key and key in value):
        return "", ()
    try:
        return value, caption_tags(value)
    except ValueError:
        return "", ()


def _metadata_path_key(path: Path) -> str:
    return os.path.normcase(str(path.resolve(strict=True)))


def _valid_metadata_path(name: str) -> bool:
    path = Path(name)
    return (len(name) <= _MAX_METADATA_PATH and not _BAD_SOURCE.search(name)
            and path.is_absolute() and path.suffix.casefold() == ".mp4"
            and ".." not in path.parts and os.path.normcase(name) == name)


def _metadata_row(value: object, key: str = "") -> dict | None:
    if not isinstance(value, dict):
        return None
    aweme_id, author = value.get("aweme_id"), value.get("author")
    site=value.get("platform","douyin")
    if not isinstance(site,str) or site not in ("douyin",*pm.NAMES):return None
    if site!="douyin":
        url=value.get("share_url")
        r=pm.route(url) if isinstance(url,str) else None
        if not r or r[:2]!=(site,url) or not isinstance(aweme_id,str) or not re.fullmatch(site+r"_[a-zA-Z0-9_-]{1,72}",aweme_id):return None
        if not isinstance(author,str) or len(author)>128 or _BAD_SOURCE.search(author) or (key and any(key in s for s in (author,url,aweme_id))):return None
        text,tags=_source_caption(value.get("text"),key)
        if value.get("text")!=text or value.get("tags")!=list(tags):return None
        return dict(text=text,tags=list(tags),author=author,share_url=url,aweme_id=aweme_id,platform=site)
    if (not isinstance(aweme_id, str) or not re.fullmatch(r"[0-9]{1,32}", aweme_id) or
            not isinstance(author, str) or len(author) > 128 or _BAD_SOURCE.search(author)):
        return None
    share_url = f"https://www.douyin.com/video/{aweme_id}"
    text, tags = _source_caption(value.get("text"), key)
    if (value.get("share_url") != share_url or value.get("text") != text or
            value.get("tags") != list(tags) or (key and (key in author or key in share_url))):
        return None
    return {"text": text, "tags": list(tags), "author": author,
            "share_url": share_url, "aweme_id": aweme_id}


def source_metadata(path: Path, data_dir: Path = _DATA, *, key: str = "") -> dict | None:
    """Resolve a recorded download, not a same-name or derived copy."""
    try:
        if not path.is_file():
            return None
        path_key = _metadata_path_key(path)
        if not _valid_metadata_path(path_key) or (key and key in path_key):
            return None
        metadata = _json_object(data_dir / "downloads.json", _MAX_METADATA_BYTES)
        if len(metadata) <= _MAX_RECORDS:
            return _metadata_row(metadata.get(path_key), key)
    except (OSError, RuntimeError, ValueError):
        pass
    return None


def _save_source(path: Path, data_dir: Path, source: dict, key: str) -> None:
    path_key = _metadata_path_key(path)
    row = _metadata_row(source, key)
    if (row is None or not path.is_file() or not _valid_metadata_path(path_key) or
            (key and key in path_key)):
        return
    with _METADATA_LOCK:
        index = data_dir / "downloads.json"
        old = _json_object(index, _MAX_METADATA_BYTES)
        if len(old) > _MAX_RECORDS:
            old = {}
        old.pop(path_key, None)
        old[path_key] = row
        # Build newest-first under an exact UTF-8 budget, then preserve insertion order.
        entries = []
        size = 2
        for name in reversed(old):
            if len(entries) == _MAX_RECORDS:
                break
            if not _valid_metadata_path(name) or (key and key in name):
                continue
            item = _metadata_row(old[name], key)
            if item is None:
                continue
            entry = (json.dumps(name, ensure_ascii=False) + ":" +
                     json.dumps(item, ensure_ascii=False, separators=(",", ":"))).encode("utf-8")
            extra = len(entry) + bool(entries)
            if size + extra > _MAX_METADATA_BYTES:
                break
            size += extra
            entries.append(entry)
        _atomic_bytes(index, b"{" + b",".join(reversed(entries)) + b"}")


def _parse_media(raw: bytes, key: str) -> _Media:
    try:
        obj = json.loads(raw)
        if not isinstance(obj, dict) or obj.get("code") != 200:
            raise DownloadError("TikHub 解析失败，请检查账户、权限或分享链接")
        data = obj.get("data")
        if isinstance(data, str):  # TikHub wrapper can serialize the nested JSON.
            data = json.loads(data)
        if not isinstance(data, dict):
            raise ValueError
        item = data.get("aweme_detail", data)
        if not isinstance(item, dict) or not item.get("aweme_id"):
            raise DownloadError("作品不可用，可能已删除或权限受限")
        aweme = item["aweme_id"]
        if type(aweme) is int:
            aweme = str(aweme)
        if not isinstance(aweme, str) or not re.fullmatch(r"[0-9]{1,32}", aweme) or (key and key in aweme):
            raise ValueError
        video = item["video"]
        urls = video["play_addr"]["url_list"]
        if not isinstance(urls, list) or not urls:
            raise DownloadError("作品没有返回可下载的播放地址")
        # 只保留允许域名且通过现有公网校验的候选，去重并保持 TikHub 给出的顺序。
        candidates: list[str] = []
        for raw_url in urls:
            try:
                clean = _media_url(raw_url, key)
            except (DownloadError, TypeError, ValueError):
                continue
            if clean not in candidates:
                candidates.append(clean)
        if not candidates:
            raise DownloadError("作品没有返回可下载的播放地址")
        ms = video.get("duration", item.get("duration", 0))
        if type(ms) not in (int, float) or not 0 <= ms <= 86_400_000:
            raise ValueError
        author = item.get("author")
        nickname = author.get("nickname") if isinstance(author, dict) else None
        text, tags = _source_caption(item.get("desc"), key)
        return _Media(aweme, _clean_text(item.get("desc"), 256, key),
                      _clean_text(nickname, 128, key), round(ms / 1000, 3),
                      candidates[0], text, tags, tuple(candidates))
    except (KeyError, TypeError, ValueError, RecursionError):
        raise DownloadError("TikHub 返回的作品数据格式无效") from None


def _share_digest(share: str) -> str:
    return hashlib.sha256(share.encode("ascii")).hexdigest()


def _record_digest(destination: str, aweme_id: str) -> str:
    return hashlib.sha256((destination + "\x00" + aweme_id).encode("utf-8")).hexdigest()


def _network_error(exc: Exception, service: str) -> _Retryable:
    if isinstance(exc, TimeoutError):
        return _Retryable(f"{service}请求超时")
    return _Retryable(f"{service}网络不可用或 TLS 连接失败")


class DownloadQueue:
    def __init__(self, data_dir: Path = _DATA, opener=_connected, *,
                 config_file: Path | None = None) -> None:
        self._data_dir = data_dir
        self._settings_file = data_dir / "tikhub.json"
        self._config_file = (config_file if config_file is not None else
                             data_dir.parent.parent / "config" / "tikhub.json")
        self._records_file = data_dir / "download-index.json"
        self._open = opener
        self._settings_lock = threading.Lock()
        self._condition = threading.Condition()
        self._jobs: dict[str, _Job] = {}
        self._worker: threading.Thread | None = None

    @staticmethod
    def _file_settings(path: Path, source: str) -> _Config | None:
        try:
            value = _json_object(path, _CONFIG_BYTES)
            if not value:
                return None
            base = _base_url(value.get("base_url", _DEFAULT_BASE))
            key = unseal(value.get("key", ""))
            if isinstance(key, str):
                key = key.strip()
            if _valid_key(key):
                return _Config(base, key, source, bool(key) and source=="local" and value.get("trends") is True)
        except (OSError, DownloadError):
            pass  # An unavailable/invalid file must not expose its contents or block a lower source.
        return None

    def _settings(self) -> _Config:
        local = self._file_settings(self._settings_file, "local")
        if local is not None and local.key:
            return local
        admin = self._file_settings(self._config_file, "config")
        if admin is not None and admin.key:
            return admin  # Use key and host from the same file; never copy the key to local.
        base = (local or admin or _Config(_DEFAULT_BASE, "")).base_url
        key = os.environ.get("TIKHUB_API_KEY", "").strip() if MEMBER_ID==1 else ""
        if key and _valid_key(key):
            return _Config(base, key, "env")
        return _Config(base, "")

    @staticmethod
    def _public_settings(value: _Config) -> dict:
        return {"ok": True, "has_key": bool(value.key), "base_url": value.base_url,
                "source": value.source, "trends": value.trends}

    def settings(self, updates: dict | None = None) -> dict:
        with self._settings_lock:
            if updates is None or not updates:
                return self._public_settings(self._settings())
            old = self._file_settings(self._settings_file, "local")
            base = _base_url(updates.get("base_url", self._settings().base_url))
            key = updates.get("key", "")
            if isinstance(key, str):
                key = key.strip()
            if not _valid_key(key):
                raise DownloadError("TikHub Key 格式无效", 400)
            # Retain only a genuinely local key and only for its current host.
            value = key or (old.key if old is not None and base == old.base_url else "")
            trends = updates.get("trends", bool(old and old.trends and not key and value))
            if not isinstance(trends, bool) or (trends and not value):
                raise DownloadError("请先在个人设置里填写 TikHub Key，再启用趋势查询", 400)
            _atomic_json(self._settings_file, {"base_url": base, "key": seal(value), "trends": trends})
            return self._public_settings(self._settings())

    def test_settings(self) -> dict:
        with self._settings_lock:
            cfg = self._settings()
        if not cfg.key:
            raise DownloadError("先到设置里填 TikHub API Key")
        started = time.monotonic()
        deadline = started + _TEST_TIMEOUT
        # TikHub's documented authenticated account probe returns private account data.
        # Inspect only success; never forward or log the response body.
        try:
            with self._open(cfg.base_url + _TEST_PATH, self._api_headers(cfg), deadline) as (response, transport):
                if response.status in (401, 403):
                    raise DownloadError("TikHub 拒绝测试连接，请检查 Key 及账户查询权限")
                if response.status != 200:
                    raise DownloadError(f"TikHub 测试连接返回 HTTP {response.status}")
                raw = self._api_body(response, transport, deadline)
                value = json.loads(raw)
                if not isinstance(value, dict) or value.get("code") != 200:
                    raise ValueError
        except (ValueError, RecursionError):
            raise DownloadError("TikHub 测试连接未获成功响应") from None
        except (OSError, http.client.HTTPException) as exc:
            raise _network_error(exc, "TikHub 测试连接") from None
        return {"ok": True, "latency_ms": round((time.monotonic() - started) * 1000)}

    def submit(self, texts: object, output_dir: object) -> dict:
        if not isinstance(texts, list) or not 1 <= len(texts) <= _MAX_JOBS:
            raise DownloadError("请提交 1–20 条授权分享文本", 400)
        shares = []
        for text in texts:
            links = list(_shares(text))
            if not links:
                raise DownloadError("未识别到支持的作品链接，请粘贴完整链接", 400)
            shares.extend(links)
            if len(shares) > _MAX_JOBS:
                raise DownloadError("单次最多提交 20 条链接", 400)
        dest = _destination(output_dir)
        with self._settings_lock:
            if not self._settings().key:
                raise DownloadError("先到设置里填 TikHub API Key", 409)
        with self._condition:
            count = max(0, len(self._jobs) + len(shares) - _MAX_JOBS)
            old = [job.id for job in self._jobs.values() if job.status in _DONE]
            if count > len(old):
                raise DownloadError("下载队列已满，请稍后再试", 409)
            batch = [_Job("d_" + uuid.uuid4().hex, share, dest) for share in shares]
            if self._worker is None:
                worker = threading.Thread(target=self._work, name="tk-download", daemon=True)
                worker.start()
                self._worker = worker
            for old_id in old[:count]:
                del self._jobs[old_id]
            self._jobs.update((job.id, job) for job in batch)
            self._condition.notify()
        return {"ok": True, "ids": [job.id for job in batch]}

    def _lookup(self, job_id: object) -> _Job:
        if not isinstance(job_id, str) or not job_id:
            raise DownloadError("下载任务 ID 无效", 400)
        if job_id not in self._jobs:
            raise DownloadError("下载任务不存在或已过期", 404)
        return self._jobs[job_id]

    def detail(self, job_id: str) -> dict:
        with self._condition:
            return {"ok": True, **self._lookup(job_id).public()}

    def list(self) -> dict:
        with self._condition:
            return {"ok": True, "jobs": [job.public() for job in reversed(self._jobs.values())]}

    def cancel(self, job_id: object) -> dict:
        with self._condition:
            job = self._lookup(job_id)
            if job.status not in _DONE:
                job.stop.set()
                if job.status == "pending":
                    job.status = "cancelled"
        return {"ok": True}

    def _next(self) -> _Job | None:
        return next((job for job in self._jobs.values() if job.status == "pending"), None)

    def _work(self) -> None:
        while True:
            with self._condition:
                job = self._condition.wait_for(self._next)
                job.status = "resolving"
            try:
                self._process(job)
            except _Cancelled:
                with self._condition:
                    job.status = "cancelled"
            except DownloadError as exc:
                self._fail(job, exc.message)
            except Exception:
                self._fail(job, "导入失败，请检查目标文件夹、磁盘空间和本机设置")

    def _fail(self, job: _Job, message: str) -> None:
        with self._condition:
            if job.status != "done":
                job.status = "cancelled" if job.stop.is_set() else "failed"
                if job.status == "failed":
                    job.error = message

    @staticmethod
    def _api_headers(cfg: _Config) -> dict:
        return {"User-Agent": _USER_AGENT, "Accept": "application/json",
                "Authorization": "Bearer " + cfg.key, "Accept-Encoding": "identity"}

    @staticmethod
    def _api_body(response, transport, deadline: float, job: _Job | None = None) -> bytearray:
        count = _content_length(response, _MAX_JSON)
        raw = bytearray()
        while len(raw) <= _MAX_JSON:
            if job is not None:
                _check_cancel(job)
            block = _read(response, transport, deadline, min(_CHUNK, _MAX_JSON + 1 - len(raw)))
            if not block:
                break
            raw.extend(block)
        if len(raw) > _MAX_JSON:
            raise DownloadError("TikHub 响应过大")
        if count is not None and count != len(raw):
            raise _Retryable("TikHub 响应不完整")
        return raw

    def _resolve(self, job: _Job, cfg: _Config) -> _Media:
        if pm.route(job.share):
            try:return pm.resolve(self,job,cfg)
            except (KeyError,ValueError,TypeError,RecursionError,IndexError,AttributeError):
                raise DownloadError("作品字段不完整，请核对分享链接或导入本地原片。") from None
            except (OSError,http.client.HTTPException):
                raise DownloadError("平台解析暂不可用，本次未自动重试。") from None
        url = cfg.base_url + _API_PATH + "?" + urlencode({"share_url": job.share})
        headers = self._api_headers(cfg)
        for attempt in range(2):
            _check_cancel(job)
            deadline = time.monotonic() + _API_TIMEOUT
            try:
                with self._open(url, headers, deadline) as (response, transport):
                    code = response.status
                    if code == 403:
                        raise DownloadError("TikHub 拒绝访问，请核对 API 权限或联系 TikHub 官方支持")
                    if code in (408, 429, 500, 502, 503, 504):
                        raise _Retryable(f"TikHub 返回 HTTP {code}")
                    if code != 200:  # Includes redirects: never forward the Authorization header.
                        raise DownloadError(f"TikHub 返回 HTTP {code}")
                    return _parse_media(self._api_body(response, transport, deadline, job), cfg.key)
            except _Retryable:
                if attempt:
                    raise
            except (OSError, http.client.HTTPException) as exc:
                if attempt:
                    raise _network_error(exc, "TikHub") from None
        raise DownloadError("TikHub 请求失败")

    @contextmanager
    def _media_response(self, url: str, cfg: _Config, job: _Job, deadline: float):
        # 无浏览器来源、Cookie 或鉴权信息；被媒体源拒绝时直接报告失败。
        headers = {"User-Agent": _USER_AGENT, "Accept": "video/mp4, application/octet-stream",
                   "Accept-Encoding": "identity"}
        site=(pm.route(job.share) or ("douyin",))[0]
        if site in pm.REF:headers["Referer"]=pm.REF[site]
        headers["Accept"]="video/mp4, audio/mp4, application/octet-stream"
        for hop in range(4):
            _check_cancel(job)
            with self._open(_media_url(url, cfg.key,site), headers, deadline) as (response, transport):
                if response.status in (301, 302, 303, 307, 308):
                    locations = response.headers.get_all("Location", [])
                    if hop == 3 or len(locations) != 1 or not locations[0].strip():
                        raise DownloadError("媒体跳转无效或次数过多")
                    url = urljoin(url, locations[0])
                    continue
                if response.status != 200:
                    raise DownloadError(f"媒体下载返回 HTTP {response.status}")
                yield response, transport
                return
        raise DownloadError("媒体跳转次数过多")

    def _media_file(self, job: _Job, cfg: _Config, url: str, file, audio=False) -> int:
        deadline = time.monotonic() + _MEDIA_TIMEOUT
        try:
            with self._media_response(url, cfg, job, deadline) as (response, transport):
                count = _content_length(response, _MAX_BYTES)
                media_type = response.headers.get_content_type()
                if response.headers.get("Content-Type") and media_type not in (("audio/mp4","audio/x-m4a","application/octet-stream") if audio else ("video/mp4","application/octet-stream","video/x-m4v")):
                    raise DownloadError("媒体响应不是 MP4 视频")
                size = 0
                prefix = bytearray()
                while True:
                    _check_cancel(job)
                    block = _read(response, transport, deadline, min(_CHUNK, _MAX_BYTES - size + 1))
                    if not block:
                        break
                    size += len(block)
                    if size > _MAX_BYTES:
                        raise DownloadError("视频超过 512 MiB 上限")
                    if len(prefix) < 12:
                        prefix.extend(block[:12 - len(prefix)])
                        if len(prefix) == 12 and prefix[4:8] != b"ftyp":
                            raise DownloadError("下载内容不是 MP4 视频")
                    file.write(block)
                    with self._condition:
                        if count:
                            job.pct = min(99.9, round(100 * size / count, 1))
                if len(prefix) < 12 or (count is not None and size != count):
                    raise DownloadError("媒体下载不完整")
                return size
        except (TimeoutError, ConnectionError, http.client.HTTPException, socket.gaierror) as exc:
            raise _network_error(exc, "媒体") from None

    def _records(self) -> dict:
        now = time.time()
        return {key: row for key, row in _json_object(self._records_file, _MAX_JSON).items()
                if re.fullmatch(r"[0-9a-f]{64}", key) and isinstance(row, dict)
                and type(row.get("ts")) in (int, float) and 0 <= now - row["ts"] < _RETENTION
                and isinstance(row.get("shares"), list) and len(row["shares"]) <= _ALIASES
                and all(isinstance(alias, str) and re.fullmatch(r"[0-9a-f]{64}", alias)
                        for alias in row["shares"])
                and type(row.get("duration")) in (int, float) and 0 <= row["duration"] <= 86_400}

    @staticmethod
    def _existing(row: dict, dest: Path) -> Path | None:
        name = row.get("name")
        if not isinstance(name, str) or not name.endswith(".mp4") or _BAD_NAME.search(name):
            return None
        path = dest / name
        try:
            info = path.lstat()
            if (stat.S_ISREG(info.st_mode) and 0 < info.st_size <= _MAX_BYTES and
                    info.st_size == row.get("size")):
                return path
        except (OSError, ValueError):
            pass
        return None

    def _done(self, job: _Job, path: Path, title: str, author: str, duration: float,
              source: dict | None, key: str) -> None:
        # Save metadata before exposing done; a following copy request can read it immediately.
        if source is not None:
            _save_source(path, self._data_dir, source, key)
        job.path = str(path)
        job.title, job.author, job.duration = title, author, duration
        if source is not None:
            job.text, job.tags = source["text"], tuple(source["tags"])
        job.pct = 100.0
        job.status = "done"

    @staticmethod
    def _publish(temp: Path, dest: Path, stem: str) -> Path:
        for number in range(1000):
            path = dest / (stem + (f"_{number}" if number else "") + ".mp4")
            try:
                if os.name == "nt":
                    temp.rename(path)  # On Windows rename fails if the destination already exists.
                else:
                    os.link(temp, path)  # Atomic same-dir publication without replacing on POSIX.
                return path
            except FileExistsError:
                continue
        raise DownloadError("目标文件名冲突过多", 500)

    def _save_records(self, records: dict) -> None:
        ordered = sorted(records, key=lambda k: records[k]["ts"])[-_MAX_RECORDS:]
        _atomic_json(self._records_file, {k: records[k] for k in ordered})

    def _process(self, job: _Job) -> None:
        with self._settings_lock:
            cfg = self._settings()
        if not cfg.key:
            raise DownloadError("先到设置里填 TikHub API Key", 409)
        _check_cancel(job)
        dest = job.dest.resolve()
        if str(dest).startswith(("\\\\", "//")):
            raise DownloadError("不支持下载到网络共享", 400)
        dest.mkdir(parents=True, exist_ok=True)
        dest_key = os.path.normcase(str(dest))
        dest_hash = hashlib.sha256(os.fsencode(dest_key)).hexdigest()
        share_hash = _share_digest(job.share)
        records = self._records()
        legacy_match = None
        for record_id, row in reversed(records.items()):
            if row.get("dest") == dest_hash and share_hash in row["shares"]:
                path = self._existing(row, dest)
                if path is not None:
                    old_source = source_metadata(path, self._data_dir, key=cfg.key)
                    if (old_source is not None and
                            _record_digest(dest_key, old_source["aweme_id"]) == record_id):
                        with self._condition:
                            _check_cancel(job)
                            self._done(job, path, _clean_text(row.get("title"), 256, cfg.key),
                                       old_source["author"], row["duration"], old_source, cfg.key)
                        return
                    # Older ledgers know the file but not the verbatim caption. Re-resolve
                    # metadata, never use the shortened title or pasted text as a substitute.
                    legacy_match = (path, row)
                    break
        try:
            media = self._resolve(job, cfg)
        except DownloadError:
            if legacy_match is None:
                raise
            path, row = legacy_match
            with self._condition:
                _check_cancel(job)
                self._done(job, path, _clean_text(row.get("title"), 256, cfg.key),
                           _clean_text(row.get("author"), 128, cfg.key), row["duration"], None, cfg.key)
            return
        source = media.source()
        record_key = _record_digest(dest_key, media.aweme_id)
        row = records.get(record_key, {})
        path = self._existing(row, dest)
        if path is not None:
            with self._condition:
                _check_cancel(job)
                self._done(job, path, media.title, media.author, media.duration, source, cfg.key)
            row["shares"] = list(dict.fromkeys([*row["shares"], share_hash]))[-_ALIASES:]
            self._save_records(records)
            return

        with self._condition:
            _check_cancel(job)
            job.title, job.author, job.duration = media.title, media.author, media.duration
            job.text, job.tags = media.text, media.tags
            job.status = "downloading"
        temp = None
        try:
            attempts_log: list[str] = []
            last_error: DownloadError | None = None
            for resolve_round in range(2):
                # 每轮解析最多试 3 个候选地址，按 TikHub 给出的顺序轮换
                candidates = list(dict.fromkeys(media.urls or (media.url,)))[:3]
                for index, candidate in enumerate(candidates):
                    temp = None
                    try:
                        with tempfile.NamedTemporaryFile(dir=dest, prefix=".tk-download-", suffix=".part",
                                                          delete=False) as file:
                            temp = Path(file.name)
                            size = self._media_file(job, cfg, candidate, file)
                        if candidate in media.split:size=pm.merge(self,job,cfg,media,temp)
                        if media.site!="douyin":pm.check_video(temp)
                        attempts_log.append(f"round{resolve_round + 1}#{index + 1}: ok")
                        break
                    except DownloadError as exc:
                        # 先让 with 关闭文件句柄，Windows 下才能安全删除临时文件
                        if temp is not None:
                            temp.unlink(missing_ok=True)
                            temp = None
                        attempts_log.append(f"round{resolve_round + 1}#{index + 1}: {exc.message}")
                        last_error = exc
                        _check_cancel(job)
                        continue
                else:
                    # 全部候选失败：重新解析一次拿新直链；已是第二轮则带上尝试序列报错
                    if media.site!="douyin" or resolve_round or last_error is None:
                        raise DownloadError(f"{(last_error or DownloadError('媒体下载失败')).message}（候选尝试：{'；'.join(attempts_log) or '无'}）")
                    _check_cancel(job)
                    media = self._resolve(job, cfg)
                    continue
                break
            if last_error is not None and temp is None:
                raise DownloadError(f"{last_error.message}（候选尝试：{'；'.join(attempts_log) or '无'}）")
            source = media.source()
            record_key = _record_digest(dest_key, media.aweme_id)
            desc = _BAD_NAME.sub("_", media.title)[:16].strip(" ._") or "视频"
            stem = f"{date.today():%Y%m%d}_{media.aweme_id}_{desc}"
            with self._condition:
                _check_cancel(job)
                path = self._publish(temp, dest, stem)
                # Publication is the commit point. Cancel cannot delete a public file.
                self._done(job, path, media.title, media.author, media.duration, source, cfg.key)
            records[record_key] = {"ts": time.time(), "dest": dest_hash, "shares": [share_hash],
                                   "name": path.name, "size": size, "title": media.title,
                                   "author": media.author, "duration": media.duration}
            self._save_records(records)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)
