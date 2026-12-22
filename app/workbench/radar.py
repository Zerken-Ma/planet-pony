"""Local analytics for recent samples. Official YouTube observations stay per channel."""
import hashlib, importlib, json, math, re, sqlite3, threading, time, unicodedata
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import appdb as a
from matrix import key, reader, instant, CN
import registry
from adapters.base import iso

DEFAULTS=dict(retry=True,observe=False,early=False,watch=False,search=False,workers=2,rps=3,
              retries=10,price=None,budget=None,guard=None)
FEE_TYPES=('重抓','时点','对标','搜索')
def schema(c):
    for stmt in (
        """CREATE TABLE IF NOT EXISTS radar_samples(aid INTEGER,object TEXT,at TEXT,views INTEGER,
        likes INTEGER,comments INTEGER,shares INTEGER,saves INTEGER,duration REAL,kind TEXT,job INTEGER,
        PRIMARY KEY(aid,object,at,kind))""",
        """CREATE TABLE IF NOT EXISTS radar_posts(platform TEXT,object TEXT,at TEXT,body TEXT,
        PRIMARY KEY(platform,object,at))""",
        """CREATE TABLE IF NOT EXISTS radar_yt(scope INTEGER,channel TEXT,at TEXT,kind TEXT,object TEXT,body TEXT,
        PRIMARY KEY(scope,channel,kind,object,at))""",
        """CREATE TABLE IF NOT EXISTS radar_watch(id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT,
        handle TEXT COLLATE NOCASE,subject TEXT,region TEXT,enabled INTEGER,UNIQUE(platform,handle))""",
        """CREATE TABLE IF NOT EXISTS radar_calls(id INTEGER PRIMARY KEY,at TEXT,task TEXT,platform TEXT,
        aid INTEGER,principal TEXT,label TEXT,path TEXT,elapsed INTEGER,status TEXT,estimate REAL,actual REAL,
        ticket TEXT UNIQUE)""",
        """CREATE TABLE IF NOT EXISTS radar_once(token TEXT PRIMARY KEY,at TEXT,result TEXT)""",
        "CREATE INDEX IF NOT EXISTS rc_date ON radar_calls(at)",
        "CREATE INDEX IF NOT EXISTS rp_date ON radar_posts(at)",
    ): c.execute(stmt)
    if not a.get(c,'radar.since'): a.setval(c,'radar.since',a.stamp())
    _expire_yt(c)

def _expire_yt(c):
    limit=(datetime.now(CN)-timedelta(days=30)).isoformat()
    c.execute("delete from radar_yt where at<=?",(limit,))

def settings(c):
    return {**DEFAULTS,**a.get(c,'radar.plan',{})}

def valid(n):
    if isinstance(n,str) and re.fullmatch('[0-9]{1,16}',n):n=int(n)
    return n if type(n) is int and 0<=n<2**53 else None

def duration(x):
    return x if type(x) in (int,float) and 0<x<86400 else None

def normal(c,job,aid,samples):
    for obj,at,item in samples:
        row=[valid(item.get(k)) for k in ('views','likes','comments_count','shares','saves')]
        c.execute("insert or ignore into radar_samples values(?,?,?,?,?,?,?,?,?,'normal',?)",
                  (aid,obj,at,*row,duration(item.get('duration_seconds')),job))

def reserve(task,platform,label,path,person=None):
    """Charge protection is checked inside a write transaction, including in-flight requests."""
    person=person or {}
    with a.connection(True) as c:
        plan=settings(c)
        if person:
            live=c.execute("""select g.principal from roster r join registrations g on r.id=g.aid
                where r.id=? and r.platform=? and r.handle=? and not r.archived""",
                (person['id'],platform,person['handle'])).fetchone()
            if not live or a.registry.paused(c,person['id']):raise ValueError('登记已变化或已暂停，已跳过。')
            person={**person,'owner':live[0]}
        if task in FEE_TYPES:
            required=dict(zip(FEE_TYPES,('retry','observe','watch','search')))[task]
            if task=='时点' and label.split(' ')[0] in ('1h','6h'):
                required='early'
                if not a.get(c,'business.focus.'+str(person['id']),False):raise ValueError('已关闭该账号早期观察。')
            if not plan[required]:raise ValueError('管理员未启用这项查询。')
            # The account queue limits retries by round. One page may require many detail requests.
            if task=='重抓' and not (person and label.startswith('ARK-')) and c.execute("select count(*) from radar_calls where at>=? and task='重抓'",
                    (a.stamp()[:10],)).fetchone()[0]>=plan['retries']:
                raise ValueError('已达到当日异常重抓保护值。')
            if plan['guard'] is not None:
                spent=c.execute("""select sum(coalesce(actual,estimate,0)) from radar_calls
                   where at>=? and task in ('重抓','时点','对标','搜索')""",(a.stamp()[:10],)).fetchone()[0] or 0
                if not plan['price'] or spent+plan['price']>plan['guard']:
                    raise ValueError('已触发高成本任务保护，请核对费用设置。')
        return c.execute("""insert into radar_calls(at,task,platform,aid,principal,label,path,status,estimate)
        values(?,?,?,?,?,?,?,'未确认',?)""",(a.stamp(),task,platform,person.get('id'),person.get('owner',''),
        label[:130],path[:125],plan['price'])).lastrowid

