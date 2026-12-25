 
'use strict';
const $=id=>document.getElementById(id),esc=safeHTML,token=document.querySelector('meta[name=api-token]').content;
const ui={live:[],past:[],focus:null,sessions:new Map(),files:[],source:'file',config:null,download:null,submitting:false,dialog:'',request:0,group:[],chat:new Map()};
const btn=(go,text,cls='btn light',disable=false)=>`<button data-go="${go}" class="${cls}" ${disable?'disabled':''}>${text}</button>`;
const send=async (path,data,method=data===undefined?'GET':'POST')=>{
 const headers={'X-Api-Token':token};
 if(data!==undefined) headers['Content-Type']=method==='PUT'?'application/octet-stream':'application/json';
 let r;
 try {r=await fetch('.'+path,{method,headers,cache:'no-store',body:method==='PUT'?data:JSON.stringify(data)});}
 catch{throw Error('无法连接PathPony，请检查本机启动窗口是否仍然打开。')}
 const v=await r.json().catch(()=>({}));
 if(!r.ok||(!v.ok&&!v.waiting)){
   if(r.status===403&&window.workspaceReady&&path!=='/api/work/init')void verifySession();
   const e=Error(r.status===403?(v.error||'登录已失效，请重新进入PathPony。'):v.error||'本次请求失败，请稍后再试。');
   e.status=r.status;throw e;
 }
 return v;
};
const terminal=f=>['failed','cancelled','done'].includes(f?.status);
const tasks=()=>[...ui.live,...ui.past.filter(p=>!ui.live.some(f=>f.id===p.id))];
const active=()=>tasks().find(x=>x.id===ui.focus);
const nameOf=f=>(f.path||f.out||'').split(/[\\/]/).pop().replace(/^\d{8}-\d{6}-[\da-f]{8}-/i,'')||f.error?.match(/第 \d+ 行/)?.[0]||'链接任务 '+f.id.slice(-5);
const labelOf=f=>({done:f.translation?.state==='failed'?'译文待重试':'处理完成',failed:f.out?'成品可用，文案失败':'处理失败',cancelled:'已取消',running:f.message,pending:'排队中'})[f.status]||'等待处理';
const promptSetup=()=>!ui.config?.providers?.[ui.config?.writer_provider]?.has_key;
function flash(s){
 if($('panel').open){$('problem').textContent=s;return}
 $('toast').textContent=s;$('toast').hidden=false;clearTimeout(ui.messageTimer);
 ui.messageTimer=setTimeout(()=>$('toast').hidden=true,3700);
}
function popup(kind,title,html){
 ui.dialog=kind;$('title').textContent=title;$('problem').textContent='';$('body').innerHTML=html;
 if(!$('panel').open)$('panel').showModal();$('panel').scrollTop=0;
}
function closePanel(){if(!ui.submitting&&!ui.aiBusy){$('panel').close();ui.dialog=''}}
function refreshBanner(error=''){
 const issue=error||ui.warning||(!ui.config?'正在读取本机设置…':promptSetup()?'可直接导入视频在本机优化。生成文案和使用小马需配置个人模型服务。':'');
 $('warning').hidden=!issue;
 $('warning').innerHTML=esc(issue)+(error?btn('refresh','重连','minor'):promptSetup()?btn('config','去设置 →','minor'):'');
 if(W.page!=='td'||tdSection()!=='quick')return;
 $('aiStatus').textContent=ui.config?.providers?.[ui.config.writer_provider]?.has_key?'视频与文案':'尚未配置连接';
}
function prepare(source='file',files=null){
 ui.source=source;
 if(files)ui.files=Array.from(files);
 const links=source==='links';
 popup('new','一键全流程',`<div class="sourceTabs">${btn('file','本地视频','btn '+(!links?'primary':'light'))}${btn('links','授权链接','btn '+(links?'primary':'light'))}</div>
 ${links?'<label>多平台授权分享链接<textarea id="links" placeholder="每行一条授权链接，最多 20 条"></textarea></label>':`<label>导入本地视频<input id="files" type="file" accept=".mp4,.mov,.m4v,.mkv,.avi,.webm" multiple></label><div id="chosen" class="mini"></div>`}
 <div class="sub">仅处理有权使用的素材。选择「一键全流程」时，${links?'链接先经 TikHub 下载。':''}视频在本机优化，视频或关键帧发到个人模型服务用于理解和文案。自动配粤语译文，支持随时换语言。</div>
 <div id="prereq"></div><div class="bar"><a href="./index.html">分步处理</a><div class="fill"></div>${links?'':btn('localOnly','仅本机优化','btn light')}${btn('start',I('magic')+'开始一键全流程','btn primary')}</div>`);
 if(links)$('links').value=ui.links||'';
 else chosen();
 const missing=!ui.config?.providers?.gemini?.has_key?'一键全流程需在偏好设置中选配视觉模型。':links&&!ui.download?.has_key?'使用链接前请先设置 TikHub 密钥。':'';
 if(missing){$('prereq').innerHTML=`<span class="warn">${missing} ${btn('setupThen','去设置','minor')}</span>`;$('panel').querySelector('[data-go=start]').disabled=true}
}
function chosen(){
 $('chosen').textContent=ui.files.length?ui.files.map(f=>`${f.name} · ${(f.size/1048576).toFixed(1)} MB`).join('　'):'支持 MP4、MOV、M4V、MKV、AVI 和 WebM，一次最多 20 个。';
}
async function submit(localOnly=false){
 if(ui.submitting)return;
 const links=ui.source==='links',items=links?$('links').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean):ui.files;
 if(!items.length||items.length>20)throw Error('请选择 1–20 个视频或输入 1–20 条链接。');
 if(!links&&items.some(f=>f.size>4294967296||!f.size||!/\.(mp4|mov|m4v|mkv|avi|webm)$/i.test(f.name)))throw Error('请选择非空视频，单个文件请控制在 4 GiB 以内。');
 ui.submitting=true;
 popup('progress','正在导入',`<p id="status">正在提交…</p><progress id="progress" max="${items.length}"></progress>`);
 const paths=[];
 try{
 if(!links){
    for(const file of items){
       $('status').textContent=`正在导入 ${paths.length+1} / ${items.length} · ${file.name}`;
       const res=await send('/api/upload?name='+encodeURIComponent(file.name),file,'PUT');
       paths.push(res.path);$('progress').value=paths.length;
    }
 }
 const r=await send('/api/autoflow',links?{share_urls:items}:{local_paths:paths,video_only:localOnly});
 ui.group=r.ids;if($('quickLink'))$('quickLink').value='';ui.focus=r.ids[0];ui.files=[];ui.links='';ui.submitting=false;closePanel();
 await refresh();flash(`已提交 ${r.ids.length} 个任务，历史任务可逐个查看。`);
 }catch(e){ui.submitting=false;prepare(ui.source);throw e}
}
function steps(f){
 const localOnly=f?.video_only;
 const names=[f&&!f.local?'下载视频':'导入视频','画面优化','视频理解','生成文案','成品'];
 const idx=!f?-1:f.translation||f.status==='done'?5:f.copy?3:f.out?2:f.path?1:0;
 const status=[f?.path?(f.local?'本地文件':'已下载'):'待导入',f?.out?(f.processing==='none'?'保留原片':'已处理'):'等待处理',f?.copy?.mode==='video'?'整段视频':f?.copy?.mode==='frames'?'关键帧':'等待结果',f?.translation?.state==='failed'?'译文待重试':f?.copy?'已生成':'等待生成',f?.out?'可下载':'待生成'];
 $('steps').innerHTML=names.map((n,i)=>{
   const skipped=localOnly&&(i===2||i===3);
   if(skipped)status[i]='已跳过';
   const completed=skipped?false:i===4?!!f?.out:i===3?!!f?.copy:i<idx;
   const current=i===idx&&!completed&&!skipped;
   const cls=completed?'past':current?(terminal(f)?'error':'active'):'';
   return `<div class="${cls}"><span class="disc">${completed?I('ok',16):i+1}</span><div><b>${n}</b><small>${esc(current?(terminal(f)?f.status==='cancelled'?'已取消':'未完成':f.stage==='translation'?'粤语翻译中':'处理中'):status[i])}</small></div></div>`;
 }).join('');
 const group=ui.live.filter(x=>ui.group.includes(x.id));
 $('batch').hidden=group.length<2;
 if(group.length>=2)$('batch').innerHTML=`<div class="bar">本批 ${group.length} 条　完成 ${group.filter(f=>f.status==='done').length}　失败 ${group.filter(f=>f.status==='failed').length}　已取消 ${group.filter(f=>f.status==='cancelled').length}${btn('history','逐条查看 →','minor')}</div>`;
}
function history(){
 const all=tasks();
 popup('history','历史任务',`<p class="sub">重开后保留最近 20 个有成品或文案的任务。成品文件保存在本机，移动文件会影响预览。</p>`+
  (all.map(f=>`<button class="historyItem" data-go="open:${esc(f.id)}"><b>${esc(nameOf(f))}${modelStamp(f)}</b><span>${esc(labelOf(f))}</span>${I('chev')}</button>`).join('')||`<p>还没有任务。</p>${btn('create','新建任务','btn primary')}`));
}
let previewKey='';
function preview(f,force=false){
 const key=JSON.stringify([f?.id,f?.out,f?.status,!!f?.path]);
 if(force||key!==previewKey){
   previewKey=key;
   $('preview').innerHTML=`<div class="sect"><h3>${f?.out?'成品预览':'视频素材'}</h3><div class="fill"></div>${f?.out?wbtn('td:dl','链接下载','minor'):''}<span class="mini" id="videoState"></span></div>`+
    (f?.out?`<div class="screen" id="screen"><video id="player" controls playsinline preload="metadata"></video></div>`:!f||terminal(f)?quickInputs():`<div class="drop"><span>${I('magic',34)}</span><b id="stage"></b><progress id="percent" max="100"></progress><small>可切到其他任务，处理会继续。</small></div>`)+
    (f?`<div><h4>${esc(nameOf(f))}</h4>${modelStamp(f)}<small id="info">${f.width?`${f.width} × ${f.height}　·　${f.duration} 秒`:''}</small></div>`:'')+
    (f?.error?`<div class="warn mini">${esc(f.error)}</div>`:'')+
    (f?.out?`<div id="downloadHolder" class="sub">正在读取文件…</div>`:'')+
    (f&&!terminal(f)?btn('cancel','取消当前任务'):'');
   if(f?.out)loadMedia(f,key);
 }
 $('videoState').textContent=f?labelOf(f):'等待导入';
 if($('stage')){$('stage').textContent=f.message;$('percent').value=f.pct}
}
async function loadMedia(f,key){
 try{
  const media=await send('/api/ark/media',{path:f.out});
  if(previewKey!==key||!$('player'))return;
  $('info').textContent+=`　·　${(media.bytes/1048576).toFixed(1)} MB`;
  $('player').onerror=()=>{if(key===previewKey)$('screen').innerHTML=`<button class="btn light" data-go="reloadMedia">预览失败，重新加载</button>`};
  $('player').src=media.url;
  $('downloadHolder').innerHTML=`<a class="btn primary" id="download" download href="${esc(media.url)}?download=1">${I('download')}下载成品</a>`;
 }catch(e){if(key===previewKey){$('screen').innerHTML=btn('reloadMedia','重新读取');$('downloadHolder').textContent=e.message}}
}
 
