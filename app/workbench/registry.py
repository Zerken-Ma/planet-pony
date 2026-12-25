"""Business registration is the only admission path for analytics. Member access is separate."""
import re, json, unicodedata, time
from urllib.parse import urlsplit,unquote,quote,parse_qs
from matrix import PLATFORMS,reader
from web.vault import seal,unseal

HOSTS={'youtube':('www.youtube.com','youtube.com','m.youtube.com','studio.youtube.com'),
       'instagram':('www.instagram.com','instagram.com'),'tiktok':('www.tiktok.com','tiktok.com'),
       'x':('x.com','www.x.com','twitter.com','www.twitter.com')}
BASE={p:'https://'+v[0]+'/' for p,v in HOSTS.items()}
CODES={'tk':'tiktok','tb':'youtube','yt':'youtube','ig':'instagram','x':'x','fb':'facebook'}
def normalized(s):
    return unicodedata.normalize('NFKC',str(s or '')).strip().lstrip('@')
def valid_handle(s):
    return bool(re.fullmatch(r'[\w.·-]{1,100}',s)) and s not in ('.','..')
def parts(p,url):
    if not isinstance(url,str) or not url or re.search(r'[\x00-\x20\\]',url):return []
    try:
        u=urlsplit(url)
        if u.scheme not in ('http','https') or u.netloc.lower() not in HOSTS.get(p,()):return []
        return [unquote(x) for x in u.path.strip('/').split('/')]
    except ValueError:return []
def parse_home(p,url):
    a=parts(p,url)
    if not a:return ''
    if p=='youtube' and len(a)>1 and a[0]=='channel' and re.fullmatch(r'UC[\w-]{22}',a[1],re.ASCII):return a[1]
    if p in ('tiktok','youtube') and not a[0].startswith('@'):return ''
    if len(a)>1 and (p,a[1]) not in (('instagram','reels'),('youtube','shorts'),('youtube','videos'),('youtube','featured'),('youtube','about')):return ''
    v=normalized(a[0])
    if p=='x' and v.casefold() in ('home','notifications','compose','messages','settings','explore','i','search','intent','login','share'):return ''
    if p=='instagram' and v.casefold() in ('p','reels','reel','stories','direct','accounts','explore'):return ''
    return v if valid_handle(v) else ''
def home(p,handle,url=''):
    if p not in BASE:return ''
    h=parse_home(p,url) or normalized(handle)
    if not valid_handle(h):return ''
    if p=='youtube' and re.fullmatch(r'UC[\w-]{22}',h,re.ASCII):return BASE[p]+'channel/'+h
    result=BASE[p]+('@' if p in ('tiktok','youtube') else '')+quote(h)+('/' if p=='instagram' else '')
    return result if parse_home(p,result) else ''
def work(p,handle,pid,url=''):
    v=str(pid or '')
    a=parts(p,url)
    if p=='instagram':
        if len(a)==2 and a[0] in ('p','reels','reel') and re.fullmatch('[A-Za-z0-9_-]{1,48}',a[1]):
            return BASE[p]+a[0]+'/'+a[1]+'/'
        return ''
    if p=='youtube' and re.fullmatch('[a-zA-Z0-9_-]{11}',v):
        return BASE[p]+('shorts/' if a==['shorts',v] else 'watch?v=')+v
    if p in ('tiktok','x') and re.fullmatch(r'[0-9]{1,28}',v):
        stem=home(p,handle)
        if stem:return stem+('/video/' if p=='tiktok' else '/status/')+v
    return ''

