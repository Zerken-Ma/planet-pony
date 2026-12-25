"""Shared period accounting. No network calls and no changes to source observations."""
from datetime import date,timedelta,datetime
from collections import Counter,defaultdict
from statistics import median,mean
import json,re,unicodedata,hashlib,sqlite3,zlib,base64
import appdb as a
from matrix import CN,instant,periods,reader,key,Source,day_start
REV='20261221-publication-2'
LABELS=dict(missing_start='缺期初记录',missing_end='缺期末记录',missing_both='两端都缺记录',
 invalid_count='数值无效',period_conflict='结算记录冲突',counter_reset='播放回退，待核验',source_failed='来源采集失败',
 no_period='无有效结算',source_conflict='来源不一致',rejected_zero='异常归零已拦截',unconfirmed_zero='零值未确认',
 off_window='不在采样日期内',identity_conflict='账号冲突',future_post='期末后发布',undated='缺发布时间',
 aged='期末已超过30天',invalid_post='确认失效',no_close='缺有效期末播放',not_live='尚未发布',late='采样延迟')
def schema(c):
    for ddl in [
        'biz_disabled(job integer primary key,reason text)',
        'biz_patch(id integer primary key,aid integer,obj text,edge text,field text,before text,value text,why text,actor integer,at text,undo integer)',
        'biz_close(id integer primary key,kind text,lo text,hi text,version text,at text,actor integer,payload blob)',
        'biz_goals(id integer primary key,scope text,name text,metric text,period text,target real,unique(scope,name,metric,period))',
        'biz_versions(id integer primary key,uid integer,access text,period text,version text,created text,body blob)',
        'biz_notes(aid integer primary key,stage text,status text,level text,remark text)',
        'biz_out(id text primary key,uid integer,aid integer,payload text,at text,state text,message text,sent integer default 0)',
        'biz_in(id text primary key,device text,state text,at text,patch integer)',
        'biz_tasks(id integer primary key,uid integer,at text,topic text,state text,period text)']:
        c.execute('create table if not exists '+ddl)
    c.execute('create index if not exists biz_dates on biz_patch(edge,aid)')
def ratio(n,d):
    return n/d if n is not None and d and d>0 else None
def valid(x):
    return type(x)==int and 0<=x<=9007199254740991
def total(xs):
    values=[x for x in xs if x is not None]
    return sum(values) if values else None
def med(xs):
    values=[x for x in xs if x is not None]
    return median(values) if values else None
def when(s):
    try:return instant(s)
    except (ValueError,TypeError,OverflowError):return None
def bounds(until,k,f):
    if k!='custom':return periods(until,k)
    first=date.fromisoformat(f['since'])
    if not 1<=(until-first).days<=366:raise ValueError('起止日期间隔应为 1 至 366 天。')
    return first,until
def reason(r):
    flags=r.get('flags',[])
    if not flags:return '月内部分观测' if (r.get('first') or {}).get('partial') else '已计入'
    for code in ['rejected_zero','counter_reset','unconfirmed_zero','period_conflict','source_failed','source_conflict','identity_conflict']:
        if code in flags:return LABELS[code]
    if 'missing_start' in flags and 'missing_end' in flags:return LABELS['missing_both']
    return LABELS.get(flags[0],flags[0])
def changes(c,lo,hi):
    return a.query(c,"select * from roster_events where at>=? and at<? order by at,id",(lo,hi))
def split_tags(title,aliases):
    raw=list(dict.fromkeys(re.findall(r'[#＃]([\w-]{1,68})',title or '')))[:24]
    aliases={'舞蹈':'dance','美食':'food','旅行':'travel','宠物':'pets','ai视频':'aivideo',**aliases}
    return raw,list(dict.fromkeys(aliases.get(s,s) for s in (unicodedata.normalize('NFKC',t).casefold() for t in raw)))
def patches(c,people,lo,hi):
    out={}
    for r in c.execute("""select * from biz_patch p where (edge in (?,?) or field in ('published_at','visibility','tags')) and at<=?
         and undo is null and not exists(select 1 from biz_patch b where b.undo=p.id) order by (id<0),at,abs(id)""",(lo,hi,a.stamp())):
        if r['aid'] in people:out[r['aid'],r['obj'],r['edge'] if r['field'] in ('followers','views') else '',r['field']]=r
    return out
def repair(r,obj,lo,hi,overrides):
    field='views' if obj else 'followers'
    for slot,edge in [('first',lo),('last',hi)]:
        q=overrides.get((r['account_id'],obj,edge,field))
        if q:
            r[slot]={field:int(q['value']), 'source':'人工修订 · '+q['why'],'captured_at':edge,'source_row_id':q['id'],'manual':True}
            r['manual']=True
    if r.get('manual'):
        left,right=[(r.get(s) or {}).get(field) for s in ('first','last')]
        flags=[] if valid(left) and valid(right) else ['missing_start' if not valid(left) else 'missing_end']
        if not flags and obj and right<left:flags=['counter_reset']
        if any(x in r['flags'] for x in ('identity_conflict','source_conflict','period_conflict')) or (
                any(x in r['flags'] for x in ('rejected_zero','unconfirmed_zero','source_failed'))
                and any(not (r.get(s) or {}).get('manual') and
                        (not valid((r.get(s) or {}).get(field)) or (r.get(s) or {}).get(field)==0)
                        for s in ('first','last'))):
            flags=r['flags']
        r['flags']=flags;r['delta']=None if flags else right-left
        if valid(right) and (r['last'].get('manual') or not set(flags)-{'missing_start'}):r.update(stock=right,stock_at=r['last']['captured_at'],prior=False)
def follower_points(c,i,p):
    observations=[]
    for n,s in c.execute("""select m.count,m.at from measurements m join jobs j on j.id=m.job join receipts t on t.job=j.id and t.aid=m.aid
      where m.aid=? and m.object='' and m.flag='ok' and j.state in ('done','partial') and t.state in ('done','partial')
      and m.job not in(select job from biz_disabled)""",(i,)):
        if valid(n):observations.append((instant(s),n))
    if p.get('legacy') and a.has_source():
        with reader(a.feed.source()) as old:
            for n,s in old.execute("""select followers,captured_at from account_snapshots m join runs j on j.id=m.run_id
                join accounts ac on ac.account_id=m.account_id where m.account_id=? and ac.platform_code=? and ac.handle=? collate nocase
                and (followers>0 or (followers=0 and not exists(select 1 from account_snapshots prev where prev.account_id=m.account_id and prev.followers>0 and prev.captured_at<m.captured_at)))
                and m.source<>'' and (j.status in ('success','partial') or (j.status in ('retry','collected','sample_collected') and j.finished_at is not null))
                and not exists(select 1 from errors e where e.run_id=m.run_id and e.account_id=m.account_id and (e.scope like 'profile%' or e.scope='snapshot'))""",
                (p['legacy'],p['platform'],p['handle'])):
                if valid(n):observations.append((instant(s),n))
    return sorted(observations)

def split_followers(c,i,p,x,events):
    if x['delta'] is None or not events or x.get('initial_followers') is not None:return []
    points=follower_points(c,i,p)
    left=x['first'];right=x['last'];parts=[]
    for ev in events:
        t=instant(ev['at'])
        if not instant(left['captured_at'])<=t<=instant(right['captured_at']):return []
        matches={v for at,v in points if at==t}
        if len(matches)!=1:return []
        cut=dict(followers=matches.pop(),captured_at=ev['at'],source='移交时点实采')
        parts.append((ev['old_name'],left,cut))
        left=cut
    parts.append((events[-1]['new_name'],left,right))
    return [dict(owner=o,first=l,last=h,delta=h['followers']-l['followers']) for o,l,h in parts]
def published_evidence(c,works,end):
    """Recover missing publication metadata only from consistent completed receipts for the same post."""
    missing={(x['account_id'],str(x['platform_post_id'])) for x in works if not when(x.get('published_at'))}
    if not missing:return {}
    days=(end.astimezone(CN).date()+timedelta(days=1)).isoformat()
    seen=defaultdict(set)
    for aid,obj,at,stamp in c.execute("""select m.aid,m.object,m.at,m.published from measurements m
        join jobs j on j.id=m.job join receipts t on t.job=m.job and t.aid=m.aid
        where m.object<>'' and m.published is not null and m.published<>'' and m.flag='ok'
        and j.state in ('done','partial') and t.state in ('done','partial')
        and m.at<? and j.id not in(select job from biz_disabled)""",(days,)):
        k=(aid,str(obj))
        if k not in missing:continue
        pub=when(stamp);actual=when(at)
        if pub and actual and pub<=actual and pub<end and actual<=datetime.now(CN) and actual.astimezone(CN).date()<=end.astimezone(CN).date():
            seen[k].add(pub)
    return {k:next(iter(times)).astimezone(CN).isoformat() for k,times in seen.items() if len(times)==1}

def neighbor_bounds(rows,missing):
    """Only infer from a single author's uninterrupted, ordered collection run."""
    if len({row[0] for row in rows})!=len(rows):return {}
    dated=[(n,pub) for n,(_,pub) in enumerate(rows) if pub]
    if len(dated)<2:return {}
    spans=list(zip(dated,dated[1:]))
    if len({a<b for (_,a),(_,b) in spans if a!=b})!=1:return {}
    found={}
    for (i,t),(j,u) in spans:
        if t==u:continue
        for obj,_ in rows[i+1:j]:
            if obj in missing:found[obj]=(min(t,u),max(t,u))
    return found

def publication_windows(c,works,people,overrides,known):
    # Never treat a database insertion id, the date of an upload or discovery
    # as an exact publication time. Use independently dated neighbours only.
    missing=defaultdict(set)
    for w in works:
        i=w['account_id'];obj=str(w['platform_post_id'])
        if not when(w.get('published_at')) and (i,obj) not in known and (i,obj,'','published_at') not in overrides:
            missing[i].add(obj)
    if not missing:return {}
    ranges=defaultdict(list);observed={};now=datetime.now(CN)
    def add(i,obj,t):
        if t and t<=now and obj in missing[i]:
            k=i,obj;observed[k]=min(t,observed.get(k,t))
    for i,obj,t in c.execute("""select m.aid,m.object,min(m.at) from measurements m join jobs j on j.id=m.job
        join receipts r on r.job=m.job and r.aid=m.aid where j.state in ('done','partial') and r.state in ('done','partial')
        and m.flag='ok' and m.count>0 and m.object<>'' and j.id not in(select job from biz_disabled) group by m.aid,m.object"""):
        if i in missing:add(i,str(obj),when(t))
    ids={people[i]['legacy']:i for i in missing if people[i].get('legacy')}
    if ids and a.has_source():
        with reader(a.feed.source()) as db:
            q="""select p.account_id,ac.platform_code,ac.handle,s.run_id,p.platform_post_id,p.published_at,s.captured_at,s.views
                from posts p join accounts ac on ac.account_id=p.account_id join post_snapshots s on s.post_id=p.post_id
                join runs j on j.id=s.run_id where p.account_id in ("""+','.join('?'*len(ids))+""")
                and (j.status in ('success','partial') or (j.status in ('retry','collected','sample_collected') and j.finished_at is not null))
                order by p.account_id,s.run_id,s.id"""
            batches=defaultdict(list)
            for lid,platform,handle,run,obj,pub,at,views in db.execute(q,list(ids)):
                i=ids[lid];obj=str(obj);t=when(at)
                if not t or t>now or key(platform,handle)!=key(people[i]['platform'],people[i]['handle']):continue
                if valid(views) and views>0:add(i,obj,t)
                override=overrides.get((i,obj,'','published_at'))
                stamp=when(override['value']) if override else known.get((i,obj)) or when(pub)
                if isinstance(stamp,str):stamp=when(stamp)
                batches[i,run].append((obj,stamp if stamp and stamp<=t else None))
            for (i,run),rows in batches.items():
                for obj,span in neighbor_bounds(rows,missing[i]).items():ranges[i,obj].append(span)
    result={}
    for k in set(ranges)|set(observed):
        low=max((x for x,_ in ranges[k]),default=None)
        high=min([y for _,y in ranges[k]]+([observed[k]] if k in observed else []))
        if low and low>high:result[k]=(None,None)
        else:result[k]=(low,high)
    return result

