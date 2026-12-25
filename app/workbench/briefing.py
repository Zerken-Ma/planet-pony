"""Local, authenticated personal daily/weekly/monthly editions. No report leaves this client."""
import hashlib,json,re,sqlite3,threading,time,unicodedata,zlib
from datetime import date,datetime,timedelta
import appdb as a,agent,modelhub,report,insights,feed
from matrix import periods,last_wednesday,CN,reader,key
from web import copywriter as cw

TITLES={'month':'月报','week':'周报','day':'日报'}
QUEUE=threading.Semaphore(2)
def now():return datetime.now(CN)
def due(t):
    d=(t.astimezone(CN)-timedelta(hours=11)).date()
    return d,[k for k in TITLES if periods(d,k)[1]==d]
def norm(s):return unicodedata.normalize('NFKC',str(s)).strip().casefold()
def setup(c):
    c.execute('''create table if not exists local_editions(
        uid integer, access text, kind text, day text, started integer, phase text, body text,
        primary key(uid,access,kind,day))''')
def identity(c,u):
    uid=u['id']
    current=c.execute('select role from members where id=? and enabled=1',(uid,)).fetchone()
    if not current or current[0]!=u['role'] or u['role'] not in ('owner','staff'):raise PermissionError()
    name=a.get(c,'analysis.name.'+str(uid),'')
    visible={r['id']:r for r in a.roster(c,u,archived=True)}
    rights=sorted((i,r['platform'],r['handle'],r['owner'],r['archived']) for i,r in visible.items()) if u['role']!='owner' else []
    token=hashlib.sha256(a.pack([uid,u['role'],name,rights]).encode()).hexdigest()
    return name,visible,token
_CAUSES=(
    ('identity_mismatch|平台 ID 不一致','平台 ID 不一致，疑似换号，数据已隔离'),
    ('identity_unverified|改名待核实','改名缺少可比平台 ID，暂不合并'),
    ('suspended|封禁|封号|已停用|已停权','平台回执显示账号被封禁或停用'),
    ('private|私密','账号设为私密，无法读取公开数据'),
    ('timeout|超时|timed out','请求超时'),('429|限流|too many','平台限流'),
    ('余额|402','采集额度不足'),('401|授权失败','采集接口授权失败'),
    ('403|denied','接口拒绝访问'),('404|不存在|not found|未找到','未找到公开主页，请核对链接'),
    ('400','平台拒绝请求参数（400）'),('50[0234]','来源服务异常'),
    ('连接|网络|connect','网络连接失败'),('归零|rejected_zero','粉丝数异常归零，已拦截'),
    ('channel identity|频道身份','返回的频道标识不匹配或缺失，请核对频道主页'),
    ('youtube.*handle|channel_id|频道','主页名称无法解析为频道 ID'),
    ('stable|稳定.*id|user_id|rest_id|sec_?uid|用户标识','缺少稳定的用户标识，请核对主页'),
    (r'(?<![a-z])handle(?![a-z])|unique_?id','账号名称无法核实，请核对主页和平台用户名'),
    ('itemlist|posts response missing list','未取得作品列表，无法判断是否有新作'),
    ('pagination cursor','缺少分页标识，后续作品可能未采全'),
    ('缺少|缺失|empty|missing|未返回|为空','平台没有返回完整资料'))
_UNKNOWN_CAUSE='采集接口报错，来源未给出可核实的具体原因'
def cause(raw):
    msg=str(raw).strip().casefold()
    # The same sanitized receipt may be projected to a member and then summarized again.
    for _,label in _CAUSES:
        if msg==label.casefold():return label
    if msg==_UNKNOWN_CAUSE:return _UNKNOWN_CAUSE
    for pattern,label in _CAUSES:
        if re.search(pattern,msg):return label
    return _UNKNOWN_CAUSE
