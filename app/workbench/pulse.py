"""Dated platform sources and public live observations. No database or model access."""
import re,json,html
from datetime import datetime,timezone,timedelta
from urllib.parse import quote,urlencode
import online as w

TT='TikTok'
IG='Instagram'
YT='YouTube'
YT_SOURCE='YouTube Data API v3'
FB='Facebook'
X='X'
ALIASES={
 TT:w.TIK,
 IG:re.compile(r'instagram|(?<![a-z0-9])(?:ins|ig)(?![a-z0-9])|照片墙',re.I),
 YT:re.compile(r'you\s*tube|油管|(?<![a-z0-9])yt(?![a-z0-9])',re.I),
 FB:re.compile(r'facebook|脸书|臉書|(?<![a-z0-9])fb(?![a-z0-9])',re.I),
 X:re.compile(r'twitter|推特|(?<![a-z0-9])x(?![a-z0-9])',re.I)}
NEWS_NAMES={X:'Twitter',FB:'Facebook',YT:'YouTube',IG:'Instagram',TT:'TikTok'}
THEME=re.compile(r'都在讨论|火的话题|什么火|火什么|搜什么|大家在看|什么在火|火爆|话题榜|最红|热搜|热点|热词|热榜|熱門|最热|最火|爆火|热门|标签|火什么|趋势|流行|热度|爆款|关键词|关键字|话题|相关词|搜索建议|搜索联想|联想词|推荐词|热帖|火的|火了|在火|热議|熱[搜榜詞點]|trending|hashtags?|trends?|keywords?|popular|hot\s*words?|viral|search suggestions',re.I)
GROUP=re.compile(r'(?:各个?|这几[个家]?|全部|全网|其他|多个|五大|五个|跨|不同|所有)平台')
PRIV=re.compile(r'内部|私信|客户|合同|素材库|销售额|营业额|订单|手机号|实名|机密|员工|账号[名为]|账号ID|工作空间|[a-z0-9-]+\.(?:com|net|io|org|cn|me|app)\b',re.I)
MINUTES=re.compile(r'(\d+)\s*(?:分钟|minutes?)|刚刚|分钟级|秒级|每秒|此时此刻',re.I)
MORE=re.compile('呢|换成|换[个到]|再查|再搜|刷新|更新一下|还有|那边|再看|怎么样')
def platforms(q):
    found=[(m.start(),k) for k,a in ALIASES.items() if (m:=a.search(q))]
    if not found and GROUP.search(q):return [TT,IG,YT,X,FB]
    return [k for _,k in sorted(found)]
def seed_for(q,names):
    if len(names)!=1 or names[0] not in (YT,IG):return ''
    v=re.search(r'[“「『"‘](.{1,42}?)[”」』"’]|(?:查|搜索)?(?:关键词|搜索词|词根|主题|关于|围绕|联想词|推荐词|种子词|搜索建议|相关标签|标签搜索|建议词)\s*[:：为是]?\s*([\w +\-]{2,42}?)(?=的|有哪|有何|[，。?!？,]|$)',q,re.I)
    if v:term=(v[1] or v[2]).strip()
    else:
        term=ALIASES[names[0]].sub(' ',q)
        term=w.RECENT.sub(' ',term)
        for code in w.countries(q):term=re.sub(w.REGIONS[code][2],' ',term)
        term=re.sub(r'搜索建议|联想词|热词|热搜|关键词|话题|标签|相关|推荐词|最近|搜一下|帮我|查一下|请问|推荐|有哪些|有什么|平台|热门|近期|搜索|建议|找一下|查一查|有什么|今日|看看|查下|搜索联想|最火|火的|火了|热度|趋势|最热|排名|榜单|排行榜|前\d+|trends?|trending|hashtags?|keywords?', ' ',term,flags=re.I).strip(' 的?？呢。!,，:：# ')
    term=re.sub('^上(?:的)?|^上面|^那|^上的|^近期','',term).strip(' 的')
    if not re.fullmatch(r'[\w\-\+ ]{2,36}',term) or term.casefold() in ('shorts','reels','最近','如何','有哪','哪些','推荐','现在','有啥','具体','给我','看看','都在','什么','视频','爆款','内容','还有','热点','热门','话题','有没有','有那些','热榜','热帖','热度','火什么','在火','today','latest','popular'):return ''
    if re.search('什么|多少|最新|怎么样|如何|有没|换一|的|看看|排行|那|全网|近期|刚刚|推荐|[0-9]{6}',term):return ''
    return term
