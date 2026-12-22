"""One-way transfer of the registered team ledger. Only the registered projection is eligible for encrypted replication."""
import os,sys,re,time,threading,gzip,hashlib,json,sqlite3,contextlib,tempfile,shutil
from pathlib import Path
from datetime import datetime
if __name__=='__main__':sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'TD'))
import appdb as a,feed,registry
from matrix import reader,key,instant
TABLES={
 'accounts':'account_id! platform_code handle url display_name status first_seen last_seen',
 'account_snapshots':'id! account_id! captured_at followers! following! total_likes! video_count! source run_id!',
 'posts':'post_id! account_id! platform_post_id url title published_at duration_seconds views! likes! comments_count! shares! saves! first_seen updated_at',
 'post_snapshots':'id! post_id! captured_at views! likes! comments_count! shares! saves! run_id!',
 'runs':'id! started_at finished_at status api_calls!',
 'errors':'id! run_id! account_id! scope message created_at',
 'follower_observations':'observation_id platform handle captured_at followers! source source_row_id! ingested_at',
 'follower_anchor_choices':'platform handle anchor_at observation_id selected_at',
 'follower_period_results':'platform handle kind start_at end_at start_observation_id start_captured_at start_count! start_source start_source_row_id! end_observation_id end_captured_at end_count! end_source end_source_row_id! delta! coverage evaluated_at lifecycle'
}
NAME='星球小马团队.arkfeed'
HOST=False
_cached=''
LOCK=threading.Lock()
def home():return a.DATA.parents[3]
def root():
    setting=home()/'团队数据目录.txt'
    if setting.is_file():
        location=Path(setting.read_text('utf-8-sig').strip())
        if location.is_absolute():return location
    return home()/'团队数据'
def client_base():return a.DATA/'team-readonly'
def collector():
    return HOST
def stamp():
    try:return (client_base()/'received.txt').read_text('ascii').splitlines()[0]
    except (OSError,IndexError):return ''
def startup():
    global HOST
    HOST=True

def guard(v):
    if not isinstance(v,str):return v
    if len(v)>4800 or re.search(r'(?i)bearer\s+|sk-[a-z0-9_-]{10}|access_token|api[_ -]?key\s*[:=]|password\s*[:=]|https?://[^ ]+[?&](?:key|auth|token)=',v):return ''
    return v
def _admission_at(value):
    if not isinstance(value,str) or not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)',value):
        return False
    try:instant(value)
    except (ValueError,OverflowError):return False
    return True

def _apply_admissions(c,src,lookup,rows):
    if not isinstance(rows,list):raise ValueError('团队首次登记依据无效。')
    identities={r[0]:(r[1],r[2]) for r in src['people'] if not r[7]}
    # Restore any private pre-existing admission if the sender removes its
    # evidence. Never carry a remote ID forward after a change of identity.
    evidence=a.get(c,'registry.initialEvidence',{})
    for k,(stamp,prior) in a.get(c,'team.initialEvidence',{}).items():
        if evidence.get(k)!=stamp:continue
        if prior is None:evidence.pop(k,None)
        else:evidence[k]=prior
    mapped={}
    for i,p,h,at in rows:
        if type(i)!=int or identities.get(i)!=(p,h) or not _admission_at(at):
            raise ValueError('团队首次登记依据与账号不符。')
        k=str(lookup[i])
        if k in mapped:raise ValueError('重复的团队登记依据。')
        mapped[k]=[at,evidence.get(k)]
        evidence[k]=at
    a.setval(c,'registry.initialEvidence',evidence)
    a.setval(c,'team.initialEvidence',mapped)

def attach_registered_history():
    # An already registered account can acquire its first provider row while Ark stays open.
    # Never import an unregistered identity or change an existing binding.
    if not collector() or not a.has_source():return
    with a.connection() as c:
        pending=list(c.execute("""select r.id,r.platform,r.handle from roster r join registrations g on g.aid=r.id
                                  where r.legacy is null and not r.archived"""))
    if not pending:return
    with reader(feed.source()) as db:
        by_key={}
        for lid,p,h in db.execute("select account_id,platform_code,handle from accounts"):
            if h:by_key.setdefault((p,h.casefold()),[]).append((lid,h))
    with a.connection(True) as c:
        for aid,p,h in pending:
            matches=by_key.get((p,h.casefold()),[])
            if len(matches)!=1:continue
            lid,matched=matches[0]
            if p=='youtube' and h.startswith('UC') and h!=matched:continue
            c.execute("""update or ignore roster set legacy=? where id=? and platform=? and handle=?
                         and not archived and legacy is null and exists(select 1 from registrations where aid=?)""",
                      (lid,aid,p,h,aid))