def exceptions(people,snapshot):
    start,stop=snapshot['start'],snapshot['end']
    end=stop[:10]
    codes={}
    def add(i,s):
        if i in people and s not in codes.setdefault(i,[]):codes[i].append(s)
    if a.has_source():
        try:
            with reader(feed.source()) as db:
                index={r['legacy']:i for i,r in people.items() if r.get('legacy')}
                for lid,p,h,m in db.execute("""select e.account_id,x.platform_code,x.handle,e.message
                    from errors e join accounts x using(account_id) where date(e.created_at,'+8 hours')=?
                    and e.scope in ('snapshot','profile','profile/adapter','posts','posts/adapter')""",(end,)):
                    i=index.get(lid)
                    if i and key(p,h)==key(people[i]['platform'],people[i]['handle']):add(i,cause(m))
        except (sqlite3.Error,ValueError,OSError):pass
    with a.connection() as c:
        for i,reason in c.execute("""select r.aid,r.reason from receipts r join jobs j on j.id=r.job
              where j.day=? and r.state in ('failed','partial','interrupted')""",(end,)):add(i,cause(reason))
        since=a.get(c,'changes.since','')
        changes=[dict(r) for r in c.execute("""select at,kind,aid,label,handle,platform,principal from roster_events
              where at>=? and at<? and kind in ('增加','移除') order by at desc,id desc""",(start,stop)) if r['aid'] in people]
    missing=[]
    for r in snapshot['accounts']:
        i=r['account_id']
        if r.get('page_limit'):add(i,'首轮作品分页未完成，请核对补采和期末覆盖')
        receipts=r['receipts'].get(end,[])
        if 'rejected_zero' in receipts or 'rejected_zero' in r['flags'] and not r['last']:add(i,'异常归零，未计入增量')
        if 'failed' in receipts and i not in codes:add(i,'粉丝专采回执标记失败')
        if r.get('gap') and r['delta'] is None:
            if i not in codes and '失败' not in r['gap']['fans'] and '归零' not in r['gap']['fans']:missing.append(i)
            add(i,r['gap']['fanNote'] or r['gap']['fans'])
            continue
        if not r['last'] and i not in codes:missing.append(i)
    overview=insights.overview(people)
    for i in dict.fromkeys(list(codes)+missing):
        try:
            banned=datetime.fromtimestamp(int(overview[i]['封号日期'])/1000,CN).date()
            if banned.isoformat()<=end:
                add(i,'登记表记载封号日期 '+banned.isoformat())
                if i in missing:missing.remove(i)
        except (KeyError,TypeError,ValueError,OSError,OverflowError):pass
    dest=[]
    for i in dict.fromkeys(list(codes)+missing):
        if i not in people:continue
        r=people[i]
        dest.append(dict(label=r['label'],handle=r['handle'],profile_url=r['profile_url'],owner=r['owner'],platform=r['platform'],
          reason='、'.join(codes.get(i,[])) or '缺期末快照，暂无明确失败回执',uncertain=i in missing))
    return dict(losses=dest,changes=changes,since=since)
def group(data,name=''):
    def take(x):return not name or norm(x['owner'])==norm(name)
    accounts=[x for x in data['accounts'] if take(x)]
    def rank(items):
        candidates=sorted((x for x in items if x['delta'] is not None),
            key=lambda x:(-x['delta'],x['account_id'],str(x.get('platform_post_id',''))))
        def card(r):
            return {k:r.get(k) for k in ('display_name','owner','handle','platform','profile_url','url','title','published_at','delta','platform_post_id','initial_followers','initial_at','natural_delta')}
        n=len(candidates)
        leaders=[x for x in candidates[:3] if x['delta']>0]
        low=[x for x in reversed(candidates) if x['delta']<=0 or n>3 and x['delta']<candidates[2]['delta']][:3]
        return dict(n=n,sum=sum(x['delta'] for x in candidates) if n else None,top=list(map(card,leaders)),low=list(map(card,low)),
                    negative=sum(x['delta']<0 for x in candidates),flat=sum(x['delta']==0 for x in candidates))
    posts=[x for x in data['works'] if take(x)]
    ranked=rank(accounts)
    first=[x for x in accounts if x.get('initial_followers') is not None and x['delta'] is not None]
    paired=[x for x in accounts if x.get('initial_followers') is None and x['delta'] is not None]
    ranked.update(initial_accounts=len(first),initial_followers=sum(x['initial_followers'] for x in first),
                  initial_growth=sum(x['delta'] for x in first),natural_net=sum(x['delta'] for x in paired) if paired else None,
                  comparable_accounts=len(paired),flat=sum(x['delta']==0 for x in paired),negative=sum(x['delta']<0 for x in paired))
    return dict(name=name,all=len(accounts),published=sum(bool(w.get('new')) for w in posts) if any(w.get('new') or w.get('published_at') and w.get('last') for w in posts) else None,
        accounts=ranked,works=rank(posts))
