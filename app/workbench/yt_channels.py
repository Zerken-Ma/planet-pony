"""Channel-scoped YouTube public snapshots. Never feed the mixed-provider ledger."""
import time,json,re
from datetime import datetime,timedelta
import appdb as a, registry, yt_official as yt
TTL=29*86400

def _init(c):
    c.execute("""CREATE TABLE IF NOT EXISTS youtube_public(
        aid INTEGER, day TEXT, captured REAL, job INTEGER, doc TEXT, PRIMARY KEY(aid,day))""")
    expired=time.time()-TTL
    c.execute("DELETE FROM youtube_public WHERE captured<=?",(expired,))
    for table in ('capture_attempts','receipts'):
        if c.execute('select 1 from sqlite_master where name=?',(table,)).fetchone():
            c.execute(f"""UPDATE {table} SET followers=NULL,post_count=NULL,valid_count=NULL
             WHERE aid IN (SELECT id FROM roster WHERE platform='youtube')
             AND job IN (SELECT id FROM jobs WHERE opened<? AND id>=?)
             AND (followers IS NOT NULL OR post_count IS NOT NULL)""",((datetime.now(a.CN)-timedelta(days=29)).isoformat(),a.get(c,'youtube.firstJob',2**62)))

def _exists(c):
    return c.execute("SELECT 1 FROM sqlite_master WHERE name='youtube_public'").fetchone()

def latest(c,aid,previous=False):
    if not _exists(c):return None
    row=c.execute("""SELECT doc FROM youtube_public WHERE aid=? AND captured>?
      AND NOT EXISTS (SELECT 1 FROM biz_disabled WHERE job=youtube_public.job)
      ORDER BY day DESC LIMIT 1 OFFSET ?""",(aid,time.time()-TTL,int(previous))).fetchone()
    return json.loads(row[0]) if row else None

def export(c,active):
    if not _exists(c):return []
    rows=[]
    for aid in sorted(active):
        for previous in (False,True):
            obj=latest(c,aid,previous)
            if obj:rows.append([aid,obj])
    return rows

def receive(c,lookup,rows):
    _init(c)
    c.execute("DELETE FROM youtube_public WHERE job IS NULL")
    for src,doc in rows:
        aid=lookup.get(src)
        if not aid or not c.execute("select 1 from roster where id=? and platform='youtube' and not archived",(aid,)).fetchone():continue
        if not isinstance(doc,dict) or not re.fullmatch(r'UC[\w-]{22}',doc.get('channel_id',''),re.ASCII):continue
        captured=datetime.fromisoformat(doc['at']).timestamp()
        if not time.time()-TTL<captured<=time.time()+300:continue
        if not all(re.fullmatch(r'[\w-]{11}',item['platform_post_id'],re.ASCII) for item in doc['items']):continue
        c.execute("INSERT OR REPLACE INTO youtube_public VALUES(?,?,?,NULL,?)",(aid,doc['day'],captured,a.pack(doc)))

def view(user,data):
    import systemdesk, syncdesk
    with a.connection() as c:
        if systemdesk.summary_only(c,user):raise PermissionError()
        channels=[r for r in a.roster(c,user) if r['platform']=='youtube' and not r.get('archived')]
        selected=int(data.get('aid') or 0)
        if not selected:
            selected=next((r['id'] for r in channels if latest(c,r['id'])),0)
        result=[]
        for r in channels:
            aid=r['id']
            doc=latest(c,aid)
            result.append(dict(aid=aid,name=r['label'] or r['handle'],handle=r['public_handle'],at=doc and doc['at'],
                               state=doc and doc['state'],paused=r.get('paused'),watched=bool(r.get('watched'))))
        if selected and not any(r['aid']==selected for r in result):raise PermissionError()
        detail=latest(c,selected,bool(data.get('previous'))) if selected else None
        return dict(selected=selected,channels=result,detail=detail,usage=yt.usage() if syncdesk.collector() and user['role']=='owner' else None)