def schema(c):
    c.execute("""create table if not exists registrations(
      id integer primary key, source_id text unique, aid integer unique references roster(id),
      name text, platform text, homepage text, principal text, subject text, launched text,
      initial text, email text default '', password text default '', factor text default '',
      origin text, issue text default '', changed text, revision integer default 1)""")
    if 'url' not in {r[1] for r in c.execute('pragma table_info(measurements)')}:
        c.execute("alter table measurements add column url text default ''")
    c.execute("create table if not exists profile_links(aid integer primary key references roster(id),url text)")
    # Previous versions inserted local registrations straight into the roster.
    if not c.execute("select 1 from prefs where name='registry.v1'").fetchone():
        c.execute("""insert or ignore into registrations(aid,name,platform,homepage,principal,subject,launched,initial,origin,changed)
          select r.id,coalesce(nullif(r.label,''),r.handle),r.platform,'',coalesce(m.name,''),'','','','PathPony',r.created from roster r
          left join members m on m.id=r.handler where r.legacy is null""")
        c.execute("insert into prefs values('registry.v1','true')")

    c.execute('''CREATE TABLE IF NOT EXISTS roster_events(
       id INTEGER PRIMARY KEY,at TEXT NOT NULL,aid INTEGER NOT NULL,kind TEXT NOT NULL,
       platform TEXT,handle TEXT,label TEXT,principal TEXT)''')
    c.execute('CREATE INDEX IF NOT EXISTS roster_dates ON roster_events(at,aid)')
    # Capture effective roster changes in the same transaction as a UI edit,
    # assistant action or registry reconciliation. Do not count initial imports.
    for name,change,cond in [
        ('added','after insert on registrations','new.aid is not null'),
        ('completed','after update of aid on registrations','old.aid is null and new.aid is not null'),
        ('status','after update of archived on roster','old.archived<>new.archived')]:
        obj='new.id' if name=='status' else 'new.aid'
        initial='' if name=='status' else " and (new.origin<>'飞书登记' or exists(select 1 from prefs where name='registry.feishu.at'))"
        c.execute(f'''create trigger if not exists ark_roster_{name} {change}
            when {cond}{initial} begin
            insert into roster_events(at,aid,kind,platform,handle,label,principal)
            select strftime('%Y-%m-%dT%H:%M:%S','now','+8 hours')||'+08:00',r.id,
                   case when r.archived then '移除' else '增加' end,r.platform,r.handle,g.name,g.principal
            from roster r join registrations g on g.aid=r.id where r.id={obj}; end''')
    c.execute('''create table if not exists principal_changes(
        id integer primary key,aid integer not null,at text not null,old_name text,new_name text)''')
    c.execute('create index if not exists principal_changes_by_time on principal_changes(aid,at)')
    c.execute('''create trigger if not exists ark_principal_transfer after update of principal on registrations
        when new.aid is not null and coalesce(new.principal,'')<>coalesce(old.principal,'') and new.origin<>'团队同步'
        begin
        insert into principal_changes(aid,at,old_name,new_name)
        values(new.aid,strftime('%Y-%m-%dT%H:%M:%S','now','+8 hours')||'+08:00',coalesce(old.principal,''),coalesce(new.principal,''));
        end''')
    import appdb as a
    if not a.get(c,'changes.since'):a.setval(c,'changes.since',a.stamp())

def clean(d,k,n):
    x=str(d[k] if d.get(k)!=None else '').strip()
    if len(x)>n or '\0' in x:raise ValueError('单项内容过长或含无效字符，请检查。')
    return x

def link(c,p,h):
    if p=='youtube' and h.startswith('UC'):
        for r in c.execute("select aid,url from profile_links"):
            if parse_home('youtube',r['url'])==h:return r['aid']
    row=c.execute("select id from roster where platform=? and handle=? collate nocase",(p,h)).fetchone()
    return row[0] if row else None
