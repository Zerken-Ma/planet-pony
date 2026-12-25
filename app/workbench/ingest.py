"""Local, paced capture runner. The source system and its schedules stay read-only."""
import importlib,time,threading,urllib.request as http,urllib.error as errors,urllib.parse as urls
from adapters.base import APIError,request_metadata
from appdb import *
from web import server
import radar,recent_works,matrix,yt_official,yt_channels
from concurrent.futures import ThreadPoolExecutor
_pace=threading.Lock()
_last=0

class Stop(Exception):pass
class NoRetry(Exception):pass
class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self,*args):return None
class Client:
    def __init__(self,config,cap,check):
        self.config=config;self.cap=cap;self.calls=0;self.check=check
        self.opener=http.build_opener(http.ProxyHandler({}),NoRedirect())
        self.context=None
        self.blocked=None
        self.rps=3
    def youtube_get(self,resource,params):
        self.check()
        self.calls+=1
        return yt_official.get(resource,params)
    def get(self,path,params=None):
        return self.fetch(path,params)
    def fetch(self,path,params,post=False):
        global _last
        if self.blocked:raise self.blocked
        if post:
            if path!='/api/v1/douyin/search/fetch_video_search_v2':raise APIError('渠道路径不受支持')
        elif not re.fullmatch(r'/api/v1/(?:instagram|twitter|tiktok)/[A-Za-z0-9_/]+',path):raise APIError('渠道路径不受支持')
        if self.config.base_url.rstrip('/') not in ('https://api.tikhub.dev','https://api.tikhub.io'):raise APIError('地址无效')
        self.check()
        if self.cap is not None and self.calls>=self.cap:raise NoRetry('已到单次保护值')
        params={k:v for k,v in (params or {}).items() if v is not None}
        url=self.config.base_url.rstrip('/')+path
        headers={'Authorization':'Bearer '+self.config.key,'User-Agent':'Ark/3','Accept':'application/json'}
        if post:headers['Content-Type']='application/json'
        req=http.Request(url if post else url+'?'+urls.urlencode(params),data=pack(params).encode() if post else None,headers=headers)
        with _pace:
            time.sleep(max(0,1/self.rps-time.monotonic()+_last))
            self.check()
            audit=None
            if self.context:
                task,platform,label,person=self.context
                try:audit=radar.reserve(task,platform,label,path,person)
                except ValueError as exc:
                    self.blocked=NoRetry(note(exc))
                    raise self.blocked from None
            _last=time.monotonic()
            self.calls+=1
        start=time.monotonic()
        status='失败'
        try:
            doc=self.receive(req,path)
            status='成功'
            return doc
        except APIError as exc:
            status,again=diagnosis(exc)
            if not again and self.context and self.context[0] in ('采集','重抓'):
                # Some adapters try an alternate endpoint on APIError. Do not fan out a definite denial.
                self.blocked=NoRetry(status)
                raise self.blocked from None
            raise
        finally:
            if audit:radar.finish(audit,start,status)
    def receive(self,req,path):
        try:
            with self.opener.open(req,timeout=35) as res:
                raw=res.read(16*1024*1024+1)
            doc=json.loads(raw)
        except errors.HTTPError as e:
            raise APIError('请求未完成',e.code,http_status=e.code,kind='http',endpoint=path) from None
        except (ValueError,OSError,errors.URLError):
            raise APIError('网络或响应格式异常',kind='network',endpoint=path) from None
        if not isinstance(doc,dict):raise APIError('响应格式错误')
        if str(doc.get('code',200)) not in ('0','200'):
            meta=request_metadata(doc,path,200)
            raise APIError('服务返回异常',kind='provider',**meta)
        return doc

# Only display allowlisted diagnostics. Provider messages can contain URLs, identifiers and secrets.
_LOCAL_ERRORS={'登记已变动，停止本账号的后续采集','登记已变化，已跳过。','管理员未启用这项查询。',
    '已达到当日异常重抓保护值。','已触发高成本任务保护，请核对费用设置。','已到单次保护值',
    '渠道路径不受支持','地址无效','该批次已停用','管理员已关闭异常重抓'}