def collect():
    attach_registered_history()
    import hotboard as h,insights,briefing
    with a.connection() as c:
        people={r['id']:r for r in a.roster(c,{'role':'owner'},True)}
        roster=[[i,*[guard(r.get(k)) for k in ['platform','handle','label','owner','subject','profile_url','archived','legacy']]] for i,r in people.items()]
        # Some old collector-only runtimes have no systemdesk module.
        try:import systemdesk
        except ModuleNotFoundError as exc:
            if exc.name!='systemdesk':raise
            ext={}
        else:ext=systemdesk.project_team(c,people)
        ext['influencer_aids']=sorted(i for i,x in people.items() if x.get('influencer') or x.get('origin')=='合作账号')
        import yt_channels
        ext['youtubePublic']=yt_channels.export(c,{i for i,r in people.items() if r['platform']=='youtube' and not r['archived']})
        ext['pauseProtocol']=1
        ext['pauseHistory']=[[int(i),times] for i,times in registry.pause_history(c).items() if int(i) in people]
        ext['captureStarts']=[[i,at] for key_id,at in a.get(c,'capture.deferUntil',{}).items() if key_id.isdigit() and (i:=int(key_id)) in people and type(at) is int and at>time.time()]
        journal=a.get(c,'capture.skipJournal',{})
        ext['capture_skips']=[[int(i),day,code] for day,rows in journal.items() if isinstance(rows,dict)
            for i,code in rows.items() if str(i).isdigit() and int(i) in people and code in ('legacy_missing','legacy_failed')]
        since=a.get(c,'changes.since','')
        active={i for i,r in people.items() if not r['archived']}
        evidence=a.get(c,'registry.initialEvidence',{})
        ext['initialEvidence']=[[i,r['platform'],r['handle'],evidence[str(i)]] for i,r in people.items()
            if i in active and _admission_at(evidence.get(str(i)))]
        # Keep the original five-column wire layout. Old clients already
        # understand disabled IDs, but must never receive withdrawn readings.
        if c.execute("select 1 from sqlite_master where type='table' and name='biz_disabled'").fetchone():
            ext['disabled']=[r[0] for r in c.execute('select job from biz_disabled where job>0 order by job')]
        disabled=set(ext.get('disabled',[]))
        jobs=[list(x) for x in c.execute("select id,day,opened,closed,state from jobs where id>0 and state in ('done','partial')") if x[0] not in disabled]
        done={x[0] for x in jobs}
        fields={x[1] for x in c.execute('pragma table_info(jobs)')}
        if 'mode' in fields:
            parent='base_job' if 'base_job' in fields else 'null'
            ext['job_retries']=[[j,base if base in done and base<j else None] for j,base in
                c.execute("select id,"+parent+" from jobs where mode='retry'") if j in done]
        if 'radar' in ext:
            ext['radar']=[r for r in ext['radar'] if r[0] in active and (r[-1] is None or r[-1] in done)]
        yt_first=a.get(c,'youtube.firstJob',2**62)
        receipts_local=[[x[0],x[1],x[2],briefing.cause(x[3]) if x[3] else '',*x[4:]] for x in c.execute('select job,aid,state,reason,sampled,followers,post_count,valid_count from receipts')
                        if x[0] in done and x[1] in active and not (x[0]>=yt_first and people[x[1]]['platform']=='youtube')]
        measurements=[]
        for x in c.execute('select job,aid,object,at,count,flag,title,published,url from measurements'):
            if x[0] not in done or x[1] not in active:continue
            r=people[x[1]]
            measurements.append([*x[:6],guard(x[6]),x[7],registry.work(r['platform'],r['handle'],x[2],x[8]) if x[2] else ''])
        changes=[[x['aid'],x['at'],x['kind'],guard(x['label']),guard(x['principal'])] for x in c.execute('select * from roster_events order by id') if x['aid'] in people]
    if not people:raise ValueError('尚无已登记账号。')
    mapping={key(r['platform'],r['handle']):i for i,r in people.items() if not r['archived']}
    lookup={x['legacy']:i for i,x in people.items() if x['legacy'] and not x['archived']}
    result={};accounts=set();posts=set();runs=set()
    src=feed.source()
    with reader(src) as c:
        if 'systemdesk' in sys.modules:
            import business
            ext['pageLimits']=business.page_limits(c,people)
        for tab,template in TABLES.items():
            fields=template.replace('!','').split()
            vals=[]
            for x in c.execute('select '+','.join(fields)+' from '+tab):
                if tab=='accounts':
                    if x[0] not in lookup or lookup[x[0]]!=mapping.get(key(x[1],x[2])):continue
                    accounts.add(x[0])
                elif tab=='post_snapshots':
                    if x[1] not in posts:continue
                    runs.add(x['run_id'])
                elif tab=='runs':
                    if x[0] not in runs:continue
                elif tab.startswith('follower_'):
                    if key(x['platform'],x['handle']) not in mapping:continue
                elif x['account_id'] not in accounts:continue
                if tab=='posts':posts.add(x[0])
                if tab=='account_snapshots':runs.add(x['run_id'])
                v=list(map(guard,x))
                if tab=='errors':v[4]=briefing.cause(x['message'])
                if tab in ('accounts','posts'):
                    if tab=='accounts':v[3]=registry.home(x[1],x[2],v[3] or '')
                    else:
                        r=people[lookup[x[1]]];v[3]=registry.work(r['platform'],r['handle'],x[2],v[3] or '')
                vals.append(v)
            result[tab]=vals
    receipts={}
    for f in (src/'output').glob('follower_snapshot_*.json'):
        if not f.is_file() or f.is_symlink() or not re.fullmatch(r'follower_snapshot_\d{8}[-_\dA-Za-z.]*\.json',f.name):continue
        try:
            if f.stat().st_size>2097152:raise ValueError()
            obj=json.loads(f.read_text('utf-8-sig'));instant(obj['anchor'])
            receipts[f.name]={'anchor':obj['anchor'],**{kind:[item[:2] for item in obj.get(kind,[]) if key(*item[:2]) in mapping] for kind in ('failed','rejected_zero')}}
        except (OSError,KeyError,TypeError,ValueError):receipts[f.name]={}
    summary=[]
    for i,doc in insights.overview(people).items():
        if i not in active:continue
        keep={k:guard(doc.get(k)) for k in ('平台','账号','月增粉期次','封号日期',*(str(n)+'月新增粉丝' for n in range(1,13)))}
        keep['主页']=people[i]['profile_url']
        try:
            proof=json.loads(doc['月增粉依据']);keep['月增粉依据']=a.pack({k:guard(proof.get(k)) for k in ('start_at','period','rule')})
        except (KeyError,TypeError,ValueError):pass
        summary.append(keep)
    kw=h.status(False)
    # The last card can arrive in the same second as an in-progress snapshot.
    return dict(format=1,ext=ext,generated=datetime.now(a.CN).isoformat(timespec='microseconds'),tables=result,people=roster,since=since,changes=changes,
                receipts=receipts,summary=summary,jobs=jobs,marks=receipts_local,samples=measurements,keywords=kw['groups'],
                keywordsMeta=h.keyword_meta(kw.get('last'),kw.get('expired')))
