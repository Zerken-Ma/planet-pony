"""Single charge per eligible platform, no redirects, no retries, no arbitrary endpoints."""
import json,re, http.client
from datetime import datetime,timezone
from urllib import request,error,parse
from collections import Counter
import online as w
import pulse as s

ENDPOINTS={
 'tt-words':('tiktok/web/fetch_trending_searchwords','357828842'),
 'tt-tags':('tiktok/ads/get_trends_hashtag_list','499417119'),
 'x':('twitter/web/fetch_trending','219522633'),
 'ig':('instagram/v3/get_explore','419083076'),
 'ig-search':('instagram/v3/search_hashtags','419083056')}
X_REGIONS={'US':'UnitedStates','GB':'UnitedKingdom','CA':'Canada','JP':'Japan','KR':'SouthKorea',
    'ID':'Indonesia','BR':'Brazil','FR':'France','DE':'Germany','MX':'Mexico','ES':'Spain','IT':'Italy',
    'AU':'Australia','IN':'India','VN':'Vietnam','PH':'Philippines','SA':'SaudiArabia','MY':'Malaysia'}
class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def choice(name,p):
    r=p['region'];term=p.get('seed','')
    if name==s.TT:
        if p['daily'] and p['default']:return 'tt-words',{}
        return 'tt-tags',dict(country_code=r,time_range=7,page=1,limit=20)
    if name==s.X and r in X_REGIONS:return 'x',dict(country=X_REGIONS[r])
    if name==s.IG and p['default']:return ('ig-search',dict(query=term)) if term else ('ig',{})
    return None
def fetch(cfg,op,params):
    if not cfg.trends or cfg.source!='local' or not cfg.key:raise ValueError()
    base=cfg.base_url.rstrip('/')
    if base not in ('https://api.tikhub.io','https://api.tikhub.dev'):raise ValueError()
    path='/api/v1/'+ENDPOINTS[op][0]
    body=None
    headers={'Authorization':'Bearer '+cfg.key,'Accept':'application/json','User-Agent':'Ark/3','Cache-Control':'no-cache'}
    if op=='tt-tags':
        body=json.dumps(params).encode('utf8');headers['Content-Type']='application/json'
    elif params:path+='?'+parse.urlencode(params)
    req=request.Request(base+path,data=body,headers=headers)
    opener=request.build_opener(request.ProxyHandler({}),NoRedirect())
    with opener.open(req,timeout=8) as f:
        doc=f.read(4*1024*1024+1)
    if len(doc)>4*1024*1024:raise ValueError()
    obj=json.loads(doc)
    if not isinstance(obj,dict):raise ValueError()
    if str(obj.get('code')) not in ('0','200'):
        code=str(obj.get('code',''))
        raise error.HTTPError(base,int(code) if re.fullmatch(r'\d{3}',code) else 502,'TikHub',{},None)
    return obj

def instant(value):
    if not value:return None
    try:
        if re.fullmatch(r'\d{10}(?:\.\d+)?|\d{13}',str(value)):
            return datetime.fromtimestamp(float(value)/(1000 if float(value)>1e11 else 1),timezone.utc)
        t=datetime.fromisoformat(str(value).replace('Z','+00:00'))
        return t if t.tzinfo else None
    except (ValueError,TypeError,OSError,OverflowError):return None
def entries(root,keys,level=0):
    if level>6:return []
    if isinstance(root,list):return root[:150]
    if not isinstance(root,dict):return []
    for k in keys+('data','result','list','items'):
        if k in root and (res:=entries(root[k],keys,level+1)):return res
    return []
def descend(root,level=0):
    if level>10:return
    if isinstance(root,dict):
        yield root
        for child in root.values():yield from descend(child,level+1)
    if isinstance(root,list):
        for child in root[:160]:yield from descend(child,level+1)
def field(item,keys):
    if isinstance(item,str):return s.safe_text(item,80)
    if not isinstance(item,dict):return ''
    return next((label for k in keys if (label:=s.safe_text(item.get(k),80))),'')
