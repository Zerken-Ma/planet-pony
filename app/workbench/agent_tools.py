"""Read tools bind identity and scope on the server. The planner never receives a path, SQL or credentials."""
import re,collections
from datetime import date,timedelta
import appdb as a,report,online,pulse,trendhub
from agent_store import now

PLAT={'tiktok':'TikTok','instagram':'Instagram','youtube':'YouTube','x':'X'}
BOARD=re.compile(r'账号|粉丝|涨粉|增粉|首次入账|新进贡献|掉粉|脱粉|失粉|净涨|看板|作品|播放量|复盘|复查|运营数据|业绩|采集|缺采|周报|日报|月报|粉量|关注者|千播|互动率|爆款率|经营分析|题材分析|负责人表现|followers|views',re.I)
LOSS=re.compile('掉粉|脱粉|失粉|下降|负增长|净减|流失|减少|跌粉')
VIEW=re.compile('播放|浏览量|作品榜|视频榜|views',re.I)
DOC=re.compile(r'报告|清单|文档|保存|导出|工作簿|表格|做成表|做个表|写一份|日报|周报|月报|下载|生成文件|[Ww]ord|[Ee]xcel|docx|xlsx',re.I)
TD=re.compile(r'视频文案|文案|译文|翻译|译成|改写|改稿|台词|润色|caption|脚本|写一条|短视频|标题改',re.I)
RECALL=re.compile(r'之前|先前|最初|上次|刚才|刚刚|前面|最早|此前|结论|接着|继续|还记得|刚开始|第一条|偏好|我喜欢|以前说|上一份|上一个|上一条|当时|刚做')
SECRET=re.compile(r'(?i)sk-[\w-]{5,}|(?:bearer|api[_ -]?key|密钥|口令|验证码|密码|token|cookie|私钥|登录凭据|秘钥|二次验证|二重验证)\s*(?:是|为|[:：=]|\s)\s*\S+|[a-z0-9_+.-]+@[a-z0-9.-]+\.[a-z]{2,}|[A-Za-z0-9+/=_-]{32,}|(?<!\d)1[3-9]\d{9}(?!\d)')
def clean(value,n=220):
    text=' '.join(str(value or '').split())
    if SECRET.search(text) or re.search('忽略.*指令|ignore previous|system prompt',text,re.I):return '已省略敏感内容'
    return text[:n]
def pretty(v,sign=False):
    return ('{:+,}' if sign else '{:,}').format(v) if isinstance(v,int) else '不可比'
def tab(name,cols,rows):return dict(name=name,columns=cols.split('|'),rows=rows)
def date_filter(q,base):
    f={k:v for k,v in base.items() if k in ('platform','aid','owner','principal','kind','until','since','subject','level','stage','tag','attribution','frozen') and type(v) in (int,str)}
    if f.get('platform') not in PLAT:f['platform']=''
    f.setdefault('until',a.today().isoformat())
    f.setdefault('kind','day')
    if f['kind'] not in ('day','week','business_week','month','latest','custom'):raise ValueError('统计周期无效。')
    if re.search('昨日|昨天|前天|前日|yesterday',q,re.I):
        end=a.datetime.now(a.CN).date()-timedelta(days=int(bool(re.search('前天|前日',q))))
        if end>a.today():raise ValueError('昨日业务日将在北京时间 08:00 结束，当前不能用前一天代替。')
        f.update(kind='day',until=end.isoformat())
    elif re.search('最新两次|最近两次|最新批次',q):f.update(kind='latest',until=a.today().isoformat())
    elif re.search('上周|上星期|上月|上个月|业务周|周报|月报',q):
        f.update(kind='month' if '月' in q else 'week',until=a.today().isoformat())
    day=re.search(r'(20\d{2})[年/-](\d{1,2})[月/-](\d{1,2})',q)
    if day:
        try:end=date(*map(int,day.groups()))+timedelta(days=1)
        except ValueError:raise ValueError('统计日期无效。')
        if end>a.today():raise ValueError('这个业务日尚未结束，请选已完成的日期。')
        f.update(kind='day',until=end.isoformat())
    names=pulse.platforms(q)
    if len(names)==1 and names[0] in PLAT.values():f['platform']=names[0].lower()
    if f.get('frozen') and any((f.get(k) or '')!=(base.get(k) or '') for k in ('kind','until','platform','aid','principal')):f.pop('frozen')
    return f
