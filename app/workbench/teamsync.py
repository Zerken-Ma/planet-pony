"""Signed one-way distribution. Secrets are local to the Windows user."""
import contextlib,hashlib,json,gzip,os,re,secrets,struct,sys,time,threading,tempfile,sqlite3
import urllib.request as http,urllib.error as errors
from http.client import HTTPException
from urllib.parse import urlsplit
from pathlib import Path
from datetime import timedelta
ROOT=Path(__file__).resolve().parent
if __name__=='__main__':sys.path[:0]=[str(ROOT),str(ROOT.parent/'TD')]
import appdb as a, syncdesk as desk, feed
from web.vault import seal,unseal
URL=''
SIGNER=''
# A single configured trust domain. Display names never select a server or a key.
TEAM='个人工作区'
LOCK=threading.RLock()
WAKE=threading.Event()
def crypto():
    vendor=str(ROOT/'vendor')
    if vendor not in sys.path:sys.path.insert(0,vendor)
    from nacl import public,secret,signing
    return public,secret,signing
def sha(data):return hashlib.sha256(data).hexdigest()
def atomic(path,buf):
    with tempfile.NamedTemporaryFile(dir=path.parent,suffix='.tmp',delete=False) as f:
        tmp=Path(f.name);f.write(buf);f.flush();os.fsync(f.fileno())
    try:os.replace(tmp,path)
    finally:tmp.unlink(missing_ok=True)
def store(name,doc):
    atomic(a.DATA/name,seal(a.pack(doc)).encode('ascii'))
def private(name):
    s=(a.DATA/name).read_text('ascii')
    if not s.startswith('dpapi:'):raise ValueError()
    return json.loads(unseal(s))
def state():
    try:return json.loads((a.DATA/'internet.state').read_text('utf8'))
    except (ValueError,OSError):return {}
def mark(phase,**items):
    s={**state(),**items,'phase':phase,'checked':a.stamp()}
    atomic(a.DATA/'internet.state',a.pack(s).encode('utf8'))
def device():
    with LOCK:
        if not (a.DATA/'internet.device').is_file():
            store('internet.device',dict(token=secrets.token_hex(32),secret=bytes(crypto()[0].PrivateKey.generate()).hex()))
        d=private('internet.device')
    key=crypto()[0].PrivateKey(bytes.fromhex(d['secret']))
    return key,d['token']
def device_id(token):return sha(token.encode())
def clean_name(name):
    if not isinstance(name,str) or not name.strip() or len(name)>40 or not desk.guard(name) or re.search(r'[<>\x00-\x1f\u202a-\u202e\u2066-\u2069]',name):
        raise ValueError('请填写有效的姓名。')
    return name.strip()
def computer_name():
    # Read the short Windows computer name. No domain, username or network lookup.
    import ctypes
    if sys.platform!='win32':return ''
    name=ctypes.create_unicode_buffer(16)
    size=ctypes.c_ulong(len(name))
    if not ctypes.windll.kernel32.GetComputerNameW(name,ctypes.byref(size)):return ''
    return clean_name(name.value)

def apply(name,team=TEAM):
    if team!=TEAM:raise ValueError('当前仅支持已配置的团队，请刷新页面。')
    applicant=clean_name(name)
    machine=computer_name()
    if not machine:raise ValueError('未能读取本机计算机名，请检查 Windows 设置后重试。')
    limit=40-3-len(machine)
    if len(applicant)>limit:raise ValueError(f'姓名请控制在 {limit} 个字符以内。')
    who=clean_name(applicant+' · '+machine)
    key,token=device()
    public,_,signing=crypto()
    verify=signing.VerifyKey(bytes.fromhex(SIGNER))
    box=public.SealedBox(verify.to_curve25519_public_key())
    payload=box.encrypt(a.pack(dict(id=device_id(token),public=bytes(key.public_key).hex(),name=who,team=TEAM)).encode())
    try:response=request('apply',token,payload)
    except (Offline,Denied):raise ValueError('暂时没有连上团队服务，请联网后重新申请。') from None
    with LOCK:
        item=private('internet.device')
        item.update(requested=True,name=who,applicant=applicant,machine=machine)
        store('internet.device',item)
        mark('starting' if response.get('approved') else 'waiting')
        WAKE.set()