function newRow(payload,archived=false){
 const result=payload?.result;
 if(!result?.caption)return null;
 const tags=Array.isArray(result.tags)?result.tags.filter(x=>typeof x==='string'):[];
 return {original:payload.original,caption:result.caption,tags,picks:tags.map((_,i)=>i),index:payload.index,batch:archived?null:payload.batch_id,revision:payload.revision,translations:new Map(),mode:payload.mode};
}
function session(f){
 if(!f)return;
 let s=ui.sessions.get(f.id);
 if(!s){
   s={rows:[],at:0,lang:ui.initialLanguage||'yue',busy:false};ui.initialLanguage=null;
   ui.sessions.set(f.id,s);
 }
 if(!s.rows.length&&terminal(f)&&f.copy){
   const row=newRow(f.variants||f.copy,f.archived);
   if(row){
     if(f.translation?.state==='ready'&&(!row.revision||f.translation.revision===row.revision&&f.translation.index===row.index))
        row.translations.set('yue',{state:'ready',caption:f.translation.caption});
     else if(f.translation?.state==='failed')row.translations.set('yue',{state:'failed'});
     s.rows.push(row);
   }
 }
 return s;
}
function paint(f=active()){
 const s=session(f),row=s?.rows[s.at],lang=s?.lang||ui.initialLanguage||'yue',tr=row?.translations.get(lang);
 let tools= f&&terminal(f)&&f.path?btn('regenerate',I('sync',15)+(row?'重新生成':f.video_only?'生成文案':'重试生成文案'),'btn light',!!s.busy)+`<span class="sub">${row?.mode==='frames'?'依据关键帧生成':row?.mode==='video'?'整段视频理解':''}</span>`:btn('manual','分步处理 →','minor');
 if(f?.out&&canTD())tools+=wbtn('handoff','转入精细化制作'+I('arrow',16),'btn primary');
 if(f&&terminal(f))tools+=creativeTools(f); $('caption').innerHTML=tdCard({source:sourcePane(f,s,row,lang),english:row?.caption,translated:tr?.caption,status:row?(tr?.state||(promptSetup()?'failed':'loading')):'idle',language:lang,tags:row?.tags,hasPrev:s?.at>0,busy:!!s?.busy,selected:row?.picks,tool:tools});
 if(f?.video_only&&!row){
    const help=document.querySelector('.tdEn');if(help)help.textContent=f.out?'视频已在本机优化。需要英文和译文时，点击下方「生成文案」。':terminal(f)?'本次本机优化未完成，可重新导入。':'正在本机处理视频，不会上传素材。';
 }
 if(f&&s&&(originalRaw(f,s,row)||originalEnglish(f,s,row))&&!s.showOriginalEnglish&&!promptSetup()&&(!f.archived||s.sourceRequested))void ensureOriginalTranslation(f,s,row,lang);
 if(row&&!tr&&!promptSetup())void translate(f,s,row,lang);
}
async function translate(f,s,row,lang){
 const state={state:'loading'};row.translations.set(lang,state);
 try {
   let tr;
   try{tr=await translatedAt(send,row,lang)}
   catch(e){
      if(!(e.status===404||e.status===410))throw e;
      row.batch=null;tr=await translatedAt(send,row,lang);
   }
   if(row.translations.get(lang)===state)row.translations.set(lang,tr);
 } catch {
   if(row.translations.get(lang)===state)row.translations.set(lang,{state:'failed'});
 }finally{
   if(ui.focus===f.id&&s.rows[s.at]===row&&s.lang===lang)paint();
 }
}
async function another(f,s,rebuild=false){
 if(!f||s.busy)return;
 if(!rebuild&&s.at+1<s.rows.length){s.at++;paint();return}
 const row=s.rows[s.at];
 if(!rebuild&&!row?.batch){flash('先前的候选已过期。可点「重新生成」再选，原文会保留。');return}
 s.busy=true;paint();
 try {
   const data=rebuild?await send('/api/copy/variants',{path:f.path,mode:'video',lang:'en'}):await send('/api/copy/variants/next',{batch_id:row.batch});
   if(data.waiting)throw Error('下一组还在生成，请稍后再试。');
   const next=newRow({...data,mode:data.mode||row?.mode});
   if(!next||(!rebuild&&data.batch_id!==row.batch))throw Error('文案暂不可用，请稍后再试。');
   if(rebuild||next.revision!==row.revision){
      for(const shown of s.rows)shown.batch=null;
   }
   s.at=s.rows.push(next)-1;
 }catch(e){
   if(e.status===404&&row)row.batch=null;
   throw e;
 }finally{s.busy=false;if(ui.focus===f.id)paint()}
}
let lastStamp='';
function render(force=false){
 const f=active();steps(f);preview(f,force);
 const stamp=JSON.stringify([f?.id,f?.status,f?.copy?.result?.caption,f?.translation]);
 if(force||stamp!==lastStamp){lastStamp=stamp;paint();chatView()}
 if($('panel').open&&ui.dialog==='history')history();
}
async function refresh(){
 const n=++ui.request;clearTimeout(ui.timer);
 try{
   const [live,history]=await Promise.all([send('/api/autoflow'),send('/api/ark/history')]);
   if(n!==ui.request)return;
   ui.live=live.flows;ui.past=history.flows;ui.warning=history.warning;
   if(!active())ui.focus=tasks()[0]?.id||null;
   if(!ui.group.length)ui.group=ui.live.filter(f=>!terminal(f)).map(f=>f.id);
   render();refreshBanner();
 }catch(e){refreshBanner(e.message)}
 finally{if(n===ui.request)ui.timer=setTimeout(refresh,ui.live.some(f=>!terminal(f))?1000:10000)}
}
function talk(){
 const id=conversationID()||'none';
 if(!ui.chat.has(id))ui.chat.set(id,{turns:[],busy:false,draft:''});
 return ui.chat.get(id);
}
// Every explicit refresh issues a new request. A completed response belongs to
// the conversation that sent it, even if a member changes pages in the meantime.
function webMode(){
 return $('netMode')?.value||'auto'
}
function webPrivacy(){
 const off=webMode()==='off',td=W.page==='td';
 const tip=td?'常规问答会将问题和当前文案发送给所选模型。':'常规问答会将问题和看板摘要、部分明细发送给所选模型。';
 if(!canTD()){ponyMediaControls(talk());return}
 $('netTools').hidden=false;
 $('privacy').textContent=off?tip+' 已关闭外网查询。':(td?'当前文案':'看板明细')+'仅发给所选模型。外网只查公开词或地区。';
 $('privacy').title=tip+' 查公开资讯时会把提炼出的关键词提交给新闻搜索服务。平台检索仅使用公开关键词或地区。'+(ui.download?.trends?'使用 TikHub 前逐次确认。':'未启用付费趋势查询。');
 $('netTools').classList.toggle('noWeb',off);ponyMediaControls(talk())
}
function openHotTopics(){
 if(!W.me.configured)return setup();
 const terms=[
 ['跨平台速览','各平台近期热词','合并查询 5 个平台'],
 ['TikTok','近期 TikTok 热词','热门标签'],
 ['Instagram','近期 IG 热词','创作者标签'],
 ['YouTube','近期 YouTube 热门视频','视频与标题关键词'],
 ['X','近期 X 热词','地区趋势'],
 ['Facebook','近期 Facebook 热词','公开报道话题'],
 ['Google','美国 Google 趋势','热门搜索'],
 ['科技资讯','今天 AI 有哪些新消息？','近期新闻']
 ];
 popup('webTopics','查各平台热点',`<div class="topicGrid">${terms.map(([name,,info],j)=>`<button type="button" data-topic="${j}"><b>${name}</b><span>${info}</span></button>`).join('')}</div>
 <p class="aiNote">也可以直接提问，例如「日本 X 热词」「北京现在天气怎么样」。每次重新查询都会联网。</p>
 <p class="aiNote">${ui.download?.trends?'使用 TikHub 前会提示本次调用次数并请你确认。':'当前使用公开来源。可在偏好设置中启用 TikHub 趋势查询。'}</p>`);
 $('panel').querySelectorAll('button[data-topic]').forEach(b=>b.onclick=async()=>{
   const content=terms[Number(b.dataset.topic)][1];closePanel();
   try{await ask(false,{content,follow:null})}catch(e){flash(e.message)}
 })
}
function platformCard(z,i){
 return z.panels.map((g,j)=>{
  const reading=g.title.startsWith('公开报道'),list=reading||g.title.startsWith('热门视频');
  const names=g.rows.map(x=>x.term||(!list&&x.text)).filter(Boolean);
  return `<details class="pulseGroup" ${!j||z.panels.length===1?'open':''}>
   <summary><span><b>${esc(g.platform)}</b>${g.region?' · '+esc(g.region):''}<small>${esc(g.title)}</small></span></summary>
   ${g.url?`<div class="netMeta">${publicLink(g.url,g.source,g.source==='TikHub'?'查看接口说明':'查看来源','netSource')}<time>${esc(g.stamp)} ${esc(g.asOf)}</time></div>`:''}
   ${g.caption?`<small class="pulseNote">${esc(g.caption)}</small>`:''}
   <ul>${g.rows.map(r=>`<li>${r.term?`<b class="pulseTerm">${esc(r.term)}</b>`:''}${publicLink(r.url,r.text,reading?'核对原报道':g.platform==='YouTube'&&g.title.startsWith('热门视频')?'打开视频':'打开相关内容','pulseLink')}${r.detail?`<small>${esc(r.detail)}</small>`:''}</li>`).join('')}</ul>
   ${names.length?`<button type="button" class="netCopy" data-pulse-copy="${i}:${j}">复制${list?'标题关键词':'这组词'}</button>`:''}
  </details>`
 }).join('')
}
function livePanel(t,i){
 const z=t.web;
 const top=`<header class="netHead"><b>🐎 ${esc(z.heading)}</b>${z.checked?'<time title="'+esc(z.checked)+'">北京时间 '+esc(z.checked.slice(5))+' 查询</time>':''}</header>`;
 let parts='';
 if(z.kind==='pulse'){parts=(z.summary?`<div class="liveSummary">${esc(z.summary)}</div>`:'')+platformCard(z,i)}else if(z.kind==='tags'){
   parts=z.tables.map((b,n)=>`<section class="netRank">
    <div class="netMethod"><b>${esc(b.title)}</b></div>
    <div class="netMeta">${publicLink(b.url,b.source,'打开榜单来源','netSource')}<span title="日期及时间以来源标注为准，具体时刻已换算为北京时间">${b.dated?'榜期':b.source==='SlashLoop'?'榜期':'更新'} ${esc(b.asOf)}</span></div>
    <ol>${b.rows.map(x=>`<li><span>${x.rank}</span>${publicLink('https://www.tiktok.com/tag/'+encodeURIComponent(x.tag.substring(1)),x.tag,'打开 TikTok 标签','tagGo')}${x.posts?`<small title="${esc(x.views)} 播放 · K 为千，M 为百万">${esc(x.posts)} 帖</small>`:''}</li>`).join('')}</ol>
    <button type="button" class="netCopy" data-net-copy="${i}:${n}">复制这组标签</button>
   </section>`).join('');
   if(z.summary)parts+=`<div class="liveSummary">${esc(z.summary)}</div>`;
   if(z.idea)parts+=`<div class="netIdea"><b>拍摄建议 · ${esc(z.idea.tag)}</b><div>${esc(z.idea.text)}</div></div>`;
 }else if(z.articles){
   parts=(z.summary?`<div class="liveSummary">${esc(z.summary)}</div>`:'')+z.articles.map(a=>`<section class="netArticle">
    ${a.brief&&a.brief!==a.title&&(!z.summary||!/[一-龥]/.test(a.title))?`<p>${esc(a.brief)}</p>`:''}
    ${publicLink(a.url,a.title,a.engine,'netNews')}
    <div class="netMeta"><span>${a.cited?'引用 · ':''}${esc(a.source)}</span> <time>${esc(a.asOf)}</time></div>
    ${a.engine.startsWith('Bing')?'<small>点击标题在 Bing 新闻核对</small>':''}
   </section>`).join('')
 }else parts=`<p class="noResults">${esc(z.reply)}</p>`;
 return `<div class="msg assistant webAnswer" data-result="${i}">${top}${parts}${z.note?'<small class="netFoot">'+esc(z.note)+'</small>':''}<footer>${z.summary?'<span>小马解读</span>':'<span></span>'}${z.kind!=='notice'||z.reply.includes('联网已关闭')?'<button type="button" data-net-repeat="'+i+'">重新查询 ↻</button>':''}</footer></div>`
}
function chatView(){
 const convo=talk(),b=convo.busy,may=canTD(),net=b&&convo.online;
 const openGroups=ui.visibleChat===convo?[...$('messages').querySelectorAll('.pulseGroup')].map(x=>x.open):[];
 ponyDraw(convo);
 $('messages').querySelectorAll('.pulseGroup').forEach((x,i)=>{if(i<openGroups.length)x.open=openGroups[i]});
 $('netTools').hidden=!may;$('netMode').disabled=b||!may;webPrivacy();
 $('send').disabled=b||!may||!convo.ready||!!convo.imaging;$('ask').value=convo.draft;
 $('messages').querySelectorAll('[data-net-repeat]').forEach(x=>x.disabled=b);
 const wrap=$('talk'),last=$('messages').lastElementChild;
 const same=c=>c===convo&&c.lastVisible===convo.turns.at(-1)&&c.showingBusy===!!b;
 const oldScroll=convo.lastScroll;const preserve=same(ui.visibleChat)&&typeof oldScroll==='number';
 ui.visibleChat=convo;convo.lastVisible=convo.turns.at(-1);convo.showingBusy=!!b;
 if(!b&&preserve&&last?.classList.contains('webAnswer'))wrap.scrollTop=oldScroll;
 else if(last?.classList.contains('webAnswer'))wrap.scrollTop+=last.getBoundingClientRect().top-wrap.getBoundingClientRect().top-6;
 else wrap.scrollTop=last?wrap.scrollHeight:0;
 convo.lastScroll=wrap.scrollTop;
}
$('talk').addEventListener('scroll',()=>{if(ui.visibleChat)ui.visibleChat.lastScroll=$('talk').scrollTop},{passive:true});
$('netMode').onchange=webPrivacy;
$('messages').addEventListener('click',async e=>{
 const copy=e.target.closest('[data-net-copy]'),again=e.target.closest('[data-net-repeat]');
 const words=e.target.closest('[data-pulse-copy]');
 if(words){
   const [i,j]=words.dataset.pulseCopy.split(':').map(Number),g=talk().turns[i].web.panels[j];
   const text=g.rows.map(x=>x.term||(!g.title.startsWith('公开报道')&&!g.title.startsWith('热门视频')&&x.text)).filter(Boolean).join('、');
   try{await navigator.clipboard.writeText(text);flash('已复制关键词')}
   catch{popup('copy','选中后复制','<textarea id="selected" readonly>'+esc(text)+'</textarea>');$('selected').select()}
 }
 if(copy){
   const [i,j]=copy.dataset.netCopy.split(':').map(Number);
   const text=talk().turns[i].web.tables[j].rows.map(x=>x.tag).join(' ');
   try{await navigator.clipboard.writeText(text);flash('已复制标签')}
   catch{popup('copy','选中后复制','<textarea id="selected" readonly>'+esc(text)+'</textarea>');$('selected').select()}
 }
 if(again&&!talk().busy){
    const index=Number(again.dataset.netRepeat),original=talk().turns[index-1];
    if(original?.role==='user')await ask(false,original).catch(e=>flash(e.message));
 }
});


function teach(i){
 const tips=[['选择素材','点「一键全流程」，选本地视频，或贴入授权作品链接，可混合十个平台。每行一条，单次最多 20 条。'],['确认并开始','先在偏好设置启用视觉模型，使用链接时还需要 TikHub。点击「开始一键全流程」，可在历史任务里看进度或取消。'],['看文案、存成品','英文下方默认是粤语。用右上角切换语言，点「换一条」看下一条。「重新生成」会再次调用模型。检查预览后下载成品。']];
 const tip=tips[i];popup('help',`小马带你操作　${i+1} / 3`,`<div class="hello"><img src="./pony.webp" alt="小马"><div class="speech"><b>${tip[0]}</b><p>${tip[1]}</p></div></div><div class="bar">${i?btn('help:'+(i-1),'上一步'):''}<div class="fill"></div>${i<2?btn('help:'+(i+1),'下一步','btn primary'):btn('create','选择素材','btn primary')}</div>`);
}
async function action(v){
 const [k,arg]=v.split(':'),f=active(),s=session(f),row=s?.rows[s?.at],lang=s?.lang;
 if(ui.submitting||ui.aiBusy)return;
 switch(k){
 case 'work':$('work').scrollIntoView();break;
 case 'create':case 'oneClick':ui.back=false;if(tdSection()!=='quick')await routeTD('quick');prepare(k==='oneClick'&&$('quickLink')?.value.trim()?'links':'file');break;
 case 'pickLocal':$('localChooser').click();break;
 case 'quickLinkStart':ui.back=false;prepare('links');if(!$('links').value.trim())$('links').focus();break;
 case 'dlOnly':await openDownloadPanel();break;
 case 'editOriginal':editOriginal(f,s);break;
 case 'submitOriginal':await submitOriginal(f,s);break;
 case 'sourceEnglish':if(s){s.showOriginalEnglish=!s.showOriginalEnglish;paint()}break;
 case 'retryOriginal':if(promptSetup()){ui.back=false;setup();break}if(s){s.sourceRequested=true;sourceState(f,s,row).translations.delete(lang);paint()}break;
 case 'copyOriginal':{
   const source=sourceDisplay(f,s,row,lang);if(!source)return;
   try{await navigator.clipboard.writeText(source);flash('已复制原文'+(s.showOriginalEnglish?'英文':sourceLanguageName(lang))+'译文')}
   catch{popup('copy','选中后复制','<textarea id="selected" readonly>'+esc(source)+'</textarea>');$('selected').select()}break
 }
 case 'file':case 'links':prepare(k);break;
 case 'tutorial':teach(0);break;
 case 'help':teach(+arg);break;
 case 'setupThen':ui.back=true;setup();break;
 case 'config':ui.back=false;setup();break;
 case 'close':if(ui.dialog==='config'&&ui.back){ui.back=false;prepare(ui.source);break}closePanel();break;
 case 'history':history();break;
 case 'open':if(tdSection()!=='quick')await routeTD('quick');ui.focus=arg;closePanel();render(true);break;
 case 'connectAI':await configureModels('connect');break;
 case 'removeAI':await configureModels('clear');break;
 case 'useDefault':resetChoices();break;
 case 'checkSaved':await verifyChannels();break;case 'save':await saveSettings();break;
 case 'localOnly':await submit(true);break;case 'start':await submit();break;
 case 'cancel':if(f&&!terminal(f)){await send('/api/autoflow/cancel',{id:f.id});await refresh()}break;
 case 'refresh':await readSettings();await refresh();break;
 case 'reloadMedia':preview(f,true);break;
 case 'send':case 'repeat':await ask(k==='repeat');break;
 case 'resetChat':ponyNext();break;
 case 'manual':await routeTD('src');break;
 case 'regenerate':if(!ui.config?.providers?.gemini?.has_key){ui.back=false;setup();break}if(f?.video_only&&!confirm('将把该视频或关键帧发送至个人模型服务，用于理解和生成文案。继续吗？'))break;await another(f,s,true);break;
 case 'another':if(promptSetup()&&s.at+1>=s.rows.length){ui.back=false;setup();break}await another(f,s);break;
 case 'previous':if(s.at>0){s.at--;paint()}break;
 case 'retryTranslation':if(promptSetup()){ui.back=false;setup();break}row.translations.delete(lang);paint();break;
 case 'tag':row.picks=row.picks.includes(+arg)?row.picks.filter(i=>i!==+arg):[...row.picks,+arg].sort((a,b)=>a-b);paint();break;
 case 'english':case 'translated':case 'captionCopy':case 'tagCopy':{
    const tags=row.picks.map(i=>row.tags[i]).join(' ');
    const txt=k==='english'?row.caption:k==='translated'?row.translations.get(lang)?.caption:k==='tagCopy'?tags:[row.caption,tags].filter(Boolean).join('\n');
    if(!txt)return;
    try{await navigator.clipboard.writeText(txt);flash('已复制')}
    catch{popup('copy','选中后复制',`<textarea id="selected" readonly>${esc(txt)}</textarea>`);$('selected').select()}
    break;
 }
 }
}
function handle(v){action(v).catch(e=>flash(e.message))}
document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=I(i.dataset.icon));
document.addEventListener('click',e=>{const el=e.target.closest('button[data-go]');if(el&&!el.disabled)handle(el.dataset.go)});
document.addEventListener('input',e=>{if(e.target.id==='ask')talk().draft=e.target.value;if(e.target.id==='links')ui.links=e.target.value});
document.addEventListener('change',e=>{
 if(e.target.id==='tdTarget'){if(active()){const s=session(active());s.lang=e.target.value;s.showOriginalEnglish=false;s.sourceRequested=true}else ui.initialLanguage=e.target.value;paint()}
 if(e.target.id==='files'){ui.files=Array.from(e.target.files);chosen()}
});
$('panel').addEventListener('cancel',e=>{if(ui.submitting||ui.aiBusy)e.preventDefault()});
$('panel').addEventListener('close',()=>{if(!$('panel').open)$('body').replaceChildren()});
$('ask').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();handle('send')}});
document.addEventListener('dragover',e=>{e.preventDefault();document.querySelector('.drop')?.classList.add('hot')});
document.addEventListener('dragleave',()=>document.querySelector('.drop')?.classList.remove('hot'));
document.addEventListener('drop',e=>{e.preventDefault();if(W.page!=='td'||tdSection()!=='quick')return;if(!ui.submitting&&e.dataTransfer?.files?.length)prepare('file',e.dataTransfer.files)});
async function boot(){
 render(true);
 try{await readSettings();await refresh()}catch(e){refreshBanner(e.message)}
}



