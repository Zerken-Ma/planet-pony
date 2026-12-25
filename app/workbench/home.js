
'use strict';
const W={me:null,page:'board',filters:{kind:'day',platform:'',owner:0,aid:0,until:''},version:0,report:null,trend:[],rank:0,metric:0,chosen:new Set(),tour:-1};
const platforms=['tiktok','instagram','youtube','x'],brands=['TikTok','Instagram','YouTube','X'],hues=['#008c80','#637fea','#f0a340','#ac78d7'],titles=['账号涨粉榜','作品播放榜','账号播放榜'],indicators=['总净涨粉','涨粉率','作品新增播放'],fields=['net','growth','added_views'];
window.arkBusy=()=>Boolean(ui.aiBusy||originalTD()?.busy()||W.dirty||ui.submitting||[...ui.chat.values(),...ui.sessions.values()].some(v=>v.busy)||document.querySelector('[data-w="st_create"][data-locked]'));
const workAPI=async(path,data={})=>(await send('/api/work/'+path,data)).value;
function wbtn(key,label,css='btn light',disabled=false,title=''){
 return `<button type="button" data-w="${esc(key)}" class="${css}" ${disabled?'disabled':''} ${title?'title="'+esc(title)+'" aria-label="'+esc(title)+'"':''}>${label}</button>`
}
const fn=n=>n==null?'—':n.toLocaleString('zh-CN'),sign=n=>n==null?'—':(n>0?'+':'')+fn(n),pct=n=>n==null?'—':(n*100).toFixed(2)+'%';
const brand=p=>!platforms.includes(p)?'<span class="brandP">'+esc(p||'未填写')+'</span>':`<span class="brandP">${plat(platforms.indexOf(p),16)}${brands[platforms.indexOf(p)]}</span>`;
const brief=t=>t?String(t).slice(5,16).replace('T',' '):'未取得';
const local=t=>t?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date(t)):'未取得';
const options=(rows,current)=>rows.map(([k,n])=>`<option value="${esc(k)}" ${String(k)===String(current)?'selected':''}>${esc(n)}</option>`).join('');
function boss(){return W.me?.user.role==='owner'}
function canTD(){return ['staff','owner'].includes(W.me?.user?.role)}
const label=x=>x.display_name||x.label||x.handle;
const nowPage=(name,n)=>W.page===name&&n===W.version;
const panelTitle=(title,desc,actions='')=>`<header class="head"><div><h1>${title}</h1><p>${desc}</p></div><div class="toolbar">${actions}</div></header>`;
const empty=(t,b='')=>`<div class="emptyState"><b>${t}</b>${b}</div>`;
const kv=(a,b)=>`<div class="kv"><span>${esc(a)}</span><b>${esc(b)}</b></div>`;
const flags={rejected_zero:'归零已拒绝',unconfirmed_zero:'归零待确认',missing_start:'缺期初',missing_end:'缺期末',missing_both:'两端缺采',source_conflict:'来源不一致',no_period:'没有结算记录',period_conflict:'冻结记录有冲突',source_failed:'采集失败',off_window:'不在采样窗内',counter_reset:'计数回退',invalid_count:'数值缺失',future_post:'本期结束后发布',identity_conflict:'账号冲突'};
const reason=x=>x.reason||x.flags?.map(k=>flags[k]||k).join('、')||(x.first?.partial?'月内首条有效观测起算':[x.first,x.last].some(v=>v?.observed)?'按同日实采还原':[x.first,x.last].some(v=>v?.approx)?'含同日非准点实采':'有完整记录');
function nav(){
 const row=(k,icon,t)=>wbtn('page:'+k,I(icon,20)+`<span>${t}</span>`,W.page===k?'on':'',false,t);
 $('nav').innerHTML=`<div class="identity"><img src="./ark.svg" alt=""><span>PathPony</span>${wbtn('compact',I('panel',16),'',false,'折叠导航')}</div>
 <div class="arkTeam"><span>PathPony</span><small title="产品持续迭代中，不定期发布功能更新与问题修复。">寻径小马 · 2.4.0</small></div><div class="railTitle">运营</div>${row('board','board','数据看板')}${!W.me.summaryOnly?row('biz','chart','经营分析'):''}${canTD()?row('capture','db','数据采集')+row('analysis','trend','每日分析')+row('lab','chart','A/B 实验室'):''}${row('people','users','账号管理')}
 ${canTD()?`<div class="railTitle">内容工具</div>${row('radar','globe','选题雷达')}${row('materials','folder','素材库')+row('release','clap','发布协作')}${row('td','magic','视频轻微优化')}${row('studio','clap','精细化制作')}`:''}
 ${row('feedback','bulb','吐槽建议')}${canTD()?row('systemdesk','shield','系统管理'):''}<div class="fill"></div><button id="restore" data-w="showAI" title="打开小马助手" aria-label="打开小马助手"><img src="./pony.webp" alt=""><span>小马助手</span></button>${wbtn('tour',I('help',19)+'<span>新手教程</span>','',false,'新手教程')}
 ${boss()?row('members','users','成员管理'):''}${canTD()?wbtn('settings',I('set')+'<span>偏好设置</span>','',false,'偏好设置'):''}
 ${wbtn(W.me.secure?'logout':'page:members',`<b class="avatar">${esc(W.me.user.name.charAt(0))}</b><span>${esc(W.me.user.name)}<small>${W.me.secure?'退出登录':'本机工作空间'}</small></span>`,'who',false,W.me.secure?'退出登录':'管理工作空间')}`;
}

