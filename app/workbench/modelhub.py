"""Personal model connections. Only the active, verified profile is used for tasks."""
import json
import os
import re
import secrets
import struct
import subprocess
import threading
import zlib
from urllib.error import HTTPError
from urllib.parse import urlsplit

import oneapi_http
from appdb import connection, get, setval, stamp
from web import copywriter as cw
from web.vault import seal, unseal

PRESETS = {
    "openai": ("OpenAI", "https://api.openai.com/v1"),
    "deepseek": ("DeepSeek", "https://api.deepseek.com"),
    "gemini": ("Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"),
    "claude": ("Anthropic Claude", "https://api.anthropic.com/v1"),
    "qwen": ("通义千问 · 百炼", "https://dashscope.aliyuncs.com/compatible-mode/v1"),
    "kimi": ("Kimi · 月之暗面", "https://api.moonshot.cn/v1"),
    "glm": ("智谱 GLM", "https://open.bigmodel.cn/api/paas/v4"),
    "minimax": ("MiniMax · 中国", "https://api.minimax.cn/v1"),
    "ark": ("火山方舟 · 豆包", "https://ark.cn-beijing.volces.com/api/v3"),
    "openrouter": ("OpenRouter", "https://openrouter.ai/api/v1"),
    "ollama": ("Ollama · 本机", "http://127.0.0.1:11434/v1"),
    "lmstudio": ("LM Studio · 本机", "http://127.0.0.1:1234/v1"),
    "custom": ("自定义接口", ""),
}
DEFAULT = os.environ.get("PONY_DEFAULT_MODEL", "").strip()
ROLES = ("assistant", "writer", "translation", "vision")
_locks = [threading.RLock() for _ in range(31)]


def _slot(uid):
    return "ai.user." + str(int(uid))


def endpoint(value, protocol):
    if not isinstance(value, str) or len(value) > 512 or protocol not in ("chat", "responses"):
        raise ValueError("请检查接口地址和协议。")
    value = value.strip().rstrip("/")
    try:
        parsed = urlsplit(value)
        host = parsed.hostname
        port = parsed.port
    except ValueError:
        raise ValueError("接口地址或端口无效。") from None
    if (not host or port == 0 or parsed.username is not None or parsed.password is not None
            or not re.fullmatch(r"[a-zA-Z0-9.\-:\[\]]+", parsed.netloc)
            or not re.fullmatch(r"[/a-zA-Z0-9._~-]*", parsed.path)
            or "?" in value or "#" in value or any(x in value for x in "\n\t\r")
            or any(s in (".", "..") for s in parsed.path.split("/"))):
        raise ValueError("请填写基础地址，不含账号、密钥、查询参数或片段。")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and host in cw._LOOPBACK):
        raise ValueError("外部接口必须使用 HTTPS。仅本机回环地址可以使用 HTTP。")
    path = parsed.path
    for suffix, kind in (("/chat/completions", "chat"), ("/responses", "responses")):
        if path.endswith(suffix):
            if protocol != kind:
                raise ValueError("接口地址和所选协议不一致。")
            path = path[:-len(suffix)].rstrip("/")
    return f"{parsed.scheme}://{parsed.netloc.lower()}{path}"


def read(uid):
    with connection() as c:
        doc = get(c, _slot(uid), {})
    if "profiles" in doc:
        return doc
    # Pre-2.2 secrets were not bound to an endpoint. Never infer their
    # destination from a different process's environment.
    return dict(rev=doc.get("rev", 0), active="", profiles={},
                legacy="旧版密钥没有绑定地址，请重新确认接口并填写密钥。" if doc.get("secret") else "")


def active(doc):
    return doc["profiles"].get(doc["active"], {})


def selected(p):
    choices = p.get("choices", {})
    return {role: choices.get(role) or ("" if role == "vision" else choices.get("default", ""))
            for role in ROLES}


def ready(p):
    return bool(p.get("verified") and (p.get("local") or unseal(p.get("secret", ""))))


def public_profile(p):
    return {k: p[k] for k in ("base", "protocol", "choices", "verified", "updated", "visionMode")} | {
        "hasKey": bool(p.get("secret")), "local": p["local"]
    }