def facts(u,people,name,k,d,snap=None):
    if snap is None:snap=report.report(u,{'kind':k,'until':d})
    out=dict(start=snap['start'],end=snap['end'],version=snap['version'],kind=k,team=group(snap),personal=group(snap,name) if name else None,
        created=a.stamp(),partial=snap['overall'].get('partial_month'),partialViews=snap['overall'].get('partial_views'),feed=snap['feed']['mode'])
    out.update(analysis(u,snap,people))
    if k=='day':out.update(exceptions(people,snap))
    return out
def guidance(uid,data):
    # Only aggregate counts and ranked values, never raw names, titles, URLs or exception text.
    req={'覆盖说明':'月内部分观测' if data.get('partial') or data.get('partialViews') else '按有效实采统计'}
    for role in ('team','personal'):
        g=data[role]
        if not g or not g['all']:continue
        req[role]={'登记':g['all'],'发布':g['published']}
        for key_,label in [('accounts','总净涨粉'),('works','新增播放')]:
            r=g[key_]
            req[role][label]=dict(计入数=r['n'],合计=r['sum'],下滑数=r['negative'],持平数=r['flat'],
                                    领先=[x['delta'] for x in r['top']],靠后=[x['delta'] for x in r['low']])
        fans=g['accounts']
        req[role]['总净涨粉'].update(两端可比账号=fans['comparable_accounts'],存量净涨=fans['natural_net'],
            首次入账账号=fans['initial_accounts'],新进贡献=fans['initial_growth'],其中首笔=fans['initial_followers'])
    req['与上期比较']={k:v for k,v in data['comparison'].items() if k in ('added_views','net','natural_net','initial_growth','initial_accounts','initial_followers','published_total','viral','comparable_accounts','old_views','new_views')}
    req['同一批账号的净涨变化']=data.get('sameAccounts',{})
    req['需核查的信号数']=len(data['signals'])
    req['成熟样本时段']=data['pace']
    pid,item,secrets=agent.provider(uid,'assistant')
    prompt='你是运营分析员。依据以下'+TITLES[data['kind']]+'的汇总，按经营者可直接执行的方式写三段。总净涨粉等于两端可比账号存量净涨加新进账号贡献。新进贡献已含首次入账粉丝，不能另加，不能将其归因于内容表现。涨粉率只用可比账号存量净涨除以同批期初合计。第一段用本期与上期的两项实际数字说明最重要的变化和覆盖差别。第二段解释新作或往期作品对变化的贡献，缺证据就明说，不能猜测算法或受众。第三段给出一个只改变单个条件的具体试验，写明何时核对、比较什么、何时停止。日报聚焦明天，周报聚焦复测和发布节奏，月报聚焦增长来源。不要泛泛而谈。无个人样本绝不提个人。只返回中文纯文本，不超过400字。\n'+a.pack(req)
    res=cw.chat_text(pid,item,prompt,45)
    if not isinstance(res,str) or not res.strip() or len(res)>1200 or agent.secret(res,secrets) or re.search(r'https?://',res):raise ValueError()
    return res.strip()
def generate(u,token,k,d,job,activity):
    uid=u['id'];out={};phase='failed'
    try:
        with QUEUE,activity(uid):
            with a.connection() as c:
                name,people,check=identity(c,u)
            if check!=token:return
            out=facts(u,people,name,k,d)
            with a.connection() as c:
                if identity(c,u)[2]!=token:return
            if out['team']['accounts']['n'] or out['team']['works']['n']:
                try:out['advice']=guidance(uid,out);phase='ready'
                except Exception:phase='offline'
            else:phase='empty'
    except Exception:phase='failed'
    finally:
        with a.connection(True) as c:
            try:allowed=identity(c,u)[2]==token
            except PermissionError:allowed=False
            if allowed and phase in ('ready','offline') and k=='day' and a.get(c,'business.autoTask.'+str(uid),False):
                # Actions contain no account identifiers. Re-running a report never reopens a completed action.
                for topic in out.get('actions',[]):
                    c.execute('''insert into biz_tasks(uid,at,topic,state,period)
                       select ?,?,?,'待跟进',? where not exists(select 1 from biz_tasks where uid=? and period=? and topic=?)''',
                       (uid,a.stamp(),topic[:300],d,uid,d,topic[:300]))
            c.execute('update local_editions set phase=?,body=? where uid=? and access=? and kind=? and day=? and started=?',
               (phase if allowed else 'failed',a.pack(out) if allowed else '{}',uid,token,k,d,job))
