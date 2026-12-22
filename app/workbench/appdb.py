import os,json,re,secrets,hashlib,hmac,sqlite3,time,threading
from pathlib import Path
from datetime import datetime,date,timedelta
from contextlib import contextmanager
import registry
from matrix import CN,reader,key,PLATFORMS

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parent/'TD'/'web'/'data'
LOCAL_HISTORY=DATA/'matrix-history'
os.environ['ARK_MATRIX_PATH']=str(LOCAL_HISTORY)
LEGACY=LOCAL_HISTORY
def today():
    return (datetime.now(CN)-timedelta(hours=8)).date()
def stamp():
    return datetime.now(CN).isoformat(timespec='seconds')
def pack(x):
    return json.dumps(x,ensure_ascii=False,separators=(',',':'))
import feed
def has_source():
    return (feed.source()/'data/tiktok_trial.db').is_file()
def query(c,sql,params=()):
    return [dict(x) for x in c.execute(sql,params)]
@contextmanager
def connection(write=False):
    c=sqlite3.connect(DATA/'ark.db',timeout=12)
    c.row_factory=sqlite3.Row
    try:
        c.execute('PRAGMA foreign_keys=ON')
        c.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
        if write:
            import systemdesk
            systemdesk.observe(c)
        yield c
        c.commit()
    except Exception:
        c.rollback();raise
    finally:
        c.close()
def get(c,k,default=None):
    row=c.execute('SELECT value FROM prefs WHERE name=?',(k,)).fetchone()
    return json.loads(row[0]) if row else default
def setval(c,k,value):
    c.execute('INSERT OR REPLACE INTO prefs VALUES(?,?)',(k,pack(value)))
