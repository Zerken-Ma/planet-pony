"""Routes for authorized video imports. Keep provider auth on API requests only."""
import hashlib
import json
import re
import subprocess
import time
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from .store import APP_ROOT

NAMES = dict(tiktok='TikTok', instagram='Instagram', youtube='YouTube', x='X',
             xhs='小红书', bilibili='哔哩哔哩', weibo='微博', kuaishou='快手', wechat='微信视频号')
HOSTS = {
    'tiktok': ('tiktokcdn.com','tiktokcdn-us.com','tiktokv.com','tiktokcdn-eu.com','tiktok.com','muscdn.com','byteoversea.com','ibytedtos.com'),
    'instagram': ('cdninstagram.com','fbcdn.net'),
    'youtube': ('googlevideo.com',),
    'x': ('video.twimg.com',),
    'xhs': ('xhscdn.com','xiaohongshu.com'),
    'bilibili': ('bilivideo.com','bilivideo.cn','bilivideo.net','bilibili.com','akamaized.net'),
    'weibo': ('weibocdn.com','weibo.cn','sinaimg.cn'),
    'kuaishou': ('kwaicdn.com','kwai.net','gifshow.com','kuaishou.com','kuaishouzt.com','yximgs.com','ksapisrv.com','kwaivod.com'),
    'wechat': ('finder.video.qq.com','video.qq.com','wxv.qq.com','wx.qpic.cn')
}
REF = {'bilibili':'https://www.bilibili.com/', 'weibo':'https://weibo.com/',
       'xhs':'https://www.xiaohongshu.com/', 'kuaishou':'https://www.kuaishou.com/'}

def route(u):
    """Return service, public canonical URL, ID. Ignore tracking, private and session parameters."""
    if len(u)>2048 or re.search(r'[\s\\\x00-\x1f]',u):return
    try:p=urlsplit(u)
    except ValueError:return
    if p.scheme not in ('http','https'):return
    h=p.netloc.lower()
    path=p.path.rstrip('/')
    q=parse_qs(p.query)
    stable='https://'+h+path
    if h in ('youtube.com','www.youtube.com','m.youtube.com','youtu.be'):
        ident=(q.get('v') or [''])[0] if path=='/watch' else path.split('/')[-1]
        if (h=='youtu.be' or path=='/watch' or path.startswith(('/shorts/','/live/','/embed/'))) and re.fullmatch(r'[\w-]{11}',ident,re.ASCII):
            return 'youtube','https://www.youtube.com/watch?v='+ident,ident
    if h in ('channels.weixin.qq.com','weixin.qq.com','mp.weixin.qq.com'):
        for name in ('object_id','objectId','feedId'):
            if re.fullmatch('[0-9]{5,30}',(q.get(name) or [''])[0]):
                return 'wechat','https://channels.weixin.qq.com/web/pages/feed?object_id='+q[name][0],q[name][0]
        if h=='channels.weixin.qq.com' and path.startswith(('/web/pages/','/platform/')):
            params={k:q[k][0] for k in ('id','eid','export_id','feedid','feedId','nonceId','objectNonceId','finderUserName') if k in q}
            if params:return 'wechat',stable+'?'+urlencode(params),''
    routes=[
        ('tiktok','tiktok.com www.tiktok.com m.tiktok.com',r'/(?:@[^/?#]+/video|v)/(\d+)(?:\.html)?'),
        ('tiktok','vm.tiktok.com vt.tiktok.com www.tiktok.com',r'/(?:t/)?([A-Za-z0-9_-]{5,80})'),
        ('instagram','instagram.com www.instagram.com m.instagram.com',r'/(?:[\w.]+/)?(?:reel|reels|p|tv)/([\w-]+)'),
        ('x','x.com www.x.com twitter.com www.twitter.com mobile.twitter.com',r'/(?:\w+|i/web)/status/(\d+)(?:/video/\d+)?'),
        ('xhs','www.xiaohongshu.com xiaohongshu.com m.xiaohongshu.com',r'/(?:explore|discovery/item|search_result)/([a-zA-Z0-9]+)'),
        ('xhs','xhslink.com xhslink.cn www.xhslink.com',r'/(?:[a-z]/)?([\w-]+)'),
        ('bilibili','www.bilibili.com bilibili.com m.bilibili.com',r'/video/(BV[\w]{10})'),
        ('bilibili','b23.tv',r'/([\w-]+)'),
        ('weibo','weibo.com www.weibo.com m.weibo.cn',r'/(?:detail|status|\d+)/([0-9a-zA-Z]+)'),
        ('kuaishou','v.kuaishou.com www.kuaishou.com kuaishou.com m.kuaishou.com',r'/(?:short-video/|fw/photo/|f/)?([\w-]+)'),
        ('wechat','channels.weixin.qq.com weixin.qq.com',r'/(?:sph|s|r|finder|web/pages/feed)/([\w-]+)')]
    for site,hosts,pattern in routes:
        m=re.fullmatch(pattern,path,re.ASCII)
        if h in hosts.split() and m:
            if site=='bilibili' and (q.get('p') or [''])[0].isdigit():
                stable+='?p='+q['p'][0]
            return site,stable,m[1]

