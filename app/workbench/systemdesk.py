"""Local administration. Feedback is deliberately separate from identifiable event records."""
from __future__ import annotations
import contextlib, hashlib, json, os, re, secrets, sqlite3, threading, time, zlib, base64
import tempfile, shutil, zipfile
from pathlib import Path
from datetime import datetime, timedelta, date
import appdb as a
import registry
from web.vault import seal, unseal

_request=threading.local()
_guard=threading.RLock()
_phase=('未处理','正处理','已处理')
_outcomes=('新增素材','完成视频','生成文案','审核通过','退回修改','处理异常','增加','移除','外部发布')
def bind(u):
    _request.uid=int(u['id']) if u else 0

def schema(c):
    for sql in (
        'create table if not exists sd_audit(id integer primary key, at text, uid integer, kind text, detail text)',
        'create index if not exists sd_by_time on sd_audit(at,uid)',
        'create table if not exists sd_work(id integer primary key,at text,uid integer,kind text,qty integer,detail text)',
        'create table if not exists sd_feedback(id text primary key,at text,body text,status integer,delivery text,changed text)',
        'create table if not exists sd_overlap(aid integer primary key)',
        'create table if not exists sd_hold(uid integer,aid integer,primary key(uid,aid))',
        'create table if not exists sd_scope(uid integer primary key,mode text,items text)',
        'create table if not exists sd_teams(name text primary key,items text)',
    ):c.execute(sql)

def text(v,limit=200):
    import syncdesk
    val=str(v or '').strip()
    if not val or len(val)>limit or not syncdesk.guard(val) or re.search(r'[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]',val):
        raise ValueError('请检查长度并移除密钥、控制字符等敏感信息。')
    return val

def audit(c,uid,kind,detail=''):
    import syncdesk
    info=syncdesk.guard(str(detail or '')[:400]) or '敏感字段已省略'
    c.execute('insert into sd_audit(at,uid,kind,detail) values(?,?,?,?)',(a.stamp(),int(uid or 0),str(kind)[:48],info))

def event(c,uid,kind,detail=''):
    audit(c,uid,kind,detail)
    if kind in _outcomes and a.get(c,'sd.work',False):
        c.execute('insert into sd_work(at,uid,kind,qty,detail) values(?,?,?,?,?)',(a.stamp(),uid,kind,1,'系统记录'))

def observe(c):
    # Temporary triggers do not change the schema used by older desktop copies.
    tables={x[0] for x in c.execute("select name from sqlite_master where type='table'")}
    if 'sd_audit' not in tables:return
    uid=int(getattr(_request,'uid',0))
    for table,op,kind,detail,cond in (
        ('roster_events','insert','new.kind',"'账号 # '||new.aid","new.aid in (select aid from registrations where origin<>'团队同步')"),
        ('principal_changes','insert',"'负责人移交'","'账号 # '||new.aid","new.aid in (select aid from registrations where origin<>'团队同步')"),
        ('registrations','update',"'编辑登记'","'登记 # '||new.id","new.origin<>'团队同步'"),
        ('roster','update of watched,handler',"'采集或成员分配调整'",
          "'账号 # '||new.id||' · 采集 '||new.watched||' · 成员 '||coalesce(new.handler,'未分配')",
          "new.watched is not old.watched or new.handler is not old.handler"),
        ('members','update',"'修改成员'","'成员 # '||new.id","1"),
        ('members','insert',"'添加成员'","'成员 # '||new.id","1"),
        ('jobs','insert',"'开始采集'","'任务 # '||new.id||' · '||new.mode","new.id>0"),
        ('jobs','update of closed',"'结束采集'","'任务 # '||new.id||' · '||new.state","new.closed is not null and new.id>0"),
        ('local_editions','update of phase',"'报表版本'","new.kind||' · '||new.day||' · '||new.phase","new.phase<>'running'"),
    ):
        if table not in tables:continue
        actor='new.author' if table=='jobs' else 'new.uid' if table=='local_editions' else uid
        when="strftime('%Y-%m-%dT%H:%M:%S','now','+8 hours')||'+08:00'"
        workload=''
        if table=='roster_events' and uid and a.get(c,'sd.work',False):
            workload=f"insert into sd_work(at,uid,kind,qty,detail) values({when},{uid},new.kind,1,'系统记录');"
        c.execute(f"""create temp trigger sd_{table}_{op.split()[0]} after {op} on main.{table} when {cond}
         begin insert into sd_audit(at,uid,kind,detail) values({when},{actor},{kind},{detail});{workload} end""")