def route(q,last,places,force):
    names=platforms(q)
    history=[t for t in last.get('platforms',[]) if t in ALIASES] if isinstance(last.get('platforms'),list) else []
    was_trend=last.get('kind') in ('tags','pulse')
    remainder=q
    for name in names:remainder=ALIASES[name].sub(' ',remainder)
    for code in places:
        _,slug,words=w.REGIONS[code]
        remainder=re.sub(words+r'|'+slug.replace('-','[ -]')+r'|(?<![A-Za-z])'+code+r'(?![a-zA-Z])',' ',remainder,flags=re.I)
    remainder=re.sub(r'看看|换成|换到|换个|查查|再查|再看|查一下|再搜|刷新|更新一下|还有|那边|怎么样|怎么说|如何|那|呢|吗|呀|的|区|也|这边|再|呢|吧|[？?。，！!、\s]','',remainder)
    implicit=bool(was_trend and len(q)<45 and not remainder and (names or places or MORE.search(q)))
    if not names and implicit and history and last.get('kind')=='pulse':names=list(dict.fromkeys(history))[:5]
    if not names and implicit and last.get('kind')=='tags':names=[TT]
    if not names:return None
    if not (THEME.search(q) or implicit or w.HOT.search(q)) or w.MUSIC.search(q) or (w.MISC.search(q) and not re.search('热词|热搜|标签|hashtag',q,re.I)):return None
    if re.search('昨天|昨日|前天|上周|上个月|yesterday|last week',q,re.I):
        return {'stop':'当前趋势渠道不提供指定历史时点的榜单，未用今天的数据代替。可查最新趋势，或改问该日期的公开新闻。'}
    if len(places)>1 or not places and w.UNKNOWN_REGION.search(q):
        return {'stop':'这里没有该地区或多个地区的相同口径榜单，请单独指定一个市场。'}
    if re.search('搜索量|指数|搜索次数|搜索热度值|全站排名',q):
        return {'stop':'目前没有可核实的站内搜索量。可以查热门标签、地区趋势或热门视频。'}
    region=places[0] if places else last.get('region') if implicit and last.get('region') in w.REGIONS else 'US'
    req=re.search(r'(?:前|top\s*|给我|选出)\s*(\d{1,2})',q,re.I)
    seed=seed_for(q,names) if re.search(r'联想|推荐词|搜索建议|关键词|相关|标签|热词|话题|搜索词',q) and not implicit else ''
    if not seed and names in ([YT],[IG]) and re.search('搜索建议|搜索联想|推荐词|标签搜索|相关标签|联想词',q):
        return {'stop':'可以问「YouTube 热门视频」或「IG 相关标签：coffee」。YouTube 官方热门视频榜不提供搜索联想。'}
    if seed and re.search('账号|邮箱|客户|[0-9]{6}|[a-zA-Z0-9_]{21}',seed,re.I):return {'stop':'请使用简短的公开搜索词。'}
    return dict(kind='pulse',platforms=names,region=region,default=not places and not (implicit and last.get('region') and last.get('default') is not True),
                hours=min(24,w.range_hours(q)),today=bool(re.search(r'今[天日]|today',q,re.I)),
                daily=bool(re.search('热搜|趋势搜索|搜索热词|每日搜索',q)),minute=bool(MINUTES.search(q)),
                cap=max(1,min(10,int(req[1]))) if req else 3 if len(names)>1 else 5,seed=seed,
                related=bool(seed and re.search(r'推荐词|搜索建议|联想词|搜索联想|搜索词|相关标签|查标签|标签搜索',q)))
def safe_text(s,limit=160):
    if not isinstance(s,str):return ''
    s=w.clean(s)
    if not s or len(s)>limit or re.search(r'(?i)[<>\u202a-\u202e\u2066-\u2069]|https?:|www\.|ignore previous|system prompt|忽略.*指令',s):return ''
    return s
def row(label,url,detail=''):
    return dict(text=label,url=url,detail=detail)