def finish(id_,start,status):
    with a.connection(True) as c:
        c.execute("update radar_calls set elapsed=?,status=? where id=?",
            (round((time.monotonic()-start)*1000),status,id_))

def records(value):
    if isinstance(value,list):
        for item in value:yield from records(item)
    elif isinstance(value,dict):
        yield value
        for item in value.values():yield from records(item)

def clean(s,n=250):
    t=unicodedata.normalize('NFKC',str(s or '')).strip()
    if re.search(r'(?i)sk-[a-z0-9_-]{8}|bearer |access_token|api.?key|https?://|[\x00-\x08\x0e-\x1f]',t):return ''
    return ' '.join(t.split())[:n]

def point_route(p,obj,url):
    if p=='instagram':
        parts=registry.parts(p,url)
        if len(parts)==2 and parts[0] in ('p','reels','reel') and re.fullmatch(r'[\w-]{1,48}',parts[1],re.ASCII):
            return 'instagram/v3/get_post_info_by_code',{'code':parts[1]}
    if p=='youtube' and re.fullmatch('[A-Za-z0-9_-]{11}',obj):
        return 'videos',dict(id=obj)
    if re.fullmatch('[0-9]{1,28}',obj):
        if p=='tiktok':return 'tiktok/app/v3/fetch_one_video_v2',{'aweme_id':obj}
        if p=='x':return 'twitter/web/fetch_tweet_detail',{'tweet_id':obj}

def parse_point(doc,p,obj,params):
    for row in records(doc.get('data')):
        if not (any(str(row.get(k))==obj for k in ('id','pk','id_str','rest_id','tweet_id','video_id','videoId','aweme_id'))
                or p=='instagram' and params['code'] in (row.get('code'),row.get('shortcode'))):
            continue
        sources=[row]+[row[k] for k in ('statistics','stats','legacy') if isinstance(row.get(k),dict)]
        def get(*fields):
            for s in sources:
                for f in fields:
                    v=s.get(f)
                    n=valid(v.get('count') if isinstance(v,dict) else v)
                    if n is not None:return n
        v=get('views','view_count','viewCount','play_count','playCount','video_view_count','video_play_count')
        if v is not None:
            return (v,get('likes','favorite_count','digg_count','diggCount','like_count','likeCount','edge_liked_by'),
                     get('comments_count','reply_count','comment_count','commentCount','edge_media_to_comment'),
                     get('shares','retweet_count','share_count','shareCount'),get('saves','collect_count','collectCount','bookmark_count'))
    raise ValueError('单条结果缺少对应作品或有效播放数。')

def epoch(v):
    try:return instant(v).timestamp()
    except (ValueError,TypeError,OverflowError,OSError):return None

def samples(persons,t):
    """Merge both collectors. Keep only real observations and registered, verified identities."""
    by_id={x['id']:x for x in persons if x['platform']!='youtube'}
    old={x['legacy']:x for x in by_id.values() if x.get('legacy')}
    info={}
    def add(i,pid,title,url,pub,at,v,kind='normal'):
        tick=epoch(at)
        if i not in by_id or tick is None or tick>t.timestamp() or not pid:return
        rec=info.setdefault((i,str(pid)),dict(person=by_id[i],title='',url='',pub=None,points={},checks=set()))
        rec['title']=title or rec['title'];rec['url']=url or rec['url']
        if pub:rec['pub']=epoch(pub) or rec['pub']
        if valid(v) is None:return
        if kind=='normal':rec['points'][tick]=v
        if kind!='retry':rec['checks'].add(tick)
    if old and a.has_source():
        with reader(a.feed.source()) as c:
            for r in c.execute("""select p.account_id,a.platform_code,a.handle,p.platform_post_id,p.title,p.url,
                 p.published_at,s.captured_at,s.views from posts p join accounts a using(account_id)
                 join post_snapshots s using(post_id) join runs j on s.run_id=j.id
                 where s.views>=0 and (j.status in ('success','partial') or
                   (j.status in ('retry','collected','sample_collected') and j.finished_at is not null))
                 and s.captured_at>=? order by s.captured_at""",((t-timedelta(days=31)).date().isoformat(),)):
                who=old.get(r[0])
                if who and key(r[1],r[2])==key(who['platform'],who['handle']):add(who['id'],*r[3:])
    with a.connection() as c:
        start=(t-timedelta(days=31)).date().isoformat()
        for r in c.execute("""select m.aid,m.object,m.title,m.url,m.published,m.at,m.count from measurements m
         join jobs j on j.id=m.job join receipts r on r.job=m.job and r.aid=m.aid
         where m.object<>'' and j.state in ('done','partial') and r.state in ('done','partial')
         and m.flag='ok' and m.job not in (select job from biz_disabled) and m.at>=? order by m.at""",(start,)):add(*r)
        for r in c.execute("select aid,object,at,views,kind from radar_samples where kind<>'normal' and at>=?",(start,)):
            if (r[0],r[1]) in info:add(*r[:2],'','','',*r[2:])
        for person in persons:
            if person['platform']!='youtube':continue
            import yt_channels
            aid=person['id']
            current=yt_channels.latest(c,aid)
            if not current:continue
            by_id[aid]=dict(person,channel_id=current['channel_id'])
            for sample in (yt_channels.latest(c,aid,previous=True),current):
                if not sample or sample['channel_id']!=current['channel_id']:continue
                for v in sample['items']:
                    add(aid,v['platform_post_id'],v.get('title'),'',v.get('published_at'),sample['at'],v.get('views'))
    return info

