'use strict';
const bzNames={net:'总净涨粉',natural_net:'存量净涨',initial_growth:'新进账号贡献',initial_followers:'首次入账粉丝',initial_accounts:'首次入账账号',counted_accounts:'计入账号',growth:'涨粉率',added_views:'本期新增播放',old_views:'往期新增',new_views:'新作播放',accounts_total:'登记账号',fans_total:'期末粉丝',works_total:'全库作品',published_total:'本期发布',views_total:'已知累计播放',viral:'新作爆款',comparable_accounts:'可比账号',comparable_posts:'有效作品',n:'账号数',valid:'可比账号',views:'新增播放',plays:'累计播放',pub:'发布量',per_account:'每账号涨粉',avg:'作品平均新增',efficiency:'千播涨粉',coverage:'有效占比',engagement:'互动率',fans:'粉丝数',frequency:'每账号发布',hit:'新作爆款率',rate24:'24h 爆款率',rate7:'7天爆款率',n24:'24h 样本',n7:'7天样本',historical:'累计爆款率',works:'作品数',typical:'新作播放中位',mid:'千播涨粉中位',epairs:'效率样本',active:'发布账号',new_hits:'新晋爆款',social:'互动样本',score:'参考分',mature:'有期末播放的新作'};
const bzPct=['coverage','growth','engagement','hit','rate24','rate7','historical'];
const bzNum=(k,v)=>v==null?'—':bzPct.includes(k)?pct(v):typeof v==='number'?fn(Math.round(v*100)/100):esc(v);
const bzStore=(k,v)=>{const key='ark.ops.'+W.me.user.id+'.'+k;if(v!==undefined)localStorage.setItem(key,JSON.stringify(v));return JSON.parse(localStorage.getItem(key)||'null')};
const bzApi=(action,d={})=>workAPI('business',{action,filter:W.filters,...d});
function bizTrendSelector(f){
 const spans={day:[8,14,30,90],week:[8,4,12,26,52],month:[6,3,12,24]}[f.kind];
 if(!spans||f.frozen)return '';
 const unit={day:'天',week:'周',month:'个月'}[f.kind];
 return `<select id="trendRange" aria-label="趋势时间范围">${options([['all','全部历史'],...spans.map(n=>[n,'近 '+n+' '+unit]),...(f.kind==='day'?[]:[['inside','档期内逐日']])],f.span||'all')}</select>`
}
function bizPeriodLabel(){return W.filters.span==='inside'||W.filters.kind==='custom'?'档期内逐日':({week:'按业务周 · 期末日期',month:'按业务月 · 期末日期',day:'按业务日'}[W.filters.kind]||'按期')}
function bizHeadline(v){
 if(v.kind==='latest')return '';
 const g=v.overall,month=g.partial_month?`期初 ${brief(v.start)} 缺档，${g.partial_month} 个账号从月内首次有效记录算起。${g.fan_coverage} 个账号有已知粉丝，${g.prior_fans} 个沿用历史。${v.archive?'飞书原月榜另列。':''}`:'';
 return `<div class="bzStatus"><span class="bzPill">${esc(v.period_status)}</span><span>${esc(month||[W.filters.principal,W.filters.subject,W.filters.tag,W.filters.level,W.filters.stage].filter(Boolean).join(' · ')||'按实际观测统计，缺测不补零')}</span>${g.duplicate_links?'<span>同平台作品去重 '+fn(g.duplicate_links)+' 条</span>':''}<div class="fill"></div>${wbtn('bzExplain','口径与来源','minor')}${wbtn('bzCards','显示设置','minor')}${v.frozen?wbtn('bzLive','按现名单查看','minor'):wbtn('page:biz','经营分析 ›','minor')}</div>`
}
function bzCounted(g){return g.counted_accounts??((g.comparable_accounts??0)+(g.initial_accounts??0))}
function bzNatural(g){return Object.hasOwn(g,'natural_net')?g.natural_net:g.net}
function bzFanBreakdown(g){
 const n=g.initial_accounts||0;
 return '存量净涨 '+sign(bzNatural(g))+(n?' · 新进 '+fn(n)+' 个账号 '+sign(g.initial_growth):'')
}
function bzInitial(x){
 return x.initial_followers==null?'':'首次入账 '+fn(x.initial_followers)+(x.initial_at?'（'+local(x.initial_at)+'）':'')+(x.natural_delta!=null?' · 首笔后 '+sign(x.natural_delta):'')+' · 本期不计涨粉率'
}
function bzMetricLine(parts){
 return '<small class="bzPhrases">'+parts.filter(Boolean).map(s=>'<span>'+esc(s)+'</span>').join('')+'</small>'
}
function bzSplit(g,key){
 if(!g.influencer||!g.regular)return '';
 const format=key==='net'?sign:fn;
 return '合作账号 '+format(g.influencer[key])+'　普通 '+format(g.regular[key])
}
function bzSplitTable(g){
 if(!g.influencer||!g.regular)return '';
 const fields=[
  ['有效账号','accounts_total'],['已知粉丝','fans_total','fan_coverage','accounts_total'],
  ...(Object.hasOwn(g,'natural_net')?[['总净涨粉','net','counted_accounts','accounts_total'],['存量净涨','natural_net','comparable_accounts','accounts_total'],['新进账号贡献','initial_growth','initial_accounts','accounts_total'],['其中首次入账','initial_followers']]:[['存量净涨粉','net','comparable_accounts','accounts_total']]),['作品数','works_total'],
  ['期末累计播放','views_total','view_coverage','works_total'],['本期新增播放','added_views','comparable_posts','works_total']
 ];
 const groups=[g.influencer,g.regular,g];
 const rows=fields.map(([name,key,known,scope])=>[name,...groups.map(x=>{
  const value=['net','natural_net','initial_growth'].includes(key)?sign(x[key]):fn(x[key]);
  const covered=known?'<small>'+fn(x[known])+' / '+fn(x[scope]??x.historical_posts)+'</small>':'';
  return value+covered
 })]);
 return '<h3>登记来源分项</h3>'+bzTable(['指标','合作账号','普通账号','合计'],rows)+
  '<p class="sub">按当前可见范围和筛选统计。存量净涨与新进账号贡献合计为总净涨粉。下方小字为计入数 / 总数，粉丝按账号、播放按去重作品计算。未取得有效记录时显示“—”。'+
  (g.pending?'另有 '+fn(g.pending)+' 条待核对资料，未计入有效账号。':'')+'</p>'
}
function bizExplain(g,i){
 if(!g.excluded)return '';
 const moves=g.included||g.removed||g.movement_missing?['资产 '+sign(g.asset_delta),'纳入 '+fn(g.included),'移除 '+fn(g.removed)]:[];
 const count=i===0?g.historical_accounts-bzCounted(g):g.unknown;
 const info=i===0?
   (g.initial_accounts?['计入 '+fn(bzCounted(g))+'/'+fn(g.historical_accounts),'可比 '+fn(g.comparable_accounts),'首笔 '+fn(g.initial_accounts)+' 个账号 '+fn(g.initial_followers)]:[count?'未计入 '+fn(count)+' 个账号':'全部账号已计入',...moves]):
   ['往期 '+sign(g.old_views),'新作 '+fn(g.new_views),'待核 '+fn(count)+' 条'];
 const split=bzSplit(g,i===0?'net':'added_views');
 return (split?bzMetricLine(split.split('　')):'')+bzMetricLine(info).replace('bzPhrases','bzPhrases bzWhy').replace('</small>',(count?'<b class="bzSeeGap">查看原因 ›</b>':'')+'</small>')
}
function bzCardList(g){
 return [
  ['全库粉丝数',fn(g.fans_total),`实采 ${g.fan_coverage-g.prior_fans} · 沿用 ${g.prior_fans} · 缺失 ${g.historical_accounts-g.fan_coverage}`],
  ['全库作品数',fn(g.works_total),`可见 ${g.visible} · 失效 ${g.invalid} · 未知 ${g.uncertain}`],
  ['涨粉率',pct(g.growth),'存量净涨 ÷ 可比期初粉丝'],
  ['本期账号总量',fn(g.accounts_total),g.pending?('另有 '+fn(g.pending)+' 条待核对，未计入'):'当前登记 · 归档不计'],
  ['本期播放总量',fn(g.added_views),`往期新增 ${fn(g.old_views)} · 新作播放 ${fn(g.new_views)}`],
  ['本期发布作品数量',fn(g.published_total),`按发布时间${g.inferred_new?' · 区间推定 '+g.inferred_new+' 条':''}${g.aged_undated?' · 超窗未定时 '+g.aged_undated+' 条':''} · 待核 ${g.undated} 条`],
  ['全库累计播放',fn(g.views_total),`含 ${g.prior_plays} 条较早快照`],
  ['本期发布爆款',fn(g.viral),'期末已知累计播放 ≥ 10,000'],
  ['粉丝资产变化',sign(g.asset_delta),`存量 ${sign(bzNatural(g))} · 纳入 ${fn(g.included)} · 移除 ${fn(g.removed)}`]
 ]
}
function bizCards(g){
 const list=bzCardList(g),keys=bzStore('cards')??[0,1,2,3,4,5];
 const metrics={0:'fans_total',3:'accounts_total',4:'added_views',6:'views_total'};
 return `<div id="inventory" class="kpis totals bzTiles">${keys.map(i=>{
  const split=metrics[i]&&bzSplit(g,metrics[i]),card=summaryCard(...list[i],'bzDefine:'+i);
  const icon=I(['heart','clap','trend','users','chart','video','db','magic','sync'][i],16);
  const tile=card.replace('<span class="label">','<span class="label"><span class="micon">'+icon+'</span>').replace('<strong>','<strong'+metricSize(list[i][1])+'>');
  const copy=bzMetricLine(list[i][2].split(' · '));
  const groups=split?bzMetricLine(split.split('　')).replace('bzPhrases','bzPhrases bzSource'):'';
  return tile.replace(/<small>.*?<\/small>/,()=>groups+copy)
 }).join('')}</div>`
}
function bizEvidence(r){
 if(!W.report?.overall.excluded)return '';
 return `${!r.works&&bzInitial(r)?kv('新进账号',bzInitial(r)):''}${r.shared_count?kv('同平台作品去重',r.shared_count+' 条关联记录，仅计一次。优先采用两端可比的记录，再按期末实采先后选择。只有较早记录时取最近的有效一次。'):''}${r.gap?kv('粉丝核对 · '+r.gap.fans,r.gap.fanNote)+kv('近两天 · '+r.gap.play,r.gap.playNote):''}${r.platform_post_id?kv('作品发布 · '+workPeriodMark(r),r.published_at?local(r.published_at)+'（北京时间）':'时间未知'):''}${r.ranking?kv('当前排名依据 · '+r.ranking,fn(r.stock)):''}${kv(r.platform_post_id?'期末累计播放':'期末已知粉丝',fn(r.stock))}${r.stock_at?kv(r.prior?'沿用记录':'期末实采',local(r.stock_at)):''}${r.basis&&r.delta!=null?kv('计入方式',r.basis):''}${wbtn(r.platform_post_id?'bzWork:'+W.report.works.findIndex(w=>w.account_id===r.account_id&&w.platform_post_id===r.platform_post_id):'bzAccount:'+r.account_id,'完整详情 ›','minor')}`
}
function bizFilter(f){
 const unique=k=>[...new Set(W.me.people.filter(x=>!x.archived&&x[k]).map(x=>x[k]))].sort();
 return `<div class="bzQuick">${[7,30,90].map(d=>wbtn('bzQuick:'+d,'近'+d+'天','minor')).join('')}</div><label>自定义起点（08:00）<input id="bzSince" type="date" value="${esc(f.since||'')}"></label><details><summary>题材、标签与归属</summary>
 <label>账号内容<select id="bzSubject">${options([['','全部题材'],...unique('subject').map(s=>[s,s]),['未分类','未分类']],f.subject)}</select></label>
 <label>作品标签（粉丝为关联账号数据）<input id="bzTag" value="${esc(f.tag||'')}"></label>
 <label>业绩归属<select id="bzAt">${options([['current','当前负责人'],['history','按移交记录和发布时归属']],f.attribution)}</select></label>
 <label>运营阶段<select id="bzStage">${options([['','全部阶段'],...bzStages.map(s=>[s,s])],f.stage)}</select></label>
 <label>已确认等级<select id="bzLevel">${options([['','全部等级'],...bzLevels.map(s=>[s,s])],f.level)}</select></label></details>`
}
function bizSelection(){
 if($('byKind').value==='custom'&&!$('bzSince').value)throw Error('请选择区间起点');
 return {since:$('bzSince').value,subject:$('bzSubject').value,tag:$('bzTag').value.trim().replace(/^#/,'').toLowerCase(),attribution:$('bzAt').value,stage:$('bzStage').value,level:$('bzLevel').value}
}
function bizFull(title,rows,k,mode){
 const count=bzStore('rows')||10,filtered=rankSelected(k,rows);
 popup('full',title,`<div class="bar"><label>每次加载<select id="bzRows">${options([10,20,50,100].map(n=>[n,n+' 条']),count)}</select></label>共 ${filtered.length} 条<div class="fill"></div>${wbtn('bzRankCSV','导出当前排名')}</div><div id="bzRoll"></div>`);
 W.csv=[['名次','平台','负责人','账号','作品','指标','数值','链接',...(k===0?['首次入账粉丝','首次实采时间','首笔后净涨','涨粉率']:[]),...(k===1?['发布归属','发布时间（北京时间）']:[])],...filtered.map(x=>[x.place,x.platform,x.owner,label(x),x.title,title,x.delta,x.url||x.profile_url,...(k===0?[x.initial_followers,x.initial_at,x.initial_followers!=null?x.natural_delta:null,x.rate]:[]),...(k===1?[workPeriodMark(x),x.published_at?local(x.published_at):'']:[])])];
 const el=$('bzRoll');
 el.innerHTML=rankRows(count,k,rows,mode,true);
 const table=el.querySelector('.rankTable');
 if(table)syncRankScroll(table);
 $('bzRows').onchange=e=>{bzStore('rows',+e.target.value);bizFull(title,rows,k,mode)}
}
const bzStages=['新建','测试','稳定运营','扩量','暂停'],bzLevels=['观察中','稳定','表现提升','建议复核'],bzStates=['正常','待核对','登录异常','展示异常','已确认违规','已确认封禁'];
function bzCSV(rows){
 const field=v=>'"'+(typeof v==='string'&&/^\s*[=+@-]/.test(v)?"'":'')+String(v??'').replace(/"/g,'""')+'"';
 downloadText('PathPony经营明细.csv',rows.map(row=>row.map(field).join(',')).join('\r\n'),'text/csv');
 void workAPI('systemdesk',{action:'export',kind:'经营分析'}).catch(()=>{})
}
const bzTabs={owners:'负责人',accounts:'账号',posts:'作品与爆款',content:'题材标签',platforms:'平台',compare:'环比与对比',health:'数据健康',goals:'目标',tasks:'行动跟进',history:'结算与修订'};
const bzState={tab:'owners',order:'views',down:true,query:'',mode:'all',compareEnd:'',compareStart:''};
async function businessPage(){
 if(W.me.summaryOnly)return summaryOnlyPage();
 if(!boss()&&['history','goals'].includes(bzState.tab))bzState.tab='owners';
 if(bzState.kind!==W.filters.kind){bzState.compareEnd='';bzState.compareStart='';bzState.kind=W.filters.kind}
 if(W.filters.kind==='latest')W.filters.kind='day';
 const n=W.version;
 $('page').innerHTML=panelTitle('经营分析','正在核对本期与上期明细…');
 const data=await bzApi('analysis',{filter:{...W.filters,compareEnd:bzState.compareEnd,compareStart:bzState.compareStart}});
 if(!nowPage('biz',n))return;
 W.biz=data;W.report=data.report;
 renderBiz()
}
function renderBiz(){
 const b=W.biz,r=b.report,t=bzState.tab,g=r.overall;
 $('page').innerHTML=panelTitle('经营分析',`${brief(r.start)} — ${brief(r.end)} · ${esc(r.period_status)} · ${esc([W.filters.platform,W.filters.principal,W.filters.subject,W.filters.tag].filter(Boolean).join(' / ')||'全部可见范围')}`,
 wbtn('filters',I('filter')+'筛选')+wbtn('bzExcel','完整 Excel','btn primary'))+
 `<div class="bzTabs">${Object.entries(bzTabs).filter(([k])=>boss()||!['goals','history'].includes(k)).map(([k,v])=>wbtn('bzTab:'+k,v,t===k?'on':'')).join('')}</div>
 <section class="card bzArea"><div class="bar"><h2>${bzTabs[t]}</h2><div class="fill"></div>${wbtn('bzExplain','指标说明','minor')}</div><div id="bzBody"></div></section>`;
 if(['owners','accounts','platforms','content'].includes(t))bzGroups(t);
 else if(t==='posts')bzPosts();
 else if(t==='health')bzHealth();
 else if(t==='compare')bzCompare();
 else if(t==='goals')bzGoals();
 else if(t==='history')void bzHistory().catch(e=>flash(e.message));
 else $('bzBody').innerHTML=`<p>行动只保存在本人工作区，不会自动发布。 ${canTD()?wbtn('bzAutoTask',b.autoTask?'停止将新日报建议加入跟进':'自动将新日报建议加入跟进','minor'):''}</p>${bizIdeas(r,b.changes).map((x,i)=>`<div class="bzCall">${esc(x)} ${wbtn('bzTrack:'+i,'加入跟进','minor')}</div>`).join('')}${b.tasks.map(x=>`<div class="kv"><span>${esc(x.period)} · ${esc(x.topic)}</span>${x.state==='待跟进'?wbtn('bzFinish:'+x.id,'标记已复盘'):'已复盘'}</div>`).join('')}`
}
function bzTable(heads,rows,cls=''){
 return `<div class="bzScroll ${cls}"><table><thead><tr>${heads.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${x??'—'}</td>`).join('')}</tr>`).join('')}</tbody></table>${rows.length?'':empty('这个范围暂无有效记录')}</div>`
}
function bzSort(rows,key,desc=true){
 return [...rows].sort((x,y)=>x[key]==null?(y[key]==null?0:1):y[key]==null?-1:(desc?-1:1)*(x[key]-y[key]))
}
function bzGroups(t){
 const b=W.biz,state=bzState;
 let group=t==='content'?'subjects':t;
 const metricKeys=['views','net','natural_net','initial_growth','initial_followers','initial_accounts','counted_accounts','pub','fans','plays','growth','avg','efficiency','viral','hit','engagement','historical','per_account','frequency','coverage','active','valid','n','typical','rate24','n24','rate7','n7','social','epairs','mid','works','new_hits','score'];
 const shown=bzStore('fields')||['views','net','pub','fans','growth','efficiency','viral','hit','coverage','n'];
 const saved=bzStore('saved')||[];
 $('bzBody').innerHTML=`<div class="bzTools"><input id="bzQuery" placeholder="筛选名称、平台、负责人" value="${esc(state.query)}"><select id="bzOrder">${options(metricKeys.map(k=>[k,bzNames[k]]),state.order)}</select>${wbtn('bzDir',state.down?'降序 ↓':'升序 ↑')}${wbtn('bzFields','列设置')}${wbtn('bzSave','保存视图')}${wbtn('bzRankCSV','导出表格')}</div>
 ${saved.length?`<div class="bzQuick">${saved.map((s,i)=>wbtn('bzLoad:'+i,esc(s.title),'minor')).join('')}</div>`:''}
 <p class="sub">点击名称查看账号与作品。占比按当前指标计算，负增长单独汇总。上期 ${brief(b.prevStart)} — ${brief(b.prevEnd)}。</p>
 <div id="bzTable"></div><div id="bzExtra"></div>`;
 const update=()=>{
 const key=state.order,all=b[group],prev=b.previous[group];
 const keys=[key,...shown.filter(x=>x!==key)];
 const vals=all.map(x=>x[key]);const pos=vals.reduce((n,x)=>n+Math.max(0,x||0),0),neg=vals.reduce((n,x)=>n+Math.min(0,x||0),0);
 const rows=bzSort(all.filter(x=>[x.name,x.owner,x.subject,x.platform].join(' ').toLowerCase().includes(state.query.toLowerCase())),key,state.down);
 const heads=[t==='accounts'?'账号 / 负责人':'名称',bzNames[key],'贡献','较上期',...keys.slice(1).map(k=>bzNames[k])];
 const csv=[];
 const cells=rows.map(x=>{
 const i=all.indexOf(x),y=prev.find(z=>t==='accounts'?z.id===x.id:z.name===x.name);
 const share=x[key]!=null&&['views','net','natural_net','initial_growth','initial_followers','initial_accounts','counted_accounts','pub','fans','plays','viral','n','valid','works','new_hits'].includes(key)?x[key]/(x[key]<0?neg:pos):null;
 const change=y?.[key]!=null&&x[key]!=null?x[key]-y[key]:null;
 const desc=t==='accounts'?x.platform+' · '+(x.owner||'待填写'):'';
 csv.push([x.name+' '+desc,x[key],Number.isFinite(share)?share:null,change,...keys.slice(1).map(k=>x[k])]);
 return [wbtn('bzGroup:'+i,esc(x.name),'minor')+`<small>${esc(desc)}</small>`,`<strong>${bzNum(key,x[key])}</strong>`,Number.isFinite(share)?`<i class="bzBar" style="--bar:${100*share}%"></i>${pct(share)}`:'—',bzNum(key,change),...keys.slice(1).map(k=>bzNum(k,x[k]))]});
 W.csv=[heads,...csv];
 $('bzTable').innerHTML=bzTable(heads.map((h,i)=>i===1||i>=4?wbtn('bzSort:'+keys[i===1?0:i-3],h,'minor'):h),cells,'bzSticky');
 };
 $('bzOrder').onchange=e=>{state.order=e.target.value;update()};
 $('bzQuery').oninput=e=>{state.query=e.target.value;update()};update();
 const g=b.report.overall;
 $('bzExtra').innerHTML=`<div class="bzCall">加权涨粉率 ${pct(g.growth)}　账号平均 ${pct(g.avg_growth)}　中位 ${pct(g.median_growth)}　千播涨粉中位 ${bzNum('',b.team.mid)}<br>总净涨粉含新进账号首次入账，涨粉率仅按可比账号计算。参考分采用同表新增播放、涨粉、千播涨粉的平均百分位，仅供比较，不用于考核。</div>`;
 if(t==='content'){bzSubjectReview();bzTopics()}
}


function bzMedian(ns){const v=ns.filter(Number.isFinite).sort((a,b)=>a-b);return v.length?(v[Math.floor(v.length/2)]+v[Math.floor((v.length-1)/2)])/2:null}
function bzSum(ns){return ns.some(Number.isFinite)?ns.reduce((n,x)=>n+(x||0),0):null}
function bzTopics(){
 const r=W.report,map=new Map();
 for(const w of r.works){
 const tags=w.topics||[];for(const tag of tags.concat(tags.length>=2?[tags.slice(0,2).join(' + ')]:[])){if(!map.has(tag))map.set(tag,[]);map.get(tag).push(w)}}
 W.tags=[...map].sort((x,y)=>y[1].length-x[1].length);
 $('bzExtra').insertAdjacentHTML('beforeend',`<div class="bar"><h3>标签与常用组合</h3>${boss()?wbtn('bzAlias','合并同义词'):''}</div><p class="sub">同一作品可出现在多个标签中。题材沿用账号内容，标签来自作品标题及人工补充。千播涨粉仅代表关联账号整体。</p>`+bzTable(['标签','作品','账号','累计播放','平均播放','爆款率','近7天发布','关联账号千播涨粉'],W.tags.map(([tag,items],i)=>{
 const vs=items.map(x=>x.stock).filter(Number.isFinite),ids=new Set(items.map(x=>x.account_id)),a=W.biz.accounts.filter(x=>ids.has(x.id)&&x.efficiency!=null);
 return [wbtn('bzTagView:'+i,esc(tag),'minor'),items.length,ids.size,fn(bzSum(vs)),vs.length?fn(Math.round(bzSum(vs)/vs.length)):'—',vs.length?pct(vs.filter(v=>v>=10000).length/vs.length):'—',items.filter(w=>Date.parse(w.published_at)>=Date.parse(r.end)-604800000).length,bzNum('',bzMedian(a.map(x=>x.efficiency)))]
 })))
}
function bzPostTable(ws,source=W.report.works){
 const rows=ws.map(w=>[wbtn('bzWork:'+source.indexOf(w),esc(w.title||w.platform_post_id),'minor')+'<small>'+esc(label(w))+'</small>',esc(w.owner||'待填写'),publicationTime(w),fn(w.delta),fn(w.stock),fn(w.h24?.views),fn(w.d7?.views),pct(w.engage),esc(w.reason),esc(w.topics.join(' · '))]);
 return bzTable(['作品','负责人','发布','新增','累计','24h','7天','互动率','计算依据','标签'],rows)
}
function bzPosts(){
 const r=W.report,p=r.works,t=W.biz.team;
 $('bzBody').innerHTML=`<div class="bzTools"><select id="bzMode">${options([['all','全部作品'],['new','本期发布爆款'],['crossed','本期新晋爆款'],['growth','本期高增长'],['unknown','发布时间待核'],['missing','缺失与回退']],bzState.mode)}</select>
 <input id="bzWorkSearch" placeholder="搜索作品、账号或标签">${wbtn('bzRankCSV','导出当前列表')}</div>
 <div class="bzCall">本期新作爆款率 ${pct(t.hit)}　24 小时 ${pct(t.rate24)}（${t.n24} 条）　7 天 ${pct(t.rate7)}（${t.n7} 条）　全库 ${pct(t.historical)}<br>累计播放达到 1 万计爆款。时点容差 ±3 小时，仅用实际样本。高增长取本期新增播放前 10%，不计零增长。</div><div id="bzTable"></div>`;
 function update(){
 const term=$('bzWorkSearch').value.toLowerCase();bzState.mode=$('bzMode').value;
 const sort=bzSort(p.filter(x=>x.delta>0),'delta');
 const rows=(bzState.mode==='growth'?sort.slice(0,Math.ceil(sort.length/10)):bzSort(p.filter(w=>({all:true,new:w.new&&w.viral,crossed:w.crossed,unknown:!w.published_at,missing:w.delta==null&&!w.flags.includes('aged')})[bzState.mode]),'stock')).filter(x=>[x.title,x.handle,x.owner,x.display_name,...x.topics].join(' ').toLowerCase().includes(term));
 W.csv=[['作品ID','账号','标题','发布','本期新增','累计','24h','7天','互动率','核验','发布时间依据'],...rows.map(x=>[x.platform_post_id,x.handle,x.title,x.published_at,x.delta,x.stock,x.h24?.views,x.d7?.views,x.engage,x.reason,x.publication_note||x.publication_source])];
 $('bzTable').innerHTML=bzPostTable(rows)
 }
 $('bzWorkSearch').oninput=$('bzMode').onchange=update;update()
}
function bzHealth(){
 const data=W.biz.health;
 if(W.report.frozen){$('bzBody').innerHTML='冻结版本的缺项可在看板查看。实时采集状态请返回现名单。';return}
 const statuses=['成功','部分成功','失败','不可用','跳过','待采集','采集中'];
 const success=data.filter(v=>v.status==='成功').length,plan=data.filter(v=>v.status!=='跳过').length;
 const rows=data.filter(x=>!bzState.health||x.status===bzState.health||bzState.health==='预警'&&x.alerts.length);
 $('bzBody').innerHTML=`<p>应采 ${plan} 个 · 成功率 ${plan?pct(success/plan):'—'} · 失败和部分成功可到采集机核对回执后补采。 ${boss()?wbtn('bzNotice',bzStore('notice')?'关闭桌面提醒':'启用桌面提醒','minor'):''}</p><div class="bzTools">${['',...statuses,'预警'].map(s=>wbtn('bzHealth:'+s,(s||'全部')+' '+data.filter(x=>!s||x.status===s||s==='预警'&&x.alerts.length).length,bzState.health===s?'btn primary':'btn light')).join('')}</div>
 <p class="sub">同一账号按最近回执或期末实采归类。等级仅提示复核。连续 3 天掉粉、连续 2 次采集失败、5 条成熟作品都低于历史中位数 30% 才提示对应风险。</p>`+bzTable(['账号','状态','最近有效采集','核验','健康信号','等级建议'],rows.map(x=>[wbtn('bzAccount:'+x.aid,esc(x.name),'minor'),esc(x.status),local(x.last),esc(x.reason),esc(x.alerts.join(' · '))||'—',x.grade]));
}
function bzCompare(){
 const b=W.biz,comp=bzState.common?b.common:b.changes;
 $('bzBody').innerHTML=`<div class="bzTools">${W.report.kind==='custom'?'<label>对照起始<input type="date" id="bzCmpStart" value="'+b.prevStart.slice(0,10)+'"></label>':''}
 <label>对照截止<input type="date" id="bzCmp" max="${W.me.until}" value="${b.prevEnd.slice(0,10)}"></label>${wbtn('bzCompare','应用对比')}${wbtn('bzCommon',bzState.common?'仅共同可比账号':'各期可见账号')}${wbtn('bzDaily','核对逐日合计')}</div><p>本期 ${brief(W.report.start)} 至 ${brief(W.report.end)}　对照 ${brief(b.prevStart)} 至 ${brief(b.prevEnd)}</p>`+
 bzTable(['指标','本期','对照期','差额','变化率'],Object.entries(comp).map(([k,x])=>[bzNames[k],bzNum(k,x.now),bzNum(k,x.prev),bzNum(k,x.delta),x.prev<=0?'—':pct(x.rate)]))
}
function bzGoals(){
 const b=W.biz;
 $('bzBody').innerHTML=`<p>目标按档期单独设置，默认留空。仅已结算数据可核算完成率。</p><div class="bzTools"><select id="bzTo">${options([['t','团队'],...b.owners.map((x,i)=>['o'+i,'负责人 · '+x.name]),...b.platforms.map((x,i)=>['p'+i,'平台 · '+x.name])])}</select><select id="bzMetric">${options(['net','views','pub','valid','viral','efficiency'].map(k=>[k,bzNames[k]]))}</select><input type="number" id="bzGoal" min="0" placeholder="目标值">${wbtn('bzAddGoal','保存目标','btn primary')}</div>`+
 bzTable(['范围','指标','目标','实际','完成率',''],b.goals.map((g,i)=>{
 const row=g.scope==='团队'?b.team:(g.scope==='负责人'?b.owners:b.platforms).find(x=>x.name===g.name),n=row?.[g.metric];
 return [esc(g.scope+' '+g.name),bzNames[g.metric],fn(g.target),bzNum('',n),n!=null?pct(n/g.target):'—',wbtn('bzClearGoal:'+i,'清除','minor')]}))
}
async function bzHistory(){
 const h=await bzApi('history');if(!nowPage('biz',W.version)||bzState.tab!=='history')return;
 W.bzHistory=h;
 $('bzBody').innerHTML=`<p>按当时完整登记名单保存。后续修订保留原版本，可随时按现名单复核。</p>${wbtn('bzFreeze','冻结当前结算','btn primary')} ${wbtn('bzLive','按现名单查看')}`+
 bzTable(['档期','冻结时间','版本',''],h.closes.map(x=>[brief(x.lo)+' — '+brief(x.hi),local(x.at),x.version,wbtn('bzRead:'+x.id,'打开','minor')]))+
 '<h3>人工修订</h3>'+bzTable(['时间','操作人编号','账号编号','字段','原值','修订值','依据',''],h.patches.map(x=>[local(x.at),x.actor,x.aid,esc(x.field),esc(x.before),esc(x.value),esc(x.why),x.id<0?'团队修订':x.undo||h.patches.some(q=>q.undo===x.id)?'已撤销':wbtn('bzUndo:'+x.id,'撤销','minor')]))+
 '<h3>本机采集批次</h3>'+bzTable(['批次','启动时间','状态',''],h.jobs.filter(x=>x.id>0).map(x=>[x.id,local(x.opened),esc(x.reason||x.state),wbtn('bzJob:'+x.id,x.reason?'恢复':'停用预览','minor')]))
}
function bizIdeas(r,cmp){
 const g=r.overall,ideas=[];
 if(bzCounted(g)<g.historical_accounts)ideas.push('先核对 '+(g.historical_accounts-bzCounted(g))+' 个未计入涨粉的账号，优先检查 '+Object.keys(g.excluded).join('、')+'。');
 const lead=bzSort(r.works.filter(x=>x.delta>0),'delta')[0];
 if(lead)ideas.push('复盘「'+(lead.title||lead.platform_post_id).slice(0,50)+'」带来的 '+fn(lead.delta)+' 次播放。下一条沿用相同题材，只调整开场，满 24 小时对比播放。');
 if(cmp.added_views?.delta<0)ideas.push('本期播放减少 '+fn(-cmp.added_views.delta)+' 次，先核对发布量和可比作品范围，再排查同账号内容表现。');
 if(!ideas.length)ideas.push('当前样本还不足以判断增长原因，先核对发布和采集记录。');
 return ideas
}
function bzDetailAccount(aid){
 const r=W.report,x=r.accounts.find(z=>z.account_id===aid);if(!x)return;
 const posts=r.works.filter(w=>w.account_id===aid),health=W.biz?.report===r?W.biz.health.find(h=>h.aid===aid):null,life=x.life||{};
 const select=(k,v,a)=>`<select id="bz${k}">${options([['','未设置'],...a.map(s=>[s,s])],v)}</select>`;
 popup('full','账号详情 · '+label(x),`<div class="bzCall">${publicLink(x.profile_url,x.handle,'打开主页','acctName')} · ${esc(x.current||'未填写')} · ${esc(x.subject)}<br>已知粉丝 ${fn(x.stock)} · 总净涨粉 ${sign(x.delta)}${bzInitial(x)?' · '+bzInitial(x):''} · 本期发布 ${posts.filter(w=>w.new).length} · ${esc(x.reason)}<br>${esc(health?.alerts.join(' · ')||'')}${x.handover?'本期有移交，缺准确交接快照时不拆分净增长。':''}</div>
 ${x.segments?.length?bzTable(['负责人','起点','终点','净涨粉'],x.segments.map(z=>[esc(z.owner),z.first?.captured_at?local(z.first.captured_at):'—',z.last?.captured_at?local(z.last.captured_at):'—',sign(z.delta)])):''}
 ${x.history.map(y=>`<p>${local(y.at)}　${esc(y.old_name)} → ${esc(y.new_name)}</p>`).join('')}
 ${boss()&&!r.frozen?`<div class="bzTools">${select('stage',life.stage,bzStages)}${select('status',life.status,bzStates)}${select('level',life.level,bzLevels)}<input id="bzRemark" placeholder="跟进备注" value="${esc(life.remark||'')}">${wbtn('bzLife:'+aid,'保存阶段与等级')}</div>`:''}${bzEditable()?wbtn('bzFixA:'+aid,'修订粉丝'):''}
 ${W.me.collector&&W.biz?.report===r&&!r.frozen?wbtn('bzFocus:'+aid,W.biz.focus.includes(aid)?'取消重点观察':'标为重点观察'):''} ${wbtn('bzOnly:'+aid,'查看账号趋势')} ${wbtn('bzAskA:'+aid,'小马复盘')}<h3>全部作品 · 按发布时间</h3>${bzPostTable([...posts].sort((a,b)=>String(b.published_at).localeCompare(String(a.published_at))))}
 ${health?bzTable(['采集日','状态','实采时间'],health.history.map(q=>[esc(q.day),esc(q.state),local(q.sampled)])):''}`)
}
function bzDetailWork(i){
 const x=W.report.works[i],s=x.social||{},others=W.report.works.filter(y=>y.account_id===x.account_id&&y!==x);
 const h=z=>z?fn(z.views)+' 次 · '+local(z.at)+' · 偏差 '+z.offset+' 分钟':'缺合格快照';
 popup('full','作品详情',`<div class="bzCall">${publicLink(x.url,x.title||x.platform_post_id,'打开作品','postName')}<br>${esc(x.platform)} · ${esc(label(x))} · 发布负责人 ${esc(x.author||'未填写')} · ${esc(x.subject)} · ${esc(x.topics.join(' / '))}</div>`+
 kv('发布时间',x.published_at?local(x.published_at)+(x.publication_source?' · '+x.publication_source:''):x.publication_note||(x.approx_new?'待核 · 本期首次发现 '+local(x.seen):'未知'))+kv('期末累计 / 新增',fn(x.stock)+' / '+fn(x.delta))+kv('实采 / 依据',local(x.stock_at)+' · '+(x.delta==null?x.reason:x.basis||x.reason))+
 kv('1 小时',h(x.h1))+kv('6 小时',h(x.h6))+kv('24 小时',h(x.h24))+kv('7 天',h(x.d7))+kv('同账号其他作品累计中位数',fn(bzMedian(others.map(y=>y.stock))))+kv('爆款判定',x.viral==null?'缺累计播放':x.viral?(x.crossed?'本期新晋爆款':'累计达到 1 万'):'未达 1 万')+
 kv('时长',x.duration==null?'—':x.duration+' 秒')+['likes','comments','shares','saves'].map((k,n)=>kv(['点赞','评论','分享','收藏'][n],fn(s[k])+' · '+pct(s[k]!=null&&s.views?s[k]/s.views:null))).join('')+
 kv('互动率（赞评 / 播放）',pct(x.engage))+kv('涨粉归因','无直接证据 · 同期账号存量净涨 '+sign(W.report.accounts.find(a=>a.account_id===x.account_id&&a.initial_followers==null)?.delta))+
 (x.retry?kv('重抓结果 · 仅供核对',fn(x.retry.views)+' · '+local(x.retry.at)):'')+
 (bzEditable()||boss()&&!W.report.frozen?wbtn('bzFixW:'+i,boss()?'补录时间 / 修订数据':'修订播放'):'')+wbtn('bzAskW:'+i,'小马分析')+(canTD()?wbtn('bzMaterial:'+i,'核对授权后转视频工具'):'')+
 bzTable(['实际采样时间','累计播放','增长曲线'],(x.curve||[]).map(([at,n])=>[local(at),fn(n),`<i class="bzBar" style="--bar:${n/Math.max(1,...x.curve.map(q=>q[1]))*100}%"></i>`])))
}


async function businessAction(v){
 const [k,arg]=v.split(':'),i=+arg,b=W.biz,r=W.report,s=bzState;
 const rerender=()=>{closePanel();return W.page==='biz'?businessPage():loadBoard()};
 switch(k){
 case 'bzGaps':return bizGaps(i);
 case 'bzArchive':return bzArchiveAccount(i);
 case 'bzArchived':W.personStatus='archived';W.personOwner='';return gotoPage('people');
 case 'bzNotice':{
 if(bzStore('notice'))bzStore('notice',false);
 else{
 if(!('Notification' in window)||await Notification.requestPermission()!=='granted')throw Error('桌面通知不可用，请检查系统权限。PathPony内仍会提示。');
 bzStore('notice',true)
 }
 return bzHealth()}
 case 'bzPast':{
 const old=await workAPI('brief',{action:'archive',id:i});popup('full','历史版本',bzOriginal(old));return}
 case 'bzTab':s.tab=arg;s.query='';s.health='';return renderBiz();
 case 'bzQuick':{const date=new Date(($('until').value||W.me.until)+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-i);$('byKind').value='custom';$('bzSince').value=date.toISOString().slice(0,10);return}
 case 'bzExplain':case 'bzDefine':{
 if(k==='bzDefine'&&i===3)return bizGaps(3);
 const g=r.overall;
 popup('full','统计口径与依据',`<div class="bzCall">${esc(r.start)} 至 ${esc(r.end)}<br>${esc(r.period_status)} · 版本 ${esc(r.version)} · 北京时间</div>
 ${bzSplitTable(g)}
 <h3>本期新增播放　${fn(g.added_views)}</h3>
 <p>往期新增 ${fn(g.old_views)} + 本期新作 ${fn(g.new_views)}。往期作品限期末倒推 30 天，须有两次有效播放。新作以发布为业务起点，取有效期末播放。超过窗口 ${g.aged} 条。新作缺有效期末 ${g.missing_new} 条，往期缺可比记录 ${g.missing_old} 条，发布时间未知 ${g.undated} 条。档期达到 30 天时，往期作品自然退出窗口。</p>
 <h3>总净涨粉　${sign(g.net)}</h3><p>${bzFanBreakdown(g)}。计入 ${fn(bzCounted(g))} 个账号。${Object.hasOwn(g,'initial_accounts')?'新进账号首份有效粉丝数只入账一次。同一统计期内，首笔加上之后的净变化，合计为该账号的期末粉丝。后续按正常增减计算。旧账号缺期初不会按新进处理。':'此版仅统计可比账号。'}</p><p>涨粉率仅按 ${fn(g.comparable_accounts)} 个两端可比的账号计算，取存量净涨除以同批期初粉丝总和。千播涨粉只计同时有可比粉丝与正新增播放的账号。</p>
 <p>资产变化 ${sign(g.asset_delta)} · 账号纳入 ${fn(g.included)} · 移除 ${fn(g.removed)} · 缺观测 ${g.movement_missing}。纳入用首条有效观测，移除用此前最后有效观测。移交时缺少快照则不拆分。</p>
 <p>本期账号看当前登记名单。全库合计取期末已知快照，沿用值不用于增量。发布数按左闭右开区间，首次发现仅作线索。爆款按累计播放 ≥ 10,000。赞评互动率为同时有赞评记录的作品赞评合计除以其播放。来源及时间见行尾明细。</p>
 ${wbtn('issues','缺项原因')} ${wbtn('bzExcel','下载依据')} ${wbtn('page:biz','经营分析')}`);return}
 case 'bzCards':case 'bzFields':{
 const cards=k==='bzCards',choices=cards?bzCardList(r.overall).map((x,j)=>[String(j),x[0]]):Object.entries(bzNames).filter(([key])=>Object.hasOwn(b.team,key)||key==='score');
 const which=cards?'cards':'fields',current=(bzStore(which)||(cards?[0,1,2,3,4,5]:['views','net','pub','fans','growth','efficiency','viral','hit','coverage','n'])).map(String);
 choices.sort(([x],[y])=>(current.includes(x)?current.indexOf(x):999)-(current.includes(y)?current.indexOf(y):999));
 popup('prefs',cards?'首页辅助指标':'经营明细列',`<div id="bzChoice">${choices.map(([key,name])=>`<div class="bar"><input type="checkbox" data-bzkey="${key}" ${current.includes(key)?'checked':''}>${name}<div class="fill"></div><button class="minor bzUp">上移 ↑</button></div>`).join('')}</div>${wbtn('bzSet:'+which,'保存','btn primary')}`);
 $('bzChoice').onclick=e=>{if(e.target.classList.contains('bzUp')){const row=e.target.parentNode;if(row.previousElementSibling)row.previousElementSibling.before(row)}};return}
 case 'bzSet':bzStore(arg,[...$('bzChoice').querySelectorAll(':checked')].map(x=>arg==='cards'?+x.dataset.bzkey:x.dataset.bzkey));closePanel();return arg==='cards'?boardHTML():renderBiz();
 case 'bzRankCSV':return bzCSV(W.csv);
 case 'bzSort':s.down=arg===s.order?!s.down:true;s.order=arg;return renderBiz();
 case 'bzDir':s.down=!s.down;return renderBiz();
 case 'bzSave':return popup('prefs','保存当前视图',`<label>名称<input id="bzTitle" maxlength="40"></label>${wbtn('bzSaveNow','保存','btn primary')}`);
 case 'bzSaveNow':{const title=$('bzTitle').value.trim();if(!title)throw Error('请输入名称');bzStore('saved',[{title,filter:W.filters,state:s,fields:bzStore('fields')},...(bzStore('saved')||[]).filter(x=>x.title!==title)].slice(0,20));closePanel();return renderBiz()}
 case 'bzLoad':{const item=bzStore('saved')[i];Object.assign(s,item.state);W.filters=item.filter;bzStore('fields',item.fields);return businessPage()}
 case 'bzExcel':{
 const data=await bzApi('excel',{version:r.version});const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 a.download='PathPony经营核对-'+r.version+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000);return}
 case 'bzGroup':{
 const field={owners:'owner',platforms:'platform',content:'subject'}[s.tab],x=b[s.tab==='content'?'subjects':s.tab][i];
 if(!field)return bzDetailAccount(x.id);
 const match=w=>(w[field]||'未填写')===x.name;
 popup('full',x.name,`<div class="bzCall">账号 ${x.n} · 新增播放 ${fn(x.views)} · 总净涨粉 ${sign(x.net)}${x.initial_accounts?'（'+bzFanBreakdown(x)+'）':''} · 发布 ${fn(x.pub)} · 每账号 ${bzNum('',x.per_account)} 粉</div>`+
 r.accounts.filter(z=>match(z)||field==='owner'&&z.segments?.some(match)).map(z=>wbtn('bzAccount:'+z.account_id,esc(label(z)),'btn light')).join(' ')+bzPostTable(r.works.filter(match)));return}
 case 'bzAccount':return bzDetailAccount(i);
 case 'bzMaterial':{
 const w=r.works[i];closePanel();return creativeCandidate({title:w.title,url:w.url,subject:w.subject,principal:w.owner,target:w.handle,product:String(w.platform_post_id),tags:w.topics.join(' '),result:'期末播放 '+fn(w.stock)+' · 本期新增 '+fn(w.delta)},true)}
 case 'bzWork':return bzDetailWork(i);
 case 'bzOnly':W.filters={...W.filters,aid:i,principal:'',frozen:0};return gotoPage('board');
 case 'bzAskA':case 'bzAskW':{if(!canTD())throw Error('需运营权限');const q=k==='bzAskA'?r.accounts.find(x=>x.account_id===i):r.works[i];closePanel();displayAI(true);$('ask').value='请复盘 @'+q.handle+' 的'+(q.title?'作品「'+q.title+'」':'本期表现')+'，分开说明事实、关联和待验证假设。';$('ask').focus();return}
 case 'bzTagView':return popup('full',W.tags[i][0],bzPostTable(W.tags[i][1]));
 case 'bzAlias':return popup('prefs','合并同义标签',`<label>原词<input id="bzWord"></label><label>归一为<input id="bzTarget"></label>${wbtn('bzAliasConfirm','保存')}`);
 case 'bzAliasConfirm':await bzApi('alias',{word:$('bzWord').value,target:$('bzTarget').value});return rerender();
 case 'bzLife':await bzApi('life',{aid:i,stage:$('bzstage').value,status:$('bzstatus').value,level:$('bzlevel').value,remark:$('bzRemark').value});return rerender();
 case 'bzHealth':s.health=arg;return bzHealth();
 case 'bzCompare':s.compareEnd=$('bzCmp').value;s.compareStart=$('bzCmpStart')?.value||'';return businessPage();
 case 'bzCommon':s.common=!s.common;return bzCompare();
 case 'bzDaily':{
 if(r.frozen)throw Error('请按现名单查看逐日变化');
 const d=await bzApi('daily');popup('full','逐日核对',`<p>档期首尾独立计算。各日样本变化、移交与缺采、新作和滚动 30 天范围都会造成差额。</p>`+
 bzTable(['指标','本期','逐日已知合计','差额'],[['总净涨粉',r.overall.net,d.net],['播放',r.overall.added_views,d.views]].map(([k,x,y])=>[k,fn(x),fn(y),x!=null&&y!=null?sign(x-y):'—']))+
 bzTable(['日期','可比账号','总净涨粉','作品','新增播放','非准点账号'],d.rows.map(x=>[x.day,x.comparable_accounts,sign(x.net),x.comparable_posts,fn(x.added_views),x.approx_accounts])));return}
 case 'bzAddGoal':{const p=$('bzTo').value,x=+p.slice(1);await bzApi('goal',{scope:({t:'团队',p:'平台',o:'负责人'})[p[0]],name:p==='t'?'':p[0]==='p'?b.platforms[x].name:b.owners[x].name,period:r.kind+r.end.slice(0,10),metric:$('bzMetric').value,value:$('bzGoal').value});return rerender()}
 case 'bzClearGoal':await bzApi('goal',{...b.goals[i],value:''});return rerender();
 case 'bzAutoTask':await bzApi('autoTask',{enabled:!b.autoTask});return rerender();
 case 'bzFocus':{
 const enable=!b.focus.includes(i);
 if(enable&&!confirm('若采集机启用了早期补采，会按已发现的作品在 1 小时、6 小时缺样时发起收费查询。确认选择此账号？'))return;
 await bzApi('focus',{aid:i,enabled:enable});return rerender()}
 case 'bzTrack':await bzApi('task',{topic:bizIdeas(r,b.changes)[i],period:r.end.slice(0,10)});return rerender();
 case 'bzFinish':await bzApi('finish',{id:i});return rerender();
 case 'bzFreeze':if(confirm('冻结当前完整结算？旧版仍会保留。')){await bzApi('freeze',{version:r.version});return bzHistory()}return;
 case 'bzRead':{const row=W.bzHistory.closes.find(x=>x.id===i);W.filters={kind:row.kind,until:row.hi.slice(0,10),since:row.lo.slice(0,10),frozen:i};return gotoPage('board')}
 case 'bzLive':W.filters={kind:r.kind,until:r.end.slice(0,10),since:r.start.slice(0,10)};return gotoPage('board');
 case 'bzUndo':if(confirm('撤销这条人工修订？将保留记录。')){await bzApi('undo',{id:i});return rerender()}return;
 case 'bzJob':{
 const p=await bzApi('preview',{job:i});return popup('prefs','批次调整预览',`<p>涉及 ${p.aids} 个账号、${p.count} 条原始观测。影响包含该采样日的现名单看板。已冻结快照不变，历史报表需核对版本。</p><label>调整依据<input id="bzWhy"></label>${wbtn('bzToggle:'+i,'确认调整','btn primary')}`)}
 case 'bzToggle':await bzApi('disable',{job:i,restore:!!W.bzHistory.jobs.find(x=>x.id===i).reason,why:$('bzWhy').value});return rerender();
 case 'bzRecords':{
 const st=await bzApi('patchStatus');
 const states={applied:'本机生效',queued:'待提交',sent:'等回执',synced:'团队已生效',conflict:'数值冲突',rejected:'未通过',failed:'发送失败'};
 return popup('full','我的修订 · 最近 50 条','<div class="bzCall">'+esc(st.message)+' '+wbtn('bzRecords','刷新回执','minor')+'</div>'+
 bzTable(['账号 / 作品','结算点','字段','修订值','状态','回执'],st.rows.map(z=>{
 const a=r.accounts.find(x=>x.account_id===z.aid);
 return [esc(a?label(a)+' · '+a.platform:'账号 #'+z.aid)+(z.obj?'<small>'+esc(z.obj)+'</small>':''),esc(z.edge.slice(0,16).replace('T',' ')),z.obj?'播放':'粉丝',fn(z.value),esc(states[z.state]||z.state),
 esc(z.message)+(z.state==='failed'?wbtn('bzResend:'+z.id,'重试','minor'):'')]}),'bzHistory'))}
 case 'bzResend':await bzApi('patchRetry',{id:arg});return businessAction('bzRecords')
 case 'bzFixA':case 'bzFixW':{
 const w=k==='bzFixW'?r.works[i]:null,x=w||r.accounts.find(t=>t.account_id===i);
 if(!x||k==='bzFixW'&&!w||r.frozen)throw Error('请重新打开当前结算期核对。');
 const numeric=bzEditable(),cap=numeric?await bzApi('patchStatus'):null;
 if(W.report!==r)throw Error('数据已更新，请重新选择。');
 const fields=numeric?[w?['views','作品播放']:['followers','粉丝数']]:[];
 if(w&&boss())fields.push(['published_at','发布时间'],['visibility','可见状态'],['tags','辅助标签']);
 if(!fields.length)throw Error('需先加入团队并取得账号明细权限。');
 W.fix={obj:w?.platform_post_id||'',aid:x.account_id,version:r.version};
 const point=slot=>{const v=x[slot]?.[w?'views':'followers'];return v==null?'未取得':fn(v)};
 popup('prefs','修订数据','<div class="bzEdit"><b>'+esc(label(x)||x.handle)+' · '+esc(x.platform)+'</b>'+(w?'<small>'+esc(w.title||w.platform_post_id)+'</small>':'')+
 '<label>修订字段<select id="bzField">'+options(fields)+'</select></label><label id="bzEdge">北京时间 · 结算点与原值<select id="bzSlot">'+
 options([['last','期末　'+r.end.slice(0,16).replace('T',' ')+'　'+point('last')],['first','期初　'+r.start.slice(0,16).replace('T',' ')+'　'+point('first')]],'last')+
 '</select></label><label>新值<input id="bzValue" autocomplete="off"></label><label>核对依据<input id="bzWhy" maxlength="160" placeholder="请注明数据来源、核实时间及原因"></label><div class="bzCall" id="bzFixTip"></div><div class="bar">'+wbtn('bzFix','确认修订','btn primary')+(numeric?wbtn('bzRecords','我的修订','minor'):'')+'</div></div>');
 ($('bzField').onchange=()=>{
 const field=$('bzField').value,num=['views','followers'].includes(field);
 $('bzEdge').hidden=!num;if(!num)$('bzSlot').value='last';
 $('bzValue').value='';$('bzValue').inputMode=num?'numeric':'text';
 $('bzValue').placeholder=num?'输入核实过的非负整数':({published_at:'2026-11-24T12:30:00+08:00',visibility:'可见、失效或未知',tags:'多个标签用英文逗号分开'})[field];
 $('bzFixTip').textContent=num?cap.message+' 原始读数保留，相关档期会重新计算。':'仅管理员可修改作品资料。';
 })();return}
 case 'bzFix':{
 const d={...W.fix,field:$('bzField').value,slot:$('bzSlot').value,value:$('bzValue').value.trim(),why:$('bzWhy').value.trim()};
 if(d.version!==r.version)throw Error('报表已更新，请重新选择。');
 if(!d.why||!d.value)throw Error('请填写修订值和核对依据。');
 if(['views','followers'].includes(d.field)&&(!/^\d+$/.test(d.value)||!Number.isSafeInteger(+d.value)))throw Error('请输入有效的非负整数。');
 const button=$('body').querySelector('[data-w="bzFix"]');
 if(button.disabled)return;button.disabled=true;
 try{
 const result=await bzApi('patch',d);
 if(result?.state&&result.state!=='applied')return popup('prefs','等待团队确认','<div class="bzCall">'+esc(result.message)+'</div>'+wbtn('bzRecords','查看回执')+wbtn('bzGaps:3','返回账号列表','minor'));
 await rerender();flash(result?.message||'已保存修订。');
 }finally{button.disabled=false}
 return}

 }
}