def describe(doc):
    p = active(doc)
    return dict(
        rev=doc["rev"], active=doc["active"], configured=ready(p), effective=selected(p),
        choices=p.get("choices", {}), verified=p.get("verified", {}), legacy=doc.get("legacy", ""),
        profiles={k: public_profile(v) for k, v in doc["profiles"].items()},
        services=[dict(id=k, label=name, base=base) for k, (name, base) in PRESETS.items()],
        defaultModel=DEFAULT, suggestedBase=oneapi_http.ROOT + "/v1" if oneapi_http.AI_HOST else "",
    )


def provider(doc, role):
    p = active(doc)
    name = selected(p)[role]
    mode = p.get("verified", {}).get(name, {}).get("mode", "")
    connected = bool(name and mode and ready(p))
    return cw._ProviderConfig(
        name=PRESETS.get(doc["active"], ("个人模型服务", ""))[0], kind="vision+text",
        base_url=p.get("base", ""), protocol=p.get("protocol", "chat"), model=name,
        key=unseal(p.get("secret", "")) if connected else "", connected=connected,
        only_images=mode == "image", capability=mode, effort="auto", revision=doc["rev"],
    )


def settings(uid, purpose="writer"):
    doc = read(uid)
    return dict(lang="en", writer_provider="deepseek", vision_provider="gemini",
                source="local" if ready(active(doc)) else "none",
                providers={"gemini": provider(doc, "vision"), "deepseek": provider(doc, purpose)})


def valid_id(value, key):
    name = cw._setting_model(value)
    if (not name or len(name) > 180 or name in {"__proto__", "constructor", "prototype"}
            or (key and (name == key or len(key) >= 8 and key in name))
            or re.search(r"(^sk-|bearer |://)", name, re.I)):
        raise ValueError("模型 ID 无效。请填写服务商提供的模型标识。")
    return name


def model_list(base, key):
    headers = {"Accept": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    opener = cw._DIRECT_HTTP if urlsplit(base).hostname in cw._LOOPBACK else cw._HTTP
    try:
        raw = oneapi_http.fetch(base + "/models", headers, None, 16, opener)
        if len(raw) > oneapi_http.LIMIT:
            raise ValueError
        value = json.loads(raw)
        rows = value if isinstance(value, list) else value.get("data", value.get("models"))
        if not isinstance(rows, list):
            raise ValueError
    except HTTPError as exc:
        exc.close()
        if exc.code in (401, 403):
            raise ValueError("模型列表鉴权失败，请检查密钥或服务权限。") from None
        raise ValueError(f"服务未提供模型列表（HTTP {exc.code}），可直接手填模型 ID。") from None
    except oneapi_http.Problem as exc:
        raise ValueError(str(exc)) from None
    except (AttributeError, TypeError, ValueError, RecursionError):
        raise ValueError("无法识别列表，请手填模型 ID。") from None
    found = set()
    for row in rows:
        if isinstance(row, dict):
            if row.get("enabled") is False:
                continue
            row = row.get("id") or row.get("name")
        try:
            found.add(valid_id(row, key))
        except ValueError:
            continue
    return sorted(found, key=str.casefold)[:2500]


def challenge():
    palette={'red':(255,0,0),'blue':(0,0,255),'yellow':(255,255,0),'green':(0,180,0),'black':(0,0,0),'white':(255,255,255)}
    answer=secrets.SystemRandom().sample(list(palette),4)
    def chunk(kind,data):
        return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data))
    line=b'\x00'+b''.join(bytes(palette[k])*96 for k in answer)
    image=(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!IIBBBBB',384,192,8,2,0,0,0))
           +chunk(b'IDAT',zlib.compress(line*192))+chunk(b'IEND',b''))
    return image,answer

