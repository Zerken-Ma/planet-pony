'use strict';
// Only the owner can approve a schedule. Reading or filtering never runs a lookup.
function keywordGroups(){
 return (W.keywords?.groups||[]).filter(g=>!W.filters.platform||g.code===W.filters.platform)
}
// The source clock, collector clock and team snapshot have distinct meanings.
const keywordClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function keywordTime(value){
 if(typeof value==='string'&&!/(?:Z|[+-]\d\d:\d\d)$/i.test(value))return '';
 if(typeof value!=='string'&&typeof value!=='number')return '';
 const n=typeof value==='number'?(value<1e12?value*1000:value):Date.parse(value);
 return Number.isFinite(n)&&n>0&&n<=8.64e15?keywordClock.format(n):''
}
function keywordTiming(g){
 const source=g.stamp==='响应'?'来源响应':g.stamp==='更新'?'来源更新':g.stamp==='榜期'?'来源榜期':'来源时间';
 return '实际采集 '+(keywordTime(g.collected)||'未记录')+'　'+source+' '+(g.stamp==='榜期'?g.asOf?.slice(0,10)||'未记录':g.asOf||'未记录')
}
function keywordBatch(g,v){
 const at=keywordTime(g.collected);
 if(!at||!v.period)return '';
 return at<v.period+' 08:00:00'?'上期及更早':g.asOf?.slice(0,10)<v.period?'本期取得，来源为往期':'本期采集'
}
function keywordMissing(code,v){
 if(v.last?.phase==='running')return '采集中';
 if(v.repair?.phase==='running')return '公开源补查中';
 if(v.repair?.missing?.includes(code))return '补查后仍缺本期榜单';
 if(v.expired?.includes(code))return '已过期 · 超过 72 小时';
 if(v.replica&&(!v.snapshotGenerated||keywordTime(v.snapshotGenerated)<v.period+' 08:00:00'))return '待同步本期热词';
 return v.missing?.includes(code)?'本期暂无有效榜单':'暂无有效榜单'
}
function keywordCaption(used,codes){
 const v=W.keywords,dates=Array.from(used,g=>keywordTime(g.collected));
 const known=[...new Set(dates.filter(Boolean))].sort();
 const partial=dates.some(d=>!d),multiple=known.length>1;
 const title=known.length?(partial?'最近已知采集':multiple?'最近采集':'实际采集')+' · 北京时间':'采集时间';
 const expired=codes.filter(code=>v.expired?.includes(code)).length;
 const info=known.length?known.at(-1).slice(5):dates.length?'未记录':expired===codes.length?'已过期 · 超过 72h':'暂无有效榜单';
 const fresh=Array.from(used).filter(g=>keywordBatch(g,v)==='本期采集').length;
 const old=fresh<codes.length;
 const note=old?'本期已采 '+fresh+'/'+codes.length:multiple?'多个时点':'';
 const detail=Array.from(used,g=>g.platform+' · '+keywordTiming(g)).join('\n');
 return '<div class="kwCaption"><b>近期热词 <em>72h</em></b>'+
  wbtn('keywords','<span>'+title+'</span><strong>'+info+'</strong>'+(note?'<span class="'+(old||expired?'kwLag':'')+'">'+note+' · 分平台查看 ›</span>':''),'kwCollected',false,'按平台查看采集时间（北京时间）'+(detail?'\n'+detail:''))+'</div>'
}
function keywordPair(g,item){
 if(g.code==='youtube'){
  const note='YouTube · 官方热门视频';
  return `<div class="kwChip">${plat(platforms.indexOf(g.code),16)}<div>${publicLink(item.url,item.text,item.text+' · '+g.source+' · '+keywordTiming(g)+'（北京时间）','kwLink')}<span class="kwChinese" title="音乐、电影及游戏热门视频，点击标题打开原片">${note}</span></div></div>`;
 }
 const label=item.zh||'待采集机补译';
 return `<div class="kwChip">${plat(platforms.indexOf(g.code),16)}<div>${publicLink(item.url,item.text,g.platform+' · '+g.source+' · '+g.title+' · '+keywordTiming(g)+'（北京时间）','kwLink')}<span class="kwChinese ${item.zh?'':'wait'}" title="${esc(label)}">${esc(label)}</span></div></div>`;
}
function keywordLine(){
 const bar=$('keywordStrip'),v=W.keywords;
 if(!bar||!v)return;
 const groups=keywordGroups(),shown=new Set(),used=new Set(),tags=[];
 const codes=platforms.filter(code=>!W.filters.platform||code===W.filters.platform);
 for(let i=0;i<12&&tags.length<20;i++)for(const code of codes){
   const g=groups.find(g=>g.code===code&&keywordBatch(g,v)==='本期采集');
   if(!g?.rows[i]){if(!i)tags.push(`<div class="kwChip missing">${brand(code)}<div>${keywordMissing(code,v)}</div></div>`);continue}
   const item=g.rows[i],id=g.code+'-'+item.text.toLowerCase();if(shown.has(id))continue;
   shown.add(id);used.add(g);tags.push(keywordPair(g,item))
 }
 const scroll=bar.querySelector('.kwTags')?.scrollLeft||0;
 bar.innerHTML=`${keywordCaption(used,codes)}<div class="kwTags">${tags.join('')}</div>${wbtn('keywords','全部热词'+I('chev',14),'minor')}${canTD()?wbtn('rdOpen','选材','minor'):''}`;
 bar.querySelector('.kwTags').scrollLeft=scroll;
}
function keywordVersion(v){
 return JSON.stringify([v.ready,v.changed,v.enabled,v.registered,v.background,v.last,v.used,v.groups,v.snapshotGenerated,v.snapshotReceived,v.period,v.expired,v.replica,v.repair,v.missing])
}
async function keywordsLoad(open=false){
 const member=W.me?.user?.id,n=W.keyTicket=(W.keyTicket||0)+1;
 const data=await workAPI('keywords');
 if(W.keyTicket!==n||member!==W.me?.user?.id)return;
 const change=!W.keywords||keywordVersion(W.keywords)!==keywordVersion(data);
 W.keywords=data;
 if(change)keywordLine();
 if(open||(change&&ui.dialog==='keywords'&&$('panel').open))keywordDialog();
}
function keywordDialog(){
 const v=W.keywords,last=v.last,groups=keywordGroups();
 const status=(v.registered?'每日 08:00 · 后台采集':'每日 08:00 · PathPony运行时采集')+(v.changed?' · 授权变化，使用公开来源':v.enabled?' · TikHub 已授权':' · 公开来源');
 const plan=W.me.collector?`<div class="bar"><b>${status}</b><div class="fill"></div>${!v.ready?wbtn('keywordSettings','配置 TikHub','minor'):wbtn('keywordRequest:once',last?.phase==='running'?'采集中':v.used?'重新采集':'立即采集','btn light',last?.phase==='running')}${v.ready&&(!v.enabled||v.changed)?wbtn('keywordRequest:enable',v.changed?'重新授权':'授权每日 TikHub','btn primary'):''}${v.enabled?wbtn('keywordRequest:disable','停用 TikHub','minor'):''}</div>`:'';
 const phase=last&&({done:'完成',partial:'部分完成',running:'正在采集',interrupted:'已中断',failed:'未取得有效结果',waiting:'尚未收到完成结果'})[last.phase];
 const dates=last?`<p class="sub">${last.manual?'手动':'每日'}批次启动于 ${esc(keywordTime(last.at)||last.day)} · ${esc(phase||'待核对')}${W.me.collector&&Number.isFinite(last.requests)?' · TikHub '+last.requests+' 次':''}${last.errors?.length?'<br>'+esc(last.errors.join('　')):''}</p>`:'';
 const stamp=keywordTime(v.snapshotGenerated),received=keywordTime(v.snapshotReceived);
 const sync=stamp?' 团队快照生成于 '+stamp+'，'+(received?'本机接收于 '+received:'本机接收时间未记录')+'。':v.replica?' 尚未收到团队热词快照。':'';
 const stale=stamp&&v.period&&stamp<v.period+' 08:00:00'?' 当前快照早于本期采集时间，等待团队同步。':'';
 const names=arr=>(arr||[]).map(pfName).filter(Boolean).join('、');
 const covered=platforms.filter(code=>!v.missing?.includes(code));
 const coverage=Array.isArray(v.missing)?'<p class="sub">本期已采 '+covered.length+'/'+platforms.length+' 个平台'+(v.missing.length?'，缺少 '+esc(names(v.missing)):'')+'。</p>':'';
 const repair=v.repair?'<p class="sub">公开源补查 · '+esc(keywordTime(v.repair.at))+'　'+(v.repair.phase==='running'?'补查中':v.repair.recovered?.length?'已补齐 '+esc(names(v.repair.recovered)):'未补到本期榜单')+(v.repair.errors?.length?'<br>'+esc(v.repair.errors.join('　')):'')+'</p>':'';
 const clock='<div class="kwClockNote">时间均为北京时间。每天 08:00 起采集，10:45 后只补查缺失平台的公开来源。每个平台分别记录实际采集时间和榜单日期。'+sync+stale+'</div>';
 const lists=platforms.filter(code=>!W.filters.platform||code===W.filters.platform).map(code=>(v.missing?.includes(code)&&groups.some(g=>g.code===code)?'<section class="kwGroup">'+brand(code)+'<p class="sub">'+esc(keywordMissing(code,v))+'，下方保留 72 小时内的往期记录。</p></section>':'')+groups.filter(g=>g.code===code).map(g=>`<section class="kwGroup"><div class="bar">${brand(g.code)}<b>${esc(g.title)}</b> ${esc(g.region)}<div class="fill"></div>${publicLink(g.url,g.source,'打开来源','netSource')}</div>
 <small class="kwSourceClock">${keywordBatch(g,v)?keywordBatch(g,v)+' · ':''}${esc(keywordTiming(g))}</small><div class="kwRows">${g.rows.map(z=>keywordPair(g,z)).join('')}</div></section>`).join('')||`<section class="kwGroup">${brand(code)}<p class="sub">${esc(keywordMissing(code,v))}${last?.errors?.find(e=>e.startsWith(brands[platforms.indexOf(code)]))?' · '+esc(last.errors.find(e=>e.startsWith(brands[platforms.indexOf(code)]))):''}</p></section>`).join('');
 popup('keywords','近期热词 · 72 小时',`<div id="kwDetail">${plan}${coverage}${dates}${repair}${clock}<p class="sub">看板只展示本期采集且来源日期为本期的榜单，以下保留 72 小时内的有效榜单。来源响应表示平台未提供更新时间。各平台分别排序。</p>${lists||'<div class="subgroup">当前平台暂无可核实的近期记录。</div>'}<p class="sub">YouTube 官方热门视频覆盖音乐、电影和游戏，点击标题打开原片。视频标题与标签不代表全站搜索量。</p></div>`)
}
async function keywordAction(k,a){
 if(k==='keywords')return keywordsLoad(true);
 if(!W.me.collector)return;
 if(k==='keywordSettings'){closePanel();return openDownloadSettings()}
 if(k==='keywordRequest'){
   const r=await workAPI('keywordPlan',{action:a});W.kwApproval={action:a,nonce:r.nonce};
   const off=a==='disable',daily=a==='enable';
   const tip=off?'后续将使用免费公开来源。已提交的请求无法撤回，既有记录保留。':
    (daily?'按北京时间每天 08:00 采集。将在本机创建当前 Windows 用户的计划任务。错过后当天补采，今天已过 08:00 且还未采集时将立即执行。电脑需开机、登录且联网。':'立即刷新四个平台的热词，不影响每日定时计划。')+
    '使用所有者的个人 TikHub 额度，按实际请求计费。TikTok 搜索词、美国 X 趋势、Instagram 探索各一次。YouTube 使用采集机 Google 项目配额，仅显示官方热门视频原始标题。付费接口不自动重试，定时批次缺失的平台仅补查公开来源。其他平台新词按需使用采集机 OneAPI 分批翻译。结果对工作空间成员可见。';
   popup('keywordConfirm',off?'停用每日 TikHub？':daily?'允许每天使用 TikHub 额度？':'允许本次使用 TikHub 额度？',`<p>${esc(tip)}</p><div class="bar">${wbtn('keywords','取消','btn light')}<div class="fill"></div>${wbtn('keywordApprove',off?'确认关闭':daily?'授权并开启':'授权并采集','btn primary')}</div>`);
 }else if(k==='keywordApprove'&&W.kwApproval){
   const op=W.kwApproval;W.kwApproval=null;
   const member=W.me.user.id,data=await workAPI('keywordPlan',op);
   if(member!==W.me?.user?.id)return;
   W.keyTicket=(W.keyTicket||0)+1;W.keywords=data;keywordLine();
   if(ui.dialog==='keywordConfirm'&&$('panel').open)keywordDialog();
   if(W.keywords.enabled&&!W.keywords.background)flash('Windows 计划未能注册。请保持PathPony运行，或当天打开补采。');
   if(op.action!=='disable')setTimeout(()=>keywordsPoll(true),1500);
 }
}
async function refreshCollector(){
 if(W.page!=='board'||W.loading||$('panel').open||!W.report?.feed||W.tour>=0)return;
 const n=W.version,meta=await workAPI('feed');
 if(!nowPage('board',n)||$('panel').open||W.tour>=0||W.loading||!W.report?.feed)return;
 const prior=W.report.feed;
 if(meta.revision===prior.revision&&meta.until===prior.until)return;
 if(W.filters.until===prior.until)W.filters.until=meta.until;
 W.me.until=meta.until;
 if(meta.mode==='team'){if(!await syncMe()||W.page!=='board')return}
 await loadBoard()
}
async function keywordsPoll(repeat=false){
 if(!W.me?.user||W.reloading||W.exiting||document.hidden||W.kwPolling)return;
 if(W.page!=='board'&&ui.dialog!=='keywords')return;
 W.kwPolling=true;
 try{
   // Keep collector updates independent of keyword availability.
   await Promise.allSettled([refreshCollector(),keywordsLoad().catch(()=>{
     if($('keywordStrip')&&!W.keywords)$('keywordStrip').textContent='热词暂不可用，请刷新看板。'
   })])
 }finally{W.kwPolling=false}
 if(repeat&&W.keywords?.last?.phase==='running')setTimeout(()=>keywordsPoll(true),2200)
}
setInterval(()=>keywordsPoll(),30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void keywordsPoll()});