function bzOriginal(b){
 if(b.metrics)return bzEdition({body:b,kind:b.kind,phase:'original'},'');
 return `<section class="bzEdition"><p>${esc(local(b.start))} — ${esc(local(b.end))} · 原版 ${esc(b.version)}</p>
 ${b.advice?`<p>${esc(b.advice)}</p>`:''}${groupBlock(b.team)}${groupBlock(b.personal)}
 ${b.kind==='day'&&b.losses&&b.changes?dailyTables(b):''}</section>`
}
function bzRevision(item){
 const r=item.review,old=item.original;
 if(item.unverified)return '<p class="edDiff">当前无法核对最新数据，展示此前已保存的版本。</p>';
 if(!item.stale||!r)return '';
 const values=r.changes.map(x=>`${bzNames[x.key]} ${fn(x.before)} → ${fn(x.after)}`).join('，');
 const summary=values?'原报表与当前记录有差异，'+values+'。':'数据版本已更新，以下为当前本机核对结果。';
 const details=r.rows.length?bzTable(['变化','平台','作品','原发布时间','现发布时间','核对结果'],r.rows.map(x=>[
   esc(x.change),brand(x.platform),esc(x.title),x.before?brief(x.before):'—',x.after?brief(x.after):'—',esc(x.reason)])):
   r.complete?'已核对两版作品清单，发布作品一致。':'原版或本期明细不完整，无法确认每条作品的变化原因。';
 return `<details class="edDiff"><summary>${esc(summary)} 查看核对</summary>
 <p>按当前可见的登记账号和平台发布时间核对，同一账号下以平台作品编号匹配。原报表版本 ${esc(old.version)} 已保留。</p>
 ${details}${wbtn('opsOriginal:'+item.kind,'查看原报表','minor')}</details>`
}
function bzEdition(item,title){
 const b=item.body,g=b.metrics,k=b.kind;
 const name={day:'明日重点',week:'下周重点',month:'下月重点'}[k],archived=item.phase==='original';
 const fold=(t,info,html)=>`<details><summary><b>${esc(t)}</b><span>${esc(String(info||''))}</span></summary>${html}</details>`;
 const groups=(label,ls)=>bzTable([label,'发布','新增播放','总净涨粉','千播涨粉','新作爆款','有效覆盖'],ls.map(x=>[esc(x.name),fn(x.pub),fn(x.views),sign(x.net)+(x.initial_accounts?'<small>含新进 '+sign(x.initial_growth)+'</small>':''),bzNum('',x.efficiency),fn(x.viral),pct(x.coverage)]));
 const works=ws=>bzTable(['作品','账号','发布','期末播放','新增'],ws.map(w=>[publicLink(w.url,w.title||w.platform_post_id,'打开作品','postName'),esc(label(w)),w.publication_note?esc(w.publication_note):brief(w.published_at),fn(w.stock),fn(w.delta)]));
 const lines=b.lines||[],actions=b.actions||[],list=rows=>rows.map(x=>`<p>${esc(x)}</p>`).join('');
 const first=lines[0]||'本期可比数据不足，暂缓判断。',todo=actions[0]||'先确认采样覆盖，再比较表现。';
 const owners=b.owners||[],posts=b.posts||[],breakouts=b.breakouts||[],signals=b.signals||[];
 const pace=b.pace||[],freq=b.frequency||{};
 const notices=b.partial||b.partialViews?`<p class="edDiff">本月有 ${fn(b.partial||0)} 个账号、${fn(b.partialViews||0)} 条作品从月内首次有效快照起算。</p>`:'';
 return `<section class="card edition bzEdition edCompact" ${archived?'':`id="edition-${k}"`}>${title}
 <div class="edMeta"><span>${esc(local(b.start).slice(0,16))} 至 ${esc(local(b.end).slice(0,16))}</span><span>${archived?'原始报表':item.unverified?'已缓存':'本机核对'} · 可见团队</span></div>
 ${bzRevision(item)}${notices}
 <div class="periodFrame${archived?" archived":""}">${edSide(item,"prev")}<div class="edKpi">${['net','added_views','published_total','viral'].map(key=>{
 const m=b.comparison?.[key],value=g[key],delta=m?.delta;
 return `<div><span>${bzNames[key]}</span><strong>${key==='net'?sign(value):fn(value)}</strong><small>${delta==null?'暂无环比':'比上期 '+sign(delta)+(m.rate!=null?' · '+pct(m.rate):'')}</small></div>`
 }).join('')}</div>${edSide(item,'next')}</div>
 <div class="edMeta"><span>往期新增 ${fn(g.old_views)}　新作播放 ${fn(g.new_views)}</span><span>涨粉计入 ${fn(bzCounted(g))} / ${fn(g.historical_accounts)} 个账号 · 两端可比 ${fn(g.comparable_accounts)}</span></div>
 ${b.findings?.length?edFindings(b,name,todo):`<div class="edLead"><b>本期观察</b><span>${esc(first)}</span><b>${name}</b><span>${esc(todo)}</span></div>`}
 <div class="edFolds">
 ${b.findings?.length?edMovements(b):''}
 ${b.advice||lines.length>(b.findings?.length?0:1)||actions.length>1?fold('分析与建议',b.advice?'含小马分析':'本机分析',list(lines.slice(b.findings?.length?0:1))+list(actions.slice(1))+(b.advice?`<div class="briefAdvice"><b>小马分析</b><p>${esc(b.advice)}</p></div>`:'')):''}
 ${b.forecasts?.length?fold('本期目标',b.forecasts.length+' 项',bzTable(['范围','指标','目标','实际','完成率'],b.forecasts.map(v=>[esc(v.scope+' '+v.name),bzNames[v.metric],fn(v.target),bzNum(v.metric,v.actual),pct(v.completion)]))):''}
 ${fold('负责人表现',owners.length+' 人',groups('负责人',owners))}
 ${b.personal?.all?fold('我的账号',b.personal.all+' 个',groupBlock(b.personal)):''}
 ${b.team?fold('团队重点账号与作品','领先与靠后',groupBlock(b.team)):''}
 ${k!=='day'?fold('题材表现',(b.subjects||[]).length+' 类',groups('题材',b.subjects||[])):''}
 ${k==='month'?fold('平台表现',(b.platforms||[]).length+' 个平台',groups('平台',b.platforms||[])):''}
 ${fold('本期发布',g.published_total==null?'数据不足':fn(g.published_total)+' 条',works(posts))}
 ${fold('本期新晋爆款',breakouts.length+' 条',works(breakouts))}
 ${fold('重点异常',signals.length+' 个账号',bzTable(['账号','负责人','异常'],signals.map(x=>[esc(x.name),esc(x.owner),esc(x.alerts.join('、'))])))}
 ${k==='day'&&b.losses&&b.changes?fold('采集与账号变动','异常或缺采 '+b.losses.length+' · 变动 '+b.changes.length,dailyTables(b)):''}
 ${fold('发布节奏与首日表现',pace.length+' 个时段',`<p>同账号相邻作品间隔中位数 ${bzNum('',b.interval)} 小时。按自然日发布 1 条、2 条、3 条及以上的账号日分别为 ${[1,2,3].map(i=>freq[i]||0).join(' / ')}。</p>`+bzTable(['日期类型','北京时间','首日有效样本','播放中位数'],pace.map(x=>[x.weekend?'周末':'工作日',x.start+'—'+(x.start+4)+' 时',x.n,fn(x.typical)])))}
 ${b.work?.enabled?fold('工作量',b.work.rows.length+' 条',bzTable(['人员','业务成果','数量'],b.work.rows.map(x=>[esc(x.name),esc(x.kind),fn(x.qty)]))):''}
 </div>
 <div class="edMeta edSource"><span>${archived||item.unverified?'生成于':'核对于'} ${esc(local(b.created))} · 版本 ${esc(b.version)}${b.lastSync?' · 同步 '+esc(local(b.lastSync)):''}</span>
 ${item.original?wbtn('opsOriginal:'+k,'原报表','minor'):''}
 ${item.archives?.length?`<details><summary>历史版本 · ${item.archives.length}</summary>${item.archives.map(v=>wbtn('bzPast:'+v.id,esc(local(v.created)+' · '+v.version),'minor')).join(' ')}</details>`:''}</div>
 </section>`
}