def nodes(value,depth=0):
    if depth>14:return
    if isinstance(value,dict):
        yield value
        for k,v in value.items():
            if k not in ('related','recommend','comments','quoted_status_result','avatar','ads'):
                yield from nodes(v,depth+1)
    elif isinstance(value,list):
        for v in value:yield from nodes(v,depth+1)

def number(v):
    try:return max(0,min(int(v),10**15))
    except (TypeError,ValueError,OverflowError):return 0

def parse(site,share,ident,data,key):
    from . import fetcher as f
    rows=list(nodes(data))
    def first(*keys,default=''):
        return next((x[k] for k in keys for x in rows if isinstance(x.get(k),(str,int,float)) and x[k]!=''),default)
    if site=='wechat' and first('decode_key','decodeKey','encrypt_key'):
        raise f.DownloadError('视频号返回受保护媒体，请从本地导入已获授权的原片。')
    if site=='bilibili' and any(isinstance(r.get('durl'),list) and len(r['durl'])>1 for r in rows):
        raise f.DownloadError('该视频分为多段，请改用本地完整原片。')
    video={}; audio={}; silent=set()
    def add(url,rank=0,kind='video',split=False):
        if not isinstance(url,str):return
        if url.startswith('//'):url='https:'+url
        if url.startswith('http://'):url='https://'+url[7:]
        try:f._media_url(url,key,site)
        except f.DownloadError:return
        if re.search(r'\.(?:jpg|jpeg|png|webp|m3u8|mpd|webm)(?:\?|$)',url,re.I):return
        dst=audio if kind=='audio' else video
        dst[url]=max(dst.get(url,0),rank)
        if split:silent.add(url)
    def media(v,kind='video',split=False,rank=0):
        if isinstance(v,str):add(v,rank,kind,split)
        if isinstance(v,list):
            for e in v:media(e,kind,split,rank)
        if not isinstance(v,dict):return
        mime=str(v.get('mimeType') or v.get('mime_type') or v.get('content_type') or '').lower()
        if 'webm' in mime or 'mpegurl' in mime or 'av01' in mime:return
        if mime.startswith('audio'):kind='audio'
        rank=max(rank,number(v.get('height'))*10**9+number(v.get('bitrate') or v.get('bandwidth') or v.get('bit_rate')))
        for k in ('url','base_url','baseUrl','url_list','src','masterUrl','master_url','playUrl','play_url','play_addr','backupUrl','backup_url'):
            if k in v:media(v[k],kind,split,rank)
    for r in rows:
        if site=='youtube':
            media(r.get('formats'))
            media(r.get('adaptive_formats') or r.get('adaptiveFormats'),split=True)
        elif site=='bilibili':
            media(r.get('durl'))
            if isinstance(r.get('dash'),dict):
                media(r['dash'].get('video'),split=True)
                media(r['dash'].get('audio'),'audio')
        elif site=='instagram':
            media(r.get('video_versions'));media(r.get('video_url'))
        elif site=='x':
            media(r.get('variants'));media(r.get('url_list'))
        elif site=='tiktok':
            media(r.get('play_addr'));media(r.get('bit_rate'));media(r.get('playAddr'))
        elif site=='xhs':
            for k in ('h264','h265','master_url','masterUrl','origin_video_url','video_url'):media(r.get(k))
        elif site=='weibo':
            for i,k in enumerate(('mp4_sd_url','stream_url','mp4_hd_url','stream_url_hd','mp4_720p_mp4','mp4_1080p_mp4','mp4_2k_mp4')):
                media(r.get(k),rank=i)
            for k,v in r.items():
                if k.endswith('P') and 'mp4' in str(v):media(v)
        elif site=='kuaishou':
            for k in ('photoUrl','photo_url','mainMvUrls','playUrl','play_url','video_url','representation','photoH265Url'):
                media(r.get(k))
        elif site=='wechat':
            for k in ('video_url','play_url','download_url','videoUrl'):media(r.get(k))
            if isinstance(r.get('url'),str) and ('urlToken' in r or 'videoPlayLen' in r or 'mediaType' in r):
                media(r['url']+str(r.get('urlToken') or ''))
    sound=max(audio,key=audio.get,default='')
    urls=sorted((u for u in video if u not in silent or sound),key=video.get,reverse=True)
    if not urls:raise f.DownloadError(NAMES[site]+' 未返回可直接保存的 MP4，请检查作品类型与权限，或导入本地视频。')
    raw=first('aweme_id','photo_id','photoId','note_id','video_id','mid','object_id','bvid',default=ident)
    if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}',str(raw)) or (key and key in str(raw)):
        raw=hashlib.sha256(share.encode()).hexdigest()[:20]
    if site=='bilibili' and '?' in share:raw=str(raw)+'_'+share.split('=')[-1][:5]
    caption=first('full_text','text_raw','desc','description','caption','text','title','content')
    text,tags=f._source_caption(caption,key)
    title=f._clean_text(first('title') or caption,256,key)
    author=f._clean_text(first('nickname','screen_name','username','user_name','author_name','name','author'),128,key)
    ms=number(first('duration_ms','length_ms'))
    seconds=(ms/1000 if ms else number(first('duration','video_duration','length_seconds','videoPlayLen'))/(1000 if site in ('tiktok','kuaishou') else 1))
    return f._Media(site+'_'+str(raw),title,author,min(seconds,86400),urls[0],text,tags,tuple(urls),
                    share,site,sound,tuple(silent))