def default_scope():
    # Approved team devices share the team's operational board. Explicit local grants win.
    import syncdesk as sync
    if sync.collector() and (a.DATA/'internet.host').is_file():
        return 'all'
    if (a.DATA/'internet.device').is_file() and a.LEGACY==sync.client_base() and sync.stamp():
        import teamsync
        if teamsync.state().get('phase') in ('online','offline'):
            return 'all'
    return 'assigned'

def scope(c,u):
    if u['role']=='owner':return ('all',[])
    if not c.execute("select 1 from sqlite_master where name='sd_scope'").fetchone():return (default_scope(),[])
    r=c.execute('select mode,items from sd_scope where uid=?',(u['id'],)).fetchone()
    return (r[0],json.loads(r[1])) if r else (default_scope(),[])

def summary_only(c,u):
    return scope(c,u)[0]=='summary'

def visible(c,u,archived=False,watch=False):
    mode,items=scope(c,u)
    if mode=='summary':return []
    if mode=='assigned':return registry.active(c,u['id'],archived,watch)
    rows=registry.active(c,None,archived,watch)
    if mode=='all':return rows
    if mode=='principal':
        held={r[0] for r in c.execute('select aid from sd_hold where uid=?',(u['id'],))}
        return [x for x in rows if x['owner'] in items and x['owner'] and x['id'] not in held]
    if mode=='team':
        items={i for name,ids in c.execute('select name,items from sd_teams') if name in items for i in json.loads(ids)}
    elif mode!='accounts':return []
    return [x for x in rows if x['id'] in items]

def permissions(c,d):
    rows=registry.active(c)
    ids={r['id'] for r in rows}
    owners={r['owner'] for r in rows if r['owner']}
    mode=d.get('mode')
    items=d.get('items',[])
    if not isinstance(items,list) or len(items)>10000:raise ValueError('范围无效。')
    if d['action']=='team':
        name=text(d['name'],40)
        if not items or any(type(i)!=int or i not in ids for i in items):raise ValueError('请选择本机有效账号。')
        c.execute('insert or replace into sd_teams values(?,?)',(name,a.pack(items)))
        audit(c,1,'编辑团队',name)
        return [x[0] for x in c.execute("select uid from sd_scope where mode='team'")]
    uid=int(d['uid'])
    if uid==1 or not c.execute('select 1 from members where id=? and enabled=1',(uid,)).fetchone():raise ValueError('成员不可用。')
    if mode not in ('summary','assigned','principal','team','all','accounts'):raise ValueError('无效范围')
    if mode in ('principal','team','accounts'):
        allowed={'principal':owners,'team':{r[0] for r in c.execute('select name from sd_teams')},'accounts':ids}[mode]
        if not items or any(type(i) not in (str,int) or i not in allowed for i in items):raise ValueError('请选择有效的授权范围。')
    else:items=[]
    c.execute('insert or replace into sd_scope values(?,?,?)',(uid,mode,a.pack(items)))
    c.execute('delete from sd_hold where uid=?',(uid,))
    audit(c,1,'变更查看范围',f'成员 # {uid} · {mode} · {len(items)} 项')
    return [uid]

def version():
    h=hashlib.sha256()
    for p in sorted([f for f in a.ROOT.iterdir() if f.suffix in ('.py','.js','.css','.html') and f.name not in ('compose.py','build.py') and not f.name.startswith('test_')]+list((a.ROOT/'adapters').glob('*.py'))+list((a.ROOT.parent/'TD/web').glob('*.py'))+list((a.ROOT.parent/'TD/web/static').glob('*.js'))):
        h.update(p.name.encode());h.update(p.read_bytes())
    return h.hexdigest()[:14]

def feedback(c,u,d):
    import syncdesk as desk
    connected=not desk.collector() and (a.DATA/'internet.device').is_file()
    admin=u['role']=='owner' and not connected
    at=a.stamp()
    if d['action']=='submit':
        body=text(d.get('body'),800)
        if len(body)<4:raise ValueError('请具体描述至少四个字。')
        c.execute('insert into sd_feedback values(?,?,?,?,?,?)',
                  (secrets.token_hex(16),at,body,0,'queued' if connected else 'local',at))
    elif d['action']=='status':
        if not admin:raise PermissionError()
        status=int(d['status'])
        if status not in range(3):raise ValueError('请选择处理进度。')
        cur=c.execute("update sd_feedback set status=?,changed=? where id=? and changed=? and delivery in ('local','received')",
                      (status,at,d['id'],d['changed']))
        if not cur.rowcount:raise ValueError('状态有变化，请刷新列表。')
        # Neither author nor operator identity is recorded for anonymous notes.
    return dict(connected=connected,admin=admin,rows=a.query(c,'select * from sd_feedback order by at desc,id desc'))

