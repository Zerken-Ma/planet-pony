'use strict';
const RD={tab:'topics',sort:'views',channel:null,region:'',subject:'',days:30,query:'',view:0};
const rdLabels={topics:'讨论热度',rising:'上升词',posts:'热门作品',search:'找同类素材',watch:'对标监测',cost:'用量与费用'};
const rdBtn=(k,t,key=false)=>wbtn('rd'+k,t,key?'btn primary':'btn light');
const rdUSD=x=>x==null?'—':'$'+Number(x.toFixed(6));
const rdPlatform=p=>p==='douyin'?'抖音':brands[platforms.indexOf(p)]||p;
const rdSelect=(id,arr,v)=>'<select aria-label="'+({Source:'筛选平台',By:'排序方式',Channel:'平台',Subject:'题材',Region:'地区',Pool:'样本来源',Sort:'排序',License:'授权与使用',Days:'统计范围',Order:'费用排序',Site:'平台'}[id]||id)+'" id="rd'+id+'">'+options(arr,v)+'</select>';
const rdDim=(id,name,list,v)=>rdSelect(id,[['','全部'+name],...Array.from(new Set([...list,v].filter(Boolean))).map(x=>[x,x])],v);
const rdChannels=platforms.map((p,i)=>[p,brands[i]]);
const rdEmpty=label=>'<p class="sub">'+label+'</p>';
const rdTable=(h,rows)=>opsTable(h,rows,'当前范围没有可核实的记录');
function rdPostTable(items){
 return rdTable(['来源与作品','发布时间','播放','点赞','赞评合计','播放变化','操作'],items.map(x=>{
  const i=RD.data.posts.indexOf(x),src=esc(rdPlatform(x.platform)+' · '+x.source);
  const title=x.title||x.object,link=x.platform==='douyin'?esc(title):publicLink(x.url,title,'打开相关作品');
  return ['<div class="rdTitle"><small>'+src+'</small><b>'+link+'</b><small>'+esc([x.author,x.subject,x.region].filter(Boolean).join(' · '))+'</small></div>',
      x.published?brief(local(x.published)):'—',fn(x.views),fn(x.likes),fn(x.interactions),sign(x.growth),rdBtn('View:'+i,'详情')];
 }));
}
function rdTerm(x,body,chip=false){
 const post=x.refs.includes(x.example)&&RD.data.posts?.[x.example];
 const css=chip?'rdChip':'minor';
 if(!post?.url)return wbtn('rdTopic:'+x.i,body+(chip?'':'<em>暂无案例</em>'),css,false,x.word+' · 查看关联依据');
 const tip='查看典型视频 · '+rdPlatform(post.platform)+' · '+(post.title||x.word)+(post.views!=null?' · '+fn(post.views)+' 播放':'');
 return '<a class="'+css+' rdExample outside" target="_blank" rel="noopener noreferrer" href="'+esc(post.url)+'" title="'+esc(tip)+'" aria-label="'+esc(x.word+' · '+tip)+'">'+body+'<svg aria-hidden="true" viewBox="0 0 16 16" width="15" height="15"><circle cx="8" cy="8" r="8" fill="currentColor"/><path fill="white" d="M6 4.5v7l5.5-3.5z"/></svg></a>'
}
function rdTerms(d){
 const list=d.topics.map((x,i)=>({...x,i}));
 if(RD.tab==='rising')list.sort((a,b)=>b.rise-a.rise);
 const shown=list.filter(x=>RD.tab!=='rising'||x.rise>0);
 const rising=RD.tab==='rising';
 const chips=shown.slice(0,16).map(x=>{
  const n=rising?sign(x.rise):fn(x.score);
  return rdTerm(x,'<span>'+esc(x.word)+'</span><small>'+n+'</small>',true)
 }).join('');
 const rows=shown.map(x=>{
  const name=rdTerm(x,'<span>'+esc(x.word)+'</span>');
  return ['<div class="rdWord">'+name+'<small>'+esc(x.sources.join('、'))+'</small></div>',
   '<span class="rdHeat"><i style="--score:'+Math.min(100,Math.max(0,+x.score))+'%"></i>'+fn(x.score)+'</span>',
   fn(x.count),x.refs.length?wbtn('rdTopic:'+x.i,fn(x.refs.length)+' ›','minor rdMore',false,x.word+' · 查看全部关联作品'):'0',fn(x.views),fn(x.interactions),fn(x.now),
   '<span class="rdDelta '+(x.rise>0?'rdUp':x.rise<0?'rdDown':'')+'">'+sign(x.rise)+'</span>']
 });
 const cloud=chips?'<div class="rdTop"><div class="rdLegend"><h3>'+(rising?'上升词':'热门词条')+'</h3><span>'+(rising?'较前 24 小时提及增量':'热度得分 · 满分 100')+'</span></div><div class="rdCloud">'+chips+'</div></div>':'';
 return cloud+'<div class="rdLegend"><h3>词条明细</h3><span>'+fn(shown.length)+' 个词条 · '+fn(d.sample)+' 条样本</span></div>'+
   '<div class="rdTopics">'+rdTable(['词条 / 来源','热度','提及','作品','关联播放','赞评合计','近 24h','较前 24h'],rows)+'</div>'+
   '<p class="sub rdHint">带播放图标的词条可直达典型视频。点击作品数查看全部关联作品。</p>'+
   '<details><summary>统计范围与热度算法</summary><p>已采集样本内排行，不能代表全网搜索量。近 72 小时热榜、作品标题与可见账号新作评论，按词和话题提取，长中文片段按相邻两字切分。已知译词与同义词合并，典型视频优先选取标题或标签命中词条且可直达的可见视频，按播放、互动、点赞和采集时间排序。只在评论出现的词不用于推荐视频。</p><p>提及次数、关联作品数、累计播放、赞评合计、近 24 小时提及增量分别占 30、25、15、10、20 分。各项加一取对数后与当前样本最高值比较。缺失项不加分，下降项不加增长分。关联作品按平台和 ID 去重。</p></details>';
}
function rdRank(d){
 const key=RD.sort;
 const rows=d.posts.filter(x=>RD.pool==='own'?x.source==='自有新作':x.source!=='自有新作')
 .filter(x=>key==='all'||(key==='new'?x.published&&Date.parse(x.published)>=Date.parse(d.start)&&Date.parse(x.published)<=Date.parse(d.at):x[key]!=null))
 .sort((a,b)=>key==='new'?Date.parse(b.published)-Date.parse(a.published):key==='all'?0:b[key]-a[key]);
 return '<div class="bar">'+rdSelect('Pool',[['outside','外部样本'],['own','自有新作']],RD.pool||'outside')+
 rdSelect('Sort',[['views','高播放'],['likes','高点赞'],['interactions','高互动'],['growth','快速增长'],['new','近三日新作'],['all','全部样本']],key)+
 '<small>互动按赞评共同字段，增长按近 72 小时首次和最新有效观测计算。无对应数据的作品可在全部样本中查看。</small></div>'+rdPostTable(rows);
}
const rdWords={christmas:'圣诞节',relatable:'引发共鸣',vlog:'生活记录',ootd:'今日穿搭',realmadrid:'皇家马德里',funnypranks:'搞笑恶作剧',prankvideo:'恶作剧视频',gunnyprank:'恶作剧',song:'歌曲',outfitinspo:'穿搭灵感',booktok:'读书分享',dance:'舞蹈',funny:'搞笑',travel:'旅行',food:'美食',makeup:'化妆',fashion:'时尚',comedy:'喜剧',music:'音乐',prank:'恶作剧',fyp:'推荐页',viral:'热门'};
const rdNorm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/#/g,'').trim().replace(/\s+/g,' ');
function rdPhrases(d){
 const map=new Map();
 for(const x of d.terms){
  const word=rdNorm(x.word),zh=String(x.zh||'').trim();
  if(!word||word.length>40||word.split(' ').length>5)continue;
  if(!map.has(word))map.set(word,{word,zh:''});
  const v=map.get(word);
  if(!v.zh&&zh&&!/暂无翻译|未翻译|^[-—]$/.test(zh)&&rdNorm(zh)!==word)v.zh=zh;
 }
 for(const v of map.values())v.zh=v.zh||Object.prototype.hasOwnProperty.call(rdWords,v.word)&&rdWords[v.word]||'';
 return [...map.values()];
}
function rdMatches(){
 const q=rdNorm(RD.query);
 const tokens=q&&RD.phrases.some(x=>x.word===q||rdNorm(x.zh)===q)?[q]:[...new Set(q.split(' ').filter(Boolean))];
 const groups=tokens.map(t=>[t,...RD.phrases.filter(v=>v.word===t||rdNorm(v.zh)===t).flatMap(v=>[v.word,rdNorm(v.zh)]).filter(Boolean)]);
 const list=[];
 RD.index.forEach(({x,title,rest},i)=>{
  if(RD.site&&x.platform!==RD.site)return;
  if(RD.license==='licensed'&&!x.ownLicense||RD.license==='new'&&x.assetCount||RD.license==='used'&&!(x.assetUses>0))return;
  let score=0;
  for(const g of groups){
   if(g.some(t=>title.includes(t)))score+=3;
   else if(g.some(t=>rest.includes(t)))score++;
   else return;
  }
  list.push({x,i,score,date:Date.parse(x.published)||0});
 });
 return list.sort((a,b)=>(RD.by==='time'?b.date-a.date:RD.by==='plays'?(b.x.views??-1)-(a.x.views??-1):b.score-a.score)||(b.x.views??-1)-(a.x.views??-1)||b.date-a.date);
}
function rdCards(){
 const list=rdMatches(),n=list.length,all=RD.index.length;
 let html='<div class="rfCount"><strong>'+fn(n)+' 条作品</strong><span>本地可见 '+fn(all)+' 条</span>'+rdBtn('Reset','重置筛选')+'</div>';
 if(!n)return html+'<div class="rfZero"><b>'+(all?'没有找到符合条件的作品':'本机还没有可检索的作品')+'</b><p>'+(all?'试试更短的词，或切换到全部平台。':RD.data.admin?'请检查采集状态，或先从讨论热度里选取方向。':'请在偏好设置中检查团队数据同步，热词可先用于选题。')+'</p>'+(all?rdBtn('Reset','查看全部 '+fn(all)+' 条',true):rdBtn('Reload','重新读取',true))+rdBtn('Tab:topics','浏览讨论热度')+(canTD()?rdBtn('Import','导入链接或本地视频'):'')+'</div>';
 html+='<div class="rfGrid">'+list.slice(0,RD.limit).map(({x,i})=>{
  const title=x.title||x.object||'未命名作品';
  return '<article><div class="rfMeta"><b>'+esc(rdPlatform(x.platform))+'</b><span>'+esc(x.author||x.source||'作者未知')+'</span><time>'+(x.published?esc(brief(local(x.published))):'发布时间未知')+'</time></div>'+
   '<h3>'+(x.platform==='douyin'||!x.url?esc(title):publicLink(x.url,title,'打开原作品'))+'</h3>'+
   '<div class="rfStats">'+[['播放',fn(x.views)],['点赞',fn(x.likes)],['赞评合计',fn(x.interactions)],['播放变化',sign(x.growth)]].map(([t,v])=>'<div>'+t+'<strong>'+v+'</strong></div>').join('')+'</div>'+
   '<footer><span>'+esc(x.source||'')+' · '+(x.ownLicense?'已登记授权':x.assetCount?'已入库':'未入库')+'</span>'+rdBtn('View:'+i,'详情')+(canTD()&&x.url?rdBtn('Store:'+i,x.assetCount?'核对素材':'收藏',true):'')+'</footer></article>';
 }).join('')+'</div>';
 return html+(n>RD.limit?rdBtn('More','显示更多 · 还有 '+fn(n-RD.limit)+' 条'):'');
}
function rdRefresh(reset=true){
 if(!$('rdResults'))return;
 if(reset)RD.limit=12;
 $('rdResults').innerHTML=rdCards();
}
function rdSearch(d){
 RD.phrases=rdPhrases(d);RD.limit=12;
 RD.index=d.posts.map(x=>({x,title:rdNorm(x.title),rest:rdNorm([x.author,x.subject,x.search,...(x.tags||[])].join(' '))}));
 const sites=[...new Set(d.posts.map(x=>x.platform))];
 if(!sites.includes(RD.site))RD.site='';
 const sample=RD.index.map(x=>x.title+' '+x.rest);
 const hot=RD.phrases.slice(0,80).map((x,i)=>{
  const zh=rdNorm(x.zh);
  return {...x,i,count:sample.filter(s=>s.includes(x.word)||zh&&s.includes(zh)).length};
 }).sort((a,b)=>b.count-a.count);
 const pick=hot.slice(0,8).map(x=>rdBtn('Pick:'+x.i,esc(x.zh||x.word)+(x.zh?' <small>#'+esc(x.word)+'</small>':'')+(x.count?' <em>'+fn(x.count)+'</em>':''))).join('');
 return '<div class="rdFinder"><div class="rfHead"><h2>找同类素材</h2><span>本地检索 · 免费</span>'+(canTD()?rdBtn('Import','＋ 导入素材'):'')+'</div>'+
 '<div class="rfSearch"><input type="search" id="rdQuery" aria-label="搜索作品" maxlength="60" placeholder="搜标题、标签或作者，多个词用空格分开" value="'+esc(RD.query)+'">'+rdBtn('Filter','搜索素材',true)+'</div>'+
 (pick?'<div class="rfPicks"><b title="数字为全部可见作品中的匹配数量">试试热词</b>'+pick+'</div>':'')+
 '<div class="bar rfFilters">'+rdSelect('Source',[['','全部平台'],...sites.map(s=>[s,rdPlatform(s)])],RD.site)+rdSelect('License',[['all','全部状态'],['new','未入库'],['licensed','已登记授权'],['used','有使用记录']],RD.license||'all')+rdSelect('By',[['match','相关度优先'],['plays','播放量最高'],['time','最新发布']],RD.by||'match')+(d.canSearch?rdBtn('Search','联网搜抖音 · 付费 1 次'):d.admin?rdBtn('Tab:cost','联网搜索设置'):'')+'</div>'+
 '<div aria-live="polite" id="rdResults">'+rdCards()+'</div></div>';
}
function rdYoutube(y){
 if(!y)return '';
 const title='<h3>YouTube · 官方频道记录</h3>';
 if(!y.current)return title+rdEmpty('暂无频道记录。启用对标监测或时点补采后，可在这里按频道查看官方数据。');
 const active=y.current, options=y.choices.map(x=>[String(x.id),(x.id<0?'对标 · ':'本机复核 · ')+x.handle]);
 return title+'<div class="bar">'+rdSelect('Youtube',options,String(active.id))+
 publicLink('https://www.youtube.com/channel/'+active.channel,active.handle,'打开 YouTube 频道')+
 (active.id<0?'<small>公开订阅数 '+fn(y.followers)+' · 最多三位有效数字</small>':'')+'</div>'+
 rdEmpty('YouTube Data API v3 · 北京时间。对标展示最近采集的第一批作品，已登记频道展示近 30 天的定时和异常复核记录。')+
 rdTable(['作品','发布时间','采集时间','类型','播放','点赞','评论'],y.items.map(x=>[
   publicLink(x.url,x.title,'打开 YouTube 视频'),x.published?esc(local(x.published)):'—',esc(local(x.at)),
   esc(({watch:'对标',retry:'复核'})[x.kind]||x.kind),fn(x.views),fn(x.likes),fn(x.comments)]));
}
function rdWatch(d){
 const watched=d.posts.filter(x=>x.source==='对标账号');
 const fresh=watched.filter(x=>x.views>=10000);
 const priorities=watched.filter(x=>x.growth>=10000||x.views>=10000&&Date.parse(x.published)>=Date.parse(d.start));
 return rdEmpty('与自有账号分开统计。启用定时监测后，本机运行期间每天 08:00 后读取每个启用账号的第一批作品。'+(fresh.length?'观察到 '+fresh.length+' 条万播作品。':''))+
 (d.admin?'<div class="bar">'+rdSelect('Site',rdChannels,'tiktok')+'<input id="rdHandle" placeholder="公开账号名"><input id="rdCategory" placeholder="题材"><input id="rdCountry" placeholder="地区">'+rdBtn('Add','添加对标',true)+'</div>'+
 rdTable(['平台','账号','题材','地区','最近粉丝','当日采集','名单'],d.watch.map(x=>[esc(rdPlatform(x.platform)),esc(x.handle),esc(x.subject),esc(x.region),
 x.platform==='youtube'?'频道内查看':fn(d.posts.find(z=>z.source==='对标账号'&&z.author===x.handle&&z.platform===x.platform)?.followers),esc(x.result||'未执行'),rdBtn('Switch:'+x.id,x.enabled?'暂停':'恢复')])):'')+
 rdYoutube(d.youtube)+
 (priorities.length?'<h3>重点提醒 · 近三日新作破万或新增万播</h3>'+rdPostTable(priorities):'')+'<h3>对标作品</h3>'+rdPostTable(d.posts.filter(x=>x.source==='对标账号').sort((a,b)=>(b.views||0)-(a.views||0)));
}
function rdCosts(v){
 const order=RD.order||'count';
 const rows=v.metrics.slice().sort((a,b)=>order==='failed'?b.count-b.ok-a.count+a.ok:b[order]-a[order]);
 const sum=k=>rows.some(x=>x[k]!=null)?rows.reduce((n,x)=>n+(x[k]||0),0):null;
 const calls=rows.filter(x=>x.task!=='账单').reduce((n,x)=>n+x.count,0);
 return '<div class="bar">'+rdSelect('Days',[1,7,30,90].map(n=>[n,'近 '+n+' 天']),v.days)+rdBtn('Config','采集与费用设置')+rdBtn('Unit','看板档期成本')+rdBtn('Bill','登记其他账单')+'</div>'+
 '<div class="rdStats"><span>本机记录请求<b>'+calls+'</b></span><span>已核对费用<b>'+rdUSD(sum('actual'))+'</b></span><span>其余已估算<b>'+rdUSD(sum('estimate'))+'</b></span><span>未定价请求<b>'+fn(sum('unknown')||0)+'</b></span></div>'+
 '<p class="'+(v.notice?'warn':'sub')+'">本自然月已知费用及估算 '+rdUSD(v.month)+'，提醒值 '+rdUSD(v.plan.budget)+(v.notice?' · 已达提醒值':'')+'。单次请求计数包含失败，费用以平台账单为准。已核实金额覆盖对应估算，不叠加。自动记账覆盖本机采集、雷达与热词，其他渠道请按账单补录。</p>'+
 '<h3>请求去向</h3>'+rdSelect('Order',[['count','调用量优先'],['elapsed','耗时优先'],['failed','未成功优先']],order)+
 rdTable(['用途','平台','账号','负责人','任务','成功 / 调用','总耗时','最近状态','已核对','估算','未定价'],rows.map(x=>[esc(x.task),esc(rdPlatform(x.platform)),esc(x.account),esc(x.owner),esc(x.label),x.task==='账单'?'—':x.ok+' / '+x.count,
 (x.elapsed/1000).toFixed(2)+' 秒',esc(x.status),rdUSD(x.actual),rdUSD(x.estimate),fn(x.unknown)]))+
 '<details><summary>请求明细与账单核对 · 最近 150 条</summary>'+rdTable(['时间','用途','任务','接口','状态','已核对'],v.calls.map(x=>[brief(x.at),esc(x.task),esc(x.label),esc(x.path),esc(x.status),x.actual!=null?rdUSD(x.actual):rdBtn('Bill:'+x.id,'核对')]))+'</details>'+
 '<details><summary>历史采集源 · 单独列出，不并入本机费用</summary>'+rdTable(['日期','批次','请求'],v.external.map(x=>[esc(x.day),fn(x.runs),fn(x.calls)]))+'</details>'+
 '<details><summary>定向任务 · '+esc(v.last?v.last.state+' '+brief(v.last.at):'尚无检查记录')+'</summary>'+rdTable(['时间','任务','状态'],v.events.map(x=>[brief(x.at),esc(x.token.startsWith('query/')?'候选搜索':x.token),esc(x.result)]))+'</details>';
}
function rdDraw(){
 if(W.page!=='radar'||!RD.data)return;
 const d=RD.data,tab=RD.tab;
 const controls=['topics','posts','rising'].includes(tab)?'<div class="bar rdFilters">'+rdSelect('Channel',[['','全部平台'],...rdChannels,['douyin','抖音']],RD.channel)+rdDim('Subject','题材',d.subjects,RD.subject)+rdDim('Region','地区',d.regions,RD.region)+'</div>':'';
 $('page').innerHTML=panelTitle('选题雷达','已采集样本 · '+brief(d.start)+' — '+brief(d.at)+' · 北京时间',wbtn('keywords','平台原榜')+rdBtn('Reload','刷新'))+
 '<div class="rdBox"><div class="rdTabs">'+Object.entries(rdLabels).filter(([k])=>d.admin||k!=='cost').map(([k,v])=>rdBtn('Tab:'+k,v,tab===k)).join('')+'</div><section class="card section">'+controls+
 (controls&&RD.channel==='youtube'?rdEmpty('YouTube 官方数据独立展示，不参与跨平台热度计算。点「平台原榜」看热门视频，'+(d.admin?'点「对标监测」看频道复核，':'')+'登记频道请在「数据采集 → YouTube 官方数据」中查看。'):
 tab==='cost'?rdCosts(RD.cost):tab==='watch'?rdWatch(d):tab==='search'?rdSearch(d):tab==='posts'?rdRank(d):rdTerms(d))+'</section></div>';
 if($('rdYoutube')){
  $('rdYoutube').setAttribute('aria-label','选择 YouTube 频道');
  $('rdYoutube').onchange=e=>{RD.youtubeScope=Number(e.target.value);radarPage().catch(e=>flash(e.message))};
 }
 for(const node of $('page').querySelectorAll('.rdTabs button'))node.setAttribute('aria-pressed',String(node.classList.contains('primary')));
 for(const node of $('page').querySelectorAll('.rdBox .opsScroll')){
  node.tabIndex=0;node.setAttribute('aria-label',rdLabels[tab]+'数据，可滚动查看')
 }
 for(const [id,k] of Object.entries({Sort:'sort',License:'license',Order:'order',Pool:'pool',Channel:'channel',Region:'region',Subject:'subject',Days:'days'})){
  const s=$('rd'+id);if(s)s.onchange=()=>{RD[k]=id==='Days'?+s.value:s.value;if(['Sort','Order','Pool','License'].includes(id))rdDraw();else radarPage().catch(e=>flash(e.message))};
 }
 if($('rdQuery')){
  $('rdQuery').oninput=e=>{RD.query=e.target.value;rdRefresh()};
  $('rdQuery').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)rdRefresh()};
  for(const [id,k] of [['Source','site'],['By','by'],['License','license']])$('rd'+id).onchange=e=>{RD[k]=e.target.value;rdRefresh()};
 }
}
async function radarPage(){
 const version=++RD.view;
 if(RD.channel==null)RD.channel=W.filters.platform||'';
 const controls=['topics','posts','rising'].includes(RD.tab);
 const d=await workAPI('radar',controls?{platform:RD.channel,subject:RD.subject,region:RD.region}:RD.tab==='watch'?{watchPanel:true,youtubeScope:RD.youtubeScope}:{});
 if(version!==RD.view||W.page!=='radar')return;
 if(RD.tab==='cost') {
  if(!d.admin)RD.tab='topics';else RD.cost=await workAPI('radar',{action:'cost',days:RD.days});
 }
 if(version!==RD.view||W.page!=='radar')return;
 RD.data=d;rdDraw();
}