def publication_review(original,body,snap):
    """Use the same team-wide, unfiltered report snapshot as the board.
    Identify changes only by existing scoped account, platform and native work ID.
    """
    prior=original.get('metrics') or {}
    old=prior.get('published_total',(original.get('team') or {}).get('published'))
    now=body['metrics'].get('published_total')
    changes=[]
    for field in ('published_total','added_views','net','viral','natural_net','initial_growth','initial_followers'):
        before=old if field=='published_total' else prior.get(field)
        after=body['metrics'].get(field)
        if (field in prior or field=='published_total') and before!=after:
            changes.append(dict(key=field,before=before,after=after))
    result=dict(changes=changes,rows=[],complete=False)
    def ident(post):
        attrs=[post.get(k) for k in ('platform','account_id','platform_post_id')]
        return tuple(map(str,attrs)) if all(v not in ('',None) for v in attrs) else None
    def by_id(rows):return {ident(row):row for row in rows}
    before=by_id(original.get('posts') or [])
    after=by_id(body['posts'])
    if None in before or None in after or len(before)!=old or len(after)!=now:return result
    all_posts=by_id(snap['works'])
    scope={str(x['account_id']) for x in snap['accounts']}
    result['complete']=True
    for key in sorted(before.keys()^after.keys()):
        w=before.get(key) or after.get(key)
        current=all_posts.get(key)
        if key in after:reason=after[key].get('publication_note') or '现已取得期内发布记录'
        elif key[1] not in scope:reason='当前统计范围不含该账号'
        elif not current and any(str(p.get('platform'))==key[0] and str(p.get('platform_post_id'))==key[2] and p.get('shared_count') for p in snap['works']):reason='同平台同作品关联多个账号，已去重'
        elif not current:reason='当前快照没有该作品记录'
        elif not current.get('published_at'):reason='当前缺少可核实的发布时间'
        else:reason='当前认定的发布时间在区间外'
        result['rows'].append(dict(change='新增' if key in after else '移出',
            platform=w.get('platform'),title=w.get('title') or w.get('platform_post_id'),
            reason=reason,before=before.get(key,{}).get('published_at'),
            after=current.get('published_at') if current else None))
    return result

