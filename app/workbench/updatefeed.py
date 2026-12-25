"""Verified, opt-in desktop updates transported inside the authorized team snapshot."""
import base64,hashlib,json,os,re,subprocess,sys
from pathlib import Path
import appdb as a

PUBLIC=''
LIMIT=4000000
def digest(raw):return hashlib.sha256(raw).hexdigest()
def canonical(info):return json.dumps(info,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()
def verify(raw):
    if not isinstance(raw,bytes) or len(raw)>LIMIT:raise ValueError('更新包过大。')
    import teamsync
    signing=teamsync.crypto()[2]
    try:
        doc=json.loads(raw)
        info=doc['info']
        signing.VerifyKey(bytes.fromhex(PUBLIC)).verify(canonical(info),bytes.fromhex(doc['signature']))
        binary=base64.b64decode(doc['binary'],validate=True)
        if (set(doc)!={'info','signature','binary'} or info['product']!='Ark-个人工作区-win64-v1'
            or not binary.startswith(b'MZ') or digest(binary)!=info['sha256']
            or any(not re.fullmatch('[0-9a-f]{10}',info[k]) for k in ('base','version'))
            or any(not re.fullmatch('[0-9a-f]{14}',info[k]) for k in ('before','after'))
            or not isinstance(info['notes'],str)):raise ValueError()
        return info,binary
    except Exception:raise ValueError('发行签名或补丁内容校验失败，请重新获取更新包。') from None

def published():return a.DATA/'published.arkupd'

def load_notice():
    path=published()
    if path.stat().st_size>LIMIT*3:raise ValueError('发布记录异常。')
    notice=json.loads(path.read_bytes())
    info,exe=verify(canonical(notice['package']))
    if notice['target']!='all' and not re.fullmatch('[a-f0-9]{20}',notice['target']):raise ValueError('接收设备异常。')
    return notice,info,exe

def attach(doc,clients):
    import teamsync
    try:
        if not published().is_file():return ''
        notice,info,_=load_notice()
        target=notice['target']
        if target=='all':
            doc['ext']['programUpdate']=notice['package']
        else:
            matches=[row for key,row in clients.items() if key[:20]==target]
            if len(matches)!=1 or digest(bytes.fromhex(matches[0]['public']))!=notice['pin']:return ''
            # The shared snapshot contains only an opaque, device-sealed update.
            # The seal was made at confirmation time. No per-device label is shared.
            doc['ext']['sealedUpdate']=notice['sealed']
        return notice['receipt']
    except (ValueError,TypeError,KeyError,OSError):return ''

def stage(folder,doc):
    ext=doc.get('ext')
    if not isinstance(ext,dict):return
    if 'sealedUpdate' in ext:
        import teamsync
        box=ext.pop('sealedUpdate')
        ext.pop('programUpdate',None)
        if not (a.DATA/'internet.device').is_file():return
        try:
            if not isinstance(box,str) or len(box)>LIMIT*2:return
            key,_=teamsync.device()
            raw=teamsync.crypto()[0].SealedBox(key).decrypt(base64.b64decode(box,validate=True))
            verify(raw)
        except Exception:return
    elif 'programUpdate' in ext:raw=canonical(ext.pop('programUpdate'))
    else:return
    if len(raw)<=LIMIT:(folder/'member.arkupd').write_bytes(raw)

def prepare(raw,recipient,confirm):
    import teamsync,secrets
    info,_=verify(raw)
    if canonical(json.loads(raw))!=raw:raise ValueError('仅可分发规范的签名发行文件。')
    if recipient!='all':
        raise ValueError('正式更新面向全体已授权设备，请刷新版本管理后重新确认。')
    if not (a.DATA/'internet.host').is_file():raise ValueError('请先配置团队同步。')
    label='全部已授权设备（含后续新增设备）'
    stamp=digest(canonical([digest(raw),'all',label,'']))
    if confirm:
        if stamp!=confirm:raise ValueError('更新文件已变动，请重新核对。')
        notice=dict(target='all',label=label,pin='',receipt=secrets.token_hex(16),package=json.loads(raw))
        teamsync.atomic(published(),canonical(notice))
        teamsync.WAKE.set()
    return dict(info,confirm=stamp,label=label)

def dispatch(d):
    raise PermissionError('请通过公开仓库更新')
    import teamsync,syncdesk,systemdesk
    op=d['action']
    host=syncdesk.collector()
    if op in ('releasePublish','releaseRemove'):
        if not host:raise PermissionError('仅采集机可管理团队版本。')
        if op=='releaseRemove':
            if d.get('confirm')!='remove':raise ValueError('请确认撤下。')
            published().unlink(missing_ok=True)
            teamsync.WAKE.set()
            return True
        p=Path(d.get('path','').strip().strip('"'))
        if not re.fullmatch('[a-zA-Z]:',p.drive) or not p.is_absolute() or p.suffix.lower()!='.arkupd' or not p.is_file() or p.stat().st_size>LIMIT:
            raise ValueError('请填写本机 .arkupd 文件的完整路径。')
        return prepare(p.read_bytes(),d.get('recipient','all'),d.get('confirm'))
    path=published() if host else syncdesk.client_base()/'member.arkupd'
    if not path.is_file():
        if op=='releaseLaunch':raise ValueError('本地没有更新包。')
        return dict(available=False,message='尚未发布更新。' if host else '最近一次团队同步中没有更新包。请核对团队同步状态。')
    if host:
        if op!='releaseStatus':raise PermissionError()
        notice,info,_=load_notice()
        state=teamsync.state()
        clients=teamsync.private('internet.host')['clients']
        done=(state.get('updateReceipt')==notice['receipt'] and
              state.get('updateAudience')==teamsync.audience(clients))
        msg=(f'服务器已接收，覆盖 {len(clients)} 台设备，尚无安装回执' if done else '请等待下一次团队同步')
        if state.get('updateOversize')==notice['receipt']:
            msg='同步包过大，补丁未送达。请先用免同步版更新。'
        return dict(info,available=False,submitted=done,message=notice['label']+' · '+info['version']+' · '+msg)
    if path.stat().st_size>LIMIT:raise ValueError('更新包大小异常。')
    info,exe=verify(path.read_bytes())
    current=systemdesk.version()
    ok=not host and current==info['before']
    if op=='releaseLaunch':
        if not ok or d.get('confirm')!=info['sha256']:raise ValueError('版本状态已变动，请重新检查。')
        pending=getattr(sys.modules['__main__'],'pending',None)
        if pending and pending():raise ValueError('还有任务进行中，请完成后再更新。')
        root=a.ROOT.parents[1]
        if not (root/'PathPony.exe').is_file():raise ValueError('请在正式安装目录更新。')
        tool=a.DATA/('PathPony更新-'+info['version']+'.exe')
        teamsync.atomic(tool,exe)
        if digest(tool.read_bytes())!=info['sha256']:raise ValueError('落盘校验失败。')
        subprocess.Popen([str(tool),str(root)],cwd=root,shell=False)
        return True
    msg=('已设置下次同步分发' if host else '可更新' if ok else '已是此版本' if current==info['after'] else '当前版本与补丁不匹配，请联系管理员')
    return dict(info,available=ok,message=msg+' · '+info['base']+' → '+info['version']+'。'+info['notes'])