def parse_data(name,p,op,obj):
    root=obj['data']
    if isinstance(root,str):root=json.loads(root)
    now=w.clock()
    # Provider generation time only validates this response. Never label it as a platform update.
    stamp=instant(obj.get('time_stamp'))
    if not stamp or not 0<=(now-stamp).total_seconds()<=900 or not w.valid_stamp(stamp,now,p):raise ValueError()
    if isinstance(root,dict):
        for k in ('as_of','update_time','updated_at','last_updated_at','last_update_time','data_time'):
            if root.get(k) and not w.valid_stamp(instant(root[k]),now,p):raise ValueError()
    rows=[];district='';seed=p.get('seed','')
    note='时间为接口响应时间，平台未提供榜单更新时间。'
    if op=='ig':
        title='探索页标签样本'
        counts=Counter();links={};dates={};used=set()
        for media in descend(root):
            if 'code' not in media or 'caption' not in media:continue
            short=media['code'];caption=media['caption']
            if not isinstance(short,str) or not re.fullmatch('[a-zA-Z0-9_-]{4,48}',short) or short in used or not isinstance(caption,dict):continue
            t=instant(media.get('taken_at') or media.get('taken_at_timestamp') or caption.get('created_at'))
            if not w.valid_stamp(t,now,p):continue
            used.add(short)
            for val in dict.fromkeys(re.findall(r'(?<!\w)#[\w]{2,60}',str(caption.get('text',''))[:2200].casefold())):
                counts[val]+=1;links.setdefault(val,'https://www.instagram.com/p/'+short+'/');dates.setdefault(val,int(t.timestamp()))
        rows=[dict(s.row(k,links[k],str(n)+' 帖'),time=dates[k]) for k,n in counts.most_common(12)]
        note='仅统计探索页带发布时间的近期推荐帖。未分地区，点击标签核对原帖。'
    else:
        title,keys,fields={
          'tt-tags':('近 7 天热门标签',('hashtagList','hashtag_list'),('hashtagName','hashtag_name')),
          'tt-words':('每日趋势搜索词',('trendingSearchWords','trending_search_words','trending_search_word_list','trending_search_list','search_words','search_word_list','trendingList','word_list','trend_list','sug_list','searchWordList','searchWords','words','trending_searchwords'),('word','keyword','search_word','searchWord','query','content','text','title','name')),
          'x':('地区趋势',('trends','trending','timeline','trend_list'),('name','trend_name','trendName','query','title','keyword','trend')),
          'ig-search':('相关标签 · '+seed,('hashtags',),('name','hashtag_name'))}[op]
        if op in ('x','tt-tags'):district=s.market(p)
        if op=='ig-search':note='按词查询的联想结果，不能据此推断搜索量或全站热度。'
        if op=='tt-words':note='每日搜索词，接口未指定分区。'+note
        values=entries(root,keys)
        if op=='x' and not any(field(a,fields) for a in values):
            values=[d for d in descend(root) if ('trend_url' in d or 'tweet_volume' in d or 'trend_metadata' in d or 'trendName' in d or 'trend_name' in d)]
        if op=='tt-words' and not values:values=[d for d in descend(root) if any(k in d for k in ('word','search_word','searchWord','keyword'))]
        for it in values:
            # Carry per-entry timestamps through to storage. A recent API response
            # must never extend an older term's 72-hour lifetime.
            dates=[]
            if isinstance(it,dict):
                entry=it.get('hashtag',it.get('trend',it))
                for part in ([it] if entry is it or not isinstance(entry,dict) else [it,entry]):
                    dates.extend(instant(part[k]) for k in ('update_time','updated_at','as_of','last_updated_at','last_update_time','data_time') if part.get(k))
                if any(not w.valid_stamp(d,now,p) for d in dates):continue
                it=entry
            v=field(it,fields)
            if not v:continue
            if op in ('tt-tags','ig-search'):
                try:v=w.tag(v)
                except ValueError:continue
            link=('https://www.tiktok.com/tag/'+parse.quote(v[1:],safe='')) if op=='tt-tags' else s.search_link(name,v)
            row=s.row(v,link)
            if dates:row['time']=int(min(dates).timestamp())
            rows.append(row)
    return s.card(p,name,title,'TikHub','https://docs.tikhub.io/'+ENDPOINTS[op][1]+'e0',stamp,rows,note,'响应',district)
def query(name,p,cfg,job):
    op,params=job
    try:
        result=parse_data(name,p,op,fetch(cfg,op,params))
        if cfg.key in json.dumps(result,ensure_ascii=False):raise ValueError()
        return name,'hub',result
    except error.HTTPError as e:
        text={401:'授权未通过',402:'余额不足',403:'无接口权限',429:'请求过多'}.get(e.code,'未返回可用数据')
    except (OSError,error.URLError,http.client.HTTPException):text='网络连接失败'
    except (ValueError,TypeError,KeyError,IndexError,AttributeError,RecursionError):text='没有可核对时间的有效结果'
    return name,'error','TikHub '+text+'。'