function quickInputs(){
 return `<div class="tdImport">
 <section class="linkBox">
 <details class="sourceHint"><summary style="cursor:pointer;color:#006d66">十个平台 · 支持混合粘贴</summary>抖音、快手、小红书、B站、微博、TikTok、Instagram、YouTube、X、微信视频号。使用本机 TikHub，按接口计费，B 站可能需要两次请求。仅限已获授权的视频，受保护内容请改用本地原片。</details>
 <div class="sect"><b>链接下载</b><div class="fill"></div>${wbtn('td:dl','下载管理 '+I('chev',13),'minor')}</div>
 <textarea aria-label="多平台授权链接" id="quickLink" spellcheck="false" placeholder="粘贴多平台授权链接，每行一条，最多 20 条">${esc(ui.links||'')}</textarea>
 <div class="fullRow">${btn('dlOnly',I('download',15)+'仅下载','btn light')}${btn('quickLinkStart',I('magic',16)+'一键全流程','btn primary')}</div>
 </section>
 <div class="splitLabel"><span>或</span></div>
 <button type="button" class="drop" data-go="pickLocal">${I('video',30)}<strong>选择本地视频</strong><small>点击选择，或拖入视频文件</small><small>MP4、MOV、MKV 等 · 可多选</small></button>
 <input type="file" hidden multiple id="localChooser" accept=".mp4,.mov,.m4v,.mkv,.avi,.webm">
 <small class="sourceHint">可仅在本机优化，也可一键生成英文和译文。</small></div>`
}
function originalEntry(f=active(),s=session(f),row=s?.rows?.[s.at]){
 return row?.original||f?.copy?.original||f?.variants?.original||null
}
function sourceState(f,s,row){
 // Original captions belong to the video, even when recommendation variants change.
 if(!s.sourceMemo)s.sourceMemo={translations:new Map()};
 return s.sourceMemo
}
function originalRaw(f=active(),s=session(f),row=s?.rows?.[s.at]){
 const state=s&&sourceState(f,s,row),entry=originalEntry(f,s,row);
 return state?.sourceOverride||entry?.text_zh||entry?.text||''
}
function originalEnglish(f=active(),s=session(f),row=s?.rows?.[s.at]){
 const state=s&&sourceState(f,s,row),entry=originalEntry(f,s,row);
 return state?.englishOverride||entry?.text_en||''
}
function sourceLanguageName(code){
 return ({yue:'粤语',fr:'法语',es:'西班牙语','pt-BR':'葡萄牙语',ja:'日语',ko:'韩语',ru:'俄语',en:'英文'})[code]||code
}
function sourceDisplay(f,s,row,lang){
 const state=s&&sourceState(f,s,row),english=originalEnglish(f,s,row),raw=originalRaw(f,s,row);
 if(s?.showOriginalEnglish||lang==='en')return english;
 const translated=state?.translations.get(lang);
 return translated?.state==='ready'?translated.caption:''
}
async function ensureOriginalTranslation(f,s,row,lang){
 if(!f||!s||!lang||lang==='en')return;
 const state=sourceState(f,s,row),raw=originalRaw(f,s,row)||originalEnglish(f,s,row);
 if(!raw)return;
 const existing=state.translations.get(lang);
 if(existing&&existing.source===raw)return;
 const pending={state:'loading',source:raw};state.translations.set(lang,pending);
 try{
  const result=await workAPI('translateSource',{text:raw,target:lang});
  if(state.translations.get(lang)!==pending||pending.source!==(originalRaw(f,s,row)||originalEnglish(f,s,row)))return;
  if(result?.target!==lang||typeof result.caption!=='string'||!result.caption.trim())throw Error('译文与原文不一致。');
  state.translations.set(lang,{state:'ready',caption:result.caption.trim(),source:raw});
 }catch(e){
  if(state.translations.get(lang)===pending)state.translations.set(lang,{state:'failed',message:e.message,source:raw});
 }finally{
  if(ui.focus===f.id&&session(f)===s&&s.lang===lang)paint()
 }
}
async function openDownloadPanel(){
 const urls=$('quickLink')?.value||ui.links||'';
 await routeTD('dl');
 if(tdSection()!=='dl')return;if(!urls.trim()){flash('先粘贴授权链接，再选择下载目录。');return}
 const field=$('advancedTD').contentDocument.getElementById('dl-input');
 if(!field)return;
 field.value=urls;
 field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();
 const panel=originalTD();if(panel?.onlyDownload)await panel.onlyDownload(urls)
}
function sourcePane(f,s,row,lang){
 const raw=originalRaw(f,s,row),english=originalEnglish(f,s,row),state=s&&sourceState(f,s,row),translated=state?.translations.get(lang);
 const showEnglish=!!s?.showOriginalEnglish||lang==='en';
 const value=sourceDisplay(f,s,row,lang);
 const note=!f?'导入带原文的授权视频后，这里会显示原文译文。':!terminal(f)?'正在读取视频原文…':'未取得原视频文案，可手动补充原文。';
 const status=!raw&&!english?'idle':showEnglish?(value?'ready':'idle'):translated?.state||(promptSetup()||f?.archived&&!s?.sourceRequested?'waiting':'loading');
 const tip=status==='waiting'?'点翻译原文使用当前语言。':status==='failed'?'译文暂不可用，英文原译仍可查看。':status==='loading'?'正在翻译原视频文案…':status==='idle'?note:'';
 const text=value||tip||note;
 const title=showEnglish?'原视频文案 · 英文原译':`原视频文案 · ${sourceLanguageName(lang)}译文`;
 const switchText=showEnglish?'查看当前译文':`查看英文原译`;
 return `<section class="sourcePane">
 <div class="sect"><b>${esc(title)}</b><div class="fill"></div>${btn('sourceEnglish',switchText,'minor',!english&&!showEnglish)}${f&&terminal(f)?btn('editOriginal',raw?'修改原文':'补充原文','minor'):''}${btn('copyOriginal',I('copy',15)+'复制','minor',!value)}</div>
 <p lang="${showEnglish?'en':esc(lang)}" class="sourceOut ${value?'':'muted'}" aria-live="polite">${esc(text)}</p>${status==='waiting'?btn('retryOriginal','翻译原文','minor'):status==='failed'&&!showEnglish?btn('retryOriginal','重试翻译','minor'):''}</section>`
}
function editOriginal(f,s){
 if(!f||!terminal(f))return;
 if(promptSetup()){ui.back=false;setup();return}
 const state=sourceState(f,s,s.rows[s.at]),src=state.sourceOverride||originalRaw(f,s,s.rows[s.at])||originalEnglish(f,s,s.rows[s.at]);
 popup('source','补充原视频文案',`<label>原文<textarea id="sourceDraft" maxlength="3800" placeholder="粘贴视频原始文案">${esc(src)}</textarea></label>
 <small>原文译文会跟随右上角所选语言变化，英文原译也可随时查看。将调用个人模型翻成英文和当前语言，最多两次，可能计费。推荐文案保持不变。</small>${btn('submitOriginal','翻译原文','btn primary')}`);
 $('sourceDraft').focus()
}
async function submitOriginal(f,s){
 const box=$('sourceDraft'),text=box.value.trim();if(!text)throw Error('请填写原视频文案。');
 if(s.busy)return;
 s.busy=true;const state=sourceState(f,s,s.rows[s.at]);
 const button=$('body').querySelector('[data-go="submitOriginal"]');button.disabled=true;button.textContent='翻译中…';
 try{
   const data=await workAPI('translateSource',{text});
   state.sourceOverride=text;state.englishOverride=data.english;state.translations.clear();s.sourceRequested=true;s.showOriginalEnglish=false;
   if(box.isConnected)closePanel();
 }finally{
   s.busy=false;if(ui.focus===f.id)paint();
   if(button.isConnected){button.disabled=false;button.textContent='翻译原文'}
 }
}
document.addEventListener('input',e=>{if(e.target.id==='quickLink')ui.links=e.target.value});
document.addEventListener('change',e=>{
 if(e.target.id==='localChooser'&&e.target.files.length){prepare('file',e.target.files);e.target.value=''}
});

// Local companion wardrobe. The original transparent artwork supplies texture and lighting.
(()=>{
 'use strict';
 const parts={coat:'衣服',scarf:'围巾',bag:'包包',mane:'头发',tail:'马尾',skin:'皮肤',hooves:'马蹄'};
 const base={coat:'#178e87',scarf:'#aec192',bag:'#42776a',mane:'#7e4027',tail:'#692f1b',skin:'#c77641',hooves:'#583324'};
 const styles=[
  ['旅行原装',{}],
  ['圣诞限定',{hat:true,coat:'#c6233a',scarf:'#137756',bag:'#a71b30',hooves:'#552539'}],
  ['湖畔薄荷',{coat:'#007b79',scarf:'#ffe494',bag:'#146976',mane:'#673a31',tail:'#6e3529'}],
  ['星空派对',{coat:'#4d449e',scarf:'#e995ca',bag:'#534091',skin:'#d3b3e4',mane:'#70489c',tail:'#974794',hooves:'#442953'}]
 ];
 const key=()=>'ark.pet.look.v1.'+W.me?.user?.id;
 function current(){
  let data;
  try{data=JSON.parse(localStorage.getItem(key()))}catch{}
  const val={hat:data?.hat===true};
  for(const name of Object.keys(parts))if(/^#[0-9a-f]{6}$/i.test(data?.[name]))val[name]=data[name];
  return val
 }
 // Coordinates are in the original pony.webp viewBox. Keep the face, eyes and white socks intact.
 const regions={
  skin:'M62 54Q49 31 64 4L84 20L109 20Q134 -12 144 6L143 32L149 63L154 80Q140 65 110 71Q92 75 93 97L112 110L98 124L129 132L140 151L137 193L112 193L105 173L100 187L79 187L78 175L70 187L48 186L44 183L24 181L19 164L26 144L38 126L61 116L82 112L83 100L65 82Z',
  mane:'M42 78L47 37L58 40L65 52L72 55L81 47Q87 23 76 20Q96 4 119 12L124 21Q147 27 154 43L139 50L125 48Q136 65 96 42Q86 35 73 54Q62 78 83 104L54 106Z',
  tail:'M1 98L64 98L54 121Q29 134 28 161L13 173L0 166Z',
  hooves:'M15 196L44 195L48 198L47 190L68 191L70 204H46V214H14ZM76 201L103 200L102 210L108 196L136 196V218H74Z',
  scarf:'M63 106Q71 100 86 107L106 111L132 108L138 129L122 146L97 126L80 116L63 132L67 118L76 112Z',
  bag:'M39 136L63 135L69 139L99 122L110 132L72 157L69 175L37 178Z'
 };
 function render(val,id){
  let defs='',paint='';
  const path=(d,c,attrs='')=>'<path d="'+d+'" fill="'+c+'" '+attrs+'/>';
  for(const [name,d] of Object.entries(regions)){
   const hex=val[name];if(!hex)continue;
   const ref=id+name;
   const m=hex.slice(1).match(/../g).map(c=>{
    const v=parseInt(c,16)/255;
    return [0.23,0.66,0.11].map(x=>(x*(.62+.44*v)).toFixed(3)).join(' ')+' 0 '+(v*.8-(name==='skin'?.30:.17)).toFixed(3)
   }).join(' ');
   defs+='<clipPath id="'+ref+'C">'+path(d,'white')+'</clipPath><filter color-interpolation-filters="sRGB" id="'+ref+'"><feColorMatrix type="matrix" values="'+m+' 0 0 0 1 0"/></filter>';
   paint+='<use href="#'+id+'" clip-path="url(#'+ref+'C)" filter="url(#'+ref+')"/>'
  }
  const ball=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
  const trim='#fff9ed',gold='#ffe09b';
  let dress='';
  if(val.coat){
   const fabric=val.coat;
   defs+='<linearGradient id="'+id+'coatShade" x1="0" x2=".8" y1="1" y2="0"><stop stop-color="#231129" stop-opacity=".36"/><stop offset=".55" stop-opacity="0"/><stop offset="1" stop-color="white" stop-opacity=".21"/></linearGradient>';
   const coat='M35 135Q47 115 79 114Q112 110 132 127Q140 144 134 158Q123 170 108 166Q92 159 73 165Q63 145 35 135Z';
   dress+=path(coat,fabric)+path(coat,'url(#'+id+'coatShade)')+path('M73 162Q92 156 110 163Q122 167 135 155L135 162Q124 174 109 170Q90 163 73 169Z',trim);
   dress+=path('M106 133L103 164M88 143L90 156','none','stroke="#fff8" stroke-width="2"')+ball(110,146,3,gold)+ball(109,156,3,gold);
   dress+=path('M65 143L101 122L109 130L68 158Z',val.bag||base.bag)+path('M42 136Q38 137 37 157Q34 174 55 175Q70 176 72 148Q74 134 42 136Z',val.bag||base.bag,'stroke="#3a222455" stroke-width="2"')+path('M38 145Q52 163 71 148','none','stroke="#ffecca" stroke-width="1.5" stroke-dasharray="3 2"')+ball(54,154,4,gold);
   dress+=path('M80 104Q107 118 134 105L137 126L122 145L101 126L81 116L64 130L71 115Z',val.scarf||base.scarf)+path('M84 113Q112 125 134 116M107 127L122 139L132 127','none','stroke="#ffffff8c" stroke-width="2"')
  }
  if(val.hat){
   dress+=path('M65 26Q76 -19 107 -19Q137 -21 160 21Q133 1 130 31Z','#c12239')+path('M73 14Q102 -32 148 5Q108 -15 91 19Z','#ef5361')+path('M60 26Q63 9 101 9Q142 10 144 32Q144 44 133 38Q97 20 68 36Q56 38 60 26Z',trim,'stroke="#d6c2aa" stroke-width="1.2"')+ball(156,21,12,trim)+ball(74,24,6,'#107154')+ball(82,21,4,'#bd092a')+ball(82,28,4,'#f44a46')
  }
  return '<svg viewBox="'+(val.hat?'-9 -23 184 241':'0 0 158 216')+'" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>'+defs+'</defs><image id="'+id+'" href="./pony.webp" width="158" height="216"/>'+paint+dress+'</svg>'
 }
 function mount(){
  const slot=document.getElementById('petLook');
  if(slot&&slot.dataset.dressed!==key()){slot.dataset.dressed=key();slot.innerHTML=render(current(),'petArt')}
 }
 function open(){
  if(document.getElementById('petCloset'))return;
  const wearer=key(),dlg=document.createElement('dialog');
  let look=current();
  dlg.id='petCloset';dlg.setAttribute('aria-label','小马衣橱');
  dlg.innerHTML='<header><h2>小马衣橱</h2><button data-close aria-label="关闭衣橱">×</button></header><section><div class="fitting"></div><div class="swatches">'+Object.entries(parts).map(([k,label])=>'<label>'+label+'<input type="color" aria-label="'+label+'颜色" data-part="'+k+'"></label>').join('')+'<label>圣诞帽<input type="checkbox" data-hat></label></div></section><div class="looks">'+styles.map(([title],i)=>'<button data-style="'+i+'">'+title+'</button>').join('')+'</div><footer><small>仅保存在这台电脑</small><button data-close>取消</button><button data-save>穿上</button></footer>';
  document.body.append(dlg);
  function draw(){
   dlg.querySelector('.fitting').innerHTML=render(look,'closetArt');
   dlg.querySelector('[data-hat]').checked=!!look.hat;
   for(const el of dlg.querySelectorAll('[data-part]'))el.value=look[el.dataset.part]||base[el.dataset.part];
   for(const el of dlg.querySelectorAll('[data-style]')){
    const preset=styles[+el.dataset.style][1];
    el.setAttribute('aria-pressed',String(!!look.hat===!!preset.hat&&Object.keys(parts).every(k=>look[k]===preset[k])))
   }
  }
  dlg.addEventListener('input',e=>{
   if(e.target.dataset.part)look[e.target.dataset.part]=e.target.value;
   else look.hat=e.target.checked;
   draw()
  });
  dlg.addEventListener('click',e=>{
   const btn=e.target.closest('button');if(!btn)return;
   if('style' in btn.dataset){look={...styles[+btn.dataset.style][1]};draw();return}
   if('save' in btn.dataset&&wearer===key()){
    try{localStorage.setItem(wearer,JSON.stringify(look))}catch{dlg.querySelector('small').textContent='本机未能保存，请检查存储权限';return}
    const slot=document.getElementById('petLook');if(slot)delete slot.dataset.dressed;
    mount()
   }
   dlg.close()
  });
  dlg.addEventListener('close',()=>dlg.remove(),{once:true});
  draw();dlg.showModal()
 }
 window.arkDress={mount,open};
})();

// Extend the existing right rail. Only the local server can open an old chat or authorize an action.
const ponyCall=(op,payload={})=>workAPI('agent/'+op,payload);
const ponyArea=()=>W.page==='td'?'td':'board';
const ponyButton=(op,label,id='',cls='')=>`<button type="button" class="ponyBtn ${cls}" data-pony="${esc(op)}" data-id="${esc(id)}">${esc(label)}</button>`;
const ponyLabels={done:'已完成',stopped:'已停止',failed:'未完成',interrupted:'已中断',partial:'有待核对项',waiting:'等待确认',working:'进行中'};
const ponyNew=()=>({turns:[],busy:false,draft:'',ready:true,pics:[],table:false});
function ponyAttached(c){return !W.exiting&&!W.reloading&&ui.chat.get(c.key)===c&&W.me?.user?.id===c.uid}
function ponyPick(c){
 c.key=conversationID();c.uid=W.me.user.id;
 return c
}
function ponySaveFocus(c){
 if(!ponyAttached(c))return;
 try{sessionStorage.setItem('pony-focus-'+c.key,c.id||'new')}catch{}
}
function ponyNext(){
 if(!canTD())return;
 const old=talk();
 if(old.busy&&!old.id)return flash('正在接收任务，请稍后再试。');
 clearTimeout(old.timer);
 const c=ponyPick(ponyNew());ui.chat.set(c.key,c);ponySaveFocus(c);
 closePanel();chatView();$('ask').focus()
}
function ponyTick(c,wait=450){
 clearTimeout(c.timer);
 if(ponyAttached(c)&&c.active)c.timer=setTimeout(()=>ponyRead(c),wait);
}
async function ponyRead(c){
 if(!ponyAttached(c)||!c.id)return;
 const n=c.ticket=(c.ticket||0)+1;
 try{
  const r=await ponyCall('view',{id:c.id});
  if(!ponyAttached(c)||n!==c.ticket)return;
  c.ready=true;c.loading=false;c.disconnected=false;c.retries=0;
  const sig=[r.turns.length,r.title,r.active?.events.at(-1)?.seq,r.active?.confirmation?.nonce,r.active?.status].join('|');
  if(sig!==c.signature||c.error){
   Object.assign(c,{signature:sig,turns:r.turns,title:r.title,summary:r.summary,active:r.active,busy:!!r.active,error:''});
   if(c===talk()){
    chatView();
    if(!r.active&&r.turns.at(-1)?.changed&&!c.synced){
      c.synced=true;
      await syncMe();
      if(W.page==='board')await loadBoard();else if(W.page==='people')await deskPage('people')
    }
   }
  }
  ponySaveFocus(c);ponyTick(c);
 }catch(e){
  if(!ponyAttached(c)||n!==c.ticket)return;
  c.loading=false;c.disconnected=true;c.retries=(c.retries||0)+1;
  if(e.status===403){Object.assign(c,ponyNew(),{active:null,id:'',summary:null});c.disconnected=false}
  c.error=e.message;
  if(c===talk())chatView();
  if(c.retries<=4)ponyTick(c,1500);else c.busy=false
 }
}
async function ponyRestore(c){
 if(c.loading||c.ready||!canTD()||!W.me)return;
 ponyPick(c);c.loading=true;
 try{
   const recent=await ponyCall('list');
   if(!ponyAttached(c))return;
   let saved='';try{saved=sessionStorage.getItem('pony-focus-'+c.key)||''}catch{}
   const same=recent.items.filter(i=>i.area===c.area);
   const r=recent.items.find(i=>i.id===saved)||same.find(i=>i.active)||(saved==='new'?null:same[0]);
   if(r){c.id=r.id;return ponyRead(c)}
   c.ready=true;c.loading=false;
 }catch(e){c.loading=false;c.error=e.message;c.disconnected=true}
 if(ponyAttached(c)&&c===talk())chatView()
}
function ponyLog(task){
 if(!task)return '';
 const log=(task.events||[]).map(e=>e.phase==='模型调用'?{...e,note:'整理回答'}:e);
 return `<details class="ponyLog" data-run="${esc(task.id)}"><summary>${esc(ponyLabels[task.status]||'任务')} · ${log.length} 条记录</summary><ol>${log.map(e=>`<li><small>${esc(e.ts.slice(11))} · ${esc(e.phase)}</small><b>${esc(e.tool)}</b><span>${esc(e.note)}</span></li>`).join('')}</ol></details>`
}
function ponyBadge(g){
 return `<div class="ponyCheck" role="alertdialog" aria-label="${esc(g.title)}"><b>${esc(g.title)}</b><p>${esc(g.detail)}</p><div>${ponyButton('yes',g.yes,g.nonce,'ponyGo')}${ponyButton('no',g.no,g.nonce)}</div></div>`
}
function ponyRunning(c){
 const a=c.active;
 if(!a)return c.busy?'<div class="msg netWait" role="status">小马正在接收任务…</div>':'';
 const last=a.events.at(-1);
 const label=a.confirmation?'等你确认':!a.plan.length||!last||last.phase==='模型调用'?'正在想…':last.tool;
 return `<div class="msg assistant webAnswer ponyProgress" data-agent-active><div class="ponyLine"><b role="status">🐎 ${esc(label)}</b>${ponyButton('stop','停止',a.id,'ponyStop')}</div>
 ${a.confirmation?ponyBadge(a.confirmation):''}${a.plan.length?ponyLog(a):''}</div>`
}
function ponyDuration(t){
 const ms=t.elapsedMs;
 let text;
 if(Number.isFinite(ms)&&ms>=0)text='思考用时 '+(ms<1?'不足 1 毫秒':ms<1000?ms+' 毫秒':(ms/1000).toFixed(1)+' 秒');
 else {
   const old=key=>Date.parse((t.task?.[key]||'').replace(' ','T')+'+08:00');
   const sec=(old('updated')-old('started'))/1000;
   if(!Number.isFinite(sec)||sec<0)return '';
   text='历史总用时 '+(sec===0?'不足 1 秒':'约 '+sec+' 秒');
 }
 return '<small class="ponyDuration" title="'+(text.startsWith('历史')?'根据旧任务起止时间估算，含等待确认':'本机实测，从任务开始到完成，含请求及工具用时，不含等待确认')+'">'+text+'</small>';
}
function ponySource(s){
 return String(s).replace(/^(视频工具 · 当前成员选中的文案或本次提供的原文 · [0-9 :\-]+) · .+$/,'$1')
}

function ponyPictureMessage(c){
 const photos=c.pics?.length;
 return photos?'图片和问题仅发给已配置的个人模型服务 模型，不搜索。请先遮挡个人信息和凭据。':c.table?'看板制表按可见数据在本机处理，其他文字制表使用个人模型服务 模型，不联网搜索。':''
}
function ponyMediaControls(c){
 const input=$('ask'),box=input.closest('.inputBox');
 if(!box)return;
 if(!$('ponyAttach')){
  box.classList.add('ponyCompose');
  const row=document.createElement('div'),tray=document.createElement('div');
  tray.id='ponyTray';tray.hidden=true;box.prepend(tray);
  row.id='ponyAttach';
  row.innerHTML=`<input type="file" hidden multiple id="ponyPicture" accept="image/jpeg,image/png,image/webp">
   <button type="button" id="ponyAddPic" title="选择 JPG、PNG 或 WebP，最多 3 张。也可在输入框粘贴截图。" aria-label="添加图片"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 4-4 3 3 5-6 5 5"/></svg>加图片</button>
   <button type="button" id="ponyMakeTable" title="将图片或文字整理成可下载的 Excel 文件" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M3 14h18M10 9v11"/></svg>做表格</button>`;
  box.insertBefore(row,$('send'));
  $('ponyAddPic').onclick=()=>{const f=$('ponyPicture');f.value='';f.click()};
  $('ponyPicture').onchange=e=>{
    const files=Array.from(e.target.files);e.target.value='';void ponyAddImages(files)
  };
  input.addEventListener('paste',e=>{
   const files=Array.from(e.clipboardData?.files||[]).filter(f=>f.type.startsWith('image/'));
   if(!files.length||!canTD())return;
   e.preventDefault();void ponyAddImages(files)
  });
  $('ponyMakeTable').onclick=()=>{
   const target=talk();if(target.busy||target.imaging||!canTD())return;
   target.table=!target.table;webPrivacy();input.focus()
  };
  tray.onclick=e=>{
   const button=e.target.closest('button[data-picture]'),target=talk();
   if(!button||target.busy||target.imaging||!canTD())return;
   const i=Number(button.dataset.picture),url=target.pics?.[i];
   if(!url)return;
   if(button.hasAttribute('data-remove')){
    target.pics.splice(i,1);webPrivacy();input.focus()
   }else popup('ponyImage','待发送的图片 '+(i+1),`<img class="ponyLargePhoto" src="${esc(url)}" alt="本次选中的图片">`)
  };
 }
 const allowed=canTD(),busy=c.busy||c.imaging||!allowed||!c.ready,pics=allowed?c.pics||[]:[];
 const tray=$('ponyTray'),hint=allowed&&ponyPictureMessage(c);
 $('ponyAttach').hidden=!allowed;
 tray.hidden=!allowed||(!pics.length&&!c.imaging);
 tray.innerHTML=pics.map((url,i)=>`<span><button type="button" data-picture="${i}" aria-label="放大图片 ${i+1}" ${busy?'disabled':''}><img alt="" src="${esc(url)}"></button><button type="button" data-picture="${i}" data-remove aria-label="移除图片 ${i+1}" ${busy?'disabled':''}>×</button></span>`).join('')+(c.imaging?'<small role="status">处理图片中…</small>':'');
 $('ponyAddPic').disabled=busy||pics.length>=3;
 $('ponyMakeTable').disabled=!!busy;
 $('ponyMakeTable').setAttribute('aria-pressed',String(!!c.table));
 $('netMode').disabled=!!(hint||busy);
 $('netTools').hidden=!!hint||!allowed;
 $('send').disabled=!!busy;
 $('send').setAttribute('aria-label',hint?(c.table?'发送并制表':'发送图片'):'发送');
 if(allowed)$('ask').placeholder=c.table?'说明要做什么表，或粘贴截图…':pics.length?'告诉小马想从图里看什么…':W.page==='td'?'想怎么改这条文案？':'和小马聊聊…';
 const note=$('privacy');note.classList.toggle('ponyDestination',!!hint);
 if(hint){note.textContent=hint;note.title=hint+(pics.length?' 图片仅用于本次识别，历史保留文字、回复和生成的文件。':'')}
}
async function ponyPhotoData(file){
 if(!/^image\/(?:jpeg|png|webp)$/i.test(file.type)||!file.size||file.size>32*1024*1024)throw Error('请选择 32 MB 以内的 JPG、PNG 或 WebP 图片。');
 const img=await createImageBitmap(file).catch(()=>{throw Error('读不到这张图片，请换一张截图或照片。')});
 const canvas=document.createElement('canvas');
 try{
  if(!img.width||!img.height||img.width*img.height>64000000)throw Error('图片尺寸过大，请裁剪后再试。');
  const scale=Math.min(1,2048/Math.max(img.width,img.height));
  canvas.width=Math.max(1,Math.round(img.width*scale));
  canvas.height=Math.max(1,Math.round(img.height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,canvas.width,canvas.height);
  // Re-encode locally without metadata. Leave enough space for three pictures in one request.
  for(const quality of [0,.92,.82,.68,.5]){
   if(!quality&&file.type==='image/jpeg')continue;
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,quality?'image/jpeg':'image/png',quality));
   if(blob&&blob.size<=Math.floor(4*1024*1024/3))return await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('图片读取失败。'));reader.readAsDataURL(blob)
   })
  }
  throw Error('图片压缩后仍太大，请裁剪后再试。')
 }finally{img.close();canvas.width=canvas.height=0}
}
async function ponyAddImages(files){
 const c=talk();if(!files.length||!canTD()||c.busy||c.imaging||!c.ready)return;
 if((c.pics?.length||0)+files.length>3)return flash('每次最多发送 3 张图片。请先移除多余的图片。');
 c.imaging=true;webPrivacy();
 try{
  const selected=[];
  for(const file of files){selected.push(await ponyPhotoData(file));if(talk()!==c||!canTD())return}
  c.pics=[...(c.pics||[]),...selected]
 }catch(e){if(talk()===c)flash(e.message)}
 finally{c.imaging=false;if(talk()===c){webPrivacy();$('ask').focus()}}
}