def card(p,platform,title,source,url,stamp,rows,caption='',label='更新',region=None):
    if not w.valid_stamp(stamp,w.clock(),p):raise ValueError()
    unique={}
    for r in rows:
        if r and safe_text(r['text']):unique.setdefault(r['text'].casefold(),r)
    if not unique:raise ValueError()
    return dict(platform=platform,title=title,source=source,url=url,asOf=w.bj(stamp)[:16],
                stamp=label,caption=caption,rows=list(unique.values())[:p['cap']],region=region or '')
def market(p):
    return w.REGIONS[p['region']][0]+('（默认）' if p['default'] else '')
def search_link(name,s):
    if name==IG:return 'https://www.instagram.com/explore/search/keyword/?q='+quote(s.lstrip('#'),safe='')
    if name==YT:return 'https://www.youtube.com/results?search_query='+quote(s,safe='')
    if name==X:return 'https://x.com/search?q='+quote(s,safe='')
    if name==TT:return 'https://www.tiktok.com/search?q='+quote(s,safe='')
    raise ValueError()
def x_public(p):
    url='https://trends24.in/'+w.REGIONS[p['region']][1]+'/'
    doc=w.get(url)
    if not re.search(r'canonical["\']?\s+href=["\']?'+re.escape(url)+r'["\s>]',doc):raise ValueError()
    for ts,body in re.findall(r'data-timestamp=["\']?([\d.]+)["\']?>[^<]*</h3>\s*<ol class=["\']?trend-card__list["\']?>(.*?)</ol>',doc,re.S):
        dt=datetime.fromtimestamp(float(ts),w.UTC)
        if not w.valid_stamp(dt,w.clock(),p):continue
        values=[safe_text(v,85) for v in re.findall(r'class=["\']?trend-link["\']?>([^<]+)</a>',body)]
        return card(p,X,'地区趋势','Trends24',url,dt,[row(v,search_link(X,v)) for v in values if v],
                    '按该时段的榜单顺序展示。',region=market(p))
    raise ValueError()
def yt_public(p):
    # Only request a regional chart. No chat text is sent to the API.
    import yt_official
    region=p['region']
    if region not in w.REGIONS or not re.fullmatch('[A-Z]{2}',region):raise ValueError()
    doc=yt_official.get('videos',dict(part='snippet',chart='mostPopular',regionCode=region,
                                 maxResults=50,fields='items(id,snippet(title))'))
    dt=w.clock()
    seed=p.get('seed','').casefold()
    entries=[]
    seen=set()
    for item in doc.get('items') or []:
        if not isinstance(item,dict) or not isinstance(item.get('snippet'),dict):continue
        video=item.get('id')
        if not isinstance(video,str) or not re.fullmatch('[A-Za-z0-9_-]{11}',video) or video in seen:continue
        title=safe_text(item['snippet'].get('title'))
        if not title or seed not in title.casefold():continue
        seen.add(video)
        entries.append(row(title,'https://www.youtube.com/watch?v='+video))
    note='官方榜单涵盖音乐、电影和游戏。时间为查询时间，未提供榜单更新时间或搜索量。'
    if seed:note+='仅在最多 50 条热门视频标题中筛选，未查询搜索联想。'
    return card(p,YT,'热门视频 · 音乐、电影和游戏',YT_SOURCE,'https://www.youtube.com/',dt,entries,
                note,label='响应',region=market(p))

def yt_assistant(p):
    # Team members consume only an already synchronized, dated official chart.
    import syncdesk
    if syncdesk.collector():return yt_public(p)
    import hotboard
    seed=p.get('seed','').casefold()
    for board in hotboard.status()['groups']:
        if board['code']!='youtube' or not hotboard.official_board(board):continue
        if board.get('region')!=w.REGIONS[p['region']][0]:continue
        dt=datetime.strptime(board['asOf'],'%Y-%m-%d %H:%M').replace(tzinfo=w.CN)
        if not w.valid_stamp(dt,w.clock(),p):continue
        entries=[row(r['text'],r['url']) for r in board['rows'] if seed in r['text'].casefold()]
        return card(p,YT,'热门视频 · 音乐、电影和游戏',YT_SOURCE,board['url'],dt,entries,
                    '团队已同步的官方热门视频。时间为采集机查询时间，关键词仅筛选标题。',
                    label='响应',region=market(p))
    raise ValueError()