async function bzSignal(){
 if(typeof W==='undefined'||!W.me?.user||!boss()||W.exiting||W.reloading||W.bzChecking)return;
 const uid=W.me.user.id;
 W.bzChecking=true;
 try{
 const x=await bzApi('signal',{filter:{}});
 if(!x||W.me?.user?.id!==uid||x.closed===bzStore('lastSignal'))return;
 const title=x.urgent?'PathPony · 采集异常需要核查':'PathPony · 采集结果待核对';
 const body='失败 '+x.failures+' 个，部分成功 '+x.partials+' 个，拦截异常归零 '+x.rejected+' 个。请在数据采集查看回执。';
 bzStore('lastSignal',x.closed);
 if(x.urgent){
 const box=document.createElement('section');box.className='bzAlert';box.setAttribute('role','alert');
 document.querySelector('.bzAlert')?.remove();
 box.innerHTML='<b>'+title+'</b><p>'+esc(body)+'</p><button class="btn light">知道了</button> <button class="btn primary">查看回执</button>';
 box.onclick=e=>{if(e.target.tagName==='BUTTON'){box.remove();if(e.target.classList.contains('primary'))gotoPage('capture')}};
 document.body.append(box);
 }else flash(body);
 if(bzStore('notice')&&window.Notification?.permission==='granted')new Notification(title,{body,tag:'ark-collection'});
 }catch{}finally{W.bzChecking=false}
}
setTimeout(bzSignal,6000);
setInterval(bzSignal,30000);


