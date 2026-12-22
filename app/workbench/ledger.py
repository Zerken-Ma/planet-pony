"""Read-only original business data kept out of board totals and AI context."""
from appdb import *
from urllib.parse import urlsplit
from collections import Counter
RAW={
 '账号快照':('account_snapshots s join accounts a using(account_id)','s.captured_at',
    [('实采时间','s.captured_at'),('平台','a.platform_code'),('账号','a.handle'),('昵称','a.display_name'),('粉丝','s.followers'),('作品数','s.video_count'),('关注','s.following'),('总赞','s.total_likes'),('来源','s.source'),('批次','s.run_id'),('原始行','s.id'),('主页','a.url')]),
 '作品快照':('post_snapshots s join posts p using(post_id) join accounts a using(account_id)','s.captured_at',
    [('实采时间','s.captured_at'),('平台','a.platform_code'),('账号','a.handle'),('标题','p.title'),('播放','s.views'),('点赞','s.likes'),('评论','s.comments_count'),('分享','s.shares'),('收藏','s.saves'),('作品ID','p.platform_post_id'),('链接','p.url'),('批次','s.run_id'),('原始行','s.id')]),
 '粉丝结算':('follower_period_results s','s.start_at',
    [('结算起点','s.start_at'),('结算截止','s.end_at'),('平台','s.platform'),('账号','s.handle'),('周期','s.kind'),('期初','s.start_count'),('期末','s.end_count'),('原表增量','s.delta'),('覆盖','s.coverage'),('期初实采','s.start_captured_at'),('期末实采','s.end_captured_at'),('期初原始行','s.start_source_row_id'),('期末原始行','s.end_source_row_id')]),
 '历史账号':('accounts a','a.last_seen',[('平台','a.platform_code'),('账号','a.handle'),('昵称','a.display_name'),('主页','a.url'),('首次记录','a.first_seen'),('最后记录','a.last_seen'),('状态','a.status')]),
 '历史作品':('posts p join accounts a using(account_id)','p.published_at',
    [('发布时间','p.published_at'),('平台','a.platform_code'),('账号','a.handle'),('标题','p.title'),('播放','p.views'),('点赞','p.likes'),('评论','p.comments_count'),('作品ID','p.platform_post_id'),('链接','p.url'),('首次记录','p.first_seen')]),
 '历史评论':('comments s join posts p using(post_id) join accounts a using(account_id)','s.created_at',
    [('评论时间','s.created_at'),('平台','a.platform_code'),('账号','a.handle'),('原文','s.text'),('点赞','s.like_count'),('情绪','s.sentiment'),('标题','p.title'),('作品ID','p.platform_post_id'),('链接','p.url')]),
 '采集批次':('runs s','s.started_at',[('开始','s.started_at'),('结束','s.finished_at'),('状态','s.status'),('请求数','s.api_calls'),('批次','s.id')])
}
def read(d):
    if not has_source():raise ValueError('此工作空间尚未导入历史库。')
    with reader(LEGACY) as db:
        native=bool(db.execute("select 1 from sqlite_master where type='table' and name='inventory'").fetchone())
        info=json.loads(db.execute("select doc from inventory").fetchone()[0]) if native else {}
        sheets={'飞书 · '+n.removeprefix('矩阵运营·'):n for n,v in info.get('sheets',{}).items() if v[1]}
        name=d.get('name') or '账号快照'
    import alignment
    snapshot=LEGACY
    if alignment.present():
        with reader(alignment.source()) as fresh:
            meta=json.loads(fresh.execute('select doc from inventory').fetchone()[0])
            info.setdefault('sheets',{}).update(meta['sheets'])
            if name in sheets and sheets[name] in meta['sheets']:
                snapshot=alignment.source()
                info['feishu_at']=meta['feishu_at']
                info['calendar']=None
                info['fresh']=True
    root=feed.source()
    with reader(snapshot if name in sheets else root) as db:
        if root!=LEGACY and name not in sheets:
            info['calendar']=feed.inventory(db)
            info['live']=True
            info['tables']={t:db.execute('select count(*) from '+t).fetchone()[0] for t in ('account_snapshots','post_snapshots','accounts','posts','comments','runs','follower_period_results')}
        where=[];args=[]
        q=str(d.get('term','')).strip()[:100]
        day=str(d.get('day',''))
        offset=max(0,int(d.get('page') or 0))*50
        if name in sheets:
            source='sheets';where=["title=?","fields<>'{}'"];args=[sheets[name]]
            if q:where.append("instr(lower(fields),lower(?))>0");args.append(q)
            fields='fields';sort='rowid';calendar=False
        elif name in RAW:
            source,sort,columns=RAW[name]
            fields=','.join(col+' as "'+title+'"' for title,col in columns)
            calendar=True
            if day:
                where.append("date("+sort+",'+8 hours')=?");args.append(date.fromisoformat(day).isoformat())
            if q:
                search=[col for title,col in columns if title in ('账号','昵称','标题','平台','作品ID','原文','批次')]
                where.append('('+' or '.join('instr(lower('+col+'),lower(?))>0' for col in search)+')')
                args.extend([q]*len(search))
        else:raise ValueError('请重新选择历史资料。')
        tail=' from '+source+(' where '+' and '.join(where) if where else '')
        count=db.execute('select count(*)'+tail,args).fetchone()[0]
        rows=query(db,'select '+fields+tail+' order by '+sort+' desc limit 50 offset ?',(*args,offset))
        if not calendar:rows=[json.loads(r['fields']) for r in rows]
        result=[]
        for r in rows:
            if calendar:
                for k,v in list(r.items()):
                    if isinstance(v,str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)',v):
                        r[k]=datetime.fromisoformat(v).astimezone(CN).strftime('%Y-%m-%d %H:%M:%S')
            else:
                for k,v in r.items():
                    if k in ('发布时间','上次运行时间','最近成功时间','最近运行时间','发起时间','封号日期','基线日期') and type(v) in (int,float) and 10**12<v<10**13:
                        r[k]=datetime.fromtimestamp(v/1000,CN).strftime('%Y-%m-%d %H:%M:%S')
            p=str(r.get('平台') or r.get('分发平台') or '').casefold()
            p=registry.CODES.get(p,p)
            url=r.get('主页链接') or r.get('主页') or ''
            h=r.get('账号') or registry.parse_home(p,url)
            result.append(dict(fields=r,profile=registry.home(p,h,url) if h else '',video=registry.work(p,h,r.get('作品ID'),r.get('链接')) if r.get('作品ID') else ''))
        return dict(tables=list(RAW)+list(sheets),calendar=calendar,rows=result,total=count,page=offset//50,name=name,info=info)