def ig_public(p):
    if not p['default']:raise ValueError()
    url='https://superkreator.ai/trending'
    doc=w.get(url)
    m=re.search(r'Updated ([a-zA-Z]+ \d+, \d{4}), (\d+):(\d+) (AM|PM) UTC\.',doc)
    if not m:raise ValueError()
    dt=w.date_en(m[1]).replace(hour=int(m[2])%12+12*(m[4]=='PM'),minute=int(m[3]))
    # Explicitly skip the page's illustrative hero list.
    boards=doc.split('id="tr-boards-title"',1)[1].split('tr-note',1)[0]
    entries=[]
    for name,body in re.findall(r'([^<>]+)</h3>\s*<ul>(.*?)</ul>',boards,re.S):
        labels={'Rising this week':'上升','Popular this week':'热门','Top engagement':'互动','New this week':'新增'}
        if name not in labels:continue
        for val,n in re.findall(r'<b>#(?:<!-- -->)?([^<]+)</b><span>([\d,]+) posts? · [\d,]+ creators?</span>',body):
            try:term=w.tag(html.unescape(val))
            except ValueError:continue
            entries.append(row(term,search_link(IG,term),labels[name]+' · '+n+' 帖'))
    return card(p,IG,'近 7 天创作者标签','SuperKreator',url,dt,entries,'未分地区。来自该服务的创作者样本，不代表全站排名。')



def extract_tiktok(p,fn):
    sample=fn(p['region'])
    if not w.valid_stamp(sample['at'],w.clock(),p,sample['day']):raise ValueError()
    rows=[row(x['tag'],'https://www.tiktok.com/tag/'+quote(x['tag'][1:],safe='')) for x in sample['rows'][:p['cap']]]
    at=sample['at'].strftime(w.DAY) if sample['day'] else w.bj(sample['at'])[:16]
    return dict(platform=TT,title=sample['scale'],region=market(p),source=sample['source'],
                url=sample['url'],stamp='榜期' if sample['day'] else '更新',asOf=at,rows=rows,
                caption='热门标签，未核实站内搜索量。')
def public(name,p,fn):
    return name,'public',fn(p)
def coverage(name,p,mode):
    term=NEWS_NAMES[name]
    code=p['region']
    query=term+(' '+p['seed'] if p.get('seed') else '')
    if not p['default']:query+=' '+(w.REGIONS[code][1].replace('-',' ') if mode=='en' else w.REGIONS[code][0])
    a=w.news_items(dict(p,topic=query),mode)
    if not p['default']:
        a=[x for x in a if code in w.countries(x['title'])]
    def match(x):
        t=x['title'].casefold()
        return ALIASES[name].search(t) and not re.search(r'(?i)^(?:advertisement|sponsored|广告)',t) and (not p.get('seed') or p['seed'].casefold() in t)
    return name,'news',[x for x in a if match(x)]
def articles(p,name,data):
    items=sorted([i for part in data for i in part if w.valid_stamp(i['at'],w.clock(),p)],key=lambda x:x['at'],reverse=True)
    if not items:return
    publishers=set();rows=[]
    for a in items:
        if a['source'].casefold() in publishers:continue
        publishers.add(a['source'].casefold())
        rows.append(row(a['title'],a['url'],a['source']+' · '+w.bj(a['at'])[5:16]))
    if not rows:return
    return card(p,name,'公开报道'+(' · '+p['seed'] if p.get('seed') else ''),'Google 新闻',rows[0]['url'],items[0]['at'],rows,
                '仅供了解报道话题。没有取得该平台的站内热词榜。','最新发表')
def unavailable(name,reason):
    return dict(platform=name,title='暂无可核实的结果',rows=[],caption=reason)