def pending(data,t,since,plan):
    now=t.timestamp()
    for (aid,obj),v in data.items():
        p=v['person']['platform'];route=point_route(p,obj,v['url'])
        if not route:continue
        ticks=sorted(v['points'])
        if plan['retry'] and len(ticks)>=2 and ticks[-1]>since and now-ticks[-1]<86400:
            if v['points'][ticks[-1]]<v['points'][ticks[-2]]:
                yield ('retry',aid,obj,v,route,'retry/'+str(aid)+'/'+obj+'/'+datetime.fromtimestamp(ticks[-1],CN).date().isoformat())
                continue
        if v['pub'] is not None:
            targets=[('24h',24,10800),('7d',168,10800)] if plan['observe'] else []
            if plan.get('early') and v['person'].get('focus'):targets.extend([('1h',1,900),('6h',6,3600)])
            for kind,h,slack in targets:
                due=v['pub']+h*3600
                if due<=now<due+slack and not any(abs(x-due)<=slack for x in v['checks']):
                    yield (kind,aid,obj,v,route,kind+'/'+str(aid)+'/'+obj)

def claim(token):
    with a.connection(True) as c:
        return bool(c.execute("insert or ignore into radar_once values(?,?,'已预留')",(token,a.stamp())).rowcount)
def marked(token,msg):
    with a.connection(True) as c:c.execute("update radar_once set result=? where token=?",(msg,token))

def _yt_check(c,who,kind):
    import yt_channels
    aid=who['id']
    plan=settings(c)
    required='retry' if kind=='retry' else 'early' if kind in ('1h','6h') else 'observe'
    if not plan[required] or required=='early' and not a.get(c,'business.focus.'+str(aid),False):
        raise ValueError()
    person=next((r for r in registry.active(c,watch=True) if r['id']==aid),None)
    if not person or any(person.get(k)!=who.get(k) for k in ('platform','handle','public_handle','pause_epoch')):
        raise ValueError()
    if (yt_channels.latest(c,aid) or {}).get('channel_id')!=who.get('channel_id'):raise ValueError()

def _yt_point(client,who,obj,kind):
    from adapters.youtube import video_details
    with a.connection() as c:_yt_check(c,who,kind)
    channel=who['channel_id']
    video=video_details(client,[obj],channel).get(obj)
    if not video or video.get('views') is None:raise ValueError()
    with a.connection(True) as c:
        _yt_check(c,who,kind)
        c.execute("insert or replace into radar_yt values(?,?,?,?,?,?)",
                  (who['id'],channel,a.stamp(),kind,obj,a.pack(video)))

def point(cfg,item):
    import ingest
    kind,i,obj,rec,route,token=item
    if not claim(token):return
    who=rec['person']
    if kind!='retry':
        diff=time.time()-rec['pub']-{'1h':1,'6h':6,'24h':24,'7d':168}[kind]*3600
        if not 0<=diff<{'1h':900,'6h':3600}.get(kind,10800):
            marked(token,'已超出采样时间')
            return
    try:
        client=ingest.Client(cfg,1,lambda:None)
        with a.connection() as c:client.rps=settings(c)['rps']
        client.context=('重抓' if kind=='retry' else '时点',who['platform'],kind+' · '+obj,who)
        if who['platform']=='youtube':
            _yt_point(client,who,obj,kind)
            marked(token,'YouTube 官方复核完成')
            return
        doc=client.get('/api/v1/'+route[0],route[1])
        at=a.stamp()
        values=parse_point(doc,who['platform'],obj,route[1])
        with a.connection(True) as c:
            c.execute("insert or ignore into radar_samples values(?,?,?,?,?,?,?,?,NULL,?,NULL)",(i,obj,at,*values,kind))
        marked(token,'重抓完成，待核验' if kind=='retry' else '已实采')
    except Exception as e:
        marked(token,ingest.note(e) if not isinstance(e,ValueError) else
               '登记或设置变化，或官方未返回有效播放数' if who['platform']=='youtube' else '未取得有效结果或触发费用保护')


def save_posts(items,at):
    with a.connection(True) as c:
        for item in items:
            p=item.pop('platform');obj=item.pop('object')
            item['tags']=list(dict.fromkeys(re.findall(r'#([\w]{2,60})',item['title'])))[:16]
            c.execute('insert or replace into radar_posts values(?,?,?,?)',(p,obj,at,a.pack(item)))

