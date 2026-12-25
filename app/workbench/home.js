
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
 <div class="arkTeam"><span>PathPony</span><small title="产品持续迭代中，不定期发布功能更新与问题修复。">寻径小马 · 2.2.0</small></div><div class="railTitle">运营</div>${row('board','board','数据看板')}${!W.me.summaryOnly?row('biz','chart','经营分析'):''}${canTD()?row('capture','db','数据采集')+row('analysis','trend','每日分析')+row('lab','chart','A/B 实验室'):''}${row('people','users','账号管理')}
 ${canTD()?`<div class="railTitle">内容工具</div>${row('radar','globe','选题雷达')}${row('materials','folder','素材库')+row('release','clap','发布协作')}${row('td','magic','视频轻微优化')}${row('studio','clap','精细化制作')}`:''}
 ${row('feedback','bulb','吐槽建议')}${canTD()?row('systemdesk','shield','系统管理'):''}<div class="fill"></div><button type="button" id="landscape" title="四季风景设置" aria-label="四季风景设置">${I("spark",19)}<span>四季风景</span></button><button id="restore" data-w="showAI" title="打开小马助手" aria-label="打开小马助手"><img src="./pony.webp" alt=""><span>小马助手</span></button>${wbtn('tour',I('help',19)+'<span>新手教程</span>','',false,'新手教程')}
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
const rankCache=new WeakMap();
const rankScopes=Array.from({length:3},()=>({platform:[],owner:[]}));
function rankSource(k){return k===1?W.playLists[W.playMode]:W.ranks[k]}
function rankValue(r,key){return String(r[key]||'').trim()}
function rankText(v,key){return !v?'未填写':key==='owner'?v:brands[platforms.indexOf(v)]||v}
function rankSelected(k,rows=rankSource(k)){
 const f=rankScopes[k];
 if(!f.platform.length&&!f.owner.length)return rows;
 const last=rankCache.get(rows);
 if(last&&last.k===k&&last.owner===f.owner&&last.platform===f.platform)return last.out;
 const out=[];
 rows.forEach((row,index)=>{
  if(['owner','platform'].every(key=>!f[key].length||f[key].includes(rankValue(row,key)))){
   const prev=out.at(-1);
   out.push({...row,rankIndex:index,place:prev&&prev.delta===row.delta?prev.place:out.length+1});
  }
 });
 rankCache.set(rows,{k,out,owner:f.owner,platform:f.platform});
 return out
}
function rankPicker(k,key){
 const selected=rankScopes[k][key],title=key==='platform'?'平台':'负责人';
 const hint=selected.length?selected.map(x=>rankText(x,key)).join('、'):'全部'+title;
 return '<button type="button" class="rankPicker'+(selected.length?' picked':'')+'" data-pick="'+key+'" data-list="'+k+'" aria-label="筛选'+title+'" title="'+esc(hint)+'" aria-haspopup="dialog">'+title+I('down',12)+'</button>'
}
function rankRefresh(k){
 const area=$(['ranks','workRanks','accountPlays'][k]);
 if(area)area.innerHTML=k===1?workRanking():ranking(k);
 if($('bzRoll')&&$('panel').open)bizFull($('title').textContent,rankSource(k),k,k===1?W.playMode:-1)
}
function rankPopover(b,html){
 document.querySelector('.rankMenu')?.remove();
 const box=document.createElement('div');
 box.popover='auto';box.className='rankMenu';box.setAttribute('role','dialog');box.setAttribute('aria-label',b.getAttribute('aria-label'));
 box.innerHTML=html;
 (b.closest('dialog')||document.body).append(box);
 box.addEventListener('toggle',e=>{if(e.newState==='closed')box.remove()});
 box.showPopover();
 const r=b.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight;
 box.style.left=Math.min(innerWidth-w-8,Math.max(8,r.left+r.width/2-w/2))+'px';
 box.style.top=Math.max(8,Math.min(innerHeight-h-8,r.bottom+h+8>innerHeight?r.top-h-6:r.bottom+6))+'px';
 return box
}
function pickRanks(b){
 const k=+b.dataset.list,key=b.dataset.pick,active=rankScopes[k][key];
 const items=[...new Set([...rankSource(k),...W.report.accounts].map(x=>rankValue(x,key)).concat(active))].sort((a,b)=>rankText(a,key).localeCompare(rankText(b,key),'zh-CN'));
 const title=key==='owner'?'负责人':'平台';
 const box=rankPopover(b,'<header><b>'+title+' · 多选</b><button type="button" class="pickAll">全选</button><button type="button" class="pickNone">清空</button></header>'+
 (items.length>7?'<input type="search" placeholder="搜索'+title+'" aria-label="搜索'+title+'">':'')+
 '<section>'+items.map((v,i)=>'<label><input type="checkbox" value="'+i+'" '+(active.includes(v)?'checked':'')+'>'+esc(rankText(v,key))+'</label>').join('')+'</section>'+
 '<footer><button type="button" class="pickReset">不限'+title+'</button><button type="button" class="pickApply">应用</button></footer>');
 const check=Array.from(box.querySelectorAll('[type=checkbox]'));
 const apply=box.querySelector('.pickApply'),search=box.querySelector('[type=search]');
 const update=()=>{const n=check.filter(c=>c.checked).length;apply.textContent=n?'应用（'+n+'）':'应用';apply.disabled=!n};
 if(search)search.oninput=()=>check.forEach(c=>c.parentElement.hidden=!c.parentElement.textContent.toLowerCase().includes(search.value.trim().toLowerCase()));
 box.onchange=update;
 box.querySelector('.pickAll').onclick=()=>{check.forEach(c=>{if(!c.parentElement.hidden)c.checked=true});update()};
 box.querySelector('.pickNone').onclick=()=>{check.forEach(c=>c.checked=false);update()};
 const commit=values=>{box.hidePopover();if(b.isConnected){rankScopes[k][key]=values;rankRefresh(k)}};
 box.querySelector('.pickReset').onclick=()=>commit([]);
 apply.onclick=()=>commit(check.filter(c=>c.checked).map(c=>items[+c.value]));
 update();(search||check[0])?.focus({preventScroll:true})
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-pick],[data-reset-rank],[data-net-range]');
 if(!b)return;
 if(b.hasAttribute('data-net-range'))return pickNetRange(b);
 if(b.dataset.pick)return pickRanks(b);
 const k=+b.dataset.resetRank;rankScopes[k]={platform:[],owner:[]};rankRefresh(k)
});
function dayShift(day,offset){return new Date(Date.parse(day.slice(0,10)+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10)}
function netRange(){
 const last=dayShift(W.report.end,-1);
 return W.netRange||[dayShift(last,-6),last]
}
function netHeading(){
 if(W.filters.frozen||W.filters.kind==='latest')return '账号 ↗';
 const [lo,hi]=netRange();
 return '<div class="fanIdentity"><span>账号 ↗</span><button type="button" data-net-range aria-label="选择总净涨粉趋势日期" title="每日总净涨粉 · '+lo+' 至 '+hi+'">总净涨粉 · '+(W.netRange?((Date.parse(hi)-Date.parse(lo))/86400000+1)+' 天':'近 7 天')+I('down',12)+'</button></div>'
}
function pickNetRange(b){
 const [lo,hi]=netRange(),last=dayShift(W.me.until,-1);
 const box=rankPopover(b,'<b>每日总净涨粉</b><small>按业务日开始日期选择，北京时间 08:00 起。仅调整榜内走势，虚线为零，缺测留空。</small>'+
 ['开始','结束'].map((t,i)=>'<label>'+t+'<input type="date" value="'+[lo,hi][i]+'" min="2000-01-01" max="'+last+'"></label>').join('')+
 '<small class="rangeError" role="alert"></small><footer><button type="button" class="pickReset">恢复近 7 天</button><button type="button" class="pickApply">应用</button></footer>');
 const save=range=>{
  if(!b.isConnected)return;
  W.netRange=range;box.hidePopover();W.netDays=null;rankRefresh(0);void fetchNetDays()
 };
 box.querySelector('.pickReset').onclick=()=>save(null);
 box.querySelector('.pickApply').onclick=()=>{
  const fields=[...box.querySelectorAll('input')],values=fields.map(v=>v.value),[a,z]=values;
  if(!a||!z||fields.some(v=>!v.validity.valid)||a>z||dayShift(a,365)<z){
   box.querySelector('.rangeError').textContent='请选择已结算的连续 1 至 366 个业务日。';return
  }
  save(values)
 }
}
let sparkSerial=0;
function netSpark(id){
 const rows=W.netDays;
 if(!rows?.length)return '<small>'+(rows===null?'读取中…':rows===false?'读取失败':'暂无日数据')+'</small>';
 const vals=rows.map(x=>x.accountNet?.[id]),good=vals.filter(Number.isFinite);
 if(!good.length)return '<small>暂无可比记录</small>';
 // A real daily series: never connect missing dates or invent intraday prices.
 const min=Math.min(...good,0),max=Math.max(...good,0),span=max-min;
 const y=n=>span?+(29-24*(n-min)/span).toFixed(2):17;
 const x=i=>vals.length===1?80:+(5+150*i/(vals.length-1)).toFixed(2);
 const base=y(0),uid='netLine'+(++sparkSerial);
 const tint=n=>n>0?'#008578':n<0?'#c0502e':'#637d91';
 let path='',fill='',dots='',last=0;
 for(let i=0;i<vals.length;i++){
  if(!Number.isFinite(vals[i]))continue;
  const start=i;
  let line='M'+x(i)+' '+y(vals[i]);
  while(Number.isFinite(vals[i+1])){i++;line+='L'+x(i)+' '+y(vals[i])}
  if(i===start)dots+='<circle cx="'+x(i)+'" cy="'+y(vals[i])+'" fill="'+tint(vals[i])+'" r="1.8"/>';
  else{path+=line;fill+=line+'V'+base+'H'+x(start)+'Z'}
  last=i
 }
 const layer=(key,top,bottom,color)=>!path||top===bottom?'':`<defs>
 <clipPath id="${uid+key}"><rect x="0" y="${top}" width="160" height="${bottom-top}"/></clipPath>
 <linearGradient id="${uid+key}Fill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${top===0?top:bottom}" y2="${base}">
 <stop stop-color="${color}" stop-opacity=".36"/><stop offset="1" stop-color="${color}" stop-opacity=".035"/></linearGradient></defs>
 <g clip-path="url(#${uid+key})" fill="${color}"><path d="${fill}" fill="url(#${uid+key}Fill)"/>
 <path d="${path}" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/></g>`;
 const hint=rows.length<=14?rows.map((r,i)=>r.day.slice(5)+'　'+(Number.isFinite(vals[i])?sign(vals[i])+' 人':'缺测')).join('\n'):rows[0].day+' 至 '+rows.at(-1).day+' · '+good.length+' 天可比\n最近有效 '+rows[last].day+'　'+sign(vals[last])+' 人';
 return `<svg role="img" aria-label="每日总净涨粉，最近有效 ${rows[last].day} ${sign(vals[last])} 人" viewBox="0 0 160 34" preserveAspectRatio="none"><title>${esc(hint)}</title>
 <path d="M2 ${base}H158" stroke="#819aac" stroke-width="1" stroke-dasharray="3 3" opacity=".65"/>
 ${layer('up',0,base,tint(max))}${layer('down',base,34,tint(min))}
 ${dots}<g transform="translate(${x(last)} ${y(vals[last])})" fill="${tint(vals[last])}"><circle r="5" opacity=".16"/><circle r="3" stroke="white" stroke-width="1.1"/></g></svg>`
}
function rankIdentity(r,k){
 const name=publicLink(r.profile_url,label(r),'在浏览器打开账号主页','acctName');
 if(k!==0||W.filters.frozen||W.filters.kind==='latest')return name;
 return '<div class="fanIdentity">'+name+'<span class="netSpark" data-net-id="'+r.account_id+'">'+netSpark(r.account_id)+'</span></div>'
}
async function fetchNetDays(){
 if(W.filters.frozen||W.filters.kind==='latest'||!W.ranks[0].length)return;
 const version=W.version,request=W.netRequest=(W.netRequest||0)+1;
 const [since,to]=netRange(),until=dayShift(to,1);
 let rows=W.trend.filter(x=>x.accountNet&&x.day>=since&&x.day<=to);
 try{
  if(rows.length!==(Date.parse(until)-Date.parse(since))/86400000)
   rows=await workAPI('trend',{...W.filters,kind:'custom',since,until,accountNet:true});
 }catch{rows=false}
 if(!nowPage('board',version)||request!==W.netRequest)return;
 W.netDays=rows;
 document.querySelectorAll('[data-net-id]').forEach(el=>el.innerHTML=netSpark(el.dataset.netId))
}

function prepared(){
 const v=W.report;
 const acct=new Map(v.accounts.map(x=>[x.account_id,x]));
 const accounts=v.accounts.filter(r=>r.delta!=null).map(x=>({...x,rate:x.initial_followers==null&&x.first?.followers?x.delta/x.first.followers:null}));
 const works=[],owners=new Map();
 for(const w of v.works){
   if(w.delta==null)continue;
   const a=acct.get(w.account_id)||{account_id:w.account_id,handle:w.handle,owner:w.owner,display_name:w.display_name,platform:w.platform,profile_url:w.profile_url};works.push({...w,owner:w.owner??a.owner,display_name:w.display_name??a.display_name});
   if(!owners.has(w.account_id))owners.set(w.account_id,{...a,delta:0,works:[]});
   const holder=owners.get(w.account_id);holder.delta+=w.delta;holder.works.push(w);
 }
 W.ranks=[accounts,works,Array.from(owners.values())].map(list=>{
   list.sort((a,b)=>b.delta-a.delta||a.account_id-b.account_id);
   list.forEach((r,i)=>r.place=i&&list[i-1].delta===r.delta?list[i-1].place:i+1);return list;
 });
}
function workPeriodMark(r,report=W.report){
 if(r.publication_inferred&&!r.published_at)return r.new?'新发作品':'往期作品';
 const t=/(?:Z|[+-]\d{2}:?\d{2})$/i.test(r.published_at||'')?Date.parse(r.published_at):NaN,from=Date.parse(report.start),to=Date.parse(report.end);
 if(!Number.isFinite(t)||!Number.isFinite(from)||!Number.isFinite(to)||t>=to)return '时间待核';
 return t>=from?'新发作品':'往期作品'
}
function rankedPost(r){
 const text=workPeriodMark(r);
 const tag=text==='新发作品'?'fresh':text==='往期作品'?'earlier':'uncertain';
 return `<div class="rankedPost"><span class="postPeriod ${tag}">${text}</span>${publicLink(r.url,r.title||r.platform_post_id,'在浏览器打开作品','postName')}</div>`
}
function rankNumber(n){
 const title='第 '+n+' 名';
 if(n>3)return `<span class="rankNumber" aria-label="${title}">${fn(n)}</span>`;
 return `<span class="rankNumber prize prize${n}" aria-label="${title}"><svg viewBox="0 0 32 34" aria-hidden="true"><path d="M9 19 5 33l6-3 4 3 2-11m6-3 4 14-6-3-4 3-2-11" fill="var(--ribbon)"/><circle cx="16" cy="14" r="13" fill="var(--medal)" stroke="var(--edge)"/><circle cx="16" cy="14" r="10.4" stroke="#fff" stroke-opacity=".78" fill="none"/></svg><b>${n}</b></span>`
}
function rankBatch(k,list,workMode,from,to,max){
 return list.slice(from,to).map((r,j)=>{
  const i=r.rankIndex??(from+j);
  return `<div class="rankRow rankData">
  ${rankNumber(r.place)}
  ${k===1?rankedPost(r):rankIdentity(r,k)}
  ${brand(r.platform)}<span class="cut">${esc(r.owner||'待填写')}</span><span class="meter"><i style="width:${Math.max(r.delta?1:0,Math.abs(r.delta)/max*100)}%;background:${r.delta<0?'#c3603e':'#009988'}"></i></span>
  <strong>${k?fn(r.delta):sign(r.delta)}</strong>${k===1?publicationTime(r):`<span class="percent cut">${k===0?r.initial_followers!=null?'<span title="'+esc(bzInitial(r))+'">首次入账</span>':pct(r.rate):r.works.length}</span>`}
  ${wbtn((workMode<0?'evidence:':'opsWork:')+i+(workMode<0?':'+k:''),I('chev',14),'evidenceBtn',false,'查看数据明细 · '+(r.title||label(r)))} </div>`
 }).join('')
}
function rankRows(limit=25,k=W.rank,list=W.ranks[k],workMode=-1,full=false){
 const chosen=rankScopes[k],filters=['platform','owner'].map(key=>rankPicker(k,key)).join('');
 const summary=['platform','owner'].filter(key=>chosen[key].length).map(key=>chosen[key].map(x=>rankText(x,key)).join('、')).join(' · ');
 const tools='<div class="rankNarrow">'+filters+'</div>'+(summary?'<div class="rankSelected"><span class="cut" title="'+esc(summary)+'">'+esc(summary)+'</span><button data-reset-rank="'+k+'">清除筛选</button></div>':'');
 list=rankSelected(k,list);
 if(!list.length){
  if(summary)return '<div class="rankEmpty">'+tools+'<p>当前筛选没有可排名的记录</p></div>';
  if(!W.me.people.length&&boss())return empty('登记账号后即可开始采集',wbtn('page:people','进入账号管理','btn primary'));
  const earlier=W.filters.kind==='month'?wbtn('period:day','查看所选截止日前一天','minor'):'';
  return empty('当前范围没有可排名记录',wbtn('issues','查看缺项','minor')+earlier);
 }
 const max=list.reduce((m,x)=>Math.max(m,Math.abs(x.delta)),1);
 const info=k!==1?'':workMode>0?(workMode===2?'仅看本期发布的作品，按期末累计播放排名':'按期末累计播放排名，含往期作品'):'按本期新增播放排名，含期末前 30 天内发布的往期作品';
 const note=info?`<div class="rankRule"><b>${brief(W.report.start)} – ${brief(W.report.end)}</b> · 北京时间　${info}</div>`:'';
 const table=`<div class="rankTable${k===1?' postTable':''}" tabindex="0" aria-label="${titles[k]}，共 ${list.length} 条，可上下滚动" data-rank="${k}" data-mode="${workMode}" data-maximum="${max}" data-batch="${limit}">
 <div class="rankRow lead"><span>排名</span><span>${k===1?'作品 ↗':k===0?netHeading():'账号 ↗'}</span><span>${rankPicker(k,'platform')}</span><span>${rankPicker(k,'owner')}</span><span></span><span class="percent">${workMode>0?'累计播放':k?'新增播放':'总净涨粉'}</span><span class="percent">${['涨粉率','作品发布时间','作品数'][k]}</span><span></span></div>`+rankBatch(k,list,workMode,0,limit,max)+'</div>';
 return note+tools+table+(list.length<=5||full?'':`<div class="rankFoot"><output>1 – 5 / ${fn(list.length)}</output><button type="button" data-rank-move="-1" disabled aria-label="往上看五条">${I('down',14)}上五条</button><button type="button" data-rank-move="1" aria-label="往下看五条">下五条${I('down',14)}</button></div>`)
}
function syncRankScroll(table){
 const {rank,mode,maximum,batch}=table.dataset;
 const k=+rank,m=+mode,list=rankSelected(k,m<0?W.ranks[k]:W.playLists[m]);
 const start=table.querySelector('.rankData');
 if(!start||!list)return;
 const h=start.offsetHeight,loaded=table.childElementCount-1;
 if(loaded<list.length&&table.scrollTop+table.clientHeight>=table.scrollHeight-h*3)
  table.insertAdjacentHTML('beforeend',rankBatch(k,list,m,loaded,loaded+Number(batch),Number(maximum)));
 const foot=table.nextElementSibling;
 if(!foot?.matches('.rankFoot'))return;
 const first=Math.floor((table.scrollTop+.5)/h),end=Math.min(first+5,list.length);
 foot.querySelector('output').textContent=fn(first+1)+' – '+fn(end)+' / '+fn(list.length);
 foot.querySelector('[data-rank-move="-1"]').disabled=table.scrollTop<1;
 foot.querySelector('[data-rank-move="1"]').disabled=table.scrollTop+table.clientHeight>=table.scrollHeight-1
}
document.addEventListener('scroll',e=>{
 if(e.target.matches?.('.rankTable[data-rank]'))syncRankScroll(e.target)
},true);
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-rank-move]');
 if(!b)return;
 const table=b.closest('.rankFoot').previousElementSibling;
 table.scrollTop+=Number(b.dataset.rankMove)*5*table.querySelector('.rankData').offsetHeight;
 syncRankScroll(table)
});
function rankNavigation(k){
 const nav=W.report.navigation;
 if(!nav||W.filters.frozen)return '';
 const date=W.report.end.slice(0,10);
 return '<div class="rankNav" aria-label="切换整个看板的结算期">'+
 '<span>'+esc(date)+' 结算</span>'+
 wbtn('rankDate:'+k+':current','本期','minor',!nav.next,'回到本期')+'</div>'
}
function rankFrame(k,body){
 const nav=W.report.navigation;
 if(!nav||W.filters.frozen)return body;
 return '<div class="periodFrame">'+
 wbtn('rankDate:'+k+':previous',I('back',19),'periodSide prev',!nav.previous,'上一期 · 整个看板')+
 '<div class="rankBody">'+body+'</div>'+
 wbtn('rankDate:'+k+':next',I('chev',19),'periodSide next',!nav.next,'下一期 · 整个看板')+'</div>'
}
function rankHeader(k){
 return '<div class="sect rankHead"><h3>'+titles[k]+'</h3>'+rankNavigation(k)+'<div class="fill"></div>'+
 wbtn(k===1?'opsAll':'all:'+k,'全部排名'+I('chev',15),'minor')+'</div>'
}
function ranking(k=0){
 return rankHeader(k)+rankFrame(k,rankRows(25,k,W.ranks[k],-1))
}
async function rankDate(k,action){
 const until=W.report.navigation?.[action];
 if(!until||W.switchingRanks||W.filters.frozen)return;
 const id=['ranks','workRanks','accountPlays'][k],top=$(id).getBoundingClientRect().top;
 const prior=W.filters,old=W.report;
 W.switchingRanks=true;
 const next=W.filters={...prior,until};
 try{
  await loadBoard();
  const el=$(id);
  if(W.page!=='board'||!el||W.filters!==next)return;
  const scroller=$('page');
  let par=el.parentElement;
  while(par&&par.scrollHeight<=par.clientHeight)par=par.parentElement;
  (par||scroller).scrollTop+=el.getBoundingClientRect().top-top;
  el.querySelector('.rankTable,.rankNav button:enabled')?.focus({preventScroll:true})
 }catch(e){
  if(W.filters===next&&W.report===old){W.filters=prior;W.loading=false}
  throw e
 }finally{W.switchingRanks=false}
}
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.repeat||e.altKey||e.metaKey||e.ctrlKey||!['ArrowLeft','ArrowRight'].includes(e.key)||W.page!=='board'||document.querySelector('dialog[open]'))return;
 const section=e.target.closest?.('#page .ranks');
 if(!section||!section.querySelector('.rankNav'))return;
 e.preventDefault();
 applyAction('rankDate:'+['ranks','workRanks','accountPlays'].indexOf(section.id)+':'+(e.key==='ArrowLeft'?'previous':'next'))
});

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