def preview_clip(frames):
    ffmpeg,_=cw.find_ffmpeg(None)
    try:
        return subprocess.run([str(ffmpeg),'-v','error','-f','image2pipe','-framerate','2','-i','pipe:0','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],
            input=frames,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=30,check=True,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout
    except (OSError,subprocess.SubprocessError):raise ValueError('关键帧打包失败。') from None

def video_sample(png):
    ffmpeg,_=cw.find_ffmpeg(None)
    return subprocess.run([str(ffmpeg),'-v','error','-f','image2pipe','-i','pipe:0','-vf','tpad=stop_mode=clone:stop_duration=1',
        '-an','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],
        input=png,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=15,check=True,
        creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout

def verify(item, mode):
    try:
        if mode == "text":
            token = secrets.token_hex(4)
            prompt = "Reply with this code only: " + token
            answer = cw.chat_text("deepseek", item, prompt, 45)
            ok = answer.strip().strip('`"\' ').casefold() == token
        else:
            png, colors = challenge()
            prompt = ('Read these four vertical stripes from left to right. Reply only as JSON '
                      '{"colors":[...]} using lowercase red, blue, yellow, green, black or white.')
            media = ("image/png", png) if mode == "image" else ("video/mp4", video_sample(png))
            raw = cw._call_model("gemini", item, prompt, [media], 60)
            ok = cw._json_text(raw).get("colors") == colors
    except cw._Rejected as exc:
        raise ValueError(getattr(exc, "reason", "") or f"请求被拒绝（HTTP {exc.code}），请核对协议、模型和权限。") from None
    except cw.CopyError as exc:
        raise ValueError(exc.message) from None
    except (OSError, subprocess.SubprocessError):
        raise ValueError("生成测试短片失败，请检查 FFmpeg 或改选图片验证。") from None
    except (AttributeError, ValueError, TypeError):
        ok = False
    if not ok:
        raise ValueError("没有收到正确的测试回执，请核对所选模型的输入能力。")
    return dict(mode=mode, at=stamp())


def configure(uid, payload):
    op = payload.get("action", "read")
    if op == "read":
        return describe(read(uid))
    if op not in ("discover", "apply", "check", "clear"):
        raise ValueError("未知的模型设置操作。")
    with _locks[uid % len(_locks)]:
        doc = read(uid)
        if doc["rev"] != payload.get("rev"):
            raise ValueError("配置已更新，请重新打开个人设置。")
        service = payload.get("service")
        if not isinstance(service, str) or service not in PRESETS:
            raise ValueError("请选择服务商。")
        profiles = doc["profiles"]
        old = profiles.get(service, {})

        def commit():
            doc["rev"] += 1
            doc.pop("legacy", None)
            with connection(True) as c:
                setval(c, _slot(uid), doc)
            return describe(doc)

        if op == "clear":
            profiles.pop(service, None)
            if doc["active"] == service:
                doc["active"] = ""
            return commit()
        protocol = payload.get("protocol", "chat")
        base = endpoint(payload.get("base"), protocol)
        local = urlsplit(base).hostname in cw._LOOPBACK
        fresh = cw._setting_key(payload.get("key"))
        if payload.get("key") and not fresh:
            raise ValueError("请检查密钥中是否含空格或换行。")
        if fresh and len(fresh) >= 8 and fresh in base:
            raise ValueError("密钥只能填在密钥栏。")
        same = base == old.get("base")
        key = fresh or (unseal(old["secret"]) if same else "")
        if not key and (not local or (same and old["secret"])):
            raise ValueError("请填写对应的 API Key。修改地址后需要重新填写，旧密钥不会发送到新地址。")
        if op == "discover":
            return dict(models=model_list(base, key))
        raw = payload.get("choices")
        if not isinstance(raw, dict) or not raw.get("default"):
            raise ValueError("请选择或输入默认模型 ID。")
        choices = {k: valid_id(raw[k], key) for k in ("default", *ROLES) if raw.get(k)}
        mode = payload.get("visionMode", "image")
        if mode not in ("image", "video") or (choices.get("vision") and mode == "video" and protocol == "responses"):
            raise ValueError("请选择图片与关键帧验证。")
        # Keep existing verification only for exactly the same credential and endpoint.
        cache = old["verified"] if same and not fresh and old["protocol"] == protocol and op != "check" else {}
        verified = {}
        for model in dict.fromkeys(choices.values()):
            kind = mode if model == choices.get("vision") else "text"
            if cache.get(model, {}).get("mode") == kind:
                verified[model] = cache[model]
                continue
            item = cw._ProviderConfig(base_url=base, protocol=protocol, model=model, key=key, effort="auto")
            try:
                verified[model] = verify(item, kind)
            except ValueError as exc:
                raise ValueError(f"{model} 验证失败。{exc} 原设置已保留。") from None
        if op == "check":
            return dict(tested=True)
        profiles[service] = dict(base=base, protocol=protocol, choices=choices, verified=verified,
                                 visionMode=mode, local=local, updated=stamp(),
                                 secret=seal(fresh) if fresh else old["secret"] if same else "")
        doc["active"] = service
        return commit()