const manualTabs=[['quick','一键处理'],['src','素材与批量'],['proc','画面设置'],['copy','文案与标签'],['hist','处理记录']];
function tdSection(){return W.section||'quick'}
function originalTD(){return $('advancedTD')?.contentWindow?.classicTD}
function setupTDNav(){
 const k=tdSection();
 $('tdRoutes').innerHTML=manualTabs.map(([id,label])=>wbtn('td:'+id,label,id===k?'chosenTab':'')).join('')+`<div class="fill"></div>`+wbtn('td:config',I('set',16)+'更多设置','tdMore',false,'更多设置');
}
async function syncTDSettings(){
 if(!canTD())return;
 try{await readSettings();W.me.configured=!!ui.config?.providers?.[ui.config.writer_provider]?.has_key;if(W.page==='td')welcome()}catch(e){flash(e.message)}
}
function refreshTDChat(){if(W.page==='td'&&tdSection()!=='quick')chatView()}
function manualRequest(){return tdSection()==='quick'?null:originalTD()?.context()||{}}
async function openOriginalTD(k){
 if(!canTD()||W.page!=='td')return;
 const frame=$('advancedTD');
 let classic=originalTD();
 if(!classic){
   if(!W.frameStart){
    W.frameStart=new Promise((resolve,reject)=>{
     const timeout=setTimeout(()=>{W.frameStart=null;reject(Error('分步工具未能加载，请重试。'))},14000);
     frame.onload=()=>{
      clearTimeout(timeout);
      const core=originalTD();
      if(!core){W.frameStart=null;reject(Error('无法打开分步工具，请重新登录。'));return}
      resolve(core)
     };
     frame.src='./index.html?inside=1'
    })
   }
   classic=await W.frameStart;
 }
 if(W.page!=='td'||tdSection()==='quick')return;
 classic.jump(tdSection())
}
async function routeTD(k){
 if(!canTD())return;
 if(k==='config'){ui.back=false;return setup()}
 if(W.page!=='td')await gotoPage('td');
 if(W.page!=='td')return;
 closePanel();
 const prev=tdSection();
 W.section=k;
 const manual=tdSection()!=='quick';
 $('work').classList.toggle('manualView',manual);
 $('advancedTD').hidden=!manual;
 if(manual)$('player')?.pause();
 setupTDNav();
 if(manual){
   try{await openOriginalTD(k)}catch(e){W.frameStart=null;await routeTD('quick');throw e}
 }else if(prev!=='quick'){
   await syncTDSettings();await refresh();
 }
 welcome();
}
async function acceptManualFilm(purpose,path,name,caption,translation){
 if(!canTD())throw Error('需要运营权限。');
 if(purpose==='download'){
   const m=await send('/api/ark/media',{path});
   const link=document.createElement('a');link.href=m.url+'?download=1';link.download=name;link.click();return
 }

 const doc=await workAPI('studio/create',{path,title:name.replace(/\.[^.]+$/,''),caption,translation});
 await gotoPage('studio');if(W.page==='studio')return toEditor(doc);
}
document.addEventListener('click',e=>{
 const jump=e.target.closest('a[href="./index.html"]');
 if(!jump||!canTD())return;
 e.preventDefault();const k=ui.dialog==='config'?'config':'src';closePanel();applyAction('td:'+k)
});