def local_view(u,d,op,when):
    """Read-only with respect to issued editions. Never invokes generation or an external model."""
    uid=u['id'];recent,types=due(when)
    k=d.get('kind') or 'day'
    if k not in TITLES:raise ValueError('请选择日报、周报或月报。')
    today=(when.astimezone(CN)-timedelta(hours=8)).date()
    pivot=date.fromisoformat(d.get('until') or today.isoformat())
    if not date(2000,1,1)<=pivot<=today:raise ValueError('请选择已经结算的报表日期。')
    prev,edge=periods(pivot,k);latest=periods(today,k)[1]
    after=(last_wednesday(edge.replace(day=1)+timedelta(days=32)) if k=='month'
           else edge+timedelta(days=7 if k=='week' else 1))
    ds=edge.isoformat()
    with a.connection(True) as c:
        setup(c)
        name,people,token=identity(c,u)
        if op=='archive':
            item=c.execute('select body from biz_versions where uid=? and access=? and id=?',(uid,token,int(d['id']))).fetchone()
            if not item:raise PermissionError
            return json.loads(zlib.decompress(item[0]))
        keyname='analysis.read.'+str(uid)
        if op in ('read','profile'):a.setval(c,keyname,recent.isoformat())
        info=dict(name=name,matched=sum(bool(name) and not x['archived'] and norm(x['owner'])==norm(name) for x in people.values()),
            date=recent.isoformat(),due=types,unread=a.get(c,keyname,'')!=recent.isoformat())
        stored=c.execute('select phase,body from local_editions where uid=? and access=? and kind=? and day=?',(uid,token,k,ds)).fetchone()
        archives=a.query(c,'select id,version,created from biz_versions where uid=? and access=? and period=? order by id desc',(uid,token,k+ds))
    entry=dict(kind=k,day=ds,prev=prev.isoformat() if prev>=date(2000,1,1) else '',
        next=after.isoformat() if after<=latest else '',latest=latest.isoformat(),archives=archives,phase='local')
    saved=json.loads(stored['body']) if stored and stored['phase'] in ('ready','offline','empty') else None
    try:
        snap=report.report(u,dict(kind=k,until=ds))
        body=facts(u,people,name,k,ds,snap)
    except (sqlite3.Error,ValueError,OSError):
        if not saved:raise
        entry.update(body=saved,phase='cached',unverified=True)
    else:
        entry['body']=body
        if saved:
            diff=publication_review(saved,body,snap)
            stale=bool(diff['changes'] or diff['rows'] or saved.get('version')!=body['version']
                       or saved.get('modelVersion')!=body.get('modelVersion') or saved.get('prior')!=body.get('prior'))
            entry.update(original=saved,stale=stale,review=diff)
            if not stale and saved.get('advice'):body['advice']=saved['advice']
    with a.connection() as c:
        if identity(c,u)[2]!=token:raise PermissionError
    return dict(info,editions=[entry])

def dispatch(u,d,activity):
    if u['role'] not in ('owner','staff'):raise PermissionError()
    uid=u['id'];op=d.get('action','status')
    if op not in ('status','profile','view','retry','read','archive'):raise ValueError('未知报表操作。')
    if op=='profile':
        name=str(d.get('name','')).strip()
        if len(name)>50 or re.search(r'[\x00-\x1f<>]|sk-[A-Za-z0-9_-]{8}',name):raise ValueError('请填写登记表上的负责人姓名。')
        with a.connection(True) as c:a.setval(c,'analysis.name.'+str(uid),name)
    t=now()
    if op in ('view','read','profile','archive'):return local_view(u,d,op,t)
    recent,types=due(t)
    configured=modelhub.describe(modelhub.read(uid))['configured']
    pending=[];result=[]
    with a.connection(True) as c:
        setup(c)
        name,people,token=identity(c,u)
        keyname='analysis.read.'+str(uid)
        if op in ('read','profile'):a.setval(c,keyname,recent.isoformat())
        info=dict(name=name,matched=sum(bool(name) and not x['archived'] and norm(x['owner'])==norm(name) for x in people.values()),
            configured=configured,date=recent.isoformat(),due=types,editions=result,unread=a.get(c,keyname,'')!=recent.isoformat())
        if not configured and op=='status':return info
        wanted=[(k,recent) for k in types]
        if op=='retry':
            k=d.get('kind','day')
            if k not in TITLES:raise ValueError('请选择日报、周报或月报。')
            pivot=date.fromisoformat(d.get('until') or recent.isoformat())
            if not date(2000,1,1)<=pivot<=recent:raise ValueError('只能查看已到推送时间的报表。')
            wanted=[(k,periods(pivot,k)[1])]
        for k,edge in wanted:
            ds=edge.isoformat();key=(uid,token,k,ds);job=time.time_ns()
            row=c.execute('select * from local_editions where uid=? and access=? and kind=? and day=?',key).fetchone()
            phase=row['phase'] if row else ''
            if phase=='running' and job-row['started']>360*10**9:phase='interrupted'
            # Local collection may have finished since the empty report was opened.
            new_snapshot=False
            if phase=='empty':
                latest=c.execute("select max(closed) from jobs where state in ('done','partial')").fetchone()[0]
                new_snapshot=(latest or '')>json.loads(row['body']).get('created','')
            if not row or new_snapshot or op=='retry' and phase!='running':
                if row and phase in ('ready','empty','offline'):
                    old=json.loads(row['body'])
                    c.execute('insert into biz_versions(uid,access,period,version,created,body) values(?,?,?,?,?,?)',
                        (uid,token,k+ds,old.get('version'),old.get('created'),zlib.compress(row['body'].encode())))
                    import systemdesk
                    systemdesk.audit(c,uid,'报表修订',k+ds)
                phase='running'
                c.execute("insert or replace into local_editions values(?,?,?,?,?,'running','{}')",(*key,job))
                pending.append((u,token,k,ds,job,activity))
            prev=periods(edge,k)[0]
            after=periods(edge+timedelta(days=1),k)[1] if k=='day' else edge+timedelta(days=7) if k=='week' else last_wednesday(edge.replace(day=1)+timedelta(days=32))
            item=dict(kind=k,day=ds,prev=prev.isoformat(),next=after.isoformat() if after<=recent else '',phase=phase)
            if row and phase not in ('running','failed','interrupted') and op!='status':item['body']=json.loads(row['body'])
            if op!='status':
                item['archives']=a.query(c,'select id,version,created from biz_versions where uid=? and access=? and period=? order by id desc',(uid,token,k+ds))
            result.append(item)
    for args in pending:threading.Thread(target=generate,args=args,daemon=True).start()
    return info

