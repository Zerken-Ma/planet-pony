"""Local, owner-confirmed reconciliation of sanitized Feishu imports. Never mutate a linked identity."""
import appdb as a
from matrix import reader
import registry as g
import json,hashlib,time,secrets,threading
issued={}
guard=threading.Lock()

def source():return a.DATA/'feishu-readback'
def present():return (source()/'data/tiktok_trial.db').is_file()
def incoming():
    with reader(source()) as db:
        info=json.loads(db.execute('select doc from inventory').fetchone()[0])
        rows={}
        for k,data in db.execute("select fingerprint,fields from sheets where title='账号登记' and fields<>'{}' order by rowid"):
            r=json.loads(data)
            p=str(r.get('分发平台') or '').strip().casefold()
            rows[k]=dict(platform=g.CODES.get(p,p),**{x:str(r[y]).strip() if r.get(y)!=None else '' for x,y in
              [('name','账号名称'),('principal','负责人'),('subject','账号内容'),('homepage','主页链接'),('launched','启动时间'),('initial','账号初始粉丝量')]})
        if not rows or len(rows)!=info['sheets']['账号登记'][1]:raise ValueError('登记快照不完整，请核对历史库。')
        return info['feishu_at'],rows

def compare(c):
    at,rows=incoming()
    changes=[]
    old={r['source_id']:dict(r) for r in c.execute('''select g.*,r.archived,r.handle from registrations g left join roster r on g.aid=r.id
       where g.source_id is not null and g.origin='飞书登记' ''')}
    # A changed external row key is not an instruction to archive a verified identity.
    observed={g.link(c,row['platform'],h) for row in rows.values()
              if (h:=g.parse_home(row['platform'],row['homepage']))}
    for k in dict.fromkeys([*old,*rows]):
        cur=old.get(k) or {}
        new=rows.get(k,{})
        if not new and (not cur.get('aid') or cur.get('archived')):continue
        if new and cur and all(cur[f]==v for f,v in new.items()):continue
        p=new.get('platform');h=g.parse_home(p,new.get('homepage')) if p else ''
        target=g.link(c,p,h) if h else None
        op='archive' if not new else 'add' if not cur else 'replace' if cur.get('aid') and cur['aid']!=target else 'update'
        if cur.get('revision',1)>1 or cur.get('archived') or any(cur.get(i) for i in ('password','email','factor')):
            op='skip'
        if target and target!=cur.get('aid') and c.execute('select 1 from registrations where aid=?',(target,)).fetchone():op='skip'
        if op=='replace' and not h:op='skip'
        if op in ('archive','replace') and cur.get('aid') in observed:op='skip'
        changes.append(dict(key=k,op=op,id=cur.get('id'),aid=cur.get('aid'),revision=cur.get('revision'),
           label=cur.get('name') or new.get('name'),platform=p or cur['platform'],before=cur.get('handle') or '',after=h,data=new,
           diff=[f for f,v in new.items() if cur.get(f)!=v]))
    version=hashlib.sha256(a.pack([at,changes]).encode()).hexdigest()
    return at,changes,version

def review(sid,d):
    if not present():raise ValueError('没有新的飞书登记快照。')
    apply=d.get('action')=='apply'
    with guard,a.connection(apply) as c:
        at,rows,v=compare(c)
        if apply:
            token=issued.pop(sid,None)
            if not token or token[0]!=d.get('nonce') or token[1]!=v or time.monotonic()>token[2]:
                raise ValueError('登记内容或确认已变化，请重开核对。')
            n=0
            for r in rows:
                if r['op']=='skip':continue
                if r['op'] in ('replace','archive'):
                    c.execute('update roster set archived=1,watched=0 where id=?',(r['aid'],))
                    if r['op']=='replace':c.execute('update registrations set source_id=null where id=?',(r['id'],))
                if r['op']!='archive':
                    item=dict(r['data'])
                    if r['op']=='update':item.update(id=r['id'],revision=r['revision'])
                    g.put(c,item,source=r['key'])
                n+=1
            a.setval(c,'registry.feishu.review',dict(at=at,count=n,applied=a.stamp(),digest=v,actor=1))
            return dict(count=n)
        nonce=secrets.token_hex(16)
        issued[sid]=(nonce,v,time.monotonic()+300)
        return dict(at=at,nonce=nonce,rows=[{k:r[k] for k in ('label','platform','before','after','op','diff')} for r in rows])