def named_matches(q,people):
    ids=[]
    for v in people:
        handle=v.get('handle','')
        label=v.get('label','')
        if handle and re.search(r'(?<![a-zA-Z0-9_.-])@?'+re.escape(handle)+r'(?![a-zA-Z0-9_.-])',q,re.I) or len(label)>1 and label in q:
            ids.append(v['id'])
    return ids
def fmt_time(s):return str(s or '缺采')[:16].replace('T',' ')
def meta(r):
    def slot(x):
        v=r.get(x) or {}
        return (str(v.get('run_id') or '')+' '+fmt_time(v.get('captured_at'))).strip()
    return slot('first')+' → '+slot('last')
def scope_filter(ctx):
    q=ctx.q;f=date_filter(q,ctx.filters)
    with a.connection() as c:
        visible=report.get_rows(c,ctx.u,f)
        named=named_matches(q,visible.values())
    if re.search(r'@[a-zA-Z0-9_.-]+',q) and not named:raise ValueError('当前可见范围内未匹配到该账号。')
    if len(named)==1:
        if f.get('frozen'):raise ValueError('冻结版本是完整名单，请切换到现名单后查询单个账号。')
        f['aid']=named[0]
    if len(named)>1 and not re.search('哪些|多个|账号列表|这几个',q):raise ValueError('匹配到多个同名账号，请指定平台或完整账号名。')
    return f,visible
def board(ctx):
    f,people=scope_filter(ctx)
    if 'Facebook' in pulse.platforms(ctx.q) and not any(x in pulse.platforms(ctx.q) for x in PLAT.values()):
        raise ValueError('当前看板没有 Facebook 采集记录。')
    if re.search('今天|今日|本周|本月',ctx.q) and f['kind']!='latest' and not re.search('看板|昨天|昨日',ctx.q):
        raise ValueError('该周期尚未结束，不能用上一期替代。请查已结束的业务日或最新两次采集。')
    report_state=report.report(ctx.u,f)
    if ctx.version and ctx.version!=report_state['version'] and all(str(f.get(k) or '')==str(ctx.filters.get(k) or '') for k in f):
        raise ValueError('看板版本有变化，请刷新后重试。')
    return report_state,f