def publish(doc=None):
    if not collector():raise PermissionError()
    target=root()
    target.mkdir(exist_ok=True,parents=True)
    if doc is None:doc=collect()
    data=gzip.compress(a.pack(doc).encode('utf8'),compresslevel=4)
    with tempfile.NamedTemporaryFile(dir=target,suffix='.part',delete=False) as f:
        f.write(data);temp=Path(f.name)
    try:os.replace(temp,target/NAME)
    finally:temp.unlink(missing_ok=True)
    return len(data)
def materialize(base,doc):
    if doc.get('format')!=1 or not doc['people']:raise ValueError()
    instant(doc['generated'])
    (base/'data').mkdir();(base/'output').mkdir()
    with contextlib.closing(sqlite3.connect(base/'data/tiktok_trial.db')) as db:
        for tab,template in TABLES.items():
            cols=template.split()
            db.execute('create table '+tab+'('+','.join(s.rstrip('!')+(' integer' if s.endswith('!') else ' text') for s in cols)+')')
            db.executemany('insert into '+tab+' values('+','.join('?' for _ in cols)+')',doc['tables'][tab])
        for tab,fields in [('runs','id'),('account_snapshots','id'),('account_snapshots','account_id,captured_at'),('posts','post_id'),
            ('post_snapshots','captured_at'),('errors','run_id,account_id'),('follower_observations','observation_id'),
            ('follower_anchor_choices','anchor_at'),('follower_period_results','kind,start_at,end_at')]:
            db.execute(f"create index idx_{tab}_{fields.split(',')[0]} on {tab}({fields})")
        db.execute('create table comments(post_id integer,created_at text,text text,like_count integer,sentiment text)')
        db.execute('create table inventory(doc text)')
        db.execute('insert into inventory values(?)',(a.pack(dict(feishu_at=doc['generated'],calendar=feed.inventory(db),tables={k:len(v) for k,v in doc['tables'].items()},sheets={})),))
        db.execute('create table sheets(title text,fields text,fingerprint text)')
        db.executemany("insert into sheets values('矩阵运营·账号总览',?,null)",((a.pack(r),) for r in doc['summary']))
        db.commit()
    for name,payload in doc['receipts'].items():
        if not re.fullmatch(r'follower_snapshot_\d{8}[-_\dA-Za-z.]*\.json',name):raise ValueError()
        (base/'output'/name).write_text(a.pack(payload),'utf8')
    (base/'keywords.json').write_text(a.pack(doc.get('keywords',[])),'utf8')
    (base/'team.json').write_text(a.pack({k:doc[k] for k in ('people','since','changes','jobs','marks','samples','ext') if k in doc}),'utf8')