function ponyMarkdownCells(line){
 const s=line.trim();if(!s.includes('|'))return null;
 const cells=[];let field='';
 for(let i=s.startsWith('|')?1:0;i<s.length;i++){
  if(s[i]==='\\'&&s[i+1]==='|'){field+='|';i++;continue}
  if(s[i]==='|'){cells.push(field.trim());field=''}else field+=s[i]
 }
 if(field||!s.endsWith('|'))cells.push(field.trim());
 return cells
}
function ponyAnswerParts(content){
 const lines=String(content||'').split(/\r?\n/),out=[];let text=[],fence='';
 function flush(){if(text.length){out.push({text:text.join('\n')});text=[]}}
 for(let i=0;i<lines.length;i++){
  const line=lines[i],marker=line.trimStart().slice(0,3);
  if(marker==='```'||marker==='~~~'){if(!fence)fence=marker;else if(fence===marker)fence=''}
  if(fence||!line.includes('|')||!lines[i+1]?.includes('-')){text.push(line);continue}
  const columns=ponyMarkdownCells(line),rule=ponyMarkdownCells(lines[i+1]);
  if(!rule||!columns.length||rule.length!==columns.length||!rule.every(x=>/^:?-+:?$/.test(x))){text.push(line);continue}
  const rows=[];let j=i+2;
  for(;j<lines.length;j++){
   const row=ponyMarkdownCells(lines[j]);
   if(!row||row.length!==columns.length)break;
   rows.push(row)
  }
  if(!rows.length){text.push(line);continue}
  flush();out.push({columns,rows});i=j-1
 }
 flush();return out
}
function ponyGrid({columns,rows},limit=5){
 return `<div class="ponyGridBox" tabindex="0" role="region" aria-label="表格，可横向滚动"><table><thead><tr>${columns.map(x=>'<th scope="col">'+esc(String(x??''))+'</th>').join('')}</tr></thead><tbody>${rows.slice(0,limit).map(row=>'<tr>'+row.map(x=>'<td>'+esc(String(x??''))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`
}
function ponyGridCard(part,index='',sheet=false){
 const count=part.total??part.rows.length;
 return `<div class="ponyGridCard"><div><strong>${sheet?'Excel 预览':'表格'} · ${esc(String(count))} 行</strong>${sheet?'':ponyButton('gridZoom','展开',index)}</div>${ponyGrid(part)}
 <div>${count>5?'<small>仅预览前 5 行</small>':''}${sheet?'':ponyButton('gridSave','下载 Excel',index,'ponyGo')}</div></div>`
}
function ponyAnswer(text,index){
 const parts=ponyAnswerParts(text);
 return parts.map((p,k)=>p.columns?ponyGridCard(p,index+':'+k):esc(p.text)).join('')
}
async function ponyGridAction(op,id){
 const [i,k]=id.split(':').map(Number),c=talk(),turn=c.turns[i];
 if(!turn||turn.role!=='assistant')throw Error('请重新打开当前会话。');
 const part=ponyAnswerParts(String(turn.content||'').replace(/^(?:🐎\s*)+/u,''))[k];
 if(!part?.columns)throw Error('找不到对应的表格。');
 const {columns,rows}=part;
 if(op==='gridZoom')return popup('ponySheet','回复中的表格',`<div class="ponyGridCard ponyExpanded"><div><strong>${rows.length} 行 · ${columns.length} 列${rows.length>500?' · 仅显示前 500 行':''}</strong>${ponyButton('gridSave','下载 Excel',id,'ponyGo')}</div>${ponyGrid(part,500)}</div>`);
 const all=[columns,...rows].flat();
 if(rows.length>500||columns.length>24||all.some(s=>s.length>2000)||all.reduce((sum,s)=>sum+s.length,0)>100000)throw Error('单次下载支持 500 行、24 列、每格 2000 字、共 10 万字，请拆分后重试。');
 const result=await ponyCall('tableDownload',{id:c.id,sourceTurn:turn.id,columns,rows});
 if(c===talk()&&ponyAttached(c))return ponyDownload(result)
}
async function ponyDownload(res){
 const raw=Uint8Array.from(atob(res.data),ch=>ch.charCodeAt(0));
 const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(digest!==res.digest)throw Error('文件核对失败，请重新下载。');
 const a=document.createElement('a'),type=/\.xlsx$/i.test(res.name)?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/octet-stream';
 a.href=URL.createObjectURL(new Blob([raw],{type}));a.download=res.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function ponyFiles(files){
 return (files||[]).map(v=>`<div class="ponyFile"><strong>${esc(v.name)}</strong><small>${esc(v.ts)} · ${Math.max(1,Math.round(v.size/1024))} KB</small><div>${ponyButton('preview','打开',v.id,'ponyGo')}${ponyButton('download',/\.xlsx$/i.test(v.name)?'下载 Excel':'下载',v.id)}</div></div>`).join('')
}
function ponyTurn(t,i){
 if(t.role==='user')return `<div class="msg user">${t.imageCount?'<small class="ponySentImage">已发送 '+esc(String(t.imageCount))+' 张图片 · 原图未保存</small>':''}${esc(t.content)}</div>`;
 const text=t.content.replace(/^(?:🐎\s*)+/u,'');
 if((t.simple||t.clock)&&!t.sheet)return `<div class="msg assistant ponyPlain">🐎 ${ponyAnswer(text,i)}${ponyDuration(t)}</div>`;
 const task=t.task,web=t.web;
 const plain=!web||t.evidence||task?.files?.length||task?.events?.some(e=>e.tool==='处理视频工具文案'&&e.phase==='已核对');
 const retry=['failed','stopped','partial','interrupted'].includes(task?.status)&&!t.changed;
 const lines=[...(t.sources||[]),...(t.notes||[])];
 const body=plain?`<div class="ponyResponse">${web?'':'🐎 '}${ponyAnswer(text.replaceAll('PathPony右侧运营助手','PathPony运营助手'),i)}</div>`:'';
 return `${web?livePanel(t,i):''}<div class="msg assistant webAnswer ponyResult">${body}${t.sheet?.columns&&t.sheet?.rows?ponyGridCard(t.sheet,'',true):''}${ponyFiles(task?.files)}${t.evidence?proofLink(t):''}
 ${lines.length&&plain?`<details class="ponyLog"><summary>来源与范围 · ${esc(t.ts?.slice(5,16)||'')}</summary>${lines.map(s=>`<p>${esc(ponySource(s))}</p>`).join('')}</details>`:''}
 ${ponyLog(task)}${retry?ponyButton('retry','重试任务',String(i)):''}${ponyDuration(t)}</div>`
}
function ponyDraw(c){
 ponyFloatSync(c);
 const opened=[...$('messages').querySelectorAll('.ponyLog[open][data-run]')].map(n=>n.dataset.run);
 $('ponyHistory').hidden=!canTD();
 $('ponyHistory').setAttribute('aria-label',c.active?'历史会话和偏好，当前任务进行中':'历史会话和偏好');
 $('ponyHistory').title=c.title||'历史会话和长期偏好';
 $('messages').innerHTML=c.turns.map(ponyTurn).join('')+ponyRunning(c)+(c.error?`<div class="fault mini">${esc(c.error)} ${ponyButton('refreshChat','重新连接')}</div>`:'');
 $('messages').querySelectorAll('.ponyLog[data-run]').forEach(n=>{if(opened.includes(n.dataset.run))n.open=true});
 $('messages').querySelectorAll('[data-pony="retry"]').forEach(n=>n.disabled=c.busy);
 if(!c.ready&&!c.loading&&!c.error&&canTD()){c.area=ponyArea();void ponyRestore(c)}
}
async function ask(retry=false,rerun=null){
 const c=talk();
 if(!canTD())throw Error('只读成员不能使用小马任务。');
 if(c.busy||c.imaging)return;
 if(!c.ready)return flash('正在恢复会话，请稍后再试。');
 if(rerun?.imageCount)return flash('原图未保存，请重新选择图片后发送。');
 const images=rerun?[]:c.pics||[],table=!!(rerun?rerun.table:c.table),special=!!(images.length||table);
 const q=rerun?.content||$('ask').value.trim();
 if(!q&&!images.length)throw Error(table?'请说明要做什么表，或添加一张图片。':'请输入问题或任务。');
 if(special&&!W.me.configured){ui.back=false;return setup()}
 const last=c.turns.at(-1)?.web;
 const follow=rerun?rerun.follow:(last?{kind:last.kind,region:last.region,platforms:last.platforms,default:last.default}:null);
 const area=ponyArea();
 let context;
 if(area==='td'&&!special){
   const f=active(),s=session(f),row=s?.rows[s.at];
   context=manualRequest()||{english:row?.caption,translated:row?.translations.get(s.lang)?.caption,language:s?.lang,status:f?.status,mode:row?.mode,progress:f?.stage};
 }
 ponyPick(c);c.busy=true;c.synced=false;c.error='';c.disconnected=false;
 const draft=c.draft;c.draft=rerun?draft:'';chatView();
 try{
  const task=await ponyCall(W.me.configured?'start':'clock',{id:c.id||'',area,question:q,mode:special?'off':webMode(),follow:special?null:follow,context,
    ...(special?{images,table,...(table&&rerun?.sourceTurn?{sourceTurn:rerun.sourceTurn}:{})}:{}),
    filters:W.filters||{},version:W.report?.version||''});
  if(!ponyAttached(c))return;
  if(!task){c.busy=false;c.draft=draft;chatView();ui.back=false;return setup()}
  if(special&&!rerun){c.pics=[];c.table=false;if(c===talk())webPrivacy()}
  c.id=task.id;c.active={id:task.run,plan:[],events:[]};c.signature='';ponySaveFocus(c);await ponyRead(c);
 }catch(e){
  if(!ponyAttached(c))return;
  c.busy=false;c.draft=draft;c.error=e.message;if(c===talk())chatView()
 }
}
function ponySynopsis(summary){
 const labels={goals:'任务目标',facts:'结论与数字',sources:'引用来源',documents:'已保存成果',pending:'待核对事项',errors:'近期错误'};
 return Object.entries(labels).filter(([k])=>summary?.[k]?.length).map(([k,name])=>`<h4>${name}</h4>${summary[k].map(t=>`<p>${esc(ponySource(t))}</p>`).join('')}`).join('')
}
async function ponyHistory(section='chats'){
 const c=talk(),who=W.me.user.id;
 const z=await ponyCall('list');if(W.me?.user.id!==who||W.exiting)return;
 ui.ponyList=z;
 const head=`<div class="ponyLine">${[['chats','历史会话'],['prefs','个人偏好'],['summary','摘要与记录']].map(([key,name])=>ponyButton(key,name,'',section===key?'ponyGo':'')).join('')}</div>`;
 let body='';
 if(section==='chats'){
  body=`<div class="ponyLine"><p class="aiNote">仅本人可见 · 按最近更新时间排序</p>${ponyButton('new','＋ 新对话')}</div>`;
  body+=z.items.map(v=>`<div class="ponyItem"><button class="ponyTitle" data-pony="open" data-id="${v.id}"><b>${esc(v.title)}</b><small>${v.active?'进行中 · ':''}${v.area==='td'?'视频工具':'工作台'} · ${esc(v.changed)} ${v.compressed?'· 已压缩':''}${v.id===c.id?' · 当前':''}</small></button>${v.active?'':ponyButton('rename','重命名',v.id)+ponyButton('delete','删除',v.id,'ponyStop')}</div>`).join('')||'<p>还没有历史会话。发送第一条任务后会自动保存。</p>';
 }else if(section==='prefs'){
  body=`<p class="aiNote">本人各会话共用，最多 24 条。对小马说「记住我喜欢先结论后依据」也可以添加。</p>
  <div class="ponyLine"><input id="ponyPref" maxlength="160" placeholder="希望小马记住的偏好" aria-label="个人偏好">${ponyButton('add','保存偏好','','ponyGo')}</div>
  ${z.memories.map(v=>`<div class="ponyItem"><span>${esc(v.content)}</span>${ponyButton('forget','移除',v.id)}</div>`).join('')}${z.memories.length?ponyButton('forget','清空偏好','','ponyStop'):''}`
 }else{
  body=(ponySynopsis(c.summary)||'<p class="aiNote">当前会话尚未压缩。达到上下文预算后会自动整理，保留全部原文。</p>')+'<h4>本人近期操作</h4>'+z.log.map(x=>`<p class="aiNote">${esc(x.ts)}　${esc(x.action)}</p>`).join('')
 }
 popup('ponyHistory','小马会话',head+`<div class="ponyBody">${body}</div>`)
}
function ponyCell(v){return typeof v==='string'&&v.startsWith('https://')?publicLink(v,'查看来源','核对来源','netSource'):esc(String(v??'—'))}
async function ponyFile(op,id){
 const c=talk(),res=await ponyCall(op==='preview'?'file':'download',{id:c.id,file:id});
 if(!ponyAttached(c)||c!==talk())return;
 if(op==='download')return ponyDownload(res);
 const v=res.view;
 popup('ponyDoc',v.title,`<div class="ponyLine"><small>${esc(v.created)} · 北京时间</small>${ponyButton('download','下载原文件',id,'ponyGo')}</div>
 <p>${esc(v.goal)}</p><div class="ponyResponse">${esc(v.answer)}</div>
 ${v.tables.map(table=>`<h4 class="ponyDocHeading">${esc(table.name)}</h4><div class="ponyTable" tabindex="0"><table><thead><tr>${table.columns.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>${table.rows.map(r=>'<tr>'+r.map(v=>'<td>'+ponyCell(v)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`).join('')}
 <h4 class="ponyDocHeading">来源与范围</h4>${v.sources.map(x=>'<p class="aiNote">'+esc(x)+'</p>').join('')}`)
}
async function ponyAct(op,id){
 const c=talk();
 if(['chats','prefs','summary'].includes(op))return ponyHistory(op);
 if(op==='new')return ponyNext();
 if(op==='open'){
   clearTimeout(c.timer);const n=ponyPick(ponyNew());Object.assign(n,{id,area:ponyArea(),loading:true,ready:false});
   ui.chat.set(n.key,n);closePanel();chatView();return ponyRead(n)
 }
 if(op==='rename'){
  const old=ui.ponyList.items.find(v=>v.id===id);if(!old)return;
  popup('ponyRename','重命名会话',`<div class="ponyLine"><input id="ponyName" aria-label="会话名称" maxlength="60" value="${esc(old.title)}">${ponyButton('setName','保存',id,'ponyGo')}</div>`);$('ponyName').select();return
 }
 if(op==='setName'||op==='add'){
   const text=$(op==='setName'?'ponyName':'ponyPref').value.trim();
   await ponyCall(op==='add'?'preference':'rename',{id,text});
   if(op==='setName'&&c.id===id){c.title=text;chatView()}
   return ponyHistory(op==='add'?'prefs':'chats')
 }
 if(op==='delete'||op==='forget'){
    const z=await ponyCall(op,{id});if(!z.confirm||!confirm(z.confirm))return;
    await ponyCall(op,{id,nonce:z.nonce,approve:true});
    if(op==='delete'){
      for(const [key,old] of ui.chat)if(old.id===id){clearTimeout(old.timer);ui.chat.delete(key)}
      if(c.id===id)ponyNext()
    }
    return ponyHistory(op==='forget'?'prefs':'chats')
 }
 if(op==='download'||op==='preview')return ponyFile(op,id);
 if(op==='gridZoom'||op==='gridSave')return ponyGridAction(op,id);
 if(op==='refreshChat'){
   c.error='';if(c.id)return ponyRead(c);c.ready=false;return ponyRestore(c)
 }
 if(op==='retry'){
   const previous=c.turns[Number(id)-1];
   if(previous?.role==='user')return ask(false,previous);
 }
 if(['yes','no','stop'].includes(op)&&c.active){
   const args={id:c.id,run:c.active.id};
   if(op!=='stop'){args.nonce=id;args.approve=op==='yes'}
   clearTimeout(c.timer);
   try{await ponyCall(op==='stop'?'stop':'confirm',args)}finally{await ponyRead(c)}
 }
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('button[data-pony]');if(!el||el.disabled)return;
 el.disabled=true;
 try{await ponyAct(el.dataset.pony,el.dataset.id||'')}catch(e){flash(e.message)}
 finally{if(el.isConnected)el.disabled=false}
});


// Companion actions are independent of the full assistant and never invoke the task runner.
// Synthesized locally on the click. No audio files, speech, or microphone access.
function petFireSound(){
 let audio;
 const stop=()=>{if(audio&&audio.state!=='closed')audio.close().catch(()=>{})};
 try{
  audio=new AudioContext();
  if(audio.state==='suspended')audio.resume().catch(stop);
  const master=audio.createGain(),noise=audio.createBuffer(1,audio.sampleRate,audio.sampleRate);
  master.gain.value=.16;master.connect(audio.destination);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
  function note(type,f,to,length,volume,delay=0){
   const t=audio.currentTime+delay,g=audio.createGain();
   g.gain.setValueAtTime(.0001,t);
   g.gain.exponentialRampToValueAtTime(volume,t+Math.min(.024,length*.17));
   g.gain.exponentialRampToValueAtTime(.0001,t+length);
   g.connect(master);
   let src;
   if(type==='noise'){
    src=audio.createBufferSource();src.buffer=noise;
    const filter=audio.createBiquadFilter();filter.type='lowpass';filter.frequency.value=f;
    src.connect(filter);filter.connect(g)
   }else{
    src=audio.createOscillator();src.type=type;
    src.frequency.setValueAtTime(f,t);src.frequency.exponentialRampToValueAtTime(to,t+length);
    src.connect(g)
   }
   src.start(t);src.stop(t+length)
  }
  return {stop,play(i,explode){
   if(audio.state==='closed')return;
   if(!explode){
    note('sine',370+i*17,1600,.56,.19);
    note('triangle',165+i*12,635,.39,.26,.074);return
   }
   note('sine',176,42,.63,.86);
   note('noise',1850,0,.55,.66);
   const key=[659,784,523,988,587,880,1175,1047,1319][i];
   for(let j=0;j<5;j++){
    const at=.07+j*.066;
    note('noise',5400,0,.075,.25,at);
    note('sine',key*(1+j%3*.5),key*(j%2 ? .52 : 1.2),.18,.13,at)
   }
  }}
 }catch{stop();return {stop,play(){}}}
}
function petFireworks(reduce){
 const canvas=document.createElement('canvas');
 canvas.id='petFireworks';canvas.setAttribute('aria-hidden','true');
 const ctx=canvas.getContext('2d');
 if(!ctx)return;
 const sound=petFireSound();
 document.body.append(canvas);
 const w=innerWidth,h=innerHeight,s=Math.min(w,h),dpr=Math.min(devicePixelRatio||1,1.4,2100/w);
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 ctx.scale(dpr,dpr);ctx.lineCap='round';
 const colors=['#ff4979','#53ffe9','#fcb943','#77adff','#ff79ff','#fff58b'];
 const bursts=[[.23,.33,.59],[.76,.4,.96],[.47,.22,1.35],[.14,.56,1.84],[.85,.26,2.14],[.62,.5,2.54],[.31,.32,2.93],[.8,.55,3.28],[.5,.37,3.58]].map(([x,y,start],i)=>{
  const count=i===8?195:120;
  const stars=Array.from({length:count},(_,j)=>{
   const angle=Math.PI*2*(j+Math.random()*.75)/count,v=s*(i===8? .6:.45)*(j%3===0 ? .54 : .76+.25*Math.random());
   return [Math.cos(angle)*v,Math.sin(angle)*v,colors[(i+(j%3===0?3:0))%colors.length],1+Math.random()*.56]
  });
  return {x:x*w,y:y*h,start,stars}
 });
 const curve=a=>1-Math.exp(-2.5*a);
 const fade=ctx.createLinearGradient(0,0,0,h);
 fade.addColorStop(0,'#07132a');fade.addColorStop(1,'#271341');
 return {
  stop(){canvas.remove();sound.stop()},
  draw(t){
   ctx.clearRect(0,0,w,h);
   ctx.globalCompositeOperation='source-over';
   const alpha=Math.max(0,Math.min(1,t*3.7,(5.2-t)*1.85));
   ctx.globalAlpha=alpha*.77;ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);
   ctx.globalCompositeOperation='lighter';
   bursts.forEach((b,i)=>{
    const {x,y,start,stars}=b,age=t-start;
    if(age<-.59||age>1.6)return;
    if(!b.launched){b.launched=true;sound.play(i,false)}
    if(age<0){
     if(reduce)return;
     const p=1+age/.59,rocket=u=>[x+Math.sin(u*7)*s*.024,(h+9)+(y-h-9)*u*(1.68-.68*u)];
     const [px,py]=rocket(p),[tx,ty]=rocket(p-.16);
     const tail=ctx.createLinearGradient(tx,ty,px,py);
     tail.addColorStop(0,'#ff963700');tail.addColorStop(1,'#fff7bf');
     ctx.globalAlpha=alpha;ctx.strokeStyle=tail;ctx.lineWidth=5;
     ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(px,py);ctx.stroke();
     return
    }
    if(!b.burst){b.burst=true;sound.play(i,true)}
    const a=reduce ? .51 : age,prev=Math.max(0,a-.115),r=curve(a),before=curve(prev);
    const gravity=s*.115,sky=y+gravity*a*a,back=y+gravity*prev*prev;
    const strength=alpha*Math.min(1,age*12,Math.max(0,(1.6-age)*2.5));
    const halo=ctx.createRadialGradient(x,y,0,x,y,s*.34);
    halo.addColorStop(0,colors[i%6]);halo.addColorStop(1,'#00000000');
    ctx.globalAlpha=strength*(.21+.57*Math.exp(-6*a));ctx.fillStyle=halo;ctx.fillRect(x-s*.34,y-s*.34,s*.68,s*.68);
    ctx.fillStyle='#fffce6';
    for(const [dx,dy,color,life] of stars){
     if(age>=life)continue;
     const ox=x+dx*before,oy=back+dy*before,px=x+dx*r,py=sky+dy*r;
     const bright=strength*Math.min(1,(life-age)*2);
     ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(ox,oy);ctx.lineTo(px,py);
     ctx.globalAlpha=bright*.21;ctx.lineWidth=8;ctx.stroke();
     ctx.globalAlpha=bright;ctx.lineWidth=2.6;ctx.stroke();
     ctx.fillRect(px-1.7,py-1.7,3.4,3.4)
    }
   })
  }
 }
}
function ponyFloatSync(chat){
 const shell=$('shell'),rail=$('assistant');
 if(!shell||!rail)return;
 let button=$('ponyFloat');
 if(!button){
  button=document.createElement('button');
  button.type='button';button.id='ponyFloat';button.hidden=true;
  button.setAttribute('aria-label','和小马聊聊，拖动换位置，右下角调大小，Home 复位');
  button.setAttribute('aria-controls','petPanel');button.setAttribute('aria-expanded','false');
  button.innerHTML='<span id="petLook"></span><span id="petEgg" aria-hidden="true"><i>★</i></span><i class="petSize" title="拖动调整大小"></i><i class="petTears"></i>';
  shell.append(button);
  if(!window.arkDress?.mount)$('petLook').innerHTML='<img src="./pony.webp" draggable="false" alt="">';
  const panel=document.createElement('section');
  panel.id='petPanel';panel.hidden=true;panel.setAttribute('aria-label','和小马聊聊');
  panel.innerHTML='<header><strong>和小马聊聊</strong><button type="button" data-pet="close" aria-label="关闭气泡">×</button></header>'+
   '<div id="petAnswer" role="status" aria-live="polite">你好呀！想和我聊点什么？</div>'+
   '<form id="petTalk"><input type="text" maxlength="300" autocomplete="off" aria-label="给小马发消息" placeholder="随便聊聊…"><button type="submit">发送</button></form>'+
   '<small id="petMode"></small><div class="petMenu"><button data-pet="flip" title="翻个跟斗">翻个跟斗</button><button data-pet="egg">彩蛋</button><button data-pet="fire" title="有音效，按 Esc 结束">放个烟花</button><button data-pet="dress">换装</button><button data-pet="hide">隐藏</button></div>'+
   '<label>大小<input type="range" min="52" max="168" step="2" title="小马大小" aria-label="小马大小"><button data-pet="reset">复位</button></label>';
  const bye=document.createElement('div');bye.id='petBye';bye.hidden=true;bye.textContent='呜呜呜，拜拜了用户';bye.setAttribute('role','status');
  const recall=document.createElement('button');
  recall.id='petRecall';recall.type='button';recall.hidden=true;recall.textContent='召回小马';
  const expand=document.createElement('button');
  expand.type='button';expand.id='analysisTab';expand.title="展开小马助手";expand.setAttribute("aria-label",expand.title);
  expand.innerHTML='<img src="./pony.webp" alt=""><span>助手</span>';
  expand.setAttribute('aria-controls','assistant');
  expand.addEventListener('click',()=>{close();displayAI(true);if(!$('localTeam'))$('ask')?.focus({preventScroll:true})});
  shell.append(panel,bye,recall,expand);
  const form=$('petTalk'),input=form.querySelector('input'),send=form.querySelector('button'),answer=$('petAnswer'),scale=panel.querySelector('[type=range]');
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaultSize=104;
  let drag=null,suppress=false,uid=null,away=false,running=false,appear=null,stopShow=null,serial=0,size=defaultSize;
  const key=()=> 'ark.pony.floating.v1.'+uid;
  const clamp=(n,max)=>Math.max(0,Math.min(max,n));
  const storeValue=(k,v)=>{try{localStorage.setItem(key()+k,JSON.stringify(v))}catch{}};
  const read=k=>{try{return JSON.parse(localStorage.getItem(key()+k))}catch{return null}};
  function adjust(n){
   size=Math.min(168,Math.max(52,Math.round(n||defaultSize)));
   button.style.setProperty('--petSize',size+'px');
   scale.value=size;
   rail.style.setProperty('--petSize',size+'px')
  }
  function bounds(){
   const top=($('localTeam')?.offsetHeight||0)+8;
   return [Math.max(0,innerWidth-button.offsetWidth-16),Math.max(0,innerHeight-button.offsetHeight-8-top),top]
  }
  function bubble(node){
   if(node.hidden)return;
   const r=button.getBoundingClientRect(),w=node.offsetWidth,h=node.offsetHeight;
   const top=($('localTeam')?.offsetHeight||0)+8;
   const side=r.left>w+18?r.left-w-10:r.right+w+18<innerWidth?r.right+10:r.left+(r.width-w)*.5;
   const y=side>=r.right||side+w<=r.left?r.top+r.height*.5-h*.5:r.top>h+10?r.top-h-10:r.bottom+10;
   node.style.left=Math.max(8,Math.min(innerWidth-w-8,side))+'px';
   node.style.top=Math.max(top,Math.min(innerHeight-h-8,y))+'px';
  }
  function place(left,top,save=false){
   const [w,h,margin]=bounds(),x=clamp(left-8,w),y=clamp(top-margin,h);
   button.style.left=(x+8)+'px';button.style.top=(y+margin)+'px';
   if(save)storeValue('',[x/(w||1),y/(h||1)]);
   bubble(panel);bubble(bye)
  }
  function close(){
   panel.hidden=true;button.setAttribute('aria-expanded','false');
  }
  function open(){
   if(away||running)return;
   $('petMode').textContent=$('localTeam')||!canTD()?'本机简答 · 不联网':W.me.configured?'仅发本条给个人模型，最多回复 50 字':'本机简答 · 配置个人模型后可自由聊天';
   panel.querySelector('[data-pet=dress]').hidden=!window.arkDress?.open;
   panel.hidden=false;button.setAttribute('aria-expanded','true');
   bubble(panel);input.focus({preventScroll:true})
  }
  function dock(){
   shell.classList.toggle('petAway',away);
   recall.hidden=!away;
   expand.hidden=shell.hidden||!W.me?.user||getComputedStyle(rail).display!=='none';
   button.hidden=Boolean(shell.hidden||!W.me?.user||away);
   if(button.hidden){stopShow?.();rail.classList.remove('ponyHome');close();return}
   button.restorePosition()
  }
  function reset(){
   storeValue('',null);storeValue('.size',null);adjust(defaultSize);button.restorePosition()
  }
  button.restorePosition=()=>{
   if(drag||running||button.hidden)return;
   const [w,h,top]=bounds(),pos=read('');
   const free=Array.isArray(pos)&&pos.length===2&&pos.every(Number.isFinite);
   const visible=getComputedStyle(rail).display!=='none';
   rail.classList.toggle('ponyHome',visible&&!free);
   if(free)place(pos[0]*w+8,pos[1]*h+top);
   else if(visible){
    const rect=rail.getBoundingClientRect(),composer=rail.querySelector('.ask')?.getBoundingClientRect();
    const bottom=composer?.height?composer.top:rect.bottom-16;
    place(rect.right-button.offsetWidth-22,Math.max(rect.top+90,bottom-button.offsetHeight-8))
   }else{
    const page=$('work')&&!$('work').hidden&&W.page==='td'?$('work'):$('page');
    const controls=[...page.querySelectorAll('button,input,textarea,select,a,[role=button]')].map(n=>n.getBoundingClientRect());
    const safe=y=>!controls.some(r=>r.width&&r.right>w-10&&r.bottom>y&&r.top<y+button.offsetHeight);
    place(w-10,[h-20,h-115,h-210,innerHeight*.42,innerHeight*.27].find(y=>y>8&&safe(y))??h-20)
   }
  };
  button.update=()=>{
   if(uid!==W.me?.user?.id){
    stopShow?.();serial++;uid=W.me?.user?.id;close();
    away=read('.away')===true;
    const savedSize=Number(read('.size'));
    adjust(savedSize===78&&!read('.sized')?defaultSize:savedSize);
    input.value='';send.disabled=false;answer.textContent='你好呀！想和我聊点什么？';
    window.arkDress?.mount()
   }
   dock()
  };
  button.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0||running)return;
   suppress=false;
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:button.offsetLeft,top:button.offsetTop,size,resize:e.target.classList.contains('petSize')};
   button.setPointerCapture(e.pointerId)
  });
  button.addEventListener('pointermove',e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
   if(!suppress&&Math.hypot(dx,dy)<4)return;
   suppress=true;
   if(drag.resize)adjust(drag.size+Math.round((dx+dy)/2));
   else button.classList.add('moving');
   place(drag.left+(drag.resize?0:dx),drag.top+(drag.resize?0:dy));
  });
  function release(e){
   if(!drag||drag.id!==e.pointerId)return;
   if(drag.resize){storeValue('.size',size);storeValue('.sized',true);suppress=true}
   drag=null;button.classList.remove('moving');
   if(suppress){place(button.offsetLeft,button.offsetTop,true);rail.classList.remove('ponyHome')}
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,release);
  button.addEventListener('keydown',e=>{
   if(running)return;
   if(e.key==='Home'){e.preventDefault();e.stopPropagation();return reset()}
   const delta={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
   if(!delta)return;
   e.preventDefault();e.stopPropagation();
   const n=e.shiftKey?40:10;
   place(button.offsetLeft+n*delta[0],button.offsetTop+n*delta[1],true);rail.classList.remove('ponyHome')
  });
  button.addEventListener('click',e=>{
   if(e.detail&&suppress){suppress=false;return}
   panel.hidden?open():close()
  });
  document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!panel.contains(e.target)&&!button.contains(e.target))close()},true);
  panel.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){close();button.focus()}});
  scale.addEventListener('input',()=>{
   adjust(+scale.value);storeValue('.size',size);storeValue('.sized',true);button.restorePosition()
  });
  function simple(q){
   if(/^(hi|hello|你好|嗨|在吗|小马)[!！?？。~]*$/i.test(q))return '我在呢！今天过得怎么样？';
   if(/现在几点|几点了|现在时间/.test(q))return '北京时间 '+new Date().toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'});
   if(/看板|播放|涨粉|粉丝|发布量/.test(q)&&W.report?.overall){
    const g=W.report.overall;
    return '当前看板净涨粉 '+sign(g.net)+'，新增播放 '+fn(g.added_views)+'。'
   }
   return ''
  }
  form.addEventListener('submit',async e=>{
   e.preventDefault();e.stopPropagation();
   const q=input.value.trim();if(!q||send.disabled||running)return;
   if(/^翻个跟[头斗]$/.test(q)){input.value='';return perform('flip')}
   if(q==='放个烟花'||q==='彩蛋'){input.value='';return perform(q==='彩蛋'?'egg':'fire')}
   const ticket=++serial;send.disabled=true;answer.textContent='我想想…';input.value='';
   try{
    let reply=simple(q);
    if(!reply)reply=$('localTeam')||!canTD()?'本机预览里可以问我时间，或说「看看今天的看板」。':await ponyCall('pet',{question:q});
    if(ticket!==serial)return;
    const chars=Array.from(String(reply||'我在呢！'));
    answer.textContent=chars.length>50?chars.slice(0,49).join('')+'…':chars.join('')
   }catch{if(ticket===serial)answer.textContent='暂时无法回答。请检查内容中是否有敏感信息，或稍后再试。'}
   finally{if(ticket===serial){send.disabled=false;bubble(panel)}}
  });
  // Travel between the four corners in order, starting at the nearest one.
  function performancePath(kind,r){
   const ox=r.left+r.width/2,oy=r.top+r.height/2;
   const pad=r.width*.6+6,w=Math.max(0,innerWidth-pad*2),h=Math.max(0,innerHeight-pad*2);
   const points=[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>[x*w+pad,y*h+pad]);
   const dist=p=>Math.hypot(p[0]-ox,p[1]-oy);
   const first=points.reduce((a,p,i)=>dist(p)<dist(points[a])?i:a,0);
   const jumps=[[.49,.24],[.22,1],[0,.34],[.51,1],[1,.31],[.65,1],[.11,.27],[.34,1],[.81,.42]].map(([x,y])=>[pad+x*w,pad+y*h]);
   const path=[[ox,oy],...(kind==='egg'?jumps:Array.from({length:5},(_,i)=>points[(first+i)%4])),[ox,oy]];
   const weights=path.slice(1).map(([x,y],i)=>Math.max(1,Math.sqrt(Math.hypot(x-path[i][0],y-path[i][1])/Math.max(w,h,1))+.15));
   const total=weights.reduce((a,b)=>a+b,0);
   return u=>{
    let i=0,t=u*total;
    while(i<weights.length-1&&t>weights[i])t-=weights[i++];
    const v=Math.min(1,t/weights[i]),arc=4*v*(1-v);
    const [ax,ay]=path[i],[bx,by]=path[i+1];
    let x=ax+v*(bx-ax),y=ay+v*(by-ay),squash=0;
    if(kind==='flip'){
     const lift=.12*Math.min(w,h)*arc;
     if(ay===by)y+=ay>innerHeight/2?-lift:lift;
     if(ax===bx)x+=ax>innerWidth/2?-lift:lift
    }else{
     y-=arc*Math.min(.235*h,Math.max(0,Math.min(ay,by)-pad)+Math.abs(by-ay)*.22);
     squash=(ay===pad+h?(1-v)**8:0)+(by===pad+h?v**8:0)
    }
    return [x-ox,y-oy,squash]
   }
  }
  function perform(kind){
   if(running||drag||away||button.hidden)return;
   close();running=true;
   appear?.cancel();
   const reduce=reduced(),duration={flip:4.5,egg:5.8,fire:5.2}[kind];
   const start=performance.now(),egg=$('petEgg'),path=performancePath(kind,button.getBoundingClientRect());
   let frame,fire;
   button.dataset.show=kind;
   function stop(){
    if(stopShow!==stop)return;
    cancelAnimationFrame(frame);fire?.stop();stopShow=null;running=false;
    delete button.dataset.show;
    button.style.removeProperty('transform');egg.style.removeProperty('opacity');
    button.restorePosition()
   }
   stopShow=stop;
   if(kind==='fire')fire=petFireworks(reduce);
   function draw(now){
    const t=Math.max(0,(now-start)/1000),p=t/duration;
    if(p>=1||!W.me?.user||W.exiting||button.hidden||document.body.classList.contains('viewScenery'))return stop();
    if(kind==='fire')fire?.draw(t);
    else{
     const phase=kind==='egg'?clamp((t-.8)/4.5,1):p;
     const [x,y,squash]=reduce?[0,0,0]:path(phase);
     let angle=10*p,zoom=1+.12*Math.sin(Math.PI*p);
     if(kind==='egg'){
      const spin=clamp(t/.86,1),end=clamp((t-5.3)/.5,1);
      egg.style.opacity=clamp(Math.min((t-.45)*3,(duration-t)*3),1);
      angle=4*spin**1.5+3*phase+end;
      zoom=1+.12*Math.sin(spin*Math.PI)+.1*Math.sin(phase*Math.PI)
     }
     button.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+(zoom+squash*.17)+','+(zoom-squash*.22)+') rotate('+(reduce?0:angle)+'turn)'
    }
    frame=requestAnimationFrame(draw)
   }
   frame=requestAnimationFrame(draw)
  }
  window.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&stopShow){e.preventDefault();e.stopImmediatePropagation();stopShow()}
  },true);
  window.addEventListener('resize',()=>stopShow?.());
  window.addEventListener('pagehide',()=>stopShow?.());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopShow?.()});
  async function goodbye(){
   if(running)return;
   running=true;close();appear?.cancel();
   const who=uid;
   button.classList.add('petCrying');bye.hidden=false;bubble(bye);
   await new Promise(resolve=>setTimeout(resolve,reduced()?760:1450));
   bye.hidden=true;
   const r=button.getBoundingClientRect();
   const x=innerWidth-r.right-12,y=($('localTeam')?.offsetHeight||0)+8-r.top;
   if(!reduced()&&who===uid){
    const frames=[];
    for(let i=0;i<=50;i++){
     const t=i/50,bounce=Math.abs(Math.sin(t*Math.PI*7)),scale=1-Math.pow(t,4)*.88;
     frames.push({transform:'translate('+x*t+'px,'+(y*t-bounce*14)+'px) rotate('+(Math.sin(t*32)*9)+'deg) scale('+scale+')',opacity:Math.min(1,(1-t)*6)})
    }
    await button.animate(frames,{duration:1200,easing:'ease-in'}).finished.catch(()=>{})
   }
   running=false;button.classList.remove('petCrying');
   if(who!==uid)return;
   away=true;storeValue('.away',true);dock();recall.focus({preventScroll:true})
  }
  recall.addEventListener('click',()=>{
   away=false;storeValue('.away',false);dock();button.focus({preventScroll:true});
   if(!reduced())appear=button.animate([{transform:'scale(.15)'},{transform:'scale(1.1)'},{transform:'scale(1)'}],{duration:420})
  });
  panel.addEventListener('click',e=>{
   const op=e.target.closest('[data-pet]')?.dataset.pet;
   if(!op)return;
   e.preventDefault();e.stopPropagation();
   if(running)return;
   if(op==='close'){close();button.focus()}
   if(op==='dress'){close();window.arkDress?.open()}
   if(op==='hide')void goodbye();
   if(['flip','egg','fire'].includes(op))perform(op)
   if(op==='reset')reset()
  });
  new MutationObserver(()=>ponyFloatSync()).observe(shell,{attributes:true,attributeFilter:['class','hidden']});
  window.addEventListener('resize',()=>ponyFloatSync());
  if(window.ResizeObserver){
   const observer=new ResizeObserver(()=>button.restorePosition());
   observer.observe(rail);
   const ask=rail.querySelector('.ask');if(ask)observer.observe(ask)
  }
 }
 if(chat)button.dataset.state=chat.active?.confirmation?'confirm':chat.busy?'busy':'ready';
 button.title='点我聊天，拖动换位置，拖右下角调大小';
 button.update()
}

