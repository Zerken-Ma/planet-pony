 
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
   const e=Error(r.status===403?'服务已重启，请刷新页面。':v.error||'本次请求失败，请稍后再试。');
   e.status=r.status;throw e;
 }
 return v;
};
const terminal=f=>['failed','cancelled','done'].includes(f?.status);
const tasks=()=>[...ui.live,...ui.past.filter(p=>!ui.live.some(f=>f.id===p.id))];
const active=()=>tasks().find(x=>x.id===ui.focus);
const nameOf=f=>(f.path||f.out||'').split(/[\\/]/).pop().replace(/^\d{8}-\d{6}-[\da-f]{8}-/i,'')||f.error?.match(/第 \d+ 行/)?.[0]||'链接任务 '+f.id.slice(-5);
const labelOf=f=>({done:f.translation?.state==='failed'?'译文待重试':'处理完成',failed:f.out?'成品可用，文案失败':'处理失败',cancelled:'已取消',running:f.message,pending:'排队中'})[f.status]||'等待处理';
const promptSetup=()=>!ui.config?.providers?.gemini?.has_key||!ui.config?.providers?.[ui.config?.writer_provider]?.has_key;
function flash(s){
 if($('panel').open){$('problem').textContent=s;return}
 $('toast').textContent=s;$('toast').hidden=false;clearTimeout(ui.messageTimer);
 ui.messageTimer=setTimeout(()=>$('toast').hidden=true,3700);
}
function popup(kind,title,html){
 ui.dialog=kind;$('title').textContent=title;$('problem').textContent='';$('body').innerHTML=html;
 if(!$('panel').open)$('panel').showModal();
}
function closePanel(){if(!ui.submitting){$('panel').close();ui.dialog=''}}
function refreshBanner(error=''){
 const issue=error||ui.warning||(!ui.config?'正在读取本机设置…':promptSetup()?'一键文案和小马需要个人模型服务。分步处理可单独优化。':'');
 $('warning').hidden=!issue;
 $('warning').innerHTML=esc(issue)+(error?btn('refresh','重连','minor'):promptSetup()?btn('config','去设置 →','minor'):'');
 $('aiStatus').textContent=ui.config?.providers?.[ui.config.writer_provider]?.has_key?'视频与文案':'尚未配置连接';
}
async function readSettings(){
 [ui.config,ui.download]=await Promise.all([send('/api/copy/settings'),send('/api/download/settings')]);
 refreshBanner();
}
function setup(){
 const p=ui.config?.providers||{};
 popup('config','偏好设置',`
 <p class="sub">使用个人 OneAPI 密钥接入视频理解、英文文案、译文和小马。密钥由本机 Windows 用户加密保存。留空可保留现有密钥。</p>
 <label>个人模型服务 密钥<input id="userKey" type="password" autocomplete="off" placeholder="${promptSetup()?'尚未配置':'已保存，留空不更改'}"></label>
 <label>视频理解模型<input id="vision" value="${esc(p.gemini?.model||'MiniMax-M4')}" maxlength="150"></label>
 <label>文案与翻译模型<input id="writer" value="${esc(p.deepseek?.model||'DeepSeek-V4.1-Flash')}" maxlength="150"></label>
 <label>TikHub 密钥（仅授权链接下载需要）<input id="downloadKey" type="password" autocomplete="off" placeholder="${ui.download?.has_key?'已保存，留空不更改':'本地文件无需填写'}"></label>
 <div class="bar"><a href="./index.html">分步处理与更多选项</a><div class="fill"></div>${btn('save','保存设置','btn primary')}</div>`);
}
async function saveSettings(){
 const key=$('userKey').value.trim(), dl=$('downloadKey').value.trim();
 const models={gemini:$('vision').value.trim(),deepseek:$('writer').value.trim()};
 if(!models.gemini||!models.deepseek)throw Error('请填写两个模型名称。');
 if(key&&Object.values(models).some(m=>m.includes(key)))throw Error('请勿将密钥填入模型名。');
 for(const id of ['gemini','deepseek']){
  await send('/api/copy/settings',{id,model:models[id],writer_provider:'deepseek',
   base_url:'https://personal.invalid/v1',...(key?{key}:{})});
 }
 if(dl)await send('/api/download/settings',{key:dl});
 await readSettings();$('userKey').value=$('downloadKey').value='';
 if(ui.back===true){ui.back=false;prepare(ui.source)}else{closePanel();flash('设置已保存到本机。')}
}
function prepare(source='file',files=null){
 ui.source=source;
 if(files)ui.files=Array.from(files);
 const links=source==='links';
 popup('new','一键全流程',`<div class="sourceTabs">${btn('file','本地视频','btn '+(!links?'primary':'light'))}${btn('links','授权链接','btn '+(links?'primary':'light'))}</div>
 ${links?'<label>多平台授权分享链接<textarea id="links" placeholder="每行一条授权链接，最多 20 条"></textarea></label>':`<label>导入本地视频<input id="files" type="file" accept=".mp4,.mov,.m4v,.mkv,.avi,.webm" multiple></label><div id="chosen" class="mini"></div>`}
 <div class="sub">仅处理有权使用的素材。${links?'链接先经 TikHub 下载。':''}视频在本机优化，视频或关键帧发到个人模型服务 用于理解和文案。自动配粤语译文，支持随时换语言。</div>
 <div id="prereq"></div><div class="bar"><a href="./index.html">改用分步处理</a><div class="fill"></div>${btn('start',I('magic')+'开始一键全流程','btn primary')}</div>`);
 if(links)$('links').value=ui.links||'';
 else chosen();
 const missing=promptSetup()?'请先设置个人模型服务。':links&&!ui.download?.has_key?'使用链接前请先设置 TikHub 密钥。':'';
 if(missing){$('prereq').innerHTML=`<span class="warn">${missing} ${btn('setupThen','去设置','minor')}</span>`;$('panel').querySelector('[data-go=start]').disabled=true}
}
function chosen(){
 $('chosen').textContent=ui.files.length?ui.files.map(f=>`${f.name} · ${(f.size/1048576).toFixed(1)} MB`).join('　'):'支持 MP4、MOV、M4V、MKV、AVI 和 WebM，一次最多 20 个。';
}
async function submit(){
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
 const r=await send('/api/autoflow',links?{share_urls:items}:{local_paths:paths});
 ui.group=r.ids;ui.focus=r.ids[0];ui.files=[];ui.links='';ui.submitting=false;closePanel();
 await refresh();flash(`已提交 ${r.ids.length} 个任务，历史任务可逐个查看。`);
 }catch(e){ui.submitting=false;prepare(ui.source);throw e}
}
function steps(f){
 const names=[f&&!f.local?'下载视频':'导入视频','画面优化','视频理解','生成文案','成品'];
 const idx=!f?-1:f.translation||f.status==='done'?5:f.copy?3:f.out?2:f.path?1:0;
 const status=[f?.path?(f.local?'本地文件':'已下载'):'待导入',f?.out?(f.processing==='none'?'保留原片':'已处理'):'等待处理',f?.copy?.mode==='video'?'整段视频':f?.copy?.mode==='frames'?'关键帧':'等待结果',f?.translation?.state==='failed'?'译文待重试':f?.copy?'已生成':'等待生成',f?.out?'可下载':'待生成'];
 $('steps').innerHTML=names.map((n,i)=>{
   const completed=i===4?!!f?.out:i===3?!!f?.copy:i<idx;
   const current=i===idx&&!completed;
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
  (all.map(f=>`<button class="historyItem" data-go="open:${esc(f.id)}"><b>${esc(nameOf(f))}</b><span>${esc(labelOf(f))}</span>${I('chev')}</button>`).join('')||`<p>还没有任务。</p>${btn('create','新建任务','btn primary')}`));
}
let previewKey='';
function preview(f,force=false){
 const key=JSON.stringify([f?.id,f?.out,f?.status,!!f?.path]);
 if(force||key!==previewKey){
   previewKey=key;
   $('preview').innerHTML=`<div class="sect"><h3>${f?.out?'成品预览':'视频素材'}</h3><div class="fill"></div><span class="mini" id="videoState"></span></div>`+
    (f?.out?`<div class="screen" id="screen"><video id="player" controls playsinline preload="metadata"></video></div>`:!f||terminal(f)?`<button class="drop" data-go="create"><span>${I('video',38)}</span><strong>选择视频</strong>或把文件拖到这里<br>支持抖音授权链接</button>`:`<div class="drop"><span>${I('magic',34)}</span><b id="stage"></b><progress id="percent" max="100"></progress><small>可切到其他任务，处理会继续。</small></div>`)+
    (f?`<div><h4>${esc(nameOf(f))}</h4><small id="info">${f.width?`${f.width} × ${f.height}　·　${f.duration} 秒`:''}</small></div>`:'<div class="sub">选好视频后，一键完成画面优化、视频理解、英文文案和粤语翻译。</div>')+
    (f?.error?`<div class="warn mini">${esc(f.error)}</div>`:'')+
    (f?.out?`<div id="downloadHolder" class="sub">正在读取文件…</div>`:'')+
    (f&&!terminal(f)?btn('cancel','取消当前任务'):!f||!f.out?btn('oneClick',I('magic')+'一键全流程','btn primary'):'');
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
 return {caption:result.caption,tags,picks:tags.map((_,i)=>i),index:payload.index,batch:archived?null:payload.batch_id,revision:payload.revision,translations:new Map(),mode:payload.mode};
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
 const tools= f&&terminal(f)&&f.path?btn('regenerate',I('sync',15)+(row?'重新生成':'重试生成文案'),'btn light',!!s.busy)+`<span class="sub">${row?.mode==='frames'?'依据关键帧生成':row?.mode==='video'?'整段视频理解':''}</span>`:btn('manual','分步处理 →','minor');
 $('caption').innerHTML=tdCard({english:row?.caption,translated:tr?.caption,status:row?(tr?.state||'loading'):'idle',language:lang,tags:row?.tags,hasPrev:s?.at>0,busy:!!s?.busy,selected:row?.picks,tool:tools});
 if(row&&!tr)void translate(f,s,row,lang);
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
 const id=ui.focus||'none';
 if(!ui.chat.has(id))ui.chat.set(id,{turns:[],busy:false,draft:''});
 return ui.chat.get(id);
}
function chatView(){
 const convo=talk();
 $('messages').innerHTML=convo.turns.map(t=>`<div class="msg ${t.role}">${esc(t.content)}</div>`).join('')+(convo.busy?'<div class="msg">小马正在思考…</div>':'')+(convo.error?`<div class="fault mini">${esc(convo.error)} ${btn('repeat','重试','minor')}</div>`:'');
 $('send').disabled=convo.busy;$('ask').value=convo.draft;$('talk').scrollTop=$('talk').scrollHeight;
}
async function ask(retry=false){
 const convo=talk(),question=$('ask').value.trim();
 if(convo.busy)return;
 if(!ui.config?.providers?.[ui.config?.writer_provider]?.has_key){setup();return}
 if(!retry){
    if(!question)throw Error('请输入想问小马的问题。');
    convo.turns.push({role:'user',content:question});convo.draft='';
 }
 const f=active(),s=session(f),row=s?.rows[s.at];
 convo.busy=true;convo.error='';chatView();
 try{
   const r=await send('/api/ark/ask',{turns:convo.turns.slice(-9),context:{english:row?.caption,translated:row?.translations.get(s.lang)?.caption,language:s?.lang,status:f?.status,mode:row?.mode,progress:f?.stage}});
   convo.turns.push({role:'assistant',content:r.reply});
 }catch(e){convo.error=e.message}
 finally{convo.busy=false;if(talk()===convo)chatView()}
}
function teach(i){
 const tips=[['选择素材','点「一键全流程」，选本地视频，或贴入授权作品链接，可混合十个平台。每行一条，单次最多 20 条。'],['确认并开始','先在偏好设置填入个人模型服务 密钥，使用链接时还需要 TikHub。点击「开始一键全流程」，可在历史任务里看进度或取消。'],['看文案、存成品','英文下方默认是粤语。用右上角切换语言，点「换一条」看下一条。「重新生成」会再次调用模型。检查预览后下载成品。']];
 const tip=tips[i];popup('help',`小马带你操作　${i+1} / 3`,`<div class="hello"><img src="./pony.webp" alt="小马"><div class="speech"><b>${tip[0]}</b><p>${tip[1]}</p></div></div><div class="bar">${i?btn('help:'+(i-1),'上一步'):''}<div class="fill"></div>${i<2?btn('help:'+(i+1),'下一步','btn primary'):btn('create','选择素材','btn primary')}</div>`);
}
async function action(v){
 const [k,arg]=v.split(':'),f=active(),s=session(f),row=s?.rows[s?.at],lang=s?.lang;
 if(ui.submitting)return;
 switch(k){
 case 'work':$('work').scrollIntoView();break;
 case 'create':case 'oneClick':ui.back=false;prepare();break;
 case 'file':case 'links':prepare(k);break;
 case 'tutorial':teach(0);break;
 case 'help':teach(+arg);break;
 case 'setupThen':ui.back=true;setup();break;
 case 'config':ui.back=false;setup();break;
 case 'close':closePanel();break;
 case 'history':history();break;
 case 'open':ui.focus=arg;closePanel();render(true);break;
 case 'save':await saveSettings();break;
 case 'start':await submit();break;
 case 'cancel':if(f&&!terminal(f)){await send('/api/autoflow/cancel',{id:f.id});await refresh()}break;
 case 'refresh':await readSettings();await refresh();break;
 case 'reloadMedia':preview(f,true);break;
 case 'send':case 'repeat':await ask(k==='repeat');break;
 case 'resetChat':ui.chat.delete(ui.focus||'none');chatView();break;
 case 'manual':location.href='./index.html';break;
 case 'regenerate':await another(f,s,true);break;
 case 'another':await another(f,s);break;
 case 'previous':if(s.at>0){s.at--;paint()}break;
 case 'retryTranslation':row.translations.delete(lang);paint();break;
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
 if(e.target.id==='tdTarget'){if(active())session(active()).lang=e.target.value;else ui.initialLanguage=e.target.value;paint()}
 if(e.target.id==='files'){ui.files=Array.from(e.target.files);chosen()}
});
$('panel').addEventListener('cancel',e=>{if(ui.submitting)e.preventDefault()});
$('panel').addEventListener('close',()=>{if(!$('panel').open)$('body').replaceChildren()});
$('ask').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();handle('send')}});
document.addEventListener('dragover',e=>{e.preventDefault();document.querySelector('.drop')?.classList.add('hot')});
document.addEventListener('dragleave',()=>document.querySelector('.drop')?.classList.remove('hot'));
document.addEventListener('drop',e=>{e.preventDefault();if(!ui.submitting&&e.dataTransfer?.files?.length)prepare('file',e.dataTransfer.files)});
async function boot(){
 render(true);
 try{await readSettings();await refresh()}catch(e){refreshBanner(e.message)}
}
void boot();