def sync_feedback():
    """Anonymous feedback and authenticated metric edits share a sealed transport only."""
    import syncdesk as desk,teamsync as net
    if 'ARK_MATRIX_PATH' in os.environ:return
    return _exchange_feedback(desk,net)

def _exchange_feedback(desk,net):
    if desk.collector():
        if not (a.DATA/'internet.host').is_file():return
        cfg=net.private('internet.host')
        public,_,signing=net.crypto()
        box=public.SealedBox(signing.SigningKey(bytes.fromhex(cfg['sign'])).to_curve25519_private_key())
        ack=[]
        for row in net.request('notes',cfg['token'])['rows']:
            try:
                raw=bytes.fromhex(row['sealed'])
                if net.sha(raw)!=row['ticket']:continue
                obj=json.loads(box.decrypt(raw))
                if obj.get('metric')==1:
                    net.process_metric(obj)
                    ack.append(row['ticket'])
                    continue
                if not re.fullmatch('[a-f0-9]{32}',obj['id']):continue
                at=datetime.fromisoformat(obj['at']).astimezone(a.CN).isoformat(timespec='seconds')
                with a.connection(True) as c:
                    c.execute('insert or ignore into sd_feedback values(?,?,?,0,?,?)',(obj['id'],at,text(obj['body'],800),'received',a.stamp()))
            except (ValueError,TypeError,KeyError):pass
            except sqlite3.Error:raise
            except Exception:continue
            ack.append(row['ticket'])
        if ack:net.request('noted',cfg['token'],a.pack(ack).encode())
    elif (a.DATA/'internet.device').is_file():
        with a.connection() as c:
            pending=a.query(c,"select id,at,body from sd_feedback where delivery='queued' order by at limit 5")
        if not pending:return
        public,_,signing=net.crypto()
        box=public.SealedBox(signing.VerifyKey(bytes.fromhex(net.SIGNER)).to_curve25519_public_key())
        _,token=net.device()
        for r in pending:
            raw=box.encrypt(a.pack(r).encode())
            if net.request('note',token,raw).get('ok'):
                with a.connection(True) as c:c.execute("update sd_feedback set delivery='sent' where id=? and delivery='queued'",(r['id'],))


def workload(c,u,start,stop):
    enabled=bool(a.get(c,'sd.work',False))
    rows=a.query(c,'''select coalesce(m.name,'未分配') name,w.kind,sum(w.qty) qty from sd_work w left join members m on m.id=w.uid
      where w.at>=? and w.at<? and (? or w.uid=?) group by w.uid,w.kind order by name,kind''',
      (start,stop,u['role']=='owner',u['id'])) if enabled else []
    return dict(enabled=enabled,rows=rows)

def _vault():
    root=a.DATA/'recovery'
    root.mkdir(exist_ok=True)
    if root.resolve().parent!=a.DATA.resolve():raise ValueError('备份目录异常。')
    return root

def _atomic(path,raw):
    tmp=path.with_name(path.name+'.'+secrets.token_hex(5)+'.tmp')
    try:
        with tmp.open('xb') as f:
            f.write(raw);f.flush();os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:tmp.unlink(missing_ok=True)

def _snapshot_path(sid):
    if not isinstance(sid,str) or not re.fullmatch(r'\d{8}-\d{6}-[0-9a-f]{10}',sid):raise ValueError('备份编号无效。')
    return _vault()/(sid+'.arkbk')

def _read_index(sid):
    raw=_snapshot_path(sid).read_text('ascii')
    if not raw.startswith('dpapi:'):raise ValueError('备份保护无效。')
    obj=json.loads(unseal(raw))
    if obj['id']!=sid:raise ValueError('备份编号不符。')
    return obj

def _indexes():
    for p in sorted(_vault().glob('*.arkbk'),reverse=True):
        try:yield _read_index(p.stem)
        except (OSError,ValueError,KeyError):
            yield dict(id=p.stem,at=p.stem,kind='无法解密',size=0,failed=True)

def _digest(data):return hashlib.sha256(data).hexdigest()
def _backup_sources():
    paths={'ark.db':a.DATA/'ark.db'}
    for name in ('history.db','keywords.sqlite3','matrix-history/data/tiktok_trial.db','team-readonly/data/tiktok_trial.db','feishu-readback/data/tiktok_trial.db'):
        path=a.DATA/name
        if path.is_file() and path.resolve().is_relative_to(a.DATA.resolve()):paths[name]=path
    import syncdesk
    if syncdesk.collector() and a.has_source():
        src=a.feed.source()/'data/tiktok_trial.db'
        if src not in paths.values():paths['collector/data/tiktok_trial.db']=src
    return paths