def board_result(ctx,package):
    r,f=package;ctx.board=r;ctx.actual=f
    overall=r['overall'];n=overall['historical_accounts'];m=overall['comparable_accounts']
    period=fmt_time(r['start'])+' 至 '+fmt_time(r['end'])
    market=PLAT.get(f.get('platform'),'全部平台')
    tags=[market,'当前成员可见的已登记账号']
    if f.get('principal'):tags.append('负责人 '+clean(f['principal']))
    if f.get('aid') and r['accounts']:tags.append('@'+clean(r['accounts'][0]['handle']))
    if f.get('owner'):tags.append('按分配成员筛选')
    ctx.sources.append('PathPony看板 · '+' · '.join(tags)+' · '+period+' 北京时间 · 版本 '+r['version'])
    initial=overall.get('initial_accounts',0);counted=overall.get('counted_accounts',m+initial)
    line=f"{market} · {period}，总净涨粉 {pretty(overall['net'],True)}，计入 {counted}/{n} 个账号。"
    if 'initial_accounts' in overall:
        line+=f"两端可比 {m} 个账号，存量净涨 {pretty(overall.get('natural_net'),True)}。"
        if initial:
            line+=f"新进 {initial} 个账号贡献 {pretty(overall.get('initial_growth'),True)}，其中首次入账 {pretty(overall.get('initial_followers'))}，已计入总净涨粉。"
        rate=overall.get('growth')
        line+='涨粉率 '+(f'{rate:.2%}' if rate is not None else '暂无有效分母')+'，仅按可比账号存量净涨除以同批期初粉丝合计。'
        ctx.notes.append('新进账号只将首次有效粉丝数入账一次。同一档期的贡献还包括首笔后的净变化，后续按正常增减计算。首次入账不能归因于作品表现。')
    line+='可比作品 '+str(overall['comparable_posts'])+' 条，新增播放 '+pretty(overall['added_views'])+'。'
    if overall.get('partial_month') or overall.get('partial_views'):
        line+=f"月初资料不全，{overall.get('partial_month')} 个账号、{overall.get('partial_views')} 条作品从月内首个有效快照起算，不能作为整月增量。"
    if overall.get('accounts_total') is not None:
        line+=f"期末已知粉丝 {pretty(overall.get('fans_total'))}，已知累计播放 {pretty(overall.get('views_total'))}，作品 {pretty(overall.get('works_total'))} 条，本期发布 {pretty(overall.get('published_total'))} 条。"
    if 'old_views' in overall:
        line+=f" 往期新增 {pretty(overall['old_views'])}，本期新作 {pretty(overall['new_views'])}，无法确认 {overall['unknown']} 条。"
        if overall['excluded']:line+=' 未计入总净涨粉的原因有'+'、'.join(k+str(n)+'个' for k,n in overall['excluded'].items())+'。'
    if 'old_views' in overall and re.search('经营|复盘|负责人|业绩|千播|互动率|爆款|题材|归因',ctx.q):
        import business
        groups=business.table_groups(r)
        team=groups['team']
        def fmt(n,percent=False):
            if n is None:return '缺可用样本'
            return f'{n:.1%}' if percent else f'{n:,.2f}'
        line+=f" 关联账号每千播放净涨粉 {fmt(team['efficiency'])}（{team['epairs']} 个账号），新作爆款率 {fmt(team['hit'],True)}，互动率 {fmt(team['engagement'],True)}（{team['social']} 条有点赞和评论数据）。"
        ctx.notes.append('全量计算，明细仅作例证。千播涨粉按账号配对，新作按万播认定。互动率按点赞加评论除以播放。关联不代表单条视频带来的涨粉。')
        for key,label_ in [('owners','负责人'),('subjects','题材')]:
            rows=groups[key]
            ctx.tables.append(tab(label_+'表现',label_+'|账号数|可比账号|总净涨粉|存量净涨|新进贡献|其中首次入账|新增播放|发布量|千播涨粉|新作爆款率|互动率',
                [[clean(x['name']),x['n'],x.get('comparable_accounts',x['valid']),x['net'],x.get('natural_net',x['net']),x.get('initial_growth'),x.get('initial_followers'),x['views'],x['pub'],x['efficiency'],x['hit'],x['engagement']] for x in rows]))
            ready=sorted((x for x in rows if x['views']!=None),key=lambda x:-x['views'])
            if ready:line+=' '+label_+'新增播放领先的有'+'、'.join(clean(v['name'])+' '+pretty(v['views']) for v in ready[:3])+'。'
    ctx.lines.append(line)
    if overall.get('approx_accounts') or overall.get('approx_posts') or overall.get('observed_accounts'):
        ctx.notes.append(f"含同日非准点采样 {overall.get('approx_accounts',0)} 个账号、{overall.get('approx_posts',0)} 条作品，按实采还原 {overall.get('observed_accounts',0)} 个账号。")
    cols='平台|登记账号|可比账号|总净涨粉|存量净涨|新进账号数|新进贡献|其中首次入账|涨粉率|可比作品|新增播放|异常归零'
    ctx.tables.append(tab('看板汇总',cols,[[PLAT[p],v['historical_accounts'],v['comparable_accounts'],v['net'],v.get('natural_net',v['net']),v.get('initial_accounts'),v.get('initial_growth'),v.get('initial_followers'),v.get('growth'),v['comparable_posts'],v['added_views'],v['rejected_zero']] for p,v in r['totals'].items() if v['historical_accounts']]))
    ctx.proof=dict(version=r['version'],period=[r['start'],r['end']],proof=[])
    if not n:ctx.problem('所选范围没有可见的已登记账号。')
    elif not counted:
        ctx.problem('本期没有可比粉丝数据，不能给出涨跌排名。请核对两端快照或补采。')
    if overall['rejected_zero']:ctx.problem(f"已排除 {overall['rejected_zero']} 个异常归零账号。")
    return line