def inbox(cfg):
    public,_,signing=crypto()
    box=public.SealedBox(signing.SigningKey(bytes.fromhex(cfg['sign'])).to_curve25519_private_key())
    items=[]
    for x in request('inbox',cfg['token'])['rows']:
        try:
            raw=bytes.fromhex(x['sealed'])
            if sha(raw)!=x['ticket']:continue
            obj=json.loads(box.decrypt(raw))
            if obj.get('team',TEAM)!=TEAM:continue
            i=obj['id']
            if i!=x['id'] or not re.fullmatch('[a-f0-9]{64}',i) or i in cfg['clients']:continue
            key=public.PublicKey(bytes.fromhex(obj['public']))
            public.SealedBox(key).encrypt(b'check')
            from datetime import datetime
            items.append(dict(name=clean_name(obj['name']),public=obj['public'],id=i,ticket=x['ticket'],
                              at=datetime.fromtimestamp(x['at']/1000,a.CN).isoformat(timespec='seconds')))
        except Exception:continue
    return items
def pending_list(cfg):
    return [dict(id=x['id'][:20],ticket=x['ticket'][:24],name=x['name'],at=x['at']) for x in inbox(cfg)]
class Denied(Exception):pass
class Offline(Exception):pass
class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self,*args):return None
def request(route,token,body=b'',version=''):
    raise Offline('本地工作区已关闭旧版团队联网')
    proxy=urlsplit(http.getproxies().get('https','')).hostname
    local=proxy in ('127.0.0.1','::1','localhost')
    # Try the configured network if the direct connection on a local proxy PC fails.
    for i in range(2):
        try:return exchange(route,token,body,version,local and i==0,i)
        except (HTTPException,OSError,errors.URLError,TimeoutError):
            if i:raise Offline() from None
        except Offline as exc:
            if i or not exc.args or exc.args[0] not in (408,500,502,503,504):raise
        time.sleep(.45)
def exchange(route,token,body,version,direct,attempt):
    if route not in ('owner','push','check','pull','inbox','refuse','apply','note','notes','noted'):raise ValueError()
    headers={'X-Ark-Device':token,'Content-Type':'application/octet-stream','User-Agent':'ArkDesktop/3'}
    if version:headers['X-Ark-Version']=version
    req=http.Request(URL+'/v1/'+route,data=body,headers=headers,method='POST')
    limit=65000000 if route=='pull' else 1000000 if route in ('inbox','notes') else 8192
    try:
        opener=http.build_opener(NoRedirect(),*([http.ProxyHandler({})] if direct else []))
        with opener.open(req,timeout=(24 if route in ('push','pull') else 7)+attempt*4) as res:
            if res.status!=200 or res.geturl()!=req.full_url:raise Offline()
            buf=res.read(limit+1)
            if len(buf)>limit:raise ValueError()
            if route=='pull':
                if res.headers.get_content_type()!='application/octet-stream':raise Offline()
                return buf
            if res.headers.get_content_type()!='application/json':raise Offline()
            data=json.loads(buf)
            if data.get('v')!=1:raise Offline()
            return data
    except errors.HTTPError as e:
        if e.code==403 and route in ('check','pull') and e.headers.get_content_type()=='application/json':
            obj=json.loads(e.read(1024))
            if obj.get('v')==1:raise Denied(obj.get('state','unpaired')) from None
        raise Offline(e.code) from None

def packet(doc,config,previous):
    public,secret,signing=crypto()
    signer=signing.SigningKey(bytes.fromhex(config['sign']))
    if bytes(signer.verify_key).hex()!=SIGNER:raise PermissionError()
    sk=secrets.token_bytes(secret.SecretBox.KEY_SIZE)
    if config['clients'] and desk.collector() and 'people' in doc:
        doc=desk.registry.with_team_cards(doc,secret.SecretBox(sk))
    body=bytes(signer.sign(bytes(secret.SecretBox(sk).encrypt(gzip.compress(a.pack(doc).encode(),compresslevel=4)))))
    if len(body)>64000000:raise ValueError()
    wrapped={i:public.SealedBox(public.PublicKey(bytes.fromhex(r['public']))).encrypt(sk).hex() for i,r in config['clients'].items()}
    v=sha(body)
    meta=a.pack(dict(v=1,keys=wrapped,version=v,previous=previous)).encode()
    return v,struct.pack('>I',len(meta))+meta+body
def unpack(info,buf,key):
    if not secrets.compare_digest(sha(buf),info['version']):raise ValueError()
    public,secret,signing=crypto()
    box=signing.VerifyKey(bytes.fromhex(SIGNER)).verify(buf)
    raw=public.SealedBox(key).decrypt(bytes.fromhex(info['wrapped']))
    return secret.SecretBox(raw).decrypt(box)