def current_team_ids(c):
    if a.LEGACY!=client_base() or not stamp() or stamp()!=a.get(c,'team.stamp'):
        raise ValueError('请先同步最新团队登记再恢复。')
    src=json.loads((client_base()/'team.json').read_text('utf8'))
    return {'team/'+r[1]+'/'+r[2].casefold() for r in src['people'] if not r[7]}

def _apply_jobs(c,src,lookup,ext):
    # Imported jobs are a replaceable cache. Keep the host originals and every
    # local job intact. Rebuild atomically even for legacy snapshots that used
    # INSERT OR IGNORE and thus retained withdrawn or previously mislabelled rows.
    active={r[0] for r in src['people'] if not r[7]}
    old={-j:(-base if base else None) for j,base in c.execute(
        "select id,base_job from jobs where id<0 and mode='retry' and author is null")}
    disabled=set(ext['disabled']) if 'disabled' in ext else {
        -j for j, in c.execute("select job from biz_disabled where job<0 and reason='采集端已停用'")}
    if any(type(j)!=int or j<=0 for j in disabled):raise ValueError('团队停用批次无效。')
    jobs={}
    for j,d,opened,closed,state in src['jobs']:
        if type(j)!=int or j<=0 or j in jobs or state not in ('done','partial'):raise ValueError('团队批次无效。')
        jobs[j]=(d,opened,closed,state)
    valid=jobs.keys()-disabled
    retries=old
    if 'job_retries' in ext:
        retries={}
        for j,base in ext['job_retries']:
            if type(j)!=int or j not in jobs or j in retries or (base is not None and
                    (type(base)!=int or base not in jobs or base>=j)):
                raise ValueError('团队补采关系无效。')
            retries[j]=base
    imported="select id from jobs where id<0 and author is null and mode in ('team','retry')"
    for tab in ('measurements','receipts','radar_samples'):
        c.execute('delete from '+tab+' where job in ('+imported+')')
    c.execute('delete from jobs where id in ('+imported+')')
    for j,(d,opened,closed,state) in jobs.items():
        if j not in valid:continue
        base=retries.get(j)
        c.execute("insert into jobs(id,day,opened,closed,mode,state,base_job) values(?,?,?,?,?,?,?)",
                  (-j,d,opened,closed,'retry' if j in retries else 'team',state,-base if base in valid else None))
    def accepted(rows):
        for j,i,*row in rows:
            if type(j)!=int or j not in jobs or type(i)!=int or i not in lookup:raise ValueError('团队采样与登记不一致。')
            if j in valid and i in active:yield (-j,lookup[i],*row)
    c.executemany('insert into receipts values(?,?,?,?,?,?,?,?)',accepted(src['marks']))
    c.executemany('insert into measurements(job,aid,object,at,count,flag,title,published,url) values(?,?,?,?,?,?,?,?,?)',accepted(src['samples']))
    if 'radar' in ext:
        ext['radar']=[r for r in ext['radar'] if r[0] in active and (r[-1] is None or r[-1] in valid)]
    a.setval(c,'team.jobsVersion',2)

