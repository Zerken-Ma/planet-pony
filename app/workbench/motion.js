import {crAPI} from './creative-api.js';
import {crNodes} from './canvas.js';

// Three independent motion jobs per board. The cloud route is only called for generation
// after an explicit, itemized confirmation. Media preview URLs always come from the local API.
async function crMotion(preferred='',target=''){
 if(W.page!=='studio'||W.dirty||!canTD())return;
 const epoch=++W.version,page=$('page');
 const projects=await crAPI('boardList');
 if(W.page!=='studio'||W.version!==epoch)return;
 page.innerHTML='<section id="moRoom" aria-label="动作迁移"></section>';
 const room=$('moRoom'),alive=()=>W.page==='studio'&&room.isConnected&&W.version===epoch;
 const q=s=>room.querySelector(s),qa=s=>Array.from(room.querySelectorAll(s));
 const button=(act,title,css='',icon='',off=false)=>`<button type="button" class="${css}" data-mo="${esc(act)}" ${off?'disabled':''}>${icon?I(icon,16):''}${esc(title)}</button>`;
 const slots={video:'动作视频',person:'人物原图',scene:'场景图',result:'已有成片'};
 const stages={uploading:'上传中',submitting:'提交中',running:'云端生成中',downloading:'正在取回',unknown:'待关联任务',retry:'等待续查',failed:'未成功',ready:'已完成'};
 const canQuery=j=>j&&['running','retry'].includes(j.state);
 const manual=j=>!!(canQuery(j)&&j.taskId);
 const pad=i=>String(i).padStart(2,'0');
 const stamp=t=>t?local(t).slice(5,16):'';
 const shots=()=>board.nodes.filter(n=>n.kind==='shot');
 const shotTitle=id=>shots().find(x=>x.id===id)?.title||'原分镜已移除';
 const base=l=>({id:board.id,revision:board.revision,lane:l.lane,shot:l.shot});
 const locked=j=>j&&!['failed','ready'].includes(j.state);
 const latest=l=>tasks.find(t=>t.lane===l.lane&&t.shot===l.shot&&t.version===l.version&&t.current&&!l.dirty);
 const activeJob=t=>t&&cloud.jobs.find(j=>j.task===t.task);
 const pool=new Map();
 let board,lanes=[],tasks=[],cloud={jobs:[],configured:false},busy=false,auth=false,selected=1,screen='groups';
 let modalDone=null;
 const dirty=()=>W.dirty=lanes.some(l=>l.dirty);
 const allowed=()=>{if(!auth)throw Error('请先在上方确认人物、动作和其他素材的使用授权。')};
 const check=()=>{if(!alive())throw Error('工作区已切换。')};
 const api=async(k,d)=>{check();const res=await crAPI(k,d);check();return res};
 const remote=(op,body={})=>api('motionCloud',{op,id:board.id,...body});
 const mediaFile=file=>/\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(file.name);
 const clickHint='点击选择或拖入文件';
 const info=v=>[v?.width&&v?.height?v.width+' × '+v.height:'',v?.fps?Number(v.fps).toFixed(1)+' fps':'',v?.duration?Number(v.duration).toFixed(1)+' 秒':''].filter(Boolean).join(' · ');
 const seconds=l=>Math.round((l.end-l.start)*1000)/1000;
 const clipOK=l=>Number.isFinite(l.start)&&Number.isFinite(l.end)&&l.start>=0&&seconds(l)>=.5&&seconds(l)<=60&&(!l.refs.video?.duration||l.end<=l.refs.video.duration+.001);
 const sourceOK=l=>l.video&&l.person&&l.refs.person?.original!==false&&(!l.scene||l.refs.scene?.original!==false);
 const ready=l=>l.shot&&sourceOK(l)&&clipOK(l);
 const tell=(m,bad=false)=>{if(!alive())return;const el=q('.moNote');if(!el)return;el.textContent=m;el.dataset.bad=bad?'1':'0';el.hidden=!m};
 function close(){
   if(modalDone)modalDone(false);
   for(const el of qa('video'))el.pause();
   pool.clear()
 }
 const observer=new MutationObserver(()=>{if(!alive()){observer.disconnect();close()}});
 observer.observe(page,{childList:true});
 function shell(){
   room.innerHTML=`<header class="moHeader">${button('back','制作项目','moBare','back')}<h1>动作迁移</h1><span class="moGrow"></span>
    <select id="moProject" aria-label="当前画布">${options(board.id?projects.map(p=>[p.id,p.name]):[['','自动草稿']],board.id||'')}</select>
    ${button('new','新建画布','','plus')}${button('canvas','回到画布','moBare','board')}</header>
    <div class="moContent"></div><input id="moFile" type="file" hidden><dialog id="moDialog"></dialog>`;
 }
 function dialog(title,body,ok='确认',style=''){
   const d=q('#moDialog');
   if(d.open||!alive())return Promise.resolve(null);
   d.className=style;
   d.innerHTML=`<div class="moLine"><h2>${esc(title)}</h2><span class="moGrow"></span><button type="button" data-close>关闭</button></div>${body}
   ${ok?`<footer> <span role="alert"></span><button type="button" data-close>取消</button><button class="moMain" type="button" data-ok>${esc(ok)}</button></footer>`:''}`;
   return new Promise(resolve=>{
    function done(result){
     modalDone=null;d.oncancel=null;d.onclick=null;
     if(d.open)d.close();
     d.replaceChildren();resolve(result)
    }
    modalDone=done;d.oncancel=e=>{e.preventDefault();done(null)};
    d.onclick=e=>{
     if(e.target.closest('[data-close]'))return done(null);
     if(!e.target.closest('[data-ok]'))return;
     const data={};for(const el of d.querySelectorAll('[name]')){
      if(!el.reportValidity())return;
      const v=el.type==='checkbox'?el.checked:el.value.trim();
      if(el.required&&!v){el.focus();d.querySelector('[role=alert]').textContent='请完成必填项';return}
      data[el.name]=v
     }
     done(data)
    };
    d.showModal()
   })
 }
 async function create(){
   const res=await dialog('新建动作画布',`<label>画布名称<input name="name" value="动作项目 ${projects.length+1}" required maxlength="100"></label><p>新画布含三个分镜和一个成片节点，可在画布中继续编排。</p>`,'创建画布');
   if(!res)return;
   const d=await api('boardSave',blank(res.name));
   projects.unshift(d);await load(d.id)
 }
 function blank(name){
   const nodes=[1,2,3].map(i=>({kind:'shot',id:'shot'+i,title:'分镜 '+pad(i),x:270,y:220*(i-1),seconds:5}));
   const links=nodes.map(n=>[n.id,'out']);
   nodes.push({kind:'output',id:'out',title:'成片',x:630,y:220});
   return {name,aspect:'9:16',provider:'本地制作',state:'草稿',consent:true,nodes,links}
 }
 async function ensureDraft(){
   if(board.id)return;
   board=await api('boardSave',{...board,consent:auth});
   projects.unshift(board);
   q('#moProject').innerHTML=options(projects.map(p=>[p.id,p.name]),board.id);
   cloud=await remote('status').catch(()=>({jobs:[],unavailable:true}));check()
 }
 function seed(shot,lane){
   const attached=board.links.filter(([a,b])=>b===shot).map(([id])=>board.nodes.find(n=>n.id===id));
   const movie=attached.find(n=>n?.kind==='motion'&&n.ref),pic=attached.find(n=>n?.kind==='person'&&n.ref);
   const s=shots().find(n=>n.id===shot);
   return {lane,shot,version:0,video:movie?.ref||'',person:pic?.ref||'',scene:'',audio:'original',resolution:'720p',prompt:s?.body||'',start:0,end:Math.min(60,s?.seconds||5),
    refs:{video:movie&&{id:movie.ref,name:movie.file},person:pic&&{id:pic.ref,name:pic.file,original:false}}}
 }
 async function load(id,focus=''){
   const doc=await api('boardRead',{id}),data=await api('motionList',{id});
   const connection=await api('motionCloud',{op:'status',id}).catch(()=>({jobs:[],unavailable:true}));
   check();board=doc;auth=!!doc.consent;tasks=data.tasks;cloud=connection;
   const timeline=shots();selected=1;screen='groups';
   lanes=[1,2,3].map((i)=>{
     const saved=data.lanes.find(x=>x.lane===i);
     const shot=timeline[i-1]?.id||timeline[0]?.id||'';
     const l=saved?{...saved,refs:{...saved.refs}}:seed(shot,i);
     if(!timeline.some(x=>x.id===l.shot))l.shot='';
     return {...l,include:i===1,dirty:false}
   });
   if(focus){
    const found=lanes.find(l=>l.shot===focus);
    if(found)selected=found.lane;
    else{const empty=lanes.findIndex(l=>!l.version);if(empty>=0){lanes[empty]={...seed(focus,empty+1),dirty:false};selected=empty+1}}
    lanes.forEach(l=>l.include=l.lane===selected)
   }
   W.dirty=false;shell();layout()
 }
 function layout(){
   const body=q('.moContent');
   body.innerHTML=`<div class="moRibbon"><div class="moSwitch">${button('groups','三组制作',screen==='groups'?'on':'')}${button('history','任务记录 '+tasks.length,screen==='history'?'on':'')}</div>
    <label><input type="checkbox" id="moConsent" ${auth?'checked':''}>已获人物、动作及素材授权</label></div>
    <p class="moNote" role="status" hidden></p>
    ${screen==='groups'?`<div class="moQuick">
     ${button('pick:videos','批量选视频','moSoft','video')}${button('pick:all','统一人物图','moSoft','users')}${button('library','最近素材','','folder')}
     <span class="moGrow"></span><small>一次可选 1–3 个视频，按顺序分组</small></div>
     <div class="moTabs">${lanes.map(l=>button('tab:'+l.lane,'第 '+l.lane+' 组',l.lane===selected?'on':'')).join('')}</div>
    <section class="moGrid">${lanes.map(l=>`<article class="moLane" data-lane="${l.lane}" data-here="${l.lane===selected}">${laneHTML(l)}</article>`).join('')}</section>
    <div class="moBatch"></div>`:`<section class="moHistory">${historyHTML()}</section>`}`;
   batch();hydrate()
 }

 function media(l,key){
   const item=l.refs[key],id=l[key],name=item?.name||slots[key];
   const title=id?(item?.original===false?'仅预览 · 重新选图':name):key==='scene'?'场景图 · 可选':slots[key];
   return `<div class="moSlot ${key==='scene'?'moScene':''}" data-field="${key}">
    <button type="button" data-mo="pick:${key}" title="${esc(id?name:clickHint)}" aria-label="${slots[key]}，${esc(title)}">
    <span ${id?`data-ref="${esc(id)}"`:''}>${I(key==='video'?'video':key==='person'?'users':'clap',22)}</span>
    <b>${esc(title)}</b>${!id?I('plus',15):''}</button>
    ${id?`<button type="button" aria-label="移除${slots[key]}" data-mo="clear:${key}">×</button>`:''}
    ${id&&key!=='scene'?`<button type="button" class="moInspect" title="查看${slots[key]}" aria-label="查看${slots[key]}" data-mo="inspect:${key}">${I(key==='video'?'play':'expand',14)}</button>`:''}</div>`
 }
 function hydrate(host=room){
   for(const el of host.querySelectorAll('[data-ref],[data-preview]')){
    const id=el.dataset.ref||('result:'+el.dataset.preview);
    if(pool.size>72)pool.clear();
    if(!pool.has(id))pool.set(id,el.dataset.ref?api('boardMedia',{id}):api('motionMedia',{task:el.dataset.preview,which:'result'}));
    pool.get(id).then(({url})=>{
     if(!alive()||!el.isConnected)return;
     const movie=!!el.dataset.preview||el.closest('[data-field]')?.dataset.field==='video';
     const m=document.createElement(movie?'video':'img');
     if(movie){m.preload='metadata';m.playsInline=true;m.muted=true}
     else m.alt='';
     m.onerror=()=>{el.textContent='预览不可用'};m.src=url;el.replaceChildren(m)
    }).catch(()=>{pool.delete(id);el.textContent='请重新选择'})
   }
 }
 function select(key,label,pairs,v){return `<label>${label}<select data-setting="${key}">${options(pairs,v)}</select></label>`}
 function laneHTML(l){
   const sch=shots().map(s=>[s.id,s.title||'未命名分镜']);
   if(!l.shot)sch.unshift(['','请重新绑定分镜']);
   const cur=latest(l);
   return `<header><label><input type="checkbox" data-check ${l.include?'checked':''}><span>第 ${l.lane} 组</span></label><span class="moGrow"></span><small class="moState">${esc(phase(l))}</small>
     <button type="button" data-mo="library" class="moFolder" title="从最近素材导入到第 ${l.lane} 组" aria-label="从最近素材导入到第 ${l.lane} 组">${I('folder',16)}</button></header>
     ${cur?.result?`<button class="moResult" data-mo="view:${esc(cur.task)}"><span data-preview="${esc(cur.task)}"></span><b>${I('play',16)} 查看成片</b></button>`:''}
     <div class="moPair">${media(l,'video')}${media(l,'person')}</div>
     ${media(l,'scene')}
     ${lanes[0].person||l.video?`<div class="moLine moSub"><small>${l.refs.video?.duration?'原片 '+Number(l.refs.video.duration).toFixed(1)+' 秒':''}</small>${!lanes[0].person?'':l.lane>1?button('reuse','沿用第 1 组人物','moBare','',l.person===lanes[0].person):button('share','复用人物','moBare','',lanes.slice(1).every(x=>x.person===l.person))}</div>`:''}
     <details class="moMore" ${l.expanded?'open':''}><summary>更多设置 <span>${esc(quickInfo(l))}</span></summary>
     <div class="moParams">${select('shot','绑定分镜',sch,l.shot)}
     <small>${esc(info(l.refs.video)||'本机 0.5–60 秒 · 云端 4–15 秒')}</small>
     <div class="moTwo">${['start','end'].map((k,i)=>`<label>${i?'结束':'起点'}（秒）<input type="number" min="0" step="0.1" data-setting="${k}" value="${l[k]}" inputmode="decimal"></label>`).join('')}</div>
     <div class="moTwo">${select('resolution','本机分辨率',[['auto','自动'],...['480p','720p','1080p'].map(x=>[x,x])],l.resolution)}
     ${select('audio','成片声音',[['original','保留原声'],['model','成片自带'],['mute','静音']],l.audio)}</div>
     <label>动作与镜头要求<textarea data-setting="prompt" rows="3" maxlength="1000" placeholder="描述动作、站位与镜头要求">${esc(l.prompt||'')}</textarea></label>
     ${button('save','保存本组设置','moSoft','',!ready(l))}</div></details>
     <div class="moBottom">${footer(l,cur)}</div>`
 }
 function quickInfo(l){
   return (Number.isFinite(seconds(l))?seconds(l)+' 秒':'调整时长')+' · '+({original:'原声',model:'自带',mute:'静音'}[l.audio]||'')
 }
 function phase(l){
   const t=latest(l),j=activeJob(t);
   return l.working?'处理中':l.dirty?'未保存':t?.result?'成片就绪':j?stages[j.state]||'查看记录':t?'已准备':l.version?'已保存':'待配置'
 }
 function footer(l,t){
   const j=activeJob(t),id=t?.task||'';
   const hint=l.working||l.error||j?.message||t?.warning||(t?.result?'小马回来啦，您看看🐎':t?'已准备 '+info(t.clip):!l.shot?'请重新选择分镜':!sourceOK(l)?'请选择动作视频和人物原图':!clipOK(l)?'请选取 0.5 至 60 秒的有效片段':l.refs.video?.audio===false&&l.audio==='original'?'原片无声音，请换成静音或成片自带':'本机片段 '+seconds(l)+' 秒');
   const open=t?.result;
   return `<small class="moHint" data-bad="${!!l.error}">${esc(hint)}</small>
    ${!t?`<div class="moLine">${button('prepare','准备素材','moSoft','',!ready(l))}${button('generateNow','单组生成','moMain','magic',!ready(l)||cloud.unavailable)}</div>`:
     `<div class="moLine">${button('view:'+id,open?'同步对比':'看片段',open?'moMain':'moSoft','play') }${open?button('film:'+id,'转入剪辑'):button('import:'+id,'导入成片','','',locked(j)&&!manual(j))}</div>
      ${open?button('attach:'+id,'写入分镜','moWide','',!t.current):jobButtons(j,t)}
     `}`
 }
 function jobButtons(j,t){
   if(!j)return button('generate:'+t.task,'单组生成','moWide moMain','magic',cloud.unavailable);
   if(j.state==='unknown')return button('bind:'+j.key,'关联平台任务号','moWide');
   if(canQuery(j))return button('query:'+j.key,j.state==='retry'?'继续查询':'查询进度','moWide');
   if(j.state==='failed')return button('generate:'+t.task,'重新生成（计费）','moWide');
   return button('refresh','刷新任务','moWide')
 }
 function refreshLane(l,repaint=false){
   const card=q('[data-lane="'+l.lane+'"]');if(!card)return;
   if(repaint){card.innerHTML=laneHTML(l);hydrate(card)}
   else{
    card.querySelector('.moState').textContent=phase(l);card.querySelector('.moBottom').innerHTML=footer(l,latest(l));
    card.querySelector('.moMore summary span').textContent=quickInfo(l);
    card.querySelector('[data-mo=save]').disabled=!ready(l);
    if(card.querySelector('.moResult')&&!latest(l)?.result)card.querySelector('.moResult').remove()
   }
   batch()
 }
 function batch(){
   const host=q('.moBatch');if(!host)return;
   const group=lanes.filter(l=>l.include);
   const valid=group.filter(ready),eligible=valid.filter(l=>!latest(l)?.result&&!locked(activeJob(latest(l))));
   host.innerHTML=`<div><strong>已选 ${group.length} 组 · 可生成 ${eligible.length} 组</strong><small>准备仅在本机进行。生成前确认上传和费用。</small></div><span class="moGrow"></span>
    ${button('batchPrepare','准备选中组','','',!valid.length)}${button('batchCloud','生成选中组','moMain','magic',!eligible.length||cloud.unavailable)}`
 }
 function historyHTML(){
   const names=tasks.map(t=>{
    const j=activeJob(t);
    return `<article class="moRecord"><div><strong>第 ${t.lane} 组 · ${esc(shotTitle(t.shot))}</strong>
    <small>${esc(stamp(t.changed))} · V${t.version} · ${esc(info(t.result||t.clip))}</small>
    ${j?.taskId?`<small>平台任务号 ${esc(j.taskId)}</small>`:''}
    <small>${esc((t.current?'':'历史版本 · 不覆盖现有分镜。')+(t.warning||j?.message||''))}</small></div>
    <div class="moLine"><span class="moState">${esc(t.status==='missing'?'文件失效':t.result?'成片就绪':j?stages[j.state]||'待查询':'本机已准备')}</span>
    ${t.status==='missing'?'':button('view:'+t.task,t.result?'同步对比':'看片段','moSoft','play')}
    ${t.status==='missing'?'':t.result?button('film:'+t.task,'转入剪辑')+(t.current?button('attach:'+t.task,'写入分镜','moMain'):''):j?(jobButtons(j,t)+(t.current&&manual(j)?button('import:'+t.task,'导入成片') : '')):t.current?button('import:'+t.task,'导入成片'):''}</div></article>`
   });
   return `<div class="moLine"><strong>本画布的任务</strong><span class="moGrow"></span>${button('refresh','刷新','moBare','sync')}</div>${names.join('')||'<p>还没有任务。选好素材后，点「准备素材」生成本机片段。</p>'}`
 }
 async function upload(kind,file,task=''){
   allowed();if(!file)return;
   const movie=kind==='video'||kind==='result';
   if(!file.size)throw Error('文件为空，请重新选择。');
   let result;
   if(movie){
    if(kind==='result'&&file.size>512*1024**2)throw Error('导入成片限 512 MiB、180 秒。');
    if(!mediaFile(file)||file.size>4294967296)throw Error('请选择不超过 4 GiB 的本机视频。');
    const {path}=await send('/api/upload?name='+encodeURIComponent(file.name),file,'PUT');
    if(kind==='result'){
      const saved=await api('motionImport',{task,path,consent:true});
      upsert(saved);layout();tell(saved.warning||'小马回来啦，您看看🐎');return
    }
    result=await api('boardAttach',{kind:'video',path,name:file.name,consent:true})
   }else{
    if(!/image\/(jpeg|png|webp)$/.test(file.type)||file.size>32*1024*1024)throw Error('请选择不超过 32 MB 的 JPG、PNG 或 WebP 图片。');
    let token='';const size=512*1024;
    for(let i=0;i*size<file.size;i++){
     const data=await new Promise((resolve,reject)=>{
       const t=new FileReader();t.onload=()=>resolve(t.result.split(',')[1]);t.onerror=()=>reject(Error('图片读取失败'));t.readAsDataURL(file.slice(i*size,(i+1)*size))
     });
     const next=await api('motionImage',{consent:true,name:file.name,token,index:i,data,done:(i+1)*size>=file.size});
     token=next.token;result=next
    }
    if(result.id)result.original=true
   }
   if(!result?.id)throw Error('素材没有写入，请重新选择。');
   return result
 }
 async function assign(list,kind,result){
   allowed();
   const other=kind==='scene'?'person':kind==='person'?'scene':'';
   if(other&&list.some(l=>l[other]===result.id))throw Error('人物和场景不能使用同一张图片，请重新选择。');
   if(other&&list.some(l=>l[other]&&l.refs[other]?.name===result.name)&&!await dialog('图片名称相同','<p>人物与场景需要不同的图片。请核实两张图片的内容。</p>','确认是不同图片'))return false;
   await ensureDraft();
   for(const l of list){
    if(l[kind]===result.id)continue;
    l[kind]=result.id;l.refs[kind]=result;
    if(kind==='video'){
     l.include=true;l.start=0;l.end=Math.min(60,Number(result.duration)||5,Math.max(.5,l.end||5));
     if(result.audio===false&&l.audio==='original')l.audio='mute'
    }
    changed(l)
   }
   return true
 }
 async function pick(start,key,files){
   allowed();const movie=['video','videos'].includes(key);
   if(movie&&(files.length>3||files.some(f=>!mediaFile(f))))throw Error('每次可选 1 至 3 个视频，请检查格式。');
   if(!movie&&files.length>1)throw Error('每次请选择一张图片。');
   const kind=movie?'video':key==='all'?'person':key;
   const groups=key==='all'?lanes:files.map((_,i)=>lanes[(start+i-1)%3]);
   if(groups.length>1&&groups.some(l=>l[kind])&&!await dialog('替换已选素材',`<p>将替换第 ${groups.map(l=>l.lane).join('、')} 组的${slots[kind]}，原任务仍可在记录中查看。</p>`,'确认替换'))return;
   let count=0;
   try{
    for(const [i,file] of files.entries()){
     tell('正在导入本机素材 '+(i+1)+' / '+files.length+'…');
     const asset=await upload(kind,file);
     if(await assign(key==='all'?lanes:[groups[i]],kind,asset))count++
    }
   }finally{
    if(alive()){selected=start;layout()}
   }
   if(count>1)tell('已按顺序分到第 '+groups.map(l=>l.lane).join('、')+' 组。')
 }
 async function library(l){
   allowed();
   let key=!l.video?'video':'person',offset=0,loading=false;
   const open=dialog('最近素材',`<div class="moShelfTools">
    <label>应用到<select id="moDest">${options(lanes.map(x=>[String(x.lane),'第 '+x.lane+' 组']),String(l.lane))}</select></label>
    <label>素材位置<select id="moTarget">${options(['video','person','scene'].map(k=>[k,slots[k]]),key)}</select></label>
    <label><input type="checkbox" id="moAll">全部组</label></div>
    <div class="moShelf"></div><div class="moLine moShelfFoot"><small role="status"></small><span class="moGrow"></span>
    <button data-prev>上一页</button><button data-next>下一页</button></div>`,null,'moLibrary');
   const box=q('.moShelf'),dest=q('#moDest'),target=q('#moTarget'),all=q('#moAll'),prev=q('[data-prev]'),next=q('[data-next]'),status=q('.moShelfFoot small');
   async function show(){
    if(loading)return;
    loading=true;box.innerHTML='';status.textContent='读取本机素材…';
    if(key==='video')all.checked=false;
    all.disabled=key==='video';dest.disabled=all.checked;prev.disabled=next.disabled=target.disabled=true;
    try{
     const {items,more}=await api('motionLibrary',{kind:key==='video'?'video':'image',offset});
     if(!box.isConnected)return;
     status.textContent=items.length?'点击素材，放入所选位置':'暂无素材，请先从本机选择文件。';
     box.innerHTML=items.map(a=>`<button data-asset="${esc(a.id)}" data-field="${key}" title="${esc(a.name)}"><span data-ref="${esc(a.id)}"></span><b>${esc(a.name)}</b></button>`).join('');
     hydrate(box);next.disabled=!more
    }catch(e){status.textContent=e.message}
    finally{loading=false;prev.disabled=!offset;target.disabled=false}
   }
   prev.onclick=()=>{offset=Math.max(0,offset-12);show()};
   next.onclick=()=>{offset+=12;show()};
   target.onchange=()=>{key=target.value;offset=0;show()};
   all.onchange=()=>dest.disabled=all.checked;
   box.onclick=e=>{const id=e.target.closest('[data-asset]')?.dataset.asset;if(id)modalDone({id,key,lane:+dest.value,all:all.checked})};
   show();const chosen=await open;if(!chosen)return;
   const list=chosen.all?lanes:[lanes[chosen.lane-1]],asset=await api('motionRef',{id:chosen.id});
   if(list.some(x=>x[chosen.key]&&x[chosen.key]!==chosen.id)&&!await dialog('更换素材','<p>所选位置已有素材，确认替换？原任务可在记录中查看。</p>','确认替换'))return;
   if(await assign(list,chosen.key,asset)){selected=chosen.lane;layout()}
 }
 function changed(l){l.dirty=true;l.error='';dirty()}
 function upsert(t){tasks=[t,...tasks.filter(x=>x.task!==t.task)]}
 async function sync(){
   if(!board.id)return;
   const data=await api('motionList',{id:board.id});tasks=data.tasks;
   cloud=await remote('status').catch(()=>({jobs:[],unavailable:true}));check();
   if(screen==='history')q('.moHistory').innerHTML=historyHTML();
   else lanes.forEach(l=>refreshLane(l,true))
 }
 async function consent(){
   allowed();await ensureDraft();if(board.consent)return;
   board=await api('boardSave',{...board,consent:true})
 }
 async function save(l){
   if(!ready(l))throw Error('请选择分镜、视频、人物原图和有效片段。');
   await consent();
   if(l.dirty||!l.version||l.revision!==board.revision){
    const {version,video,person,scene,start,end,resolution,audio,prompt}=l;
    const rec=await api('motionSave',{...base(l),version,video,person,scene,start,end,resolution,audio,prompt,consent:true});
    Object.assign(l,rec,{dirty:false});dirty()
   }
 }
 async function prepare(l,persist=false){
   l.working=persist?'正在保存':'小马马上干，您喝茶！🍵';l.error='';refreshLane(l);
   try{
    await save(l);
    if(!persist&&!latest(l))upsert(await api('motionPrepare',{...base(l),version:l.version,consent:true}))
   }catch(e){l.error=e.message;throw e}
   finally{l.working='';if(alive())refreshLane(l)}
 }

 async function compare(t){
  const a=await api('motionMedia',{task:t.task,which:'clip'});
  const b=t.result&&await api('motionMedia',{task:t.task,which:'result'});
  const open=dialog(b?'同步对比':'片段预览',`<div class="moPlayers ${b?'dual':''}">${[a,b].filter(Boolean).map((v,i)=>`<figure><figcaption>${i?'成片':'原片片段'}</figcaption><video playsinline preload="metadata" src="${esc(v.url)}" ${b&&!i?'muted':''}></video></figure>`).join('')}</div>
  <div class="moLine"><button data-play>播放</button><input aria-label="播放进度" type="range" min="0" value="0" step="0.04"><output></output></div>
  ${b?'<label>试听<select id="moTrack"><option value="1">成片</option><option value="0">原片</option><option value="2">静音</option></select></label>':''}
  <p role="status">${esc(t.warning||'')}</p>`,null,'moScreen');
  const vs=qa('.moPlayers video'),btn=q('[data-play]'),range=q('#moDialog input'),out=q('#moDialog output'),msg=q('#moDialog [role=status]');
  let raf=0,playing=false;
  const limit=()=>Math.min(...vs.map(m=>m.duration||Infinity));
  function pause(){cancelAnimationFrame(raf);playing=false;vs.forEach(v=>v.pause());btn.textContent='播放'}
  function draw(){
   const t=vs[0].currentTime,d=limit();
   if(isFinite(d)){range.max=d;range.value=t;out.textContent=t.toFixed(1)+' / '+d.toFixed(1)+' s'}
   if(!playing)return;
   if(t>=d-.02||vs.some(m=>m.ended))return pause();
   if(vs[1]&&Math.abs(vs[1].currentTime-t)>.1)vs[1].currentTime=t;
   cancelAnimationFrame(raf);raf=requestAnimationFrame(draw)
  }
  for(const v of vs){v.onloadedmetadata=draw;v.onended=pause;v.onerror=()=>{pause();msg.textContent='无法解码视频，请核实格式。'}}
  btn.onclick=async()=>{
    if(playing)return pause();
    if(vs.some(v=>v.ended||v.currentTime>=limit()-.05))vs.forEach(v=>v.currentTime=0);
    playing=true;btn.textContent='暂停';
    try{await Promise.all(vs.map(v=>v.play()));if(playing)draw()}catch{pause();msg.textContent='视频播放失败。'}
  };
  range.oninput=()=>{pause();vs.forEach(v=>v.currentTime=Number(range.value));draw()};
  if(b)q('#moTrack').onchange=e=>vs.forEach((v,i)=>v.muted=i!==Number(e.target.value));
  try{await open}finally{pause();vs.forEach(v=>{v.removeAttribute('src');v.load()})}
 }
 const credentials=()=>cloud.configured?'':'<label>RunningHub API Key<input type="password" minlength="6" maxlength="512" name="apiKey" autocomplete="off" spellcheck="false" required></label><small>仅本次请求使用，不保存在页面。续查时请重新输入。</small>';
 async function generate(list){
  allowed();const chosen=list.map(t=>{
   if(!t?.current||t.result||locked(activeJob(t)))throw Error('请先准备选中组，已有成片或正在执行的组请取消勾选。');
   const l=lanes[t.lane-1],n=t.clip?.duration??seconds(l);
   if(latest(l)?.task!==t.task)throw Error('请重新准备修改后的组。');
   if(n<3.95||n>15.05)throw Error('第 '+l.lane+' 组请裁为 4 至 15 秒，重新准备后再生成。');
   return {t,l,n}
  });
  if(!chosen.length)throw Error('请勾选至少一组。');
  const answer=await dialog('确认付费生成 · '+chosen.length+' 组',`<p>RunningHub · Seedance 2.5　目标 720p</p>
   ${chosen.map(({l,n})=>`<section><b>第 ${l.lane} 组 · ${esc(shotTitle(l.shot))} · 约 ${n%1===.5&&Math.floor(n)%2===0?Math.floor(n):Math.round(n)} 秒</b><small>${esc(['动作片段 '+l.start+'–'+l.end+' 秒',l.refs.video?.name,l.refs.person?.name,l.refs.scene?.name].filter(Boolean).join(' · '))}</small></section>`).join('')}
   <p>将向 RunningHub 上传静音裁剪视频、人物和所选场景的 JPEG 副本及提示词。原声仅在本机合入。按 Token 收费，金额以平台账单为准。重新提交可能再次计费。</p>
   ${credentials()}<label class="moCheck"><input name="confirm" type="checkbox" required>素材允许外发，我确认上传并付费生成。</label>`,'确认付费生成');
  if(!answer)return;
  let done=0;const failed=[];
  try{
   for(const {t,l} of chosen){
    tell('第 '+l.lane+' 组正在提交，请勿重复操作。');
    cloud=await remote('submit',{...base(l),revision:t.revision,task:t.task,consent:true,apiKey:answer.apiKey||''});
    const j=activeJob(t);
    if(j?.state==='failed'){failed.push(l.lane);continue}
    if(!j||j.state==='unknown')throw Error('第 '+l.lane+' 组尚未确认，请核对平台订单并关联任务号。');
    done++;
   }
  }catch(e){throw Error('已接收 '+done+' 组。'+(e.message||'请检查任务记录。')+' 后续组已暂停。')}
  finally{answer.apiKey='';if(alive())await sync()}
  tell('已提交 '+done+' 组。'+(failed.length?'第 '+failed.join('、')+' 组未成功，请查看任务记录。':'可在任务记录中继续查询。'),!!failed.length)
 }
 async function query(j,bind){
  const answer=bind||!cloud.configured?await dialog(bind?'关联已提交任务':'继续查询进度',
   (bind?'<p>请先在平台订单中核对对应视频，确认任务编号后再关联。不会重新提交。</p><label>平台任务号<input name="taskId" maxlength="150" required></label>':'<p>只查询现有任务，不重复提交。</p>')+credentials(),bind?'确认关联':'查询'):{};if(!answer)return;
  try{cloud=await remote(bind?'bind':'query',{key:j.key,taskId:answer.taskId,apiKey:answer.apiKey||''})}
  catch{throw Error('查询未完成，请检查平台任务号与连接设置。')}
  finally{answer.apiKey='';if(alive())await sync()}
 }
 async function leave(){
  if(!dirty())return true;
  const answer=await dialog('离开前保存修改？','<p>未保存的素材和参数将丢失。可以先返回逐组保存，再切换。</p>','放弃未保存修改');
  if(!answer)return false;
  W.dirty=false;return true
 }


 async function action(cmd,l,id){
  const t=tasks.find(x=>x.task===id);
  if(['back','canvas','switch','new'].includes(cmd)){
   if(!await leave()){if(cmd==='switch')q('#moProject').value=board.id||'';return}
   if(cmd==='new'){try{return await create()}finally{if(alive())dirty()}}
   if(cmd==='back'){W.version++;return studioPage()}
   if(cmd==='canvas'){await ensureDraft();return crNodes(board.id)}
   return load(id)
  }
  if(cmd==='groups'||cmd==='history'){screen=cmd;layout();if(screen==='history')await sync();return}
  if(cmd==='refresh')return sync();
  if(cmd==='tab'){selected=+id;layout();return}
  if(cmd==='view')return compare(t);
  if(cmd==='inspect'){
   const {url}=await api('boardMedia',{id:l[id]});
   return dialog(slots[id],`<figure><figcaption>${esc(l.refs[id]?.name||'')}</figcaption>
     ${id==='video'?`<video controls playsinline preload="metadata" src="${esc(url)}"></video>`:`<img class="moFull" alt="人物预览" src="${esc(url)}">`}
     </figure>`,null,'moScreen')
  }
  if(cmd==='bind'||cmd==='query')return query(cloud.jobs.find(j=>j.key===id),cmd==='bind');
  if(cmd==='clear'){l[id]='';delete l.refs[id];changed(l);layout();return}
  if(cmd==='share'||cmd==='reuse'){
   const m=lanes[0];if(!m.person)return;
   const list=cmd==='share'?lanes.slice(1):[l];
   if(list.some(z=>z.person&&z.person!==m.person)&&!await dialog('替换人物图','<p>将使用第 1 组人物图，修改后需要重新准备素材。</p>','确认复用'))return;
   await assign(list,'person',m.refs.person);
   layout();return
  }
  if(cmd==='save'||cmd==='prepare'){await prepare(l,cmd==='save');layout();tell(cmd==='save'?'本组已保存。':'本机片段已准备。可导入已有成片（≤ 512 MiB、180 秒）或确认付费生成。');return}
  if(cmd==='batchPrepare'){
   const list=lanes.filter(z=>z.include&&ready(z));let count=0;
   for(const x of list){check();try{await prepare(x);count++}catch{check()}}
   layout();tell('准备完成 '+count+' / '+list.length+' 组。'+(count<list.length?'请检查未完成组的提示。':''),count<list.length);return
  }
  if(cmd==='library')return library(l||lanes[selected-1]);
  if(cmd==='generate')return generate([t]);
  if(cmd==='batchCloud'||cmd==='generateNow'){
   allowed();
   const list=cmd==='batchCloud'?lanes.filter(z=>z.include&&ready(z)&&!latest(z)?.result&&!locked(activeJob(latest(z)))):[l];
   for(const x of list)if(seconds(x)<4||seconds(x)>15)throw Error('第 '+x.lane+' 组请在「更多设置」中裁为 4 至 15 秒。');
   for(const x of list)if(!latest(x))await prepare(x);
   return generate(list.map(latest))
  }
  if(cmd==='film'||cmd==='attach'){
   allowed();
   if(dirty()&&!await dialog('还有未保存的组','<p>继续后会离开当前配对，未保存的素材位置和参数将丢失。已导入文件仍可从「最近素材」选取。</p>','放弃未保存修改并继续'))return;
   if(cmd==='attach'){
    if(!t?.current||!t.result)throw Error('当前版本无法回写。');
    if(!await dialog('写入分镜',`<p>将第 ${t.lane} 组的成片写入「${esc(shotTitle(t.shot))}」。该分镜原有产出会被替换，其他同分镜候选保留在任务记录。</p>`,'写入分镜'))return;
    const updated=await api('motionAttach',{task:id,consent:true});
    await load(updated.id);tell('已写入分镜，可在画布查看产出。');return
   }
   const {path}=await api('motionFilm',{task:id,consent:true});
   const project=await workAPI('studio/create',{path,title:(board.name+' · '+shotTitle(t.shot)).slice(0,100)});
   check();W.dirty=false;
   try{return await toEditor(project)}finally{if(alive())dirty()}
  }
 }
 async function run(fn){
  if(busy||!alive())return;
  busy=true;room.setAttribute('aria-busy','true');
  const siblings=qa(':scope > :not(dialog)');siblings.forEach(el=>el.inert=true);
  tell('');
  try{await fn()}catch(e){if(alive()){tell(e.message,true);flash(e.message)}}
  finally{busy=false;room.removeAttribute('aria-busy');siblings.forEach(el=>el.inert=false)}
 }
 async function authorize(){
  if(auth)return true;
  const ok=await dialog('确认素材授权','<p>素材将保存在本机。云端生成前会单独确认上传内容和费用。</p><label class="moCheck"><input name="authorized" type="checkbox" required>已获人物、动作及素材授权</label>','确认并继续');
  if(!ok||!alive())return false;
  auth=true;q('#moConsent').checked=true;return true
 }
 room.addEventListener('click',e=>{
  const b=e.target.closest('[data-mo]');if(!b||busy)return;
  const [cmd,id]=b.dataset.mo.split(':'),lane=Number(b.closest('[data-lane]')?.dataset.lane);
  if(!auth&&['pick','import','library','reuse','share','save','prepare','batchPrepare','generate','generateNow','batchCloud','attach','film'].includes(cmd)){
   run(authorize).then(()=>{if(auth&&alive()&&b.isConnected)b.click()});
   return
  }
  if(cmd==='pick'||cmd==='import'){
   if(cmd==='import'){
    const j=activeJob(tasks.find(t=>t.task===id));
    if(manual(j)&&!confirm('手动导入后，PathPony将停止本任务的取回重试。平台任务仍可能继续运行或计费。请确认选用同一任务的成片，限 512 MiB、180 秒。'))return
   }
   const f=q('#moFile');f.value='';f.multiple=id==='video'||id==='videos';
   f.accept=cmd==='import'||f.multiple?'.mp4,.mov,.m4v,.mkv,.webm,.avi':'image/jpeg,image/png,image/webp';
   f.onchange=()=>{if(f.files[0])run(()=>cmd==='import'?upload('result',f.files[0],id):pick(lane||1,id,[...f.files]))};f.click();return
  }
  run(()=>action(cmd,lanes[lane-1],id))
 });
 room.oninput=e=>{
  const el=e.target;if(!el.dataset.setting||busy)return;
  const l=lanes[+el.closest('[data-lane]').dataset.lane-1],key=el.dataset.setting;
  l[key]=el.type==='number'?el.valueAsNumber:el.value;changed(l);refreshLane(l)
 };
 room.onchange=e=>{
   const el=e.target;if(busy)return;
   if(el.id==='moProject')return run(()=>action('switch',null,el.value));
   if(el.id==='moConsent'){auth=el.checked;tell('');return}
   if(el.hasAttribute('data-check')){lanes[+el.closest('[data-lane]').dataset.lane-1].include=el.checked;batch()}
 };
  room.addEventListener('toggle',e=>{if(e.target.matches('.moMore')&&e.target.isConnected)lanes[+e.target.closest('[data-lane]').dataset.lane-1].expanded=e.target.open},true);
  room.ondragover=e=>{if(e.target.closest('[data-field]'))e.preventDefault()};
 room.ondrop=e=>{
  const slot=e.target.closest('[data-field]');if(!slot)return;
  e.preventDefault();const l=lanes[+slot.closest('[data-lane]').dataset.lane-1];
  const files=[...e.dataTransfer.files];if(files.length)run(async()=>{if(await authorize())await pick(l.lane,slot.dataset.field,files)})
 };
  if(!projects.length){
    board=blank('动作项目 1');auth=board.consent;
    lanes=[1,2,3].map(i=>({...seed('shot'+i,i),include:i===1,dirty:false}));
    shell();layout()
  }
 else await load(projects.some(p=>p.id===preferred)?preferred:projects[0].id,target)
}


export { crMotion };