def _check(db):
    if db.execute('pragma quick_check').fetchone()[0]!='ok':raise ValueError('快照完整性检查失败。')
    tables={r[0] for r in db.execute("select name from sqlite_master where type='table'")}
    return {t:db.execute('select count(*) from '+t).fetchone()[0] for t in
       ('registrations','measurements','projects','local_editions','biz_close','account_snapshots','post_snapshots') if t in tables}

def backup(full=False,actor=0):
    """One archive per run. Daily archives reference only their weekly full baseline."""
    with _guard:
        root=_vault()
        with a.connection() as c:days=int(a.get(c,'sd.retention',28))
        now=datetime.now(a.CN)
        sid=now.strftime('%Y%m%d-%H%M%S-')+secrets.token_hex(5)
        indexes=list(_indexes())
        base=None if full else next((x for x in indexes if x['kind']=='完整' and
                    timedelta(0)<=now-datetime.fromisoformat(x['at'])<timedelta(days=7)),None)
        basefiles=base['files'] if base else {}
        obj=dict(id=sid,at=a.stamp(),version=version(),kind='增量' if base else '完整',base=base['id'] if base else '',files={},size=0)
        tmp=root/(sid+'.writing')
        try:
            with zipfile.ZipFile(tmp,'x',compression=zipfile.ZIP_STORED) as z:
                for file,path in _backup_sources().items():
                    meta=dict(blocks=[])
                    with contextlib.closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True,timeout=6)) as db, contextlib.closing(sqlite3.connect(':memory:')) as copy:
                        db.execute('pragma trusted_schema=off')
                        db.backup(copy,pages=512)
                        copy.execute('pragma trusted_schema=off')
                        meta['counts']=_check(copy)
                        data=copy.serialize()
                    meta.update(sha=_digest(data),length=len(data))
                    previous=basefiles.get(file,{}).get('blocks',[])
                    for idx,pos in enumerate(range(0,len(data),262144)):
                        part=data[pos:pos+262144];sha=_digest(part)
                        meta['blocks'].append(sha)
                        if idx<len(previous) and previous[idx]==sha:continue
                        compressed=base64.b64encode(zlib.compress(part,4)).decode()
                        payload=seal(compressed)
                        if not payload.startswith('dpapi:'):raise ValueError('系统未能保护备份。')
                        z.writestr(file+'.'+str(idx),payload.encode())
                    obj['files'][file]=meta
            obj['size']=tmp.stat().st_size
            tmp.replace(root/(sid+'.blocks'))
            _atomic(_snapshot_path(sid),seal(a.pack(obj)).encode('ascii'))
            verify(sid)
        except Exception:
            _snapshot_path(sid).unlink(missing_ok=True)
            (root/(sid+'.blocks')).unlink(missing_ok=True)
            raise
        finally:tmp.unlink(missing_ok=True)
        # Protect the baseline of every retained increment; never prune after a read failure.
        cutoff=now-timedelta(days=days)
        if not any(x.get('failed') for x in indexes):
            retain={x['base'] for x in [obj]+indexes if datetime.fromisoformat(x['at'])>=cutoff}
            for old in indexes:
                if old['id'] in retain or datetime.fromisoformat(old['at'])>=cutoff:continue
                _snapshot_path(old['id']).unlink(missing_ok=True)
                (root/(old['id']+'.blocks')).unlink(missing_ok=True)
        with a.connection(True) as c:
            audit(c,actor,'完成备份',obj['kind']+' · '+sid)
            a.setval(c,'sd.backupLast',obj['at']);a.setval(c,'sd.backupError','')
        return sid

