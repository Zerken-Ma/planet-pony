"""Read-only migration view for the four existing platform ledgers.
No roster is scheduled here. Links back to account_snapshots, observation IDs,
frozen choices and the original receipts survive every filter.
"""
import sqlite3,json,hashlib,re,calendar
from collections import defaultdict,Counter
from contextlib import contextmanager
from datetime import datetime,date,time,timedelta,timezone
from pathlib import Path

UTC=timezone.utc
CN=timezone(timedelta(hours=8))
PLATFORMS=('tiktok','instagram','youtube','x')
def instant(raw):
    d=datetime.fromisoformat(raw)
    if d.tzinfo is None:
        raise ValueError('采样时间缺少时区')
    return d.astimezone(UTC)
def day_start(d):
    return datetime.combine(d,time(8),CN).astimezone(UTC)
def key(platform,handle):
    return platform,str(handle).lstrip('@').strip().casefold()
def last_wednesday(d):
    last=d.replace(day=calendar.monthrange(d.year,d.month)[1])
    return last-timedelta(days=(last.weekday()-2)%7)
def periods(until,kind):
    """Return the last closed interval as of the supplied Beijing 08:00 cutoff."""
    if kind=='month':
        stop=last_wednesday(until)
        if stop>until:stop=last_wednesday(until.replace(day=1)-timedelta(days=1))
        return last_wednesday(stop.replace(day=1)-timedelta(days=1)),stop
    if kind in ('week','business_week'):
        stop=until-timedelta(days=(until.weekday()-2)%7)
        return stop-timedelta(days=7),stop
    if kind!='day':raise ValueError('请选择日、周或月。')
    return until-timedelta(days=1),until
def diff(a,b):
    return b-a if all(isinstance(v,int) and v>=0 for v in [a,b]) else None

@contextmanager
def reader(base):
    db=Path(base)/'data/tiktok_trial.db'
    if not db.is_file():raise ValueError('原采集库尚未接入')
    con=sqlite3.connect(db.resolve().as_uri()+'?mode=ro',uri=True,timeout=3)
    con.row_factory=sqlite3.Row
    try:
        con.execute('pragma query_only=on')
        con.execute('pragma trusted_schema=off')
        con.execute('begin')
        yield con
    finally:
        con.rollback()
        con.close()

def observed_day(anchor):
    begin=anchor.astimezone(CN).replace(hour=0,minute=0,second=0,microsecond=0).astimezone(UTC)
    return begin.isoformat(timespec='microseconds'),(begin+timedelta(days=1)).isoformat(timespec='microseconds')

def priority(t,anchor):
    exact=anchor<=t<anchor+timedelta(hours=2)
    return int(not exact),abs((t-anchor).total_seconds())

def usable(row):
    # A retry may mean the Feishu write was deferred after a real observation.
    return row['status'] in ('success','partial') or (row['status'] in ('retry','collected','sample_collected') and bool(row['finished_at']))

def history_samples(db,roster,anchor):
    """Reconstruct pre-settlement history only from traceable, same-day observations."""
    result={}
    for r in db.execute("""select s.account_id,s.id source_row_id,s.run_id,s.captured_at,s.followers,s.source,
        v.status,v.finished_at,exists(select 1 from account_snapshots prior where prior.account_id=s.account_id
          and prior.captured_at<s.captured_at and prior.followers>0) had_positive,
        exists(select 1 from errors e where e.run_id=s.run_id and e.account_id=s.account_id
        and e.scope in ('snapshot','profile','profile/adapter')) failed
        from account_snapshots s join runs v on s.run_id=v.id
        where s.captured_at>=? and s.captured_at<? and s.followers>=0 order by s.id""",observed_day(anchor)):
        aid=r['account_id']
        if aid not in roster or not usable(r) or r['failed'] or not r['source'] or type(r['followers'])!=int:continue
        # A rejected zero cannot become tomorrow's opening balance or hide a later valid retry.
        if not r['followers'] and r['had_positive']:continue
        point=instant(r['captured_at'])
        if point.astimezone(CN).hour<8 or point.astimezone(CN).date()!=anchor.astimezone(CN).date() or point>datetime.now(UTC):continue
        order=priority(point,anchor)+(r['source_row_id'],)
        if aid not in result or result[aid][0]>order:
            result[aid]=(order,dict(r,observed=True,approx=bool(order[0]),observation_id=None))
    return {i:v[1] for i,v in result.items()}