function usagePending(p){return p.usage_state==='queued'||p.usage_state==='sent'}
function usageNote(p){
 if(usagePending(p))return (p.usage_target?'暂停':'恢复')+'待同步';
 if(['failed','rejected','conflict'].includes(p.usage_state))return '未生效，请刷新后重试';
 return p.paused?'保留历史 · 已停止采集':p.issue||'';
}
function personActions(x){
 if(!x.id)return boss()?wbtn('profile:'+x.reg_id,'补全','minor'):'';
 const detail=wbtn('profile:'+x.reg_id,'资料','minor');
 if(x.profile_only)return detail;
 const title=x.label||x.handle;
 const label=x.paused?'恢复使用':'暂停使用';
 const pause=x.archived||W.me.user.role==='reader'?'':wbtn('usage:'+x.id,usagePending(x)?'待同步':label,'minor usageBtn'+(x.paused?' resumeBtn':''),!x.can_pause||usagePending(x),!x.can_pause?'请先同步支持暂停的团队版本':label+'「'+title+'」 · '+(x.paused?'从下一轮继续采集':'停止后续采集，账号和历史保留'));
 const scope=W.me.collector?'团队登记':'仅本机，团队采集不变';
 const archive=!boss()?'':x.archived&&x.source_archived?'<small>由采集机恢复</small>':wbtn((x.archived?'recoverOne:':'archiveOne:')+x.id,x.archived?'移回列表':'归档','minor archiveOne'+(x.archived?' recoverOne':''),usagePending(x),scope+' · 保留历史记录');
 return '<div class="personActions">'+detail+pause+archive+'</div>';
}
function refreshPeopleRows(){
 if(W.page!=='people'||!$('personQuery'))return;
 const scroll=$('peopleRows').querySelector('.sheetTable');
 const top=scroll?.scrollTop||0,left=scroll?.scrollLeft||0;
 peopleRows(W.personPage);
 $('peopleRows').querySelector('.sheetTable')?.scrollTo(left,top);
}
async function changeUsage(id){
 const x=W.me.people.find(p=>p.id===id);
 if(!x?.can_pause||usagePending(x)||W.changingPerson)return;
 W.changingPerson=true;
 try{
  const result=await workAPI('business',{action:'pauseAccount',aid:id,epoch:x.pause_epoch,paused:!x.paused,identity:[x.platform,x.handle,x.public_handle]});
  W.chosen.delete(id);
  flash(result.message);
 }finally{
  W.changingPerson=false;
  if(await syncMe())refreshPeopleRows();
 }
}
function peopleViews(status){
 const a=directoryRows(),arch=a.filter(p=>p.archived).length,paused=a.filter(p=>!p.archived&&p.paused).length;
 const count=a.length-arch,drafts=W.me.drafts?.length||0;
 $('personCounts').textContent=registrationCounts(count,drafts);
 const view=['paused','archived'].includes(status)?status:'live';
 $('usageTabs').innerHTML=[['live','账号列表',count+drafts],['paused','已暂停',paused],['archived','归档仓库',arch]].map(([key,title,n])=>wbtn('peopleView:'+key,title+' <b>'+n+'</b>','usageTab'+(view===key?' current':''))).join('');
 $('usageHelp').textContent=view==='archived'?'归档账号不再采集。移回列表后保留原暂停状态。':(W.me.collector?'暂停立即对全队生效':'团队账号由采集机确认后全队生效')+'，保留账号和历史。';
 clearTimeout(W.usageTimer);
 if(a.some(usagePending))W.usageTimer=setTimeout(async()=>{
  if(W.page!=='people'||!$('personQuery'))return;
  try{if(!W.changingPerson&&await syncMe())refreshPeopleRows()}catch{flash('暂时无法读取同步状态，请稍后刷新。')}
 },8000);
}
async function changeOnePerson(id,archive){
 const x=W.me.people.find(r=>r.id===id);
 if(!boss()||!x||!!x.archived===archive||W.changingPerson)return;
 W.changingPerson=true;
 try{
  await workAPI('roster',{edit:archive?'archive':'recover',ids:[id]});
  W.chosen.delete(id);
  if(archive&&+W.filters.aid===id)W.filters.aid=0;
  if(!await syncMe())return;
  if(W.page==='people'&&$('personQuery')){
   const scroll=$('peopleRows').querySelector('.sheetTable');
   const top=scroll?.scrollTop||0,left=scroll?.scrollLeft||0;
   const n=W.me.people.filter(p=>!p.archived).length,m=W.me.drafts?.length||0;
   if($('personCounts'))$('personCounts').textContent=registrationCounts(n,m);
   peopleRows(W.personPage);
   $('peopleRows').querySelector('.sheetTable')?.scrollTo(left,top);
  }
  flash((archive?'已归档':'已恢复')+'「'+(x.label||x.handle)+'」'+(x.origin==='团队同步'?'，仅对本机生效。':'。')+(archive?'可在「归档仓库」移回列表。':''));
 }finally{W.changingPerson=false}
}
function registrationCounts(n,m){return (n+m)+' 个账号 · '+directoryRows().filter(p=>!p.archived&&!p.paused).length+' 个使用中'+(m?' · '+m+' 个待核对':'')}
function peoplePage(){
 W.chosen.clear();
 const current=directoryRows().filter(p=>!p.archived),pending=W.me.drafts||[];
 const owner=boss();
 $('page').innerHTML=panelTitle('账号管理','<span id="personCounts">'+registrationCounts(current.length,pending.length)+'</span>',owner?(W.me.alignment?wbtn('registrationDiff','核对飞书登记'):'')+(W.me.historical?wbtn('ledger','历史库'):'')+wbtn('register',I('plus')+'登记账号','btn primary'):'')+
 `<section class="card section peopleCard"><div class="usageNav"><div id="usageTabs" aria-label="账号分类"></div><small id="usageHelp"></small>${wbtn('usageRefresh','刷新','minor')}</div><div class="fullRow peopleFind"><input id="personQuery" class="searchBox" placeholder="搜索账号名称、平台账号或负责人" aria-label="搜索账号"><select id="personPlat" aria-label="账号平台"><option value="">全部平台</option>${platformOptions('')}<option value="facebook">Facebook</option></select>
 <select id="personOwner" aria-label="负责人">${options([['','全部负责人'],['!','未填写'],...Array.from(new Set([...current,...pending,...W.me.people].map(p=>p.owner).filter(Boolean))).sort().map(x=>[x,x])],W.personOwner||'')}</select>
 <select id="personStatus" aria-label="账号状态">${options([['live','全部状态'],['board','使用中'],['check','待核对'],['paused','已暂停'],['archived','归档仓库']],W.personStatus||'live')}</select></div>
 <div class="bar peopleTools"><span class="sub" id="peopleTotal"></span><div class="fill"></div><div id="multi" class="fullRow"></div></div>
 <div id="peopleRows"></div><div id="personPages" class="fullRow"></div></section>`;
 $('personQuery').oninput=$('personPlat').onchange=$('personOwner').onchange=$('personStatus').onchange=()=>{W.personOwner=$('personOwner').value;W.chosen.clear();W.personStatus=$('personStatus').value;peopleRows(0)};peopleRows(0)
}
function personBrand(p){return platforms.includes(p)?brand(p):p==='facebook'?'Facebook':'待填写'}
function peopleRows(page=0){
 const term=$('personQuery').value.toLowerCase().trim(),plat=$('personPlat').value,status=$('personStatus').value;
 peopleViews(status);
 W.filtered=[...directoryRows(),...(W.me.drafts||[])].filter(x=>(!W.personOwner||(x.owner||'!')===W.personOwner)&&(!plat||x.platform===plat)&&[x.handle,x.public_handle,x.label,x.owner,x.subject,x.influencer?'合作账号':x.origin].join(' ').toLowerCase().includes(term)&&
  (status==='archived'?x.archived:!x.archived&&(status==='live'||(status==='check'?!x.id:x.id&&(status==='paused'?x.paused:!x.paused)))));
 const platformIndex=p=>{const n=platforms.indexOf(p);return n<0?platforms.length:n};
 W.filtered.sort((a,b)=>platformIndex(a.platform)-platformIndex(b.platform)||
   String(a.label||a.handle||'').localeCompare(String(b.label||b.handle||''),'zh-CN',{numeric:true})||a.reg_id-b.reg_id);
 W.pickable=W.filtered.filter(r=>r.id&&!r.profile_only&&!r.source_archived&&!usagePending(r));
 const selectable=new Set(W.pickable.map(r=>r.id));
 for(const i of W.chosen)if(!selectable.has(i))W.chosen.delete(i);
 page=Math.max(0,Math.min(page,Math.ceil(W.filtered.length/25)-1));W.personPage=page;const slice=W.filtered.slice(page*25,page*25+25);
 const selectAll=boss()?'<input id="selectPage" type="checkbox" aria-label="选择当前页可操作的账号">':'';
 $('peopleRows').innerHTML=slice.length?table([selectAll,'账号名称','分发平台','负责人','看板 / 采集','来源','操作'],slice.map(x=>{
   const title=x.label||x.handle||'待填写名称';
   return [boss()&&selectable.has(x.id)?`<input type="checkbox" data-person="${x.id}" aria-label="选择 ${esc(title)}" ${W.chosen.has(x.id)?'checked':''}>`:'',
   `<div class="cut accountCell">${publicLink(x.profile_url,title,'打开账号主页','acctName')}${x.handle?'<small class="acctName">@'+esc(x.public_handle||x.handle)+'</small>':'<small>暂未关联</small>'}</div>`,personBrand(x.platform),esc(x.owner||'待填写'),
   `<span class="badge ${!x.id||x.archived||x.paused||usagePending(x)?'orange':''}">${!x.id?'待核对':x.archived?'已归档':x.paused?'已暂停':'使用中'}</span><small>${esc(usageNote(x))}</small>`,x.influencer?'<span class="badge">合作账号</span>'+(x.origin==='团队同步'?'<small>团队同步</small>':''):esc(x.origin),personActions(x)]
 })):empty('没有符合条件的账号');
 $('personPages').innerHTML=`${wbtn('personPage:'+(page-1),'上一页','btn light',!page)}<small>${page+1} / ${Math.ceil(W.filtered.length/25)||1}</small>${wbtn('personPage:'+(page+1),'下一页','btn light',(page+1)*25>=W.filtered.length)}`;
 if($('selectPage')){
   $('selectPage').checked=slice.some(x=>selectable.has(x.id))&&slice.every(x=>!selectable.has(x.id)||W.chosen.has(x.id));
   $('selectPage').onchange=e=>{slice.filter(x=>selectable.has(x.id)).forEach(x=>e.target.checked?W.chosen.add(x.id):W.chosen.delete(x.id));document.querySelectorAll('[data-person]').forEach(box=>box.checked=e.target.checked);multi()};
 }
 document.querySelectorAll('[data-person]').forEach(box=>box.onchange=()=>{box.checked?W.chosen.add(+box.dataset.person):W.chosen.delete(+box.dataset.person);multi()});
 multi();
}
function multi(){
 $('peopleTotal').textContent=W.filtered.length+' 个账号'+(boss()?'　已选 '+W.chosen.size+' 个':'');
 if(!boss())return;
 $('multi').innerHTML=wbtn('selectAll',W.chosen.size===W.pickable.length&&W.chosen.size?'取消全选':'选中全部筛选结果','minor',!W.pickable.length)+(!W.chosen.size?'':W.personStatus==='archived'?wbtn('bulk:recover','恢复','minor'):
 wbtn('assign','分配访问权限','minor')+wbtn('bulk:archive','归档','minor'));
}
async function updatePeople(args){
 const out=await workAPI('roster',args);closePanel();await syncMe();
 if(args.edit==='saveRegistration'||args.edit==='register')W.personStatus='live';
 peoplePage();
 flash(args.edit==='register'?`已登记 ${out.inserted} 个，跳过重复 ${out.same} 个`:args.edit==='saveRegistration'?(out.issue?'已保存，'+out.issue+'。可在「待核对」中补全。':'资料已保存。看板按账号登记统计。'):`已更新 ${out.modified} 个账号。`);
}
const regFields=[['name','账号名称','显示的名称或 @账号名'],['principal','负责人','选择或输入负责人'],['subject','账号内容','例如旅行、美食'],['platform','分发平台'],['homepage','主页链接','粘贴平台账号主页，自动识别账号'],['launched','启动时间','年/月/日'],['initial','账号初始粉丝量','例如 0 或 1250']];
function directoryRows(){return W.me.people.concat(W.me.directory||[])}
let cardSession=null;
function coverTeamFields(){
 const state=cardSession;
 if(!state)return;
 clearTimeout(state.timer);
 state.seq++;
 state.visible='';
 for(const output of state.root.querySelectorAll('[data-card-value]'))output.textContent='••••••••';
 for(const btn of state.root.querySelectorAll('[data-w^="cardField:"]')){
  btn.disabled=false;btn.textContent='查看';btn.setAttribute('aria-pressed','false');
 }
}
function dropTeamCard(){
 coverTeamFields();
 cardSession=null;
}
window.addEventListener('pagehide',dropTeamCard);
window.addEventListener('blur',coverTeamFields);
document.addEventListener('visibilitychange',()=>{if(document.hidden)coverTeamFields()});
async function revealTeamField(field){
 const state=cardSession;
 if(!state||!state.root.isConnected||!$('panel').open||!['email','password','factor'].includes(field))return;
 const btn=state.root.querySelector('[data-w="cardField:'+field+'"]');
 const output=state.root.querySelector('[data-card-value="'+field+'"]');
 if(!btn||!output)return;
 const hide=state.visible===field;
 coverTeamFields();
 if(hide)return;
 const seq=state.seq;
 btn.disabled=true;btn.textContent='核验中';
 try{
  const data=await workAPI('teamProfile',{id:state.id,key:state.key,field});
  if(cardSession!==state||seq!==state.seq||!state.root.isConnected||!$('panel').open||document.hidden)return;
  output.textContent=data.value;
  state.visible=field;
  btn.textContent='隐藏';btn.setAttribute('aria-pressed','true');
  state.timer=setTimeout(coverTeamFields,30000);
 }catch(e){
  if(state===cardSession&&state.seq===seq){coverTeamFields();flash(e.message)}
 }finally{btn.disabled=false}
}
async function showTeamCard(item){
 const id=item.reg_id,version=W.version;
 const r=await workAPI('teamProfile',{id});
 if(W.page!=='people'||version!==W.version)return;
 dropTeamCard();
 const cell=(t,v)=>'<div><small>'+t+'</small><strong>'+esc(v==null||v===''?'未填写':String(v))+'</strong></div>';
 const row=([k,title])=>{
  const saved=r.fields[k]==='saved';
  const content=saved?'<output data-card-value="'+k+'">••••••••</output>'+wbtn('cardField:'+k,'查看','minor',false,'查看或隐藏'+title):'<small>'+({empty:'未填写',unavailable:'等待团队同步',error:'请在采集机重新保存'}[r.fields[k]]||'暂不可用')+'</small>';
  return '<div class="teamLoginLine"><b>'+title+'</b>'+content+'</div>';
 };
 const edit=boss()?wbtn('editProfile:'+id,r.remote?'编辑本机资料':'编辑资料','btn light'):'';
 popup('profile','账号资料','<section class="teamProfileCard" id="teamProfileCard">'+
  '<header>'+brand(r.platform)+'<div><strong>'+publicLink(r.homepage,r.name||r.handle,'打开账号主页','acctName')+'</strong><small>@'+esc(r.handle)+'</small></div><span class="badge">全员可查看</span></header>'+
  '<div class="teamFacts">'+cell('负责人',r.principal)+cell('账号内容',r.subject)+cell('启动时间',r.launched)+cell('初始粉丝量',r.initial)+'</div>'+
  '<small>仅显示账号公开资料和工作分工，不收集平台登录信息。</small></section>');
 const root=$('teamProfileCard');
 cardSession={id,key:r.key,root,seq:0};
 $('panel').addEventListener('close',()=>{if(cardSession?.root===root)dropTeamCard()},{once:true});
}
async function profile(id=0,editing=false){
 const item=directoryRows().find(x=>x.reg_id===id);
 if(item?.team_card&&(!editing||!boss()))return showTeamCard(item);
 dropTeamCard();
 if(!boss()){
   if(!item)return;
   return popup('profile','账号资料',brand(item.platform)+publicLink(item.profile_url,item.label,'打开账号主页','acctName')+kv('账号','@'+(item.public_handle||item.handle))+kv('负责人',item.owner||'待填写')+kv('账号内容',item.subject||'待填写')+(item.archived?'':wbtn('byPerson:'+item.id,'看这个账号')))
 }
 const r=id?await workAPI('registration',{id}):{};
 if(W.page!=='people')return;
 const field=([k,t,hint])=>{
   const locked=['password','factor'].includes(k);
   const input=k==='platform'?`<select id="regP"><option value="">选择平台</option>${platformOptions(r.platform)}<option value="facebook" ${r.platform==='facebook'?'selected':''}>Facebook · 仅登记</option></select>`:
    `<input id="reg-${k}" type="${locked?'password':k==='email'?'email':'text'}" ${k==='principal'?'list="signers"':''} maxlength="${locked?2048:k==='homepage'?1024:k==='subject'?400:k==='name'?140:k==='principal'?120:k==='email'?254:50}" value="${locked?'':esc(r[k]??'')}" autocomplete="${locked?'new-password':'off'}" placeholder="${locked&&r['has_'+k]?'已加密保存，留空不修改':hint}">`;
   return `<div class="regItem reg-${k}"><label>${t}${input}</label>${locked&&r['has_'+k]?`<label class="check clearSecret"><input id="clear-${k}" type="checkbox">清除已保存的${t}</label>`:''}</div>`
 };
 const choices=[...new Set([...W.me.people,...W.me.drafts].map(x=>x.owner).concat(W.me.members.map(x=>x.name)).filter(Boolean))];
 popup('register',id?'账号资料':'登记账号',`<div class="regForm"><div class="regIntro"><span>可先保存，再补全资料。仅已登记、能识别的四平台账号进入看板。</span>${!id?wbtn('bulkAdd','批量登记','minor'):''}</div>
 ${r.issue?'<div class="warn">'+esc(r.issue)+'</div>':''}
 <datalist id="signers">${options(choices.map(x=>[x,x]),'')}</datalist>
 <section class="regGrid">${regFields.map(field).join('')}</section>
 <div class="regFoot"><small><b id="regProgress"></b> 仅登记运营信息，请勿填写账号口令。</small>
 <div class="fullRow">${item?`<label class="access">看板分配<select id="owner">${membersOptions(item.handler)}</select></label>`:''}
 <small>暂停或归档后停止后续采集。</small>
 <div class="fill"></div>${item&&!item.archived?wbtn('byPerson:'+item.id,'看这个账号','minor'):''}${wbtn('saveReg','保存账号','btn primary')}</div>
 </div></div>`);
 $('reg-name').classList.add('acctName');

 const complete=()=>{
   const n=regFields.filter(([k])=>$(k==='platform'?'regP':'reg-'+k).value.trim()||(['password','factor'].includes(k)&&r['has_'+k]&&!$('clear-'+k)?.checked)).length;
   $('regProgress').textContent='已填 '+n+' / 7 项';
 };
 document.querySelector('.regGrid').oninput=complete;complete();
 W.regEdit={id,revision:r.revision,oldHome:r.homepage,oldPlatform:r.platform,linked:!!r.aid};
}
async function saveReg(){
 const doc={edit:'saveRegistration',id:W.regEdit.id,revision:W.regEdit.revision};
 if($('owner'))doc.handler=+$('owner').value;
 for(const [k] of regFields){
  doc[k]=$(k==='platform'?'regP':'reg-'+k).value;
  if($('clear-'+k))doc['clear_'+k]=$('clear-'+k).checked
 }
 if(W.regEdit.linked&&W.regEdit.oldPlatform===doc.platform&&doc.homepage&&doc.homepage.trim()!==(W.regEdit.oldHome||'').trim()){
   if(!confirm('这是同一账号的新主页吗？确认后保留历史，并在采集时核对平台固定 ID。若已换成另一个账号，请取消，归档旧号后单独登记。'))return;
   doc.verifyRename=true
 }
 if(!doc.email)doc.clear_email=true;
 return updatePeople(doc)
}