def verify(sid,dest=None):
    with _guard,contextlib.ExitStack() as stack:
        obj=_read_index(sid)
        current=stack.enter_context(zipfile.ZipFile(_snapshot_path(sid).with_suffix('.blocks')))
        parent=stack.enter_context(zipfile.ZipFile(_snapshot_path(obj['base']).with_suffix('.blocks'))) if obj['base'] else None
        result=[]
        for name,info in obj['files'].items():
            if name not in ('ark.db','history.db','keywords.sqlite3','collector/data/tiktok_trial.db','matrix-history/data/tiktok_trial.db','team-readonly/data/tiktok_trial.db','feishu-readback/data/tiktok_trial.db'):raise ValueError('备份清单无效。')
            data=bytearray()
            for index,sha in enumerate(info['blocks']):
                slot=name+'.'+str(index)
                src=current if slot in current.NameToInfo else parent
                if src is None:raise ValueError('缺少增量基线。')
                raw=src.read(slot).decode('ascii')
                if not raw.startswith('dpapi:'):raise ValueError('备份保护无效。')
                part=zlib.decompress(base64.b64decode(unseal(raw),validate=True))
                if _digest(part)!=sha:raise ValueError('分块校验失败。')
                data.extend(part)
            if _digest(data)!=info['sha'] or len(data)!=info['length']:raise ValueError('数据库校验失败。')
            with contextlib.closing(sqlite3.connect(':memory:')) as mem:
                # deserialize cannot open WAL files. Inspect a private, standalone copy.
                probe=bytes(data)
                if probe[18:20]==b'\x02\x02':
                    probe=probe[:18]+b'\x01\x01'+probe[20:]
                mem.deserialize(probe)
                mem.execute('pragma trusted_schema=off')
                counts=_check(mem)
            if counts!=info['counts']:raise ValueError('数据条数不符。')
            if dest:
                path=dest/name
                path.parent.mkdir(parents=True,exist_ok=True)
                with path.open('xb') as f:f.write(data)
            result.append(dict(file=name,counts=counts,size=len(data)))
        return result

def recover(uid,d):
    sid=d.get('id')
    try:
        with _guard:
            rows=verify(sid)
            with a.connection() as c:current=_check(c)
            response=dict(rows=rows,current=current)
            if d['action']=='restore':
                if d.get('confirm')!=sid:raise ValueError('请先确认恢复预览。')
                root=_vault();dest=root/('restore-'+sid+'-'+secrets.token_hex(4))
                # The live program never opens this detached directory. A verified
                # restore does not reverse an administrator's later access changes.
                with tempfile.TemporaryDirectory(dir=root) as temp:
                    staging=Path(temp)/'checked'
                    verify(sid,staging)
                    staging.rename(dest)
                response['path']=str(dest)
            with a.connection(True) as c:audit(c,uid,'恢复到隔离目录' if d['action']=='restore' else '恢复校验',sid)
            return response
    except (KeyError,ValueError,zlib.error,zipfile.BadZipFile,OSError,sqlite3.Error):
        raise ValueError('恢复校验失败，请检查备份及完整基线并确认使用原 Windows 用户。未改动当前数据库。') from None

def update(uid,d):
    """Prepare, never execute, a user-verified release beside the active program."""
    path=Path(str(d.get('path','')))
    digest=str(d.get('sha','')).strip().lower()
    if not re.fullmatch('[a-f0-9]{64}',digest):raise ValueError('请提供发行方通知中的完整 SHA-256。')
    if not path.is_absolute() or path.anchor.startswith('\\\\') or path.suffix.lower()!='.zip' or not path.is_file():raise ValueError('请选择本机正式版 ZIP 路径。')
    if path.stat().st_size>1024**3:raise ValueError('安装包过大。')
    with path.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=digest:raise ValueError('安装包与发行校验值不一致。')
        f.seek(0)
        with zipfile.ZipFile(f) as z:
            files=[x for x in z.infolist() if not x.is_dir()]
            if len(files)>15000 or sum(x.file_size for x in files)>2*1024**3:raise ValueError('安装包超出预期。')
            required={'Ark/PathPony.exe','Ark/app/workbench/run.py','Ark/app/TD/runtime/python/python.exe'}
            if not required.issubset(z.namelist()):raise ValueError('请选择桌面发行包。')
            for x in files:
                parts=x.filename.split('/')
                if parts[0]!='Ark' or any(not k or k in ('.','..') or k!=k.strip(' .') or ':' in k or '\\' in k or k.lower()=='data' or re.fullmatch(r'(?i)(con|aux|prn|nul|com\d|lpt\d)(?:\..*)?',k) for k in parts):
                    raise ValueError('安装包包含无效路径。')
            if d.get('confirm')!=digest:return dict(files=len(files),sha=digest)
            sid=backup(True,uid)
            base=a.ROOT.parent.parent.parent
            dest=base/('PathPony升级-'+digest[:14])
            if dest.exists():raise ValueError('此版本已准备，请检查同级目录。')
            with tempfile.TemporaryDirectory(dir=base) as folder:
                for x in files:
                    target=Path(folder)/x.filename
                    target.parent.mkdir(parents=True,exist_ok=True)
                    with z.open(x) as src,target.open('xb') as dst:shutil.copyfileobj(src,dst)
                (Path(folder)/'Ark').rename(dest)
            with a.connection(True) as c:audit(c,uid,'准备离线新版',digest[:14])
            return dict(path=str(dest),backup=sid)