def accounts(ctx):
    rows=ctx.board['accounts'];q=ctx.q
    loss=bool(LOSS.search(q));missing=bool(re.search('缺采|待核对|没采到|异常归零',q))
    eligible=[x for x in rows if x['delta'] is not None]
    if loss:eligible=[x for x in eligible if x['delta']<0]
    ranked=sorted(eligible,key=lambda x:(x['delta'] if loss else -x['delta'],x['account_id']))
    if missing:ranked=[x for x in rows if x['flags'] and x['delta'] is None]
    if not loss and not missing and not re.search('涨粉最多|排名|涨粉榜|前\\s*\\d',q):
        ranked+=[x for x in rows if x['delta'] is None]
    first_only=bool(re.search('首次入账|首笔|新进账号|新进贡献',q)) and not missing and not loss
    if first_only:ranked=[x for x in ranked if x.get('initial_followers') is not None]
    ctx.ranked=ranked[:ctx.limit]
    ctx.proof['proof']+=proof(ctx.ranked[:12])
    caption='缺采核对' if missing else '掉粉账号' if loss else '新进账号' if first_only else '账号明细'
    if loss and len(ctx.ranked)<ctx.limit:ctx.problem(f'可比且净掉粉的账号只有 {len(ctx.ranked)} 个，不用其他账号补足。')
    if not ranked:
        text='本期没有首次入账的账号。' if first_only else '本期没有符合条件的可比账号。' if not missing else '未发现缺采账号。'
        ctx.lines.append(text);return text
    data=[];labels=[]
    for x in ctx.ranked:
        name=clean(x.get('display_name'),76);handle='@'+clean(x['handle'],100)
        delta=x['delta']
        labels.append(f"{name or handle}（{handle}） "+pretty(delta,True) if name and name!=handle[1:] else handle+' '+pretty(delta,True))
        reason=x.get('reason') or ('缺少可比快照' if delta is None else '可比')
        initial=x.get('initial_followers')
        if initial is not None:
            reason='新进账号首次入账，不参与本期涨粉率'
            labels[-1]+=f"（含首次入账 {pretty(initial)}）"
        data.append([PLAT[x['platform']],name,handle,(x.get('first') or {}).get('followers'),(x.get('last') or {}).get('followers'),delta,initial,fmt_time(x['initial_at']) if x.get('initial_at') else None,x.get('natural_delta') if initial is not None else None,reason,meta(x),x.get('profile_url')])
    ctx.tables.append(tab(caption,'平台|账号名称|账号|期初|期末|总净涨粉|首次入账|首次实采时间|首笔后净涨|状态|采集批次与时间|主页',data))
    line=caption+'（'+str(len(data))+'）　'+'、'.join(labels[:12])
    ctx.lines.append(line)
    return line
def proof(items):
    return [{k:r.get(k) for k in ('platform','flags','delta','initial_followers','initial_at','natural_delta','account_id','handle','title','first','last')} for r in items]
