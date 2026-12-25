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