def period_position(lower,upper,kind,begin,end):
    # The later business period wins only for an interval spanning ONE cutoff.
    if upper<begin:return 'old'
    if lower>=end:return 'future'
    if begin<=lower and upper<end:return 'new'
    if lower<begin and upper>=end:return None
    span=(end-begin).days
    prev=periods(begin.astimezone(CN).date(),kind)[0] if kind!='custom' else (begin-timedelta(days=span)).astimezone(CN).date()
    if lower<begin:
        return 'new' if lower>=day_start(prev) else None
    if kind=='month':
        from matrix import last_wednesday
        nxt=last_wednesday(end.astimezone(CN).date()+timedelta(days=14))
        next_end=day_start(nxt)
    else:next_end=end+timedelta(days=span)
    return 'future' if upper<next_end else None

def assign_window(w,span,kind,begin,end,old_edge):
    lower,upper=span
    if not upper:
        w.update(publication_note='相邻批次时间相互冲突，待核实')
        return None
    label=lambda t:t.astimezone(CN).strftime('%Y-%m-%d %H:%M')
    w['publication_until']=upper.astimezone(CN).isoformat()
    if not lower:
        w['publication_note']='最迟 '+label(upper)+' 已有播放，首发时间待核'
        return 'aged' if upper<min(begin,old_edge) else None
    w['publication_from']=lower.astimezone(CN).isoformat()
    position=period_position(lower,upper,kind,begin,end)
    note='区间推定 '+label(lower)+' 至 '+label(upper)
    if position=='new':
        w['publication_inferred']=True
        note+=' · 跨界计入后一期' if lower<begin else ' · 计入本期'
    elif position=='old':
        if upper<old_edge:position='aged'
        elif lower<old_edge:position=None
        else:w['publication_inferred']=True
    if not position:note+=' · 跨多个周期或往期范围边界，待核'
    w['publication_note']=note
    return position

def entry_dates(c,people):
    # Earliest confirmed admission per identity. A restore is never a new admission.
    starts={}
    for i,kind,at,platform,handle in c.execute("select aid,kind,at,platform,handle from roster_events order by at,id"):
        if i in people and key(platform,handle)==key(people[i]['platform'],people[i]['handle']):
            starts.setdefault(i,instant(at) if kind=='增加' else None)
    evidence=a.get(c,'registry.initialEvidence',{})
    for i,p in people.items():
        at=evidence.get(str(i))
        if at:starts[i]=instant(at)
    return {i:t for i,t in starts.items() if t}

def credit_initial(c,i,p,x,admitted,begin,end):
    # A closing sample (including an afternoon retry) belongs to that day's
    # settlement, and must never be credited again on a later recovery.
    last=x.get('last') or {}
    if not admitted or not valid(last.get('followers')):return
    allowed={'missing_start','no_period'}
    if last['followers']>0 and 'missing_start' in x['flags']:allowed.add('rejected_zero')
    if set(x['flags'])-allowed:return
    if x['first'] and not x['first'].get('partial'):return
    closing=instant(last['captured_at'])
    if closing<admitted or closing.astimezone(CN).date()!=end.astimezone(CN).date():return
    points=follower_points(c,i,p)
    points.append((closing,last['followers']))
    if x['first']:points.append((instant(x['first']['captured_at']),x['first']['followers']))
    # Manual edge corrections override, but do not erase, earlier observations.
    manual={}
    for edge,n in c.execute("""select edge,value from biz_patch b where aid=? and field='followers' and obj=''
        and undo is null and not exists(select 1 from biz_patch u where u.undo=b.id) and at<=?
        order by (id<0),at,abs(id)""",(i,a.stamp())):
        manual[instant(edge).astimezone(CN).date()]=(instant(edge),int(n))
    samples=[(at,v) for at,v in points if at<=closing and at.astimezone(CN).hour>=8
             and at.astimezone(CN).date() not in manual]
    samples.extend(v for v in manual.values() if v[0]<=closing)
    if not samples:return
    at,n=min(samples,key=lambda pair:pair[0])
    edge=day_start(at.astimezone(CN).date())
    if at<admitted or not begin<edge<=end:return
    if edge==end:at,n=closing,last['followers']
    x.update(initial_followers=n,initial_at=at.astimezone(CN).isoformat(),delta=last['followers'],
             natural_delta=last['followers']-n if edge<end else None,first=None,flags=[])

def performance(c,r,people,f,light=False):
    lo,hi=r['start'],r['end'];begin,end=instant(lo),instant(hi)
    old_edge=end-timedelta(days=30)
    overrides=patches(c,people,lo,hi)
    aliases=a.get(c,'business.aliases',{})
    transfers=defaultdict(list)
    for ev in c.execute('select * from principal_changes order by at,id'):
        if ev['aid'] in people:transfers[ev['aid']].append(dict(ev))
    def owner_at(i,t):
        return next((z['old_name'] for z in transfers[i] if when(z['at'])>t),people[i]['owner'])
    notes={x['aid']:dict(x) for x in c.execute('select * from biz_notes')}
    events=changes(c,lo,hi)
    entries=entry_dates(c,people)
    added={z['aid']:z['at'] for z in events if z['kind']=='增加'}
    receipt_events=defaultdict(list)
    if not light:
        for i,day,msg,state in c.execute('''select r.aid,j.day,r.reason,r.state from receipts r join jobs j on j.id=r.job
            where j.day in (?,?) and r.state in ('failed','interrupted','partial','done') and j.id not in(select job from biz_disabled)
            order by j.opened desc''',(lo[:10],hi[:10])):
            if i in people:receipt_events[i].append((day,msg,state))
    for x in r['accounts']:
        i=x['account_id'];p=people[i]
        repair(x,'',lo,hi,overrides)
        x.update(subject=p.get('subject') or '未分类',current=p['owner'],history=transfers[i],watch=bool(p.get('watched')),
                 life=notes.get(i,{}),joined=added.get(i),owner_at_end=owner_at(i,end-timedelta(microseconds=1)))
        if x['joined'] and x['first'] and instant(x['first']['captured_at'])<instant(x['joined']):
            x.update(delta=None,flags=list(dict.fromkeys([*x['flags'],'missing_start'])),first=None)
        x.update(initial_followers=None,natural_delta=x['delta'])
        credit_initial(c,i,p,x,entries.get(i),begin,end)
        changes_inside=[z for z in transfers[i] if lo<z['at']<hi]
        x['handover']=bool(changes_inside)
        if f.get('attribution')=='history':
            segments=split_followers(c,i,p,x,changes_inside)
            x['segments']=segments
            x['owner']=('分段归属' if segments else '移交期 · 待拆分') if x['handover'] else x['owner_at_end']
            if segments and f.get('principal'):
                selected=[v for v in segments if v['owner']==f['principal']]
                if selected:
                    x.update(owner=f['principal'],delta=sum(v['delta'] for v in selected),first=selected[0]['first'],last=selected[-1]['last'])
                    x['segments']=[]
        x['rate']=ratio(x['delta'],(x['first'] or {}).get('followers'))
        if x['initial_followers'] is None:x['natural_delta']=x['delta']
        x['reason']='新进账号 · 首次有效粉丝全量计入' if x['initial_followers'] is not None else reason(x)
        if x['delta'] is None:
            if x['joined'] and 'missing_start' in x['flags']:x['reason']='本期新登记，缺期初'
            elif any(v in x['flags'] for v in ('missing_start','missing_end')):
                missing_days={d[:10] for d,code in [(lo,'missing_start'),(hi,'missing_end')] if code in x['flags']}
                matches=[(day,msg) for day,msg,state in receipt_events[i] if day in missing_days and msg and state!='done']
                if matches:x['reason']+=' · '+matches[0][0][5:]+' '+__import__('briefing').cause(matches[0][1])
                elif any(day in missing_days and 'failed' in values for day,values in x['receipts'].items()):x['reason']+=' · 采集失败'
                elif not p.get('legacy') and not x['watch']:x['reason']+=' · 未加入本机采集'
                elif not light and x.get('stock_at') and instant(x['stock_at'])<begin:x['reason']+=' · 仅有较早记录'
    published=published_evidence(c,r['works'],datetime.now(CN))
    windows=publication_windows(c,r['works'],people,overrides,published)
    for w in r['works']:
        i=w['account_id'];obj=str(w['platform_post_id']);p=people[i]
        if (i,obj) in published and (i,obj,'','published_at') not in overrides:
            w.update(published_at=published[i,obj],publication_source='同账号同作品的有效采集记录')
        repair(w,obj,lo,hi,overrides)
        for field in ['published_at','visibility','tags']:
            q=overrides.get((i,obj,'',field))
            if q:w[field]=q['value'];w['edited']=True
        pub=when(w.get('published_at'))
        position=assign_window(w,windows[i,obj],r['kind'],begin,end,old_edge) if not pub and (i,obj) in windows else None
        if pub and w.get('edited') and (i,obj,'','published_at') in overrides:w['publication_source']='已核对的发布时间'
        w.update(new=bool(pub and begin<=pub<end) or position=='new',current=p['owner'],subject=p.get('subject') or '未分类',
                 author=owner_at(i,pub) if pub else '发布时间未知',display_name=p['label'],owner=p['owner'],profile_url=p['profile_url'])
        if f.get('attribution')=='history':w['owner']=w['author']
        last=w.get('last') or {};first=w.get('first') or {}
        close=last.get('views')
        w['visibility']=w.get('visibility') or ('可见' if valid(close) else '未知')
        if not pub and not position:
            w.update(delta=None,flags=['undated'])
            first_seen=when(w.get('known_since'))
            if not w.get('publication_note') and first_seen:
                w['publication_note']=first_seen.astimezone(CN).strftime('%Y-%m-%d %H:%M')+' 首次在列表中发现。相邻作品未形成可信区间，发布时间待核。'
        elif position=='future' or (pub and pub>=end):w.update(delta=None,flags=['future_post'],stock=None)
        elif w['new']:
            if valid(close) and when(last.get('captured_at')) and when(last['captured_at'])>=(pub or when(w['publication_until'])) and 'counter_reset' not in w['flags']:
                w.update(delta=close,flags=[],basis='新作全量')
            elif 'counter_reset' not in w['flags']:w.update(delta=None,flags=['no_close'])
        elif position=='aged' or (pub and pub<old_edge):w.update(delta=None,flags=['aged'])
        elif first.get('partial'):w.update(delta=None,flags=['missing_start'])
        elif w['delta'] is not None:w['basis']='往期增量'
        if w.get('publication_inferred') and w.get('basis'):w['basis']+=' · 区间推定'
        if w.get('publication_inferred') and 'missing_start' in w['flags']:w['basis']=None
        if not light or f.get('tag'):
            w['reason']=w.get('basis') if w['delta']!=None and w.get('basis') else reason(w)
            w['raw_tags'],w['topics']=split_tags(w.get('title') or '',aliases)
            w['extra_tags']=[s.strip() for s in w.get('tags','').split(',') if s.strip()]
            w['topics']=list(dict.fromkeys(w['topics']+w['extra_tags']))
            w['viral']=w['stock']>=10000 if w.get('stock') is not None else None
            w['crossed']=bool(w['viral'] and valid(close) and (w['new'] or (valid(first.get('views')) and first['views']<10000 and not first.get('partial'))))
    r['works']=[w for w in r['works'] if 'future_post' not in w['flags']]
    if not light:profiles=enrich_samples(c,r,people)
    select(r,f)
    overall=r['overall']
    # Classify the final visible, filtered and deduplicated set only. A work
    # follows the exact account selected by unique_works, never its display name.
    for records in (r['accounts'],r['works']):
        for item in records:
            profile=people[item['account_id']]
            item['influencer']=bool(profile.get('influencer') or profile.get('origin')=='合作账号')
    for key,flag in (('influencer',True),('regular',False)):
        accounts=[x for x in r['accounts'] if x['influencer']==flag]
        posts=[w for w in r['works'] if w['influencer']==flag]
        overall[key]=distribution_totals(accounts,posts)
    if not light:
        _annotate_gaps(r,people,f,receipt_events,profiles)
        r['period_status']='部分结算' if overall['excluded'] or overall['partial_month'] or overall['unknown'] else ('含区间推定' if overall['inferred_new'] else '已结算')

