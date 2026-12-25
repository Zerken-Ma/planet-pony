"""Pure accounting functions for dashboard summaries. Unknown values stay missing."""
from collections import defaultdict
from statistics import median

def ratio(n,d):
    return n/d if n is not None and d and d>0 else None
def valid(x):
    return type(x)==int and 0<=x<=9007199254740991
def total(xs):
    values=[x for x in xs if x is not None]
    return sum(values) if values else None
def med(xs):
    values=[x for x in xs if x is not None]
    return median(values) if values else None

def credit_totals(accounts):
    fresh=[x for x in accounts if x.get('initial_followers') is not None and x['delta'] is not None]
    old=[x for x in accounts if x.get('initial_followers') is None and x['delta'] is not None]
    return dict(counted_accounts=len(old)+len(fresh),comparable_accounts=len(old),initial_accounts=len(fresh),
                initial_growth=sum(x['delta'] for x in fresh),initial_followers=sum(x['initial_followers'] for x in fresh),
                natural_net=total(x['delta'] for x in old))

def distribution_totals(accounts,posts):
    return dict(accounts_total=len(accounts),works_total=len(posts),
                fans_total=total(x.get('stock') for x in accounts),
                fan_coverage=sum(x.get('stock') is not None for x in accounts),
                net=total(x['delta'] for x in accounts),
                **credit_totals(accounts),
                views_total=total(w.get('stock') for w in posts),
                view_coverage=sum(w.get('stock') is not None for w in posts),
                added_views=total(w['delta'] for w in posts),
                comparable_posts=sum(w['delta'] is not None for w in posts))

def summary(accounts,posts):
    byacc=defaultdict(list)
    for w in posts:byacc[w['account_id']].append(w)
    new=[w for w in posts if w['new']]
    credits=credit_totals(accounts)
    count=credits['comparable_accounts']
    fans=total(x.get('stock') for x in accounts)
    net=total(x['delta'] for x in accounts)
    views=total(w['delta'] for w in posts)
    pairs=[]
    for x in accounts:
        play=total(w['delta'] for w in byacc[x['account_id']])
        if play and x['delta']!=None and x.get('initial_followers') is None:pairs.append((x['delta'],play))
    social=[w['social'] for w in posts if w.get('engage')!=None]
    def hit(metric):
        v=[w[metric]['views'] for w in new if w.get(metric) and valid(w[metric]['views'])]
        return ratio(sum(n>=10000 for n in v),len(v)),len(v)
    rate24,n24=hit('h24');rate7,n7=hit('d7')
    vs=[w['stock'] for w in new if w.get('stock')!=None]
    hist=[w['stock'] for w in posts if w.get('stock')!=None]
    hits=sum(n>=10000 for n in vs)
    return dict(n=len(accounts),valid=count,**credits,coverage=ratio(count,len(accounts)),net=net,fans=fans,views=views,
        plays=total(hist),pub=len(new) if new or any(w.get('published_at') and w.get('last') for w in posts) else None,
        per_account=ratio(net,credits['counted_accounts']),avg=ratio(views,sum(w['delta']!=None for w in posts)),typical=med(vs),
        growth=ratio(credits['natural_net'],total(x['first']['followers'] for x in accounts if x['delta']!=None and x.get('initial_followers') is None)),
        efficiency=ratio(sum(x*1000 for x,y in pairs),sum(y for x,y in pairs)),epairs=len(pairs),mid=med(x*1000/y for x,y in pairs),
        mature=len(vs),viral=hits if vs else None,hit=ratio(hits,len(vs)),rate24=rate24,n24=n24,rate7=rate7,n7=n7,
        historical=ratio(sum(n>=10000 for n in hist),len(hist)),works=len(posts),new_hits=sum(bool(w.get('crossed')) for w in posts),
        engagement=ratio(sum(s['likes']+s['comments'] for s in social),sum(s['views'] for s in social)),social=len(social),
        frequency=ratio(len(new),len(accounts)) if new else None,active=len({w['account_id'] for w in new}))
def grouped(r,k):
    aa=defaultdict(list);ww=defaultdict(list)
    for x in r['accounts']:
        if k=='owner' and x.get('segments'):
            for own in dict.fromkeys(z['owner'] for z in x['segments']):
                seq=[z for z in x['segments'] if z['owner']==own]
                aa[own or '未填写'].append(dict(x,owner=own,first=seq[0]['first'],last=seq[-1]['last'],
                    delta=sum(z['delta'] for z in seq),stock=x.get('stock') if own==x['owner_at_end'] else None))
        else:aa[x.get(k) or '未填写'].append(x)
    for x in r['works']:ww[x.get(k) or '未填写'].append(x)
    return [dict(name=n,**summary(aa[n],ww[n])) for n in dict.fromkeys([*aa,*ww])]
def compare(r,prev):
    output={}
    for key_ in ['accounts_total','net','growth','added_views','old_views','new_views','published_total','fans_total','works_total','views_total','viral','comparable_accounts','comparable_posts']:
        x,y=[v['overall'].get(key_) for v in [r,prev]]
        d=x-y if x!=None and y!=None else None
        output[key_]=dict(now=x,prev=y,delta=d,rate=ratio(d,y))
    return output