def receive():
    key,token=device()
    info=request('check',token)
    v=info['version']
    if not re.fullmatch('[0-9a-f]{64}',v):raise ValueError()
    if state().get('version')!=v or not desk.stamp():
        buf=unpack(info,request('pull',token,version=v),key)
        with tempfile.TemporaryDirectory(dir=a.DATA) as tmp:
            path=Path(tmp)/desk.NAME
            path.write_bytes(buf)
            desk.receive(True,path)
    if not desk.stamp():raise ValueError()
    desk.apply_roster()
    mark('online',version=v,success=desk.stamp())

def revision():
    with a.connection() as c:
        rev=(feed.revision(),tuple(c.execute('select max(changed),sum(revision) from registrations').fetchone()),c.execute('select max(id) from roster_events').fetchone()[0],
             tuple(c.execute('select max(closed),count(*) from jobs where closed is not null').fetchone()))
        import systemdesk
        import updatefeed
        update=updatefeed.published()
        try:revision_id=update.stat().st_mtime_ns
        except OSError:revision_id=0
        rev+=('team-cards-v1','usage-v1',a.get(c,'capture.pauseHistory',{}))
        rev+=(systemdesk.sync_revision(c),revision_id)
    kw=a.DATA/'keywords.sqlite3'
    if kw.is_file():
        with contextlib.closing(sqlite3.connect(kw.resolve().as_uri()+'?mode=ro',uri=True)) as db:
            names={x[0] for x in db.execute("select name from sqlite_master where type='table'")}
            # Older boards may predate the collector clock. Source stamp can
            # drive versioning, but never supplies a collection time to the UI.
            fields={r[1] for r in db.execute('pragma table_info(boards)')}
            if fields:
                clock='max(at)' if 'at' in fields else 'max(stamp)'
                rev+=tuple(db.execute('select '+clock+',max(rowid),count(*) from boards').fetchone())
            for tab in ('batches','public_daily'):
                if tab in names:
                    row=db.execute('select at,phase from '+tab+' order by at desc,rowid desc limit 1').fetchone()
                    rev+=((tab,tuple(row) if row else None),)
            if 'zh' in names:rev+=tuple(db.execute('select max(rowid),count(*) from zh').fetchone())
    aux=desk.home()/'公开热词.arkwords'
    return sha(repr((rev,aux.stat().st_mtime_ns if aux.exists() else 0,(a.DATA/'internet.host').stat().st_mtime_ns)).encode())
def audience(clients):
    # Rebuild the authorized envelope even when the business snapshot is unchanged.
    return sha(a.pack(sorted((key,row['public']) for key,row in clients.items())).encode())

def upload(force=False):
    if not desk.collector():raise PermissionError()
    if not (a.DATA/'internet.host').is_file():
        desk.publish();return
    cfg=private('internet.host')
    with a.connection() as c:ready=c.execute("select 1 from sqlite_master where type='table' and name='roster_events'").fetchone()
    if not ready:
        with a.connection(True) as c:desk.registry.schema(c)
    group=audience(cfg['clients'])
    s=state();source=sha((revision()+group).encode())
    if not force and source==s.get('revision') and s.get('phase')=='online' and time.time()-s.get('probe',0)<600:return
    remote=request('owner',cfg['token'])
    if not force and source==s.get('revision') and s.get('version')==remote['version']:
        mark('online',probe=time.time());return
    doc=desk.collect()
    if cfg!=private('internet.host'):
        WAKE.set()
        return
    if feed.source()==a.LOCAL_HISTORY and not (a.DATA/'collector.local').exists():raise ValueError()
    desk.publish(doc)
    import updatefeed
    receipt=updatefeed.attach(doc,cfg['clients'])
    oversized=''
    try:v,data=packet(doc,cfg,remote['version'])
    except ValueError:
        if not receipt:raise
        oversized=receipt
        receipt=''
        doc['ext'].pop('programUpdate',None)
        doc['ext'].pop('sealedUpdate',None)
        v,data=packet(doc,cfg,remote['version'])
    response=request('push',cfg['token'],data)
    if response['version']!=v or response['devices']!=len(cfg['clients']):raise ValueError()
    if cfg!=private('internet.host'):
        mark('pending')
        WAKE.set()
        return
    mark('online',version=v,revision=source,updateReceipt=receipt,updateAudience=group,updateOversize=oversized,success=doc['generated'],devices=len(cfg['clients']),probe=time.time())
@contextlib.contextmanager
def file_lock(name,wait):
    import msvcrt
    with (a.DATA/name).open('a+b') as lock:
        lock.seek(0)
        try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        except OSError:
            if wait:raise ValueError('另一条授权正在处理，请稍候再试。') from None
            yield False
            return
        try:yield True
        finally:
            lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1)