def _has(c):
    return {x[0] for x in c.execute("select name from sqlite_master where type='table'")}

def sync_revision(c):
    tables=_has(c)
    fingerprint=[version(),_digest(a.pack(a.get(c,'registry.initialEvidence',{})).encode()),_digest(a.pack(a.get(c,'capture.skipJournal',{})).encode())]
    if 'biz_in' in tables:fingerprint.append(c.execute('select count(*) from biz_in').fetchone()[0])
    for table,agg in (
        ('principal_changes','max(id)'),('biz_disabled','count(*),sum(job),max(job)'),
        ('biz_patch','max(id)'),('sd_feedback',"count(*),max(changed),sum(status)"),
        ('radar_samples','max(at),count(*)'),('radar_posts','max(at),count(*)')):
        if table in tables:fingerprint+=list(c.execute(f'select {agg} from {table}').fetchone())
    if 'biz_disabled' in tables:fingerprint.append(tuple(x[0] for x in c.execute('select job from biz_disabled order by job')))
    try:
        import creative
        if hasattr(creative,'share'):fingerprint.append(_digest(a.pack(creative.share(c)).encode()))
    except (ImportError,sqlite3.OperationalError):pass
    return fingerprint

def project_team(c,people):
    import syncdesk as desk
    tables=_has(c)
    doc={'version':version()}
    def safe_rows(sql):
        return [[desk.guard(v) for v in row] for row in c.execute(sql) if row[0] in people]
    if 'principal_changes' in tables:doc['principal']=safe_rows('select aid,at,old_name,new_name from principal_changes order by id')
    if 'sd_feedback' in tables:
        doc['notes']=[[_digest(i.encode()),s,t] for i,s,t in c.execute("select id,status,changed from sd_feedback where delivery='received' order by changed desc limit 5000")]
    if 'biz_in' in tables:
        doc['patchProtocol']=1
        doc['patchAcks']=[[_digest(k.encode()),v] for k,v in c.execute('select id,state from biz_in order by rowid desc limit 10000')]
        doc['patchEpochs']=safe_rows('''select aid,obj,edge,field,max(id) from biz_patch
            where id>0 and field in ('followers','views') group by aid,obj,edge,field''')
    if 'biz_disabled' in tables:
        doc['disabled']=[row[0] for row in c.execute('select job from biz_disabled where job>0')]
        doc['corrections']=safe_rows('''select aid,obj,edge,field,before,value,at from biz_patch p
         where undo is null and not exists(select 1 from biz_patch b where b.undo=p.id) order by id''')
    if 'radar_samples' in tables:
        doc['radar']=safe_rows('select aid,object,at,views,likes,comments,shares,saves,duration,kind,job from radar_samples')
        since=(datetime.now(a.CN)-timedelta(days=7)).isoformat()
        doc['public']=[[p,o,t,desk.guard(body)] for p,o,t,body in c.execute('select platform,object,at,body from radar_posts where at>=? order by at desc limit 2000',(since,)) if desk.guard(body)]
    try:
        import creative
        if hasattr(creative,'share'):doc['materials']=creative.share(c)
    except (ImportError,sqlite3.OperationalError):pass
    return doc

