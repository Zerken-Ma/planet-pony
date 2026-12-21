"""Import preflight and bounded, non-destructive picture adjustments."""

import json
import math
import shutil
import subprocess
from threading import BoundedSemaphore

slots = BoundedSemaphore(1)
PRESETS = {
    "light": "eq=brightness=0.025:contrast=1.025",
    "color": "eq=saturation=1.06:contrast=1.02",
    "clean": "hqdn3d=1.2:1.2:2:2",
}


def run(binary, args, timeout):
    exe = shutil.which(binary)
    if not exe:
        raise ValueError("请安装 FFmpeg 和 ffprobe 并加入 PATH")
    try:
        return subprocess.run(
            [
                exe,
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                "mov,matroska,webm,image2,jpeg_pipe,png_pipe,webp_pipe",
                *args,
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=timeout,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        raise ValueError("媒体处理失败，请检查文件编码、可用空间或时长") from None


def probe(path):
    with path.open("rb") as stream:
        head = stream.read(16)
    if not (head[4:8] == b"ftyp" or head.startswith(b"\x1aE\xdf\xa3")):
        raise ValueError("无法识别视频容器")
    data = json.loads(
        run(
            "ffprobe",
            [
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height:format=duration",
                "-of",
                "json",
                str(path),
            ],
            30,
        )
    )
    try:
        video = data["streams"][0]
        duration = float(data["format"]["duration"])
        pixels = video["width"] * video["height"]
    except (TypeError, IndexError, ValueError, KeyError):
        raise ValueError("需要有效视频轨道和时长") from None
    if (
        not math.isfinite(duration)
        or not 0 < duration <= 1800
        or not 0 < pixels <= 4096 * 2160
    ):
        raise ValueError("支持时长不超过 30 分钟、分辨率不超过 4K 的视频")
    return duration


def inspect_media(path):
    if path.suffix in (".mp4", ".mov", ".webm"):
        probe(path)
        return "video"
    from PIL import Image

    try:
        with Image.open(path) as im:
            expected = {".png": "PNG", ".webp": "WEBP", ".jpg": "JPEG", ".jpeg": "JPEG"}
            if im.format != expected[path.suffix] or im.width * im.height > 32_000_000:
                raise ValueError()
            im.verify()
    except (OSError, ValueError, Image.DecompressionBombError, SyntaxError):
        raise ValueError("图片格式不符、已损坏或超过 3200 万像素") from None
    return "image"


def optimize(src, dst, preset):
    if not isinstance(preset, str) or preset not in PRESETS:
        raise ValueError("请选择一种画面调整方式")
    if not slots.acquire(blocking=False):
        raise ValueError("已有视频在处理，请稍后重试")
    try:
        before = probe(src)
        run(
            "ffmpeg",
            [
                "-nostdin",
                "-n",
                "-i",
                str(src),
                "-map",
                "0:v:0",
                "-map",
                "0:a:0?",
                "-vf",
                PRESETS[preset] + ",pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v",
                "libx264",
                "-crf",
                "18",
                "-threads",
                "4",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                str(dst),
            ],
            900,
        )
        if abs(probe(dst) - before) > 0.5:
            raise ValueError("输出时长校验未通过，请检查源视频")
    finally:
        slots.release()