def serial():return file_lock('internet.lock',False)
def metric_packet(doc,key,token):
    """Encrypt to the collector twice: authenticated device payload, private routing envelope."""
    public,_,signing=crypto()
    host=signing.VerifyKey(bytes.fromhex(SIGNER)).to_curve25519_public_key()
    sealed=public.Box(key,host).encrypt(a.pack(doc).encode())
    # Old clients process only notes with id/at/body. The outer envelope contains none.
    packet=public.SealedBox(host).encrypt(a.pack(dict(metric=1,device=device_id(token),cipher=sealed.hex())).encode())
    if len(packet)>4096:raise ValueError('修订内容过长，请缩短依据。')
    return packet

def process_metric(envelope):
    import business
    device=envelope.get('device')
    if not isinstance(device,str) or not re.fullmatch('[0-9a-f]{64}',device):return
    # Serialize with device revocation. Do not accept an ID on an anonymous note
    # as proof of origin. Verify a Box against the currently approved public key.
    with LOCK,file_lock('join-decision.lock',False) as ready:
        if not ready:raise RuntimeError('设备授权正在更新。')
        cfg=private('internet.host')
        member=cfg['clients'].get(device)
        if not member:return
        public,_,signing=crypto()
        key=signing.SigningKey(bytes.fromhex(cfg['sign'])).to_curve25519_private_key()
        sender=public.PublicKey(bytes.fromhex(member['public']))
        from nacl.exceptions import CryptoError
        try:doc=json.loads(public.Box(key,sender).decrypt(bytes.fromhex(envelope['cipher'])))
        except (CryptoError,ValueError,TypeError,KeyError):return
        business.accept_metric(device,doc)

def send_metrics():
    import business
    if desk.collector() or not (a.DATA/'internet.device').is_file():return
    with a.connection() as c:
        if a.get(c,'team.patchProtocol')!=1:return
        rows=a.query(c,"select * from biz_out where state='queued' or (state='sent' and sent<?) order by rowid limit 6",(int(time.time())-1800,))
    for row in rows:
        state='failed';service=''
        try:
            with a.connection() as c:
                if not business.can_send_metric(c,row):raise PermissionError
            if row['state']=='sent':
                msg='未收到采集机回执，请核对快照后重发。重复提交只处理一次。'
            else:
                key,token=device()
                raw=metric_packet(json.loads(row['payload']),key,token)
                if request('note',token,raw).get('ok') is not True:raise Offline()
                service='中继已接收过修订。'
                state='sent';msg='已提交，等待采集机回执和新快照。'
        except PermissionError:
            state='rejected';msg='当前设备、账号或成员权限已变更。'
        except Offline as exc:
            code=exc.args[0] if exc.args else None
            msg={403:'设备授权失效，请重新核对授权。',429:'团队队列繁忙，请稍后重发。'}.get(code,'中继暂时无法连接，请稍后重发。')
            if code in (404,405,501):
                msg=service='不可用，当前团队中继尚未支持修订，请联系管理员升级。'
        except Exception:
            msg='无法发送修订，请核对设备配置和修订内容。'
        with a.connection(True) as c:
            c.execute('update biz_out set state=?,message=?,sent=? where id=? and state=?',
                      (state,msg,int(time.time()),row['id'],row['state']))
            if service:a.setval(c,'team.patchService',service)

def cycle(force=False):
    return
    if 'ARK_MATRIX_PATH' in os.environ:return
    with serial() as got:
        if not got:return
        try:
            if desk.collector():
                if __name__=='__main__' and (a.DATA/'internet.host').is_file():
                    import systemdesk
                    with contextlib.suppress(Exception):systemdesk.sync_feedback()
                upload(force)
            elif (a.DATA/'internet.device').exists() and private('internet.device').get('requested'):
                receive()
                send_metrics()
        except Denied as e:
            phase=str(e)
            if phase not in ('waiting','refused'):phase='denied' if desk.stamp() else 'expired'
            mark(phase)
        except Offline:mark('offline')
        except Exception as exc:mark('failed',category=type(exc).__name__)
def view(u):
    host=desk.collector()
    s=state()
    out=dict(team=TEAM,phase=s.get('phase','starting'),checked=s.get('checked',''),success=s.get('success',''),host=host)
    if u['role']!='owner' or u['id']!=1:return out
    if host:
        if not (a.DATA/'internet.host').exists():return dict(out,phase='unconfigured')
        cfg=private('internet.host')
        import joinwatch
        report=joinwatch.read()
        out['pendingCount']=report.get('pending',0)
        out['noticeAt']=report.get('lastOk','')
        out['devices']=[{'id':i[:20],'name':row['name'],'at':row['at']} for i,row in cfg['clients'].items()]
    else:
        out['machine']=computer_name()
        if not (a.DATA/'internet.device').exists():return dict(out,phase='unpaired')
        dev=private('internet.device')
        out.update(fingerprint=device_id(dev['token'])[:8].upper(),name=dev.get('applicant',''),requestedMachine=dev.get('machine',''))
        if not dev.get('requested'):out['phase']='unpaired'
    return out