function conversationID(){return 'ma-'+(W.me?.user?.id||0)+'-'+(W.page==='td'?'td':'board')}
function proofLink(t){return wbtn('proof:'+talk().turns.indexOf(t),'查看引用 · '+esc(t.evidence.version.slice(-6))+' →','minor')}
function helpKey(){return 'ark-help-closed-'+W.me.user.id}
function dismissHelp(){
 W.helpClosed=true;
 try{sessionStorage.setItem(helpKey(),'yes')}catch{}
 $('greeting').querySelector('.hello')?.remove();
}
function welcome(){
 try{W.helpClosed=W.helpClosed||sessionStorage.getItem(helpKey())==='yes'}catch{}
 const td=W.page==='td';
 $('aiStatus').removeAttribute('title');
 $('privacy').textContent=td?'发送时会将问题和当前文案交给所选模型。':'发送时会将问题和当前范围的摘要、部分明细交给所选模型。';
 $('ask').placeholder=td?'想怎么改这条文案？':'和小马聊聊…';
 $('greeting').innerHTML=`<div class="hello"><img src="./pony.webp" alt="小马"><div class="speech"><b>你好，我是小马</b><p>${!canTD()?'这里可以查看PathPony教程。':td?'我能写分镜脚本，也能帮你改文案、想剪法。':'我能查运营数据、分析作品，也能帮你写分镜脚本。'}</p></div></div>`;
 if(!canTD()){
    $('aiStatus').textContent='只读成员';
    $('ask').placeholder='只读成员';$('ask').disabled=true;
    $('privacy').textContent='如需使用小马，请联系管理员开通运营权限。';
 }else if(!W.me.configured){
    $('aiStatus').innerHTML=wbtn('settings','设置连接','minor');
 }else {
    const m=ui.ai?.effective?.assistant;
    $('aiStatus').innerHTML=wbtn('settings',esc(m ? (m.length>23 ? m.slice(0,21)+'…' : m) : '模型设置'),'minor',false,m || '模型设置');
 }
 chatView();
}
function showProof(i){
 const z=talk().turns[i].evidence;
 popup('proof','本次回答的依据',kv('统计窗口',z.period.map(brief).join(' 至 '))+kv('版本',z.version)+z.proof.map(r=>kv(r.title||r.handle,(r.title?'播放增量 ':'总净涨粉 ')+sign(r.delta)+' · '+(bzInitial(r)||reason(r)))).join(''))
}
// Each ranking keeps a separate in-memory selection. Full lists share the corresponding selection.
function evidence(r,back=''){
 const detail=(x,n)=>x?`<section class="subgroup"><b>${n}</b>${kv('实采时间',local(x.captured_at))}${kv('数值',fn(x.followers??x.views))}${kv('批次及来源行',(x.run_id||'—')+' / '+(x.source_row_id||x.id||'—'))}${kv('来源',x.source||'作品快照')}</section>`:kv(n,'缺采');
 const receipts=Object.entries(r.receipts||{}).map(([k,v])=>kv(k,v.map(t=>t==='rejected_zero'?'归零被拒绝':'该次采集失败').join('、'))).join('');
 popup('evidence','数据明细',`<div class="fullRow proofAccount">${brand(r.platform)}${publicLink(r.profile_url,(r.display_name||r.handle)+' · @'+r.handle,'打开账号主页','acctName')}</div>${r.platform_post_id?publicLink(r.url,r.title||r.platform_post_id,'打开视频','postName'):''}${bizEvidence(r)}${kv(r.platform_post_id?'本期新增播放':'本期变化',sign(r.delta))}`+
 (r.works?r.works.map((w,i)=>`<div class="historyItem">${publicLink(w.url,w.title||w.platform_post_id,'打开作品','postName')}${wbtn('child:'+i,fn(w.delta)+' ›','minor',false,'查看作品数据')}</div>`).join(''):
 kv('核验状态',bzInitial(r)||r.reason||reason(r))+(r.initial_followers!=null?kv('期初','首笔入账，无需期初'):detail(r.first,'期初'))+detail(r.last,'期末')+receipts)+kv('看板版本',W.report.version)+wbtn(back||'returnEvidence','返回'+(back==='bzGaps:3'?'账号列表':back==='issues'||back.startsWith('bzGaps:')?'缺项':'榜单'),'btn light'));
 if(r.works)W.parentRow=r;
}
function issues(){
 return bizGaps(W.report.accounts.some(x=>x.delta==null)?0:2);
}