def monitor(cfg,row):
    import ingest
    p=row['platform'];handle=row['handle']
    k='watch/%s/%s'%(row['id'],a.today())
    if not claim(k):return
    try:
        client=ingest.Client(cfg,6,lambda:None)
        with a.connection() as c:client.rps=settings(c)['rps']
        client.context=('对标',p,'@'+handle,None)
        adapter=importlib.import_module('adapters.'+p).PlatformAdapter(client,handle)
        adapter.fill_details=False
        profile=adapter.fetch_profile()
        source=next(adapter.iter_posts(profile),([],None))[0]
        if p=='youtube':
            # Negative scope IDs refer only to manual watch-list entries.
            with a.connection(True) as c:
                if not settings(c)['watch'] or not c.execute(
                     "select 1 from radar_watch where enabled=1 and id=? and platform='youtube' and handle=?",
                     (row['id'],handle)).fetchone():raise ValueError()
                scope=-row['id']
                c.execute("delete from radar_yt where scope=?",(scope,))
                payload=dict(followers=profile.get('followers'),items=source)
                c.execute("insert into radar_yt values(?,?,?,'watch','',?)",
                          (scope,profile['channel_id'],a.stamp(),a.pack(payload)))
            marked(k,'YouTube 首批 · %d 条'%len(source))
            return
        items=[]
        for s in source[:50]:
            obj=str(s.get('platform_post_id',''))
            url=registry.work(p,handle,obj,s.get('url'))
            if not obj or not url:continue
            items.append(dict(platform=p,object=obj,url=url,title=clean(s.get('title')),author=handle,
               followers=valid(profile.get('followers')),views=valid(s.get('views')),likes=valid(s.get('likes')),
               comments=valid(s.get('comments_count')),shares=valid(s.get('shares')),saves=valid(s.get('saves')),
               published=iso(s.get('published_at')),subject=row['subject'],region=row['region'],
               source='对标账号',reason='本次取公开作品首批，授权待核对'))
        save_posts(items,a.stamp())
        marked(k,'已取得 %d 条'%len(items))
    except Exception as e:marked(k,ingest.note(e))

def douyin(cfg,term):
    import ingest
    prefix='query/'+hashlib.sha256(term.casefold().encode()).hexdigest()+'/'
    token=prefix+str(time.time_ns())
    with a.connection(True) as c:
        cutoff=(datetime.now(CN)-timedelta(minutes=10)).isoformat(timespec='seconds')
        if c.execute('select 1 from radar_once where token like ? and at>=?',(prefix+'%',cutoff)).fetchone():
            raise ValueError('10 分钟内已申请过该词，请先查看已有结果。')
        c.execute("insert into radar_once values(?,?,'已预留')",(token,a.stamp()))
    try:
        client=ingest.Client(cfg,1,lambda:None)
        with a.connection() as c:client.rps=settings(c)['rps']
        client.context=('搜索','douyin','候选素材',None)
        resp=client.fetch('/api/v1/douyin/search/fetch_video_search_v2',
              dict(keyword=term,cursor=0,sort_type='0',publish_time='0',filter_duration='0',content_type='0',search_id='',backtrace=''),True)
        items={}
        for s in records(resp.get('data')):
            obj=str(s.get('aweme_id',''))
            if not re.fullmatch('[0-9]{1,28}',obj) or not isinstance(s.get('statistics'),dict):continue
            stat=s['statistics'];author=s.get('author') or {}
            items[obj]=dict(platform='douyin',object=obj,url='https://www.douyin.com/video/'+obj,title=clean(s.get('desc')),
                   author=clean(author.get('nickname'),60),published=iso(s.get('create_time')),views=valid(stat.get('play_count')),
                   likes=valid(stat.get('digg_count')),shares=valid(stat.get('share_count')),saves=valid(stat.get('collect_count')),
                   comments=valid(stat.get('comment_count')),subject='',source='抖音搜索',region='CN',
                   reason='搜索匹配 · '+term,search=term)
            if len(items)==40:break
        save_posts(list(items.values()),a.stamp())
        marked(token,'已取得 %d 条'%len(items))
        return len(items)
    except Exception as exc:
        msg=str(exc) if isinstance(exc,ValueError) and '保护' in str(exc) else ingest.note(exc)
        marked(token,msg)
        raise ValueError(msg) from None

def tick():
    import hotboard,syncdesk,yt_official
    if not syncdesk.collector():return
    with a.connection(True) as c:
        _expire_yt(c)
    with a.connection() as c:
        plan=settings(c);since=epoch(a.get(c,'radar.since')) or time.time()
        who=a.roster(c,dict(role='owner',id=1),watch=True)
        if plan['early']:
            for x in who:x['focus']=a.get(c,'business.focus.'+str(x['id']),False)
        watch=a.query(c,'select * from radar_watch where enabled=1')
    if not (plan['retry'] or plan['early'] or plan['observe'] or plan['watch']):return
    cfg=hotboard.config()
    yt=yt_official.ready()
    def ready(row):return yt if row['platform']=='youtube' else bool(cfg)
    who=[r for r in who if ready(r)]
    t=datetime.now(CN)
    if plan['retry'] or plan['early'] or plan['observe']:
        for item in pending(samples(who,t) if who else {},t,since,plan):
            point(cfg,item)
    if plan['watch'] and t.hour>=8:
        for row in watch:
            if not ready(row):continue
            if any(key(r['platform'],r['handle'])==key(row['platform'],row['handle']) for r in who):continue
            with a.connection() as c:
                if not c.execute('select 1 from radar_watch where enabled=1 and id=?',(row['id'],)).fetchone():continue
            monitor(cfg,row)
    missing=[name for name,value in [('TikHub',cfg),('YouTube 官方接口',yt)] if not value]
    with a.connection(True) as c:a.setval(c,'radar.last',dict(at=a.stamp(),state='已检查'+(' · 未配置 '+'、'.join(missing) if missing else '')))