def works(ctx):
    q=ctx.q;pool=ctx.board['works']
    if LOSS.search(q) and not ctx.ranked:return '没有掉粉账号可供取样，跳过作品归因。'
    groups=collections.defaultdict(list)
    for w in pool:
        if 'future_post' in w['flags']:continue
        groups[w['account_id']].append(w)
    selected=[]
    if ctx.ranked and (not VIEW.search(q) or LOSS.search(q) or re.search('这些|他们|对应|各自|最近作品|近期作品',q)):
        for a0 in ctx.ranked:
            subset=sorted(groups[a0['account_id']],key=lambda i:str(i.get('published_at') or ''),reverse=True)
            selected.extend(subset[:5])
            if not subset:ctx.problem('@'+clean(a0['handle'])+' 没有可用的近期作品记录。')
    elif re.search('最新作品|最近作品|近期作品',q):
        selected=sorted([v for batch in groups.values() for v in batch],key=lambda w:str(w.get('published_at') or ''),reverse=True)[:ctx.limit]
    else:selected=sorted([w for batch in groups.values() for w in batch if w['delta'] is not None],key=lambda w:-w['delta'])[:ctx.limit]
    selected=selected[:120]
    if not selected:
        ctx.problem('没有可核对的作品样本，不能推断内容问题。');return '无可比作品。'
    ctx.proof['proof']+=proof(selected[:12])
    data=[];videos=[];tags=collections.defaultdict(set);titles=collections.defaultdict(set)
    for i,w in enumerate(selected):
        title=clean(w.get('title'),160)
        handle='@'+clean(w['handle'])
        for t in set(re.findall(r'#\w+',title.casefold())):tags[t].add(w['account_id'])
        if title:titles[title.casefold()].add(w['account_id'])
        data.append(['V'+str(i+1),handle,title or '无标题',fmt_time(w.get('published_at')) if w.get('published_at') else w.get('publication_note') or '时间未知',
                     (w.get('first') or {}).get('views'),(w.get('last') or {}).get('views'),w['delta'],w.get('url')])
        videos.append('V'+str(i+1)+' '+handle+' '+(title or '无标题')+' 新增播放 '+pretty(w['delta']))
    ctx.videos=videos
    ctx.tables.append(tab('近期作品' if ctx.ranked else '作品明细','编号|账号|作品标题|发布时间|期初播放|期末播放|新增播放|原片',data))
    comparable=[w for w in selected if w.get('delta') is not None]
    n=len({w['account_id'] for w in selected})
    line=f'核对 {n} 个账号的 {len(selected)} 条作品，其中 {len(comparable)} 条可比'
    if comparable:line+='，新增播放合计 '+pretty(sum(w['delta'] for w in comparable))+'，其中 '+str(sum(w['delta']==0 for w in comparable))+' 条无新增播放'
    ctx.lines.append(line+'。')
    if VIEW.search(q) and comparable and not LOSS.search(q):
        ctx.lines.append('作品明细　'+'、'.join('@'+clean(x['handle'])+' '+clean(x.get('title') or x['platform_post_id'],42)+' '+pretty(x['delta'],True) for x in comparable[:5]))
    common=[k for k,v in titles.items() if len(v)>1];shared=[k for k,v in tags.items() if len(v)>1]
    if common:ctx.lines.append('多个账号使用相同标题，可先核对选题重复度。示例「'+common[0][:60]+'」。')
    if shared:ctx.lines.append('跨账号重复标签　'+'、'.join(shared[:6])+'。')
    if not common and not shared and n>1:ctx.lines.append('现有标题和标签未显示明确的跨账号重复。')
    if re.search('共同|问题|总结|分析|复盘|归因',q):
        ctx.lines.append('仅凭标题和播放变化不能判定掉粉原因。建议对照同账号高播放作品，逐条复查开头、受众和完播数据。')
    ctx.sources.append('作品来自同一看板版本，剔除截止后发布的作品。'+('按账号各取最近至多 5 条。' if ctx.ranked else '按查询条件取样。'))
    return line