def apply_team(c,lookup,ext):
    if not ext:return
    tables=_has(c)
    a.setval(c,'sd.teamVersion',ext.get('version',''))
    if 'sd_feedback' in tables:
        notes={k:(s,t) for k,s,t in ext.get('notes',[]) if type(s)==int and s in range(3)}
        for row in a.query(c,"select id from sd_feedback where delivery in ('sent','queued','synced')"):
            ack=notes.get(_digest(row['id'].encode()))
            if ack:c.execute("update sd_feedback set status=?,changed=?,delivery='synced' where id=?",(*ack,row['id']))
    if 'principal_changes' in tables and 'principal' in ext:
        local={x[0] for x in c.execute('select aid from sd_overlap')}
        c.execute("delete from principal_changes where aid in (select aid from registrations where origin='团队同步')")
        for aid,at,before,after in ext['principal']:
            if aid in lookup and lookup[aid] not in local:c.execute("insert into principal_changes(aid,at,old_name,new_name) values(?,?,?,?)",(lookup[aid],at,before,after))
    if 'biz_disabled' in tables and 'disabled' in ext:
        c.execute("delete from biz_disabled where job<0 and reason='采集端已停用'")
        for j in ext['disabled']:
            if type(j)==int and j>0:c.execute("insert or ignore into biz_disabled values(?,'采集端已停用')",(-j,))
        # Reserve a negative namespace for remote, effective revisions only.
        c.execute('delete from biz_patch where id<0')
        changes=ext.get('corrections',[])
        for n,(i,obj,edge,field,before,val,at) in enumerate(changes):
            if i in lookup:c.execute("insert into biz_patch values(?,?,?,?,?,?,?,'采集端已修订',0,?,null)",(-n-1,lookup[i],obj,edge,field,before,val,at))
    if 'biz_out' in tables and ext.get('patchProtocol')==1:
        a.setval(c,'team.patchEpochs',{a.pack([i,obj,edge,field]):n for i,obj,edge,field,n in ext.get('patchEpochs',[]) if i in lookup})
        acks=dict(ext.get('patchAcks',[]))
        messages=dict(synced='采集机已采用修订，团队快照已同步。',conflict='数据或修订已变动，请刷新后重新核对。',rejected='采集机未采用，请核对登记、权限和结算边界。')
        for key, in c.execute("select id from biz_out where state in ('queued','sent','failed')"):
            state=acks.get(_digest(key.encode()))
            if state in messages:c.execute('update biz_out set state=?,message=? where id=?',(state,messages[state],key))
    if 'radar_samples' in tables and 'radar' in ext:
        for i,obj,at,views,likes,comments,shares,saves,duration,kind,job in ext['radar']:
            if i not in lookup or job is not None and (type(job)!=int or job<=0):continue
            c.execute('insert or replace into radar_samples values(?,?,?,?,?,?,?,?,?,?,?)',
                       (lookup[i],obj,at,views,likes,comments,shares,saves,duration,kind,-job if job else None))
        c.executemany('insert or replace into radar_posts values(?,?,?,?)',ext.get('public',[]))
    if 'materials' in ext:
        import creative
        creative.receive(c,ext['materials'])

def _health(c):
    import syncdesk as desk,teamsync as net
    now=datetime.now(a.CN)
    state=net.state()
    alarms=[]
    host=desk.collector()
    registered=(a.DATA/'internet.device').is_file()
    nettime=state.get('success') if host else desk.stamp()
    if host and not (a.DATA/'internet.host').exists():alarms.append('未启用互联网同步。')
    if host or registered:
        if state.get('phase') in ('failed','denied','offline','expired','refused'):alarms.append('团队同步异常，请检查网络或授权。')
        if not nettime or now-datetime.fromisoformat(nettime)>timedelta(hours=26):alarms.append('超过 26 小时未确认团队更新，请检查采集机及登录状态。')
    latest=c.execute("select max(closed) from jobs where state in ('done','partial')").fetchone()[0]
    if a.has_source():
        try:
            with a.reader(a.feed.source()) as db:
                raw=db.execute("select max(captured_at) from account_snapshots where followers>=0").fetchone()[0]
                if raw:
                    point=datetime.fromisoformat(raw).astimezone(a.CN).isoformat(timespec='seconds')
                    latest=max(point,latest or '')
        except (OSError,ValueError,sqlite3.Error):alarms.append('历史采集数据读取失败，请检查可用备份。')
    if host and (not latest or now-datetime.fromisoformat(latest)>timedelta(hours=27)):alarms.append('采集机超过 27 小时没有有效记录，请检查计划任务和采集回执。')
    overlap=c.execute('select count(*) from sd_overlap').fetchone()[0]
    if overlap:alarms.append(f'有 {overlap} 个本机账号与团队登记一致，公开资料随团队更新。个人登录资料和成员分配保留。')
    held=c.execute('select count(*) from sd_hold').fetchone()[0]
    if held:alarms.append(f'有 {held} 项负责人变动涉及新增可见账号，已暂停新增授权。请在查看权限中复核并重新保存。')
    failed=a.get(c,'sd.backupError','')
    if failed:alarms.append('上次自动备份失败，请检查磁盘空间及 Windows 用户。')
    v=version();remote=a.get(c,'sd.teamVersion','')
    if remote and v!=remote:alarms.append('本机程序与采集机版本不一致，请向管理员核实发行包。')
    return dict(host=host,phase=state.get('phase',''),last=latest,sync=nettime,alarms=alarms,version=v,remote=remote)

