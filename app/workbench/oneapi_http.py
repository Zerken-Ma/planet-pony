"""OneAPI requests use the Windows certificate store. Never follow redirects or replay an accepted POST."""
import os, ssl, socket, io, ctypes, time
from urllib.error import HTTPError, URLError
from urllib.request import Request
from http.client import HTTPException

import re
AI_HOST=os.environ.get('PONY_AI_HOST','').lower().strip()
if not re.fullmatch(r'[a-z0-9][a-z0-9.-]*[a-z0-9]',AI_HOST):AI_HOST=''
ROOT='https://'+(AI_HOST or 'personal.invalid')
LIMIT=4194304

class Problem(OSError):
    def __init__(self,text,may_retry=False):
        super().__init__(text)
        self.may_retry=may_retry

def diagnosis(exc, sent=False):
    if isinstance(exc,Problem):return exc
    e=getattr(exc,'reason',exc)
    n=getattr(e,'winerror',None)
    if isinstance(e,ssl.SSLCertVerificationError) or n in (12037,12038,12045,12057,12170,12175,12179):
        return Problem('模型网关证书校验失败。请检查系统时间、本机网络和受信任证书。')
    if isinstance(e,(ssl.SSLError,ConnectionResetError,ConnectionAbortedError)) or n in (12030,12157):
        return Problem('与个人模型服务 的安全连接被中断。请确认已接入本机网络后重试。',not sent)
    if isinstance(e,TimeoutError) or n==12002:
        return Problem('个人模型服务 请求超时，请稍后重试。')
    if isinstance(e,socket.gaierror) or n==12007:
        return Problem('解析不到模型网关地址。请检查本机网络或 VPN。',not sent)
    if n in (12166,12167,12178,12180):
        return Problem('Windows 代理无法连接模型网关，请检查代理设置。',not sent)
    if isinstance(e,HTTPException) or sent:return Problem('模型网关响应中断，请稍后重试。')
    return Problem('未能连接个人模型服务，请检查本机网络或代理后重试。',n==12029)

PUBLIC_DOMAINS=frozenset(('www.gettktrends.com','sourcevine.io','slashloop.dev','news.google.com','www.bing.com','trends.google.com','kworb.net','trends24.in','superkreator.ai',
    'geocoding-api.open-meteo.com','api.open-meteo.com'))
def public_get(host,path):
    # Public lookups never inherit the model gateway's auth, proxy credentials or cookies.
    if host not in PUBLIC_DOMAINS or not path.startswith('/') or path.startswith('//') or len(path)>1500 or any(ord(c)<33 or ord(c)>126 or c in ('\\','#') for c in path):
        raise ValueError('该检索地址不可用。')
    headers={'Accept':'text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.2','Cache-Control':'no-cache','Pragma':'no-cache','Accept-Encoding':'identity'}
    return _windows(path,headers,None,7,host)

def _windows(path, headers, data, seconds, public_host=None):
    if public_host is not None:
        if public_host not in PUBLIC_DOMAINS or data is not None or set(headers)-{'Accept','Cache-Control','Pragma','Accept-Encoding'}:
            raise ValueError('请只使用公开检索。')

    from ctypes import wintypes as w
    dll=ctypes.WinDLL('winhttp.dll',use_last_error=True)
    P,U,T,B=ctypes.c_void_p,w.DWORD,w.LPCWSTR,w.BOOL
    ptr=ctypes.POINTER(U)
    def define(name,restype,*types):
        fn=getattr(dll,'WinHttp'+name)
        fn.argtypes=types;fn.restype=restype
        return fn
    create=define('Open',P,T,U,T,T,U)
    connect=define('Connect',P,P,T,w.WORD,U)
    request=define('OpenRequest',P,P,T,T,T,T,P,U)
    timeouts=define('SetTimeouts',B,P,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int)
    setting=define('SetOption',B,P,U,P,U)
    send=define('SendRequest',B,P,T,U,P,U,U,ctypes.c_size_t)
    receive=define('ReceiveResponse',B,P,P)
    status=define('QueryHeaders',B,P,U,T,P,ptr,ptr)
    read=define('ReadData',B,P,P,U,ptr)
    close=define('CloseHandle',B,P)
    handles=[];sent=False
    def check(x):
        if not x:raise ctypes.WinError(ctypes.get_last_error())
        return x
    def keep(x):
        handles.append(check(x))
        return x
    try:
        # Use the configured WinHTTP system proxy and Schannel.
        session=keep(create('Ark/3',0,None,None,0))
        check(timeouts(session,5000,8000,min(90000,seconds*1000),seconds*1000))
        conn=keep(connect(session,public_host or AI_HOST,443,0))
        req=keep(request(conn,'GET' if data is None else 'POST',path,None,None,None,0x00800000))
        for option,value in ((88,0),(77,2),(63,5)):
            # Never redirect, never supply integrated credentials, no cookies.
            word=U(value);check(setting(req,option,ctypes.byref(word),4))
        raw=''.join(k+': '+v+'\r\n' for k,v in headers.items())
        size=len(data) if data else 0
        check(send(req,raw,len(raw),data,size,size,0))
        sent=True
        check(receive(req,None))
        code=U();length=U(4)
        check(status(req,19|0x20000000,None,ctypes.byref(code),ctypes.byref(length),None))
        buf=ctypes.create_string_buffer(65536);piece=U()
        out=bytearray();limit=((1024*1024 if public_host else LIMIT)+1) if code.value==200 else 16384
        while len(out)<limit:
            check(read(req,buf,min(len(buf),limit-len(out)),ctypes.byref(piece)))
            if not piece.value:break
            out.extend(buf.raw[:piece.value])
        if code.value!=200:raise HTTPError(('https://'+public_host if public_host else ROOT)+path,code.value,'OneAPI',{},io.BytesIO(out))
        return bytes(out)
    except HTTPError:raise
    except OSError as e:
        if public_host:raise Problem('公开来源暂时无法连接。') from None
        raise diagnosis(e,sent) from None
    finally:
        for handle in reversed(handles):close(handle)

def fetch(url,headers,data,seconds,opener):
    for k,v in headers.items():
        if not isinstance(v,str) or any(ord(ch)<32 or ord(ch)>126 for ch in v):
            raise Problem('密钥格式有误，请检查是否含空格或换行。')
    internal=url in (ROOT+'/v1/models',ROOT+'/v1/chat/completions')
    if internal and not AI_HOST:raise Problem('请先设置个人模型服务域名 PONY_AI_HOST')
    if internal and os.name=='nt':
        try:return _windows(url[len(ROOT):],headers,data,int(seconds))
        except Problem as e:
            if not e.may_retry:raise
            # Only a failure before the secure connection can be retried.
            time.sleep(.3)
    try:
        with opener.open(Request(url,data=data,headers=headers),timeout=seconds) as response:
            return response.read(LIMIT+1)
    except HTTPError:raise
    except (OSError,URLError,HTTPException) as exc:raise diagnosis(exc,True) from None