def collect(p,cfg=None):
    import trendhub as hub
    if p['minute']:return w.missing('这些趋势来源无法核实分钟级的变化。')
    tasks=[];hubs=set();eligible=set();names=p['platforms']
    for name in names:
        op=hub.choice(name,p)
        if op and not (p.get('hours')<24 and name in (TT,IG) and not p.get('related')):
            eligible.add(name)
            if cfg and cfg.source=='local' and cfg.trends and cfg.key:
                tasks.append((hub.query,(name,p,cfg,op)));hubs.add(name)
        if name==TT:
            reg=p['region']
            for fn,ok in ((w.tksample,reg in w.SAMPLE),(w.sourcevine,reg!='IN'),(w.slashloop,reg=='US')):
                if ok:tasks.append((public,(name,p,lambda pp,fn=fn:extract_tiktok(pp,fn))))
        elif name==IG and p['default'] and not p['seed']:tasks.append((public,(name,p,ig_public)))
        elif name==X:tasks.append((public,(name,p,x_public)))
        elif name==YT:tasks.append((public,(name,p,yt_assistant)))
        if name==FB or name==IG and not p['default'] or name!=YT and p['seed'] and not p['related']:
            for mode in ('en','zh'):tasks.append((coverage,(name,p,mode)))
    received=w.jobs(tasks,11)
    cards=[]
    for name in names:
        data=[(t,z) for k,t,z in received if k==name]
        first=lambda k:next((z for t,z in data if t==k),None)
        picked=first('hub')
        warning=''
        if not picked and name in hubs:warning=first('error') or 'TikHub 本次未及时返回。'
        if not picked:
            pub=[z for t,z in data if t=='public']
            if pub:picked=max(pub,key=lambda c:c['asOf'])
            else:picked=articles(p,name,[z for t,z in data if t=='news'])
        if not picked:
            msg='没有找到时间有效的相关结果。'
            if p['related'] and name in eligible and name not in hubs:msg='查询「'+p['seed']+'」需在偏好设置中配置并启用 TikHub 趋势查询。'
            if name==IG and not p['default']:msg='Instagram 标签样本不分地区，未用它代替指定地区的数据。'
            if name==FB:msg='没有可核验的 Facebook 站内热榜，本次也没有符合时间范围的公开报道。'
            if name==YT:msg='未取得匹配的 YouTube 官方热门视频。请核对地区、关键词或采集机的 API 配置。'
            picked=unavailable(name,msg)
        if name==TT and p['daily'] and picked['rows'] and picked['title']!='每日趋势搜索词':
            warning+='未取得指定地区的每日搜索榜，以下仅为标签。' if not p['default'] else '未取得每日热搜，以下仅为标签。'
        if warning:picked['caption']=warning+picked['caption']
        if name!=YT and picked['title'].startswith(('热门视频','公开报道')) and picked['rows']:
            phrases(picked['rows'])
        cards.append(picked)
    if not any(c['rows'] for c in cards):
        return w.missing(' '.join(c['platform']+' · '+c['caption'] for c in cards))
    note='按各来源分别展示，时间均为北京时间，日榜仅标榜期。'
    if eligible-hubs and not hubs:note+=' 本次只查公开来源，TikHub 趋势查询未开启。'
    if YT in names:note+=' YouTube 仅显示官方音乐、电影和游戏热门视频，关键词只筛选标题。'
    return dict(kind='pulse',platforms=names,default=p['default'],region=p['region'],checked=w.bj(w.clock()),
                panels=cards,scope=' / '.join(names),heading='跨平台热点' if len(names)>1 else names[0]+' · 近期热点',note=note,
                reply='\n'.join(c['platform']+' · '+c['title']+'　'+'、'.join(r['text'] for r in c['rows']) for c in cards)[:1800])