def put(c,d,*,source=None):
    import appdb as a
    rid=int(d.get('id') or 0)
    old=c.execute('select * from registrations where id=?',(rid,)).fetchone() if rid else None
    if rid and (not old or old['revision']!=d.get('revision')):raise ValueError('资料有更新，请重新打开后再编辑。')
    rec={k:clean(d,k,n) for k,n in [('name',140),('platform',24),('homepage',1024),('principal',120),('subject',400),('launched',60),('initial',50)]}
    p,name,url=rec['platform'],rec['name'],rec['homepage']
    if not source:
        if url and '://' not in url and '.' in url:
            url=rec['homepage']='https://'+url
        if p and p not in (*PLATFORMS,'facebook'):raise ValueError('请选择分发平台。')
        if not any(rec.values()) and not any(d.get(k) for k in ('email','password','factor')):raise ValueError('请至少填写一项资料。')
    h=parse_home(p,url)
    if not url:
        candidate=normalized(name)
        if old and old['aid'] and p==old['platform'] and name==old['name']:
            h=c.execute('select handle from roster where id=?',(old['aid'],)).fetchone()[0]
        elif valid_handle(candidate) and (not source and not (old and old['origin']=='飞书登记' and old['name']==name and not old['aid']) or link(c,p,candidate)):h=candidate
    if d.get('_batch') and not source:h=normalized(d.get('handle'))
    issue=('暂未支持此平台采集' if p and p not in PLATFORMS else '缺少分发平台' if not p else '缺少账号名称' if not name else
           '请补充有效的个人主页' if not valid_handle(h) or not home(p,h) else '')
    aid=None
    if not issue:
        aid=link(c,p,h)
        # Keep the durable account key. Only the public lookup name can change.
        same=lambda left,right: left==right if p=='youtube' and (left.startswith('UC') or right.startswith('UC')) else left.casefold()==right.casefold()
        for other in c.execute("select r.id,g.homepage from roster r join registrations g on r.id=g.aid where not r.archived and r.platform=? and g.id<>?",(p,rid)):
            if not source and same(parse_home(p,other[1]),h):raise ValueError('该主页已被使用，请检查是否重复登记。')
        if old and old['aid'] and p==old['platform'] and not aid and url:
            if same(parse_home(p,old['homepage'] or ''),h) or d.get('verifyRename') is True:
                aid=old['aid']
        occupied=c.execute("select id from registrations where aid=? and id<>?",(aid,rid)).fetchone() if aid else None
        if occupied:
            if not source:raise ValueError('这个平台账号已登记，请在列表中打开资料修改。')
            issue='同平台重复登记，待核对';aid=None
        if not issue and not aid:
            aid=c.execute("insert into roster(platform,handle,label,watched,created) values(?,?,?,?,?)",(p,h,name,int(not source and bool(d.get('watched',True))),a.stamp())).lastrowid
    if old and old['aid'] and old['aid']!=aid:
        if not aid:raise ValueError('原登记账号已关联数据，请保留有效的账号名和平台。可归档后另存新资料。')
        raise ValueError('这个修改会把历史数据换到另一个账号。请另外登记新账号，原账号可以归档。')
    if aid and not source:
        if 'watched' in d:c.execute('update roster set watched=? where id=?',(int(bool(d['watched'])),aid))
        if 'handler' in d:
            handler=int(d.get('handler') or 0) or None
            if handler and not c.execute('select 1 from members where enabled=1 and id=?',(handler,)).fetchone():raise ValueError('请选择可用的工作空间成员。')
            c.execute('update roster set handler=? where id=?',(handler,aid))
    if any(d.get(k) for k in ('email','password','factor')):
        raise ValueError('工作台不保存平台登录信息')
    rec.update(email='',password='',factor='')
    rec.update(aid=aid,issue=issue,changed=a.stamp())
    if rid:
        c.execute('update registrations set '+','.join(k+'=?' for k in rec)+',revision=revision+1 where id=?',(*rec.values(),rid))
    else:
        rec.update(origin='飞书登记' if source else 'PathPony',source_id=source)
        rid=c.execute('insert into registrations('+','.join(rec)+') values('+','.join('?' for k in rec)+')',tuple(rec.values())).lastrowid
    return {'id':rid,'aid':aid,'issue':issue,'modified':1}

def import_once(c,base):
    if c.execute("select 1 from prefs where name='registry.feishu.at'").fetchone():return
    with reader(base) as db:
        if not db.execute("select 1 from sqlite_master where type='table' and name='sheets'").fetchone():return
        for r in db.execute("select account_id,platform_code,handle,url from accounts"):
            row=c.execute('select id from roster where legacy=? and platform=? and handle=? collate nocase',(r[0],r[1],normalized(r[2]))).fetchone()
            if row and r[3]:
                u=home(r[1],r[2],r[3])
                if u:c.execute('insert or ignore into profile_links values(?,?)',(row[0],u))
        for sid,val in db.execute("select fingerprint,fields from sheets where title='账号登记' order by rowid"):
            r=json.loads(val)
            if not r:continue
            p=str(r.get('分发平台') or '').strip().casefold()
            d={'name':r.get('账号名称'),'platform':CODES.get(p,p),'principal':r.get('负责人'),'subject':r.get('账号内容'),
               'homepage':r.get('主页链接'),'launched':r.get('启动时间'),'initial':r.get('账号初始粉丝量')}
            put(c,d,source=sid)
        c.execute("insert into prefs values('registry.feishu.at',?)",(json.dumps(json.loads(db.execute('select doc from inventory').fetchone()[0])['feishu_at']),))
