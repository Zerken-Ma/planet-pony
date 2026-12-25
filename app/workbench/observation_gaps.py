"""Explain missing readings independently of ranking and summary calculations."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from matrix import CN, instant, day_start, key
from metrics import valid
from publication import when

LABELS=dict(missing_start='缺期初记录',missing_end='缺期末记录',missing_both='两端都缺记录',
 invalid_count='数值无效',period_conflict='结算记录冲突',counter_reset='播放回退，待核验',source_failed='来源采集失败',
 no_period='无有效结算',source_conflict='来源不一致',rejected_zero='异常归零已拦截',unconfirmed_zero='零值未确认',
 off_window='不在采样日期内',identity_conflict='账号冲突',future_post='期末后发布',undated='缺发布时间',
 aged='期末已超过30天',invalid_post='确认失效',no_close='缺有效期末播放',not_live='尚未发布',late='采样延迟')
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