def apply_roster():
    if a.LEGACY!=client_base():return
    src=json.loads((client_base()/'team.json').read_text('utf8'))
    with a.connection(True) as c:
        # A previous client may have applied the snapshot but skipped the
        # optional correction protocol. Hydrate its ID mapping once on upgrade.
        if a.get(c,'team.stamp')==stamp() and a.get(c,'team.patchMap') is not None and a.get(c,'team.jobsVersion')==2 and a.get(c,'team.pauseProtocol') is not None:return
        lookup={};seen=set();overlap=set()
        local_archives=set(a.get(c,'team.localArchives',[]))
        for i,p,h,n,principal,subject,url,arch,legacy in src['people']:
            if p not in a.PLATFORMS or not registry.valid_handle(h):raise ValueError('团队登记资料无效')
            srcid='team/'+p+'/'+h.casefold()
            if type(i)!=int or i<=0 or i in lookup or srcid in seen:raise ValueError('团队账号身份重复或无效。')
            row=c.execute('select id,legacy,handle from roster where platform=? and handle=? collate nocase',(p,h)).fetchone()
            if not row:aid=c.execute('insert into roster(legacy,platform,handle,label,archived,created) values(?,?,?,?,?,?)',(legacy,p,h,n,int(arch),a.stamp())).lastrowid
            else:
                aid=row[0]
                if row[1]!=legacy and row[1] is not None:raise ValueError('团队账号 ID 不一致')
            seen.add(srcid);lookup[i]=aid
            reg=c.execute('select source_id,principal,origin from registrations where aid=?',(aid,)).fetchone()
            if reg and reg[0]!=srcid:
                # Never merge near matches or transfer private fields, assignments or credentials.
                if not row or row['handle']!=h or reg['origin']=='团队同步':
                    raise ValueError('本机登记与团队标识不一致，请核对。')
                overlap.add(aid)
                c.execute('insert or ignore into sd_overlap values(?)',(aid,))
                for uid,items in c.execute("select uid,items from sd_scope where mode='principal'"):
                    allowed=json.loads(items)
                    if principal in allowed and reg['principal'] not in allowed:
                        c.execute('insert or ignore into sd_hold values(?,?)',(uid,aid))
                if registry.parse_home(p,url)!=h:url=''
            if srcid in local_archives:arch=1
            c.execute('update roster set archived=?,label=?,legacy=? where id=?',(int(arch),n,legacy,aid))
            if not reg:
                c.execute("insert into registrations(aid,origin,source_id,platform,name,principal,subject,homepage,changed) values(?,'团队同步',?,?,?,?,?,?,?)",(aid,srcid,p,n,principal,subject,registry.home(p,h,url),a.stamp()))
            else:
                public=(n,principal,subject,registry.home(p,h,url))
                c.execute('''update registrations set name=?,principal=?,subject=?,homepage=?,revision=revision+1,changed=?
                    where aid=? and (name,principal,subject,homepage) is not (?,?,?,?)''',(*public,a.stamp(),aid,*public))
        for aid, in c.execute('select aid from sd_overlap'):
            if aid not in overlap:c.execute('update roster set archived=1 where id=? and archived=0',(aid,))
        for aid,sid in c.execute("select aid,source_id from registrations where origin='团队同步'"):
            if sid not in seen:c.execute('update roster set archived=1 where id=?',(aid,))
        c.execute("delete from roster_events where aid in (select aid from registrations where origin='团队同步')")
        for i,at,kind,label,owner in src['changes']:
            if i in lookup and lookup[i] not in overlap and kind in ('增加','移除'):
                c.execute('insert into roster_events(at,kind,label,principal,aid,platform,handle) select ?,?,?,?,id,platform,handle from roster where id=?',(at,kind,label,owner,lookup[i]))
        ext=src.get('ext')
        _apply_jobs(c,src,lookup,ext if isinstance(ext,dict) else {})
        a.setval(c,'team.patchMap',{str(local):host for host,local in lookup.items()})
        a.setval(c,'team.patchProtocol',int(isinstance(ext,dict) and ext.get('patchProtocol')==1))
        if isinstance(ext,dict) and 'initialEvidence' in ext:
            _apply_admissions(c,src,lookup,ext['initialEvidence'])
        if isinstance(ext,dict) and 'pageLimits' in ext:
            limits={}
            for i,day in ext['pageLimits']:
                if type(i) is int and i in lookup and isinstance(day,str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',day):
                    limits.setdefault(day,[]).append(lookup[i])
            a.setval(c,'team.pageLimits',limits)
        a.setval(c,'team.sourceArchived',sorted(lookup[r[0]] for r in src['people'] if r[7]))
        ready=isinstance(ext,dict) and ext.get('pauseProtocol')==1
        if ready:
            data={}
            for i,times in ext['pauseHistory']:
                if type(i) is not int or i not in lookup or str(lookup[i]) in data:raise ValueError('暂停记录与团队登记不一致。')
                data[str(lookup[i])]=times
            a.setval(c,'capture.pauseHistory',data)
            registry.pause_history(c)
        a.setval(c,'team.pauseProtocol',int(ready))
        if isinstance(ext,dict) and 'captureStarts' in ext:
            a.setval(c,'capture.deferUntil',{str(lookup[i]):at for i,at in ext['captureStarts'] if type(i) is int and i in lookup and type(at) is int and at>time.time()})
        if isinstance(ext,dict) and 'capture_skips' in ext:
            journal={}
            for i,day,code in ext['capture_skips']:
                if type(i) is int and i in lookup and isinstance(day,str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',day) and code in ('legacy_missing','legacy_failed'):
                    journal.setdefault(day,{})[str(lookup[i])]=code
            a.setval(c,'capture.skipJournal',journal)
        # Only a sender that supplies the classification may replace it. An
        # older snapshot must not silently reset an already verified category.
        if isinstance(ext,dict) and 'influencer_aids' in ext:
            ids=ext['influencer_aids']
            if not isinstance(ids,list) or any(type(i) is not int or i not in lookup for i in ids):
                raise ValueError('团队网红账号分类与登记名单不一致。')
            a.setval(c,'team.influencer_aids',sorted({lookup[i] for i in ids}))
        import systemdesk
        if isinstance(ext,dict) and 'youtubePublic' in ext:
            import yt_channels
            yt_channels.receive(c,lookup,ext['youtubePublic'])
        systemdesk.apply_team(c,lookup,ext)
        a.setval(c,'changes.since',src['since']);a.setval(c,'team.stamp',stamp())
def receive(active=True,source=None):
    global _cached
    if collector():return False
    src=source or root()/NAME
    if not src.is_file() or src.stat().st_size>64000000:return False
    sig=str((src.stat().st_size,src.stat().st_mtime_ns))
    if not source and sig==_cached and a.LEGACY==client_base():return False
    with LOCK:
        with gzip.open(src,'rb') as f:buf=f.read(128000001)
        if len(buf)>128000000:raise ValueError()
        digest=hashlib.sha256(buf).hexdigest()
        folder=client_base();marker=folder/'received.txt'
        if marker.is_file() and marker.read_text('ascii').endswith(digest):_cached=sig;a.LEGACY=folder;return False
        doc=json.loads(buf)
        if stamp() and instant(doc['generated'])<=instant(stamp()):return False
        a.DATA.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=a.DATA) as tmp:
            fresh=Path(tmp)/'new';fresh.mkdir()
            import updatefeed
            updatefeed.stage(fresh,doc)
            materialize(fresh,doc)
            # Local receipt time is never supplied by the publisher. Older clients
            # still use keywords.json and ignore the optional metadata envelope.
            import hotboard
            meta=doc.get('keywordsMeta')
            if not isinstance(meta,dict):meta={}
            status=hotboard.keyword_meta(meta.get('last'),meta.get('expired'))
            (fresh/'keywords-meta.json').write_text(a.pack(dict(status,received=a.stamp())),'utf8')
            (fresh/'received.txt').write_text(doc['generated']+'\n'+digest,'ascii')
            previous=Path(tmp)/'old';exists=folder.exists()
            if exists:folder.rename(previous)
            old=a.LEGACY
            try:
                fresh.rename(folder);a.LEGACY=folder
                if active:apply_roster()
            except Exception:
                a.LEGACY=old
                if folder.exists():folder.rename(fresh)
                if exists:previous.rename(folder)
                raise
        _cached=sig
        return True
def worker():
    import teamsync as net
    while True:
        try:
            if collector():
                if (a.DATA/'internet.host').exists():net.cycle()
                else:publish()
            elif (home()/'团队数据目录.txt').exists() and not (a.DATA/'internet.device').exists():
                receive()
                apply_roster()
            else:net.cycle()
        except Exception:pass
        net.WAKE.wait(12 if not collector() and net.state().get('phase')=='waiting' else 60)
        net.WAKE.clear()
if __name__=='__main__' and sys.argv[1:]==['--publish']:
    startup()
    if collector():publish()