def detail(c,rid):
    r=c.execute('select * from registrations where id=?',(rid,)).fetchone()
    if not r:raise ValueError('请重新选择账号。')
    d={k:r[k] for k in ('id','name','principal','platform','subject','homepage','launched','initial','revision','issue','aid','origin')}
    for k in ('password','factor','email'):d['has_'+k]=bool(r[k])

    return d
def extras(c):
    return [dict(x) for x in c.execute("select id as reg_id, platform,name as label, principal as owner,issue,origin from registrations where aid is null order by id desc")]
# Only authorized internet packets carry these cards. Files used for analytics,
# plain LAN copies, exports and the general roster never include login values.
LOGIN_FIELDS=()
def with_team_cards(doc,box):
    import appdb as a
    cards={}
    targets={x[0]:(x[1],x[2]) for x in doc['people'] if not x[7]}
    with a.connection() as c:
        for row in c.execute("""select r.id,r.platform,r.handle,g.launched,g.initial,g.email,g.password,g.factor
                from registrations g join roster r on r.id=g.aid where not r.archived"""):
            i=row['id']
            if targets.get(i)!=(row['platform'],row['handle']):continue
            card={k:row[k] or '' for k in ('launched','initial')}
            for k in LOGIN_FIELDS:
                if not row[k]:continue
                value=unseal(row[k]) if row[k].startswith('dpapi:') else ''
                if not value:
                    card[k]=None
                    continue
                record=['ark.team.profile.1',doc['generated'],i,row['platform'],row['handle'],k,value]
                card[k]=box.encrypt(a.pack(record).encode()).hex()
            cards[str(i)]=card
    return dict(doc,ext=dict(doc['ext'],teamCards=cards))

def team_map(c):
    import appdb as a,syncdesk as desk,teamsync as net
    if desk.collector():
        if (a.DATA/'internet.host').is_file():return None
        return {}
    if (a.LEGACY!=desk.client_base() or not (a.DATA/'internet.device').is_file()
        or not desk.stamp() or desk.stamp()!=a.get(c,'team.stamp')
        or net.state().get('phase') not in ('online','offline','failed')):return {}
    return a.get(c,'team.patchMap',{})

def team_directory(c,u,people):
    # No change to the scoped roster used by reports, permissions, or edits.
    scope=team_map(c)
    if scope=={}:return []
    def shared(p):
        return not p['archived'] and (scope is None or str(p['id']) in scope)
    for p in people:p['team_card']=shared(p)
    if u['role']=='owner':return []
    seen={p['id'] for p in people}
    fields=('id','reg_id','platform','handle','public_handle','label','owner','subject','profile_url','paused','origin','influencer')
    return [dict({k:p.get(k) for k in fields},team_card=True,profile_only=True)
            for p in active(c) if shared(p) and p['id'] not in seen]

def team_record(c,u,rid):
    import appdb as a,syncdesk as desk
    if type(rid) is not int or not c.execute('select 1 from members where enabled=1 and id=? and role=?',(u['id'],u['role'])).fetchone():
        raise PermissionError
    scope=team_map(c)
    p=next((r for r in active(c) if r['reg_id']==rid),None)
    if not p or (scope is not None and str(p['id']) not in scope):raise PermissionError
    if scope is None:
        r=c.execute('select launched,initial,email,password,factor,revision from registrations where id=?',(rid,)).fetchone()
        return p,dict(r),p['id'],str(r['revision'])
    host=scope[str(p['id'])]
    doc=json.loads((desk.client_base()/'team.json').read_text('utf8'))
    cards=doc.get('ext',{}).get('teamCards',{})
    card=cards.get(str(host))
    return p,card,host,a.get(c,'team.stamp')

def team_profile(u,d):
    import appdb as a,syncdesk as desk,teamsync as net,systemdesk
    rid=d.get('id')
    with a.connection() as c:
        p,card,host,stamp=team_record(c,u,rid)
        key=[stamp,host,p['platform'],p['handle']]
        remote=not desk.collector()
        if 'field' not in d:
            fields={k:('unavailable' if card is None else 'empty' if k not in card
                      else 'error' if card[k] is None else 'saved' if card[k] else 'empty') for k in LOGIN_FIELDS}
            return dict(key=key,fields=fields,remote=remote,ready=card is not None,
                        launched=(card or {}).get('launched'),initial=(card or {}).get('initial'),
                        name=p['label'],platform=p['platform'],handle=p['public_handle'],
                        homepage=p['profile_url'],principal=p['owner'],subject=p['subject'])
        raise PermissionError('不共享登录信息')