def credit_totals(accounts):
    fresh=[x for x in accounts if x.get('initial_followers') is not None and x['delta'] is not None]
    old=[x for x in accounts if x.get('initial_followers') is None and x['delta'] is not None]
    return dict(counted_accounts=len(old)+len(fresh),comparable_accounts=len(old),initial_accounts=len(fresh),
                initial_growth=sum(x['delta'] for x in fresh),initial_followers=sum(x['initial_followers'] for x in fresh),
                natural_net=total(x['delta'] for x in old))

def distribution_totals(accounts,posts):
    return dict(accounts_total=len(accounts),works_total=len(posts),
                fans_total=total(x.get('stock') for x in accounts),
                fan_coverage=sum(x.get('stock') is not None for x in accounts),
                net=total(x['delta'] for x in accounts),
                **credit_totals(accounts),
                views_total=total(w.get('stock') for w in posts),
                view_coverage=sum(w.get('stock') is not None for w in posts),
                added_views=total(w['delta'] for w in posts),
                comparable_posts=sum(w['delta'] is not None for w in posts))

def unique_works(posts):
    """Deduplicate visible cross-posts without ever splicing two accounts' counters."""
    grouped={}
    for w in posts:
        pid=str(w.get('platform_post_id') or '').strip()
        k=(w['platform'],pid) if pid else (w['platform'],None,w['account_id'],w.get('post_id'))
        grouped.setdefault(k,[]).append(w)
    def priority(w):
        last=w.get('last') or {}
        # Replica account IDs are local. With no settlement sample, prefer
        # the freshest verified prior, independent of row order or count.
        prior=when(w.get('stock_at')) if valid(w.get('stock')) else None
        handle=str(w.get('handle') or '')
        return (w.get('delta') is None,not valid(last.get('views')),not bool(when(w.get('published_at'))),
                when(last.get('captured_at')) or datetime.max.replace(tzinfo=CN),
                prior is None,-prior.timestamp() if prior else 0,handle.casefold(),handle,str(w.get('post_id') or ''))
    kept=[]
    for group in grouped.values():
        x=min(group,key=priority)
        if len(group)>1:
            x['shared_count']=len(group)
            pubs={when(w.get('published_at')) for w in group}-{None}
            snapshots={}
            conflict=False
            for w in group:
                for edge in ('first','last'):
                    point=w.get(edge) or {}
                    stamp=when(point.get('captured_at'));v=point.get('views')
                    if stamp and valid(v) and snapshots.setdefault(stamp,v)!=v:conflict=True
            if len(pubs)>1 or conflict:
                x.update(delta=None,flags=['source_conflict'],reason='同平台同作品来源冲突，待核对',basis=None,stock=None,viral=None,crossed=False)
                if len(pubs)>1:x.update(published_at=None,new=False)
        kept.append(x)
    return kept

def select(r,f):
    acc=r['accounts'];posts=r['works']
    for k,k2 in [('subject','subject'),('principal','owner')]:
        if f.get(k):
            acc=[x for x in acc if x[k2]==f[k]]
            posts=[x for x in posts if x[k2]==f[k]]
    if f.get('tag'):
        posts=[w for w in posts if f['tag'] in w.get('topics',())]
        acc=[x for x in acc if x['account_id'] in {w['account_id'] for w in posts}]
    if f.get('stage') or f.get('level'):
        acc=[x for x in acc if all(not f.get(k) or x['life'].get(k)==f[k] for k in ('level','stage'))]
        ids={x['account_id'] for x in acc};posts=[w for w in posts if w['account_id'] in ids]
    before=len(posts)
    posts=unique_works(posts)
    r['accounts']=acc;r['works']=posts
    g=Source.aggregate(acc,posts);r['totals']={p:Source.aggregate(acc,posts,p) for p in a.PLATFORMS}
    if 'archive' in r and r['archive']:
        rows=[x for x in r['archive']['rows'] if x['account_id'] in {z['account_id'] for z in acc}]
        r['archive']={**r['archive'],'rows':rows,'total':sum(x['delta'] for x in rows)} if rows else None
    older=[w for w in posts if not w['new'] and not set(w['flags'])&{'aged','undated'}]
    new=[w for w in posts if w['new']]
    unknown=[w for w in posts if w['delta'] is None and 'aged' not in w['flags']]
    rates=[x['rate'] for x in acc if x['rate'] is not None]
    visible=sum(w.get('visibility')=='可见' for w in posts)
    invalid=sum(w.get('visibility')=='失效' for w in posts)
    excluded=Counter(x['reason'] for x in acc if x['delta'] is None)
    g.update(duplicate_links=before-len(posts),missing_new=sum(w['delta']==None for w in new),missing_old=sum(w['delta']==None for w in older),excluded=excluded,unknown=len(unknown),old_views=total(w['delta'] for w in older) if older else (0 if posts and all(w.get('published_at') for w in posts) else None),
             new_views=total(w['delta'] for w in new) if new else (0 if posts and all(w.get('published_at') for w in posts) else None),aged=sum('aged' in w['flags'] for w in posts),
             accounts_total=len(acc),fans_total=total(x.get('stock') for x in acc),fan_coverage=sum(x.get('stock') is not None for x in acc),
             prior_fans=sum(bool(x.get('prior')) for x in acc),prior_plays=sum(bool(w.get('prior')) for w in posts),
             views_total=total(w.get('stock') for w in posts),view_coverage=sum(w.get('stock') is not None for w in posts),
             works_total=len(posts) if posts else None,inferred_new=sum(bool(w.get('publication_inferred')) for w in new),
             aged_undated=sum('aged' in w['flags'] and not w.get('published_at') for w in posts),undated=sum('undated' in w['flags'] for w in posts),visible=visible,invalid=invalid,
             uncertain=len(posts)-visible-invalid,avg_growth=mean(rates) if rates else None,median_growth=med(rates),
             published_total=len(new) if new or any(w.get('published_at') and w.get('last') for w in posts) else None,
             viral=sum(w.get('viral') is True for w in new) if any(w.get('viral')!=None for w in new) else None if new or not posts else 0,crossed=sum(bool(w.get('crossed')) for w in posts))
    r['overall']=g
    if g['added_views'] is not None and g['added_views']!=sum(w['delta'] or 0 for w in posts):
        raise ValueError('明细核算有差异，请刷新。')


def page_limits(db,people,day=None):
    """Only send a roster id and the day. Never replicate raw job state."""
    if not {'day','state_json','account_key'}<={r[1] for r in db.execute('pragma table_info(daily_refresh_state)')}:return []
    index={key(x['platform'],x['handle']):i for i,x in people.items() if not x.get('archived')}
    rows=[]
    for d,k in db.execute("""select day,account_key from daily_refresh_state
             where json_extract(case when json_valid(state_json) then state_json else '{}' end,'$.posts_bounded')=1"""
             +(' and day=?' if day else ''),(day,) if day else ()):
        try:
            p,h=json.loads(k)
            i=index.get(key(a.registry.CODES.get(p.lower(),p.lower()),h))
            if i and re.fullmatch(r'\d{4}-\d\d-\d\d',d):rows.append([i,d])
        except (ValueError,TypeError,AttributeError):continue
    return rows

def _gap_profiles(db,r,people,by_id):
    """Keep absence, NULL and failure separate in each endpoint's 08:00–24:00 window."""
    missing={x['account_id'] for x in r['accounts'] if x['delta'] is None and 'identity_conflict' not in x['flags']}
    if not missing:return {}
    matched={}
    for legacy,platform,handle in db.execute('select account_id,platform_code,handle from accounts'):
        i=by_id.get(legacy)
        if i in missing and key(platform,handle)==key(people[i]['platform'],people[i]['handle']):matched[legacy]=i
    if not matched:return {}
    cols={row[1] for row in db.execute('pragma table_info(account_snapshots)')}
    errcols={row[1] for row in db.execute('pragma table_info(errors)')}
    video='s.video_count' if 'video_count' in cols else 'NULL'
    now=datetime.now(CN)
    result={i:dict(days={},video=None) for i in matched.values()}
    for side in ('start','end'):
        d=instant(r[side]).astimezone(CN).date()
        start=day_start(d);stop=start+timedelta(hours=16)
        if start>now:continue
        day=d.isoformat()
        for rec in result.values():rec['days'][day]=dict(rows=[],errors=[])
        # SQL narrows the scan. Only the timezone-aware timestamp establishes membership.
        window=((d-timedelta(days=1)).isoformat(),(d+timedelta(days=2)).isoformat())
        for legacy,at,followers,n,status,source,bad in db.execute(f"""select s.account_id,s.captured_at,s.followers,
            {video},j.status,s.source,exists(select 1 from errors e where e.run_id=s.run_id
            and e.account_id=s.account_id and e.scope in ('snapshot','profile','profile/adapter'))
            from account_snapshots s left join runs j on j.id=s.run_id
            where s.captured_at>=? and s.captured_at<? order by s.id""",window):
            if legacy not in matched:continue
            t=when(at)
            if not t or not start<=t<stop or t>now:continue
            rec=result[matched[legacy]]
            rec['days'][day]['rows'].append((t,followers))
            if side!='end' or bad or not source or status!='success':continue
            prior=rec['video']
            if not prior or prior[0]<t:rec['video']=(t,n)
            elif prior[0]==t and prior[1]!=n:rec['video']=(t,None)
        if {'created_at','message'}<=errcols:
            for legacy,at,scope,msg in db.execute("""select account_id,created_at,scope,message from errors
                where scope in ('snapshot','profile','profile/adapter') and created_at>=? and created_at<?
                order by created_at""",window):
                if legacy not in matched:continue
                t=when(at)
                if not t or not start<=t<stop or t>now:continue
                label='快照采集失败' if scope=='snapshot' else '账号资料采集失败'
                if msg:label+='（'+__import__('briefing').cause(msg)+'）'
                errors=result[matched[legacy]]['days'][day]['errors']
                if label not in errors:errors.append(label)
    for rec in result.values():
        if rec['video'] and not valid(rec['video'][1]):rec['video']=None
    return result