def edition_findings(snap,previous,pace):
    """Evidence reproducible from the two authorized report snapshots, even without a model."""
    from collections import Counter
    from statistics import median
    k=snap['kind'];g=snap['overall'];old=previous['overall']
    rows=[];actions=[]
    def add(label,text):rows.append(dict(label=label,text=text))
    def change(n):
        if n is None:return '不可比'
        return f'增加 {n:,}' if n>0 else f'减少 {-n:,}' if n<0 else '持平'
    def paired(report):
        return {(x['platform'],x['account_id']):x for x in report['accounts'] if x['delta'] is not None and x.get('initial_followers') is None}
    if g.get('initial_accounts'):
        natural=f"{g['natural_net']:+,}" if g.get('natural_net') is not None else '暂无可比数据'
        add('涨粉构成',f"总净涨粉 {g['net']:+,}。可比账号存量净涨 {natural}，新进 {g['initial_accounts']} 个账号贡献 {g['initial_growth']:+,}，其中首次入账 {g['initial_followers']:,}。涨粉率只看可比账号。")
    this=paired(snap);last=paired(previous)
    ids=this.keys()&last.keys()
    movements=[]
    for i in ids:
        x=this[i];prior=last[i]['delta']
        movements.append(dict(platform=x['platform'],display_name=x.get('display_name') or x.get('handle'),
            profile_url=x.get('profile_url'),before=prior,after=x['delta'],change=x['delta']-prior))
    movements.sort(key=lambda x:(-abs(x['change']),x['platform'],x['display_name'] or ''))
    rising=sum(x['change']>0 for x in movements);falling=sum(x['change']<0 for x in movements)
    common=dict(n=len(ids),now=sum(this[i]['delta'] for i in ids) if ids else None,
                prev=sum(last[i]['delta'] for i in ids) if ids else None,
                rising=rising,falling=falling,incoming=len(this)-len(ids),outgoing=len(last)-len(ids))
    if ids:
        note=f"同一批 {len(ids)} 个账号存量净涨从 {common['prev']:+,} 到 {common['now']:+,}，{rising} 个改善，{falling} 个净涨减少。"
        if common['incoming'] or common['outgoing']:
            note+=f"仅本期可比 {common['incoming']} 个，仅上期可比 {common['outgoing']} 个。"
        add('涨粉变化',note)
    else:add('涨粉变化','两期没有共同可比账号，暂不判断存量涨粉趋势。')
    def diff(field):
        n,p=g.get(field),old.get(field)
        return n-p if n is not None and p is not None else None
    new,prior=diff('new_views'),diff('old_views')
    if new is not None and prior is not None:
        note=f'较上期，新作播放{change(new)}，往期作品新增播放{change(prior)}。'
    else:note='新作播放与往期增量尚无法完整对比，缺项未补零。'
    if g.get('unknown'):note+=f"本期另有 {g['unknown']:,} 条待核。"
    add('播放来源',note)
    new_posts=[w for w in snap['works'] if w.get('new')]
    live=sorted((w for w in new_posts if w.get('delta') is not None),key=lambda x:-x['delta'])
    if k=='day':
        if live:
            add('新作起量',f"{len(live)}/{len(new_posts)} 条新作有期末播放，中位数 {median(x['delta'] for x in live):,.1f}，最高 {live[0]['delta']:,}。各条曝光时长不同。")
            actions.append('以播放最高的新作为对照，在同账号复拍同题材，只换开场画面。两条都取得首日实采后再比播放，缺数据时保留判断。')
        else:
            add('新作起量',f'已识别 {len(new_posts)} 条新作，暂无可核对的期末播放。' if new_posts else '未识别到期内发布的新作，先核查发布时间和作品采集覆盖。')
            actions.append('下次结算先补核新作的发布时间和期末播放，再决定是否复拍。')
    elif k=='week':
        slots=[x for x in pace if x['n']>=5 and x['typical'] is not None]
        def slot(x):return ('周末' if x['weekend'] else '工作日')+f" {x['start']:02d}–{x['start']+4:02d} 时（{x['n']} 条，中位 {x['typical']:,.0f}）"
        if len(slots)>=2:
            add('首日表现','首日播放中位数靠前的时段为'+slot(slots[0])+'和'+slot(slots[1])+'。')
            actions.append('下周在这两个时段交替发布同账号、同题材内容，只改变时段。各积累 5 条有效首日样本后再比较中位数。')
        else:
            n=sum(x['n'] for x in pace)
            add('首日表现',f'{len(new_posts)} 条新作中有 {n} 条首日样本，暂缺两个各满 5 条的时段。')
            actions.append('下周先固定账号与题材，按工作日和周末记录发布时间。至少两个时段各有 5 条首日样本后再调整节奏。')
    else:
        def hits(report):
            xs=[w for w in report['works'] if w.get('new') and w.get('stock') is not None]
            return (sum(w['stock']>=10000 for w in xs),len(xs))
        h,n=hits(snap);h0,n0=hits(previous)
        now=f'{h}/{n}（{h/n:.1%}）' if n else '无有效样本'
        prev=f'{h0}/{n0}（{h0/n0:.1%}）' if n0 else '无有效样本'
        add('新作破万',f'按期末已知播放，本月 {now}，上月 {prev}。临近月末发布的作品观察时间较短。')
        actions.append('下月将破万新作与同账号、同题材未破万新作配对，按发布满 7 天的播放复核，避免把曝光时间差当成题材优势。' if h and h<n else '下月按同一账号、题材积累发布满 7 天的播放记录，再判断题材表现。')
    evidence=Counter(x['gap']['fans'] for x in snap['accounts'] if x['delta'] is None and x.get('gap'))
    if evidence:add('核对重点','、'.join(f'{why} {n} 个' for why,n in evidence.most_common(3))+'。缺项不计作零涨粉。')
    if not ids and not live:actions[0]='先核对两期的账号和作品采集记录，缺失时保留空值，等有共同样本后再评估。'
    return dict(findings=rows,movements=[x for x in movements if x['change']][:6],sameAccounts=common),actions[0]


