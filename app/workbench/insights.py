"""Member-scoped library totals and read-only, separately identified historic monthly statistics."""
from datetime import datetime,timedelta
from collections import Counter
import json,re,sqlite3
import appdb as a,registry,feed
from matrix import key,reader,instant,CN,usable

def overview(people):
    lookup={key(r['platform'],r['handle']):i for i,r in people.items()}
    for base in (a.DATA/'feishu-readback',a.LOCAL_HISTORY,a.LEGACY):
        if not (base/'data/tiktok_trial.db').is_file():continue
        try:
            with reader(base) as db:
                rows={}
                for text, in db.execute("select fields from sheets where title='矩阵运营·账号总览'"):
                    d=json.loads(text)
                    code=str(d.get('平台','')).casefold()
                    p=registry.CODES.get(code,code)
                    handle=registry.parse_home(p,d.get('主页')) or registry.normalized(d.get('账号'))
                    aid=lookup.get(key(p,handle))
                    if aid:rows[aid]=d if aid not in rows else None
                if rows:return {i:v for i,v in rows.items() if v}
        except (sqlite3.Error,ValueError,TypeError,OSError):continue
    return {}

def archive(people,edge):
    month=edge.strftime('M%Y%m')
    field=str(edge.month)+'月新增粉丝'
    rows=[]
    for aid,d in overview(people).items():
        if d.get('月增粉期次')!=month:continue
        val=str(d.get(field,'')).strip().replace(',','')
        if not re.fullmatch(r'[+-]?\d{1,13}',val):continue
        try:proof=json.loads(d.get('月增粉依据','{}'))
        except (TypeError,ValueError):continue
        if proof.get('period')!=month:continue
        who=people[aid]
        rows.append(dict(account_id=aid,platform=who['platform'],display_name=who['label'],handle=who['handle'],
            owner=who['owner'],profile_url=who['profile_url'],delta=int(val),observed=proof.get('start_at'),
            revised=proof.get('rule')=='operator_override'))
    if rows:
        rows.sort(key=lambda r:(-r['delta'],r['account_id']))
        return dict(month=month,name=field,total=sum(x['delta'] for x in rows),rows=rows)

def enrich(c,result,people):
    if not result.get('end'):return
    begin=instant(result['start']) if result.get('start') else None
    end=instant(result['end'])
    if result['kind']=='month':
        result['archive']=archive(people,end.astimezone(CN))
    overall=result['overall']
    accounts={x['account_id']:x for x in result['accounts']}
    works={(x['account_id'],str(x['platform_post_id'])):x for x in result['works']}
    def end_value(row,field):
        x=row.get('last') or {}
        if row.get('flags') and set(row['flags'])-{'missing_start','no_period','missing_both'}:return None
        v=x.get(field)
        return v if isinstance(v,int) and v>=0 else None
    # Inventory totals use the last verified observation present at close. A previous
    # observation may contribute to stock, never to a change or a daily ranking.
    fans={};plays={}
    def record(dst,k,v,t):
        if type(v)!=int or v<0:return
        try:dt=instant(t)
        except (ValueError,TypeError):return
        if dt>end or k in dst and dt<=dst[k][0]:return
        dst[k]=(dt,v)
    ids={r['legacy']:i for i,r in people.items() if r.get('legacy')}
    stop=end.isoformat(timespec='microseconds')
    if ids and a.has_source() and result['kind']!='latest':
        with reader(feed.source()) as db:
            match={lid:aid for lid,p,h in db.execute('select account_id,platform_code,handle from accounts')
                   if (aid:=ids.get(lid)) and key(p,h)==key(people[aid]['platform'],people[aid]['handle'])}
            for lid,v,t in db.execute("""select s.account_id,s.followers,s.captured_at from account_snapshots s
                join runs j on j.id=s.run_id where s.captured_at<=? and s.followers>0 and (j.status in ('success','partial')
                or (j.status in ('retry','collected','sample_collected') and j.finished_at is not null))
                and not exists(select 1 from errors e where e.run_id=s.run_id and e.account_id=s.account_id and e.scope in ('snapshot','profile','profile/adapter'))""",(stop,)):
                if lid in match:record(fans,match[lid],v,t)
            for lid,pid,v,t in db.execute("""select p.account_id,p.platform_post_id,s.views,s.captured_at
                from post_snapshots s join posts p on s.post_id=p.post_id join runs j on j.id=s.run_id
                where s.captured_at<=? and s.views>=0 and (j.status in ('success','partial')
                or (j.status in ('retry','collected','sample_collected') and j.finished_at is not null))""",(stop,)):
                if lid in match:record(plays,(match[lid],str(pid)),v,t)
    if people and result['kind']!='latest':
        for aid,obj,v,t,title,pub,url in c.execute("""select s.aid,s.object,s.count,s.at,s.title,s.published,s.url from measurements s
             join jobs j on s.job=j.id join receipts r on r.job=s.job and r.aid=s.aid
             where j.id not in (select job from biz_disabled) and s.flag='ok' and j.state in ('done','partial') and r.state in ('done','partial') and s.at<=? order by s.at""",(result['end'],)):
            if aid not in people:continue
            if not obj:record(fans,aid,v,t);continue
            k=(aid,obj)
            if k not in works:
                who=people[aid]
                works[k]=dict(account_id=aid,platform_post_id=obj,platform=who['platform'],handle=who['handle'],
                    title=title,published_at=pub,url=url,first=None,last=None,delta=None,flags=['missing_both'])
                result['works'].append(works[k])
            record(plays,k,v,t)
    f=[];p=[];new=0;prior_f=0;prior_p=0;undated=0;count=0
    for aid,x in accounts.items():
        x['stock']=end_value(x,'followers')
        x['stock_at']=(x.get('last') or {}).get('captured_at')
        if x['stock'] is None and aid in fans:
            x.update(stock=fans[aid][1],stock_at=fans[aid][0].astimezone(CN).isoformat(),prior=True);prior_f+=1
        if x['stock'] is not None:f.append(x['stock'])
    for k,x in works.items():
        try:pub=instant(x.get('published_at'))
        except (ValueError,TypeError):pub=None
        if (pub and pub>=end) or (not pub and not (x.get('first') or x.get('last') or k in plays)):continue
        x['new']=bool(pub and begin and begin<=pub<end)
        if not pub:undated+=1
        count+=1;new+=int(x['new'])
        x['stock']=end_value(x,'views')
        x['stock_at']=(x.get('last') or {}).get('captured_at')
        if x['stock'] is None and k in plays:
            x.update(stock=plays[k][1],stock_at=plays[k][0].astimezone(CN).isoformat(),prior=True);prior_p+=1
        if x['stock'] is not None:p.append(x['stock'])
    overall.update(accounts_total=len(people),fans_total=sum(f) if f else None,fan_coverage=len(f),prior_fans=prior_f,
        views_total=sum(p) if p else None,view_coverage=len(p),prior_plays=prior_p,works_total=count,undated=undated,
        published_total=new if begin else None)