function metricSize(value){
 const len=String(value).length;
 return len>8?' style="--digits:'+Math.min(len,22)+'"':''
}
function kpis(){
 const g=W.report.overall;
 return fields.map((id,i)=>{
   if(i===1)return "";
   const v=g[id],display=i===0?sign(v):i===1?pct(v):fn(v);
   const coverage=i===2?`${fn(g.comparable_posts)} 条可比作品`:g.initial_accounts?'':`${g.comparable_accounts} / ${g.historical_accounts} 个账号可比`;
   const review=i===0?g.historical_accounts>bzCounted(g):g.unknown>0;
   const what=i===0?'未计入总净涨粉的账号及原因':'待核作品及原因';
   return wbtn((review?'bzGaps:':'metric:')+i,`<span class="label"><span class="micon">${I(['users','trend','play'][i],18)}</span>${indicators[i]}</span><strong${metricSize(display)}>${display}</strong>${coverage?`<small>${coverage}</small>`:bzMetricLine(['存量 '+sign(g.natural_net),'新进 '+sign(g.initial_growth)])}${bizExplain(g,i)}`,'card tile t'+i,W.loading,review?'查看'+what:'查看'+chartFields[i]+'逐日变化');
 }).join('');
}
function charts(){
 if(!$('tiles'))return;
 $('tiles').innerHTML=kpis();
 $('curve').innerHTML=trendPanel(0);
 $('viewsCurve').innerHTML=trendPanel(2);
 trendResize.disconnect();trendResize.observe($('curve'));syncTracks();
}
function boardHTML(){
 const f=W.filters,v=W.report,g=v.overall;
 const left=v.accounts.some(a=>a.first),right=v.accounts.some(a=>a.last);
 const gap=g.historical_accounts&&!bzCounted(g)?(!left&&!right?'缺期初和期末':!left?'缺期初记录':!right?'缺期末记录':'没有可比账号'):'';
 const tip=gap?gap:g.historical_accounts===0?'暂无账号':bzCounted(g)<g.historical_accounts?'部分计入':'查看范围';
 const filters=`<div class="seg" id="periods">${[['day','日'],['week','周'],['month','月']].map(([k,n])=>wbtn('period:'+k,n,k===f.kind?'on':'')).join('')}</div>${wbtn('filters',I('filter')+'筛选'+(f.principal||f.aid?' · 已选':''),'btn light')}${wbtn('refreshBoard',I('sync'),'btn light',false,'刷新数据')}`;
 const text=f.kind==='latest'?'最近两次PathPony实采':f.kind==='week'?'周三至周三':f.kind==='month'?'两月末周三之间':'北京时间';
 $('page').innerHTML=panelTitle('数据看板',`${brief(v.start)} — ${brief(v.end)}　·　${text}`,filters)+`<div class="pTabs" id="platformTabs">${['',...platforms].map((k,i)=>wbtn('platform:'+k,(k?plat(i-1):I('globe',16))+(brands[i-1]||'全部平台'),f.platform===k?'active':'')).join('')}<div class="fill"></div>${bizTrendSelector(f)}${boss()&&W.me.historical?wbtn('ledger','历史库','minor'):''}${wbtn('issues',`<i class="lightDot"></i>${tip}${I('chev',14)}`,'toFeed')}</div>
 ${f.platform==='youtube'?officialPanel()+'<div class="bar sub">以下为历史采集口径，未合并上方官方数据。</div>':''}
 ${!f.platform&&!W.me.summaryOnly?'<div class="bar sub">YouTube 新采数据按频道展示，不计入跨平台合计。'+wbtn('platform:youtube','查看官方数据 →','minor')+'</div>':''}
 <div id="keywordStrip"  aria-label="近期热词" class="card">正在读取近期热词…</div>
 ${bizHeadline(v)}<div id="boardMetrics" role="group" aria-label="本期核心指标"><div id="tiles" class="kpis"></div>${v.kind==='latest'?inventoryCards(g):bizCards(g)}</div>${monthlySource(v)}<div class="visuals"><section id="curve" class="card graph"></section><section id="viewsCurve" class="card graph"></section></div>
 <section class="card ranks" id="ranks">${ranking()}</section><section class="card ranks" id="workRanks">${workRanking()}</section><section class="card ranks" id="accountPlays">${ranking(2)}</section><div class="sourceBar"><span>${v.source?(v.feed?.mode==='live'?'已登记账号 · 本机采集库直连':'已登记账号 · 本机历史数据'):'PathPony采集'} · ${v.version.slice(-8)} ${g.approx_accounts||g.approx_posts?' · 含非准点实采':''}${g.observed_accounts?' · 含实采还原':''}${g.rejected_zero?' · 已拦截 '+g.rejected_zero+' 个账号归零':''}</span>${v.kind!=='latest'?wbtn('bzExcel','完整 Excel','minor'):''}${wbtn('export',I('download',15)+'导出明细','minor')}</div>`;
 if(f.platform==='youtube')void showOfficial(f.aid||0);
 if(!g.historical_accounts&&boss()&&!W.me.people.length){
  $('tiles').insertAdjacentHTML('beforebegin',`<section class="card onboarding">
   <div><h3>先添加一个账号，或直接比较两条脚本</h3>
   <p>采集 TikTok、Instagram 和 X 需要 TikHub，YouTube 需要 Google API 密钥。手动录入作品可离线使用。</p></div>
   <div class="bar">${wbtn('page:people','登记账号','btn primary')}${wbtn('captureKeys','配置采集','btn light')}${wbtn('page:lab','离线试用','minor')}</div></section>`)
 }else if(!g.historical_accounts||(!bzCounted(g)&&!g.comparable_posts)){
  $('tiles').insertAdjacentHTML('beforebegin',`<div class="warn bar">${!g.historical_accounts?'当前没有可见账号':f.kind==='latest'?'需要两次可比实采记录，点数据采集查看各批原值。':'本期缺少可比的首尾记录。可查看逐日明细或另选周期。'}${boss()?wbtn('page:'+(g.historical_accounts?'capture':'people'),g.historical_accounts?'查看采集':'登记账号','minor'):''}</div>`)
 }
 if($('trendRange'))$('trendRange').onchange=e=>{
  const value=e.target.value;
  if(!W.loading&&value!=='inside'&&W.filters.span!=='inside'&&W.trend.length)return trendScope(Number(value)||0);
  W.filters.span=value;applyAction('range')
 };
 keywordLine();keywordsLoad().catch(()=>{if($('keywordStrip')&&!W.keywords)$('keywordStrip').textContent='热词暂不可用，请刷新看板。'});
 charts();welcome();updateAnalysisBadge();
}
async function loadBoard(){
 if(W.me.summaryOnly)return summaryOnlyPage();
 const n=++W.version;
 const f={...W.filters};
 W.loading=true;
 const v=await workAPI('report',f);
 if(!nowPage('board',n))return;
 W.report=v;W.trend=[];W.netDays=null;prepared();preparePosts();boardHTML();
 try{const rows=await workAPI('trend',{...browseFilter(f),accountNet:true});if(nowPage('board',n)){resetTrend(rows,f)}}
 finally{if(nowPage('board',n)){W.loading=false;charts();void fetchNetDays()}}
}