function rdConfig(p){
 let inputs=[['retry','新发生的播放回退 · 每件作品每日最多 1 次'],['early','重点账号 1 小时 / 6 小时缺样补采 · 每条最多 2 次，账号详情单独勾选'],['observe','24 小时 / 7 天缺样补采 · 每条最多 2 次'],['watch','对标监测 · 每个账号每天最多 6 次'],['search','授权管理员按次搜索抖音 · 每次 1 个请求']];
 let numbers=[['retries','单条异常重抓每日上限（1–1000 次，不含账号复跑）'],['workers','本机并发账号（1–4）'],['rps','本机采集每秒请求（1–8）'],['price','估算单价（美元 / 请求）'],['budget','每月提醒值（美元）'],['guard','额外任务每日费用保护（美元）']];
 popup('rdConfig','采集与费用设置','<div class="rdForm"><p>本机运行时每 5 分钟检查一次。时点容差 ±3 小时，优先用历史实采。重抓结果单独保存，供管理员核验。</p>'+
 inputs.map(([k,v])=>'<label><input type="checkbox" id="rd_'+k+'" '+(p[k]?'checked':'')+'>'+v+'</label>').join('')+
 numbers.map(([k,v])=>'<label>'+v+'<input type="number" min="0" step="any" id="rd_'+k+'" value="'+esc(String(p[k]??''))+'" placeholder="未设置"></label>').join('')+
 '<p>YouTube 使用本机 Google 项目配额，不计入 TikHub 费用。每日费用保护只约束 TikHub 重抓、定时补采、对标和搜索。单价留空不估价，未配置预算不提醒。并发仅影响PathPony本机采集，不改变外部定时任务。</p>'+rdBtn('Save','保存设置',true)+'</div>');
}
async function radarAction(v){
 const [k,arg]=v.slice(2).split(':'),i=Number(arg);
 const send=(action,data)=>workAPI('radar',{action,confirmed:true,...data});
 if(k==='Open'){RD.tab='topics';RD.channel=W.filters.platform||'';return gotoPage('radar')}
 if(k==='Tab'){RD.tab=arg;return radarPage()}
 if(k==='Reload')return radarPage();
 if(k==='Topic'){
  const x=RD.data.topics[i];RD.query=x.word;
  return popup('rdTopic','关联作品 · '+x.word,'<div class="rdBox">'+kv('样本来源',x.sources.join('、'))+kv('近 24 小时提及变化',sign(x.rise))+rdBtn('Find','找同类素材')+rdPostTable(x.refs.map(n=>RD.data.posts[n]))+'</div>');
 }
 if(k==='View'){
  const x=RD.data.posts[i];
  return popup('rdView',x.title||'作品详情',kv('平台 / 来源',rdPlatform(x.platform)+' · '+x.source)+kv('原作者',x.author||'未提供')+
  kv('发布时间',x.published?local(x.published):'未提供')+kv('最后观察',local(x.at))+kv('播放 / 赞 / 评 / 转 / 藏',[x.views,x.likes,x.comments,x.shares,x.saves].map(fn).join(' / '))+
  kv('题材 / 话题',[(x.subject||'未分类'),...(x.tags||[]).map(t=>'#'+t)].join(' · '))+
  kv('可见素材库同链接',x.assetCount?x.assetCount+' 条 · 已使用 '+x.assetUses+' 次':'未找到记录')+
  kv('本人授权记录',x.ownLicense?'已有登记，转入前请复核范围':'未确认')+
  kv('候选依据',x.reason)+kv('题材匹配账号',x.matches.join('、')||'未匹配，请人工确认')+
  '<p style="overflow-wrap:anywhere">'+esc(x.url)+'</p><p>仅供选题参考，素材库将核对重复使用与授权状态。</p><div class="bar">'+(canTD()&&x.url?rdBtn('Store:'+i,'收藏到素材库')+rdBtn('TD:'+i,'确认后转视频工具',true):'')+'</div>');
 }
 if(k==='Store'||k==='TD'){const x=RD.data.posts[i];closePanel();return creativeCandidate({...x,tags:(x.tags||[]).join(' ')},k==='TD')}
 if(k==='Related'){RD.query=(RD.query+' '+RD.data.topics[i].word).trim().slice(0,60);rdDraw();return}
 if(k==='Term'){const x=RD.data.terms[i];RD.query=x.zh||x.word;rdDraw();return}
 if(k==='Find'){closePanel();RD.tab='search';return radarPage()}
 if(k==='Import')return creativeCandidate({subject:RD.query.trim()});
 if(k==='Pick'){RD.query=RD.phrases[i].zh||RD.phrases[i].word;$('rdQuery').value=RD.query;rdRefresh();return}
 if(k==='Reset'){Object.assign(RD,{site:'',license:'all',query:'',by:'match'});rdDraw();return}
 if(k==='More'){RD.limit+=12;rdRefresh(false);return}
 if(k==='Filter'){rdRefresh();return}
 if(k==='Unit'){
  const v=await workAPI('radar',{action:'unit',filters:W.filters});
  return popup('rdUnit','看板档期 · 采集成本',kv('窗口',brief(v.start)+' — '+brief(v.end))+kv('可比且有请求记录的账号',fn(v.accounts))+kv('请求 / 估算 / 未定价',v.count+' / '+v.estimated+' / '+v.missing)+kv('已核对或估算的总费用',rdUSD(v.cost))+kv('单账号',rdUSD(v.account))+kv('千次新增播放（'+fn(v.views)+' 次）',rdUSD(v.kviews))+kv('每净增粉丝（'+sign(v.net)+' 人）',rdUSD(v.fan))+'<p>取当前看板的周期、平台、负责人和账号范围。仅按窗口内发起的PathPony采集、异常重抓、时点查询核算，不包含外部采集流程和制作费用。未定价、分母缺失或非正时留空。</p>');
 }
 if(k==='Config')return rdConfig(RD.cost.plan);
 if(k==='Search'){
  if(!RD.query.trim())throw Error('请输入公开搜索词。');
  if(RD.paying||!RD.data.canSearch)return;
  if(!confirm('向 TikHub 提交公开选题词“'+RD.query+'”？会产生 1 次请求，结果将进入团队候选。'))return;
  RD.paying=true;
  try{const r=await send('search',{term:RD.query.trim()});RD.site='douyin';RD.license='all';flash('已取得 '+r.count+' 条候选作品。')}finally{RD.paying=false}
 }else if(k==='Save'){
  const data={};
  for(const x of document.querySelectorAll('.rdForm input'))data[x.id.slice(3)]=x.type==='checkbox'?x.checked:x.value===''?null:+x.value;
  if((data.watch||data.observe||data.early||data.retry)&&!confirm('确定保存自动采集范围？YouTube 使用官方 API 配额，其他平台按实际请求计费。'))return;
  await send('settings',data);closePanel();
 }else if(k==='Add'){
  if(!confirm('加入对标名单？如已启用定时监测，每日最多产生 6 次请求。'))return;
  await send('add',{platform:$('rdSite').value,handle:$('rdHandle').value,subject:$('rdCategory').value,region:$('rdCountry').value});
 }else if(k==='Switch'){
  if(!confirm('变更监测状态？恢复后 YouTube 使用官方 API 配额，其他平台按实际请求计费。'))return;
  await send('toggle',{id:i});
 }else if(k==='Bill'){
  return popup('rdBill',i?'核对请求 #'+i:'登记外部账单','<div class="rdForm">'+(i?'':'<label>账单来源和任务<input id="rdLabel" maxlength="80"></label>')+
    '<label>实际金额（美元）<input type="number" min="0" step="any" id="rdAmount"></label>'+rdBtn('Record:'+(i||0),'确认入账',true)+'</div>');
 }else if(k==='Record'){
  if(!confirm('已按实际账单核实？本次记录不能重复登记。'))return;
  await send('bill',{id:i,amount:$('rdAmount').value,label:$('rdLabel')?.value});closePanel();
 }else return;
 return radarPage();
}


export { radarPage, radarAction };
