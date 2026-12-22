"""Local image similarity for duplicate asset warnings."""
from __future__ import annotations

import math
import subprocess
import tempfile
from pathlib import Path

# 8x8 DCT-II cosine table, precomputed once.
_COS = [
    [math.cos((2 * x + 1) * u * math.pi / 16.0) for x in range(8)]
    for u in range(8)
]


def _gray_still(ffmpeg: str, src: Path, t: float, size: int = 32) -> list[int]:
    """Grab one frame at `t` seconds as a size x size grayscale pixel list."""
    return _gray_still_dims(ffmpeg, src, t, size, size)


def _gray_still_dims(ffmpeg: str, src: Path, t: float, w: int, h: int) -> list[int]:
    """Grab one frame at `t` seconds as a w x h grayscale pixel list."""
    with tempfile.TemporaryDirectory() as td:
        out = Path(td) / "f.pgm"
        cmd = [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
            "-ss", f"{max(t, 0):.3f}", "-i", str(src),
            "-frames:v", "1",
            "-vf", f"scale={w}:{h}:flags=area,format=gray",
            "-f", "image2", "-c:v", "pgm", str(out),
        ]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        if r.returncode != 0 or not out.exists():
            raise RuntimeError(f"frame grab failed at t={t}: {r.stderr.strip()[:300]}")
        raw = out.read_bytes()
    # PGM: ASCII header "P5\n<w> <h>\n<maxval>\n" then binary bytes.
    fields, idx = [], 0
    data = raw
    while len(fields) < 4:
        # skip whitespace / comments
        while idx < len(data) and data[idx : idx + 1].isspace():
            idx += 1
        if data[idx : idx + 1] == b"#":
            while idx < len(data) and data[idx : idx + 1] not in (b"\n", b"\r"):
                idx += 1
            continue
        start = idx
        while idx < len(data) and not data[idx : idx + 1].isspace():
            idx += 1
        fields.append(data[start:idx])
    idx += 1  # single whitespace after maxval
    pixels = list(data[idx : idx + w * h])
    if len(pixels) != w * h:
        raise RuntimeError("PPM payload shorter than expected")
    return pixels


def phash(ffmpeg: str, src: Path, t: float) -> int:
    """64-bit DCT perceptual hash of the frame at time t."""
    px = _gray_still(ffmpeg, src, t, size=32)
    # 32x32 -> 8x8 by 4x4 box averaging, matching the classic pHash pipeline.
    small = []
    for y in range(8):
        for x in range(8):
            acc = 0
            for dy in range(4):
                row = (y * 4 + dy) * 32
                for dx in range(4):
                    acc += px[row + x * 4 + dx]
            small.append(acc / 16.0)

    coef = []
    for u in range(8):
        for v in range(8):
            s = 0.0
            for y in range(8):
                cy = _COS[v][y]
                base = y * 8
                for x in range(8):
                    s += small[base + x] * _COS[u][x] * cy
            coef.append(s)
    # Drop the DC term; threshold against the median of the remaining 63.
    rest = coef[1:]
    ordered = sorted(rest)
    med = ordered[len(ordered) // 2]
    bits = 0
    for i, c in enumerate(rest):
        if c > med:
            bits |= 1 << i
    return bits