def _fan_gap(x,person,lo,hi,events,days=None):
    flags=set(x['flags'])
    zero='rejected_zero' in flags or 'unconfirmed_zero' in flags
    why=next((LABELS[k] for k in ('rejected_zero','unconfirmed_zero','identity_conflict','source_conflict',
              'period_conflict','source_failed','off_window','invalid_count') if k in flags),'')
    notes=[]
    if zero:notes.append('粉丝数返回零，尚未核实，暂不计算差额。')
    if x.get('joined') and 'missing_start' in flags:
        why=why or '本期新登记'
        notes.append('本期登记前没有可用的期初数据。')
    if (person.get('issue') or '').startswith('已登记 · ') and not person.get('legacy') and x.get('stock') is None:
        return '等待首次采集',person['issue']+'。未取得读数前不填零。'
    states={'failed':'采集失败','partial':'部分成功','interrupted':'采集中断','done':'回执成功，缺有效粉丝记录'}
    empty=failed=absent=raw=receipt=False
    for edge,code in ((lo,'missing_start'),(hi,'missing_end')):
        day=instant(edge).astimezone(CN).date().isoformat()
        if code not in flags and 'missing_both' not in flags and not zero and 'source_failed' not in flags:continue
        evidence=[]
        record=(days or {}).get(day)
        if record is not None:
            rows=record['rows']
            if rows:
                nulls=sum(v is None for _,v in rows)
                numbers=sum(valid(v) for _,v in rows)
                at=max(t for t,v in rows).astimezone(CN).strftime('%H:%M')
                if nulls:
                    empty=True
                    evidence.append(f'历史快照 {nulls}/{len(rows)} 条粉丝字段为空')
                if numbers:
                    raw=True
                    evidence.append(f'{numbers} 条快照含粉丝读数')
                if nulls+numbers<len(rows):evidence.append('有无效粉丝读数')
                evidence[-1]+='（最近 '+at+'）'
            else:
                absent=True
                evidence.append('08:00 后未见历史采样行')
            if record['errors']:
                failed=True
                evidence.extend(record['errors'])
        for d,msg,state in events:
            if d!=day or state not in states or (zero and state=='done'):continue
            receipt=True
            label=states[state]
            if state=='failed':failed=True
            if state!='done' and msg:label+='（'+__import__('briefing').cause(msg)+'）'
            if label not in evidence:evidence.append(label)
        codes=x.get('receipts',{}).get(day,[])
        if 'failed' in codes:failed=True;evidence.append('历史采集失败')
        if 'rejected_zero' in codes:receipt=True;evidence.append('历史归零拦截')
        if evidence:notes.append(day[5:]+' '+'、'.join(evidence)+'。')
        elif not zero:notes.append(day[5:]+' 未找到对应采集回执。')
    if empty:notes.append('空值无法计算涨粉，不能按零增长处理。')
    if not why:
        if failed and empty:why='粉丝字段为空且有失败回执'
        elif failed:why='有失败回执'
        elif empty:why='粉丝字段为空'
        elif raw:why='有读数，缺有效结算'
        elif receipt:why='需核对回执'
    t=when(x.get('stock_at'))
    if valid(x.get('stock')) and t and t<instant(lo):
        why=why or '仅有较早记录'
        notes.append('最近有效粉丝记录 '+t.astimezone(CN).strftime('%m-%d %H:%M')+'，不可替代本期实采。')
    elif valid(x.get('stock')) and t and x.get('prior'):
        why=why or '有记录，缺有效结算'
        notes.append('另有 '+t.astimezone(CN).strftime('%m-%d %H:%M')+' 粉丝记录，未作为本期结算值。')
    if not why and not person.get('legacy') and not x.get('watch'):
        why='未加入本机采集'
        notes.append('当前未加入本机采集，未关联历史账号。')
    if not why and absent:why='未见历史采样行'
    if not why or why=='未见历史采样行':notes.append('证据不足，无法判定账号异常。')
    return why or '缺采原因待核',''.join(notes)


def _play_gap(works,end,profile=None,filtered=False):
    """Use three independent daily observations, including the actual closing sample."""
    start=end-timedelta(days=2)
    context=''
    if profile and not filtered:
        t,n=profile
        context=t.astimezone(CN).strftime('%m-%d %H:%M')+' 资料快照显示作品 '+str(n)+' 条。'
        if n==0:
            if works:return '作品记录需核对',context+'另有历史作品，需核对可见性。'
            return '快照显示暂无作品',context+'无可比播放，不能推算涨粉。'
    if not works:return '作品证据不足',context+'当前范围无作品明细，无法确认是否发过作品。'
    new=old=unknown=ready=growing=zeros=abnormal=0
    for w in works:
        pub=when(w.get('published_at'))
        if not pub or pub>=end:unknown+=1;continue
        if pub>=start:new+=1;continue
        old+=1
        last=w.get('last') or {};close=when(last.get('captured_at'))
        if set(w.get('flags',())) & {'counter_reset','source_failed','source_conflict','invalid_count','identity_conflict'}:
            abnormal+=1;continue
        if not close or close<end or close.astimezone(CN).date()!=end.astimezone(CN).date() or not valid(last.get('views')):continue
        points=[(when(at),v) for at,v in w.get('curve',()) if valid(v)]
        first=w.get('first') or {}
        if not first.get('partial') and valid(first.get('views')):points.append((when(first.get('captured_at')),first['views']))
        points.append((close,last['views']))
        points=sorted((t,v) for t,v in points if t and pub<=t<=close)
        if any((t==s and v!=u) or (t>=start and v>u) for (t,v),(s,u) in zip(points,points[1:])):
            abnormal+=1;continue
        daily={}
        for t,v in points:
            day=(t.astimezone(CN).date()-start.astimezone(CN).date()).days
            if day in (0,1) and t>=start+timedelta(days=day):daily.setdefault(day,v)
        if len(daily)!=2:continue
        if not last['views'] and any(v>0 for t,v in points):abnormal+=1;continue
        ready+=1
        if last['views']>daily[0]:growing+=1
        elif not last['views']:zeros+=1
    note=context+f'已见新作 {new} 条，旧作 {ready}/{old} 条有连续三天可比记录。'
    if unknown:note+=f'{unknown} 条发布时间待核。'
    if abnormal:note+=f'{abnormal} 条计数异常。'
    if growing:note+=f'{growing} 条旧作播放上升。'
    if new:return '近两天有新作',note
    if growing:return '已见旧作有新增播放',note
    if not old or ready<old or unknown or filtered or (profile and profile[1]>len(works)):
        return '近两天证据不足',note+('已筛选作品，无法判断全账号。' if filtered else '无法判断是否停更或零增长。')
    if zeros==old:return '已见旧作持续零播放',note+'现有有效记录均为零。'
    return '未见新作，已见旧作无增量',note+'三次观测的播放计数均未变化。'


def _annotate_gaps(r,people,f,events,profiles):
    by_account=defaultdict(list)
    for w in r['works']:by_account[w['account_id']].append(w)
    for x in r['accounts']:
        if x['delta'] is not None:continue
        i=x['account_id']
        profile=profiles.get(i,{})
        fans,fan_note=_fan_gap(x,people[i],r['start'],r['end'],events.get(i,()),profile.get('days'))
        play,play_note=_play_gap(by_account[i],instant(r['end']),profile.get('video'),
                                 bool(f.get('tag') or f.get('attribution')=='history' and f.get('principal')))
        x['gap']=dict(fans=fans,fanNote=fan_note,play=play,playNote=play_note)
    if 'overall' in r:r['overall']['excluded']=Counter(x['gap']['fans'] for x in r['accounts'] if x.get('gap') and x['delta'] is None)


def enrich_samples(c,r,people):
    """Use only real measurements. A late closing observation cannot synthesize a milestone."""
    end=instant(r['end']);edge=end.astimezone(CN).date()
    index={(w['account_id'],str(w['platform_post_id'])):w for w in r['works']}
    by_id={p['legacy']:i for i,p in people.items() if p['legacy']}
    samples=defaultdict(dict);profiles={}
    def remember(k,t,v,l=None,m=None,h=None,s=None,duration=None,retry=False):
        if k not in index:return
        dt=when(t)
        if not dt or dt.astimezone(CN).date()>edge or dt>datetime.now(CN):return
        values=dict(at=dt.astimezone(CN).isoformat(timespec='seconds'),views=v,likes=l,comments=m,shares=h,saves=s)
        for key_,n in list(values.items()):
            if key_!='at' and not valid(n):values[key_]=None
        if retry:index[k]['retry']=values;return
        if dt>max(end,when((index[k].get('last') or {}).get('captured_at')) or end):return
        if duration is not None:index[k]['duration']=duration
        if valid(v):samples[k][dt]=values
    if by_id and a.has_source():
        with reader(a.feed.source()) as db:
            profiles=_gap_profiles(db,r,people,by_id)
            day=r['end'][:10]
            limited={i for i,d in page_limits(db,people,day)}
            if a.LEGACY!=a.LOCAL_HISTORY:
                limited.update(a.get(c,'team.pageLimits',{}).get(day,[]))
            for account in r['accounts']:
                if account['account_id'] in limited:account['page_limit']=True
            cols={x[1] for x in db.execute('pragma table_info(post_snapshots)')}
            fields=','.join('s.'+f if f in cols else 'NULL' for f in ['likes','comments_count','shares','saves'])
            dur='p.duration_seconds' if any(x[1]=='duration_seconds' for x in db.execute('pragma table_info(posts)')) else 'NULL'
            for row in db.execute(f"""select p.account_id,p.platform_post_id,s.captured_at,s.views,{fields},{dur}
                from posts p join post_snapshots s using(post_id) join runs j on j.id=s.run_id
                where s.views>=0 and (j.status in ('success','partial') or
                (j.status in ('retry','collected','sample_collected') and j.finished_at is not null)) order by s.id"""):
                remember((by_id.get(row[0]),str(row[1])),*row[2:])
    for row in c.execute("""select m.aid,m.object,m.at,m.count from measurements m join jobs j on j.id=m.job
        join receipts t on t.job=m.job and t.aid=m.aid where j.state in ('done','partial') and t.state in ('done','partial')
        and m.flag='ok' and m.object<>'' and m.job not in (select job from biz_disabled)"""):
        remember((row[0],str(row[1])),*row[2:])
    for row in c.execute("""select aid,object,at,views,likes,comments,shares,saves,duration,kind from radar_samples
        where job is null or job not in(select job from biz_disabled)"""):
        remember((row[0],str(row[1])),*row[2:9],row[9]=='retry')
    for k,w in index.items():
        seq=samples[k];pub=when(w.get('published_at'))
        if not seq:continue
        times=sorted(seq)
        w['seen']=seq[times[0]]['at']
        w['approx_new']=not pub and instant(r['start'])<=times[0]<end
        w['curve']=[[seq[t]['at'],seq[t]['views']] for t in times]
        s=seq.get(when(w.get('stock_at')))
        if s and s['views']==w.get('stock'):
            w['social']=s
            w['engage']=ratio(s['likes']+s['comments'],s['views']) if s['likes']!=None and s['comments']!=None else None
        if not pub:continue
        for name,hours in [('h1',1),('h6',6),('h24',24),('d7',168)]:
            goal=pub+timedelta(hours=hours)
            nearest=min(times,key=lambda t:abs(t-goal))
            if abs(nearest-goal)<=timedelta(minutes={1:15,6:60}.get(hours,180)):
                w[name]=dict(seq[nearest],offset=round((nearest-goal).total_seconds()/60))
    return profiles