const chartFields=['总净涨粉','涨粉率','新增播放'];
const chartUnits=['人','%','次'];
function pointValue(r,k){
 const v=r[fields[k]];
 return v==null?'不可比':k===1?pct(v):k===0?sign(v)+' 人':fn(v)+' 次'
}
function axis(v,k){
 const x=Math.abs(v),short=(n,t)=>Number(n.toFixed(2))+t;
 if(k===1)return short(v*100,'%');
 return x>=1e8?short(v/1e8,'亿'):x>=1e4?short(v/1e4,'万'):fn(Math.round(v));
}
// Keep the settled report fixed while moving both series over the same dates.
function browseFilter(f){
 // Fetch once for panning. The selected span only changes the visible window.
 return !f.frozen&&['day','week','month'].includes(f.kind)&&f.span!=='inside'?{...f,span:'all'}:f
}
let trendEnd=0,trendSize=0,trendLimit=0;
function trendBounds(){
 const count=W.trend.length;
 trendSize=Math.min(count,trendLimit||count);
 trendEnd=Math.min(count,Math.max(trendSize,trendEnd));
 return [trendEnd-trendSize,trendEnd]
}
function trendPreset(){
 const kind=W.trend[0]?.kind||W.filters.kind;
 return {size:kind==='month'?6:8,unit:({day:'天',week:'周',month:'个月'})[kind]||'期'}
}
function trendScope(size,end=W.trend.length){
 trendLimit=size;
 const select=$('trendRange');
 if(select&&W.filters.span!=='inside'){
  W.filters.span=size?String(size):'all';
  select.value=W.filters.span
 }
 showTrend(end,true)
}
function stepTrend(amount){
 if(trendSize===W.trend.length)return trendScope(trendPreset().size,amount<0?trendEnd+amount:trendEnd);
 showTrend(trendEnd+amount)
}
function trendView(k){
 const [start,end]=trendBounds();
 const rows=W.trend.slice(start,end);
 const valid=rows.filter(r=>Number.isFinite(r[fields[k]])).length;
 const label=W.filters.kind==='latest'?'按采集批次':bizPeriodLabel();
 return '<div class="plotSub"><span>'+label+' · '+chartUnits[k]+'</span><span class="curveCoverage">'+(W.loading?'':valid+' / '+rows.length+' 期有效')+'</span></div>'+trendSVG(k,false,start,end)
}
function scrubber(k){
 const total=W.trend.length;
 if(W.loading||!total)return '';
 const points=W.trend.map(r=>r[fields[k]]);
 const valid=points.filter(Number.isFinite),min=Math.min(0,...valid),max=Math.max(0,...valid);
 const y=v=>21-18*(v-min)/(max-min||1),x=i=>(i+.5)*100/total;
 const marks=points.map((v,i)=>{
  if(!Number.isFinite(v))return '';
  if(!k)return '<rect x="'+(i+.18)*100/total+'" width="'+64/total+'" rx=".45" y="'+Math.min(y(v),y(0))+'" height="'+Math.max(1,Math.abs(y(v)-y(0)))+'"/>';
  if(!Number.isFinite(points[i-1]))return '<rect x="'+x(i)+'" width=".65" y="'+y(v)+'" height="1.5"/>';
  return '<path d="M'+x(i-1)+' '+y(points[i-1])+' L'+x(i)+' '+y(v)+'" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/>'
 }).join('');
 return `<div class="pastTrack metric${k}">
 <button type="button" data-shift="-1" aria-label="较早一期">${I('back',14)}</button>
 <div class="microRange" title="点击或拖动看往期，也可按住 Shift 滚动，两图同步">
 <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">${marks}</svg>
 <i class="microWindow"></i>
 <input type="range" step="1" aria-label="${chartFields[k]}趋势，左右拖动查看往期"></div>
 <button type="button" data-shift="1" aria-label="较晚一期">${I('chev',14)}</button>
 <output></output><button type="button" data-shift="0" title="回到最新一期">最新</button><button type="button" data-zoom></button></div>`
}
// Retain the keyboard behavior of the native range. Dragging inside the selection
// preserves where the pointer grabbed it, so the dates never jump on pointerdown.
document.addEventListener('pointerdown',e=>{
 const slider=e.target.closest('.microRange input');
 if(!slider||slider.disabled||e.button!==0||!e.isPrimary)return;
 e.preventDefault();
 slider.focus({preventScroll:true});
 const rect=slider.getBoundingClientRect(),total=W.trend.length;
 const pos=x=>(x-rect.left)/rect.width*total;
 if(trendSize===total)trendScope(trendPreset().size,Math.round(pos(e.clientX)+trendPreset().size/2));
 const x=pos(e.clientX),shift=x>=trendEnd-trendSize&&x<=trendEnd?trendEnd-x:trendSize/2;
 const move=ev=>{if(ev.pointerId===e.pointerId)showTrend(Math.round(pos(ev.clientX)+shift))};
 slider.setPointerCapture(e.pointerId);
 slider.addEventListener('pointermove',move);
 slider.addEventListener('lostpointercapture',()=>slider.removeEventListener('pointermove',move),{once:true});
 move(e)
});
function syncTracks(){
 const total=W.trend.length;
 for(const bar of document.querySelectorAll('.pastTrack')){
  const el=bar.querySelector('input'),msg=bar.querySelector('output');
  const win=bar.querySelector('.microWindow');
  win.style.width=(100*trendSize/total)+'%';win.style.left=(100*(trendEnd-trendSize)/total)+'%';
  const all=trendSize===total,preset=trendPreset();
  const quick=bar.querySelector('[data-zoom]'),latest=bar.querySelector('[data-shift="0"]');
  quick.textContent=all?'近 '+preset.size+' '+preset.unit:'全部';
  quick.title=all?'放大最近几期':'恢复全部趋势';
  quick.hidden=all&&total<=preset.size;
  latest.hidden=all;latest.disabled=trendEnd>=total;
  el.min=all?Math.min(total,preset.size):trendSize;el.max=total;el.value=trendEnd;el.disabled=+el.min>=total;
  bar.querySelector('[data-shift="-1"]').disabled=trendEnd<=+el.min;
  bar.querySelector('[data-shift="1"]').disabled=trendEnd>=total;
  const day=r=>r.ref?'#'+r.ref:r.day.slice(5).replace('-','/');
  const a=W.trend[trendEnd-trendSize],b=W.trend[trendEnd-1];
  if(!a||!b)continue;
  msg.textContent=day(a)+' – '+day(b);
  msg.title=a.day+' 至 '+b.day;
  el.setAttribute('aria-valuetext',msg.title)
 }
}
function showTrend(end,force=false){
 if(!$('curve')||!W.trend.length)return;
 const was=trendSize,old=trendEnd;
 trendEnd=end;trendBounds();
 if(!force&&trendEnd===old&&was===trendSize)return;
 for(const pane of document.querySelectorAll('.trendWindow')){
  const k=Number(pane.dataset.metric);
  pane.innerHTML=pane.closest('.detailPlot')?trendSVG(k,true,...trendBounds()):trendView(k)
 }
 document.querySelectorAll('.trendTip').forEach(el=>el.remove());
 syncTracks()
}
document.addEventListener('input',e=>{
 if(e.target.matches('.pastTrack input'))stepTrend(+e.target.value-trendEnd)
});
document.addEventListener('click',e=>{
 const b=e.target.closest('.pastTrack button');
 if(!b)return;
 if(b.hasAttribute('data-zoom'))return trendScope(trendSize===W.trend.length?trendPreset().size:0);
 if(+b.dataset.shift)stepTrend(+b.dataset.shift);
 else showTrend(W.trend.length)
});
// Preserve vertical dashboard scrolling. A horizontal wheel or Shift+wheel
// moves both plots, even when the pointer is on the expanded chart.
let wheelDelta=0,wheelAt=0;
document.addEventListener('wheel',e=>{
 if(e.ctrlKey||!e.target.closest('.trendWindow,.pastTrack'))return;
 const delta=e.shiftKey&&!e.deltaX?e.deltaY:Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:0;
 if(!delta||W.trend.length<=trendPreset().size&&trendSize===W.trend.length)return;
 e.preventDefault();
 if(e.timeStamp-wheelAt>180||wheelDelta*delta<0)wheelDelta=0;
 wheelAt=e.timeStamp;wheelDelta+=delta*(e.deltaMode?32:1);
 if(Math.abs(wheelDelta)>=24){stepTrend(Math.sign(wheelDelta));wheelDelta=0}
},{passive:false});
const trendResize=new ResizeObserver(()=>showTrend(trendEnd,true));
function trendChartWidth(expanded){
 const graph=expanded?document.querySelector('.detailPlot'):$('curve');
 if(!graph||!graph.clientWidth)return 280;
 const css=getComputedStyle(graph);
 return Math.max(80,graph.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-60)
}
// Keep every observation. Only the text density changes with available space.
function trendLabels(values,width,k,acrossYears){
 const n=values.length,at=i=>(i+.5)*width/n;
 const slots=new Map(),ticks=new Set(),text=v=>k===1?pct(v):fn(v);
 const dense=width/n<31;
 const reserve=i=>{
   if(!Number.isFinite(values[i]))return;
   const half=Math.ceil(text(values[i]).length*3.6+3);
   if(2*half>=width)return;
   const center=Math.min(width+12-half,Math.max(half-2,at(i)));
   for(const v of slots.values())if(Math.abs(center-v.center)<v.half+half+3)return;
   slots.set(i,{center,half,shift:center-at(i)})
 };
 const indices=values.map((_,i)=>i).filter(i=>Number.isFinite(values[i]));
 if(indices.length){
  reserve(indices.reduce((a,b)=>values[a]>values[b]?a:b));
  const low=indices.reduce((a,b)=>values[a]<values[b]?a:b);
  if(!dense||values[low]<0)reserve(low);
  reserve(indices.at(-1));
  if(!dense)for(let i=0;i<n;i++)reserve(i)
 }
 const step=acrossYears?60:38;
 const center=i=>Math.min(width-(acrossYears?19:10),Math.max(acrossYears?22:13,at(i)));
 ticks.add(n-1);
 if(center(n-1)-center(0)>=step){
  ticks.add(0);
  const count=width/n>=step?n-1:Math.floor((center(n-1)-center(0))/(step+width/n));
  let prev=0;
  for(let j=1;j<count;j++){
   const i=Math.round(j*(n-1)/count);
   if(center(i)-center(prev)<step||center(n-1)-center(i)<step)continue;
   ticks.add(i);prev=i
  }
 }
 return {ticks,slots,text}
}
function trendSVG(k,expanded=false,from=0,to=W.trend.length){
 const values=W.trend.slice(from,to).map(r=>r[fields[k]]),numbers=values.filter(Number.isFinite),n=values.length;
 if(!numbers.length)return `<div class="noSeries">${W.loading?'正在加载记录…':W.filters.kind==='latest'?'暂无可比的两次采集':`暂无可比的${chartFields[k]}记录`}<small>${W.loading?'':W.filters.kind==='latest'?'在「数据采集」查看各批次':'缺采不按 0 计算'}</small></div>`;
 const min=Math.min(0,...numbers),max=Math.max(0,...numbers);
 const unit=k===1?.0001:1;
 const raw=Math.max((max-min)/3,unit),p=10**Math.floor(Math.log10(raw)),step=[1,1.5,2,2.5,3,4,5,6,8,10].map(x=>x*p).find(x=>x+1e-11>=raw&&(k===1||x%1===0))||10*p;
 const top=max===0&&min<0?0:Math.max(max?step:0,step*Math.ceil(max/step)),bottom=step*Math.floor(min/step);
 const high=top===bottom?step:top;
 const x=i=>((i+.5)*100/n),y=v=>(high-v)/(high-bottom)*100,base=y(0);
 const axisTicks=Array.from(new Set([high,bottom,...Array.from({length:Math.ceil((high-bottom)/step)},(_,i)=>bottom+i*step).filter(z=>z>bottom&&z<high-step*.01)])).sort((a,b)=>b-a);
 const rows=axisTicks.map(v=>`<div class="gridLine${Math.abs(v)<1e-10?' baseline':''}" style="top:${y(v)}%"><span>${axis(v,k)}</span></div>`).join('');
 const acrossYears=W.trend[from].day.slice(0,4)!==W.trend[to-1].day.slice(0,4);
 const width=trendChartWidth(expanded),{ticks,slots,text}=trendLabels(values,width,k,acrossYears);
 const marks=values.map((v,i)=>{
    const r=W.trend[i+from],t=r.ref?'#'+r.ref:r.day.slice(acrossYears?2:5).replaceAll('-','/');
    const tick=ticks.has(i)?`<span class="dateLabel" style="left:clamp(${acrossYears?22:13}px,${x(i)}%,calc(100% - ${acrossYears?19:10}px))">${esc(t)}</span>`:'';
    const label=[r.day,...(k===1?[0,1,2]:[0,2]).map(a=>chartFields[a]+' '+pointValue(r,a))].join('，');
    const button=`<button data-w="point:${i+from}:${k}" data-pos="${i+from}" aria-label="${esc(label)}" class="dayHit" style="left:${100*i/n}%;width:${100/n}%"></button>`;
    if(!Number.isFinite(v))return tick+button;
    const slot=slots.get(i),showDot=slot||width/n>=12||!Number.isFinite(values[i-1])||!Number.isFinite(values[i+1]);
    const shape=k===0?`<i class="dailyBar ${v<0?'minus':''} ${v===0?'flat':''}" style="left:${x(i)}%;top:${Math.min(base,y(v))}%;height:${Math.abs(y(v)-base)}%;width:${(width/n>20?40:62)/n}%"></i>`:
      showDot?`<i class="dailyDot" style="left:${x(i)}%;top:${y(v)}%"></i>`:'';
    if(!slot)return tick+button+shape;
    const below=k===0?v<0:(y(v)<78&&v<values[i-1]&&v<values[i+1]);
    const value='<b aria-hidden="true" class="pointLabel '+(below?'under':'over')+'" style="left:calc('+x(i)+'% + '+slot.shift.toFixed(2)+'px);top:'+y(v)+'%">'+text(v)+'</b>';
    return tick+button+shape+value;
 }).join('');
 const segments=[];
 if(k!==0)for(let i=0;i<n;i++){
   if(values[i]==null)continue;
   const start=i;let line=`M ${x(i)} ${y(values[i])}`;
   while(i+1<n&&values[i+1]!=null){i++;line+=` L ${x(i)} ${y(values[i])}`}
   if(i===start){
    segments.push(`<path d="M${x(i)} ${base}V${y(values[i])}" stroke="currentColor" stroke-opacity=".36" stroke-width="2" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>`);
   }else{
    segments.push(`<path fill="url(#shade${k}${+expanded})" d="${line} L ${x(i)} ${base} L ${x(start)} ${base} Z"/><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" vector-effect="non-scaling-stroke" d="${line}"/>`);
   }
 }
 const path=segments.length?`<svg aria-hidden="true" class="lineChart" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="shade${k}${+expanded}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".20"/><stop offset="1" stop-color="currentColor" stop-opacity=".025"/></linearGradient></defs>${segments.join('')}</svg>`:'';
 return `<div class="plot plot${k}" role="group" aria-label="${chartFields[k]}趋势，单位${chartUnits[k]}">${rows}${path}${marks}</div>`;
}
function trendPanel(k){
 return `<div class="sect"><i class="curveIcon">${I(k?"trend":"chart",17)}</i><h3>${chartFields[k]}趋势</h3><div class="fill"></div>${wbtn('metric:'+k,I('expand',15),'minor',W.loading,`放大${chartFields[k]}趋势`)}</div>`+
 `<div class="trendWindow" data-metric="${k}">${trendView(k)}</div>`+scrubber(k);
}
function chartDetails(k,highlight=-1){
 if(!W.report)return;
 const latest=W.report.kind==='latest';
 const head=latest?'采集批次':'日期';
 const list=W.trend.map((r,i)=>`<tr${highlight===i?' class="focusRow"':''}><td>${latest?esc(r.day):wbtn('reviewDay:'+i,esc(r.day)+' ›','minor')}</td>${latest?'':'<td>'+esc(r.clock)+(r.observed_accounts?' · 实采还原':r.approx_accounts||r.approx_posts?' · 非准点':'')+'</td>'}${[0,1,2].map(j=>`<td${k===j?' class="focusMetric"':''}>${pointValue(r,j)}${j===0&&r.initial_accounts?'<small>含新进 '+sign(r.initial_growth)+'</small>':''}</td>`).join('')}</tr>`).reverse().join('');
 popup('trends',chartFields[k]+'趋势',`<div class="detailPlot"><div class="trendWindow" data-metric="${k}">${trendSVG(k,true,...trendBounds())}</div>${scrubber(k)}</div>`+
 `<div class="sub">${latest?'与上一次实采比较，补采只计入所属批次。':'总净涨粉含新进账号贡献，涨粉率只看两端可比账号。点日期查看对应档期的榜单。按原流程 08:00 或 09:30 结算，非准点表示含当日其他时段实采。早期无完整结算时按两天实采还原。缺采、异常归零及冲突不补零。'}</div>`+
 (list?`<div class="detailTable"><table><thead><tr><th>${head}</th>${latest?'':'<th>结算时点</th>'}<th>总净涨粉</th><th>涨粉率</th><th>新增播放</th></tr></thead><tbody>${list}</tbody></table></div>`:''));
 showTrend(trendEnd,true);
 $('panel').querySelector('.focusRow')?.scrollIntoView({block:'nearest'});
}
function traceDay(e){
 const hit=e.target.closest('.dayHit'),area=e.target.closest('.visuals,.detailPlot');
 if(!area)return;
 area.querySelectorAll('.traceOn').forEach(x=>x.classList.remove('traceOn'));
 let pop=area.querySelector('.trendTip');
 if(!hit||e.type==='focusout'||e.type==='pointerout'){pop?.remove();return}
 const i=Number(hit.dataset.pos),r=W.trend[i];if(!r)return;
 area.querySelectorAll(`[data-pos="${i}"]`).forEach(x=>x.classList.add('traceOn'));
 if(!pop){pop=document.createElement('div');pop.className='trendTip';area.appendChild(pop)}
 pop.innerHTML=`<strong>${esc(r.day)} ${esc(r.clock||'')}</strong>`+(area.querySelector('.plot1')?[0,1,2]:[0,2]).map(k=>`<div><i class="p${k}"></i>${chartFields[k]}<b>${pointValue(r,k)}</b></div>`).join('')+(r.initial_accounts?'<small>'+esc(bzFanBreakdown(r))+'</small>':'');
 const a=area.getBoundingClientRect(),rect=hit.getBoundingClientRect(),right=rect.right+10-a.left;
 pop.style.top=Math.max(0,rect.top-a.top-8)+'px';
 pop.style.left=Math.max(0,right+pop.offsetWidth<a.width?right:rect.left-a.left-pop.offsetWidth-10)+'px';
}
for(const n of ['pointerover','pointerout','focusin','focusout'])document.addEventListener(n,traceDay);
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
 <section class="card ranks" id="ranks">${ranking()}</section><section class="card ranks" id="workRanks">${workRanking()}</section><section class="card ranks" id="accountPlays">${ranking(2)}</section><div class="sourceBar"><span>${v.source?(v.feed?.mode==='team'?'已登记账号 · 团队采集同步':v.feed?.mode==='live'?'已登记账号 · 本机采集库直连':'已登记账号 · 历史副本与PathPony采集'):'PathPony采集'} · ${v.version.slice(-8)} ${g.approx_accounts||g.approx_posts?' · 含非准点实采':''}${g.observed_accounts?' · 含实采还原':''}${g.rejected_zero?' · 已拦截 '+g.rejected_zero+' 个账号归零':''}</span>${v.kind!=='latest'?wbtn('bzExcel','完整 Excel','minor'):''}${wbtn('export',I('download',15)+'导出明细','minor')}</div>`;
 if(f.platform==='youtube')void showOfficial(f.aid||0);
 if(!g.historical_accounts||(!bzCounted(g)&&!g.comparable_posts)){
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
 try{const rows=await workAPI('trend',{...browseFilter(f),accountNet:true});if(nowPage('board',n)){W.trend=rows;trendEnd=rows.length;trendLimit=f.frozen?0:Number(f.span)||0}}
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
// Both tutorial entry points open the same role-aware, local guide. Tasks contain
// only navigation targets. Creating jobs and submitting forms stay with the user.
function tutorialTasks(){
 const tasks=[],detail=!W.me.summaryOnly,owner=boss(),admin=owner&&W.me.collector,primary=owner&&W.me.user.id===1;
 const add=(group,icon,title,path,steps,note,page,spot='',tab='',sample='')=>tasks.push({group,icon,title,path,steps,note,page,spot,tab,sample});
 if(!detail)add('看数据','board','查看团队汇总','数据看板 / 团队汇总',[
 '按日、周或月切换，核对标题下的起止时间。','对照净涨粉、新增播放和发布作品，先看变化，再看团队规模。','遇到空项，记下周期和指标，联系管理人员核对采集。'
 ],'当前只开放团队汇总。横线表示缺少有效记录，账号与作品明细需要另外授权。','board','.sdGrid');
 if(detail){
 add('看数据','board','从看板读懂一天','数据看板 / 日、周、月 / 筛选',[
 '先看标题下的起止时间。按北京时间 08:00 结算，周三切周，每月最后一个周三切月。','选平台，点「筛选」限定负责人、账号或截止日。回到全部范围时记得清除这些条件。','先看总净涨粉和本期新增播放，再看下方的粉丝、作品和发布量。点主卡查看构成与缺项。'
 ],'总净涨粉包含新进账号贡献，涨粉率只用两端可比账号计算。筛选只改变你本机看到的范围。','board','#platformTabs');
 add('看数据','trend','把趋势拉回往期','数据看板 / 趋势时间范围 / 双趋势图',[
 '日、周、月默认展示截至所选结算日的全部历史。指向任一点，同时查看涨粉和播放。','点「近 8 天」放大日趋势，拖动图底选区或按住 Shift 滚轮回看。点「全部」恢复全景。','点图右上角放大，按日期查明细。周、月也可以在顶部选「档期内逐日」。'
 ],'看趋势时，底部选区只移动图表。要让榜单和指标一起切期，请在明细里点日期或调整看板截止日。','board','#curve');
 add('看数据','medal','查账号和作品排名','数据看板 / 账号涨粉榜 / 作品播放榜',[
 '向下找到账号涨粉榜、作品播放榜和账号播放榜。用榜头左右箭头切期，上下滚动查看更多名次。','点账号榜表头「总净涨粉」旁的日期，查看近 7 天或自选范围。小图虚线为零，末端圆点标出最近有效值。','切换作品榜的新增、累计和本期新作视角。点名称去主页或原作，点行尾箭头查记录。'
 ],'小图的日期只作用于该列。缺测会断线，零增长才会贴着零线。榜单的局部筛选也要单独检查。','board','#ranks');
 add('看数据','help','解释缺采与播放待核','数据看板 / 总净涨粉、作品新增播放 / 数据校对',[
 '点总净涨粉卡，在未计入列表按原因找账号。点主页链接确认账号状态，再看期初和期末证据。','点播放卡查看待核作品。先分清发布时间缺失、播放回退和缺少有效快照。','新作用期末有效播放，往期只算期末前 30 天内发布作品的区间增量。用两项明细核对本期新增播放。'
 ],'粉丝字段为空、没有新作、播放为零是不同情况。只有有效的两端记录才能证明往期作品没有增长。','board','#tiles');
 add('看数据','chart','比较负责人和内容表现','经营分析 / 负责人 / 环比与对比',[
 '用「筛选」统一平台和时间，再在「负责人」看总量、参与账号和单账号表现。','切到「作品与爆款」「题材标签」或「平台」，用「指标说明」核对样本和分母。','到「环比与对比」选另一个档期。需要交付时检查范围，再点「完整 Excel」。'
 ],'比较时先看样本覆盖和账号数量。新增播放只计算所选期内的贡献，累计播放还包括更早的播放。','biz','.bzTabs','bzTab:owners');
 add('看数据','table','把问题变成跟进任务','经营分析 / 数据健康 / 行动跟进',[
 '打开「数据健康」，按异常类型看涉及的账号和作品。','切到「行动跟进」，选一条建议点「加入跟进」。','回到相同范围核对后续表现，再点「标记已复盘」。'
 ],'任务保存在本人工作区。加入跟进不会替你发布内容。','biz','#bzBody','bzTab:health');
 add('看数据','users','按负责人找账号','账号管理 / 全部负责人 / 全部登记',[
 '先选平台，再按负责人筛选，也可直接搜名称或平台账号。','在「全部登记」下拉菜单切换「纳入看板」「待核对」或「已归档」。',owner?'仅改名可在「资料」中更新主页，采集时核对平台 ID。换新号应归档旧号，再单独登记。':'找不到时先清除筛选，再请所有者核对登记状态和你的可见范围。'
 ],'点「资料」可查看团队登记。登录信息需逐项点「查看」，30 秒后自动隐藏。数据看板的访问范围单独设置。','people','#personOwner');
 add('找选题','globe','核对 72 小时热词','数据看板 / 近期热词 / 全部热词',[
 '从看板顶部打开「全部热词」，选择要看的平台。','对照原文和中文，核对榜单时间与采集时间。','记录关键词、平台和日期，结合账号题材筛选选题。'
 ],'四个平台的榜单来源不同。待同步或缺榜时，先核对来源时间，别把旧榜当作今天的排行。','board','#keywordStrip');
 }
 if(canTD()){
 add('看数据','file','读日报、周报和月报','每日分析 / 关联负责人 / 往期报表',[
 '选日报、周报或月报，用日期旁箭头翻到要复盘的一期。','点「关联负责人」，按登记表中的姓名匹配个人账号。先核对匹配数量，再看个人表现。','对照涨粉和播放变化、贡献账号、作品与采集异常，挑一条建议跟进。'
 ],'关联姓名不能增加查看权限。历史报表有生成时间和版本，补采后的看板可能已经更新。','analysis','#editions');
 add('找选题','spark','从热门作品找同类素材','选题雷达 / 热门作品 / 找同类素材',[
 '先从「讨论热度」或「上升词」找方向，点关联作品数查看样本依据。','到「热门作品」按平台、题材或地区筛选，点「详情」核对播放、授权与使用次数。','在「找同类素材」先做本地筛选。找到合适的作品，打开详情点「收藏到素材库」。'
 ],'热度来自可见样本。管理员启用后，联网抖音搜索会计费，关键词和候选记录可能对团队可见。','radar','.rdTabs','rdTab:posts');
 add('找选题','history','追踪对标账号','选题雷达 / 对标监测',[
 '查看近期提醒，关注新作破万或新增万播的作品。','在对标作品中点「详情」，核对来源、发布时间和最近观察时间。',admin?'要添加账号，填写公开账号名、平台、题材与地区。先核实定时监测设置和费用。':'需要增加对标账号时，将公开主页和选题理由交给采集机管理员。'
 ],'对标作品用于观察，不能算作团队自有账号的业绩。','radar','.rdTabs','rdTab:watch');
 add('做视频','folder','收藏、查重并转入视频工具','素材库 / 新增素材 / 转入视频工具',[
 '添加公开作品链接或本机视频，填写题材、负责人、目标账号和授权依据。','先查「有相似素材」及历史转入次数，确认可用范围再勾选授权，点「保存素材」。','本人素材点「转入视频工具」。共享条目先「另存为我的」，核对权限并关联可用视频。'
 ],'共享资料不包含本机视频文件。外部链接是否能直接转入取决于来源，必要时选已授权的本地文件。','materials','#crFilter');
 add('做视频','magic','用 视频工具 快速做成片','视频轻微优化 / 导出设置 / 一键处理',[
 '在「新建任务」和「一键全流程」之间点「导出设置」，选择本人可写的文件夹。','在「一键处理」选择本地视频或粘贴已授权的链接，核对素材后启动「一键全流程」。','按进度检查画面优化、视频理解和文案。完成后预览成片，从输出目录取文件，或转入精细化制作。'
 ],'改导出位置只影响后续任务。一键全流程会将视频或关键帧发给配置的个人模型，可能产生费用。','td','[data-w="crOutput"]','td:quick');
 add('做视频','copy','分步处理、改文案与译文','视频轻微优化 / 素材与批量 / 画面设置',[
 '用「素材与批量」选片，到「画面设置」确认输出目录和处理方式，再手动开始。','需要文案时使用「文案与标签」。一键处理页可查看英文和译文，默认译文为粤语。','在推荐文案区切换语言或点「换一条」，核对人名和事实。可从「处理记录」找回任务。'
 ],'只想在本机处理时完成优化即可。调用视频理解、文案或翻译前，核对模型配置与素材授权。','td','#tdRoutes','td:src');
 add('做视频','clap','剪镜头并审片','精细化制作 / 新建项目 / 合成成片',[
 '从 视频工具 成品转入，或点「新建项目」导入视频。','播放至需要的位置，点「按当前帧拆分」。调整起止、顺序和静音，先预览再「保存修改」。','点「合成成片」，完成后点「审片」。检查画面、声音及字幕，再下载确认过的版本。'
 ],'修改后要重新合成并核对版本。离开项目或打开其他工具前，先保存正在编辑的内容。','studio','[data-w="st_new"]');
 add('做视频','panel','用画布编排分镜','精细化制作 / 人物与动作画布 / 新建画布',[
 '新建或打开画布，分别准备人物、场景等参考素材。','从参考素材连向分镜，在分镜里填写动作、构图和时长，再从分镜连向成片。','核对底部「分镜顺序」，点「保存」。需要交付分镜单时，在「导出」里选「保存并导出分镜单」。'
 ],'只导出接入成片的分镜。分镜单用于交接方案，参考文件保留在本机。','studio','[data-w="crNodes"]');
 add('做视频','video','给人物做动作迁移','精细化制作 / 动作迁移 / 三组分镜',[
 '新画布默认勾选授权，请先核实素材使用范围。用「批量选视频」分配最多 3 段动作，再点「统一人物图」。也可从「最近素材」挑选或逐组拖入。','默认取前 5 秒。「更多设置」可改分镜、时段和音轨。本机裁剪用「准备素材」，可看片段或导入成片。','可直接点「单组生成」或「生成选中组」，自动裁剪后弹出上传和计费确认。生成后同步对比，写入分镜或转入剪辑。'
 ],'RunningHub 在线生成需上传并按 Token 收费，片段 4 至 15 秒，目标 720p。未配服务端密钥时仅在专用输入框填写。','studio','#moConsent','crMotion');
 add('用小马','edit','粘贴截图，整理成 Excel','小马分析助手 / 图片 / 做表格',[
 '在右侧小马会话点图片按钮，或直接在输入框粘贴截图。最多放 3 张，检查缩略图并移除无关图片。','点「做表格」，写清列名和单位，也可以只提供文字。例如“按日期、账号、播放量分列，缺失值留空”。','发送后核对预览中的名称、日期、小数和空值，确认后下载 Excel。普通回复里的表格也支持下载。'
 ],'图片会发送至已配置的识图模型。请先遮盖敏感信息。模型可能读错数字，请对照原图核验。','assistant','#ask','','把截图整理成 Excel，按日期、账号、平台、播放量、粉丝数分列。看不清的单元格留空，在备注列标记待核。');
 add('用小马','edit','让小马写短视频脚本','小马助手 / 新对话 / 分镜脚本',[
 '说明平台、观众、时长和想让观众做什么，再补充能拍到的场景和不能说的内容。','要求小马写出开场、分镜时间、画面、口播与字幕。可把下方示例带入输入框，改好再发送。','通读一遍，核对时长、事实和素材授权。让小马只重写不满意的镜头。'
 ],'示例只填入空白输入框，不会自动发送。已有草稿会保留。','assistant','#ask','','给新手咖啡爱好者写一条 20 秒竖屏短视频脚本，主题是冰咖啡不变淡。用家里能拍的材料，开头 2 秒展示反差。按秒列出画面、口播、字幕，结尾邀请观众分享做法。');
 if(detail)add('用小马','bulb','向小马追问数据依据','数据看板 / 小马助手 / 历史会话',[
 '先选好平台、周期和负责人。点悬浮小马唤回助手，新问题可以另开对话。','提问时写清楚指标、对比范围和希望的输出。查看回复里的引用，回到看板核实。','点「历史会话」找回讨论，在「个人偏好」保存希望小马记住的表达方式。'
 ],'发送时会将问题和当前范围的摘要、部分明细交给所选模型。不要在问题里粘贴密钥。','board','#ask','assistant','按当前看板给我列出总净涨粉贡献最大的三个账号，拆开存量和新进贡献，说明缺采会怎样影响判断。');
 add('用小马','set','连接个人模型','偏好设置 / 模型服务 / 默认模型 ID',[
 '从「模型服务」选择服务商或自定义接口，核对地址和协议。远程服务需要个人 API Key。','点击「获取模型列表」选择默认模型，或直接填写模型 ID。只用文字时填这一个模型就够了。','看图或分析视频时，展开「按功能选模型」指定视觉模型。点击「保存并启用」，验证通过后生效。'
 ],'验证和后续调用可能计费。密钥只填入专用设置，避免放进会话、反馈或截图。','settings','#myAI');
 }
 if(primary&&!admin)add('团队协作','sync','申请加入团队','偏好设置 / 团队数据同步 / 申请加入团队',[
 '选择团队并填写真实姓名，核对自动读取的计算机名。','点「申请加入团队」，把设备编号交给管理员核对。','获批后等待自动同步。到「数据采集」核对最近同步时间，再回看板查看。'
 ],'申请会把姓名和计算机名加密发送给团队管理员。离线时显示的是上次同步的副本。','settings','#netJoin');
 if(canTD()&&!admin)add('团队协作','sync','数据未更新怎么办','数据采集 / 团队同步 / 四平台采集',[
 '在「数据采集」核对最近同步时间、网络状态和热词来源时间。','如果还未加入团队，请本机所有者在「偏好设置」申请，等待采集机授权。','联网后刷新页面。仍没有新数据时，将所选日期、平台和最近同步时间交给管理员。'
 ],'成员端由采集机统一更新，日常查看数据无需自行配置 TikHub 或重复采集。','capture','#teamNet');
 if(primary&&admin)add('团队协作','shield','核对团队设备申请','数据采集 / 团队同步 / 设备授权',[
 '在采集机打开「数据采集」，找到团队同步状态和「设备授权」。','逐一核实申请人、计算机名和设备编号，确认无误后再审批。','请对方联网检查最近同步时间和可见范围。设备变动时复查授权列表。'
 ],'设备授权与本机成员权限分开管理。撤销可阻止后续同步，已下载的历史副本仍可能留在设备上。','capture','#teamNet');
 if(admin){
 add('团队协作','db','查回执并定向补采','数据采集 / PathPony采集记录 / 查看回执',[
 '先看采集计划和执行记录，确认同一批任务是否仍在运行。','打开对应批次的「查看回执」，展开原因与轮次，核对采样时间、粉丝和作品有效数。','仍有失败或缺项时，使用可用的「只补采缺项」，核对范围后再确认。完成后回看回执。'
 ],'TikHub 请求可能计费。补采保留真实采样时间，不会把旧时点的数据凭空补齐。','capture','#beginCapture');
 add('团队协作','table','核对调用和账单','选题雷达 / 用量与费用',[
 '选择天数，按调用量、耗时或未成功次数排序。','展开请求明细，核对来源和平台账单。未定价的请求单独检查。','需要变更监测或重抓时，在「采集与费用设置」核对具体项目。'
 ],'失败请求也可能计入调用量。已核对费用覆盖对应估算，不能重复加总。','radar','.rdTabs','rdTab:cost');
 }
 if(owner){
 add('团队协作','users','分配本机成员权限','成员管理 / 新增成员 / 系统管理',[
 '先在「管理所有者」设置密码并妥善保管，再点「新增成员」。','选择运营或只读角色。到「系统管理 → 查看权限」设置可见范围。','请成员使用自己的身份登录，核对能查看的账号和可用工具。'
 ],'本机登录权限不代替团队设备授权。填写负责人姓名也不会自动授予访问权。','members','[data-w="member:0"]');
 add('团队协作','shield','检查故障与备份','系统管理 / 运行状态 / 备份恢复',[
 '在「运行状态」核对有效采集、团队同步和本机备份的时间。','到「备份恢复」选择恢复点，点「校验与预览」检查范围、日期与记录数量。','必要时在「操作日志」追查变动，在「版本管理」核对成员端与采集机版本。'
 ],'恢复可能覆盖现有记录。先保留当前副本，再核实恢复点和影响范围。','systemdesk','#sdBody','sdTab:health');
 add('团队协作','calendar','核对结算与目标','经营分析 / 结算与修订 / 目标',[
 '先在看板确认结算期、可见账号和缺项，再查「结算与修订」中的历史版本。','核对实际采样和证据，需要更正时记录变更依据。','在「目标」选择范围和指标，按已确认的运营目标填入数值。没有目标就留空。'
 ],'已冻结报表保留当时的计算结果。复盘时先看版本，避免混用实时修订后的数字。','biz','.bzTabs','bzTab:history');
 }
 add('团队协作','bulb','匿名提建议并看进度','吐槽建议 / 匿名提交 / 反馈记录',[
 '写明在哪个页面、做了什么、遇到什么情况，以及希望怎样改进。','检查内容后点「匿名提交」。记下提交时间，方便回查。','在「反馈记录」按未处理、正处理或已处理筛选。待投递时先检查连接，再刷新。'
 ],'本机成员能看到内容和提交时间。不要填写姓名、账号、密钥或敏感业务信息。','feedback','#sdText');
 add('团队协作','spark','调整背景与透明度','左侧导航 / 四季风景 / 返回工作台',[
 '点左侧「四季风景」，在初见四季和环球四季之间选择。','选择自动轮播或单独预览场景，按需要切换动静效果。','调整「看板透明度」，点「返回工作台」检查文字对比度。'
 ],'自动轮播每季 15 分钟。新加坡时间 12 点和 13 点分别进入干饭与午睡场景，14 点恢复。','landscape','#landscape');
 return tasks
}
function tour(open){
 const host=$('guide');
 if(open<0){host.querySelector('dialog[open]')?.close();host.hidden=true;W.tour=-1;return}
 if(!W.me?.user||W.tour>=0||$('panel')?.open)return;
 const tasks=tutorialTasks(),groups=['全部',...new Set(tasks.map(t=>t.group))];
 const role=W.me.collector?'采集机管理员':({owner:'本机所有者',staff:'运营成员',reader:'只读成员'})[W.me.user.role];
 const fromChat=document.activeElement?.closest('#assistant');
 let current=tasks.find(t=>t.page===(fromChat?'assistant':W.page))||tasks[0];
 let category='全部',visible=tasks,busy=false;
 host.innerHTML=`<dialog id="tourBook" aria-labelledby="tourHeading">
 <header><i>${I('help',23)}</i><h2 id="tourHeading">新手教程</h2><span>${role}${W.me.summaryOnly?' · 仅团队汇总':''}</span>
 <button type="button" id="tourExit" aria-label="关闭教程" title="关闭教程 (Esc)">${I('close',20)}</button></header>
 <div class="tourTools"><label>${I('search',19)}<input id="tourSearch" type="search" autofocus autocomplete="off" placeholder="搜任务、页面或关键词" aria-label="搜索教程"></label>
 <div id="tourGroups" role="group" aria-label="按任务筛选">${groups.map((x,i)=>`<button type="button" data-group="${i}">${x}</button>`).join('')}</div></div>
 <div class="tourSplit"><section class="tourIndex"><small aria-live="polite" id="tourTotal"></small>
 <div id="tourList" role="navigation" aria-label="教程目录"></div></section>
 <section class="tourRead"><div id="tourInfo"></div><footer><span id="tourPosition"></span>
 <button type="button" id="tourPrev" aria-label="上一项" title="上一项">${I('back',16)}</button>
 <button type="button" id="tourNext" aria-label="下一项" title="下一项">${I('chev',16)}</button>
 <button type="button" id="tourGo"></button></footer><div id="tourMsg" role="status"></div></section></div></dialog>`;
 const book=$('tourBook'),search=$('tourSearch'),list=$('tourList'),info=$('tourInfo'),go=$('tourGo');
 const close=()=>{if(host.contains(book))tour(-1)};
 function show(task,focus=false){
  current=task;
  W.tour=Math.max(0,tasks.indexOf(task));
  const at=visible.indexOf(task);
  $('tourMsg').textContent='';
  $('tourPosition').textContent=task?(at+1)+' / '+visible.length:'';
  $('tourPrev').disabled=!task||at===0;$('tourNext').disabled=!task||at===visible.length-1;
  list.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-current',String(i===at)));
  const active=list.children[at];
  if(active){active.scrollIntoView({block:'nearest'});if(focus)active.focus({preventScroll:true})}
  go.hidden=!task;
  if(!task){
   info.innerHTML='<div class="tourEmpty">'+I('search',28)+'<h3>没有匹配的教程</h3><p>试试更短的词，或切换分类。这里只列出当前角色可用的功能。</p><button id="tourClear" type="button">查看全部教程</button></div>';
   return
  }
  const path=task.path.split(' / ');
  info.innerHTML=`<div class="tourTrail">${path.map(esc).join(I('chev',13))}</div><h3>${esc(task.title)}</h3>
  <ol>${task.steps.map(s=>'<li>'+esc(s)+'</li>').join('')}</ol>
  ${task.sample?'<div class="tourExample"><b>试着这样问</b><p>'+esc(task.sample)+'</p></div>':''}
  <aside>${I('bulb',18)}<p>${esc(task.note)}</p></aside>`;
  info.scrollTop=0;
  go.innerHTML=(task.sample?'带示例去小马':task.tab==='crMotion'?'前往动作迁移':'前往'+esc(task.page==='landscape'?'四季风景':path[0]))+I('arrow',16);
 }
 function filter(preferred){
  const words=search.value.toLowerCase().trim().split(/[\s，、]+/).filter(Boolean);
  visible=tasks.filter(t=>{
   if(category!=='全部'&&category!==t.group)return false;
   const body=[t.title,t.path,t.group,...t.steps,t.note,t.sample].join(' ').toLowerCase();
   return words.every(w=>body.includes(w)||(/^[\u4e00-\u9fff]{3,10}$/.test(w)&&[...w].every(ch=>body.includes(ch))))
  });
  $('tourGroups').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(category===groups[i])));
  $('tourTotal').textContent=(words.length?'匹配结果':'任务目录')+'  ·  '+visible.length;
  list.innerHTML=visible.map((t,i)=>`<button type="button" data-lesson="${i}">${I(t.icon,17)}<span>${esc(t.title)}</span>${I('chev',14)}</button>`).join('');
  show(visible.includes(preferred)?preferred:visible[0])
 }
 async function jump(task){
  if(!task||busy)return;
  const msg=$('tourMsg');
  if(ui.submitting){msg.textContent='正在导入，请完成当前操作后再跳转。';return}
  if(!tutorialTasks().some(v=>v.title===task.title)){msg.textContent='可见范围已变化，请重新打开教程。';return}
  if(task.page==='landscape'){close();$('landscape')?.click();return}
  if(task.page==='settings'){close();ui.back=false;await setup();document.querySelector(task.spot)?.scrollIntoView({block:'nearest'});return}
  const assistant=task.page==='assistant'||task.tab==='assistant',motion=task.tab==='crMotion';
  if(motion&&W.dirty){msg.textContent='请先保存当前项目，再进入动作迁移。';return}
  if(motion&&(window.arkBusy()||document.querySelector('#moRoom[aria-busy="true"],[data-w="st_render"]:disabled')||$('cbStatus')?.textContent==='处理中…')){
   msg.textContent='当前任务还在进行，请完成后再打开动作迁移。';return
  }
  if(W.page==='studio'&&task.page==='studio'&&!document.querySelector(task.spot)&&W.dirty){
   msg.textContent='请先保存当前项目，再从制作项目列表进入。';return
  }
  busy=true;go.disabled=true;book.setAttribute('aria-busy','true');msg.textContent='正在打开…';
  try{
   if(task.page!=='assistant'&&(W.page!==task.page||task.page==='studio'&&!document.querySelector(task.spot))){
    await gotoPage(task.page);
    if(!book.open)return;
    if(W.page!==task.page){msg.textContent='已留在当前页面，编辑内容保留。';return}
   }
   if(motion){
    // Reuse the pairing view without replacing current slots or confirming consent.
    if(!$('moRoom'))await onWork('crMotion');
    else if(!$('moRoom').querySelector('.moGrid'))$('moRoom').querySelector('[data-mo="groups"]')?.click();
    if(!$('moRoom')){msg.textContent='请先保存当前项目，再从精细化制作打开动作迁移。';return}
   }else if(!assistant&&task.tab){
    const target=document.querySelector('[data-w="'+task.tab+'"]');
    if(target&&!target.disabled)await onWork(task.tab)
   }
   if(!book.open)return;
   close();
   if(assistant){
    displayAI(true);
    const input=$('ask'),c=talk();
    if(c.ready&&!c.busy&&!input.value&&!c.draft){
     input.value=task.sample;c.draft=task.sample;input.dispatchEvent(new Event('input',{bubbles:true}))
    }else flash(c.ready?'已保留原会话和草稿。':'正在恢复会话，请稍后再试。')
   }
   const spot=document.querySelector(task.spot);
   if(spot?.getClientRects().length){
    spot.scrollIntoView({block:'nearest',inline:'nearest'});
    if(spot.matches('button,input,textarea,select'))spot.focus({preventScroll:true});
    spot.classList.add('tourTarget');setTimeout(()=>spot.classList.remove('tourTarget'),2400)
   }
  }finally{busy=false;go.disabled=false;book.removeAttribute('aria-busy')}
 }
 search.oninput=()=>{if(search.value.trim())category='全部';filter()};
 book.oncancel=e=>{e.preventDefault();close()};
 book.onkeydown=e=>{
  e.stopPropagation();
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();close();return}
  if(busy||!visible.length)return;
  if(e.target===search&&e.key==='Enter'){e.preventDefault();show(current,true);return}
  if((e.target===search||list.contains(e.target))&&['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault();
   const i=visible.indexOf(current)+(e.key==='ArrowDown'?1:-1);
   show(visible[Math.min(visible.length-1,Math.max(0,i))],e.target!==search)
  }
 };
 book.onclick=e=>{
  const b=e.target.closest('button');
  if(!b||b.disabled)return;
  if(b.id==='tourExit'){close();return}
  if(busy)return;
  if(b.id==='tourClear'||b.dataset.group!=null){
   category=groups[Number(b.dataset.group||0)];search.value='';filter();
   if(b.id==='tourClear')search.focus()
  }else if(b.dataset.lesson!=null)show(visible[+b.dataset.lesson]);
  else if(b.id==='tourPrev'||b.id==='tourNext')show(visible[visible.indexOf(current)+(b.id==='tourNext'?1:-1)]);
  else if(b===go)jump(current).catch(err=>{if(book.open)$('tourMsg').textContent=err.message;else flash(err.message)})
 };
 host.hidden=false;book.showModal();filter(current);search.focus()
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
 case 'settings':ui.back=false;if(W.page==='capture'&&W.me.collector&&!ui.download?.has_key)return openDownloadSettings();setup();break;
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