def worker():
    while True:
        try:tick()
        except Exception:
            try:
                with a.connection(True) as c:a.setval(c,'radar.last',dict(at=a.stamp(),state='检查中断，请核对数据源'))
            except sqlite3.Error:pass
        time.sleep(300)

def own_rows(who,t):
    """Never return raw comments. Only aggregate hashtag/term counts from permitted works."""
    old={r['legacy']:r for r in who if r.get('legacy')}
    live={r['id']:r for r in who}
    start=t-timedelta(hours=72)
    after=start.astimezone(timezone.utc).isoformat()
    rows={};comments=[];history=defaultdict(dict)
    def include(r,obj,title,url,pub,v,l,n,s,b,at):
        if not start.timestamp()<=(epoch(pub) or 0)<=t.timestamp():return
        url=registry.work(r['platform'],r['handle'],obj,url)
        ident=r['platform'],obj
        tick=epoch(at)
        if not tick or tick>t.timestamp():return
        if valid(v) is not None:history[ident][tick]=v
        if ident in rows and (epoch(rows[ident]['at']) or 0)>=tick:return
        rows[ident]=dict(platform=r['platform'],object=obj,url=url,title=clean(title),author=r['handle'],
          views=valid(v),likes=valid(l),comments=valid(n),shares=valid(s),saves=valid(b),at=at,
          published=pub,subject=r['subject'] or '',region='',source='自有新作',reason='已登记账号')
    if old and a.has_source():
        with reader(a.feed.source()) as db:
            for v in db.execute("""select p.account_id,a.platform_code,a.handle,p.platform_post_id,p.title,p.url,
                 p.published_at,p.views,p.likes,p.comments_count,p.shares,p.saves,p.updated_at
                 from posts p join accounts a using(account_id) where p.published_at>=?""",(after,)):
                r=old.get(v[0])
                if r and key(v[1],v[2])==key(r['platform'],r['handle']):include(r,*v[3:-1],v[-1] or v[6])
            if db.execute("select 1 from sqlite_master where type='table' and name='comments'").fetchone():
                for v in db.execute("""select p.account_id,a.platform_code,a.handle,p.platform_post_id,s.text,s.created_at
                  from comments s join posts p using(post_id) join accounts a using(account_id)
                  where s.created_at>=? order by s.created_at desc limit 10000""",(after,)):
                    r=old.get(v[0])
                    if r and key(v[1],v[2])==key(r['platform'],r['handle']) and (r['platform'],v[3]) in rows:
                        comments.append((r['platform'],v[3],clean(v[4]),v[5]))
    with a.connection() as c:
        for v in c.execute("""select m.aid,m.object,m.title,m.url,m.published,m.count,s.likes,s.comments,s.shares,s.saves,m.at
          from measurements m join jobs j on j.id=m.job left join radar_samples s on s.aid=m.aid and s.object=m.object
          and s.job=m.job and s.kind='normal' where m.published>=? and m.flag='ok' and j.state in ('done','partial')
          and m.job not in (select job from biz_disabled)""",(after[:10],)):
            if v[0] in live:include(live[v[0]],*v[1:])
    for ident,obs in history.items():
        if len(obs)>1:
            change=obs[max(obs)]-obs[min(obs)]
            if change>=0:rows[ident]['growth']=change
    return list(rows.values()),comments

def tokenize(txt):
    words=re.findall(r'#[\w]{2,50}|[a-zA-Z][\w-]{2,35}|[\u3400-\u9fff]{2,36}',txt)
    for w in words:
        w=w.strip('#').casefold()
        if w in {'the','and','for','are','with','your','this','from','that','fyp','you','was','has','https','www','com'}:continue
        if len(w)>6 and re.fullmatch(r'[\u3400-\u9fff]+',w):
            yield from (w[i:i+2] for i in range(len(w)-1))
        else:yield w

def is_video(post):
    # Use only direct video paths. A status, image gallery or search page is not proof of video.
    pattern={
        'instagram':r'www\.instagram\.com/reels?/[A-Za-z0-9_-]{1,48}/',
        'youtube':r'www\.youtube\.com/(?:watch\?v=|shorts/)[A-Za-z0-9_-]{11}',
        'tiktok':r'www\.tiktok\.com/@[\w.·-]{1,100}/video/[0-9]{1,28}',
    }.get(post.get('platform'))
    return bool(pattern and re.fullmatch('https://'+pattern,post.get('url') or ''))