async function registrationDiff(op){
 if(!boss())return;
 if(op==='registrationAdopt'){
   if(!W.registryNonce)return;
   const r=await workAPI('align',{action:'apply',nonce:W.registryNonce});
   W.registryNonce=null;closePanel();await gotoPage('people');flash('已同步 '+r.count+' 条登记变动');return
 }
 const v=await workAPI('align'),n=v.rows.filter(r=>r.op!=='skip').length;
 W.registryNonce=v.nonce;
 const fields={homepage:'主页',name:'账号名称',launched:'启动时间',platform:'平台',subject:'账号内容',principal:'负责人',initial:'初始粉丝'};
 const types={update:'更新',skip:'保留本机',add:'新增',archive:'归档',replace:'归档并新建'};
 popup('align','核对飞书登记',`<p>飞书快照 ${esc(local(v.at))}。${n?'下列 '+n+' 条变动等待确认。':'暂无可自动同步的变动。'}</p>
 ${v.rows.map(r=>`<section class="subgroup"><div class="bar"><b>${esc(r.label)}</b> ${esc(pfName(r.platform)||r.platform)}<div class="fill"></div>${types[r.op]}</div>
 <small>${esc(r.before||'—')} → ${esc(r.after||'—')}　${esc(r.diff.map(k=>fields[k]).join('、'))}</small></section>`).join('')}
 <p class="sub">归档会移出看板并停止跟踪，原记录保留。更换平台账号会另建登记，不转移历史或成员权限。已在本机编辑或含登录资料的记录保留原样。不会改动飞书。</p>
 ${n?wbtn('registrationAdopt','确认同步 '+n+' 条变动','btn primary'):''}`)
}

