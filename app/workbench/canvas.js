import {crAPI, crRead} from './creative-api.js';
import {crMotion} from './motion.js';

// Local canvas. Model changes, camera movement, media tickets and undo history are distinct.
async function crNodes(preferred=''){
 if(W.page!=='studio'||W.dirty)return;
 const stamp=++W.version;
 const [projects,legacy]=await Promise.all([crAPI('boardList'),crRead('node')]);
 if(W.page!=='studio'||stamp!==W.version)return;
 const page=$('page');
 page.innerHTML='<section id="cb" aria-label="人物与动作创作画布"></section>';
 const root=$('cb'),alive=()=>root.isConnected&&W.page==='studio'&&W.version===stamp;
 const q=s=>root.querySelector(s),qa=s=>[...root.querySelectorAll(s)];
 const labels={person:'固定人物',outfit:'服装造型',motion:'动作参考',shot:'分镜',output:'成片'};
 const strokes={
  person:'M12 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8ZM4 21v-2c0-3 4-5 8-5s8 2 8 5v2',
  outfit:'M8 4 3 6 1 12l5 1v7h12v-7l5-1-2-6-5-2a4 4 0 0 1-8 0Z',
  motion:'M3 6h12v12H3zM15 10l6-3v10l-6-3z',
  shot:'M3 10h18v10H3zM3 10 2 5l18-3 1 5zM7 5l3 4m3-5 3 4M8 10l-3 4m9-4-3 4m9-4-3 4',
  output:'M4 3h16v18H4zM10 8l6 4-6 4z',
  add:'M12 5v14M5 12h14',undo:'M9 5 3 11l6 6M3 11h11c5 0 6 3 6 8',redo:'M15 5l6 6-6 6m6-6H10c-5 0-6 3-6 8',
  fit:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z',
  tool:'M3 7h6m4 0h8M3 17h9m4 0h5M9 4h4v6H9zm3 10h4v6h-4z',back:'M19 12H4m7-7-7 7 7 7',
  expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  save:'M4 3h13l4 4v14H4zM8 3v6h8V3M8 21v-8h8v8',arrange:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zm11 0h7v6h-7z',
  link:'M9 15l6-6m-5-1 3-3a4 4 0 0 1 6 6l-3 3m-2 2-3 3a4 4 0 0 1-6-6l3-3',
  close:'M5 5l14 14M5 19 19 5',more:'M4 7h16M4 12h16M4 17h16',
  play:'M7 4l13 8-13 8z',minus:'M5 12h14'
 };
 const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${strokes[k]}"/></svg>`;
 const btn=(k,t,i='',css='',compact=false)=>`<button type="button" data-c="${esc(k)}" class="${css}" title="${esc(t)}" aria-label="${esc(t)}">${i?icon(i):''}${compact?'':'<span>'+esc(t)+'</span>'}</button>`;
 const tool=(k,t,i)=>btn(k,t,i,'cbSquare',true);
 const pick=(key,opts,value,attr='')=>`<select data-b="${key}" ${attr}>${options(opts.map(x=>Array.isArray(x)?x:[x,x]),value)}</select>`;
 const field=(key,t,obj,h='',multi=false,len=120)=>`<label>${t}${multi?`<textarea rows="4" maxlength="${len}" data-b="${key}" placeholder="${esc(h)}">${esc(obj[key]||'')}</textarea>`:`<input data-b="${key}" maxlength="${len}" value="${esc(obj[key]||'')}" placeholder="${esc(h)}">`}</label>`;
 const clone=o=>JSON.parse(JSON.stringify(o)),fresh=()=>Math.random().toString(36).slice(2,12);
 const make=(kind,x,y,title=labels[kind])=>({kind,id:fresh(),x,y,title,seconds:5,body:'',angle:'中景',field:'',service:'',ref:'',file:''});
 function initial(){
   const nodes=[make('person',0,0),make('outfit',0,171),make('motion',0,342),make('shot',320,151,'分镜 01'),make('output',640,151)];
   let i=1;while(projects.some(p=>p.name==='画布 '+i))i++;
   return {name:'画布 '+i,id:'',aspect:'9:16',provider:'本地制作',state:'草稿',consent:false,nodes,links:nodes.slice(0,4).map((n,i)=>[n.id,nodes[i<3?3:4].id])};
 }
 let doc=initial(),zoom=1,dx=0,dy=0,side='',focus='',start='',drag=null,history=[],future=[],busy=false,last='',pristine=true;
 const find=id=>doc.nodes.find(n=>n.id===id),shots=()=>doc.nodes.filter(n=>n.kind==='shot');
 const video=n=>['motion','output'].includes(n.kind),source=n=>!['shot','output'].includes(n.kind);
 const box=n=>({w:230,h:source(n)?148:190});
 const connected=id=>doc.links.some(([a,b])=>a===id&&find(b).kind==='output');
 const urls=new Map(),visits=new Map();
 const working='小马马上干，您喝茶！🍵',finished='小马回来啦，您看看🐎';
 const imageFiles='image/png,image/jpeg,image/webp',movieFiles='.mp4,.mov,.m4v,.mkv,.avi,.webm';
 const resultVideo=n=>n.output&&n.outputKind==='video';
 const preview=(id,kind,output=false)=>`<div class="cbMedia" data-media="${esc(id)}" data-kind="${kind==='video'?'video':'image'}" data-result="${output?'1':'0'}"></div>`;
 function tabs(){
   const rows=doc.id?projects:[...projects,doc];
   q('.cbPages').innerHTML=`<div class="cbTabs" role="tablist" aria-label="我的画布">${rows.map(p=>`<button type="button" role="tab" aria-selected="${doc.id===p.id}" data-c="switch:${esc(p.id)}" title="${esc(p.name)}"><span>${esc(p.id===doc.id?doc.name:p.name)}</span></button>`).join('')}</div>${btn('new','新建画布','add')}`;
   const tab=q('[aria-selected=true]');if(tab)tab.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 function activity(n,phase=''){
   const el=q(`[data-node="${n.id}"] .cbState`);
   if(el){el.dataset.phase=phase;el.textContent=phase==='busy'?working:phase==='ok'?finished:phase==='error'?'预览失败，请检查素材':''}
 }
 function normalize(d){
   for(const n of d.nodes){
     if(n.kind==='output'&&n.ref&&!n.output){n.output=n.ref;n.outputName=n.file;n.outputKind='video';n.ref=n.file=''}
   }
   return d
 }

 const point=(n,out)=>[n.x+(out?box(n).w:0),n.y+box(n).h/2];
 const curve=([x,y],[u,v])=>{const w=Math.max(50,Math.abs(u-x)*.48);return `M${x} ${y} C${x+w} ${y} ${u-w} ${v} ${u} ${v}`};
 function top(){
  q('.cbTop').innerHTML=tool('back','返回制作项目','back')+`<div class="cbTitle"><strong>人物与动作</strong><small id="cbStatus"></small></div>
  <input aria-label="项目名称" data-b="name" maxlength="100" value="${esc(doc.name)}">
  ${pick('open',[['','我的画布 · '+projects.length],...projects.map(x=>[x.id,x.name]),...legacy.map(x=>['old-'+x.id,'旧配置 · '+x.name])],'','aria-label="打开项目"')}`+
  btn('migrate','动作迁移','motion')+btn('project','项目设置','tool')+btn('save','保存','save','cbMain')+btn('export','导出','download');
  tabs();status()
 }
 function status(){
   q('#cbStatus').textContent=busy?'处理中…':W.dirty?'修改未保存':doc.id?'已保存 · V'+doc.revision:'仅本机';
   q('[data-c=undo]').disabled=!history.length;q('[data-c=redo]').disabled=!future.length;
   q('#cbAuth').checked=doc.consent;
   const a=q('.cbTabs [aria-selected=true]');if(a)a.classList.toggle('dirty',!!W.dirty)
 }
 function change(group=''){
  if(!group||group!==last){history.push(clone(doc));if(history.length>60)history.shift()}
  future=[];last=group;pristine=false;W.dirty=true;status()
 }
 function undo(back){
   const [a,b]=back?[history,future]:[future,history];
   if(!a.length)return;
   b.push(clone(doc));const {id,revision}=doc;doc={...a.pop(),id,revision};W.dirty=true;last='';start='';
   if(!find(focus))focus='';
   if(side==='node'&&!focus)side='';
   top();paint();drawer()
 }
 function bounds(){
  const x=Math.min(...doc.nodes.map(n=>n.x)),y=Math.min(...doc.nodes.map(n=>n.y));
  return {x,y,w:Math.max(...doc.nodes.map(n=>n.x+box(n).w))-x,h:Math.max(...doc.nodes.map(n=>n.y+box(n).h))-y}
 }
 function camera(){
   const v=q('.cbWorld');v.style.transform=`translate(${dx}px,${dy}px) scale(${zoom})`;
   const stage=q('.cbStage');stage.style.backgroundPosition=`${dx}px ${dy}px`;
   stage.style.backgroundSize=`${21*zoom}px ${21*zoom}px`;
   q('[data-c=actual]').textContent=Math.round(zoom*100)+'%'
 }
 function fit(){
   const v=q('.cbStage'),b=bounds();
   zoom=Math.max(.16,Math.min(1.25,(v.clientWidth-68)/b.w,(v.clientHeight-92)/b.h));
   dx=(v.clientWidth-b.w*zoom)/2-b.x*zoom;dy=(v.clientHeight-b.h*zoom)/2-b.y*zoom-16;camera()
 }
 function zoomAt(f,x,y){
   const v=q('.cbStage');x??=v.clientWidth/2;y??=v.clientHeight/2;
   const z=Math.max(.16,Math.min(2.5,zoom*f));dx=x-(x-dx)*z/zoom;dy=y-(y-dy)*z/zoom;zoom=z;camera()
 }
 function links(){
   q('.cbEdges').innerHTML=doc.links.map(([a,b],i)=>{
     const n=find(a),line=curve(point(n,true),point(find(b),false));
     return `<g data-edge="${i}" class="cb-${n.kind} ${[a,b].includes(focus)?'lit':''}"><title>点击断开连线</title><path d="${line}"/><path class="cbHit" d="${line}"/></g>`
   }).join('')+'<path id="cbWire"></path>'
 }
 function highlight(){
  qa('[data-node]').forEach(el=>el.classList.toggle('chosen',el.dataset.node===focus));
  qa('[data-port=out]').forEach(el=>el.classList.toggle('armed',el.parentElement.dataset.node===start));links()
 }
 function timeline(){
  const list=shots(),used=list.filter(n=>connected(n.id)),secs=used.reduce((a,n)=>a+(Number(n.seconds)||0),0);
  q('.cbStrip').innerHTML=`<div class="cbTitle"><strong>分镜顺序</strong><small>${used.length} 镜 · ${+secs.toFixed(1)} 秒</small></div><div class="cbReel">${list.map((n,i)=>`<button data-c="focus:${n.id}" class="${n.id===focus?'chosen':''}"><b>${String(i+1).padStart(2,'0')}</b><span>${esc(n.title)}</span><small>${connected(n.id)?esc(n.seconds)+'s':'未接入'}</small></button>`).join('')}</div>${btn('add:shot','添加分镜','add')}`
 }
 function renderNode(n){
   const k=n.kind;
   const tips={person:'拖入人物参考图',outfit:'拖入服饰参考图',motion:'拖入动作视频',output:'导入图片或视频',shot:'描述人物、动作和镜头…'};
   const body=n.output?preview(n.output,n.outputKind,true):n.ref?preview(n.ref,video(n)?'video':'image'):k==='shot'?`<button data-c="edit:${n.id}" class="cbScript">${esc(n.body||tips[k])}</button>`:
   `<button data-c="file:${n.id}" class="cbDrop">${icon(k==='output'?'play':'add')}<span>${tips[k]}</span></button>`;
   return `<article class="cbCard cb-${k}" data-node="${n.id}" style="left:${n.x}px;top:${n.y}px;width:230px;height:${box(n).h}px">
    <header>${icon(k)}<strong>${esc(n.title||labels[k])}</strong>${tool('edit:'+n.id,'节点设置','tool')}</header>${body}
    <div class="cbState" role="status" aria-live="polite"></div>
    ${source(n)?'':`<footer>${k==='shot'?`<span>${esc(n.angle)} · ${esc(n.seconds)} 秒</span>${btn('result:'+n.id,n.output?'换产出':'导入产出')}`:`<span>${esc(doc.aspect)}</span>${resultVideo(n)?btn('film:'+n.id,'转入制作'):btn('result:'+n.id,n.output?'换产出':'导入产出')}`}</footer>`}
    ${source(n)?'':'<button data-port="in" title="连接到此处" aria-label="输入端"></button>'}
    ${k==='output'?'':'<button data-port="out" title="拖至输入端，或点击后选择目标" aria-label="输出端"></button>'}</article>`
 }
 function hydrate(single){
   (single?[single]:qa('.cbCards [data-media]')).forEach(async el=>{
    const id=el.dataset.media,n=find(el.closest('[data-node]')?.dataset.node||focus);if(!n)return;
    const isMovie=el.dataset.kind==='video',isOutput=el.dataset.result==='1';
    const failed=()=>{urls.delete(id);el.textContent='素材不可用，请重新选择';if(el.isConnected&&isOutput)activity(n,'error')};
    try{
     if(!urls.has(id))urls.set(id,crAPI('boardMedia',{id}));
     const {url}=await urls.get(id);
     if(!el.isConnected)return;
     const m=document.createElement(isMovie?'video':'img');
     if(isMovie){m.controls=true;m.preload='metadata';m.playsInline=true}
     else{m.alt=isOutput?'本机产出图':'参考图';m.dataset.c=(isOutput?'inspect:':'reference:')+n.id}
     if(isOutput)m.addEventListener(isMovie?'loadedmetadata':'load',()=>{if(el.isConnected)activity(n,'ok')},{once:true});
     m.draggable=false;m.onerror=failed;m.src=url;
     el.replaceChildren(m)
    }catch{failed()}
   })
 }
 function paint(){
  q('.cbCards').innerHTML=doc.nodes.map(renderNode).join('');timeline();highlight();camera();hydrate();status()
 }
 function drawer(){
   const host=q('.cbSide');host.hidden=!side;
   if(!side){host.innerHTML='';return}
   const n=find(focus);
   let body='';
   if(side==='node'&&n){
    const k=n.kind,shot=k==='shot',out=k==='output';
    body=field('title','节点名称',n,'',false,70)+
       `<section class="cbResults"><strong>本机产出</strong>${n.output?preview(n.output,n.outputKind,true)+`<small>${esc(n.outputName)}</small>`:'<small>可导入已制作好的图片或视频。在线生成暂停。</small>'}
       <div class="cbLine">${btn('result:'+n.id,n.output?'替换产出':'导入产出','add')}${n.output?btn('unresult','移除产出'):''}</div>
       ${resultVideo(n)?btn('film:'+n.id,'转入精细化制作','play','cbMain'):''}</section>`+
       (out?'':`<details ${n.output?'':'open'}><summary>输入参考</summary>${n.ref?preview(n.ref,video(n)?'video':'image')+`<small>${esc(n.file)}</small>`:''}
       <div class="cbLine">${btn('file:'+n.id,video(n)?'选择视频':'选择参考图','add')}${n.ref?btn('clear','移除素材'):''}</div></details>`)+
       (shot?`<div class="cbLine"><label>景别${pick('angle',['特写','近景','中景','全景','远景'],n.angle)}</label><label>秒数<input type="number" min="0.1" max="600" step="0.1" data-b="seconds" value="${esc(n.seconds)}"></label></div>`:'')+
       field('body',shot?'分镜描述':out?'验收要求':'参考说明',n,shot?'场景、动作、构图和运镜…':'记录细节或限制…',true,1400)+
       (shot?`<div class="cbLine">${btn('prev','前移')}${btn('next','后移')}</div>`:'')+
       (video(n)&&n.ref?btn('rawfilm:'+n.id,'将参考视频转入制作','play'):'')+
       (!out?`<details ${doc.provider==='RunningHub'?'open':''}><summary>RunningHub 输入</summary>${shot?'':field('service','服务端素材名或造型参数',n,'非本机路径',false,200)}${field('field','节点编号.输入名',n,shot?'6.text':video(n)?'18.video':'10.image',false,100)}</details>`:'')+
       `<small>已连接</small>${doc.links.map(([a,b],i)=>[a,b].includes(n.id)?btn('unlink:'+i,find(a).title+' → '+find(b).title,'close','cbRelation'):'').join('')}`+
       (out?'':`<div class="cbLine">${btn('duplicate','复制节点')}${btn('remove','删除节点','','cbDanger')}</div>`)
   }else if(side==='project'){
    body=`<label>制作工具${pick('provider',['本地制作','RunningHub','LibTV'],doc.provider)}</label>
      <label>成片比例${pick('aspect',['9:16','16:9','1:1','4:5','2.35:1'],doc.aspect)}</label>`+
      (doc.provider==='RunningHub'?field('workflow','工作流 ID',doc,'数字编号',false,64):'')+
      `<label>手动标记进度${pick('state',['草稿','已提交','生成中','待验收','已通过','需调整','失败'],doc.state)}</label>`+
      field('task','服务端任务编号',doc)+field('cost','费用（含重试）',doc)+field('resolution','分辨率',doc)+field('duration','耗时',doc)+
      `<label>人物一致性${pick('consistency',['待确认','通过','需调整'],doc.consistency)}</label>`+
      field('result','关联成片或项目',doc)+field('memo','审核备注',doc,'',true,800)+
      btn('reuse','复用人物建新项目','person')+btn('copy','复制整个画布','arrange')+(doc.id?btn('destroy','删除当前项目','','cbDanger'):'')
   }else if(side==='export'){
    body=`<p>仅导出连到成片的分镜。镜头顺序按下方列表排列，参考图和视频留在本机。</p>`+
      btn('plan','保存并导出分镜单','download','cbMain')+
      `<p>在「项目设置」选择 RunningHub，按工作流逐一设置节点输入。多镜头导出为参数数组，每个镜头对应一组参数。</p>`+
      btn('api','导出 RunningHub 配置','download')+btn('project','项目设置','tool')+
      `<small>这里不联网生成或自动提交任务。已有视频可直接放入成片节点，再转入本机制作。</small>`
   }
   host.innerHTML=`<div class="cbLine"><strong>${side==='node'?labels[n.kind]:side==='project'?'项目设置':'导出配置'}</strong>${tool('hide','收起设置','close')}</div>${body}`;
   host.scrollTop=0;
   if(side==='node')qa('.cbSide [data-media]').forEach(hydrate)
 }


 function select(id,panel=true,center=false){
   focus=id;side=panel?'node':'';drawer();highlight();timeline();
   if(center){
    const n=find(id),v=q('.cbStage'),w=v.clientWidth-(side?q('.cbSide').offsetWidth:0);
    if(w>245){dx=w/2-(n.x+115)*zoom;dy=v.clientHeight/2-(n.y+box(n).h/2)*zoom;camera()}
   }
 }
 function reset(data,dirty=false){
  doc=normalize(data);side=focus=start=last='';history=[];future=[];W.dirty=dirty;pristine=!dirty;
  const old=visits.get(doc.id);
  top();drawer();paint();
  if(old&&old.rev===doc.revision){
   history=old.history;future=old.future;dx=old.dx;dy=old.dy;zoom=old.zoom;pristine=false;camera();status()
  }else fit()
 }
 async function stash(allowBlank=false){
   if((W.dirty||allowBlank&&!doc.id)&&!await save())return false;
   if(doc.id){
    visits.set(doc.id,{history,future,dx,dy,zoom,rev:doc.revision});
    if(visits.size>10)visits.delete(visits.keys().next().value)
   }
   return alive()
 }
 async function open(id){
   if(!id||id===doc.id){q('[data-b=open]').value='';return}
   q('[data-b=open]').value='';
   if(!await stash())return;
   if(id.startsWith('old-')){
     const t=legacy.find(x=>x.id===id.slice(4)),d=initial();
     for(const k of ['name','provider','workflow','state','task','resolution','duration','cost','consistency','result','memo'])d[k]=t[k];
     for(const n of d.nodes.filter(n=>n.kind!=='output')){
        const key=n.kind==='shot'?'prompt':n.kind;
        n.body=t[key];n.field=t[key+'Node'];if(n.kind!=='shot')n.service=t[key]
     }
     reset(d,true);return
   }
   const d=await crAPI('boardRead',{id});if(alive())reset(d)
 }
 async function save(){
    if(doc.nodes.some(n=>!Number.isFinite(n.seconds)||n.seconds<.1||n.seconds>600))throw Error('每个分镜时长需在 0.1 至 600 秒之间。');
    const v=await crAPI('boardSave',doc);
    if(!alive())return false;
    doc=v;W.dirty=false;last='';
    const i=projects.findIndex(x=>x.id===v.id);
    projects[i<0?projects.length:i]={name:v.name,id:v.id};top();return true
 }
 function addNode(k,dup=false){
  if(doc.nodes.length>=80)throw Error('一个项目最多 80 个节点。');
  const n=dup?find(focus):null;
  change();const same=doc.nodes.filter(z=>source(z)===source({kind:k})&&z.kind!=='output');
  const m=dup?{...n,id:fresh(),title:n.title.slice(0,62)+' 副本'}:make(k,source({kind:k})?0:320,0,k==='shot'?'分镜 '+String(shots().length+1).padStart(2,'0'):labels[k]);
  m.y=Math.max(0,...same.map(t=>t.y+box(t).h+23));doc.nodes.push(m);
  if(k==='shot'){
    const from=dup?n:shots().at(-2);
    if(from)doc.links.push(...doc.links.filter(([a,b])=>b===from.id).map(([a])=>[a,m.id]));
    doc.links.push([m.id,doc.nodes.find(t=>t.kind==='output').id])
  }
  paint();select(m.id,true,true)
 }
 function arrange(){
   change();
   const left=doc.nodes.filter(source),mid=shots(),h=Math.max(left.length*171,mid.length*215);
   left.forEach((n,i)=>{n.x=0;n.y=(h-left.length*171)/2+i*171});
   mid.forEach((n,i)=>{n.x=320;n.y=(h-mid.length*215)/2+i*215});
   Object.assign(doc.nodes.find(n=>n.kind==='output'),{x:640,y:h/2-105});
   side='';drawer();paint();fit()
 }
 function connect(a,b){
   const x=find(a),y=find(b);start='';
   if(!x||!y||!(source(x)&&y.kind==='shot'||x.kind==='shot'&&y.kind==='output')){
      highlight();flash('请从参考素材连向分镜，或从分镜连向成片。');return
   }
   if(!doc.links.some(([u,v])=>u===a&&v===b)){
     change();
     if(source(x))doc.links=doc.links.filter(([u,v])=>v!==b||find(u).kind!==x.kind);
     doc.links.push([a,b])
   }
   highlight();timeline();drawer()
 }
 function permitted(){
   if(!doc.consent){side='';drawer();q('#cbAuth').focus();throw Error('请在画布上方确认人物和素材授权。')}
 }
 async function attach(n,file,result=false){
   permitted();if(!file||!n)return;
   const movie=result?/\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(file.name):video(n);
   const payload={name:file.name,kind:movie?'video':'image',consent:true};
   if(result)activity(n,'busy');
   try{
   if(movie){
    if(!/\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(file.name)||file.size>4294967296)throw Error('请选择不超过 4 GiB 的视频。');
    payload.path=(await send('/api/upload?name='+encodeURIComponent(file.name),file,'PUT')).path
   }else{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>32*1024*1024)throw Error('请选择不超过 32 MB 的 JPG、PNG 或 WebP 参考图。');
    const image=await createImageBitmap(file),canvas=document.createElement('canvas');
    try{
      for(let max=1400;max>=480;max-=200){
        const r=Math.min(1,max/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*r));canvas.height=Math.max(1,Math.round(image.height*r));
        const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
        payload.image=canvas.toDataURL('image/jpeg',.83).split(',')[1];if(payload.image.length<890000)break
      }
    }finally{image.close()}
   }
   if(!alive())return;
   const m=await crAPI('boardAttach',payload);if(!alive())return;
   change();
   if(result)Object.assign(n,{output:m.id,outputKind:m.kind,outputName:m.name});
   else{n.file=m.name;n.ref=m.id;n.service=''}
   focus=n.id;paint();drawer();
   if(result){activity(n,'busy');await save()}
   }catch(e){if(result&&alive())activity(n,'error');throw e}
 }
 async function action(v){
   const [cmd,id]=v.split(':'),n=find(id||focus);
   if(cmd==='back'){if(await stash()){W.dirty=false;W.version++;await studioPage()}return}
   if(cmd==='save'){if(W.dirty||!doc.id)await save();return}
   if(cmd==='switch')return open(id);
   if(cmd==='migrate'){if(await stash(true))return crMotion(doc.id,n?.kind==='shot'?n.id:'');return}
   if(cmd==='new'){if(await stash(true)){reset(initial(),true);await save();q('[data-b=name]')?.select()}return}
   if(cmd==='reuse'||cmd==='copy'){
    let d=clone(doc);
    if(cmd==='reuse'){
      const person=doc.nodes.find(t=>t.kind==='person'&&(t.ref||t.body||t.outputKind==='image'));if(!person)throw Error('请先添加人物图或人物说明。');
      d=initial();const copy=d.nodes[0];
      Object.assign(copy,person,{id:copy.id,x:copy.x,y:copy.y});
      if(person.outputKind==='image'&&!person.ref){copy.ref=person.output;copy.file=person.outputName}
      delete copy.output;delete copy.outputKind;delete copy.outputName;d.aspect=doc.aspect
    }
    if(!await stash(true))return;
    reset({...d,id:'',revision:0,consent:false,name:doc.name.slice(0,90)+' · 副本',state:'草稿',task:'',result:'',cost:'',memo:'',consistency:'待确认',duration:''},true);return
   }
   if(cmd==='destroy'){
     if(!confirm('删除当前画布及修改？本机素材与已创建的制作项目仍保留。'))return;
     await crAPI('boardDelete',{id:doc.id,revision:doc.revision});
     if(alive()){projects.splice(projects.findIndex(x=>x.id===doc.id),1);reset(initial())}return
   }
   if(cmd==='api'||cmd==='plan'){
     permitted();if(!await save())return;
     const data=await crAPI('boardExport',{id:doc.id,revision:doc.revision,api:cmd==='api'});
     if(!alive())return;
     const a=document.createElement('a');a.download=cmd==='api'?'RunningHub-分镜配置.json':'PathPony-分镜单.json';
     a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);return
   }
   if(cmd==='film'||cmd==='rawfilm'){
    if(cmd==='film'&&!resultVideo(n))throw Error('请先导入视频产出。');
    permitted();if(!await save())return;
    const {path}=await crAPI('boardFilm',{id:doc.id,revision:doc.revision,node:n.id,output:cmd==='film'});
    if(!alive())return;
    const project=await workAPI('studio/create',{path,title:doc.name});
    if(!alive())return;
    doc.result='项目 '+project.id;doc.state='待验收';W.dirty=true;
    if(await save())return toEditor(project);return
   }
   if(cmd==='file'||cmd==='result'){
    permitted();const input=q('#cbFile'),result=cmd==='result'||n.kind==='output';
    input.accept=result?imageFiles+','+movieFiles:video(n)?movieFiles:imageFiles;
    input.dataset.id=n.id;input.dataset.result=result?'1':'0';input.value='';input.click();return
   }
   if(cmd==='unresult'){
    change();delete n.output;delete n.outputName;delete n.outputKind;paint();drawer();return
   }
   if(cmd==='inspect'||cmd==='reference'){
    const result=cmd==='inspect',file=result?n.outputName:n.file;
    const {url}=await crAPI('boardMedia',{id:result?n.output:n.ref});
    if(alive())popup('cr',file,`<img class="cbInspect" alt="本机图片预览" src="${esc(url)}">`);return
   }
   if(cmd==='undo'||cmd==='redo')return undo(cmd==='undo');
   if(cmd==='fit')return fit();
   if(cmd==='arrange')return arrange();
   if(['actual','plus','minus'].includes(cmd))return zoomAt(cmd==='actual'?1/zoom:cmd==='plus'?1.2:1/1.2);
   if(cmd==='expand'){root.classList.toggle('cbFull');fit();return}
   if(cmd==='edit'||cmd==='focus')return select(id,true,true);
   if(cmd==='add'||cmd==='duplicate')return addNode(cmd==='add'?id:n.kind,cmd==='duplicate');
   if(['project','export','hide'].includes(cmd)){side=cmd==='hide'||side===cmd?'':cmd;drawer();return}
   if(cmd==='unlink'){change();doc.links.splice(+id,1);links();timeline();drawer();return}
   if(cmd==='clear'){change();n.ref=n.file=n.service='';paint();drawer();return}
   if(cmd==='remove'){
    if(!n||n.kind==='output'||n.kind==='shot'&&shots().length===1)throw Error('请保留成片和至少一个分镜。');
    change();doc.nodes=doc.nodes.filter(t=>t!==n);doc.links=doc.links.filter(t=>!t.includes(n.id));focus=side=start='';paint();drawer();return
   }
   if(cmd==='prev'||cmd==='next'){
    const list=shots(),other=list[list.indexOf(n)+(cmd==='prev'?-1:1)];if(!other)return;
    change();const a=doc.nodes.indexOf(n),b=doc.nodes.indexOf(other);[doc.nodes[a],doc.nodes[b]]=[other,n];timeline()
   }
 }
 root.innerHTML=`<div class="cbTop"></div><div class="cbPages"></div><div class="cbPaper">
  <div class="cbBar">${tool('undo','撤销','undo')}${tool('redo','重做','redo')}<i></i>${btn('add:person','人物','person')}${btn('add:outfit','造型','outfit')}${btn('add:motion','动作','motion')}${tool('arrange','自动布局','arrange')}
  <label class="cbAuth"><input type="checkbox" id="cbAuth">人物与素材已获授权</label>${tool('expand','切换专注模式','expand')}</div>
  <div class="cbStage"><div class="cbWorld"><svg class="cbEdges"></svg><div class="cbCards"></div></div></div>
  <div class="cbZoom">${tool('minus','缩小','minus')}${btn('actual','100%')}${tool('plus','放大','add')}${tool('fit','适应画布','fit')}</div>
  <span class="cbHint">拖动空白平移　滚轮缩放　拖圆点连线</span>
  <aside class="cbSide" hidden></aside>
  </div><div class="cbStrip"></div><input type="file" id="cbFile" hidden>`;
 const stage=q('.cbStage');
 function run(fn){
   if(busy||!alive())return;
   busy=true;status();
   Promise.resolve().then(fn).catch(e=>{if(alive())flash(e.message)}).finally(()=>{busy=false;if(alive())status()})
 }
 root.addEventListener('click',e=>{
   const b=e.target.closest('[data-c]'),edge=e.target.closest('[data-edge]');
   if(b)run(()=>action(b.dataset.c));else if(edge)run(()=>action('unlink:'+edge.dataset.edge))
 });
 root.addEventListener('change',e=>{
   const t=e.target;last='';
   if(t.id==='cbFile')run(()=>attach(find(t.dataset.id),t.files[0],t.dataset.result==='1'));
   else if(t.id==='cbAuth'){if(busy){status();return}const checked=t.checked;change();doc.consent=checked;status()}
   else if(t.dataset.b==='open')run(()=>open(t.value));
   else if(t.dataset.b==='provider')drawer()
 });
 root.addEventListener('input',e=>{
   const el=e.target,key=el.dataset.b;if(!key||key==='open'||busy)return;
   const n=el.closest('.cbSide')&&side==='node'?find(focus):doc;
   change((n.id||'new')+'-'+key);n[key]=key==='seconds'?el.valueAsNumber:el.value;
   if(key==='name'){const cur=q('.cbTabs [aria-selected=true] span');if(cur)cur.textContent=n.name||'未命名'}
   if(key!=='name'&&key!=='body'&&key!=='title'&&key!=='seconds'&&key!=='angle'&&key!=='aspect')return;
   if(key==='aspect')paint();
   if(n!==doc){
     const card=q('[data-node="'+n.id+'"]');
     if(key==='title')card.querySelector('strong').textContent=n.title||labels[n.kind];
     if(key==='body'&&card.querySelector('.cbScript'))card.querySelector('.cbScript').textContent=n.body||'描述人物、动作和镜头…';
     if(key==='seconds'||key==='angle')card.querySelector('footer span').textContent=n.angle+' · '+(n.seconds||'—')+' 秒';
     if(n.kind==='shot')timeline()
   }
 });
 stage.onwheel=e=>{e.preventDefault();const r=stage.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*.0013),e.clientX-r.left,e.clientY-r.top)};
 stage.onpointerdown=e=>{
   if(busy||e.button>1||e.target.closest('video,[data-edge],[data-c]'))return;
   const node=e.target.closest('[data-node]'),port=e.target.closest('[data-port]')?.dataset.port,n=find(node?.dataset.node);
   if(port==='in'){if(start)connect(start,n.id);else flash('请先选择来源节点的输出圆点。');return}
   if(port==='out'){start=n.id;highlight()}
   else{start='';if(!n){focus=side='';drawer();highlight();timeline()}else select(n.id,false)}
   drag={n,port,x:e.clientX,y:e.clientY,ax:n?n.x:dx,ay:n?n.y:dy};
   stage.setPointerCapture(e.pointerId)
 };
 stage.onpointermove=e=>{
   if(!drag)return;
   const x=e.clientX-drag.x,y=e.clientY-drag.y,{n,ax,ay}=drag;
   if(Math.abs(x)+Math.abs(y)<4&&!drag.moved)return;
   if(!drag.moved&&n&&!drag.port)change();drag.moved=true;
   if(drag.port){
     const r=stage.getBoundingClientRect();q('#cbWire').setAttribute('d',curve(point(n,true),[(e.clientX-r.left-dx)/zoom,(e.clientY-r.top-dy)/zoom]));return
   }
   if(!n){dx=ax+x;dy=ay+y;camera();return}
   n.x=Math.round(ax+x/zoom);n.y=Math.round(ay+y/zoom);
   const card=q(`[data-node="${n.id}"]`);card.style.left=n.x+'px';card.style.top=n.y+'px';links()
 };
 stage.onpointerup=e=>{
   if(!drag)return;
   if(drag.port&&drag.moved){
     const to=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-node]');connect(drag.n.id,to?.dataset.node)
   }else if(drag.n&&!drag.moved&&!drag.port)select(drag.n.id,true);
   drag=null
 };
 stage.onpointercancel=()=>{drag=null;start='';highlight()};
 stage.ondragover=e=>{e.preventDefault();e.stopPropagation();const card=e.target.closest('[data-node]');qa('.over').forEach(x=>x.classList.remove('over'));card?.classList.add('over')};
 stage.ondragleave=e=>e.target.closest('[data-node]')?.classList.remove('over');
 stage.ondrop=e=>{
   e.preventDefault();e.stopPropagation();qa('.over').forEach(x=>x.classList.remove('over'));
   const n=find(e.target.closest('[data-node]')?.dataset.node);
   if(!n)return flash('请将文件拖到对应的节点中。');run(()=>attach(n,e.dataTransfer.files[0],n.kind==='shot'||n.kind==='output'))
 };
 const keys=e=>{
  if(!alive()||$('panel').open)return;
  if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();run(()=>action('save'));return}
  if(e.key==='Escape'){
   side=start='';drawer();highlight();if(root.classList.contains('cbFull')){root.classList.remove('cbFull');fit()}return
  }
  if(e.target.closest('textarea,select,input'))return;
  if(e.ctrlKey&&['y','z'].includes(e.key.toLowerCase())){e.preventDefault();run(()=>action(e.shiftKey||e.key==='y'?'redo':'undo'))}
  else if(e.key==='Delete'&&focus)run(()=>action('remove'))
 };
 document.addEventListener('keydown',keys);
 const observer=new MutationObserver(()=>{if(!alive()){observer.disconnect();size.disconnect();document.removeEventListener('keydown',keys);urls.clear()}});
 const size=new ResizeObserver(()=>{if(alive()&&pristine)fit()});observer.observe(page,{childList:true});
 top();paint();fit();size.observe(stage);
 if(projects.length){
   busy=true;status();
   try{await open(projects.find(x=>x.id===preferred)?.id||projects[0].id)}finally{busy=false;if(alive())status()}
 }
}


export { crNodes };
