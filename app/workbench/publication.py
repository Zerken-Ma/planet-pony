"""Recover post dates and classify publication windows from immutable observations."""
from collections import defaultdict
from datetime import datetime, timedelta
import appdb as a
from matrix import CN, instant, day_start, key, periods, reader
from metrics import valid

def when(s):
    try:return instant(s)
    except (ValueError,TypeError,OverflowError):return None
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