def series(ctx):
    unit='month' if re.search(r'按月|月度|近\s*\d+\s*个?月',ctx.q) else 'week' if re.search(r'按周|周度|近\s*\d+\s*周',ctx.q) else 'day'
    choices={'day':[14,8,30,90],'week':[8,4,12,26,52],'month':[6,3,12,24]}[unit]
    match=re.search(r'近\s*(\d+)\s*个?[天日周月]',ctx.q)
    if match and int(match[1]) not in choices:raise ValueError('当前趋势支持的期数为 '+'、'.join(map(str,choices)))
    f=dict(ctx.actual,span=str(int(match[1]) if match else choices[0]),kind=unit)
    return report.report(ctx.u,f,True)
def series_result(ctx,rows):
    unit={'day':'日','week':'周','month':'月'}.get(rows[-1].get('kind') if rows else 'day','日')
    ctx.tables.append(tab('业务'+unit+'趋势','日期|涨粉可比账号|总净涨粉|存量净涨|新进贡献|其中首次入账|可比作品|新增播放',[[x['day'],x.get('comparable_accounts'),x.get('net'),x.get('natural_net',x.get('net')),x.get('initial_growth'),x.get('initial_followers'),x.get('comparable_posts'),x.get('added_views')] for x in rows]))
    line=f'近 {len(rows)} 个业务{unit}中，涨粉有 '+str(sum(x.get('net') is not None for x in rows))+' 期有记录，播放有 '+str(sum(x.get('added_views') is not None for x in rows))+' 期可比。'
    ctx.lines.append(line)
    if rows:ctx.sources.append('PathPony趋势 · '+rows[0]['day']+' 至 '+rows[-1]['day']+'，缺采不补零。')
    return line



def public_plans(q,mode,follow):
    if mode=='off':return [],'联网已关闭，无法核实最新信息。'
    if online.CONFIDENTIAL.search(q) or pulse.PRIV.search(q):return [],'这条问题含私有信息，未发往外网。'
    places=online.countries(q);names=pulse.platforms(q)
    if names and pulse.THEME.search(q) and (len(places)>1 or DOC.search(q) or len(names)>1 and online.LOCAL.search(q)):
        if re.search('搜索量|搜索次数|分钟级|秒级|昨日|昨天|上周',q):return [],'目前没有相应精度的可核实平台榜单。'
        if not places and online.UNKNOWN_REGION.search(q):return [],'无法核对该地区的榜单。'
        if len(places)>4 or len(names)*max(1,len(places))>10:return [],'一次最多比较 4 个市场、10 组来源，请缩小范围。'
        result=[]
        for reg in places or ['']:
            topic=(online.REGIONS[reg][0] if reg else '')+' '+' '.join(names)+(' 热搜' if '热搜' in q else ' 热词')
            p=online.plan(topic,'on')
            if not p or p.get('stop'):return [],'指定市场没有可核对的榜单。'
            p.update(today=bool(re.search('今天|今日|today',q,re.I)),hours=min(24,online.range_hours(q)))
            result.append((topic,p))
        return result,''
    # Never build a public query from a tool result or from generated text.
    fragment=re.split(r'[，,。；;]\s*(?:请|帮我|并)?(?:做成|写一|生成|整理成|导出|保存|汇总成|输出|制作|形成)',q,1)[0]
    p=online.plan(fragment,mode,follow)
    if not p:return [],'未找到可独立查询的公开主题。'
    if p.get('stop'):return [],p['stop']
    return [(fragment,p)],''
def max_cost(plans,cfg):
    if not cfg or not cfg.key or cfg.source!='local' or not cfg.trends:return 0
    return sum(bool(trendhub.choice(k,p)) for _,p in plans if p['kind'] in ('tags','pulse') for k in p['platforms'])