# Pick literal title fragments so an unavailable model cannot stall or invent a trend.
STOP=frozenset(('a an of all best top time he she we have got it they this just as says said shows for and or is the in with by on at from to after are new now woman man days day loses video videos official trailer music posts post news hd fb facebook instagram youtube shorts tiktok its viral his hers their will us one could how when what why you your our was were be over under about into live more up that can').split())
def phrases(rows):
    used=set()
    for entry in rows:
        title=entry['text']
        options=[]
        # Capture contiguous original words, preserving names, exact case and spelling.
        for m in re.finditer(r"(?<![\w#])#?[\w’'-]+(?: +[\w’'-]+){0,24}",title):
            val=m.group()
            if re.search('[一-龥ぁ-ヿ가-힣]',val):
                for word in re.split('Facebook|YouTube|Instagram|社交平台|脸书|臉書|的|在|和|了|新消息|发布|宣布|正式|最新|推出|消息|针对|表示|这类',val,flags=re.I):
                    if 2<=len(word)<=20 and word.isalnum() and not word.isdigit():options.append((min(10,len(word)),word))
                continue
            tokens=list(re.finditer(r"[\w’#'-]+",val))
            for i,token in enumerate(tokens):
                words=[]
                for nxt in tokens[i:i+3]:
                    t=nxt.group()
                    if t.casefold() in STOP or len(t)<2 or t.isdigit() or re.match(r'^(?:USD|RM|EUR|CNY)\d',t,re.I):break
                    words.append(t)
                    frag=val[token.start():nxt.end()]
                    if not 3<=len(frag)<=42:continue
                    score=sum(1.6 if x[0].isupper() else .8 for x in words)+min(len(frag),23)*.08
                    if len(words)==2:score+=1
                    if all(x[0].isupper() for x in words):score+=1
                    if frag.startswith('#'):score+=3
                    if m.start()+token.start()<12:score+=.6
                    options.append((score,frag))
        for _,term in sorted(options,key=lambda x:-x[0]):
            if term.casefold() in used or term.casefold() in STOP:continue
            used.add(term.casefold());entry['term']=term;break

def weather_place(q):
    if not re.search('天气|气温|多少度|temperature|weather',q,re.I):return None
    if re.search('明天|昨天|预报|下周|后天|这周|未来|这几天|过去|新闻|暴雨|灾情|tomorrow|yesterday|this week',q,re.I):return None
    location=re.sub(r'请问|现在|实时|天气|今天|查一下|帮我|今日|怎样|怎么样|多少度|气温|如何|查下|温度|是多少|多少|情况|目前|此时|当地|现在|当前|what.s|what is|temperature|weather|today|current|right now|\bin\b|\bthe\b|联网|看一下|看看',' ',q,flags=re.I)
    location=' '.join(location.split()).strip(' 的吗呢?？是。')
    if not re.fullmatch('[一-龥]{2,10}|[A-Za-z][A-Za-z -]{1,28}',location):return ''
    return location
def weather(p):
    city=p['city']
    try:
        res=json.loads(w.get('https://geocoding-api.open-meteo.com/v1/search?'+urlencode(dict(name=city,count=1,language='zh',format='json'))))['results'][0]
        name=safe_text(res.get('name'),50);country=safe_text(res.get('country'),48)
        if not name:raise ValueError()
        lat,lon=round(float(res['latitude']),3),round(float(res['longitude']),3)
        if not (-90<=lat<=90 and -180<=lon<=180):raise ValueError()
        url=f'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,wind_speed_10m,weather_code&timezone=UTC'
        ob=json.loads(w.get(url))
        if ob.get('utc_offset_seconds')!=0 or ob['current_units']['temperature_2m']!='°C' or ob['current_units']['wind_speed_10m']!='km/h':raise ValueError()
        t=ob['current'];at=datetime.fromisoformat(t['time']+'+00:00')
        if not w.valid_stamp(at,w.clock(),dict(hours=1)):raise ValueError()
        code=int(t['weather_code']);temp=float(t['temperature_2m']);wind=float(t['wind_speed_10m'])
        if not (-95<=temp<=65 and 0<=wind<=450):raise ValueError()
        sky=next((v for k,v in [((0,),'晴'),((1,),'大致晴朗'),((2,),'局部多云'),((3,),'阴'),((45,48),'雾'),((51,53,55),'毛毛雨'),((56,57,66,67),'冻雨'),((61,63,65),'有雨'),((71,73,75,77,85,86),'有雪'),((80,81,82),'阵雨'),((95,96,99),'雷雨')] if code in k),'')
        content=f'{temp:g} °C'+('，'+sky if sky else '')+f'，风速 {wind:g} 公里/小时。'
        return dict(kind='weather',scope=name,checked=w.bj(w.clock()),heading=' · '.join(x for x in (name,country,'当前天气') if x),
                    reply=content,articles=[dict(title=content,source='Open-Meteo',engine='打开天气数据',asOf=w.bj(at)[:16],url=url)],
                    note='按城市查询，显示来源的当前天气估算值。时间为北京时间。')
    except (ValueError,TypeError,KeyError,IndexError,AttributeError,OSError):
        return w.missing('没取得该城市最近一小时的天气数据，请核对城市或稍后再试。')