def snap_version(r):
    doc=[REV,r['version'],r.get('archive'),r['overall'],r['accounts'],r['works'],r.get('moves')]
    return hashlib.sha256(a.pack(doc).encode()).hexdigest()[:16]
def report_trend(c,people,until,k,f):
    from report import window
    start,end=bounds(until,k,f)
    span=f.get('span') or ''
    kind='day' if k=='custom' or span=='inside' else k
    choices={'day':[8,14,30,90],'week':[8,4,12,26,52],'month':[6,3,12,24]}[kind]
    if span=='inside' or k=='custom':n=(end-start).days
    elif span=='all':
        # Use the earliest sample in scope. Step back by actual settlement
        # boundaries (including five-Wednesday months), never by a day count of weeks.
        dates=[]
        def include(db,sql,ids):
            if not ids:return
            stamp=db.execute(sql+' ('+','.join('?' for _ in ids)+')',tuple(ids)).fetchone()[0]
            at=when(stamp) if stamp else None
            if at and date(2000,1,1)<=at.astimezone(CN).date()<=end:dates.append(at.astimezone(CN).date())
        legacy=[p['legacy'] for p in people.values() if p.get('legacy')]
        if legacy and a.has_source():
            with reader(a.feed.source()) as db:
                include(db,'select min(captured_at) from account_snapshots where account_id in',legacy)
                include(db,'select min(s.captured_at) from post_snapshots s join posts p on s.post_id=p.post_id where p.account_id in',legacy)
        include(c,'select min(at) from measurements where job not in(select job from biz_disabled) and aid in',people)
        first=min(dates,default=end)
        edge=end
        n=1
        while periods(edge,kind)[0]>=first:
            edge=periods(edge,kind)[0]
            n+=1
    else:n=int(span) if str(span).isdigit() and int(span) in choices else choices[0]
    rows=[]
    for _ in range(n):
        l,h=periods(end,kind)
        item=window(c,h,kind,people,True,f)
        g=item['overall']
        rows.append(dict(day=(l if kind=='day' else h).isoformat(),kind=kind,clock=item.get('sampling','08:00'),until=h.isoformat(),
            **{v:g[v] for v in ('net','natural_net','initial_accounts','counted_accounts','initial_followers','initial_growth','growth','added_views','comparable_accounts','comparable_posts','approx_accounts','approx_posts','observed_accounts')}))
        if f.get('accountNet') is True and kind=='day':
            rows[-1]['accountNet']={x['account_id']:x['delta'] for x in item['accounts'] if x.get('delta') is not None}
        end=l
    # An opening snapshot usually has no preceding observation. Retain its
    # ending period only when it actually contributed a measurable value.
    if span=='all' and k!='custom' and len(rows)>1 and rows[-1]['until']==first.isoformat() and all(
            rows[-1][key] is None for key in ('net','growth','added_views')):
        rows.pop()
    return rows[::-1]

def summary(accounts,posts):
    byacc=defaultdict(list)
    for w in posts:byacc[w['account_id']].append(w)
    new=[w for w in posts if w['new']]
    credits=credit_totals(accounts)
    count=credits['comparable_accounts']
    fans=total(x.get('stock') for x in accounts)
    net=total(x['delta'] for x in accounts)
    views=total(w['delta'] for w in posts)
    pairs=[]
    for x in accounts:
        play=total(w['delta'] for w in byacc[x['account_id']])
        if play and x['delta']!=None and x.get('initial_followers') is None:pairs.append((x['delta'],play))
    social=[w['social'] for w in posts if w.get('engage')!=None]
    def hit(metric):
        v=[w[metric]['views'] for w in new if w.get(metric) and valid(w[metric]['views'])]
        return ratio(sum(n>=10000 for n in v),len(v)),len(v)
    rate24,n24=hit('h24');rate7,n7=hit('d7')
    vs=[w['stock'] for w in new if w.get('stock')!=None]
    hist=[w['stock'] for w in posts if w.get('stock')!=None]
    hits=sum(n>=10000 for n in vs)
    return dict(n=len(accounts),valid=count,**credits,coverage=ratio(count,len(accounts)),net=net,fans=fans,views=views,
        plays=total(hist),pub=len(new) if new or any(w.get('published_at') and w.get('last') for w in posts) else None,
        per_account=ratio(net,credits['counted_accounts']),avg=ratio(views,sum(w['delta']!=None for w in posts)),typical=med(vs),
        growth=ratio(credits['natural_net'],total(x['first']['followers'] for x in accounts if x['delta']!=None and x.get('initial_followers') is None)),
        efficiency=ratio(sum(x*1000 for x,y in pairs),sum(y for x,y in pairs)),epairs=len(pairs),mid=med(x*1000/y for x,y in pairs),
        mature=len(vs),viral=hits if vs else None,hit=ratio(hits,len(vs)),rate24=rate24,n24=n24,rate7=rate7,n7=n7,
        historical=ratio(sum(n>=10000 for n in hist),len(hist)),works=len(posts),new_hits=sum(bool(w.get('crossed')) for w in posts),
        engagement=ratio(sum(s['likes']+s['comments'] for s in social),sum(s['views'] for s in social)),social=len(social),
        frequency=ratio(len(new),len(accounts)) if new else None,active=len({w['account_id'] for w in new}))
def grouped(r,k):
    aa=defaultdict(list);ww=defaultdict(list)
    for x in r['accounts']:
        if k=='owner' and x.get('segments'):
            for own in dict.fromkeys(z['owner'] for z in x['segments']):
                seq=[z for z in x['segments'] if z['owner']==own]
                aa[own or '未填写'].append(dict(x,owner=own,first=seq[0]['first'],last=seq[-1]['last'],
                    delta=sum(z['delta'] for z in seq),stock=x.get('stock') if own==x['owner_at_end'] else None))
        else:aa[x.get(k) or '未填写'].append(x)
    for x in r['works']:ww[x.get(k) or '未填写'].append(x)
    return [dict(name=n,**summary(aa[n],ww[n])) for n in dict.fromkeys([*aa,*ww])]
def compare(r,prev):
    output={}
    for key_ in ['accounts_total','net','growth','added_views','old_views','new_views','published_total','fans_total','works_total','views_total','viral','comparable_accounts','comparable_posts']:
        x,y=[v['overall'].get(key_) for v in [r,prev]]
        d=x-y if x!=None and y!=None else None
        output[key_]=dict(now=x,prev=y,delta=d,rate=ratio(d,y))
    return output
def previous(u,r,f):
    import report
    until=f.get('compareEnd') or r['start'][:10]
    op={**f,'until':until,'frozen':0}
    if r['kind']=='custom':
        op['since']=f.get('compareStart') or (date.fromisoformat(until)-(date.fromisoformat(r['end'][:10])-date.fromisoformat(r['start'][:10]))).isoformat()
    return report.report(u,op)
def common(r,prev):
    ids=set.intersection(*[{x['account_id'] for x in d['accounts'] if x['delta']!=None and x.get('initial_followers') is None} for d in (r,prev)])
    out=[]
    for d in [r,prev]:
        view={**d,**{k:[x for x in d[k] if x['account_id'] in ids] for k in ['accounts','works']}}
        select(view,{})
        out.append(view)
    return compare(*out)


def adjust_movements(c,u,r,f):
    # Removed accounts are excluded from current balances but still appear in the asset bridge.
    allowed={x['id']:x for x in a.roster(c,u,archived=True)}
    moves=[]
    credited={x['account_id']:x for x in r['accounts'] if x.get('initial_followers') is not None}
    for e in changes(c,r['start'],r['end']):
        i=e['aid'];p=allowed.get(i)
        if not p or any(f.get(k) and str(f[k])!=str(p.get(j)) for k,j in [('owner','handler'),('principal','owner'),('aid','id'),('platform','platform'),('subject','subject')]):continue
        if any(f.get(k) for k in ['tag','stage','level']) and not any(x['account_id']==i for x in r['accounts']):continue
        t=instant(e['at']);positive=e['kind']=='增加'
        observations=follower_points(c,i,p)
        choices=[v for v in observations if (t<=v[0]<=instant(r['end']) if positive else v[0]<=t)]
        at,n=(min(choices) if positive else max(choices)) if choices else (None,None)
        already=positive and i in credited
        if already:at,n=instant(credited[i]['initial_at']),credited[i]['initial_followers']
        moves.append(dict(credited=already,kind=e['kind'],label=e['label'],at=e['at'],aid=i,value=n,sampled=at.astimezone(CN).isoformat() if at else None))
    r['moves']=moves
    g=r['overall']
    pending=0
    if u['role']=='owner' and not any(f.get(k) for k in ('owner','aid','tag','stage','level')):
        pending=sum(1 for row in c.execute("select platform,principal,subject from registrations where aid is null")
                    if all(not f.get(k) or row[k]==f[k] for k in ('platform','principal','subject')))
    g['pending']=pending
    for name,event in [('included','增加'),('removed','移除')]:
        vals=[m['value'] for m in moves if m['kind']==event]
        g[name]=sum(vals) if None not in vals else None
    g['movement_missing']=sum(m['value'] is None for m in moves)
    g['asset_delta']=None if g['movement_missing'] or (g['net'] is None and not moves) else (g['net'] or 0)+sum(m['value'] for m in moves if m['kind']=='增加' and not m['credited'])-g['removed']