_CODES={400:'请求参数无效',401:'请检查 TikHub 密钥',402:'账户余额不足',403:'渠道无权限',
        404:'账号或接口不存在',405:'请求方式不受支持',410:'账号或接口已失效',422:'请核对账号参数',
        429:'服务限流，请稍后重试',451:'渠道限制访问'}
def diagnosis(exc):
    if isinstance(exc,yt_official.GoogleError):return str(exc),exc.retry
    if isinstance(exc,Stop):return '已取消',False
    if isinstance(exc,NoRetry):return str(exc),False
    msg=str(exc)
    if msg in _LOCAL_ERRORS:return msg,False
    kind=getattr(exc,'kind',None)
    if isinstance(exc,PermissionError) or msg.startswith('Trial request limit reached') or kind in ('local_budget','budget','disabled','permission','auth'):return '权限或费用保护已阻止请求',False
    if kind=='suspended':return '平台回执显示账号被封禁或停用',False
    if kind=='cursor' or 'cursor repeated' in msg.lower():return '分页游标重复，列表尚未抓全',True
    if kind=='upstream_missing':return '渠道明确返回账号不存在或不可用',False
    if kind=='identity_mismatch' or 'identity mismatch' in msg:return '返回账号与登记不一致，请核对账号',False
    if kind=='network' or isinstance(exc,(TimeoutError,ConnectionError)):return '网络超时或回复无效',True
    # The provider can report an error code in an otherwise successful HTTP 200 response.
    for raw in (getattr(exc,'http_status',None),getattr(exc,'api_code',None),getattr(exc,'status',None)):
        if not re.fullmatch('[0-9]{1,6}',str(raw)):continue
        code=int(raw)
        if code not in (0,200):
            return _CODES.get(code,'渠道返回异常')+' · '+str(code),code not in _CODES or code==429
    if kind=='upstream_no_user':return '渠道未返回可用账号，是否失效尚未确认',True
    if kind=='schema' or 'missing' in msg or isinstance(exc,(TypeError,KeyError)):return '渠道返回信息不完整',True
    return '渠道未提供明确原因',True
def note(exc):
    return diagnosis(exc)[0]
def valid(v):return type(v)==int and 0<=v<=9007199254740991
def plan(c):
    return dict(get(c,'plan',{'enabled':False,'minute':0}),cap=None,pages=None)
def settings(data):
    obj={'enabled':data.get('enabled') is True,'pages':None,'cap':None,'minute':int(data.get('minute',0))}
    if not 0<=obj['minute']<=59:raise ValueError('请核对采集时间。')
    with connection(True) as c:setval(c,'plan',obj)
    return obj