def topic_scores(inputs,posts,t,synonyms):
    target=t.timestamp()
    groups={}
    def priority(i):
        post=posts[i]
        return tuple(post.get(k) if post.get(k) is not None else -1 for k in ('views','interactions','likes'))+(epoch(post.get('at')) or 0,-i)
    for text,at,src,index in inputs:
        tick=epoch(at)
        if not tick or not 0<=target-tick<259200:continue
        for token in tokenize(text):
            word=synonyms.get(token,token)
            slot=groups.setdefault(word,dict(word=word,count=0,now=0,prev=0,refs=set(),sources=set()))
            slot['sources'].add(src)
            slot['count']+=1
            if index is not None:
                slot['refs'].add(index)
                if src.endswith(' · 标题') and is_video(posts[index]):
                    if 'example' not in slot or priority(index)>priority(slot['example']):
                        slot['example']=index
            if target-tick<86400:slot['now']+=1
            elif target-tick<172800:slot['prev']+=1
    for slot in groups.values():
        slot['refs']=sorted(slot['refs']);slot['sources']=sorted(slot['sources'])
        linked=[posts[i] for i in slot['refs']]
        for metric in ['views','interactions']:
            values=[x[metric] for x in linked if x.get(metric)!=None]
            slot[metric]=sum(values) if values else None
        slot['rise']=slot['now']-slot['prev']
        slot['raw']=[slot['count'],len(linked),slot['views'],slot['interactions'],max(0,slot['rise'])]
    # Normalize each feature in this exact cohort. Unknown metrics stay null.
    maxima=[max((math.log1p(s['raw'][j] or 0) for s in groups.values()),default=0) or 1 for j in range(5)]
    for slot in groups.values():
        slot['score']=round(sum(w*math.log1p(x)/m for w,x,m in zip([30,25,15,10,20],slot.pop('raw'),maxima) if x is not None),1)
    return sorted(groups.values(),key=lambda x:(-x['score'],-x['rise'],x['word']))[:200]

def summary(u,d,who):
    import hotboard
    t=datetime.now(CN);start=t-timedelta(hours=72)
    terms=[];synonyms={'dance':'舞蹈','dancing':'舞蹈','food':'美食','travel':'旅行','pets':'宠物'}
    posts,comments=own_rows([person for person in who if person['platform']!='youtube'],t)
    with a.connection() as c:
        for word,alias in a.get(c,'business.aliases',{}).items():
            synonyms[word.casefold()]=synonyms.get(alias,alias)
    p=d.get('platform');subject=d.get('subject');region=d.get('region')
    for g in hotboard.status()['groups']:
        if g['code']=='youtube':continue
        if p and p!=g['code'] or subject or region and region!=g.get('region'):continue
        for row in g['rows']:
            cn=row.get('zh') or ''
            word=row['text'];base=word.lstrip('#').casefold()
            if cn and len(cn)<25:synonyms[base]=cn
            event=datetime.fromtimestamp(row['time'],CN).isoformat()
            terms.append(dict(word=word,zh=cn,source=g['source'],url=row['url'],at=event,platform=g['code']))
    with a.connection() as c:
        history={};latest={}
        for row in c.execute('select * from radar_posts where at>=? order by at',(start.isoformat(),)):
            if row['platform']=='youtube':continue
            token=row['platform'],row['object']
            item=json.loads(row['body'])
            first=history.get(token)
            v=item.get('views')
            if item.get('views')!=None:history.setdefault(token,item['views'])
            item.update(platform=token[0],object=token[1],at=row['at'],
                        growth=v-first if v!=None and first!=None and v>=first else None)
            latest[token]=item
        posts.extend(latest.values())
    # Show only aggregate use counts for visible metadata, and the viewer's own authorization.
    import creative
    library=defaultdict(list)
    with a.connection() as c:
        entries=creative.visible(c,u['id']) if c.execute("select 1 from sqlite_master where name='creative_assets'").fetchone() else a.get(c,'creative.team',[])
    for row in entries:
        if row.get('url'):library[row['url']].append(row)
    selected=[];inputs=[];lookup={}
    for item in posts:
        if not re.fullmatch(r'https://(?:www\.(?:instagram|youtube|tiktok|douyin)\.com|x\.com)/[^\s]+',item.get('url') or ''):item['url']=''
        if (p and p!=item['platform'] or subject and subject!=item['subject'] or region and region!=item['region']):continue
        tok=item['platform'],item['object']
        if tok in lookup:continue
        for name in ['views','likes','comments','shares','saves','followers']:
            item[name]=valid(item.get(name))
        try:links=library.get(creative.link(item['url']),[])
        except ValueError:links=[]
        item['assetCount']=len(links)
        item['assetUses']=sum(link.get('uses',0) for link in links)
        item['ownLicense']=any(link.get('own') and link.get('authorized') for link in links)
        item['tags']=item.get('tags') or list(dict.fromkeys(re.findall(r'#([\w]{2,60})',item['title'])))[:16]
        item['interactions']=item['likes']+item['comments'] if item.get('likes')!=None and item.get('comments')!=None else None
        item['matches']=[r['label'] or r['handle'] for r in who if r.get('subject') and (r['subject']==item['subject'] or
                         r['subject'] in item['title'] or r['subject']==item.get('search'))][:4]
        i=len(selected);lookup[tok]=i;selected.append(item)
        inputs.append((item['title'],item.get('published') or item['at'],item['platform']+' · 标题',i))
    for plat,obj,txt,at in comments:
        if (plat,obj) in lookup:inputs.append((txt,at,plat+' · 评论',lookup[plat,obj]))
    inputs.extend((x['word'],x['at'],x['platform']+' · 热榜',None) for x in terms if 'watch?v=' not in x['url'])
    return dict(posts=selected,terms=terms,topics=topic_scores(inputs,selected,t,synonyms),at=t.isoformat(),
          start=start.isoformat(),subjects=sorted(set(x['subject'] for x in posts if x['subject'])),
          regions=sorted(set(x['region'] for x in posts if x['region'])),sample=len(inputs))


