"""YouTube v3, public read-only resources. Never persist a request or raw exception."""
from pathlib import Path
import json,re,sqlite3,time,threading
from datetime import datetime,timedelta,timezone
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.parse import urlencode
from urllib.error import HTTPError
from adapters.base import APIError

class _Direct(HTTPRedirectHandler):
    def redirect_request(self,*args):return None

class GoogleError(APIError):
    def __init__(self,message,retry=False):
        super().__init__(message,kind='youtube')
        self.retry=retry

def _dir(d):
    if d is None:
        import appdb
        d=appdb.DATA
    return Path(d)

def _key(d):
    from web.vault import unseal
    try:
        blob=(_dir(d)/'youtube-v3.dpapi').read_text('ascii')
        key=unseal(blob) if blob.startswith('dpapi:') else ''
    except (OSError,ValueError):key=''
    if not re.fullmatch('[A-Za-z0-9_-]{25,150}',key):
        raise GoogleError('本机尚未配置 YouTube 密钥或当前 Windows 用户无法解密')
    return key

def configure(payload):
    """Only the workspace owner can invoke this route. Never echo credentials."""
    from web.vault import seal
    import tempfile
    target = _dir(None) / "youtube-v3.dpapi"
    if payload.get("action") == "clear":
        target.unlink(missing_ok=True)
        return {"configured": False}
    key = payload.get("key")
    if not isinstance(key, str) or not re.fullmatch("[A-Za-z0-9_-]{25,150}", key.strip()):
        raise ValueError("请检查 YouTube Data API v3 密钥格式。")
    encrypted = seal(key.strip())
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        temp.write(encrypted.encode("ascii"))
    try:
        Path(temp.name).replace(target)
    finally:
        Path(temp.name).unlink(missing_ok=True)
    return {"configured": True}


def ready(data_dir=None):
    try:return bool(_key(data_dir))
    except GoogleError:return False

def _day():
    # Windows embedded Python ships without the IANA time-zone database.
    utc=datetime.now(timezone.utc)
    def sunday(month,hour):
        d=utc.replace(month=month,day=1,hour=hour,minute=0,second=0,microsecond=0)
        return d+timedelta(days=(6-d.weekday())%7)
    summer=sunday(3,10)+timedelta(days=7)<=utc<sunday(11,9)
    return (utc-timedelta(hours=7 if summer else 8)).date().isoformat()

def _meter(d,op,search=False):
    db=sqlite3.connect(_dir(d)/'youtube-usage.sqlite3',timeout=8)
    try:
        with db:
            db.execute('CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY, requests INTEGER DEFAULT 0, exhausted INTEGER DEFAULT 0)')
            db.execute('CREATE TABLE IF NOT EXISTS search_usage(day TEXT PRIMARY KEY, requests INTEGER DEFAULT 0, exhausted INTEGER DEFAULT 0)')
            table='search_usage' if search else 'usage'
            day=_day()
            db.execute(f'INSERT OR IGNORE INTO {table}(day) VALUES (?)',(day,))
            if op=='quota':db.execute(f'UPDATE {table} SET exhausted=1 WHERE day=?',(day,))
            if op=='call':
                if not db.execute(f'UPDATE {table} SET requests=requests+1 WHERE day=? AND exhausted=0',(day,)).rowcount:
                    raise GoogleError('YouTube 当天项目配额已用完，太平洋时间零点后重试')
            n,flag=db.execute(f'SELECT requests,exhausted FROM {table} WHERE day=?',(day,)).fetchone()
            return dict(day=day,requests=n,exhausted=bool(flag))
    finally:db.close()

def usage(data_dir=None):
    data=_meter(data_dir,'read')
    data['search']=_meter(data_dir,'read',True)['requests']
    return data

_lock=threading.Lock()
_last=0
def get(resource,params,*,data_dir=None):
    global _last
    if resource not in ('channels','videos','playlistItems','commentThreads','search') or not isinstance(params,dict):
        raise GoogleError('不支持此 YouTube 查询')
    args={k:v for k,v in params.items() if v is not None}
    if any(k.lower() in ('key','access_token','oauth_token','callback') for k in args):
        raise GoogleError('不支持此 YouTube 参数')
    req=Request('https://youtube.googleapis.com/youtube/v3/'+resource+'?'+urlencode(args),
                headers={'X-Goog-Api-Key':_key(data_dir),'Accept':'application/json','User-Agent':'Ark/3'})
    with _lock:
        time.sleep(max(0,0.16-time.monotonic()+_last))
        _meter(data_dir,'call',resource=='search')
        _last=time.monotonic()
    try:
        with build_opener(_Direct()).open(req,timeout=25) as res:
            data=json.loads(res.read(8*1024*1024))
            if not isinstance(data,dict) or 'error' in data:raise ValueError()
            return data
    except HTTPError as ex:
        with ex:
            try:raw=ex.read(32768)
            except OSError:raw=b''
        if ex.code==403 and (b'quotaExceeded' in raw or b'dailyLimitExceeded' in raw):
            _meter(data_dir,'quota',resource=='search')
            raise GoogleError('YouTube 配额已耗尽，太平洋时间零点后重试') from None
        if ex.code==429 or b'rateLimitExceeded' in raw or b'userRateLimitExceeded' in raw:
            raise GoogleError('YouTube 暂时限流',True) from None
        if ex.code in (401,403) or b'API_KEY_INVALID' in raw:
            raise GoogleError('YouTube 拒绝访问，请核对 API 启用状态和密钥限制') from None
        if ex.code==404:raise GoogleError('YouTube 未找到公开资源') from None
        raise GoogleError('YouTube 请求失败 · HTTP '+str(ex.code),ex.code>=500) from None
    except (OSError,ValueError):raise GoogleError('YouTube 网络异常或响应不完整',True) from None