class Source:
    def __init__(self,base):
        self.base=Path(base)
    def receipts(self,start,end,offset=timedelta(0)):
        events=defaultdict(lambda:defaultdict(set))
        sources=defaultdict(list)
        invalid=set()
        for day in [start,end]:
            mask='follower_snapshot_'+day.strftime('%Y%m%d')+'*.json'
            for path in sorted((self.base/'output').glob(mask)):
                if path.is_symlink() or path.stat().st_size>2**21:
                    invalid.add(day);continue
                try:
                    raw=path.read_bytes()
                    obj=json.loads(raw.decode('utf-8-sig'))
                    if instant(obj['anchor'])!=day_start(day)+offset:continue
                    for typ in ['failed','rejected_zero']:
                        for entry in obj.get(typ,[]):
                            if not isinstance(entry,list) or len(entry)<2 or entry[0] not in PLATFORMS:
                                raise ValueError
                            events[day][key(*entry[:2])].add(typ)
                    sources[day].append({'receipt':path.name,'hash':hashlib.sha256(raw).hexdigest(),
                      'failed':len(obj.get('failed',[])),'rejected_zero':len(obj.get('rejected_zero',[]))})
                except (ValueError,TypeError,KeyError,AttributeError,OSError):
                    invalid.add(day)
        return events,sources,invalid
    def view(self,until,kind='day',platform=None,allow=None,light=False,custom=None):
        start,end=custom or periods(until,kind)
        left,right=day_start(start),day_start(end)
        if platform and platform not in PLATFORMS:raise ValueError('平台无效')
        with reader(self.base) as db:
            # The original schedule moved between 08:00 and 09:30. Select a complete pair,
            # validate the original observation even if its same-day capture was delayed.
            offset=timedelta(0)
            if kind in ('day','week','business_week'):
                frozen='day' if kind=='day' else 'week'
                def coverage(delay):
                    return db.execute('select count(*),count(delta) from follower_period_results where kind=? and start_at=? and end_at=?',
                        (frozen,(left+delay).isoformat(timespec='microseconds'),(right+delay).isoformat(timespec='microseconds'))).fetchone()
                late=timedelta(minutes=90)
                normal=coverage(offset);other=coverage(late)
                if other[0] and (not normal[0] or other[1]>normal[1]):
                    offset=late;left+=late;right+=late
            events,receipts,invalid=self.receipts(start,end,offset)
            # Use frozen legacy observations from each boundary independently in a month.
            clocks={start:offset,end:offset}
            if kind=='month':
                for d in (start,end):
                    if db.execute('select count(*) from follower_anchor_choices where anchor_at=?',(day_start(d).isoformat(timespec='microseconds'),)).fetchone()[0]:continue
                    delay=timedelta(minutes=90)
                    if db.execute('select count(*) from follower_anchor_choices where anchor_at=?',((day_start(d)+delay).isoformat(timespec='microseconds'),)).fetchone()[0]:
                        clocks[d]=delay
                        rev,files,broken=self.receipts(d,d,delay)
                        events[d]=rev[d];receipts[d]=list({i['receipt']:i for i in files[d]}.values());invalid.update(broken)
                left+=clocks[start];right+=clocks[end]
            roster={r['account_id']:dict(r) for r in db.execute('select account_id,platform_code as platform,handle,display_name from accounts')
                    if r['platform'] in PLATFORMS and (not platform or platform==r['platform']) and
                    (allow is None or r['account_id'] in allow)}
            unique=Counter(key(a['platform'],a['handle']) for a in roster.values())
            per={}
            if kind in ('day','week','business_week'):
                for r in db.execute("""select * from follower_period_results where kind=?
                   and start_at=? and end_at=?""",('day' if kind=='day' else 'week',left.isoformat(timespec='microseconds'),right.isoformat(timespec='microseconds'))):
                    per[key(r['platform'],r['handle'])]=r
            anchors={}
            # A successful global run never cancels an earlier per-account rejection.
            for r in db.execute("""select a.platform,a.handle,a.anchor_at,a.observation_id,
              o.captured_at,o.followers,o.source,o.source_row_id,o.platform op,o.handle oh,
              s.account_id,s.captured_at stamp,s.followers value,s.source ss,s.run_id,
              v.status,v.finished_at, exists(select 1 from account_snapshots prior where
                prior.account_id=s.account_id and prior.captured_at<s.captured_at and prior.followers>0) had_positive,
              exists(select 1 from errors e where e.run_id=s.run_id and e.account_id=s.account_id
                and e.scope in ('snapshot','profile','profile/adapter')) failed
              from follower_anchor_choices a
              left join follower_observations o on o.observation_id=a.observation_id
              left join account_snapshots s on s.id=o.source_row_id
              left join runs v on v.id=s.run_id
              where a.anchor_at in (?,?)""",(left.isoformat(timespec='microseconds'),right.isoformat(timespec='microseconds'))):
                day=instant(r['anchor_at']).astimezone(CN).date()
                anchors[day,key(r['platform'],r['handle'])]=r
            # Respect every frozen choice. Before the engine existed, and on days
            # with no settled pair, expose a separately marked raw comparison.
            backfill=kind in ("day","week","month","business_week","custom") and not any(r['delta'] is not None for r in per.values())
            samples={day:history_samples(db,roster,edge) for day,edge in ((start,left),(end,right))
                     if backfill or any((day,key(x['platform'],x['handle'])) not in anchors for x in roster.values())}
            # A ledger may begin during the first business month. Show the verifiable
            # subinterval separately and leave the missing opening balance unknown.
            partial={}
            if kind=='month' and not any(d==start for d,k in anchors) and not samples.get(start):
                for x in db.execute('''select s.account_id,s.id source_row_id,s.run_id,s.captured_at,s.followers,s.source,
                      v.status,v.finished_at from account_snapshots s join runs v on s.run_id=v.id
                      where s.captured_at>=? and s.captured_at<? and s.followers>0
                      and not exists(select 1 from errors e where e.run_id=s.run_id and e.account_id=s.account_id and e.scope in ('snapshot','profile','profile/adapter'))
                      order by s.captured_at,s.id''',(left.isoformat(),day_start(end).isoformat())):
                    if x['account_id'] in roster and usable(x) and x['source']:
                        partial.setdefault(x['account_id'],dict(x,observed=True,approx=True,observation_id=None))
            accounts=[]
            for aid,a in roster.items():
                user=key(a['platform'],a['handle']); period=per.get(user)
                notes=[]; pair=[]; reconstructed=False
                # A missing opening observation yesterday never invalidates that day's own
                # closing evidence. Only the individual account's frozen references bind it.
                observed_pair=period is None or period['delta'] is None
                if unique[user]!=1:notes.append('identity_conflict')
                for day,edge in [(start,'start'),(end,'end')]:
                    r=anchors.get((day,user))
                    if not r:
                        real=samples.get(day,{}).get(aid)
                        if real and not (period and period[edge+'_observation_id'] is not None) and (
                            observed_pair and instant(real['captured_at'])>=day_start(day)
                            and (not events[day][user] or not real['followers'])):
                            pair.append(real);reconstructed=True
                            if real['followers']==0:
                                notes.append('rejected_zero' if 'rejected_zero' in events[day][user] else 'unconfirmed_zero')
                            continue
                        notes.append('missing_'+edge);pair.append(None);continue
                    pair.append({k:r[k] for k in ['observation_id','source_row_id','captured_at','followers','source','run_id','status']})
                    value=r['followers']
                    if r['account_id']!=aid or key(r['op'],r['oh'])!=user or r['source']!=r['ss'] or not r['source'] or diff(value,r['value'])!=0 or not r['stamp']:
                        notes.append('source_conflict');continue
                    point=instant(r['captured_at']); plan=day_start(day)+clocks[day]
                    pair[-1]['approx']=bool(priority(point,plan)[0])
                    if instant(r['stamp'])!=point or point.astimezone(CN).date()!=day or point>datetime.now(UTC):
                        notes.append('off_window')
                    if not usable(r) or r['failed']:notes.append('source_failed')
                    if 'rejected_zero' in events[day][user] and value==0:
                        notes.append('rejected_zero')
                    elif value==0 and (r['had_positive'] or day in invalid or not receipts.get(day)):
                        notes.append('unconfirmed_zero')
                    if observed_pair and (period is None or period[edge+'_observation_id'] is None):
                        # A later freeze may post-date a previously pending period.
                        # Expose those raw anchors only as an observed comparison.
                        pair[-1]['observed']=True;reconstructed=True
                    elif period is not None and (r['observation_id']!=period[edge+'_observation_id'] or
                          r['source_row_id']!=period[edge+'_source_row_id'] or r['source']!=period[edge+'_source']
                          or r['captured_at']!=period[edge+'_captured_at'] or value!=period[edge+'_count']):
                        notes.append('period_conflict')
                if not pair[0] and pair[1] and aid in partial and notes==['missing_start'] and not events[start][user]:
                    # Explicit partial flag, so the client can distinguish a subinterval from a complete month.
                    pair[0]=dict(partial[aid],partial=True)
                    notes=[];reconstructed=True
                delta=diff(pair[0]['followers'],pair[1]['followers']) if all(pair) else None
                if period and not reconstructed and delta is not None and (delta!=period['delta'] or period['coverage']!='complete_sampling_window'):
                    notes.append('period_conflict')
                if kind in ('day','week','business_week') and not period and not ((backfill or reconstructed) and all(pair)):notes.append('no_period')
                if notes:delta=None
                accounts.append({**a,'first':pair[0],'last':pair[1],'delta':delta,'flags':list(dict.fromkeys(notes)),
                     'receipts':{str(day):sorted(events[day][user]) for day in [start,end] if events[day][user]}})
            works=self.posts(db,roster,left,right,light,kind=='month')
            if light:return dict(accounts=accounts,works=works,receipt_files=receipts,version='daily',start=left.astimezone(CN).isoformat(),end=right.astimezone(CN).isoformat())
            totals={p:self.aggregate(accounts,works,p) for p in PLATFORMS if not platform or platform==p}
            overall=self.aggregate(accounts,works)
            proof={str(day):receipts.get(day,[]) for day in [start,end]}
            digest=hashlib.sha256(json.dumps([start.isoformat(),end.isoformat(),accounts,works,proof],ensure_ascii=False,sort_keys=True).encode()).hexdigest()[:20]
            return {'source':'四平台历史记录','start':left.astimezone(CN).isoformat(),'end':right.astimezone(CN).isoformat(),
                 'version':digest,'kind':kind,'receipt_files':proof,'receipts_invalid':[str(d) for d in sorted(invalid)],
                 'accounts':accounts,'works':works,'totals':totals,'overall':overall}
    @staticmethod
    def posts(db,roster,left,right,light=False,month=False):
        # Legacy works contain no durable 08:00 choice. Use the first observed
        # value of each sampling window, otherwise nearest on that date. Never infer missing views.
        seen_col='first_seen' if any(row[1]=='first_seen' for row in db.execute('pragma table_info(posts)')) else 'NULL'
        posts={r['post_id']:dict(r) for r in db.execute(f"""select post_id,account_id,platform_post_id,title,published_at,url,{seen_col} known_since from posts order by post_id""") if r['account_id'] in roster}
        samples=defaultdict(dict)
        for side,anchor in enumerate((left,right)):
            best={}
            for r in db.execute("""select s.id,s.post_id,s.run_id,s.captured_at,s.views,v.status,v.finished_at
               from post_snapshots s join runs v on s.run_id=v.id where s.captured_at>=? and s.captured_at<?
               and s.views is not null and s.views>=0 order by s.id""",observed_day(anchor)):
                pid=r['post_id']
                if pid not in posts or not usable(r) or type(r['views'])!=int:continue
                t=instant(r['captured_at'])
                if t.astimezone(CN).hour<8 or t.astimezone(CN).date()!=anchor.astimezone(CN).date() or t>datetime.now(UTC):continue
                order=priority(t,anchor)+(r['id'],)
                if pid not in best or order<best[pid]:
                    best[pid]=order
                    samples[pid][side]=dict(r,approx=bool(order[0]))
        # When the whole ledger began after the opening anchor, compare only
        # two real observations. Never infer zero for a new or missing post.
        if month and samples and not any(0 in pair for pair in samples.values()):
            first=db.execute('select min(captured_at) from post_snapshots').fetchone()[0]
            if first and instant(first)>left:
                for r in db.execute("""select s.id,s.post_id,s.run_id,s.captured_at,s.views,v.status,v.finished_at
                    from post_snapshots s join runs v on s.run_id=v.id where s.captured_at>=? and s.captured_at<?
                    and s.views>=0 order by s.captured_at,s.id""",(left.isoformat(),observed_day(right)[0])):
                    pid=r['post_id']
                    if pid not in samples or 0 in samples[pid] or 1 not in samples[pid] or not usable(r) or type(r['views'])!=int:continue
                    samples[pid][0]=dict(r,approx=True,partial=True)
        rows=[]
        for pid,item in posts.items():
            if light and pid not in samples:continue
            owner=roster[item['account_id']]
            a,b=[samples[pid].get(side) for side in [0,1]]
            try:published=instant(item['published_at'])
            except (TypeError,ValueError):published=None
            close=day_start(right.astimezone(CN).date())
            if published and published>=close:continue
            if not published and not (a or b):
                try:known=instant(item.get('known_since'))
                except (TypeError,ValueError):known=None
                if not known or known>close:continue
            delta=diff(a['views'],b['views']) if a and b else None
            reason='missing_both' if not a and not b else 'missing_start' if not a else 'missing_end' if not b else 'invalid_count' if delta is None else 'counter_reset' if delta<0 else ''
            rows.append({**item,'platform':owner['platform'],'handle':owner['handle'],'first':a,'last':b,
                         'new':bool(published and left<=published<right),'delta':None if reason else delta,
                         'flags':[reason] if reason else []})
        return rows
    @staticmethod
    def aggregate(accounts,works,platform=None):
        scoped=lambda rows:[r for r in rows if not platform or r['platform']==platform]
        group=scoped(accounts); posts=scoped(works)
        eligible=[r for r in group if r['delta'] is not None]
        videos=[r['delta'] for r in posts if r['delta'] is not None]
        fresh=[r for r in eligible if r.get('initial_followers') is not None]
        paired=[r for r in eligible if r.get('initial_followers') is None]
        start=sum(r['first']['followers'] for r in paired) if paired else None
        natural=sum(r['delta'] for r in paired) if paired else None
        increase=sum(r['delta'] for r in eligible) if eligible else None
        def delayed(rows):
            return sum(any((x.get(k) or {}).get('approx') for k in ('first','last')) for x in rows if x['delta'] is not None)
        return {'partial_views':sum(bool((w.get('first') or {}).get('partial')) for w in scoped(works) if w.get('delta') is not None),'partial_month':sum(bool((r.get('first') or {}).get('partial')) for r in eligible),'approx_accounts':delayed(eligible),'approx_posts':delayed(posts),
               'observed_accounts':sum(any((x.get(k) or {}).get('observed') for k in ('first','last')) for x in eligible),
               'historical_accounts':len(group),'comparable_accounts':len(paired),'follower_base':start,
               'counted_accounts':len(eligible),'initial_accounts':len(fresh),'natural_net':natural,
               'initial_growth':sum(x['delta'] for x in fresh),'initial_followers':sum(x['initial_followers'] for x in fresh),
               'net':increase,'growth':natural/start if start else None,
               'rejected_zero':sum('rejected_zero' in r['flags'] for r in group),
               'failure_receipts':sum(any('failed' in events for events in r['receipts'].values()) for r in group),
               'historical_posts':len(posts),'comparable_posts':len(videos),'added_views':sum(videos) if videos else None,
               'account_exclusions':dict(Counter(code for r in group for code in r['flags']))}