def amount(v):
    if v in ('',None):return
    try:n=float(v)
    except (ValueError,TypeError):raise ValueError('费用请填写美元金额。') from None
    if not 0<=n<=1000000:raise ValueError('费用超出范围。')
    return round(n,8)

def save_settings(c,d):
    plan={}
    for k in ('retry','watch','observe','early','search'):plan[k]=d.get(k) is True
    for k in ('guard','budget','price'):plan[k]=amount(d.get(k))
    for k,hi in [('retries',1000),('workers',4),('rps',8)]:
        v=d.get(k)
        if type(v)!=int or not 1<=v<=hi:raise ValueError('请核对并发、频率与重抓上限。')
        plan[k]=v
    if plan['guard'] is not None and not plan['price']:raise ValueError('启用费用保护前，请填写估算单价。')
    if not settings(c)['retry'] and plan['retry']:a.setval(c,'radar.since',a.stamp())
    a.setval(c,'radar.plan',plan)

def cost_table(c,d):
    days=d.get('days',30)
    if days not in (1,7,30,90):raise ValueError('请选择费用统计范围。')
    start=(datetime.now(CN).date()-timedelta(days=days-1)).isoformat()
    data=a.query(c,"""select id,at,task,platform,aid,principal,label,path,status,elapsed,estimate,actual
        from radar_calls where at>=? order by id desc""",(start,))
    plan=settings(c)
    grouped=defaultdict(list)
    for row in data:
        grouped[(row['task'],row['platform'],row['aid'],row['principal'],row['label'])].append(row)
    metrics=[]
    for (task,p,i,owner,label),items in grouped.items():
        elapsed=sum(x['elapsed'] or 0 for x in items)
        known=[x['actual'] for x in items if x['actual'] is not None]
        calc=[x['estimate'] for x in items if x['actual'] is None and x['estimate'] is not None]
        metrics.append(dict(task=task,platform=p,aid=i,owner=owner,label=label,count=len(items),
                elapsed=elapsed,ok=sum(x['status']=='成功' for x in items),status=items[0]['status'],
                actual=round(sum(known),6) if known else None,estimate=round(sum(calc),6) if calc else None,
                unknown=len(items)-len(known)-len(calc)))
    budget=c.execute("select sum(coalesce(actual,estimate)) from radar_calls where at>=?",(a.stamp()[:7],)).fetchone()[0]
    own={v['id']:v for v in a.roster(c,dict(role='owner',id=1))}
    for x in metrics:x['account']=own.get(x['aid'],{}).get('handle') or ('#'+str(x['aid']) if x['aid'] else '')
    external=[]
    if a.has_source():
        try:
            with reader(a.feed.source()) as db:
                external=[dict(r) for r in db.execute("""select date(started_at,'+8 hours') day,sum(api_calls) calls,
                 count(*) runs from runs where date(started_at,'+8 hours')>=? group by 1 order by 1 desc""",(start,))]
        except sqlite3.Error:pass
    return dict(plan=plan,metrics=metrics,calls=data[:150],external=external,days=days,
         month=budget,notice=budget is not None and plan['budget'] is not None and budget>=plan['budget'],
         last=a.get(c,'radar.last'),events=a.query(c,'select token,at,result from radar_once order by at desc limit 25'))

def yt_panel(c,people,watch,selection):
    """Read a single verified channel. Never mix official metrics into the topic corpus."""
    import yt_channels
    recent=(datetime.now(CN)-timedelta(days=30)).isoformat()
    accounts={x['id']:x['handle'] for x in people if x['platform']=='youtube'}
    accounts.update({-r['id']:r['handle'] for r in watch if r['platform']=='youtube'})
    choices=[]
    for x in c.execute("select scope,channel,max(at) as last from radar_yt where at>? group by scope,channel order by last desc",(recent,)):
        scope=x['scope']
        if scope not in accounts:continue
        if scope>0 and (yt_channels.latest(c,scope) or {}).get('channel_id')!=x['channel']:continue
        choices.append(dict(id=scope,channel=x['channel'],handle=accounts[scope],at=x['last']))
    current=next((x for x in choices if x['id']==selection),choices[0] if choices else None)
    result=dict(choices=choices,current=current,items=[])
    if current:
        for at,kind,body in c.execute("select at,kind,body from radar_yt where scope=? and channel=? and at>? order by at desc",
                                     (current['id'],current['channel'],recent)):
            doc=json.loads(body)
            if kind=='watch':result['followers']=doc['followers']
            for item in doc['items'] if kind=='watch' else [doc]:
                url=registry.work('youtube',current['handle'],item.get('platform_post_id'))
                if not url or item.get('channel_id')!=current['channel']:continue
                result['items'].append(dict(url=url,title=item.get('title') or item['platform_post_id'],
                    at=at,kind=kind,views=valid(item.get('views')),likes=valid(item.get('likes')),
                    comments=valid(item.get('comments_count')),published=item.get('published_at')))
    return result