def daily_health(c,r,people):
    end=r['end'][:10];lookup={x['account_id']:x for x in r['accounts']}
    detail=defaultdict(list)
    for t in c.execute("""select x.aid,x.state,x.reason,x.sampled,j.day from receipts x join jobs j on j.id=x.job
        where j.day<=? and x.job not in(select job from biz_disabled) order by j.opened desc""",(end,)):
        if t[0] in lookup:detail[t[0]].append(t)
    days=defaultdict(dict);last=defaultdict(str)
    def record(i,t,n):
        stamp=instant(t).astimezone(CN).isoformat(timespec='seconds')
        if stamp[:10]>end or i not in lookup:return
        if stamp>last[i]:last[i]=stamp
        if stamp[11:16]>='08:00':days[i].setdefault(stamp[:10],n)
    for i,t,n in c.execute("""select m.aid,m.at,m.count from measurements m join jobs j on j.id=m.job
      where m.object='' and flag='ok' and j.state in ('done','partial') and m.job not in(select job from biz_disabled) order by m.at"""):
        record(i,t,n)
    if a.has_source():
        ids={p['legacy']:i for i,p in people.items() if p.get('legacy')}
        with reader(a.feed.source()) as db:
            for lid,t,n in db.execute("""select account_id,captured_at,followers from account_snapshots s join runs j on s.run_id=j.id
                 where followers>0 and j.status in ('success','partial') order by captured_at"""):
                if lid in ids:record(ids[lid],t,n)
    out=[]
    posts=defaultdict(list)
    for w in r['works']:posts[w['account_id']].append(w)
    for i,x in lookup.items():
        runs=detail[i];first=next((t for t in runs if t[4]==end),None)
        status='成功' if x.get('last') and x.get('stock')!=None and not x.get('prior') else '不可用'
        if first:status={'done':'成功','partial':'部分成功','failed':'失败','cancelled':'跳过','interrupted':'失败','queued':'待采集','active':'采集中'}.get(first[1],status)
        elif 'failed' in x['receipts'].get(end,[]):status='失败'
        elif not x['watch'] and not people[i].get('legacy') and not x.get('last'):status='跳过'
        alerts=[]
        dd=[days[i].get((date.fromisoformat(end)-timedelta(days=n)).isoformat()) for n in range(8)]
        if all(n is not None for n in dd[:4]) and all(dd[j]<dd[j+1] for j in range(3)):alerts.append('连续3天掉粉')
        if len(runs)>=2 and all(t[1]=='failed' for t in runs[:2]) and first:alerts.append('连续2次采集失败')
        complete_days={v[4] for v in runs if v[1]=='done'}
        if posts[i] and all(w.get('published_at') for w in posts[i]) and all(
                (date.fromisoformat(end)-timedelta(days=n)).isoformat() in complete_days for n in range(7)) and not any(
                instant(r['end'])-timedelta(days=7)<=instant(w['published_at'])<instant(r['end']) for w in posts[i]):alerts.append('7天未观察到发布')
        if any('counter_reset' in w['flags'] for w in posts[i]):alerts.append('播放回退')
        if 'rejected_zero' in x['flags']:alerts.append('异常归零')
        # Warnings are independent of the platform ID check and never change accounting.
        if dd[0] is not None and dd[1] is not None and dd[1]>=100 and abs(dd[0]-dd[1])*2>=dd[1]:
            alerts.append('粉丝变动达 50%，请核对主页')
        pairs=[(w['first'].get('views'),w['last'].get('views')) for w in posts[i] if w.get('first') and w.get('last')]
        pairs=[(v,b) for v,b in pairs if valid(v) and valid(b)]
        if pairs and sum(v for v,b in pairs)>=1000 and 2*sum(b for v,b in pairs)<=sum(v for v,b in pairs):
            alerts.append('同批作品累计播放下降至少一半，核对身份和计数')
        known=sum(1 for w in posts[i] if w.get('first'))
        if known>=5 and 2*len(pairs)<=known:alerts.append('往期作品可比覆盖不超过一半，请检查缺采或换号')
        latest=sorted([w for w in posts[i] if w.get('h24') and w.get('published_at')],key=lambda w:w['published_at'],reverse=True)
        values=[w['h24']['views'] for w in latest]
        baseline=med(values[5:15])
        grade='观察中'
        if len(values)>=10 and baseline and status=='成功' and not alerts:
            if max(values[:5])<baseline*.3:
                alerts.append('连续5条低于基准30%');grade='建议复核'
            elif med(values[:5])>=baseline*1.5:grade='表现提升'
            else:grade='稳定'
        out.append(dict(aid=i,name=x['display_name'] or x['handle'],owner=x['owner'],platform=x['platform'],status=status,
            reason=x['reason'] if not first or not first['reason'] else __import__('briefing').cause(first['reason']),
            last=last[i],alerts=alerts,grade=grade,baseline=baseline,history=[dict(t) for t in runs[:12]]))
    return out
def table_groups(r):
    posts=defaultdict(list)
    for w in r['works']:posts[w['account_id']].append(w)
    accounts=[dict(id=x['account_id'],name=x['display_name'] or x['handle'],owner=x['owner'],platform=x['platform'],subject=x['subject'],**summary([x],posts[x['account_id']])) for x in r['accounts']]
    out=dict(accounts=accounts,owners=grouped(r,'owner'),subjects=grouped(r,'subject'),platforms=grouped(r,'platform'),team=summary(r['accounts'],r['works']))
    from bisect import bisect_left,bisect_right
    for rows in [accounts,out['owners'],out['subjects'],out['platforms']]:
        metrics=('views','net','efficiency')
        values={k:sorted(x[k] for x in rows if x[k]!=None) for k in metrics}
        for x in rows:
            if all(x[k]!=None for k in metrics):
                x['score']=mean(50*(bisect_left(vals,x[k])+bisect_right(vals,x[k]))/len(vals) for k,vals in values.items())
    return out
def read_close(c,id):
    row=c.execute('select * from biz_close where id=?',(id,)).fetchone()
    if not row:raise ValueError('没有找到该结算版本。')
    item=json.loads(zlib.decompress(row['payload']))
    item.update(frozen=id,period_status='已冻结 · '+row['at'][:16])
    return item
def export(r):
    import agent_docs
    tables=[]
    def tab(name,fields,rows):
        tables.append(dict(name=name,columns=fields.split('|'),rows=rows))
    def table(name,items,keys,labels):
        tab(name,labels,[[x.get(k) for k in keys.split()] for x in items])
    tab('团队总览','指标|数值',[[name,r['overall'].get(k)] for k,name in METRICS.items()])
    g=table_groups(r)
    for title,k in [('负责人','owners'),('账号','accounts'),('平台','platforms'),('题材','subjects')]:
        table(title,g[k],'name platform owner id n valid net fans views plays pub viral growth efficiency engagement hit n24 rate24 n7 rate7',
            '名称|平台|负责人|账号编号|账号数|可比数|净涨粉|粉丝|新增播放|累计播放|发布|新作爆款|涨粉率|千播涨粉|互动率|爆款率|24h样本|24h爆款率|7天样本|7天爆款率')
    fields='账号编号|平台|账号|负责人|作品编号|标题|链接|发文时间|本期新作|期初|期末|新增|累计|累计实采|沿用|依据|原因|题材|原始标签|归一标签|24h|7天|点赞|评论|转发|收藏|发布时间依据'
    rows=[]
    for w in r['works']:
        rows.append([w.get(k) for k in ['account_id','platform','handle','owner','platform_post_id','title','url','published_at','new']]+
            [(w.get('first') or {}).get('views'),(w.get('last') or {}).get('views'),w['delta'],w.get('stock'),w.get('stock_at'),bool(w.get('prior')),w.get('basis'),w['reason'],w['subject'],
             ','.join(w['raw_tags']),','.join(w['topics']),w.get('h24',{}).get('views'),w.get('d7',{}).get('views')]+[w.get('social',{}).get(k) for k in ['likes','comments','shares','saves']]+[w.get('publication_note') or w.get('publication_source')])
    tab('作品',fields,rows);tab('爆款',fields,[v for v in rows if v[12]!=None and v[12]>=10000])
    tab('粉丝依据','编号|账号|负责人|期初|期末|净涨粉|期末已知|实采时间|沿用|原因|期初实采|期末实采|期初批次|期末批次|首笔粉丝|首笔采样|首笔后或存量差额',
        [[x['account_id'],x['handle'],x['owner'],(x.get('first') or {}).get('followers'),(x.get('last') or {}).get('followers'),x['delta'],x['stock'],x.get('stock_at'),bool(x.get('prior')),x['reason'],
          *[(x.get(s) or {}).get(k) for k in ['captured_at','run_id'] for s in ['first','last']],x.get('initial_followers'),x.get('initial_at'),x.get('natural_delta')] for x in r['accounts']])
    tab('异常与缺失','账号|作品|原因|粉丝诊断|粉丝证据|近两天作品表现|作品证据',[[x['handle'],x.get('title'),x['reason'],*[(x.get('gap') or {}).get(k) for k in ('fans','fanNote','play','playNote')]] for x in r['accounts']+r['works'] if x['flags'] and 'aged' not in x['flags']])
    tab('标签','话题|关联作品|累计播放|新作爆款率',[[t,len(ws),total(w.get('stock') for w in ws),summary([],ws)['hit']] for t,ws in topics(r).items()])
    table('账号变动',r.get('moves',[]),'at kind label value sampled','时间|变动|账号|粉丝|观测时间')
    doc=dict(created=a.stamp(),title='PathPony经营明细',goal='复核当前授权与筛选范围内的汇总及明细',answer='期末回溯30天内的往期作品增量，加全部本期新作的有效期末播放。缺测留空。比率采用小数。爆款累计播放 ≥ 10000。',sources=[r['start'],r['end'],r['version'],r['period_status']],tables=tables)
    return base64.b64encode(agent_docs.excel(doc)).decode('ascii')
def topics(r):
    out=defaultdict(list)
    for x in r['works']:
        for tag in x['topics']:out[tag].append(x)
    return out
METRICS=dict(net='总净涨粉',natural_net='存量净涨粉',initial_growth='新进账号贡献',initial_accounts='新进账号数',initial_followers='首次有效粉丝',counted_accounts='计入账号数',growth='涨粉率',added_views='新增播放',old_views='往期新增',new_views='新作播放',accounts_total='账号数',fans_total='期末粉丝',works_total='作品数',published_total='发布量',views_total='期末累计播放',viral='新作爆款',comparable_accounts='可比账号',comparable_posts='有效作品')


# A numeric correction belongs to one account/object and one settlement edge.
# Stored observations stay immutable; the next period reads the same edge.
def patch_mode(c,u):
    import syncdesk as desk,teamsync as net,systemdesk
    role=u['role']
    if role not in ('owner','staff','reader') or systemdesk.summary_only(c,u):return ''
    if not c.execute('select 1 from members where id=? and role=? and enabled=1',(u['id'],role)).fetchone():return ''
    if desk.collector():
        if (a.DATA/'internet.host').is_file():return 'host'
        return 'local' if role=='owner' else ''
    if a.LEGACY==desk.client_base() or (a.DATA/'internet.device').is_file():
        if not (a.DATA/'internet.device').is_file() or not desk.stamp() or desk.stamp()!=a.get(c,'team.stamp'):return ''
        if net.state().get('phase') not in ('online','offline','failed'):return ''
        return 'remote'
    return 'local' if role=='owner' else ''

def patch_capability(c,u):
    mode=patch_mode(c,u)
    if not mode:return dict(available=False,remote=False,message='尚未加入团队或无账号明细权限。')
    if mode!='remote':
        return dict(available=True,remote=False,message='修订在采集机保存后随团队快照同步。' if mode=='host' else '本机独立工作区，修订仅在本机生效。')
    ready=a.get(c,'team.patchProtocol')==1
    import teamsync
    note=a.get(c,'team.patchService','')
    if teamsync.state().get('phase') in ('offline','failed'):note='当前团队同步离线，恢复后自动提交排队中的修订。'
    msg=('采集机支持修订。'+(note or '中继尚未验证。')+' 收到采集机回执及最新快照后生效。') if ready else '尚未收到支持修订的采集机快照，申请仅暂存本机。'
    return dict(available=ready and not note.startswith('不可用'),remote=True,message=msg)

# Pauses are not archive events or metric edits. Use the authenticated outbox
# and acknowledgements, with a per-account version to reject stale toggles.
def usage_status(c,u,people):
    mode=patch_mode(c,u)
    remote=mode=='remote'
    ready=mode in ('host','local') or (remote and a.get(c,'team.pauseProtocol')==1 and a.get(c,'team.patchProtocol')==1)
    lookup=team_mapping(c) if remote else {}
    archived=set(a.get(c,'team.sourceArchived',[]))
    current={p['id']:p for p in people}
    for i,p in current.items():
        p['can_pause']=bool(ready and not p['archived'] and u['role']!='reader' and (not remote or str(i) in lookup))
        p['source_archived']=i in archived
    if not remote:return
    seen=set()
    for row in c.execute("select aid,payload,state from biz_out where uid=? order by rowid desc",(u['id'],)):
        i=row['aid']
        if i not in current or i in seen:continue
        doc=json.loads(row['payload'])
        if doc.get('op')!='usage':continue
        seen.add(i)
        p=current[i]
        if row['state']=='synced' or doc['epoch']!=p['pause_epoch']:continue
        p['usage_state']=row['state']
        p['usage_target']=doc['paused']

