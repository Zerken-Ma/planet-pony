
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
 <div class="arkTeam"><span>PathPony</span><small title="产品持续迭代中，不定期发布功能更新与问题修复。">寻径小马 · 2.3.0</small></div><div class="railTitle">运营</div>${row('board','board','数据看板')}${!W.me.summaryOnly?row('biz','chart','经营分析'):''}${canTD()?row('capture','db','数据采集')+row('analysis','trend','每日分析')+row('lab','chart','A/B 实验室'):''}${row('people','users','账号管理')}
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