def dispatch(u,d):
    import syncdesk,hotboard
    op=d.get('action','read')
    admin=u['role']=='owner' and syncdesk.collector()
    if u['role'] not in ('owner','staff'):raise PermissionError()
    if op=='read':
        with a.connection() as c:
            people=a.roster(c,u);plan=settings(c)
            watch=a.query(c,"""select w.*,o.at,o.result from radar_watch w left join radar_once o
             on o.token='watch/'||w.id||'/'||? order by w.id desc""",(str(a.today()),)) if admin else []
            yt=yt_panel(c,people,watch,d.get('youtubeScope')) if admin and d.get('watchPanel') else None
        out=summary(u,d,people)
        out.update(admin=admin,watch=watch,canSearch=admin and plan['search'],youtube=yt)
        return out
    if not admin:raise PermissionError()
    if op=='unit':
        import report
        f=d.get('filters') or {}
        f={k:f[k] for k in ('until','kind','since','platform','principal','aid') if f.get(k)}
        if f.get('kind') not in ('day','week','month','custom'):raise ValueError('请先选择已结束档期。')
        r=report.report(u,f)
        ids={x['account_id'] for x in r['accounts'] if x['delta'] is not None}
        with a.connection() as c:
            calls=a.query(c,"select aid,coalesce(actual,estimate) v,actual from radar_calls where at>=? and at<? and task in ('采集','重抓','时点')",(r['start'],r['end']))
        calls=[x for x in calls if x['aid'] in ids]
        known=all(x['v']!=None for x in calls)
        total=sum(x['v'] for x in calls) if calls and known else None
        sampled={x['aid'] for x in calls}
        plays=[w['delta'] for w in r['works'] if w['account_id'] in sampled and w['delta'] is not None]
        views=sum(plays) if plays else None
        net=sum(x['delta'] for x in r['accounts'] if x['account_id'] in sampled) if sampled else None
        def per(n):
            return round(total/n,8) if n and n>0 and total is not None else None
        return dict(start=r['start'],end=r['end'],count=len(calls),estimated=sum(x['actual']==None and x['v']!=None for x in calls),
            missing=sum(x['v']==None for x in calls),cost=total,accounts=len(sampled),views=views,net=net,
            account=per(len(sampled)),kviews=per(views/1000 if views else None),fan=per(net))
    if op=='cost':
        with a.connection() as c:return cost_table(c,d)
    if d.get('confirmed') is not True:raise ValueError('请确认此项操作。')
    if op=='search':
        term=clean(d.get('term'),60)
        if not term or not re.fullmatch(r'[\w# ·&-]{1,60}',term):raise ValueError('仅可搜索公开词语。')
        with a.connection() as c:
            if not settings(c)['search']:raise PermissionError()
        cfg=hotboard.config()
        if not cfg:raise ValueError('请在偏好设置配置采集机 TikHub。')
        return dict(count=douyin(cfg,term))
    with a.connection(True) as c:
        import systemdesk
        systemdesk.audit(c,u['id'],'雷达管理',{'settings':'更新采集和预算设置','add':'添加对标','toggle':'切换监测','bill':'核对费用'}.get(op,'操作'))
        if op=='settings':save_settings(c,d)
        elif op=='add':
            p=d.get('platform');handle=registry.normalized(d.get('handle'))
            if p not in a.PLATFORMS or not registry.valid_handle(handle) or not clean(handle):
                raise ValueError('请选择四平台中的一个并填写公开账号名。')
            if any(key(r['platform'],r['handle'])==key(p,handle) for r in a.roster(c,u)):
                raise ValueError('该账号已经登记在自有团队中。')
            c.execute('insert into radar_watch(platform,handle,subject,region,enabled) values(?,?,?,?,1)',
                      (p,handle,clean(d.get('subject'),40),clean(d.get('region'),30)))
        elif op=='toggle':
            c.execute('update radar_watch set enabled=1-enabled where id=?',(d.get('id'),))
        elif op=='bill':
            val=amount(d.get('amount'))
            if val is None:raise ValueError('请输入已核实账单金额。')
            if d.get('id'):
                if not c.execute('update radar_calls set actual=? where id=? and actual is null',(val,d['id'])).rowcount:
                    raise ValueError('已核对过此项，请刷新。')
            else:
                label=clean(d.get('label'),80)
                if not label:raise ValueError('请填写账单来源与任务。')
                c.execute("""insert into radar_calls(at,task,platform,principal,label,path,status,actual)
                   values(?,'账单','其他','',?,'手工登记','账单',?)""",(a.stamp(),label,val))
        else:raise ValueError('未知操作。')
    return True