def dispatch(u,d,authorize=None):
    op=d.get('action','status')
    if op=='status':return view(u)
    raise PermissionError('本地工作区已关闭旧版团队同步')
    if u['role']!='owner' or u['id']!=1:raise PermissionError()
    if op=='sync':
        if desk.collector():mark('pending')
        WAKE.set()
        return view(u)
    if op=='apply' and not desk.collector():
        apply(d.get('name',''),d.get('team',TEAM))
        return view(u)
    if not desk.collector():raise PermissionError()
    if op=='notification':
        import joinwatch
        return dict(review=joinwatch.review(u))
    if op=='inbox':
        try:return dict(view(u),pending=pending_list(private('internet.host')))
        except Offline:return dict(view(u),pending=[],unavailable=True)
    if op not in ('add','revoke','refuse') or d.get('confirmed') is not True:raise PermissionError()
    with LOCK,file_lock('join-decision.lock',True):
        cfg=private('internet.host')
        if op in ('add','refuse'):
            try:
                matches=[x for x in inbox(cfg) if x['id'][:20]==d.get('id') and x['ticket'][:24]==d.get('ticket')]
                if len(matches)!=1:raise ValueError('申请已处理或已失效，请刷新列表。')
                if authorize and not authorize():raise PermissionError()
                x=matches[0];i=x['id']
                if op=='refuse':
                    request('refuse',cfg['token'],(i+x['ticket']).encode('ascii'))
                else:cfg['clients'][i]={'public':x['public'],'name':x['name'],'at':a.stamp()}
            except Offline:raise ValueError('未连接到同步服务，请稍后再处理。') from None
        else:
            ids=[i for i in cfg['clients'] if i[:20]==d.get('id')]
            if len(ids)!=1:raise ValueError('未找到对应的设备。')
            i=ids[0];del cfg['clients'][i]
        if op!='refuse':
            store('internet.host',cfg)
            mark('pending')
            WAKE.set()
        with (a.DATA/'internet.audit').open('a',encoding='utf8') as log:log.write(a.pack(dict(at=a.stamp(),member=u['id'],action=op,device=i[:20]))+'\n')
    import systemdesk
    with a.connection(True) as c:
        if 'sd_audit' in systemdesk._has(c):systemdesk.audit(c,u['id'],'设备授权',{'add':'同意','revoke':'撤销','refuse':'拒绝'}[op])
    return view(u)

def register():
    import subprocess
    from xml.sax.saxutils import escape
    from datetime import datetime
    if sys.platform!='win32' or not desk.collector() or not (a.DATA/'internet.host').is_file():raise PermissionError()
    exe=ROOT.parent/'TD/runtime/python/pythonw.exe'
    if not exe.is_file():raise FileNotFoundError()
    name='Ark3-TeamSync-'+sha(str(a.DATA.resolve()).casefold().encode())[:18]
    tool=Path(os.environ['SystemRoot'])/'System32/schtasks.exe'
    start=(datetime.now(a.CN)+timedelta(minutes=2)).replace(microsecond=0).isoformat()
    xml=f"""<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><TimeTrigger><Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
<StartBoundary>{start}</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>
<Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT4M</ExecutionTimeLimit></Settings>
<Actions Context="Author"><Exec><Command>{escape(str(exe))}</Command><Arguments>-I -B -X utf8 "{escape(str(ROOT/'teamsync.py'))}" --publish</Arguments><WorkingDirectory>{escape(str(ROOT))}</WorkingDirectory></Exec></Actions></Task>"""
    with tempfile.TemporaryDirectory(dir=a.DATA) as tmp:
        path=Path(tmp)/'sync.xml';path.write_text(xml,'utf16')
        for args in [['/Create','/TN',name,'/XML',str(path),'/F'],['/Query','/TN',name]]:
            subprocess.run([str(tool),*args],capture_output=True,timeout=12,check=True,creationflags=0x08000000)
    return name
if __name__=='__main__' and sys.argv[1:] in (['--register'],['--publish']):
    desk.startup()
    if not desk.collector() or not (a.DATA/'internet.host').is_file():raise SystemExit(2)
    if sys.argv[1]=='--register':print(register())
    else:
        cycle()
        if state().get('phase') not in ('pending','online'):raise SystemExit(1)