def capture(c,aid,jid,profile,saved,samples,complete,reasons,now,flag,again):
    _init(c)
    if not a.get(c,'youtube.firstJob'):a.setval(c,'youtube.firstJob',jid)
    entries=saved.setdefault('entries',{})
    if profile:
        saved['yt_profile']=profile
        saved['yt_at']=now
        saved['yt_flag']=flag
    profile=saved.get('yt_profile',{})
    for obj,_,row in samples:
        entries[obj]={k:row.get(k) for k in ('platform_post_id','title','views','published_at','likes','comments_count')}
    total=len(entries)
    expected=profile.get('video_count')
    valid=sum(type(x['views'])==int and x['views']>=0 for x in entries.values())
    missing=sum(not x['published_at'] for x in entries.values())
    if missing:reasons.append(f'{missing} 条发布时间待核')
    if not complete and profile:reasons.append('上传列表未查完')
    if complete and expected is not None and total<expected:
        reasons.append(f'公开作品数 {expected}，仅核对到 {total}'+('，官方搜索已复核' if saved.get('cross_checked') else ''))
        if saved.get('cross_checked') and valid==total and not missing and saved.get('yt_flag')=='ok':again=False
        complete=False
    if total>valid and not any('缺播放' in reason for reason in reasons):reasons.append(f'{total-valid} 条缺播放数')
    saved['posts']=complete and total==valid and not missing
    if not saved['posts'] and not saved.get('cursor'):saved['entries']={}
    state='done' if saved['posts'] and saved.get('yt_flag')=='ok' and again else 'partial' if profile else 'failed'
    if profile.get('followers_precision')=='hidden':
        again=not saved['posts']
        reasons[:]=['频道隐藏公开订阅数' if s=='粉丝数缺失' else s for s in reasons]
    if not profile:
        return state,total,valid,again
    day=str(a.today())
    doc=dict(channel_id=profile['channel_id'],day=day,at=saved['yt_at'],state=state,
             alias=profile.get('public_alias'),via_id=bool(profile.get('via_id')),
             followers=profile.get('followers') if saved['yt_flag']=='ok' else None,
             precision=profile.get('followers_precision'),expected=expected,reason='，'.join(reasons),
             items=sorted(entries.values(),key=lambda x:x['published_at'] or '',reverse=True))
    # Incomplete retries cannot replace a fully verified snapshot.
    c.execute("""INSERT INTO youtube_public VALUES(?,?,?,?,?)
      ON CONFLICT(aid,day) DO UPDATE SET captured=excluded.captured, job=excluded.job, doc=excluded.doc
      WHERE excluded.captured>=youtube_public.captured AND
      (json_extract(excluded.doc,'$.state')='done' OR json_extract(youtube_public.doc,'$.state')!='done')""",
      (aid,day,datetime.fromisoformat(doc['at']).timestamp(),jid,a.pack(doc)))
    return state,total,valid,again

def supplement(client,profile,known,r,saved):
    # Only look for missing videos. Search is separately quota-limited.
    from adapters.youtube import video_details
    from adapters.base import APIError
    cid=profile['channel_id']
    extra=set()
    if r.get('legacy') and a.has_source():
        with a.reader(a.feed.source()) as db:
            extra={v for v, in db.execute('SELECT platform_post_id FROM posts WHERE account_id=?',(r['legacy'],))
                   if isinstance(v,str) and re.fullmatch('[A-Za-z0-9_-]{11}',v)}-known
    # A registered channel must still own each ID. Private/unlisted items cannot be added.
    token=None
    tokens=set()
    while True:
        args=dict(part='snippet',type='video',channelId=cid,maxResults=50,order='date',
                  fields='pageInfo,nextPageToken,items(id(videoId),snippet(channelId))')
        if token:args['pageToken']=token
        data=client.youtube_get('search',args)
        if not isinstance(data.get('items'),list):raise APIError('missing search items',kind='schema')
        for item in data['items']:
            if item.get('snippet',{}).get('channelId')!=cid:raise APIError('identity mismatch',kind='identity_mismatch')
            video=item.get('id',{}).get('videoId')
            if video and video not in known:extra.add(video)
        token=data.get('nextPageToken')
        if not token:break
        if token in tokens:raise APIError('cursor repeated',kind='cursor')
        tokens.add(token)
    verified=video_details(client,sorted(extra),cid)
    for item in verified.values():
        if not item.get('upcoming') and item.get('privacy')=='public':yield item
    saved['cross_checked']=True

def daily():
    """One 08:00 run across desktop and Windows Task Scheduler, recover abandoned claims."""
    import syncdesk,ingest
    if not syncdesk.collector() or not yt.ready() or datetime.now(a.CN).hour<8:return
    day=str(a.today())
    with a.connection() as c:
        claim=a.get(c,'youtube.daily',{})
        if claim.get('day')==day and (claim.get('done') or time.time()-claim['at']<7200):return
    with a.connection(True) as c:
        _init(c)
        claim=a.get(c,'youtube.daily',{})
        if claim.get('day')==day and (claim.get('done') or time.time()-claim['at']<7200):return
        if not any(r['platform']=='youtube' for r in registry.active(c,watch=True)):return
        a.setval(c,'youtube.daily',dict(day=day,at=time.time()))
    try:
        jid=ingest.queue.launch({'platform':'youtube'},1,'youtube')
        ingest.queue.worker.join()
        with a.connection(True) as c:
            state=c.execute('SELECT state FROM jobs WHERE id=?',(jid,)).fetchone()
            a.setval(c,'youtube.daily',dict(day=day,at=time.time(),done=bool(state and state[0] in ('done','partial'))))
        return jid
    except Exception:
        with a.connection(True) as c:a.setval(c,'youtube.daily',{})
        raise