def pause_history(c):
    row=c.execute("select value from prefs where name='capture.pauseHistory'").fetchone()
    data=json.loads(row[0]) if row else {}
    if not isinstance(data,dict):raise ValueError('暂停记录无效。')
    for key,events in data.items():
        if (not key.isdecimal() or not isinstance(events,list) or
            any(type(t) is not int or t<=0 for t in events) or events!=sorted(set(events))):
            raise ValueError('暂停时间顺序无效。')
    return data

def paused(c,aid):
    return bool(len(pause_history(c).get(str(aid),[]))%2)

def active(c,uid=None,archived=False,watch=False):
    # Team classification uses local roster IDs. Preserve the local origin for
    # archive/recovery rules and never infer a category from a name or subject.
    pref=c.execute("select value from prefs where name='team.influencer_aids'").fetchone()
    linked=json.loads(pref[0]) if pref else []
    influencer_ids={x for x in linked if type(x) is int} if isinstance(linked,list) else set()
    where=['g.aid is not null'];args=[]
    if not archived:where+=['r.archived=0']
    # Registration is the only admission list. Legacy watched flags were off for all Feishu imports.
    if watch:where+=["r.archived=0 and r.platform in ('tiktok','youtube','instagram','x')"]
    if uid:where+=['r.handler=?'];args.append(uid)
    # A registration may be visible before its first allowed collection window.
    start=c.execute("select value from prefs where name='capture.deferUntil'").fetchone()
    defer=json.loads(start[0]) if start else {}
    history=pause_history(c)
    now=time.time()
    rows=[]
    for v in c.execute("""select r.*,g.id reg_id,g.origin,g.name reg_name,g.principal owner,g.subject,g.homepage,l.url as profile_url,
        (g.principal<>'' and g.subject<>'' and g.homepage<>'' and g.launched<>'' and g.initial<>'') filled
        from roster r join registrations g on r.id=g.aid left join profile_links l on l.aid=r.id where """+' and '.join(where)+' order by g.id desc',args):
        t=dict(v)
        delayed=defer.get(str(t['id']),0)>now
        t['pause_epoch']=len(history.get(str(t['id']),[]))
        t['paused']=bool(t['pause_epoch']%2)
        if watch and (delayed or t['paused']):continue
        t['influencer']=t['origin']=='合作账号' or t['id'] in influencer_ids
        t['watched']=int(not delayed and not t['paused'] and not t['archived'] and t['platform'] in PLATFORMS);t['label']=t.pop('reg_name') or t['label']
        t['profile_url']=home(t['platform'],t['handle'],t.pop('homepage') or t.get('profile_url'))
        t['public_handle']=parse_home(t['platform'],t['profile_url']) or t['handle']
        if delayed:t['issue']='已登记 · '+time.strftime('%m-%d %H:%M',time.gmtime(defer[str(t['id'])]+28800))+' 起采集'
        elif t['public_handle'].casefold()!=t['handle'].casefold():t['issue']='主页已变更 · 按平台 ID 核验'
        rows.append(t)
    return rows


def stable_profile_id(platform,profile):
    field={'tiktok':'secUid','instagram':'user_id','x':'user_id','youtube':'channel_id'}.get(platform)
    v=str((profile or {}).get(field) or '').strip()
    return v if v.casefold() not in ('none','null','0','unknown') else ''

def prior_profile_ids(db,aid,platform,handle):
    if not aid or not db.execute("select 1 from sqlite_master where name='daily_refresh_state'").fetchone():return set()
    k=json.dumps([platform,handle],ensure_ascii=False,separators=(',',':'))
    ids=set()
    for row in db.execute('select state_json from daily_refresh_state where account_key=? collate nocase order by day desc',(k,)):
        state=json.loads(row[0])
        if state.get('account_id')==aid:
            uid=stable_profile_id(platform,state.get('profile'))
            if uid:ids.add(uid)
    return ids

def profile_decision(ids,platform,profile,renamed):
    uid=stable_profile_id(platform,profile)
    if len(ids)>1 or (uid and ids and uid not in ids):return 'identity_mismatch'
    if renamed and (not uid or not ids):return 'identity_unverified'
    return ''