function publicLink(url,text,tip,css=''){
 const label=esc(text||'—');
 return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="outside ${css}" title="${esc(tip+' · '+text)}" aria-label="${esc(tip+' '+text)}"><span class="cut">${label}</span><span aria-hidden="true">↗</span></a>`:`<span class="cut ${css}" title="${label}">${label}</span>`
}
function ledgerField(r,k){
 const v=r.fields[k];
 if(v==null||v==='')return '—';
 if(['账号','账号名称','账号（平台）','昵称','主页','主页链接'].includes(k))return publicLink(r.profile,v,'打开账号主页','acctName');
 if(['链接','标题','作品ID'].includes(k)&&r.video)return publicLink(r.video,v,'打开作品');
 return esc(typeof v==='number'?fn(v):v)
}
async function ledgerView(page=0,reset=false){
 const args=reset?{page}:{page,name:$('ledgerSource')?.value,term:$('ledgerQ')?.value||'',day:$('ledgerDay')?.value||''};
 if(!boss())return;
 const n=W.seqLedger=(W.seqLedger||0)+1,ver=W.version;
 const d=await workAPI('ledger',args);
 if(n!==W.seqLedger||W.version!==ver||(!reset&&(!$('panel').open||ui.dialog!=='ledger')))return;
 W.library=d;
 const meta=d.info.calendar;
 const front=['实采时间','账号名称','账号','平台','负责人','标题','播放','粉丝','作品ID','发起时间','账号数','成功数','部分成功数','失败数','原文','原表增量','链接','昵称','发布时间','日增粉期次','昨日新增粉丝','11月新增粉丝','12月新增粉丝'];
 const keys=[...new Set(d.rows.flatMap(r=>Object.keys(r.fields)))];
 const fields=[...front.filter(k=>keys.includes(k)),...keys.filter(k=>!front.includes(k))].slice(0,7);
 popup('ledger','历史库',`<section class="ledgerBox"><div class="sub">${meta?`${d.info.live?'本机采集库 · ':''}${meta[0]} 至 ${meta[1]} · ${meta[2]} 个采集日　|　飞书导入 ${esc(local(d.info.feishu_at))}`:d.info.fresh?'飞书只读快照 · '+esc(local(d.info.feishu_at)):'原工作流记录'}<br>这里保留全部原始数据，包括未登记、归档和未通过核验的记录。看板只计入已登记账号的可比数据。</div>
 <div class="ledgerSearch"><select id="ledgerSource" aria-label="历史表">${options(d.tables.map(t=>[t,t]),d.name)}</select>
 <input type="search" id="ledgerQ" aria-label="搜索历史库" placeholder="搜索账号、作品或关键词" value="${esc(args.term||'')}">
 ${d.calendar?`<input id="ledgerDay" aria-label="按原记录日期筛选" type="date" value="${esc(args.day||'')}">`:''}${wbtn('queryLedger','查询','btn primary')}${wbtn('resetLedger','清空','minor')}</div>
 <div class="bar ledgerPaging"><strong>${fn(d.total)} 条</strong><div class="fill"></div>${wbtn('ledgerPage:'+(page-1),'上一页','minor',page<=0)} <span>${page+1} / ${Math.max(1,Math.ceil(d.total/50))}</span> ${wbtn('ledgerPage:'+(page+1),'下一页','minor',(page+1)*50>=d.total)}</div>
 ${d.total?table(['查看',...fields],d.rows.map((r,j)=>[wbtn('ledgerRow:'+j,'详情','minor'),...fields.map(k=>`<div class="cut" title="${esc(r.fields[k]??'')}">${ledgerField(r,k)}</div>`)]),'ledgerTable'):empty('此条件下没有历史记录')}
 <div id="ledgerDetail" hidden></div></section>`);
 $('ledgerSource').onchange=()=>{if($('ledgerDay'))$('ledgerDay').value='';$('ledgerQ').value='';applyAction('queryLedger')};
 $('ledgerQ').onkeydown=e=>{if(e.key==='Enter')applyAction('queryLedger')};
}
function ledgerDetail(i){
 const r=W.library.rows[i],el=$('ledgerDetail');
 if(!r){el.hidden=true;document.querySelector('.ledgerTable').hidden=false;return}
 el.innerHTML=`<div class="bar"><b>原始记录</b><div class="fill"></div>${wbtn('ledgerRow:-1','返回列表','minor')}</div>`+Object.keys(r.fields).map(k=>`<div class="kv"><span>${esc(k)}</span><b>${ledgerField(r,k)}</b></div>`).join('');
 el.hidden=false;document.querySelector('.ledgerTable').hidden=true;el.scrollIntoView({block:'nearest'})
}



const aiUses=[['assistant','小马助手'],['vision','视频理解'],['writer','英文文案'],['translation','译文与原文翻译']];
function adoptAI(a){
 ui.ai=a;W.me.configured=a.configured;
 const provider=m=>({has_key:a.configured&&!!m,model:m});
 ui.config={providers:{gemini:provider(a.effective.vision),deepseek:provider(a.effective.writer)},writer_provider:'deepseek'};
}
async function readSettings(){
 if(!canTD())return;
 const [a,dl]=await Promise.all([workAPI('ai'),send('/api/download/settings')]);
 adoptAI(a);ui.download=dl;refreshBanner();
}
function setup(){
 if(!canTD())return flash('只读成员不能调用 AI，请联系所有者调整权限。');
 if(!ui.ai)return readSettings().then(setup).catch(e=>flash(e.message));
 showSettings('');
}
async function openDownloadSettings(){
 ui.back=false;await setup();
 const details=$('captureSettings');if(!details)return;
 details.open=true;
 $('downloadKey').focus();
 details.scrollIntoView({block:'center'});
}
function showSettings(message){
 const a=ui.ai;
 const current=a.active || (a.suggestedBase?'custom':'');
 const modelField=(key,title,hint)=>`<label>${title}<input id="ai-${key}" list="ponyModels" data-use="${key}" maxlength="180" autocomplete="off" spellcheck="false" placeholder="${hint}"></label>`;
 popup('config','模型与个人设置',`<section id="myAI">
 <div class="whoAi"><div><b>${esc(W.me.user.name)}</b>　<span class="aFlag ${a.configured?'active':''}">${a.configured?'当前 · '+esc(a.effective.assistant):'未连接模型'}</span></div>${boss()?'<button type="button" id="arkDesktopLink" class="minor">创建桌面快捷方式</button>':''}</div>
 ${W.me.user.id===1&&boss()?'<section id="netJoin" aria-live="polite"></section>':''}
 ${a.legacy?`<div class="aiNotice">${esc(a.legacy)}</div>`:''}
 <section class="modelArea">
 <div class="aiGrid serviceGrid"><label>模型服务<select id="aiService">${options([['','请选择服务商'],...a.services.map(s=>[s.id,s.label+(a.profiles[s.id]?' · 已保存':'')])],current)}</select></label>
 <label>接口协议<select id="aiProtocol"><option value="chat">Chat Completions</option><option value="responses">Responses</option></select></label></div>
 <label>接口地址 · Base URL<input id="aiBase" maxlength="512" autocomplete="off" placeholder="https://example.com/v1" spellcheck="false"></label>
 <small id="aiTip"></small>
 <div class="aiGet"><label>API Key<input id="userKey" type="password" autocomplete="new-password" spellcheck="false" maxlength="4096"></label>
 ${btn('connectAI','获取模型列表','btn light')}</div>
 <datalist id="ponyModels"></datalist>
 ${modelField('default','默认模型 ID','从列表选择，或直接填写模型 ID')}
 <small id="aiSource">不提供模型列表的服务可以直接填写模型 ID。</small>
 <details id="overrideAI"><summary>按功能选模型 <small>对话、文案、翻译和视觉</small></summary>
 <div class="aiGrid">${aiUses.map(([id,title])=>modelField(id,id==='vision'?'图片与视频理解':title,id==='vision'?'留空不启用':'跟随默认模型')).join('')}</div>
 <div class="aiGet"><label>视觉验证方式<select id="aiVisionMode"><option value="image">图片与视频关键帧</option><option value="video">原生视频输入</option></select></label>
 ${btn('useDefault','清空单独选型','minor')}</div>
 </details>
 </section>
 <div id="checkResult" role="status" aria-live="polite" class="aiNotice" ${message?'':'hidden'}>${esc(message)}</div>
 <small>只用文字可留空视觉模型。首次启用或更改模型会发送测试短句，选配视觉时会发送合成色块，可能计费。密钥由 Windows 加密保存在本机。</small>
 <details id="captureSettings"><summary>${W.me.collector?'数据采集与授权链接':'授权链接下载 · 个人 TikHub'} <small>TikHub · ${ui.download?.has_key?'已配置':'可选'}</small></summary>
 <label>TikHub Key<input id="downloadKey" type="password" autocomplete="new-password" placeholder="${ui.download?.has_key?'留空保留已存密钥':'用于采集、授权下载或趋势查询'}"></label>
 <div class="aiNote">本地优化和小马的公开联网无需 TikHub。</div>
 <label>TikHub 服务地址<select id="downloadBase">${options(['https://api.tikhub.io','https://api.tikhub.dev'].map(x=>[x,x]),ui.download?.base_url||'https://api.tikhub.io')}</select></label>
 <label class="hubCheck"><input type="checkbox" id="allowHub" ${ui.download?.trends?'checked':''}>允许小马在我明确要求时用 TikHub 查趋势</label>
 <div class="aiNote">按 TikHub 套餐计费。小马调用前会逐次确认费用范围，按平台和市场各计 1 次。仅发送公开关键词或地区。关闭后仍可查公开来源。</div></details>
 <div class="aiFoot">${btn('checkSaved','测试连接','minor')}${btn('removeAI','删除此配置','minor aiRemove')}<div class="fill"></div>${btn('save','保存并启用','btn primary')}</div>
 </section>`);
 const link=$('arkDesktopLink');
 if(link)link.onclick=async()=>{
  link.disabled=true;
  try{const result=await workAPI('desktopShortcut');link.textContent='桌面已有「'+result.name+'」'}
  catch(e){link.disabled=false;flash(e.message)}
 };
 if($('netJoin'))void teamJoin();
 const select=$('aiService');
 const updateHint=()=>{
   const base=$('aiBase').value.trim().replace(/\/+$/,'');
   const profile=a.profiles[select.value];
   const saved=profile?.hasKey && base===profile.base;
   let local=false;
   try{local=['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname)}catch{}
   $('userKey').placeholder=saved?'留空沿用此地址已保存的密钥':local?'本机未启用鉴权可留空':'填写你自己的 API Key';
   $('aiTip').textContent=local?'请先启动本机模型服务，并确认端口和模型 ID。':
    select.value==='qwen'?'请按百炼控制台填写对应工作空间和地域的完整地址。':
    select.value==='ark'?'可在模型 ID 填写火山方舟的推理接入点 ID。':
    select.value==='custom'?'自定义服务需兼容所选协议。远程接口使用 HTTPS，本机可使用 HTTP。':
    '请核对服务地址。切换地址不会转发已保存的密钥。';
 };
 const clearList=()=>{$('ponyModels').replaceChildren();$('aiSource').textContent='可直接填写模型 ID，不必先获取列表。'};
 function chooseService(){
   const id=select.value,profile=a.profiles[id],service=a.services.find(s=>s.id===id);
   $('aiBase').value=profile?.base || service?.base || (id==='custom'?a.suggestedBase:'');
   $('aiProtocol').value=profile?.protocol||'chat';
   $('userKey').value='';
   for(const [name] of [['default'],...aiUses])
     $('ai-'+name).value=profile?.choices[name] || (id==='custom' && name==='default'?a.defaultModel:'');
   $('aiVisionMode').value=profile?.visionMode||'image';
   $('overrideAI').open=aiUses.some(([id])=>$('ai-'+id).value);
   $('myAI').querySelector('[data-go=removeAI]').hidden=!profile;
   clearList();updateHint();
 }
 chooseService();
 select.onchange=()=>{chooseService();$('checkResult').hidden=true};
 $('aiBase').oninput=()=>{$('userKey').value='';clearList();updateHint()};
 $('userKey').oninput=clearList;
 $('userKey').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();handle('connectAI')}};
}
function resetChoices(){
 for(const [name] of aiUses)$('ai-'+name).value='';
 $('aiVisionMode').value='image';
}
function aiMessage(t){
 const n=$('checkResult');if(!n)return;
 n.textContent=t;n.hidden=false;n.scrollIntoView({block:'nearest'});
}
function readChoice(){
 return Object.fromEntries([...document.querySelectorAll('#myAI [data-use]')].map(el=>[el.dataset.use,el.value.trim()]));
}
async function configureModels(op){
 const box=$('myAI');
 if(ui.aiBusy||!box)return;
 const key=$('userKey').value.trim(),service=$('aiService').value,base=$('aiBase').value.trim();
 const protocol=$('aiProtocol').value,choices=readChoice(),visionMode=$('aiVisionMode').value;
 const dl=$('downloadKey').value.trim(),trends=$('allowHub').checked,dlBase=$('downloadBase').value;
 const hubChanged=dl||trends!==!!ui.download?.trends||dlBase!==(ui.download?.base_url||'https://api.tikhub.io');
 const prior=ui.ai.profiles[service];
 const changed=key||service!==ui.ai.active||base!==(prior?.base||'')||protocol!==(prior?.protocol||'chat')||
   visionMode!==(prior?.visionMode||'image')||Object.entries(choices).some(([k,v])=>(prior?.choices[k]||'')!==v);
 if(op==='clear'&&!confirm('删除此服务在本机为当前成员保存的密钥和选型？'))return;
 if(op==='save'&&hubChanged&&trends&&!dl&&!ui.download?.has_key)return aiMessage('请先配置 TikHub Key 或取消勾选。');
 if(op==='save'&&ui.download?.has_key&&dlBase!==ui.download.base_url&&!dl)return aiMessage('更改 TikHub 地址时请重新填写密钥。');
 if(!service&&(op!=='save'||key||base||choices.default))return aiMessage('请先选择服务商，其他服务请选择「自定义接口」。');
 if(op==='save'&&service&&changed&&!choices.default)return aiMessage('请选择或输入默认模型 ID。');
 const controls=[...$('panel').querySelectorAll('button,select,input')].filter(el=>!el.disabled);
 ui.aiBusy=true;
 controls.forEach(el=>el.disabled=true);
 const notice=[];
 try{
   if(op==='save'&&hubChanged){
     await send('/api/download/settings',{key:dl,base_url:dlBase,trends});
     $('downloadKey').value='';ui.download=await send('/api/download/settings');notice.push('TikHub 已保存。');
   }
   const action=op==='connect'?'discover':op==='save'?'apply':op;
   if(service&&(op!=='save'||changed||!ui.ai.configured)){
     if(action==='discover')$('aiSource').textContent='正在获取模型列表…';
     else aiMessage(action==='clear'?'正在删除配置…':'正在验证模型，请稍候…');
     const result=await workAPI('ai',{action,rev:ui.ai.rev,key,choices,service,base,protocol,visionMode});
     if(action==='discover'){
       $('checkResult').hidden=true;
       $('ponyModels').replaceChildren(...result.models.map(name=>new Option(name,name)));
       $('aiSource').textContent=result.models.length?'找到 '+result.models.length+' 个模型，点输入框选择或输入关键词筛选。':'列表为空，可直接填写模型 ID。';
       $('ai-default').disabled=false;$('ai-default').focus();return;
     }
     if(action==='check'){aiMessage('测试通过。点「保存并启用」后才会切换服务。');return}
     $('userKey').value='';adoptAI(result);
     notice.push(action==='clear'?'已删除此服务的本机配置。':'已启用 '+result.effective.assistant+'。');
     refreshBanner();welcome();if(W.page==='analysis')void openEditions();else if(W.me.configured)void editionPoll();
   }
   if(originalTD())await originalTD().reload();
   if(ui.dialog!=='config'||!box.isConnected)return;
   const msg=notice.join(' ')||'个人设置已保存。';
   ui.aiBusy=false;
   if(op==='clear')showSettings(msg);
   else if(ui.back){ui.back=false;prepare(ui.source,ui.files)}
   else{closePanel();flash(msg);if(W.page==='capture'&&boss()&&hubChanged)await deskPage('capture')}
 }catch(e){
   if(box.isConnected){
     if(op==='connect')$('aiSource').textContent='列表未加载，可直接填写模型 ID。';
     aiMessage([...notice,e.message].join(' '));
   }
 }finally{ui.aiBusy=false;controls.forEach(el=>el.disabled=false)}
}
function verifyChannels(){return configureModels('check')}
function saveSettings(){return configureModels('save')}
function modelStamp(f){
 const m=f.models;if(!m?.vision||f.video_only)return '';
 const label=m.vision===m.writer&&m.writer===m.translation?m.writer:`理解 ${m.vision} · 文案 ${m.writer} · 翻译 ${m.translation}`;
 return `<small class="jobModels">${esc(label)}</small>`;
}