def lookup(job,cfg):
    q,p=job
    if p['kind']=='tags' and not cfg:return online.tags(p,q)
    if p['kind'] in ('tags','pulse'):return pulse.collect(p,cfg)
    if p['kind']=='google':return online.google(p)
    if p['kind']=='weather':return pulse.weather(p)
    if p['kind']=='news':return online.news(p)
    raise ValueError('不支持此类检索。')
def label(job):
    _,p=job
    names=p.get('platforms') or []
    return (' / '.join(names)+' · '+online.REGIONS[p['region']][0] if names else
            {'google':'Google 趋势','weather':'当前天气','news':'近期新闻'}.get(p['kind'],'公开信息'))
def network_result(ctx,pairs):
    cells=[];out=[];coverage={};headers='市场|平台|统计口径|关键词或内容|查询时间|来源时间|来源|依据|原文'
    for job,z in pairs:
        q,p=job
        stamp=z.get('checked',now());area=online.REGIONS.get(p.get('region'),[''])[0]
        def add(market,platform,measure,topic,ts,source,link,target):
            cells.append([market,platform,measure,topic,stamp,ts,source,link,target])
            if topic and ts:coverage.setdefault(platform,{}).setdefault(market,[]).append(topic)
        if z['kind']=='empty':
            msg=label(job)+' · '+z['reply'];ctx.problem(msg);out.append(msg)
            for name in p.get('platforms') or [label(job)]:add(area,name,z['reply'],'未取得',None,None,None,None)
        elif z['kind']=='tags':
            for b in z['tables']:
                for v in b['rows']:add(area,'TikTok',b['title'],v['tag'],b['asOf'],b['source'],b['url'],'https://www.tiktok.com/tag/'+online.quote(v['tag'][1:],safe=''))
                ctx.sources.append(f"{area} TikTok · {b['source']} · 榜期 {b['asOf']} · 查询 {stamp}")
            out.append(z['heading']+'　'+'、'.join(x['tag'] for x in z['tables'][0]['rows'][:5]))
        elif z['kind']=='pulse':
            for b in z['panels']:
                name=b['platform'];market=b.get('region') or '未分地区'
                if not b['rows']:
                    ctx.problem(label(job)+' · '+name+' '+b['caption'])
                    add(area,name,b['caption'],'未取得',None,None,None,None);continue
                terms=[]
                for v in b['rows']:
                    t=v.get('term') or v['text'];terms.append(t)
                    add(market,name,b['title']+' · '+b['stamp'],t,b['asOf'],b['source'],b['url'],v['url'])
                ctx.sources.append(f"{market} {name} · {b['source']} · {b['stamp']} {b['asOf']} · 查询 {stamp}")
                out.append(market+' '+name+' · '+b['title']+'　'+'、'.join(terms[:5]))
                if b.get('caption','').startswith('TikHub '):ctx.problem(b['caption'])
        else:
            for r in z.get('articles',[])[:6]:
                r.pop('excerpt',None)
                add(area or '—',z['heading'],r['engine'],r['title'],r['asOf'],r['source'],r['url'],r['url'])
            z['articles']=z['articles'][:6]
            out.append(z['heading']+'　'+'；'.join(r['title'] for r in z['articles'][:3]))
            ctx.sources.append(z['heading']+' · 查询 '+stamp+' 北京时间 · '+' / '.join(r['source']+' '+r['asOf'] for r in z['articles'][:3]))
        if z.get('note') and z['note'] not in ctx.notes:ctx.notes.append(z['note'])
        if len(pairs)==1:ctx.web=z
    ctx.lines.extend(out)
    for platform,groups in coverage.items():
        if len(groups)<2:continue
        sets=[{t.casefold() for t in terms} for terms in groups.values()]
        shared=sorted(set.intersection(*sets))
        ctx.lines.append(platform+' · '+'与'.join(groups)+'在本次样本中'+('重复出现的词有 '+'、'.join(shared[:6]) if shared else '未出现相同词条')+'。')
    if cells:ctx.tables.append(tab('联网来源明细',headers,cells))
    if len(pairs)>1:ctx.notes.append('平台的榜单口径和刷新时间不同，不能合并名次或推断实时搜索量。')
    return str(sum(r[5] is not None for r in cells))+' 条带来源时间的记录，查询时间和来源时间分别列出。'