function bzSubjectReview(){
 const b=W.biz;
 const rows=b.subjects.map(x=>{
 const prev=b.previous.subjects.find(y=>y.name===x.name),change=x.typical!=null&&prev?.typical>0?x.typical/prev.typical-1:null;
 const canCompare=x.mature>=5&&prev?.mature>=5&&change!=null;
 const action=!canCompare?'先补齐两期各 5 条有效新作':change>=.15&&x.hit>=prev.hit&&x.efficiency>0?'保留题材，再做同账号对照':change<=-.3&&x.hit<=prev.hit?'先检查曝光时长与首日播放':'保持小批量观察';
 return [esc(x.name),fn(x.mature),fn(x.typical),pct(x.hit),bzNum('efficiency',x.efficiency),pct(change),action]
 });
 $('bzExtra').insertAdjacentHTML('beforeend','<h3>下一期题材建议</h3><p class="sub">新作播放看中位数。两期各有 5 条以上，提升至少 15%、爆款率不降、账号千播涨粉为正时建议复测。下降至少 30% 且爆款率未升时先核查。发布时间和样本结构会影响结果。</p>'+bzTable(['题材','有效新作','中位播放','爆款率','千播涨粉','中位数变化','建议'],rows))
}

// Reconcile the two headline cards from the exact report currently on screen, including a frozen report.
function bzGapKind(x,posts){
 const flags=x.flags||[];
 if(posts){
  if(flags.includes('undated'))return '缺发布时间';
  if(flags.includes('counter_reset'))return '播放回退';
  if(x.new&&(!x.last||flags.includes('no_close')))return '新作缺有效期末';
 }
 if(flags.includes('rejected_zero'))return '异常归零已拦截';
 if(flags.includes('unconfirmed_zero'))return '零值未确认';
 const prefix=posts?'往期':'';
 if(flags.includes('missing_both')||flags.includes('missing_start')&&flags.includes('missing_end'))return prefix+'两端缺记录';
 if(flags.includes('missing_start'))return prefix+'缺期初';
 if(flags.includes('missing_end'))return prefix+'缺期末';
 return x.reason||reason(x)||'需核验';
}
function bzEditable(){return !W.report.frozen&&W.report.kind!=='latest'&&(W.me.canPatch??boss())}
function bzAuditStatus(x,posts){
 if(!posts&&x.initial_followers!=null)return '首次入账';
 if(!posts&&x.delta!=null)return x.manual?'人工修订':x.first?.partial?'区间可比':'采集正常';
 const kind=bzGapKind(x,posts);
 if(posts||!x.gap)return kind;
 const {fans='',fanNote=''}=x.gap;
 if(/旧规则/.test(fans))return fans;
 if(/归零|零值/.test(kind))return kind;
 if(/字段为空/.test(fans)&&!fans.includes('失败'))return '粉丝字段为空';
 if(/失败/.test(fans)){
 const m=fanNote.match(/(?:失败|中断)（([^（）]+)）/);
 return m?m[1].split(/[，。（]/)[0]:'采集失败 · 待查';
 }
 return fans||kind;
}
function bzTone(k){
 if(k==='采集正常'||k==='首次入账')return 'ok';
 if(k==='人工修订')return 'fix';
 if(k.includes('旧规则'))return 'skip';
 return /失败|拦截|归零|回退|无法|拒绝|字段为空|标识|未找到|限制|超时/.test(k)?'bad':'warn'
}
function bzArchiveTarget(x){
 if(!boss()||W.me.summaryOnly||W.report.frozen||!x)return;
 return W.me.people.find(p=>p.id===x.account_id&&p.reg_id&&!p.archived&&p.platform===x.platform&&p.handle===x.handle)
}
async function bzArchiveAccount(id){
 const r=W.report,page=W.page,rows=$('bzGapRows');
 if(W.changingPerson||!rows||W.gapMetric!==3||!['board','biz'].includes(page))return;
 const x=W.missing.find(v=>v.account_id===id);
 const p=bzArchiveTarget(x);
 if(!p||!r.accounts.includes(x))throw Error('账号已变化，请刷新看板后重新核对。');
 const team=!!W.me.collector;
 const who=(brands[platforms.indexOf(p.platform)]||p.platform)+' · @'+p.handle;
 const scope=team?'将移出团队看板和后续采集名单，成员下次同步时生效。':'仅从本机看板移除，团队登记和采集不变。';
 if(!confirm('确认归档「'+p.label+'」？\n'+who+'　负责人 '+(p.owner||'未填写')+'\n\n'+scope+'\n历史记录保留，可在「账号管理 → 已归档」恢复。'))return;
 W.changingPerson=true;
 const table=rows.querySelector('.bzGapTable');
 const previous={top:table?.scrollTop,left:table?.scrollLeft,notice:'已归档 '+who+'。'+(team?'成员下次同步时生效。':'仅本机生效。')};
 for(const key of ['bzGapPlatform','bzGapText','bzGapfans','bzGapplay'])previous[key]=$(key)?.value;
 previous.kind=rows.dataset.kind;
 const buttons=rows.querySelectorAll('.bzArchive');
 buttons.forEach(b=>b.disabled=true);
 let applied=false;
 try{
  await workAPI('roster',{edit:'archiveChecked',ids:[id],identity:[p.reg_id,p.platform,p.handle,p.label,p.owner],collector:team});
  applied=true;
  p.archived=1;W.chosen.delete(id);
  if(+W.filters.aid===id)W.filters.aid=0;
  if(!await syncMe())return;
  if(page!==W.page||r!==W.report)return;
  if(W.filters.principal&&W.filters.attribution!=='history'&&!W.me.people.some(q=>q.owner===W.filters.principal&&!q.archived))W.filters.principal='';
  if(page==='board')await loadBoard();else await businessPage();
  if(page===W.page&&W.report!==r&&$('panel').open&&$('bzGapRows')===rows)bizGaps(3,previous);
  else flash(previous.notice);
 }catch(e){
  if(!applied)throw e;
  if($('bzGapRows')===rows)closePanel();
  throw Error(previous.notice+'看板尚未刷新，请重新打开看板。')
 }finally{W.changingPerson=false;buttons.forEach(b=>b.disabled=false)}
}
function bizGaps(metric,saved=null){
 const r=W.report,g=r.overall,posts=metric===2,all=metric===3;
 const fans=r.accounts.filter(x=>x.delta==null);
 const views=r.works.filter(x=>x.delta==null&&!x.flags?.includes('aged')&&!x.flags?.includes('future_post'));
 const rows=posts?views:all?[...r.accounts].sort((a,b)=>platforms.indexOf(a.platform)-platforms.indexOf(b.platform)||label(a).localeCompare(label(b),'zh-CN')):fans,unit=posts?'条':'个';
 const byAccount=new Map(),counts=new Map();
 for(const w of r.works){
  let rec=byAccount.get(w.account_id);
  if(!rec){rec={};byAccount.set(w.account_id,rec)}
  rec.total=(rec.total||0)+1;
  rec.end=(rec.end||0)+(w.last?.views!=null?1:0);
  if(w.delta==null&&!w.flags?.some(z=>z==='aged'||z==='future_post'))rec.pending=(rec.pending||0)+1;
  if(w.first?.views!=null)rec.first=true;
  if(w.last?.views!=null)rec.last=true;
 }
 const groups=rows.map((x,rowIndex)=>{
  const kind=bzAuditStatus(x,posts);
  counts.set(kind,(counts.get(kind)||0)+1);
  return {x,kind,rowIndex}
 });
 const known=posts?g.comparable_posts:bzCounted(g);
 const label_=posts?'新增播放':all?'当前登记账号':'总净涨粉';
 const links=[...counts].sort((a,b)=>b[1]-a[1]);
 const tip=posts?'待核作品未计入新增播放。往期仅计期末往前 30 天内发布的作品，须有期初和期末有效播放。新作只需有效期末播放。'+(g.aged?'另有 '+fn(g.aged)+' 条超过窗口，未列入待核。':''):
 bzFanBreakdown(g)+'。按当前看板筛选。状态按粉丝采样判定，作品覆盖单列。点击账号打开主页，展开依据查看实采与回执。';
 const filters=(field,caption)=>{
  const counts=new Map();
  for(const {gap} of fans)if(gap?.[field])counts.set(gap[field],(counts.get(gap[field])||0)+1);
  return counts.size?`<select aria-label="${caption}" id="bzGap${field}">${options([['',caption],...[...counts].map(([k,n])=>[k,k+' · '+n])],'')}</select>`:''
 };
 popup('full',label_+' · 数据核对',`<div class="bzGap">
 <div class="bar">${wbtn('bzGaps:3','全部账号 '+r.accounts.length,all?'btn primary':'btn light')}
 ${wbtn('bzGaps:0','未计入总净涨粉 '+fans.length,posts||all?'btn light':'btn primary')}
 ${wbtn('bzGaps:2','播放待核 '+views.length+' 条',posts?'btn primary':'btn light')}<div class="fill"></div>${bzEditable()?wbtn('bzRecords','我的修订','minor'):''}${wbtn('exportIssues','导出全部缺项','minor')}</div>
 <p>${esc(brief(r.start))} — ${esc(brief(r.end))} · 北京时间　已计入 ${fn(known)} ${posts?'条作品':'个账号'}。 ${esc(tip)}</p>
 <div class="bzGapKinds"><button data-bucket="-1" aria-pressed="true">全部 ${fn(rows.length)} ${unit}</button>${links.map(([kind,count],n)=>`<button data-tone="${bzTone(kind)}" data-bucket="${n}" aria-pressed="false">${esc(kind)} <b>${fn(count)}</b></button>`).join('')}</div>
 <div class="bzTools"><select aria-label="按平台核对" id="bzGapPlatform">${options([['','全部平台'],...platforms.map((p,i)=>[p,brands[i]])],'')}</select>
 ${posts?'':filters('fans','全部粉丝核对结果')+filters('play','全部作品表现')}
 <input id="bzGapText" type="search" placeholder="${posts?'账号、负责人或作品':'账号、负责人或备注'}" aria-label="搜索待核条目">
 <span id="bzGapCount" aria-live="polite"></span><div class="fill"></div>${boss()&&W.me.collector&&!r.frozen?wbtn('page:capture','查看采集回执','minor'):''}</div>
 ${saved?.notice?'<div class="bzArchivedNote" role="status">'+esc(saved.notice)+wbtn('bzArchived','查看已归档','minor')+'</div>':''}
 <div id="bzGapRows"></div></div>`);
 let active='';
 if(saved){
  for(const key of ['bzGapPlatform','bzGapText','bzGapfans','bzGapplay']){
   if($(key)&&saved[key])$(key).value=saved[key]
  }
  if(saved.kind&&counts.has(saved.kind))active=saved.kind
 }
 function note(x,k){
  if(!posts){
   const receipt=Object.entries(x.receipts||{}).map(([date,codes])=>date+' '+(codes.includes('rejected_zero')?'归零拦截':'采集失败'));
   const cause=x.reason||reason(x);
   if(cause!==k&&cause!=='已计入')receipt.unshift(cause);
   return [...new Set(receipt)].join(' · ')||(!x.first||!x.last?'缺少对应结算记录，未找到明确的失败回执。':'请核对原始观测和结算记录。');
  }
  if(k==='缺发布时间'&&x.publication_note)return x.publication_note;
  if(k==='缺发布时间')return x.seen?'首次发现 '+local(x.seen)+'，不能代替发布时间。':'未取得平台发布时间，无法判定归属。';
  if(k==='播放回退')return x.retry?'定向重抓 '+fn(x.retry.views)+' 次 · '+local(x.retry.at)+'，待核验。':'保留原始播放数，核验前暂停计算增量。';
  if(k==='新作缺有效期末')return x.last?'期末观测早于发布时间或数值无效。':'发布后未取得有效期末播放。';
  const rec=byAccount.get(x.account_id)||{};
  const sides=[!x.first&&rec.first?'期初':'',!x.last&&rec.last?'期末':''].filter(Boolean);
  return sides.length?sides.join('、')+'采到同账号其他作品，未取得本条有效播放。':x.first?.partial?'只有月内观测，缺完整起点。':'缺少对应实采，较早累计值不能代替增量。';
 }
 const value=(x,side)=>{if(!posts&&side==='first'&&x.initial_followers!=null)return '无需期初';const point=x[side],count=point?.[posts?'views':'followers'];return count==null?'—':fn(count)+'<small>'+esc(brief(local(point.captured_at)))+'</small>'};
 function render(){
  const p=$('bzGapPlatform').value,q=$('bzGapText').value.toLowerCase().trim();
  const fan=$('bzGapfans')?.value,play=$('bzGapplay')?.value;
  const selected=groups.filter(({x,kind})=>(!fan||x.gap?.fans===fan)&&(!play||x.gap?.play===play)&&(!active||kind===active)&&(!p||x.platform===p)&&(!q||[x.handle,x.display_name,x.owner,x.title,x.platform_post_id,kind,...Object.values(x.gap||{})].join(' ').toLowerCase().includes(q)));
  $('bzGapCount').textContent='匹配 '+fn(selected.length)+' '+unit+' · '+fn(new Set(selected.map(z=>z.x.account_id)).size)+' 个账号';
  $('bzGapRows').dataset.kind=active;
  $('bzGapRows').innerHTML=bzTable([posts?'账号与作品':'账号与主页',...(posts?['原因与核对依据']:['粉丝采集 · 原因','作品覆盖与表现']),'期初','期末','明细'],selected.map(({x,kind,rowIndex})=>[
   '<div class="bzGapName">'+publicLink(x.profile_url,label(x)||x.handle,'打开账号主页','acctName')+
   '<small>'+esc([brands[platforms.indexOf(x.platform)]||x.platform,'@'+x.handle,x.owner||'未填负责人'].join(' · '))+'</small>'+
   (posts?publicLink(x.url,x.title||x.platform_post_id,'打开作品','postName')+(x.published_at?'<small>发布 '+esc(local(x.published_at))+'</small>':''):'')+'</div>',
   '<span class="bzMark" data-tone="'+bzTone(kind)+'">'+esc(kind)+'</span>'+
   (x.delta!=null?'<small>总净涨粉 '+sign(x.delta)+(bzInitial(x)?' · '+bzInitial(x):'')+'</small>':posts?'<small>'+esc(note(x,kind))+'</small>':'<details><summary>'+esc(bzGapKind(x,false))+' · 依据</summary><small>'+esc(x.gap?.fanNote||note(x,kind))+'</small></details>'),
   ...(posts?[]:[(x.page_limit?'<span class="bzMark" data-tone="warn">作品列表未抓全 · 需续采</span><br>':'')+(byAccount.get(x.account_id)?.pending?wbtn('bzAccount:'+x.account_id,'播放待核 '+byAccount.get(x.account_id).pending+' 条 ›','minor')+'<br>':'')+(x.gap?'<details><summary>'+esc(x.gap.play)+'</summary><small>'+esc(x.gap.playNote)+'</small></details>':'期末有播放记录 '+(byAccount.get(x.account_id)?.end||0)+' 条<small>已知作品 '+(byAccount.get(x.account_id)?.total||0)+' 条</small>')]),value(x,'first'),value(x,'last'),
   '<div class="bzAuditActions">'+wbtn('missing:'+rowIndex,'核对','minor')+(bzEditable()?wbtn(posts?'bzFixW:'+r.works.indexOf(x):'bzFixA:'+x.account_id,'修订','minor'):'')+
   (all&&bzArchiveTarget(x)?wbtn('bzArchive:'+x.account_id,'归档','minor bzArchive',false,'归档 '+x.platform+' @'+x.handle+(W.me.collector?' · 团队登记':' · 仅本机')):'')+'</div>'
  ]),posts?'bzGapTable':'bzGapTable bzGapFans');
 }
 W.missing=rows;W.gapMetric=metric;
 $('bzGapText').oninput=render;$('bzGapPlatform').onchange=render;
 for(const id of ['bzGapfans','bzGapplay'])if($(id))$(id).onchange=render;
 for(const button of $('bzGapRows').parentElement.querySelectorAll('[data-bucket]'))button.onclick=()=>{
  active=links[+button.dataset.bucket]?.[0]||'';
  for(const el of button.parentElement.children)el.setAttribute('aria-pressed',String(el===button));
  render()
 };
 if(active)for(const el of $('bzGapRows').parentElement.querySelectorAll('[data-bucket]'))el.setAttribute('aria-pressed',String(links[+el.dataset.bucket]?.[0]===active));
 render();
 if(saved)$('bzGapRows').querySelector('.bzGapTable')?.scrollTo(saved.left||0,saved.top||0);
}

// Mask the part of a scrolling cell that passes behind the translucent pinned column.
(()=>{
 const tracked=new WeakMap();
 function columns(view){
  const table=view.querySelector('table'),head=table?.tHead?.rows[0];
  if(!head?.cells.length)return;
  const edge=head.cells[0].getBoundingClientRect().right;
  const inset=Array.from(head.cells,(cell,i)=>{
   if(!i||!view.scrollLeft)return 0;
   const box=cell.getBoundingClientRect();
   return Math.max(0,Math.min(box.width,edge-box.left))
  });
  const previous=tracked.get(table)||[];
  inset.forEach((n,i)=>{
   if(!i||n===(previous[i]||0))return;
   const clip=n?'inset(0 0 0 '+n+'px)':'';
   for(const body of table.tBodies)for(const row of body.rows)if(row.cells[i])row.cells[i].style.clipPath=clip
  });
  tracked.set(table,inset)
 }
 const selector='.rdTopics .opsScroll,.bzArea .bzScroll.bzSticky';
 document.addEventListener('scroll',e=>{if(e.target.matches?.(selector))columns(e.target)},true);
 const resize=new ResizeObserver(()=>document.querySelectorAll(selector).forEach(columns));
 if($('page'))resize.observe($('page'))
})();