function filters(){
 const f=W.filters;
 popup('filters','筛选数据',`<label>周期<select id="byKind">${options([['day','单日'],['week','周 · 周三至周三'],['month','月 · 两月最后一个周三之间'],['custom','自定义区间']],f.kind)}</select></label>
 ${bizFilter(f)}<label>截止日期（北京时间）<input id="until" type="date" value="${esc(f.until)}" max="${W.me.until}"></label><small>日取昨日 08:00 至今日 08:00。周在每周三 08:00 结算，月在每月最后一个周三 08:00 结算。按截止日查看最近已结算的一期。</small>
 <label>平台<select id="byPlatform">${options([['','全部平台'],...platforms.map((p,i)=>[p,brands[i]])],f.platform)}</select></label>
 <label>负责人<select id="byOwner">${options([[0,'全部负责人'],...Array.from(new Set([...W.me.people.filter(x=>!x.archived&&x.owner).map(x=>x.owner),...(W.report?.principal_options||[])])).sort().map(x=>[x,x])],f.principal||0)}</select></label>
 <label>账号<select id="byAccount">${options([[0,'全部账号'],...W.me.people.filter(r=>!r.archived).map(r=>[r.id,brands[platforms.indexOf(r.platform)]+' · '+label(r)+' @'+r.handle])],f.aid)}</select></label>
 <div class="bar">${wbtn('resetFilters','重置')}<div class="fill"></div>${wbtn('apply','应用筛选','btn primary')}</div>`);
}
function downloadText(name,value,mime='text/plain'){
 const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(new Blob(['\ufeff'+value],{type:mime+';charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
}
function exportData(missing){
 void workAPI('systemdesk',{action:'export',kind:'经营明细'}).catch(()=>{});
 const v=W.report;
 const safe=s=>{let t=String(s??'');if(typeof s==='string'&&/^\s*[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
 const lines=[['批次版本','开始','截止','平台','账号','账号名称','主页链接','作品链接','负责人','指标','作品编号','标题','期初','期末','变化','核验','期初实采','期末实采','期初来源行','期末来源行','期末已知累计','库存实采时间','沿用历史','发布时间','本期新作','新增依据','题材','原始标签','24小时','7天','冻结状态','粉丝诊断','粉丝证据','近两天作品表现','作品证据','同平台关联记录数','首次入账粉丝','首次入账实采时间','首笔后净涨','存量净涨（涨粉率口径）','发布时间依据']];
 const row=(r,m,metric)=>lines.push([v.version,v.start,v.end,r.platform,r.handle,r.display_name,r.profile_url,r.url,r.owner,m,r.platform_post_id,r.title,r.first?.[metric],r.last?.[metric],r.delta,r.reason||reason(r),r.first?.captured_at,r.last?.captured_at,r.first?.source_row_id||r.first?.id,r.last?.source_row_id||r.last?.id,r.stock,r.stock_at,!!r.prior,r.published_at,r.new,r.basis,r.subject,r.raw_tags?.join(' '),r.h24?.views,r.d7?.views,v.period_status,r.gap?.fans,r.gap?.fanNote,r.gap?.play,r.gap?.playNote,r.shared_count,r.initial_followers,r.initial_at,r.initial_followers!=null?r.natural_delta:null,metric==='followers'&&r.initial_followers==null?r.delta:null,r.publication_note||r.publication_source]);
 for(const r of v.accounts)if(!missing||r.delta==null)row(r,'粉丝','followers');
 for(const r of v.works)if(!missing||r.delta==null&&!r.flags.includes('aged'))row(r,'播放','views');
 downloadText(`PathPony-${missing?'缺项':'明细'}-${v.version}.csv`,lines.map(line=>line.map(safe).join(',')).join('\r\n'),'text/csv');
}
async function gotoPage(k){
 if(ui.submitting)return;
 if(W.dirty&&k===W.page)return;
 if(W.dirty&&!confirm('当前项目尚未保存，确定离开吗？'))return;
 if(!boss()&&!(canTD()&&['td','analysis','capture','studio','materials','radar','systemdesk','lab','release'].includes(k))&&!['board','people','feedback','biz'].includes(k))throw Error('仅所有者可用。');
 closePanel();W.page=k;W.version++;W.dirty=false;clearTimeout(W.poll);clearTimeout(W.editorTimer);
 $('page').scrollTop=0;$('page').dataset.page=k;$('page').hidden=k==='td';$('work').hidden=k!=='td';
 if(k!=='td')$('player')?.pause();
 $('page').innerHTML='<div class="loading">正在读取本机记录…</div>';nav();updateAnalysisBadge();
 if(k==='board'){
   if(W.report?.feed&&W.filters.until===W.report.feed.until){
      const current=await workAPI('feed');if(W.page!=='board')return;
      W.filters.until=current.until;W.me.until=current.until;
   }
   if(W.filters.aid&&!W.me.people.some(r=>r.id===W.filters.aid&&!r.archived))W.filters.aid=0;
   if(W.filters.principal&&!W.me.people.some(r=>r.owner===W.filters.principal&&!r.archived)&&!(W.filters.attribution==='history'&&W.report?.principal_options?.includes(W.filters.principal)))W.filters.principal='';
   await loadBoard()
 }
 else if(k==='td'){
   setupTDNav();if(!W.tdOpened){W.tdOpened=true;await boot()}else{render(true);refreshBanner()}
 }else if(k==='analysis')await openEditions();
 else if(k==='capture'&&!W.me.collector)await collectionStatus();
 else if(k==='lab'||k==='release')await ponyLab.open(k);
 else if(k==='studio')await studioPage();
 else if(k==='materials')await materialsPage();
 else if(k==='systemdesk')await systemPage();
 else if(k==='feedback')await feedbackPage();
 else if(k==='radar')await radarPage();
 else if(k==='biz')await businessPage();
 else await deskPage(k);
 if(W.page===k&&k!=='board')welcome();
}
const overlayAI=matchMedia('(max-width:1160px)');
overlayAI.addEventListener('change',()=>$('shell').classList.remove('showAI'));
function displayAI(show){
 $('shell').classList.toggle('hideAI',!show);
 $('shell').classList.toggle('showAI',show&&overlayAI.matches);
 if(typeof ponyFloatSync==='function')ponyFloatSync();
}
function choosePage(k){void tour(-1);return gotoPage(k)}
async function onWork(v){
 if(v.startsWith('cr'))return creativeAction(v);
 if(v.startsWith('rd'))return radarAction(v);
 if(v.startsWith('sd'))return systemAction(v);
 if(v.startsWith('bz'))return businessAction(v);
 if(v.startsWith("ops"))return opsAction(...v.split(":"));
 const [k,a]=v.split(':'),i=Number(a);
 switch(k){
 case 'registrationDiff':case 'registrationAdopt':return registrationDiff(k);
 case 'keywords':case 'keywordRequest':case 'keywordApprove':case 'keywordSettings':return keywordAction(k,a);
 case 'td':return routeTD(a);
 case 'page':return choosePage(a);
 case 'hideAI':case 'showAI':displayAI(k==='showAI');break;
 case 'compact':$('shell').classList.toggle('compact');break;
 case 'captureKeys':return openDownloadSettings();
 case 'settings':ui.back=false;if(W.page==='capture'&&W.me.collector)return openDownloadSettings();setup();break;
 case 'tour':return tour(0);
 case 'stopTour':return tour(-1);
 case 'dismiss':dismissHelp();break;
 case 'login':
   if(W.signingIn)return;
   W.signingIn=true;
   try{await workAPI('login',{name:$('loginName').value,password:$('loginPass').value});reloadSession()}
   finally{W.signingIn=false}break;
 case 'logout':
   if(W.dirty&&!confirm('有尚未保存的项目修改，确定退出登录吗？'))return;
   W.exiting=true;
   try{await workAPI('logout');reloadSession()}catch(e){W.exiting=false;throw e}break;
 case 'reloadWorkspace':location.reload();break;
 case 'refreshBoard':{const latest=W.filters.until===W.me.until;await syncMe();if(latest)W.filters.until=W.me.until;return loadBoard()}
 case 'range':return loadBoard();
 case 'reviewDay':{const selected=W.trend[i];if(!selected?.until)return;W.filters.until=selected.until;W.filters.kind=selected.kind||'day';W.filters.span='';closePanel();return loadBoard()}
 case 'period':W.filters.kind=a;W.filters.span='';W.filters.frozen=0;return loadBoard();
 case 'platform':W.filters.frozen=0;W.filters.platform=a;W.filters.aid=0;return loadBoard();
 case 'metric':W.metric=i;chartDetails(i);break;
 case 'point':{
  const j=Number(v.split(':')[2]);
  W.metric=j;chartDetails(j,i);break
 }
 case 'rankDate':return rankDate(i,v.split(':')[2]);
 case 'all':if(a!==undefined)W.rank=i;return bizFull(titles[W.rank],W.ranks[W.rank],W.rank,-1);
 case 'evidence':if(v.split(':')[2])W.rank=+v.split(':')[2];W.detailFrom=ui.dialog==='full'?'all':'';evidence(W.ranks[W.rank][i],W.detailFrom);break;
 case 'child':evidence(W.parentRow.works[i],'backParent');break;
 case 'backParent':evidence(W.parentRow,W.detailFrom);break;
 case 'returnEvidence':closePanel();break;
 case 'proof':showProof(i);break;
 case 'issues':issues();break;
 case 'missing':evidence(W.missing[i],'bzGaps:'+(W.gapMetric||0));break;
 case 'days':chartDetails(W.metric);break;
 case 'parts':popup('parts','各平台采集情况',platforms.map(p=>{const t=W.report.totals[p];return `${brand(p)}${kv('可比账号',t.comparable_accounts+' / '+t.historical_accounts)}${kv('总净涨粉',sign(t.net))}${t.initial_accounts?kv('构成',bzFanBreakdown(t)):''}${kv('作品新增播放',fn(t.added_views)+' · '+t.comparable_posts+' 条可比作品')}`}).join(''));break;
 case 'filters':filters();break;
 case 'apply':{
   const f={...bizSelection(),kind:$('byKind').value,until:$('until').value||W.me.until,span:'',owner:0,principal:$('byOwner').value==='0'?'':$('byOwner').value,aid:+$('byAccount').value,platform:$('byPlatform').value};
   const r=W.me.people.find(x=>x.id===f.aid);
   if(r&&(f.platform&&r.platform!==f.platform||f.principal&&r.owner!==f.principal))throw Error('所选账号与平台或负责人不一致。');
   if(f.until>W.me.until)throw Error('请选择已到达的统计截止日。');
   W.filters=f;closePanel();return W.page==='biz'?businessPage():loadBoard()
 }
 case 'resetFilters':W.filters={kind:'day',platform:'',owner:0,aid:0,until:W.me.until};closePanel();return W.page==='biz'?businessPage():loadBoard();
 case 'export':case 'exportIssues':exportData(k==='exportIssues');break;
 case 'hotNow':{
   if(talk().busy)return;
   if(webMode()==='off'){flash('联网已关闭，请先选择自动联网或联网搜索。');$('netMode').focus();return}
   if(!$('ask').value.trim())openHotTopics()
   else flash('请先发送或清空输入框中的草稿。');
   break;
 }
 case 'question':$('ask').value=['请根据当前看板做简短运营复盘，先说明数据覆盖范围。','哪些账号涨粉最多？请给出期初、期末和净增长。','哪些账号缺采？请区分缺期初、缺期末与异常归零。'][i];talk().draft=$('ask').value;$('ask').focus();break;
 default:if(k==='handoff'||k.startsWith('st_'))return studioAction(k,a);return deskAction(k,a)
 }
}
function applyAction(v,el){
 if(el?.dataset.locked)return;
 if(el)el.dataset.locked='1';
 Promise.resolve(onWork(v)).catch(e=>{flash(e.message);if($('page')?.querySelector('.loading'))$('page').innerHTML=empty(esc(e.message),wbtn('page:board','回到看板'))}).finally(()=>{if(el)delete el.dataset.locked});
}
document.addEventListener('click',e=>{if(e.target.closest('a.outside,.published'))return;const el=e.target.closest('[data-w]')||e.target.closest('.rankData')?.querySelector('.evidenceBtn');if(el&&!el.disabled)applyAction(el.dataset.w,el)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&W.tour>=0)void tour(-1);if(e.key==='Enter'&&e.target.id==='loginPass')applyAction('login')});
window.addEventListener('beforeunload',e=>{if(W.dirty){e.preventDefault();e.returnValue=''}});
function reloadSession(){
 if(W.reloading)return;
 W.reloading=true;W.dirty=false;window.workspaceReady=false;
 clearTimeout(ui.timer);clearTimeout(W.poll);clearTimeout(W.editorTimer);
 $('shell').hidden=true;$('guide').hidden=true;$('panel').close();
 $('login').hidden=false;$('login').textContent='正在切换账号…';location.reload()
}
async function verifySession(){
 if(W.exiting||W.verifying||W.reloading)return;
 W.verifying=true;
 try{
   const res=await workAPI('init');
   if(!W.exiting&&(res.login||res.user?.id!==W.me?.user?.id))reloadSession()
 }catch{}finally{W.verifying=false}
}
async function syncMe(){
 W.me=await workAPI('init');
 if(W.me.login){
   $('shell').hidden=true;$('login').hidden=false;
   $('login').innerHTML=`<section class="card"><div class="identity"><img src="./ark.svg" alt="">登录PathPony</div><label>成员名<input id="loginName" autocomplete="username"></label><label>密码<input type="password" id="loginPass" autocomplete="current-password"></label>${wbtn('login','进入工作空间','btn primary')}</section>`;
   return false
 }
 return true;
}
async function main(){
 if(!await syncMe())return;
 W.filters.until=W.me.until;$('login').hidden=true;$('shell').hidden=false;window.workspaceReady=true;if(typeof ponyFloatSync==='function')ponyFloatSync();
 if(canTD()){await readSettings();void editionPoll()}
 await gotoPage('board');
 if(location.hash==='#td'&&canTD())await gotoPage('td');
}