def resolve(queue,job,cfg):
    from . import fetcher as f
    site,url,ident=route(job.share)
    if cfg.key and (cfg.key in url or cfg.key in f.unquote(url)):raise f.DownloadError('请勿在链接中提交凭据。')
    def query(path,**args):
        f._check_cancel(job)
        end=time.monotonic()+f._API_TIMEOUT
        with queue._open(cfg.base_url+'/api/v1/'+path+'?'+urlencode(args),queue._api_headers(cfg),end) as (resp,conn):
            if resp.status!=200:raise f.DownloadError(f'{NAMES[site]} 解析返回 HTTP {resp.status}，请核对链接及接口权限。')
            body=json.loads(queue._api_body(resp,conn,end,job))
        if not isinstance(body,dict) or body.get('code')!=200:raise f.DownloadError('TikHub 未返回有效作品。')
        obj=body.get('data')
        return json.loads(obj) if isinstance(obj,str) else obj
    if site=='bilibili':
        if url.startswith('https://b23.tv/'):
            end=time.monotonic()+15
            with queue._open(url,{'User-Agent':f._USER_AGENT},end) as (resp,_):
                redirected=route(resp.headers.get('Location',''))
            if not redirected or redirected[0]!=site or not redirected[2].startswith('BV'):
                raise f.DownloadError('请粘贴 B 站含 BV 号的完整链接。')
            site,url,ident=redirected
        info=query('bilibili/web/fetch_one_video',bv_id=ident)
        item=next((r for r in nodes(info) if r.get('cid') or r.get('pages')),None)
        if not item:raise f.DownloadError('未找到 B 站视频分集编号。')
        pages=item.get('pages') or [item]
        i=int(parse_qs(urlsplit(url).query).get('p',['1'])[0])-1
        if not 0<=i<len(pages):raise f.DownloadError('B 站分集不存在。')
        data=[info,query('bilibili/web/fetch_video_playurl',bv_id=ident,cid=pages[i]['cid'])]
    else:
        calls={
           'tiktok':('tiktok/app/v3/fetch_one_video_by_share_url',dict(share_url=url)),
           'instagram':('instagram/v2/fetch_post_info',dict(code_or_url=ident)),
           'youtube':('youtube/web_v2/get_video_streams_v2',dict(video_id=ident)),
           'x':('twitter/web/fetch_tweet_detail',dict(tweet_id=ident)),
           'xhs':('xiaohongshu/app_v2/get_note_detail',dict(share_text=url)),
           'kuaishou':('kuaishou/web/fetch_one_video_by_url',dict(url=url)),
           'weibo':('weibo/web_v2/fetch_post_detail',dict(id=ident,is_get_long_text='true')),
           'wechat':('wechat_channels/v2/fetch_video_detail',dict(object_id=ident) if 'object_id=' in url else dict(share_url=url))}
        path,params=calls[site]
        data=query(path,**params)
    return parse(site,url,ident,data,cfg.key)

