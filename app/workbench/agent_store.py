"""Xiaoma's local, member-scoped history. Documents are protected BLOBs, never public paths."""
import base64,hashlib,json,secrets,sqlite3
from contextlib import contextmanager
import appdb as a

def ident():return secrets.token_hex(16)
def now():return a.stamp()[:19].replace('T',' ')
pack=a.pack
def rows(db,sql,*args):return [dict(row) for row in db.execute(sql,args)]
@contextmanager
def db(write=False):
    c=sqlite3.connect(a.DATA/'pony.sqlite3',timeout=4)
    c.row_factory=sqlite3.Row
    try:
        c.execute('PRAGMA foreign_keys=ON')
        c.execute('PRAGMA secure_delete=ON')
        c.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
        yield c
        c.commit()
    except Exception:
        c.rollback();raise
    finally:c.close()

def init():
    with db(True) as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY,uid INTEGER NOT NULL,area TEXT,title TEXT,changed TEXT,
          role TEXT,required TEXT DEFAULT '[]',summary TEXT DEFAULT '',through INTEGER DEFAULT 0);
        CREATE INDEX IF NOT EXISTS chat_order ON chats(uid,changed);
        CREATE TABLE IF NOT EXISTS turns(id INTEGER PRIMARY KEY,chat TEXT REFERENCES chats ON DELETE CASCADE,
          role TEXT,content TEXT,extra TEXT,ts TEXT);
        CREATE INDEX IF NOT EXISTS turn_order ON turns(chat,id);
        CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,chat TEXT REFERENCES chats ON DELETE CASCADE,
          turn INTEGER,status TEXT,plan TEXT,started TEXT,updated TEXT,ended INTEGER DEFAULT 0);
        CREATE INDEX IF NOT EXISTS runs_by_chat ON runs(chat,turn);
        CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,run TEXT REFERENCES runs ON DELETE CASCADE,ts TEXT,tool TEXT,phase TEXT,note TEXT);
        CREATE INDEX IF NOT EXISTS run_events ON events(run,seq);
        CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,run TEXT REFERENCES runs ON DELETE CASCADE,name TEXT,
          digest TEXT,preview TEXT,raw BLOB,ts TEXT);
        CREATE TABLE IF NOT EXISTS memories(id TEXT PRIMARY KEY,uid INTEGER,content TEXT,ts TEXT,UNIQUE(uid,content));
        CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY,uid INTEGER,ts TEXT,action TEXT,ref TEXT);
        """)
        c.execute('BEGIN IMMEDIATE')
        for run in rows(c,'select * from runs where ended=0'):
            finish(c,run,'interrupted','PathPony上次退出时任务尚未完成。已停止自动执行，请核对记录后再试。',{})

def scope(u):
    if u['role']=='owner':return None
    if u['role']!='staff':raise PermissionError()
    with a.connection() as c:return {r['id'] for r in a.roster(c,u)}

def allowed(row,u,visible):
    return row and row['uid']==u['id'] and (u['role']=='owner' or
        (row['role']=='staff' and set(json.loads(row['required']))<=visible))
def chat(c,u,cid,visible):
    row=c.execute('select * from chats where id=? and uid=?',(cid,u['id'])).fetchone()
    if not allowed(row,u,visible):raise PermissionError()
    return dict(row)
def require(c,u,cid,visible,ids):
    row=chat(c,u,cid,visible)
    if visible is not None:
        if not set(ids)<=visible:raise PermissionError()
        c.execute('update chats set required=? where id=?',(pack(sorted(set(json.loads(row['required']))|set(ids))),cid))
def memory(c,uid):
    return rows(c,'select id,content,ts from memories where uid=? order by rowid desc',uid)
def remember(c,uid,value):
    c.execute('insert or ignore into memories values(?,?,?,?)',(ident(),uid,value,now()))
    c.execute('delete from memories where uid=? and rowid not in (select rowid from memories where uid=? order by rowid desc limit 24)',(uid,uid))
    audit(c,uid,'保存个人偏好','')
def audit(c,uid,action,ref):
    c.execute('insert into audit(uid,ts,action,ref) values(?,?,?,?)',(uid,now(),action,ref))
def listing(u):
    visible=scope(u)
    with db() as c:
        items=[]
        for r in rows(c,'select *,exists(select 1 from runs where chat=chats.id and ended=0) as active from chats where uid=? order by changed desc,rowid desc',u['id']):
            if allowed(r,u,visible):
                items.append({**{k:r[k] for k in ['id','title','changed','area','active']},'compressed':bool(r['through'])})
        return dict(items=items,memories=memory(c,u['id']),log=rows(c,'select ts,action from audit where uid=? order by seq desc limit 30',u['id']))

def event(c,rid,tool,phase,note):
    c.execute('insert into events(run,ts,tool,phase,note) values(?,?,?,?,?)',(rid,now(),tool,phase,note[:400]))
    c.execute('update runs set updated=? where id=?',(now(),rid))
def message(c,cid,role,text,extra):
    c.execute('update chats set changed=? where id=?',(now(),cid))
    return c.execute('insert into turns(chat,role,content,extra,ts) values(?,?,?,?,?)',(cid,role,text,pack(extra),now())).lastrowid
def begin(u,cid,area,q,follow,*,image_count=0,table=False,source_turn=None):
    visible=scope(u)
    with db(True) as c:
        if c.execute('select 1 from runs join chats on runs.chat=chats.id where uid=? and ended=0',(u['id'],)).fetchone():
            raise ValueError('你还有进行中的任务。请从会话列表打开，完成或停止后再试。')
        if cid:chat(c,u,cid,visible)
        else:
            cid=ident()
            c.execute('insert into chats(id,uid,area,title,changed,role) values(?,?,?,?,?,?)',
                (cid,u['id'],area,' '.join(q.split())[:38],now(),u['role']))
        tid=message(c,cid,'user',q,{'follow':follow,'imageCount':image_count,'table':table,'sourceTurn':source_turn})
        rid=ident()
        c.execute("insert into runs values(?,?,?,'working','[]',?,?,0)",(rid,cid,tid,now(),now()))
        event(c,rid,'任务','开始','核对身份、会话和数据范围')
        return cid,rid
def finish(c,run,phase,text,extra):
    if not c.execute("update runs set ended=1,status=?,updated=? where id=? and ended=0",(phase,now(),run['id'])).rowcount:return
    event(c,run['id'],'任务',dict(done='完成',stopped='停止',failed='失败',partial='有缺项',interrupted='中断').get(phase,'结束'),text[:100])
    message(c,run['chat'],'assistant',text,{**extra,'run':run['id']})
def files(c,rid):
    return rows(c,'select id,name,digest,ts,length(raw) as size from files where run=? order by rowid',rid)
def save(c,rid,name,view,data):
    digest=hashlib.sha256(data).hexdigest()
    c.execute('insert into files values(?,?,?,?,?,?,?)',(ident(),rid,name,digest,pack(view),data,now()))
def document(u,cid,fid,download):
    visible=scope(u)
    with db() as c:
        chat(c,u,cid,visible)
        f=c.execute('select f.* from files f join runs r on f.run=r.id where r.chat=? and f.id=?',(cid,fid)).fetchone()
        if not f:raise PermissionError()
        if hashlib.sha256(f['raw']).hexdigest()!=f['digest']:raise ValueError('文档完整性校验失败，请重新生成。')
        return dict(name=f['name'],digest=f['digest'],**({'data':base64.b64encode(f['raw']).decode()} if download else {'view':json.loads(f['preview'])}))

# Preserve every original message. Only the working context is compacted.
BUDGET=5400
def context(u,cid):
    visible=scope(u)
    with db(True) as c:
        r=chat(c,u,cid,visible)
        tail=rows(c,'select id,role,content,extra,ts from turns where chat=? and id>? order by id',cid,r['through'])
        old=json.loads(r['summary']) if r['summary'] else dict(goals=[],facts=[],sources=[],documents=[],pending=[],errors=[])
        # Keep both sides of each exchange together and always include the current goal.
        total=sum(len(t['content'])+36 for t in tail)
        if len(tail)>14 or total>BUDGET:
            while len(tail)>3 and (len(tail)>8 or total>BUDGET*0.70):
                for _ in range(2):
                    t=tail.pop(0);total-=len(t['content'])+36
                    info=json.loads(t['extra']);text=t['content']
                    if t['role']=='user':old['goals'].append(text[:240])
                    else:
                        end=c.execute('select status from runs where id=?',(info.get('run'),)).fetchone()
                        if end and end[0]!='done':
                            old['errors'].append(text[:118]);old['pending'].append(old['goals'][-1][:130])
                        old['facts'].append(t['ts'][:10]+' '+text[:440])
                        old['sources'].extend(info.get('sources',[])[:4])
                        old['documents'].extend(v['name']+' · '+v['id'] for v in files(c,info.get('run')))
                    r['through']=t['id']
            for key,x in old.items():
                x=list(dict.fromkeys(x))
                n=6 if key in ('goals','facts','documents','sources') else 3
                old[key]=x if len(x)<=n else (x[:1]+x[-n+1:] if key not in ('pending','errors') else x[-n:])
            r['summary']=pack(old)
            c.execute('update chats set through=?,summary=? where id=?',(r['through'],r['summary'],cid))
        prefs=[i['content'] for i in memory(c,u['id'])]
        # Raw excerpts come from this conversation only. Retrieve goal and answer on explicit recall.
        recall=[]
        import re
        q=tail[-1]['content']
        if r['through'] and re.search('之前|先前|最初|上次|刚才|刚刚|前面|最早|此前|结论|接着|继续|还记得|刚开始|第一',q):
            terms=set(re.findall(r'[\w-]{3,}',q.lower()))
            pool=rows(c,'select id,role,content from turns where chat=? and id<=? order by id',cid,r['through'])
            pairs=[pool[i:i+2] for i in range(0,len(pool),2)]
            def score(pair):
                s=' '.join(v['content'] for v in pair).lower()
                return sum(1 for t in terms if t in s)+sum(1 for i in range(len(q)-1) if q[i:i+2] in s)
            picks=[pairs[0],max(pairs,key=score),pairs[-1]] if pairs else []
            recall=list({m['id']:dict(role=m['role'],content=m['content'][:650]) for pair in picks for m in pair}.values())
        return dict(preferences=prefs,summary=old if r['through'] else {},recalled=recall,
                    recent=[dict(role=t['role'],content=t['content']) for t in tail[:-1]],goal=q)

def snapshot(u,cid):
    visible=scope(u)
    with db() as c:
        info=chat(c,u,cid,visible)
        if not info:return
        runs={}
        for x in rows(c,'select * from runs where chat=? order by turn',cid):
            x['plan']=json.loads(x['plan'])
            x['events']=rows(c,'select seq,ts,tool,phase,note from events where run=? order by seq',x['id'])
            x['files']=files(c,x['id'])
            runs[x['id']]=x
        turns=[]
        for t in rows(c,'select * from turns where chat=? order by id',cid):
            t.update(json.loads(t.pop('extra')))
            if t.get('run'):t['task']=runs.get(t['run'])
            turns.append(t)
        return dict(id=cid,title=info['title'],area=info['area'],summary=json.loads(info['summary']) if info['summary'] else {},
                    turns=turns,active=next((r for r in runs.values() if not r['ended']),None))


def previous_view(u,cid):
    visible=scope(u)
    with db() as c:
        chat(c,u,cid,visible)
        record=c.execute('select f.preview from files f join runs r on f.run=r.id where r.chat=? order by f.rowid desc limit 1',(cid,)).fetchone()
        return json.loads(record[0]) if record else None
