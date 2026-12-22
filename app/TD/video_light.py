"""Small, non-destructive corrections for original or licensed footage."""
from __future__ import annotations
import math,shutil,secrets,subprocess,json,os,time
from pathlib import Path
from dataclasses import dataclass

def find_ffmpeg(explicit=None):
    root=Path(__file__).resolve().parent/'runtime'/'ffmpeg'
    def locate(tool):
        exe=tool+'.exe' if os.name=='nt' else tool
        if (root/exe).is_file():return str(root/exe)
        return shutil.which(exe) or str(root/exe)
    return explicit or locate('ffmpeg'), locate('ffprobe')

@dataclass
class MediaInfo:
    duration: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 30.0
    vcodec: str = ""
    acodec: str = ""
    n_audio: int = 0
    bitrate: int = 0
    audio_duration: float = 0.0   # 音轨自身时长，用于音画同步自检


def probe(ffprobe: str, path: Path) -> MediaInfo:
    cmd = [ffprobe, "-v", "error", "-protocol_whitelist", "file", "-print_format", "json",
           "-show_format", "-show_streams", str(path)]
    r = subprocess.run(cmd, timeout=30,capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise RuntimeError(f"ffprobe 失败: {r.stderr.strip()[:400]}")
    data = json.loads(r.stdout or "{}")
    info = MediaInfo()
    fmt = data.get("format", {})
    info.duration = float(fmt.get("duration") or 0.0)
    info.bitrate = int(float(fmt.get("bit_rate") or 0))
    for s in data.get("streams", []):
        if s.get("codec_type") == "video" and not info.width:
            info.width = int(s.get("width") or 0)
            info.height = int(s.get("height") or 0)
            info.vcodec = s.get("codec_name", "")
            rate = s.get("avg_frame_rate") or s.get("r_frame_rate") or "30/1"
            num, _, den = rate.partition("/")
            try:
                info.fps = float(num) / float(den or 1) if float(den or 1) else 30.0
            except (ValueError, ZeroDivisionError):
                info.fps = 30.0
            if not info.duration:
                info.duration = float(s.get("duration") or 0.0)
        elif s.get("codec_type") == "audio":
            info.n_audio += 1
            info.acodec = info.acodec or s.get("codec_name", "")
            try:
                ad = float(s.get("duration") or 0.0)
            except (TypeError, ValueError):
                ad = 0.0
            if ad > info.audio_duration:
                info.audio_duration = ad
    if info.duration <= 0:
        raise RuntimeError("读不到视频时长，文件可能损坏")
    if not math.isfinite(info.duration) or not info.width or not info.height:
        raise ValueError('请选择含画面且时长有效的视频。')
    return info

FILTERS={'balanced':'eq=contrast=1.02:saturation=1.025','light':'eq=brightness=0.025:contrast=1.02',
         'clean':'hqdn3d=1.2:1.2:2:2','color':'eq=saturation=1.06','custom':'null'}

def run_one(src, out_dir, plan, ff, fp, progress, cancelled):
    info=probe(fp,src)
    mode=plan['mode']
    out=out_dir/('Pony-'+time.strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(5)+'.mp4')
    temp=out.with_suffix('.part.mp4')
    cmd=[ff,'-nostdin','-v','error','-n','-protocol_whitelist','file','-i',str(src),
         '-map','0:v:0','-map','0:a:0?','-vf',FILTERS[mode]+',pad=ceil(iw/2)*2:ceil(ih/2)*2',
         '-c:v','libx264','-threads','4','-preset','veryfast','-crf',str(plan['crf']),
         '-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',
         '-progress','pipe:1',str(temp)]
    if cancelled.is_set():raise ValueError('已取消')
    try:
        with subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                              text=True,encoding='utf8',errors='replace',creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)) as proc:
            try:
                progress(dict(pid=proc.pid,stage='encode',pct=1))
                for line in proc.stdout:
                    if cancelled.is_set():raise ValueError('已取消')
                    if line.startswith('out_time_us='):
                        v=line.split('=',1)[1].strip()
                        if v.isdigit():progress(dict(stage='encode',pct=min(96,int(v)/10000/info.duration)))
                if proc.wait()!=0:raise ValueError('画面优化失败，请检查视频、编码器和磁盘空间。')
            finally:
                if proc.poll() is None:proc.kill()
        if cancelled.is_set():raise ValueError('已取消')
        check=probe(fp,temp)
        if abs(info.duration-check.duration)>max(.5,info.duration*.002) or info.n_audio and not check.n_audio:
            raise ValueError('成片时长或音轨检查失败，原片已保留。')
        if cancelled.is_set():raise ValueError('已取消')
        temp.replace(out)
        return dict(ok=True,output=str(out),verdict='已校验',audio_gap_s=round(abs(info.duration-check.duration),3))
    finally:
        temp.unlink(missing_ok=True)