class Queue:
    def __init__(self):
        self.lock=threading.Lock()
        self.stop=threading.Event()
        self.worker=None
        self.current=0
        self.phase=0
    def list(self):
        import os
        with connection() as c:
            runs=query(c,"""SELECT j.*,m.name operator,count(*) total,
             sum(r.state='done') success,sum(r.state in ('failed','partial','interrupted','cancelled')) failed
             FROM jobs j JOIN receipts r on r.job=j.id JOIN members m on m.id=j.author GROUP BY j.id ORDER BY j.id DESC LIMIT 40""")
            limits=radar.settings(c)
            return dict(plan=plan(c),scheduled=os.getenv('PONY_SCHEDULE')=='1',runs=runs,running=self.current,phase=self.phase,
             retry_enabled=limits['retry'],retry_limit=limits['retries'],watch=len(registry.active(c,watch=True)),
             youtube_ready=yt_official.ready(),ready=server._downloads.settings()['has_key'])
    def detail(self,k):
        with connection() as c:
            rows=query(c,"""SELECT x.*,r.handle,r.platform,r.label FROM receipts x JOIN roster r ON r.id=x.aid WHERE job=? ORDER BY r.platform,r.handle""",(k,))
            if c.execute("select 1 from sqlite_master where type='table' and name='capture_attempts'").fetchone():
                by={r['aid']:r for r in rows}
                for entry in query(c,"select * from capture_attempts where job=? order by aid,phase",(k,)):
                    if entry['aid'] in by:by[entry['aid']].setdefault('attempts',[]).append(entry)
            return rows
    def launch(self,payload,author,mode='manual'):
        with self.lock:
            if self.current:raise ValueError('已有任务运行中，请在批次记录查看进度。')
            config=None
            d=today().isoformat()
            with connection(True) as c:
                cfg=plan(c)
                cfg.update(radar.settings(c))
                if mode=='auto' and (not cfg['enabled'] or c.execute("SELECT 1 FROM jobs WHERE day=? AND mode IN ('auto','manual')",(d,)).fetchone()):return
                rows=roster(c,dict(role='owner'),watch=True)
                if mode=='auto' and yt_official.ready():rows=[r for r in rows if r['platform']!='youtube']
                base_job=None
                if payload.get('retry'):
                    old=int(payload['retry'])
                    parent=c.execute("select coalesce(base_job,id) as origin,day from jobs where id=?",(old,)).fetchone()
                    if not parent:raise ValueError('找不到原批次。')
                    if c.execute('select 1 from biz_disabled where job in (?,?)',(old,parent['origin'])).fetchone():
                        raise ValueError('该批次已停用。')
                    base_job=parent['origin']
                    missing={x[0] for x in c.execute("""select aid from receipts r where job=? and state in ('failed','partial','cancelled','interrupted')
                    and not exists (select 1 from receipts n join jobs j on n.job=j.id where n.aid=r.aid and n.job>r.job and j.day=? and n.state='done')""",(old,d))}
                    rows=[r for r in rows if r['id'] in missing]
                    mode='retry'
                if 'ids' in payload:
                    allowed=set(payload['ids']);rows=[r for r in rows if r['id'] in allowed]
                if payload.get('platform'):rows=[r for r in rows if r['platform']==payload['platform']]
                if not rows:raise ValueError('没有可执行的账号。请检查采集名单或补采条件。')
                if any(r['platform']!='youtube' for r in rows):
                    config=server._downloads._settings()
                    if not config.key:raise ValueError('非 YouTube 平台需要在偏好设置中填写 TikHub 密钥。')
                if all(r['platform']=='youtube' for r in rows) and not yt_official.ready():
                    raise ValueError('请先在本机配置 YouTube 官方密钥。')
                # Round-robin between platforms to avoid spending the budget on one platform.
                by=[[r for r in rows if r['platform']==p] for p in PLATFORMS]
                rows=[g[j] for j in range(max(map(len,by))) for g in by if j<len(g)]
                jid=c.execute("""INSERT INTO jobs(day,opened,mode,state,author,request_cap,pages) VALUES(?,?,?,'active',?,?,?)""",
                      (d,stamp(),mode,author,cfg['cap'],cfg['pages'])).lastrowid
                if base_job:c.execute("UPDATE jobs SET base_job=? WHERE id=?",(base_job,jid))
                c.executemany("INSERT INTO receipts(job,aid,state) VALUES(?,?,'queued')",[(jid,r['id']) for r in rows])
            self.stop.clear();self.phase=0;self.current=jid
            self.worker=threading.Thread(target=self.run,args=(jid,rows,cfg,config),daemon=True)
            self.worker.start()
            return jid
    def cancel(self,k):
        if self.current!=k:raise ValueError('任务已经结束。')
        self.stop.set()
    def check(self):
        if self.stop.is_set():raise Stop()
    @staticmethod
    def last_positive(row):
        with connection() as c:
            if c.execute("SELECT 1 FROM measurements WHERE aid=? AND object='' AND count>0 AND flag='ok' LIMIT 1",(row['id'],)).fetchone():return True
        if row['legacy'] and has_source():
            with reader(feed.source()) as db:
                return bool(db.execute('SELECT 1 FROM account_snapshots WHERE account_id=? AND followers>0 LIMIT 1',(row['legacy'],)).fetchone())
        return False
    def run(self,jid,rows,cfg,config):
        workers=cfg.get('workers',2)
        clients=[];cached={}
        run_day=today()
        cutoff=matrix.day_start(run_day)-timedelta(days=30)
        def capture(r):
            aid=r['id']
            def ensure_registered():
                self.check()
                if today()!=run_day:raise NoRetry('已跨采集日，保留已有记录')
                with connection() as c:
                    reg=c.execute("""select g.homepage from registrations g join roster t on t.id=g.aid
                        where t.id=? and t.platform=? and t.handle=? collate nocase and not t.archived""",
                        (aid,r['platform'],r['handle'])).fetchone()
                    if (not reg or registry.paused(c,aid) or get(c,'capture.deferUntil',{}).get(str(aid),0)>time.time() or
                        (registry.parse_home(r['platform'],reg[0]) or r['handle'])!=(r.get('public_handle') or r['handle'])):
                        raise NoRetry('登记已变动，停止本账号的后续采集')
                    if c.execute("select 1 from biz_disabled where job=?",(jid,)).fetchone():
                        raise NoRetry('该批次已停用')
                    if phase and not radar.settings(c)['retry']:raise NoRetry('管理员已关闭异常重抓')
            self.check()
            if not phase:
                client=Client(config,cfg['cap'],ensure_registered)
                client.rps=cfg.get('rps',3)
                clients.append(client)
                cached[aid]=dict(client=client,profile=None,posts=False)
                with connection(True) as c:c.execute("UPDATE receipts SET state='active' WHERE job=? AND aid=?",(jid,aid))
            saved=cached[aid];client=saved['client']
            client.context=('重抓' if phase else '采集',r['platform'],'ARK-'+str(jid)+(f' 复跑{phase}' if phase else ''),r)
            before=client.calls
            samples=[];reasons=[];metrics=[];seen=set();value=None;profile={};posted=0;now=stamp()
            flag='missing'
            again=True;part='登记';complete=saved['posts']
            try:
                ensure_registered()
                part='账号资料'
                if 'adapter' not in saved:
                    saved['adapter']=importlib.import_module('adapters.'+r['platform']).PlatformAdapter(client,r.get('public_handle') or r['handle'])
                adapter=saved['adapter']
                if saved['profile'] is None:
                    renamed=(r.get('public_handle') or r['handle']).casefold()!=r['handle'].casefold()
                    prior=set()
                    if r.get('legacy') and (feed.source()/'data/tiktok_trial.db').is_file():
                        with reader(feed.source()) as history:
                            prior=registry.prior_profile_ids(history,r['legacy'],r['platform'],r['handle'])
                    with connection() as c:
                        saved_id=get(c,'capture.stable.'+str(aid),'')
                        if saved_id:prior.add(saved_id)
                    try:
                        profile=adapter.fetch_profile()
                    except APIError as exc:
                        # A vanished, unchanged handle may have been renamed. Never accept a lookalike.
                        if (r['platform']!='youtube' or renamed or len(prior)!=1 or
                            getattr(exc,'kind',None)!='upstream_no_user' or adapter.handle in prior):raise
                        alternate=type(adapter)(client,next(iter(prior)))
                        profile=alternate.fetch_profile()
                        profile['via_id']=True
                        saved['adapter']=adapter=alternate
                    now=stamp()
                    with connection(True) as c:
                        problem=registry.profile_decision(prior,r['platform'],profile,renamed)
                        if problem:
                            profile={}
                            raise NoRetry('平台 ID 不一致，疑似换号，未合并数据' if problem=='identity_mismatch' else '缺少固定 ID，改名待核实')
                        uid=registry.stable_profile_id(r['platform'],profile)
                        if uid and not saved_id:setval(c,'capture.stable.'+str(aid),uid)
                    followers=profile.get('followers')
                    flag='missing' if not valid(followers) else 'rejected_zero' if followers==0 and self.last_positive(r) else 'ok'
                    if flag=='ok':value=followers;saved['profile']=profile
                    else:reasons.append('归零已拦截，原有记录保留' if flag=='rejected_zero' else '粉丝数缺失')
                    metrics.append((jid,aid,'',now,followers if valid(followers) else None,flag,'',None,''))
                if not complete:
                    part='作品'
                    source=saved['profile'] or profile
                    pages=(adapter.iter_posts(source,saved.get('cursor')) if r['platform']=='youtube' else
                           recent_works.iter_recent_posts(adapter,source,cutoff,saved.get('cursor')))
                    for items,cursor in pages:
                        self.check()
                        for item in items:
                            obj=str(item.get('platform_post_id') or '')[:240]
                            if obj.lower() in ('','none','null','undefined'):raise APIError('missing work id',kind='schema')
                            if obj in seen:continue
                            seen.add(obj)
                            views=item.get('views');ok=valid(views)
                            if ok:posted+=1
                            metrics.append((jid,aid,obj,stamp(),views if ok else None,'ok' if ok else 'missing',str(item.get('title') or '')[:400],item.get('published_at'),registry.work(r['platform'],r['handle'],obj,item.get('url'))))
                            samples.append((obj,metrics[-1][3],item))
                        saved['cursor']=cursor
                        if cursor is None:
                            complete=True
                            break
                    if r['platform']=='youtube' and complete:
                        all_ids=set(saved.get('entries',{}))|seen
                        if (source.get('video_count') or 0)>len(all_ids):
                            for item in yt_channels.supplement(client,source,all_ids,r,saved):
                                obj=item['platform_post_id']
                                if obj not in all_ids:
                                    samples.append((obj,stamp(),item))
                                    all_ids.add(obj)
                    if posted<len(seen):reasons.append(f'{len(seen)-posted} 条作品缺播放数')
                if getattr(client,'blocked',None):raise client.blocked
            except Stop:raise
            except Exception as e:
                self.check()
                message,again=diagnosis(getattr(client,'blocked',None) or e)
                reasons.append(part+' · '+message)
            self.check()
            with connection(True) as c:
                if r['platform']=='youtube':
                    still=next((item for item in registry.active(c,watch=True) if item['id']==aid),None)
                    if not still or still['public_handle']!=r['public_handle'] or today()!=run_day:
                        c.execute("UPDATE receipts SET state='interrupted',reason='登记或采集日期已变化' WHERE job=? AND aid=?",(jid,aid))
                        return False
                if registry.paused(c,aid):
                    # No new samples after the pause transaction. Preserve earlier attempts.
                    c.execute("update receipts set state=case when sampled is null then 'interrupted' else state end,reason='已暂停使用，停止后续采集' where job=? and aid=?",(jid,aid))
                    c.execute('UPDATE jobs SET counted=? WHERE id=?',(sum(x.calls for x in clients),jid))
                    return False
                if profile and profile.get('url'):
                    uri=registry.home(r['platform'],r['handle'],profile.get('url'))
                    if uri:c.execute('insert or replace into profile_links values(?,?)',(aid,uri))
                if r['platform']=='youtube':
                    state,total,valid_posts,again=yt_channels.capture(c,aid,jid,profile,saved,samples,complete,reasons,now,flag,again)
                    account=(saved['yt_at'],saved['yt_profile']['followers']) if saved.get('yt_flag')=='ok' else None
                else:
                    # Keep the first valid sample and its actual timestamp, even on a later partial failure.
                    c.executemany("""INSERT INTO measurements(job,aid,object,at,count,flag,title,published,url)
                         VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(job,aid,object) DO UPDATE SET
                         at=excluded.at,count=excluded.count,flag=excluded.flag,
                         title=coalesce(nullif(excluded.title,''),measurements.title),
                         published=coalesce(excluded.published,measurements.published),url=coalesce(nullif(excluded.url,''),measurements.url)
                         WHERE measurements.flag<>'ok' and excluded.flag='ok'""",metrics)
                    c.executemany("update measurements set published=? where job=? and aid=? and object=? and published is null",
                        [(m[7],jid,aid,m[2]) for m in metrics if m[2] and m[7] and m[5]=='ok'])
                    radar.normal(c,jid,aid,samples)
                    account=c.execute("select at,count from measurements where job=? and aid=? and object='' and flag='ok'",(jid,aid)).fetchone()
                    total,valid_posts=c.execute("select count(*),count(case when flag='ok' then 1 end) from measurements where job=? and aid=? and object<>''",(jid,aid)).fetchone()
                    undated=c.execute("select count(*) from measurements where job=? and aid=? and object<>'' and not coalesce(length(published),0)",(jid,aid)).fetchone()[0]
                    if undated:reasons.append(f'{undated} 条作品发布时间待核')
                    saved['posts']=complete and total==valid_posts and not undated
                    if not complete and part=='作品':reasons.append('作品列表未抓全')
                    state='done' if account and saved['posts'] and again else 'partial' if account or valid_posts else 'failed'
                    if not reasons and total>valid_posts:reasons.append(f'{total-valid_posts} 条作品仍缺播放数')
                reason='，'.join(reasons)
                c.execute("""insert into capture_attempts(job,aid,phase,sampled,state,reason,calls,followers,post_count,valid_count,retryable)
                    values(?,?,?,?,?,?,?,?,?,?,?)""",
                    (jid,aid,phase,now,state,reason,client.calls-before,value,len(seen),posted,int(again and state!='done')))
                c.execute('UPDATE receipts SET state=?,reason=?,sampled=?,followers=?,post_count=?,valid_count=? WHERE job=? AND aid=?',
                 (state,reason if state!='done' else '',account[0] if account else now,account[1] if account else None,total,valid_posts,jid,aid))
                c.execute('UPDATE jobs SET counted=? WHERE id=?',(sum(x.calls for x in clients),jid))
            return state!='done' and again
        try:
            with connection(True) as c:
                c.execute("""create table if not exists capture_attempts(
                    job integer,aid integer,phase integer,sampled text,state text,reason text,calls integer,
                    followers integer,post_count integer,valid_count integer,retryable integer,
                    primary key(job,aid,phase))""")
            pending=list({r['id']:r for r in rows}.values())
            with ThreadPoolExecutor(max_workers=workers) as pool:
                for phase in range(3):
                    if not pending:break
                    self.check()
                    if phase:
                        with connection() as c:
                            if not cfg.get('retry',True) or not radar.settings(c)['retry']:break
                        if self.stop.wait(phase):break
                    self.phase=phase
                    # Consume all futures before selecting the next round. A worker never requeues itself.
                    results=list(pool.map(capture,pending))
                    pending=[r for r,again in zip(pending,results) if again]
        except Stop:pass
        finally:
            try:
                with connection(True) as c:
                    pending='cancelled' if self.stop.is_set() else 'failed'
                    c.execute("UPDATE receipts SET state=?,reason=? WHERE job=? AND state IN ('active','queued')",(pending,'已取消' if self.stop.is_set() else '采集已中断',jid))
                    tally=dict(c.execute('SELECT state,count(*) FROM receipts WHERE job=? GROUP BY state',(jid,)))
                    status='cancelled' if self.stop.is_set() else 'done' if tally.get('done')==len(rows) else 'failed' if tally.get('failed')==len(rows) else 'partial'
                    c.execute('UPDATE jobs SET closed=?,state=?,counted=? WHERE id=?',(stamp(),status,sum(x.calls for x in clients),jid))
            finally:self.phase=0;self.current=0
    def schedule(self):
        while True:
            time.sleep(22)
            try:
                now=datetime.now(CN)
                with connection() as c:cfg=plan(c)
                if not self.current and now.hour>=8:
                    try:yt_channels.daily()
                    except Exception:pass
                if cfg['enabled'] and not self.current and 8<=now.hour<10 and (now.hour>8 or now.minute>=cfg['minute']):
                    self.launch({},1,'auto')
            except Exception:pass
queue=Queue()