def change_usage(c,p,q,actor,device=''):
    import systemdesk,time
    if type(q.get('paused')) is not bool or type(q.get('epoch')) is not int or type(q.get('aid')) is not int:
        raise ValueError('账号状态格式错误。')
    if not p or p['archived'] or any(q.get(k)!=p[k] for k in ('platform','handle','legacy','public_handle')):
        raise ValueError('账号登记已变化，请刷新后再操作。')
    data=a.registry.pause_history(c)
    key=str(p['id'])
    events=data.setdefault(key,[])
    if q['epoch']!=len(events) or q['paused']==bool(len(events)%2):return 'conflict'
    events.append(max(time.time_ns()//1000000,events[-1]+1 if events else 1))
    a.setval(c,'capture.pauseHistory',data)
    systemdesk.audit(c,actor,'暂停使用' if q['paused'] else '恢复使用','账号 '+key+(' · 团队设备 '+device[:12] if device else ''))
    return 'synced'

def submit_usage(u,d):
    import secrets,systemdesk,teamsync
    aid=d.get('aid')
    if type(aid) is not int or u['role'] not in ('owner','staff'):raise PermissionError
    with a.connection(True) as c:
        p=next((x for x in a.roster(c,u) if x['id']==aid),None)
        if not p:raise PermissionError
        usage_status(c,u,[p])
        if not p['can_pause']:raise ValueError('请先同步支持暂停使用的团队版本。')
        if type(d.get('epoch')) is not int or d['epoch']!=p['pause_epoch'] or type(d.get('paused')) is not bool or d['paused']==p['paused'] or d.get('identity')!=[p['platform'],p['handle'],p['public_handle']]:
            raise ValueError('登记或状态已变化，请刷新后重试。')
        q=dict(op='usage',id=secrets.token_hex(16),aid=aid,epoch=d['epoch'],paused=d['paused'],
               **{k:p[k] for k in ('platform','handle','legacy','public_handle')})
        mode=patch_mode(c,u)
        label='暂停使用' if q['paused'] else '恢复使用'
        if mode=='remote':
            if p.get('usage_state') in ('sent','queued'):raise ValueError('已提交，请等待采集机确认。')
            q['aid']=team_mapping(c)[str(aid)]
            msg=label+'已排队，采集机确认后全队生效。'
            c.execute("insert into biz_out(id,uid,aid,payload,at,state,message) values(?,?,?,?,?,'queued',?)",
                      (q['id'],u['id'],aid,a.pack(q),a.stamp(),msg))
            systemdesk.audit(c,u['id'],label,'提交团队 · 账号 '+str(aid))
        else:
            if change_usage(c,p,q,u['id'])!='synced':raise ValueError('状态已更新，请刷新。')
            msg='已'+label+'，历史记录保留。'
    teamsync.WAKE.set()
    return dict(queued=mode=='remote',message=msg)

def accept_usage(device,q):
    import systemdesk,teamsync
    with a.connection(True) as c:
        if c.execute('select 1 from biz_in where id=?',(q['id'],)).fetchone():return
        state='rejected'
        try:
            p=next((x for x in a.roster(c,{'role':'owner'}) if x['id']==q['aid']),None)
            state=change_usage(c,p,q,0,device)
        except (ValueError,KeyError,TypeError):pass
        c.execute('insert into biz_in values(?,?,?,?,null)',(q['id'],device,state,a.stamp()))
        if state!='synced':systemdesk.audit(c,0,'账号状态未变更',device[:12]+' '+state)
    teamsync.WAKE.set()

def patch_status(c,u):
    cap=patch_capability(c,u)
    if not patch_mode(c,u):raise PermissionError
    ids={x['id'] for x in a.roster(c,u)}
    rows=[]
    for item in c.execute('select * from biz_out where uid=? order by rowid desc',(u['id'],)):
        if item['aid'] not in ids:continue
        body=json.loads(item['payload'])
        if body.get('op')=='usage':continue
        rows.append(dict(id=item['id'],aid=item['aid'],at=item['at'],state=item['state'],message=item['message'],
                         **{k:body[k] for k in ('obj','field','edge','value')}))
        if len(rows)>=50:break
    return dict(cap,rows=rows)

def team_mapping(c):
    import syncdesk
    lookup=a.get(c,'team.patchMap')
    if lookup is not None:return lookup
    # First start after an upgrade may still have a pre-protocol snapshot.
    raw=json.loads((syncdesk.client_base()/'team.json').read_text('utf8'))
    by_key={(p,h):i for i,p,h,_,_,_,_,arch,_ in raw['people'] if not arch}
    return {str(x['id']):by_key[x['platform'],x['handle']] for x in a.roster(c,dict(role='owner'))
            if (x['platform'],x['handle']) in by_key}

def cell_epoch(c,aid,obj,edge,field):
    return c.execute('select coalesce(max(id),0) from biz_patch where id>0 and aid=? and obj=? and edge=? and field=?',
                     (aid,obj,edge,field)).fetchone()[0]

def check_metric(q):
    import systemdesk
    if type(q.get('aid')) is not int or not isinstance(q.get('obj'),str) or len(q['obj'])>200:raise ValueError('账号或作品编号无效。')
    if q.get('field')!=('views' if q['obj'] else 'followers') or q.get('slot') not in ('first','last'):raise ValueError('请选择粉丝或作品播放的期初、期末。')
    if not valid(q.get('value')) or (q.get('before') is not None and not valid(q['before'])):raise ValueError('请输入非负整数。')
    if q['value']==q['before']:raise ValueError('修正值与当前值相同。')
    if q.get('kind') not in ('day','week','month','custom'):raise ValueError('请选择已结算的档期。')
    hi=date.fromisoformat(q['hi'][:10])
    if not date(2000,1,1)<=hi<=a.today():raise ValueError('无效结算日期。')
    lo,end=bounds(hi,q['kind'],{'since':q['lo'][:10]})
    edges=[day_start(z).astimezone(CN).isoformat(timespec='seconds') for z in (lo,end)]
    if edges!=[q['lo'],q['hi']] or q['edge']!=edges[int(q['slot']=='last')]:raise ValueError('结算边界无效。')
    if not isinstance(q.get('why'),str):raise ValueError('请填写修订依据。')
    q['why']=systemdesk.text(q['why'],160)

def matching_item(r,aid,obj):
    row=next((x for x in r['works' if obj else 'accounts'] if x['account_id']==aid and str(x.get('platform_post_id',''))==obj),None)
    if not row or set(row.get('flags',[]))&{'source_conflict','identity_conflict','period_conflict'}:
        raise ValueError('未找到可修订的唯一账号或作品，请先核对来源。')
    return row

def check_current(c,profile,q):
    import report
    if any(q[k]!=profile[k] for k in ('platform','handle','legacy')):raise PermissionError
    item=report.window(c,date.fromisoformat(q['hi'][:10]),q['kind'],{profile['id']:profile},not bool(q['obj']),{'since':q['lo'][:10]})
    row=matching_item(item,profile['id'],q['obj'])
    if q['obj'] and when(row.get('published_at')) and when(row['published_at'])>instant(q['edge']):
        raise ValueError('作品尚未发布，不能修改这个时间点的播放量。')
    return (row.get(q['slot']) or {}).get(q['field'])==q['before']

def record_metric(c,q,actor):
    cur=c.execute("insert into biz_patch(id,aid,obj,edge,field,before,value,why,actor,at) values((select max(0,coalesce(max(id),0))+1 from biz_patch),?,?,?,?,?,?,?,?,?)",
        (q['aid'],q['obj'],q['edge'],q['field'],'' if q['before'] is None else str(q['before']),str(q['value']),q['why'],actor,a.stamp()))
    return cur.lastrowid

def submit_metric(u,d,r):
    import systemdesk,teamsync,secrets
    aid=int(d['aid']);obj=str(d.get('obj',''));slot=d.get('slot','last');field=d['field']
    if not d.get('version') or r.get('frozen'):raise ValueError('请刷新当前非冻结档期后再修订。')
    value=str(d.get('value','')).strip()
    if not re.fullmatch('[0-9]{1,16}',value):raise ValueError('请输入非负整数。')
    item=matching_item(r,aid,obj)
    edge=r['start' if slot=='first' else 'end']
    q=dict(kind=r['kind'],lo=r['start'],hi=r['end'],aid=aid,obj=obj,edge=edge,field=field,slot=slot,
           before=(item.get(slot) or {}).get(field),value=int(value),why=d.get('why'),id=secrets.token_hex(16))
    check_metric(q)
    with a.connection(True) as c:
        mode=patch_mode(c,u)
        profile=next((x for x in a.roster(c,u) if x['id']==aid),None)
        if not mode or not profile:raise PermissionError
        q.update({k:profile[k] for k in ('platform','handle','legacy')})
        if not check_current(c,profile,q):raise ValueError('边界值已变化，请刷新后重新核对。')
        if mode=='remote':
            host_id=team_mapping(c).get(str(aid))
            if not host_id:raise PermissionError
            q['aid']=host_id
            q['epoch']=a.get(c,'team.patchEpochs',{}).get(a.pack([host_id,obj,edge,field]),0)
            for data, in c.execute("select payload from biz_out where aid=? and state in ('queued','sent')",(aid,)):
                old=json.loads(data)
                if old['obj']==obj and old['edge']==edge:raise ValueError('此结算点已有待处理修订，请等待采集机回执。')
            state='queued'
            msg='已暂存，等待升级后的采集机快照。' if a.get(c,'team.patchProtocol')!=1 else '等待提交采集机，原值暂时保留。'
        else:
            record_metric(c,q,u['id'])
            state='applied';msg='本机已生效。'+('等待团队快照同步。' if mode=='host' else '')
        c.execute('insert into biz_out(id,uid,aid,payload,at,state,message) values(?,?,?,?,?,?,?)',
                  (q['id'],u['id'],aid,a.pack(q),a.stamp(),state,msg))
        systemdesk.audit(c,u['id'],'经营分析','修订 '+field+' 账号 '+str(aid)+' '+state)
    teamsync.WAKE.set()
    return dict(id=q['id'],state=state,message=msg)


def can_send_metric(c,row):
    # Check the original user's live grants again when a delayed request leaves.
    user=c.execute('select id,role from members where id=? and enabled=1',(row['uid'],)).fetchone()
    if not user or patch_mode(c,user)!='remote':return False
    p=next((s for s in a.roster(c,user) if s['id']==row['aid']),None)
    doc=json.loads(row['payload'])
    if doc.get('op')=='usage' and (not p or user['role']=='reader' or a.get(c,'team.pauseProtocol')!=1 or
        doc['epoch']!=p['pause_epoch'] or doc['public_handle']!=p['public_handle']):return False
    return bool(p and team_mapping(c).get(str(p['id']))==doc['aid'] and
                all(doc[k]==p[k] for k in ('platform','handle','legacy')))

def accept_metric(device,q):
    """Authenticated devices have the registered projection only, never private or archived accounts."""
    import systemdesk,teamsync,syncdesk
    if not syncdesk.collector() or not isinstance(q,dict) or not isinstance(q.get('id'),str) or not re.fullmatch('[a-f0-9]{32}',q['id']):return
    if q.get('op')=='usage':return accept_usage(device,q)
    key=q['id']
    with a.connection(True) as c:
        if c.execute('select 1 from biz_in where id=?',(key,)).fetchone():return
        state='rejected';patch=None
        try:
            check_metric(q)
            profile=next((x for x in a.roster(c,{'role':'owner'}) if x['id']==q['aid']),None)
            if not profile:raise PermissionError
            epoch=cell_epoch(c,q['aid'],q['obj'],q['edge'],q['field'])
            if type(q.get('epoch')) is not int or epoch!=q['epoch'] or not check_current(c,profile,q):
                state='conflict'
            else:
                patch=record_metric(c,q,0)
                state='synced'
        except (KeyError,ValueError,TypeError,PermissionError,OverflowError):pass
        c.execute('insert into biz_in values(?,?,?,?,?)',(key,device,state,a.stamp(),patch))
        systemdesk.audit(c,0,'团队修订','设备 '+device[:12]+' '+state+(' 记录 '+str(patch) if patch else ''))
    teamsync.WAKE.set()

def patch_api(u,d):
    import teamsync
    retry=d['action']=='patchRetry'
    with a.connection(retry) as c:
        if not retry:return patch_status(c,u)
        row=c.execute('select * from biz_out where uid=? and id=?',(u['id'],d.get('id'))).fetchone()
        if not row or not can_send_metric(c,row):raise PermissionError
        if row['state']!='failed':raise ValueError('仅可重发传输失败的申请。')
        msg='已排队重新发送。'
        c.execute("update biz_out set state='queued',message=? where id=?",(msg,row['id']))
    teamsync.WAKE.set()
    return dict(id=row['id'],state='queued',message=msg)

def dispatch(u,d):
    import report,systemdesk
    f=d.get('filter') or {};op=d.get('action','compare')
    admin=u['role']=='owner'
    if op=='pauseAccount':return submit_usage(u,d)
    if op in ('patchStatus','patchRetry'):return patch_api(u,d)
    if op=='patch':
        if d.get('field') not in ('views','followers') and not admin:raise PermissionError()
        if not admin:
            with a.connection() as c:
                if not patch_mode(c,u):raise PermissionError()
    def audit(c,desc):systemdesk.audit(c,u['id'],'经营分析',desc)
    if op in ('focus','autoTask'):
        if u['role']=='reader':raise PermissionError
        with a.connection(True) as c:
            if op=='focus':
                import syncdesk
                if not admin or not syncdesk.collector() or int(d['aid']) not in report.get_rows(c,u,{}):raise PermissionError
                key_='business.focus.'+str(int(d['aid']))
            else:key_='business.autoTask.'+str(u['id'])
            a.setval(c,key_,bool(d.get('enabled')))
            audit(c,('重点账号 '+str(d.get('aid')) if op=='focus' else '本机自动跟进')+('启用' if d.get('enabled') else '停用'))
        return True
    if op=='signal':
        if not admin:raise PermissionError()
        with a.connection() as c:
            day=a.today().isoformat()
            jobs=a.query(c,"""select j.id,j.state,j.closed,sum(r.state in ('failed','interrupted')) failures,
                sum(r.state='partial') partials from jobs j join receipts r on r.job=j.id
                where j.day=? and j.closed is not null and j.id not in (select job from biz_disabled)
                and j.state in ('done','partial','failed') group by j.id order by j.closed desc limit 1""",(day,))
            if not jobs:return None
            job=jobs[0]
            rejected=c.execute("select count(distinct aid) from measurements where job=? and flag='rejected_zero'",(job['id'],)).fetchone()[0]
            if not rejected and not job['failures'] and not job['partials']:return None
            return dict(urgent=bool(rejected or job['state']=='failed'),rejected=rejected,**job)
    if f.get('kind')=='latest':raise ValueError('请先切换到已结算的日、周、月。')
    if op in ('goal','alias','life','freeze','disable','preview','undo','history') and not admin:raise PermissionError()
    if op in ('history','preview'):
        with a.connection() as c:
            if op=='preview':
                j=int(d['job'])
                return dict(aids=c.execute('select count(distinct aid) from measurements where job=?',(j,)).fetchone()[0],
                     count=c.execute('select count(*) from measurements where job=?',(j,)).fetchone()[0])
            return dict(closes=a.query(c,'select id,kind,lo,hi,version,at from biz_close order by id desc'),
                 patches=a.query(c,'select * from biz_patch order by id desc limit 200'),
                 jobs=a.query(c,'select j.id,j.opened,j.state,b.reason from jobs j left join biz_disabled b on b.job=j.id order by opened desc limit 100'))
    if op in ('goal','life','alias','disable','undo','task','finish'):
        if u['role']=='reader':raise PermissionError()
        with a.connection(True) as c:
            if op=='goal':
                scope=d['scope'];metric=d['metric'];name=str(d['name'])[:100];period=str(d['period'])
                if scope not in ('团队','负责人','平台') or metric not in ('net','views','pub','valid','viral','efficiency') or len(period)>45:raise ValueError('目标类型无效')
                params=(scope,name,metric,period)
                if d['value']!='':
                    n=float(d['value'])
                    if not 0<n<10**15:raise ValueError('目标必须大于 0')
                    c.execute('insert or replace into biz_goals(scope,name,metric,period,target) values(?,?,?,?,?)',(*params,n))
                else:c.execute('delete from biz_goals where scope=? and name=? and metric=? and period=?',params)
            if op=='life':
                aid=int(d['aid'])
                if aid not in {p['id'] for p in a.roster(c,u)}:raise PermissionError()
                c.execute('insert or replace into biz_notes values(?,?,?,?,?)',(aid,*[str(d[k])[:240] for k in ['stage','status','level','remark']]))
            if op=='alias':
                word,target=[unicodedata.normalize('NFKC',str(d[k])).casefold().strip().lstrip('#')[:68] for k in ('word','target')]
                if not word or not target:raise ValueError('请填写标签及统一名称。')
                a.setval(c,'business.aliases',{**a.get(c,'business.aliases',{}),word:target})
            if op=='disable':
                j=int(d['job']);why=str(d.get('why','')).strip()[:200]
                if not why:raise ValueError('请说明原因')
                exists=c.execute("select state from jobs where id=? and state in ('done','partial')",(j,)).fetchone()
                if not exists or j<=0:raise ValueError('仅可调整已完成的本机批次')
                if d.get('restore'):c.execute('delete from biz_disabled where job=?',(j,))
                else:c.execute('insert or replace into biz_disabled values(?,?)',(j,why))
            if op=='undo':
                v=int(d['id'])
                row=c.execute('select * from biz_patch where id=? and undo is null and not exists(select 1 from biz_patch where undo=?)',(v,v)).fetchone()
                if not row or v<=0:raise ValueError('修订不存在、来自团队或已撤销')
                c.execute('insert into biz_patch(id,aid,obj,edge,field,before,value,why,actor,at,undo) values((select max(0,coalesce(max(id),0))+1 from biz_patch),?,?,?,?,?,?,?,?,?,?)',
                    (row['aid'],row['obj'],row['edge'],row['field'],row['value'],row['before'],'撤销修订',u['id'],a.stamp(),v))
            if op=='task':c.execute('insert into biz_tasks(uid,at,topic,state,period) values(?,?,?,?,?)',(u['id'],a.stamp(),str(d['topic'])[:300],'待跟进',str(d['period'])[:32]))
            if op=='finish':c.execute("update biz_tasks set state='已复盘' where uid=? and id=?",(u['id'],int(d['id'])))
            audit(c,dict(goal='调整目标',life='更新账号状态',disable='批次调整 '+str(d.get('job','')),undo='撤销修订',task='新增行动',finish='复盘完成',alias='更新标签')[op])
            return True
    r=report.report(u,f)
    if d.get('version') and d['version']!=r['version']:raise ValueError('数据已更新，请刷新后重新核对。')
    if op=='freeze':
        if r.get('frozen') or any(f.get(k) for k in ['aid','owner','principal','platform','subject','level','stage','tag']):raise ValueError('请先清除范围筛选，以完整名单冻结。')
        r['trend']=report.report(u,f,True)
        with a.connection(True) as c:
            prior=c.execute('select id from biz_close where version=?',(r['version'],)).fetchone()
            if prior:return prior[0]
            id=c.execute('insert into biz_close(kind,lo,hi,version,at,actor,payload) values(?,?,?,?,?,?,?)',
                (r['kind'],r['start'],r['end'],r['version'],a.stamp(),u['id'],zlib.compress(a.pack(r).encode()))).lastrowid
            audit(c,'冻结版本 '+r['version']);return id
    if op=='patch':
        if d.get('field') in ('views','followers'):return submit_metric(u,d,r)
        if r.get('frozen'):raise ValueError('冻结版本不可直接修改。')
        aid=int(d['aid']);obj=str(d.get('obj',''));field=d['field'];value=str(d['value'])[:300].strip();why=str(d['why']).strip()[:300]
        item=next((x for x in r['works' if obj else 'accounts'] if x['account_id']==aid and str(x.get('platform_post_id',''))==obj),None)
        if not item or not why or not value:raise ValueError('请核对账号、数值和修订依据。')
        if field not in (['views','published_at','visibility','tags'] if obj else ['followers']):raise ValueError('无效字段')
        if field=='visibility' and value not in ['可见','失效','未知']:raise ValueError('状态无效')
        if field=='published_at' and (not when(value) or when(value)>datetime.now(CN)):raise ValueError('请提供有效的带时区发布时间')
        slot='first' if d.get('slot')=='first' else 'last'
        before=item.get(field)
        with a.connection(True) as c:
            c.execute("insert into biz_patch(id,aid,obj,edge,field,before,value,why,actor,at) values((select max(0,coalesce(max(id),0))+1 from biz_patch),?,?,?,?,?,?,?,?,?)",
                (aid,obj,r['start' if slot=='first' else 'end'],field,str(before) if before!=None else '',value,why,u['id'],a.stamp()))
            audit(c,'修订 '+field+' 账号 '+str(aid))
        return True
    if op=='excel':
        result=export(r)
        with a.connection(True) as c:audit(c,'导出工作簿 '+r['version'])
        return result
    if op=='analysis':
        prev=previous(u,r,f)
        with a.connection() as c:
            people={x['id']:x for x in a.roster(c,u,archived=bool(r.get('frozen')))}
            goals=a.query(c,'select * from biz_goals where period=?',(r['kind']+r['end'][:10],)) if admin else []
            health=daily_health(c,r,people) if not r.get('frozen') else []
            focus=[i for i in people if admin and a.get(c,'business.focus.'+str(i),False)]
            autoTask=a.get(c,'business.autoTask.'+str(u['id']),False)
            tasks=a.query(c,'select * from biz_tasks where uid=? order by id desc',(u['id'],))
        return dict(report=r,previous=table_groups(prev),prevStart=prev['start'],prevEnd=prev['end'],changes=compare(r,prev),common=common(r,prev),
            health=health,goals=goals,tasks=tasks,autoTask=autoTask,focus=focus,**table_groups(r))
    if op=='daily':
        rows=report.report(u,{**f,'span':'inside'},True)
        return dict(rows=rows,net=total(x['net'] for x in rows),views=total(x['added_views'] for x in rows))
    raise ValueError('未知经营功能')