def summary(u,d):
    import report
    with a.connection() as c:
        if not summary_only(c,u):raise PermissionError()
    k=d.get('kind','day')
    if k not in ('day','week','month'):raise ValueError('请选择日、周或月。')
    # No account selector, historic query, free text or arbitrary filter can be forwarded.
    r=report.report(dict(id=1,role='owner'),{'kind':k})
    return {key:r['overall'].get(key) for key in ('net','added_views','fans_total','accounts_total','published_total','growth')}|{'start':r['start'],'end':r['end']}

def dispatch(u,d):
    admin=u['role']=='owner' and u['id']==1
    op=d.get('action','system')
    if op=='releaseTargets':
        if not admin:raise PermissionError()
        import teamsync
        return teamsync.view(u).get('devices',[])
    if op in ('releaseStatus','releaseLaunch','releasePublish','releaseRemove'):
        if not admin:raise PermissionError()
        import updatefeed
        return updatefeed.dispatch(d)
    if op in ('feedback','submit','status'):
        with a.connection(op!='feedback') as c:return feedback(c,u,d)
    if op=='summary':return summary(u,d)
    if op=='export':
        with a.connection(True) as c:audit(c,u['id'],'导出',text(d.get('kind'),60))
        return True
    if u['role']=='reader':raise PermissionError()
    if op=='work':
        with a.connection(True) as c:
            if not a.get(c,'sd.work',False):raise ValueError('工作量统计未启用。')
            if d['kind'] not in _outcomes or type(d['qty'])!=int or not 1<=d['qty']<=10000:raise ValueError('请填写有效成果数。')
            c.execute("insert into sd_work(at,uid,kind,qty,detail) values(?,?,?,?,?)",(a.stamp(),u['id'],d['kind'],d['qty'],text(d['detail'])))
            audit(c,u['id'],'补记工作',d['kind'])
        return True
    if op=='system':
        with a.connection() as c:
            now=datetime.now(a.CN)
            w=workload(c,u,(now-timedelta(days=7)).isoformat(),now.isoformat())
            if not admin:return dict(work=w)
            return dict(work=w,health=_health(c),defaultScope=default_scope(),scopes=a.query(c,"select uid,mode,items from sd_scope"),teams=a.query(c,'select name,items from sd_teams'),
                        retention=a.get(c,'sd.retention',28),last=a.get(c,'sd.backupLast',''),
                        backups=[{k:x[k] for k in ('id','at','kind','size')} for x in _indexes()])
    if not admin:raise PermissionError()
    if op=='logs':
        with a.connection() as c:
            terms=[str(d.get(k,'')).strip()[:100] for k in ('query','member','kind')]
            start=date.fromisoformat(d['start']).isoformat() if d.get('start') else ''
            stop=(date.fromisoformat(d['stop'])+timedelta(days=1)).isoformat() if d.get('stop') else '9999'
            return a.query(c,'''select l.id,l.at,coalesce(m.name,'系统') name,l.kind,l.detail from sd_audit l left join members m on m.id=l.uid
               where l.at>=? and l.at<? and instr(l.detail,?) and instr(coalesce(m.name,'系统'),?) and instr(l.kind,?) and l.id<?
               order by l.id desc limit 100''',(start,stop,*terms,int(d.get('before') or 2**62)))
    if op in ('scope','team'):
        with a.connection(True) as c:changed=permissions(c,d)
        for uid in changed:a.invalidate(uid)
        return True
    if op=='settings':
        if d['retention'] not in (14,28,60,90):raise ValueError('保留周期无效。')
        with a.connection(True) as c:
            a.setval(c,'sd.retention',d['retention'])
            a.setval(c,'sd.work',d.get('work') is True)
            audit(c,u['id'],'系统设置',f"保留 {d['retention']} 天，工作量统计"+('已启用' if d.get('work') else '已关闭'))
        return True
    if op=='backup':return backup(True,u['id'])
    if op in ('verify','restore'):return recover(u['id'],d)
    if op=='update':
        try:return update(u['id'],d)
        except (OSError,zipfile.BadZipFile):raise ValueError('安装包无法读取或准备目录不可用，当前程序保持不变。') from None
    raise ValueError('没有此操作。')

def worker():
    if 'ARK_MATRIX_PATH' in os.environ:return
    retry=0
    while True:
        try:sync_feedback()
        except Exception:pass  # Optional channel must not delay the existing signed feed.
        if time.monotonic()>=retry:
            try:
                with a.connection() as c:last=a.get(c,'sd.backupLast','')
                if last[:10]!=a.stamp()[:10]:backup()
            except Exception:
                retry=time.monotonic()+3600
                with contextlib.suppress(Exception),a.connection(True) as c:a.setval(c,'sd.backupError',a.stamp())
        time.sleep(120)