def check_video(path):
    from . import fetcher as f
    try:
        probe=subprocess.run([str(APP_ROOT/'runtime/ffmpeg/ffprobe.exe'),'-v','error','-protocol_whitelist','file',
                              '-f','mov','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(path)],
                             capture_output=True,timeout=20,creationflags=subprocess.CREATE_NO_WINDOW)
        streams=json.loads(probe.stdout)['streams']
        if not probe.returncode and streams and min(streams[0]['width'],streams[0]['height'])>0:return
    except (OSError,ValueError,KeyError,TypeError,subprocess.SubprocessError):pass
    raise f.DownloadError('文件不含可识别的 MP4 视频轨，请改用本地原片。')

def merge(queue,job,cfg,media,temp):
    from . import fetcher as f
    audio=temp.with_suffix('.audio')
    output=temp.with_suffix('.joined')
    try:
        with audio.open('xb') as fp:queue._media_file(job,cfg,media.audio,fp,True)
        f._check_cancel(job)
        cmd=[str(APP_ROOT/'runtime/ffmpeg/ffmpeg.exe'),'-nostdin','-loglevel','error']
        for file in (temp,audio):cmd+=['-protocol_whitelist','file','-f','mov','-i',str(file)]
        cmd+=['-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart','-f','mp4',str(output)]
        p=subprocess.run(cmd,timeout=100,creationflags=subprocess.CREATE_NO_WINDOW,capture_output=True)
        if p.returncode or not output.is_file() or not 0<output.stat().st_size<=f._MAX_BYTES:
            raise f.DownloadError('音视频合并失败或超过 512 MiB。')
        output.replace(temp)
        return temp.stat().st_size
    except (OSError,subprocess.SubprocessError):
        raise f.DownloadError('音视频合并未完成，请检查磁盘和 FFmpeg。') from None
    finally:
        audio.unlink(missing_ok=True);output.unlink(missing_ok=True)