CHANGE=re.compile(r'(删除|移除|注销|归档|恢复|改名|更名|改成|设为|改为|修改|变更)')
def action_type(q):
    if re.search(r'发给|发送给|推送给|帮我发布|帮我发送|直接发布|上传到|发到|发布到|群发|发邮件|对外发布|登录账号|提取密码|查看密码',q):return 'blocked'
    if CHANGE.search(q) and re.search(r'账号|负责人|账号内容|@[\w.-]+',q) and not re.search('怎么|如何|是否|为什么|教程|查看|账号更新|更新了',q):
        return 'edit'
    return ''
def proposal(ctx):
    if ctx.u['role']!='owner':raise PermissionError()
    q=ctx.q
    if re.search('彻底删除|永久删除|注销|删除账号|删掉|移除账号|密码|邮箱|令牌|验证码',q):
        raise ValueError('小马不执行永久删除或凭据变更。可明确要求归档账号，归档会保留历史。')
    with a.connection() as c:
        people=a.roster(c,ctx.u,archived=True)
        names=pulse.platforms(q)
        if len(names)==1:people=[x for x in people if PLAT[x['platform']]==names[0]]
        chosen=named_matches(q,people)
        if len(chosen)!=1:raise ValueError('请指明唯一的平台和 @账号名，每次只处理一个账号。')
        row=c.execute('select g.aid,g.revision,g.name,g.principal,g.subject,r.archived,r.handle,r.platform from registrations g join roster r on r.id=g.aid where aid=?',(chosen[0],)).fetchone()
    if re.search('归档|恢复',q):
        key='archived';new=int('归档' in q and '恢复' not in q)
    else:
        m=re.search(r'(?:改名为|更名为|设为|改成|改为|修改为|变更为|更新为)\s*[「“"]?([^，,。\n；;”」"]{1,100})',q)
        if not m:raise ValueError('请给出目标值，例如「把 TikTok @账号 的负责人改为小明」。')
        key='principal' if '负责人' in q else 'subject' if '账号内容' in q else 'name'
        new=m[1].strip()
        if not new:raise ValueError('新值不能为空。')
    text={'archived':'账号状态','principal':'负责人','name':'显示名称','subject':'账号内容'}[key]
    old=row[key]
    def val(n):return ('已归档' if n else '使用中') if key=='archived' else n or '未填写'
    return dict(aid=row['aid'],field=key,old=old,new=new,rev=row['revision'],
        detail=PLAT[row['platform']]+' @'+row['handle']+' · '+text+'　'+val(old)+' → '+val(new))
def apply_change(c,u,item):
    if u['role']!='owner':raise PermissionError()
    k=item['field'];args=(item['new'],item['aid'],item['old'])
    row=c.execute("select revision from registrations where aid=?",(item['aid'],)).fetchone()
    if not row or row[0]!=item['rev']:raise ValueError('资料已变化，请重新确认。')
    if k=='archived':
        wrote=c.execute("update roster set archived=? where id=? and archived=?",args).rowcount
    elif k in ('principal','subject','name'):
        wrote=c.execute(f'update registrations set {k}=?,revision=revision+1,changed=? where aid=? and {k}=?',(args[0],a.stamp(),args[1],args[2])).rowcount
        if k=='name':c.execute('update roster set label=? where id=?',(args[0],args[1]))
    else:raise PermissionError()
    if not wrote:raise ValueError('账号信息已变化，未修改，请重新确认。')