def init():
    DATA.mkdir(parents=True,exist_ok=True)
    with connection(True) as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS prefs(name TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS members(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,role TEXT,digest TEXT,enabled INTEGER DEFAULT 1);
        INSERT OR IGNORE INTO members(id,name,role,digest) VALUES(1,'本机所有者','owner','');
        CREATE TABLE IF NOT EXISTS roster(id INTEGER PRIMARY KEY,legacy INTEGER UNIQUE,platform TEXT,handle TEXT,label TEXT,
          handler INTEGER REFERENCES members(id),watched INTEGER DEFAULT 0,archived INTEGER DEFAULT 0,created TEXT,UNIQUE(platform,handle COLLATE NOCASE));
        CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,day TEXT,opened TEXT,closed TEXT,mode TEXT,state TEXT,author INTEGER,
          counted INTEGER DEFAULT 0,request_cap INTEGER,pages INTEGER);
        CREATE TABLE IF NOT EXISTS receipts(job INTEGER REFERENCES jobs(id),aid INTEGER REFERENCES roster(id),state TEXT,reason TEXT,sampled TEXT,followers INTEGER,post_count INTEGER,valid_count INTEGER,PRIMARY KEY(job,aid));
        CREATE TABLE IF NOT EXISTS measurements(job INTEGER,aid INTEGER,object TEXT,at TEXT,count INTEGER,flag TEXT,title TEXT,published TEXT,
           PRIMARY KEY(job,aid,object),FOREIGN KEY(job,aid) REFERENCES receipts(job,aid));
        CREATE INDEX IF NOT EXISTS measure_key ON measurements(aid,object,at);
        CREATE INDEX IF NOT EXISTS measure_at ON measurements(at,job);
        CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY,owner INTEGER,title TEXT,path TEXT,caption TEXT,translations TEXT,
           duration REAL,shots TEXT,revision INTEGER,modified TEXT,review TEXT);
        CREATE TABLE IF NOT EXISTS renders(id INTEGER PRIMARY KEY,project INTEGER,revision INTEGER,opened TEXT,state TEXT,path TEXT,error TEXT,spec TEXT);
        """)
        if 'base_job' not in {r[1] for r in c.execute("pragma table_info(jobs)")}:
            c.execute("ALTER TABLE jobs ADD COLUMN base_job INTEGER")
        c.execute("UPDATE jobs SET state='interrupted',closed=? WHERE state IN ('active','queued') AND (mode!='youtube' OR opened<?)",(stamp(),(datetime.now(CN)-timedelta(hours=2)).isoformat()))
        c.execute("UPDATE receipts SET state='interrupted',reason='上次运行已中断' WHERE state IN ('queued','active') AND job NOT IN (SELECT id FROM jobs WHERE mode='youtube' AND state='active')")
        c.execute("UPDATE renders SET state='failed',error='上次运行已中断，请重试' WHERE state='running'")
        c.execute("UPDATE projects SET review='合成失败' WHERE review='合成中' AND EXISTS (SELECT 1 FROM renders r WHERE r.project=projects.id AND r.revision=projects.revision AND r.state='failed' AND r.id=(SELECT MAX(id) FROM renders WHERE project=projects.id AND revision=projects.revision))")
    with connection(True) as c:
        registry.schema(c)
        import business,radar,systemdesk
        systemdesk.schema(c)
        business.schema(c)
        radar.schema(c)
    reconcile()
def reconcile():
    if not has_source():return 0
    with reader(feed.source()) as source:
        entries=query(source,'SELECT account_id,platform_code,handle,display_name FROM accounts ORDER BY account_id')
    with connection(True) as c:
        for row in entries:
            p,h=row['platform_code'],row['handle']
            if p not in PLATFORMS or not h:continue
            h=h.strip().lstrip('@')
            item=c.execute('SELECT id,legacy FROM roster WHERE platform=? AND handle=? COLLATE NOCASE',(p,h)).fetchone()
            if not item:
                c.execute('INSERT OR IGNORE INTO roster(legacy,platform,handle,label,created) VALUES(?,?,?,?,?)',(row['account_id'],p,h,row['display_name'] or '',stamp()))
            elif item['legacy'] is None:
                c.execute('UPDATE OR IGNORE roster SET legacy=? WHERE id=?',(row['account_id'],item['id']))
        registry.import_once(c,LEGACY)
        return c.total_changes

def digest(password,salt=None):
    if not isinstance(password,str) or not 8<=len(password)<=128:raise ValueError('密码长度需为 8 至 128 位')
    salt=salt or secrets.token_hex(16)
    return salt+':'+hashlib.pbkdf2_hmac('sha256',password.encode(),salt.encode(),480000).hex()
lock=threading.RLock()
tokens={}
attempts={}
def locked(c):
    return bool(c.execute('SELECT digest FROM members WHERE id=1').fetchone()[0])
def user(token):
    with connection() as c:
        uid=1
        if locked(c):
            with lock:
                item=tokens.get(token)
                if not item or item[1]<time.monotonic():return None
                uid=item[0]
        row=c.execute('SELECT id,name,role FROM members WHERE id=? AND enabled=1',(uid,)).fetchone()
        return dict(row) if row else None
def invalidate(uid):
    with lock:
        for k,v in list(tokens.items()):
            if v[0]==uid:tokens.pop(k,None)
def login(data):
    name=str(data.get('name','')).strip()[:60]
    with lock:
        now=time.monotonic()
        tries=attempts[name.casefold()]=[t for t in attempts.get(name.casefold(),[]) if now-t<60]
        if len(tries)>=6:raise ValueError('请在一分钟后再登录。')
        tries.append(now)
    with connection() as c:
        row=c.execute('SELECT * FROM members WHERE name=? AND enabled=1',(name,)).fetchone()
    if not row or not row['digest'] or not hmac.compare_digest(row['digest'],digest(data.get('password'),row['digest'].split(':')[0])):
        raise ValueError('成员名或密码有误。')
    token=secrets.token_urlsafe(32)
    with lock:
        attempts.pop(name.casefold(),None)
        tokens[token]=(row['id'],time.monotonic()+43200)
    return token
def member(data):
    name=str(data.get('name','')).strip()
    uid=int(data.get('id') or 0)
    if not name or len(name)>40:raise ValueError('请填写成员名，最多 40 字。')
    role='owner' if uid==1 else data.get('role')
    if uid!=1 and role not in ('staff','reader'):raise ValueError('请选择运营或只读成员。')
    pwd=data.get('password')
    with connection(True) as c:
        if uid!=1 and not locked(c):raise ValueError('请先设置所有者密码以开启团队登录。')
        if uid:
            old=c.execute('SELECT * FROM members WHERE id=?',(uid,)).fetchone()
            if not old:raise ValueError('成员不存在。')
            hashed=digest(pwd) if pwd or not old['digest'] else old['digest']
            c.execute('UPDATE members SET name=?,digest=?,role=?,enabled=? WHERE id=?',(name,hashed,role,1 if uid==1 or data.get('enabled',True) else 0,uid))
        else:
            uid=c.execute('INSERT INTO members(name,role,digest) VALUES(?,?,?)',(name,role,digest(pwd))).lastrowid
    invalidate(uid)
    return uid
def roster(c,u,archived=False,watch=False):
    if u['role']=='owner':return registry.active(c,None,archived,watch)
    import systemdesk
    return systemdesk.visible(c,u,archived,watch)
def manage(data):
    edit=data.get('edit')
    with connection(True) as c:
        if edit=='saveRegistration':
            return registry.put(c,{k:v for k,v in data.items() if not k.startswith('_')})
        if edit=='register':
            lines=data.get('entries')
            if not isinstance(lines,list) or not 1<=len(lines)<=500:raise ValueError('一次可登记 1 至 500 个账号。')
            inserted=0
            for i,x in enumerate(lines,1):
                h=str(x.get('handle','')).strip().lstrip('@')
                p=x.get('platform')
                if p not in PLATFORMS or not re.fullmatch(r'[\w.\-·]{1,100}',h):raise ValueError(f'第 {i} 行平台或账号格式不正确，请填写账号名。')
                if c.execute('select 1 from roster r join registrations g on g.aid=r.id where r.platform=? and r.handle=? collate nocase',(p,h)).fetchone():continue
                registry.put(c,{'platform':p,'name':str(x.get('label') or h).strip() or h,'handle':h,'_batch':True,'homepage':registry.home(p,h),'watched':True})
                inserted+=1
            return {'inserted':inserted,'same':len(lines)-inserted}
        ids=data.get('ids',[])
        if not isinstance(ids,list) or not ids or len(ids)>3000:raise ValueError('请先选中账号。')
        owner=data.get('handler')
        if owner and not c.execute('SELECT 1 FROM members WHERE id=? AND enabled=1',(owner,)).fetchone():raise ValueError('成员不可用。')
        if edit=='archiveChecked':
            # The review table can stay open across another roster change.
            # Resolve the exact confirmed identity inside this write transaction.
            import syncdesk
            if len(ids)!=1 or type(ids[0]) is not int:raise ValueError('请一次核对一个登记账号。')
            row=c.execute('''select g.id,r.platform,r.handle,coalesce(nullif(g.name,''),r.label),g.principal from roster r
                    join registrations g on r.id=g.aid where r.id=? and r.archived=0''',(ids[0],)).fetchone()
            expected=data.get('identity')
            if (not row or type(expected)!=list or list(row)!=expected or
                data.get('collector') is not bool(syncdesk.collector())):
                raise ValueError('账号登记或同步范围已变化，请刷新后重新核对。')
            edit='archive'
        archive_edit=edit in ('archive','recover')
        local_archives=set(get(c,'team.localArchives',[])) if archive_edit else set()
        active_team=None
        for uid in set(ids):
            if not c.execute('select 1 from registrations where aid=?',(uid,)).fetchone():raise ValueError('请先登记账号。')
            if edit=='profile':
                if len(ids)!=1:raise ValueError('一次编辑一个账号。')
                c.execute("update registrations set name=coalesce(nullif(?,\'\'), name),revision=revision+1 where aid=?",(str(data.get('label','')).strip()[:88],uid))
                c.execute('UPDATE roster SET label=?,handler=?,watched=? WHERE id=?',(str(data.get('label',''))[:88],owner or None,int(bool(data.get('watched'))),uid))
            elif edit=='assign':c.execute('UPDATE roster SET handler=? WHERE id=?',(owner or None,uid))
            elif edit in ('watch','unwatch'):raise ValueError('采集范围随当前有效登记更新，请刷新账号管理。')
            elif archive_edit:
                reg=c.execute('''select g.source_id,g.origin,r.platform,r.handle,o.aid as overlap
                    from registrations g join roster r on r.id=g.aid left join sd_overlap o on o.aid=r.id
                    where g.aid=?''',(uid,)).fetchone()
                if reg['origin']=='团队同步' or reg['overlap'] is not None:
                    sid='team/'+reg['platform']+'/'+reg['handle'].casefold()
                    if reg['origin']=='团队同步' and sid!=reg['source_id']:raise ValueError('团队登记标识已变化，请刷新后重试。')
                    if edit=='archive':
                        local_archives.add(sid)
                    else:
                        if active_team is None:
                            import syncdesk
                            active_team=syncdesk.current_team_ids(c)
                        if sid not in active_team:raise ValueError('该账号未在团队有效登记中，请联系采集机管理员恢复。')
                        local_archives.discard(sid)
                c.execute('UPDATE roster SET archived=? WHERE id=?',(int(edit=='archive'),uid))
            else:raise ValueError('不支持的操作。')
        if archive_edit:setval(c,'team.localArchives',sorted(local_archives))
        return {'modified':len(set(ids))}