def analysis(u,snap,people):
    """Local analysis, including full populations; only summaries go to model guidance."""
    import business as biz,systemdesk
    from collections import defaultdict,Counter
    k=snap['kind']
    previous=biz.previous(u,snap,dict(kind=k))
    comp=biz.compare(snap,previous)
    g=snap['overall'];old=previous['overall']
    with a.connection() as c:
        health=biz.daily_health(c,snap,people)
        work=systemdesk.workload(c,u,snap['start'],snap['end'])
    groups=biz.table_groups(snap)
    posts=sorted([w for w in snap['works'] if w['new']],key=lambda w:w.get('published_at') or '')
    def card(w):
        return {k:w.get(k) for k in ('account_id','handle','title','platform_post_id','published_at','publication_note','publication_inferred','url','platform','display_name','owner','stock','delta','viral','subject')}
    byslot=defaultdict(list);byuser=defaultdict(list);freq=defaultdict(list)
    for w in posts:
        if not w.get('published_at'):continue
        dt=biz.instant(w['published_at']).astimezone(CN)
        byuser[w['account_id']].append(dt)
        freq[w['account_id'],dt.date()].append(w)
        if w.get('h24') and biz.valid(w['h24'].get('views')):
            byslot[(dt.hour//4*4,dt.weekday()>=5)].append(w['h24']['views'])
    pace=[]
    for (h,weekend),vs in byslot.items():
        pace.append(dict(start=h,weekend=weekend,n=len(vs),typical=biz.med(vs)))
    pace.sort(key=lambda z:-(z['typical'] or 0))
    reliable=[x for x in pace if x['n']>=5]
    intervals=[(b-a).total_seconds()/3600 for times in byuser.values() for a,b in zip(sorted(times),sorted(times)[1:])]
    frequency=Counter(min(3,len(rows)) for rows in freq.values())
    def show(n):return f'{n:,}' if n is not None else '尚无有效数据'
    enriched,focus=edition_findings(snap,previous,pace)
    lines=[];act=[focus]
    valid=[w for w in snap['works'] if w['delta'] is not None]
    top=sorted(valid,key=lambda w:-w['delta'])[:3]
    if g['added_views']:
        share=sum(w['delta'] for w in top)/g['added_views']
        lines.append(f"播放前 {len(top)} 条贡献本期新增的 {share:.1%}。其中第一条来自 {top[0]['display_name'] or top[0]['handle']}，新增 {show(top[0]['delta'])} 次。")
        if share>=.6:act.append('播放集中在少数作品。复盘前三条的标题和发布时间，选同题材再做一次对照，满 24 小时后比较播放。')
    if comp['net']['delta']!=None:
        diff=comp['net']['delta']
        trend='持平' if not diff else ('增加' if diff>0 else '减少')+f' {abs(diff):,}'
        lines.append(f"总净涨粉较上期{trend}。本期首次入账 {g.get('initial_accounts',0)} 个账号，上期 {old.get('initial_accounts',0)} 个。两端可比账号分别为 {g['comparable_accounts']} 个和 {old['comparable_accounts']} 个。")
    if g['excluded']:
        lines.append('未纳入涨粉的账号共 '+str(sum(g['excluded'].values()))+' 个，可在看板总净涨粉卡逐个核对。')
        act.append('先核对缺项清单和采集回执，再评估负责人变化。缺期初的账号保留当前快照供下一期使用。')
    if len(reliable)>=2 and k!='week':
        slot=reliable[0]
        act.append(f"可在{'周末' if slot['weekend'] else '工作日'} {slot['start']:02d}—{slot['start']+4:02d} 时测试同题材内容。该组 {slot['n']} 条作品首日播放中位数为 {slot['typical']:,.0f}，尚不能据此归因。")
    elif k!='week':act.append('暂不调整发布时间。至少两个可比时段各有 5 条首日样本后再比较，期间保持题材和账号稳定。')
    if k!='day':
        samples=[x for x in groups['subjects'] if x['mature']>=5 and x['typical'] is not None]
        if samples:
            winner=max(samples,key=lambda v:v['typical'])
            lines.append(f"发布至少 5 条的题材中，{winner['name']} 的新作播放中位数最高，为 {winner['typical']:,.0f}。需注意新作曝光时长差异。")
        else:lines.append('各题材暂缺 5 条以上的有效新作样本，暂缓判断题材优劣。')
    with a.connection() as c: goals=a.query(c,'select * from biz_goals where period=?',(k+snap['end'][:10],)) if u['role']=='owner' else []
    for goal in goals:
        rows=groups['owners'] if goal['scope']=='负责人' else groups['platforms']
        scope=groups['team'] if goal['scope']=='团队' else next((row for row in rows if row['name']==goal['name']),{})
        goal['actual']=scope.get(goal['metric'])
        goal['completion']=biz.ratio(goal['actual'],goal['target'])
    return dict(**enriched,metrics=g,comparison=comp,prior=previous['version'],owners=groups['owners'],platforms=groups['platforms'],subjects=groups['subjects'],
        forecasts=goals,posts=[card(w) for w in posts],breakouts=[card(w) for w in snap['works'] if w.get('crossed')],work=work,pace=pace,
        interval=biz.med(intervals),frequency=frequency,signals=[v for v in health if v['alerts']],lines=lines,actions=act,
        lastSync=snap.get('feed',{}).get('received'),modelVersion=biz.REV+'-review2')

