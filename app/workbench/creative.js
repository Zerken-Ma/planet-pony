'use strict';
// All actions stay local until a user explicitly starts a TD task.
const crState={assets:[],draft:{},filter:{},nodes:[],templates:[]};
const crAPI=(action,obj={})=>workAPI('creative',{...obj,action});
const crBtn=(cmd,label,primary=false)=>wbtn('cr'+cmd,label,primary?'btn primary':'btn light');
const crField=(k,title,value='',hint='',multi=false)=>`<label>${esc(title)}${multi?`<textarea name="${k}" rows="3" placeholder="${esc(hint)}">${esc(value)}</textarea>`:`<input name="${k}" value="${esc(value)}" placeholder="${esc(hint)}" autocomplete="off">`}</label>`;
const crSelect=(k,title,opts,value)=>`<label>${title}<select name="${k}">${options(opts.map(x=>Array.isArray(x)?x:[x,x]),value)}</select></label>`;
const crCheck=(k,label,on)=>`<label class="crCheck"><input name="${k}" type="checkbox" ${on?'checked':''}>${label}</label>`;
const crForm=(html,id="crForm")=>`<form id="${id}" class="crForm">${html}</form>`;
document.addEventListener('submit',e=>{if(e.target.id==='crForm')e.preventDefault()});
const crValues=(form='crForm')=>Object.fromEntries([...$(form).elements].filter(e=>e.name).map(e=>[e.name,e.type==='checkbox'?e.checked:e.value.trim()]));
const crButtons=html=>`<div class="crActions">${html}</div>`;
const crNote=t=>`<p class="crNote">${esc(t)}</p>`;
const crRead=kind=>crAPI('read',{kind});
const crFile=`<input type="file" id="crMedia" accept=".mp4,.mov,.m4v,.mkv,.avi,.webm">`;
function creativeTools(f){
 return wbtn('crCopy','编辑完整文案','minor')+(f.path?wbtn('crCollect','收藏素材','minor'):'');
}
function crOutput(dir){
 popup('cr','导出设置',`<section class="crBox"><strong>视频成品保存位置</strong><div id="crDir">${esc(dir)}</div>
 ${crButtons(crBtn('Choose','选择文件夹',true)+crBtn('Folder','打开目录')+crBtn('Default','恢复默认'))}</section>`+
 crNote('选择后自动记住。新任务、一键全流程与分步处理共用此位置，已处理的文件留在原处。请使用本人可写的文件夹。'));
}
async function materialsPage(){
 const list=await crAPI('list');
 if(W.page!=='materials')return;
 crState.assets=list;
 const choices=k=>[['','全部'+({subject:'题材',principal:'负责人',target:'账号'})[k]],...new Set(list.map(x=>x[k]).filter(Boolean))];
 const select=(key,title,opts)=>crSelect(key,title,opts,crState.filter[key]);
 $('page').innerHTML=panelTitle('素材库','收藏选题，核对授权与使用记录，再转入制作。',crBtn('Templates','创意模板')+crBtn('Add','＋ 新增素材',true))+
 `<section class="card section crLibrary">${crForm(crField('q','搜索',crState.filter.q,'标题、标签、作者…')+
 select('subject','题材',choices('subject'))+select('principal','负责人',choices('principal'))+select('target','目标账号',choices('target'))+
 select('state','状态',[['','全部素材'],'已授权','待确认','已使用','有相似素材','本机有视频','团队共享'])+
 select('order','排序',['最近收藏','播放优先','点赞优先','最新发布']),'crFilter')}
 <div class="crActions"><strong id="crCount"></strong><div class="fill"></div>${wbtn('crBatch','批量预览','minor')}${wbtn('crBatchCreate','批量套用模板','minor')}</div>
 <div id="crItems"></div></section>`;
 $('crFilter').oninput=crRenderList;
 $('crFilter').onsubmit=e=>e.preventDefault();
 crRenderList();
}
function crRenderList(){
 const f=crState.filter=crValues('crFilter');
 const rows=crState.assets.filter(x=>['subject','target','principal'].every(k=>!f[k]||f[k]===x[k])&&
 [x.title,x.author,x.tags,x.reason,x.url,x.subject].join(' ').toLowerCase().includes(f.q.toLowerCase())&&
 (!f.state||{'已授权':x.authorized,'待确认':!x.authorized,'有相似素材':x.duplicates.length,'已使用':x.uses,'本机有视频':x.local,'团队共享':x.shared}[f.state]));
 const key={'播放优先':'views','点赞优先':'likes','最新发布':'published','最近收藏':'changed'}[f.order];
 rows.sort((a,b)=>['views','likes'].includes(key)?(b[key]??-1)-(a[key]??-1):String(b[key]||'').localeCompare(String(a[key]||'')));
 $('crCount').textContent=`${rows.length} 条素材 · ${rows.filter(x=>x.authorized).length} 条可用`;
 $('crItems').innerHTML=rows.map(x=>{
   const owned=x.local&&x.authorized;
   return `<article class="crRow">
   <div class="crPic">${owned?`<label><input type="checkbox" class="crMarked" value="${esc(x.id)}" aria-label="选中 ${esc(x.title)}"></label>
   <button class="crThumb" data-w="crPreview:${esc(x.id)}" title="播放预览"><video muted preload="metadata" data-asset="${esc(x.id)}"></video><span>▶</span></button>`:I(x.local?'video':'globe',22)}</div>
   <div class="crInfo"><div class="crPills"><span>${esc(x.subject||'未分类')}</span><span class="${x.authorized?'':'pending'}">${x.authorized?'已授权':'授权待确认'}</span>${x.shared?'<span>团队共享</span>':''}${x.duplicates.length?'<span class="pending">有相似素材</span>':''}</div>
   <h3>${publicLink(x.url,x.title,'打开素材来源')}</h3>
   <div>${esc([x.author,x.tags,x.published].filter(Boolean).join(' · '))}</div>
   <small>播放 ${fn(x.views)}　点赞 ${fn(x.likes)}　转入 ${x.uses} 次 ${x.latest?'· 最近 '+brief(x.latest):''}</small>
   <div>${esc([x.principal,x.target,x.reason].filter(Boolean).join(' · '))}</div></div>
   ${crButtons(crBtn('Edit:'+x.id,x.own?'编辑':'另存为我的')+(x.own?crBtn('Send:'+x.id,'转入视频工具',true):''))}</article>`
 }).join('')||empty(crState.assets.length?'没有符合条件的素材':'可收藏平台作品链接，或导入有权使用的本地视频。',crBtn('Add','新增素材'));
 const lazy=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){
   lazy.unobserve(e.target);
   crAPI('preview',{id:e.target.dataset.asset}).then(r=>{if(e.target.isConnected)e.target.src=r.url+'#t=0.1'}).catch(()=>{})
 }});
 crState.lazy?.disconnect();crState.lazy=lazy;
 $('crItems').querySelectorAll('video').forEach(v=>lazy.observe(v));
}
function crMatches(rows){
 return rows.length?`<div class="crWarn">发现 ${rows.length} 条相似素材${rows.slice(0,4).map(x=>`<div>${esc(x.reason)} · ${esc(x.title)} · 转入 ${x.uses} 次 ${esc(x.target)} ${x.latest?brief(x.latest):''}</div>`).join('')}</div>`:'';
}
function creativeCandidate(data={},toTD=false){
 const d=crState.draft={...data,toTD};
 if(!data.own){d.id='';d.authorized=false;d.shared=false}
 const match=(W.me.people||[]).filter(x=>!x.archived&&x.subject&&d.subject&&x.subject===d.subject).map(x=>x.label||x.handle).slice(0,5);
 popup('cr',d.id?'编辑素材':'新增素材',crMatches(d.duplicates||[])+crForm(
 `<div class="crGrid">${crField('title','素材标题',d.title,'选择本机视频可自动填写')}${crField('subject','题材',d.subject)}</div>`+
 crField('url','公开作品链接',d.url,'链接与视频至少填写一项')+
 `<label>${d.local||d.path?'已关联文件，可重新选择':'本机视频（可选）'}${crFile}</label>`+
 `<div class="crGrid">${crField('principal','负责人',d.principal)}${crField('target','目标账号',d.target)}</div>`+
 (match.length?crNote('同题材可选账号　'+match.join('、')):'')+
 crField('origin','授权依据',d.origin,'原创 / 授权来源 / 许可范围')+
 `<details><summary>原作者、标签与播放表现</summary><div class="crGrid">${crField('author','原作者',d.author)}${crField('published','原发布时间',d.published,'例 2026-12-20 08:00')}${crField('views','原播放',d.views)}${crField('likes','原点赞',d.likes)}</div>${crField('tags','标签',d.tags)}${crField('reason','选择理由',d.reason)}${crField('product','关联成片或作品编号',d.product)}${crField('result','发布后表现',d.result)}</details>`+
 crCheck('authorized','已核对素材授权及允许使用的范围',d.authorized)+crCheck('shared','共享素材资料和使用记录，视频文件仅存本机',d.shared))+
  crNote('共享资料在本机工作空间可见。要交给同事，请在发布协作中选择共享目录。')+
 crButtons((d.id?wbtn('crForget','移除收藏','minor'):'')+crBtn('Save',toTD?'确认并转入视频工具':'保存素材',true)));
 $('crMedia').onchange=()=>{const name=$('crMedia').files[0]?.name;if(name&&!$('crForm').elements.title.value)$('crForm').elements.title.value=name};
}
async function crSave(){
 const d=crState.draft,body={...crValues(),changed:d.changed,id:d.id,path:d.path};
 if(d.toTD&&!body.authorized)throw Error('请先确认使用许可。');
 const file=$('crMedia').files[0];
 if(file){
    if(!body.authorized)throw Error('请核对授权后导入视频。');
    if(!file.size||file.size>4294967296)throw Error('请选择非空视频，单个文件最大 4 GiB。');
    $('problem').textContent='正在导入并核对相似素材…';
    body.path=(await send('/api/upload?name='+encodeURIComponent(file.name),file,'PUT')).path;
 }
 let r=await crAPI('save',body);
 $('problem').textContent='';
 if(r.matches){
    if(!confirm(r.matches.slice(0,4).map(x=>`${x.reason} · ${x.title} · 已转入 ${x.uses} 次 ${x.target}`).join('\n')+'\n仍然保存？'))return;
    r=await crAPI('save',{...body,confirmed:true});
 }
 closePanel();
 if(d.toTD)return crSend(r.id,true);
 if(W.page==='materials')await materialsPage();
 flash('素材已收藏。');
}
async function crSend(id,saved=false){
 const row=!saved&&crState.assets.find(x=>x.id===id);
 if(row&&!row.authorized)return creativeCandidate(row,true);
 if(row&&(row.duplicates.length||row.uses)&&!confirm(`这条素材已转入 ${row.uses} 次，另有 ${row.duplicates.length} 条相似素材。继续？`))return;
 if(W.dirty||ui.submitting)throw Error('请先保存当前项目或等待导入完成。');
 const data=await crAPI('use',{id});
 await routeTD('quick');
 if(!data.path){ui.links=data.url;return prepare('links')}
 crState.transfer=data.path;
 popup('cr','素材已转入视频工具',crNote('仅本机优化不会上传视频。一键全流程会把视频或关键帧发送至已配置的个人模型，可能产生费用。')+
 crButtons(crBtn('Local','仅本机优化')+crBtn('Full','一键全流程',true)));
}
async function crPreview(ids){
 const rows=await Promise.all(ids.map(async id=>[crState.assets.find(x=>x.id===id),await crAPI('preview',{id})]));
 popup('cr','素材预览',rows.map(([x,m])=>`<h3>${esc(x.title)}</h3><video class="crPlayer" src="${esc(m.url)}" controls preload="metadata"></video>${crMatches(x.duplicates)}`).join(''));
}


function showCreativeTemplate(d){
 const t=d.creative||{};
 const possible=d.shots.filter(s=>/广告|推广|赞助|sponsor|promotion|#ad\b/i.test([s.label,s.note].join(' ')));
 $('crApplied').innerHTML=crButtons((t.name?`<span>已应用 · ${esc(t.name)}</span>`:'')+
 wbtn('crCover','当前帧做封面','minor')+wbtn('crAudit','检查广告标记','minor'))+
 (possible.length?crNote('请复核标记镜头　'+possible.map(s=>s.label).join('、')):'');
}
async function crTemplates(mode,selected,ids=[]){
 const [templates,assets]=await Promise.all([crRead('template'),crAPI('list')]);
 crState.templates=templates;
 crState.batch=ids;
 const initial=selected||((mode==='apply'&&W.edit?.creative)||{});
 const render=t=>{
  crState.template=t;
  popup('cr','创意改编模板',crForm(
    crSelect('saved','我的模板',[['','新建模板'],...templates.map(x=>[x.id,x.name])],t.id)+
    `<div class="crGrid">${crField('name','模板名称',t.name,'例如，品牌讲解')}${crSelect('ratio','画面',['原比例','9:16','1:1','16:9'],t.ratio)}</div>`+
    crField('intro','开头标题',t.intro,'片头最多 3 秒')+crField('end','片尾署名',t.end)+
    crField('comment','热评贴图',t.comment,'仅使用有权转载的评论')+
    crField('sub','字幕 · 按剪辑后时间填写',t.sub,'0-3 第一句字幕\n3-5.5 第二句字幕',true)+
    crSelect('voice','配音 / 原创解说',[['','保留原声'],...assets.filter(x=>x.authorized&&x.local).map(x=>[x.id,x.title])],t.voice))+
    crNote('选择素材后，取其音轨配音并降低原声。可在项目中剪辑关键片段，合成后审片。')+
    crButtons((t.id?crBtn('DeleteTemplate','删除模板'):'')+crBtn('SaveTemplate',t.id?'更新模板':'保存为模板',mode==='library')+
      (mode==='apply'?crBtn('ClearTemplate','移除效果')+crBtn('UseTemplate','应用到当前项目',true):mode==='batch'?crBtn('QueueBatch','建立 '+ids.length+' 个项目并合成',true):'')));
  $('crForm').elements.saved.onchange=e=>render(templates.find(x=>x.id===e.target.value)||{});
 };
 render(initial);
}
async function crCopy(){
 const f=active(),s=session(f),row=s?.rows?.[s.at];
 if(!f)throw Error('请先选择任务。');
 const records=await crRead('caption');
 const base={original:originalRaw(f,s,row)||originalEnglish(f,s,row),title:(row?.caption||'').split(/[.!?。！\n]/)[0].slice(0,100),body:row?.caption,
 tags:row?.tags?.join(' '),translation:row?.translations.get(s.lang)?.caption};
 const render=platform=>{
  const id=f.id+'-'+platform;
  const t=records.find(r=>r.id===id)||base;
  crState.caption=id;
  popup('cr','编辑完整文案',crForm(
   crSelect('platform','平台版本',brands,platform)+crField('tone','账号风格备注',t.tone)+
   crField('original','原文',t.original)+crField('title','标题',t.title)+crField('body','正文',t.body,'',true)+
   crField('tags','话题标签',t.tags)+crField('translation','译文',t.translation,'',true))+
   crNote('每个平台各存一份本次任务的编辑稿，切换前请先保存。推荐卡保持原样。')+
   crButtons(crBtn('CopyAll','复制标题、正文与标签')+crBtn('CopySave','保存编辑稿',true)+(f.out?crBtn('CopyStudio','保存并转入制作'):'')));
  $('crForm').elements.platform.onchange=e=>render(e.target.value);
 };
 render(brands[0]);
}
async function crBatch(){
 const tpl=await crAPI('write',{...crValues(),kind:'template',id:crState.template.id});
 const done=[];
 for(const id of crState.batch){
   try{
     const {path}=await crAPI('use',{id});
     const item=crState.assets.find(x=>x.id===id);
     const draft=await workAPI('studio/create',{path,title:item.title});
     const updated=await workAPI('studio/save',{...draft,creative:tpl});
     await workAPI('studio/render',{id:draft.id,revision:updated.revision});
     done.push(item.title);
   }catch(e){flash('已提交 '+done.length+' 条，后续暂停。'+e.message);return}
 }
 closePanel();await gotoPage('studio');flash('已提交 '+done.length+' 个项目，打开对应项目查看成片。');
}
async function creativeAction(v){
 const [cmd,id]=v.split(':');
 const selected=()=>[...document.querySelectorAll('.crMarked:checked')].map(x=>x.value);
 const find=()=>crState.assets.find(x=>x.id===id);
 const write=(kind,key)=>crAPI('write',{...crValues(),kind,id:key});
 const del=(kind,key)=>crAPI('remove',{kind,id:key});
 if(!canTD())throw Error('需要运营权限。');
 switch(cmd){
 case 'crOutput':return crOutput((await send('/api/state')).last_output);
 case 'crChoose':case 'crDefault':{
   const dir=cmd==='crDefault'?await crAPI('default'):(await send('/api/pick-folder',{kind:'output'})).path;
   if(dir){originalTD()?.output(dir);crOutput(dir);flash('导出目录已记住。')}
   return
 }
 case 'crFolder':return send('/api/open-folder',{path:$('crDir').textContent});
 case 'crAdd':return creativeCandidate();
 case 'crEdit':return creativeCandidate(find());
 case 'crCollect':{
   const f=active(),r=originalEntry(f);
   return creativeCandidate({title:r?.text||nameOf(f),path:f.path,url:r?.share_url||f.share?.match(/https:\/\/[a-z0-9.-]+\/[^\s]+/i)?.[0],author:r?.author,tags:r?.tags?.join?.(' '),product:f.out?.split(/[\\/]/).pop()})
 }
 case 'crSave':return crSave();
 case 'crForget':
   if(confirm('移除素材索引？视频文件仍然保留。')){
      await crAPI('forget',{id:crState.draft.id});closePanel();await materialsPage()
   }
   return;
 case 'crPreview':return crPreview([id]);
 case 'crBatch':case 'crBatchCreate':{
   const ids=selected();
   if(!ids.length)throw Error('请勾选已导入、已确认授权的本机素材。');
   return cmd==='crBatch'?crPreview(ids):crTemplates('batch',null,ids)
 }
 case 'crSend':return crSend(id);
 case 'crLocal':case 'crFull':{
   const r=await send('/api/autoflow',{local_paths:[crState.transfer],video_only:cmd==='crLocal'});
   ui.group=r.ids;ui.focus=r.ids[0];closePanel();await refresh();flash('已转入视频工具 任务。');return
 }
 case 'crCopy':return crCopy();
 case 'crCopyAll':{
   const x=crValues();
   await navigator.clipboard.writeText([x.title,x.body,x.tags].filter(Boolean).join('\n'));flash('已复制。');return
 }
 case 'crCopyStudio':case 'crCopySave':{
   const f=active();
   if(!f||crState.caption!==f.id+'-'+crValues().platform)throw Error('当前任务已切换，请重新打开编辑稿。');
   const saved=await write('caption',crState.caption);
   closePanel();
   if(cmd==='crCopyStudio')return studioAction('handoff',null,saved);
   flash('已保存本任务的编辑稿。');return
 }
 case 'crNodes':return crNodes();
 case 'crMotion':return crMotion();
 case 'crTemplates':return crTemplates('library');
 case 'crApply':return crTemplates('apply');
 case 'crSaveTemplate':await write('template',crState.template.id);closePanel();flash('模板已保存。');return;
 case 'crDeleteTemplate':if(confirm('删除模板？已应用的项目不会改变。')){await del('template',crState.template.id);closePanel()}return;
 case 'crUseTemplate':case 'crClearTemplate':
   W.edit.creative=cmd==='crClearTemplate'?{}:await write('template',crState.template.id);
   W.dirty=true;showCreativeTemplate(W.edit);closePanel();flash('请保存或合成以查看效果。');return;
 case 'crQueueBatch':return crBatch();
 case 'crCover':{
   const video=$('raw');if(!video.videoWidth)throw Error('请先加载预览视频。');
   const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
   canvas.getContext('2d').drawImage(video,0,0);
   canvas.toBlob(blob=>{if(!blob)return;const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='封面-'+W.edit.id+'.jpg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),12000)},'image/jpeg',.95);
   return
 }
 case 'crAudit':{
    getEdits();
    const msg=W.edit.shots.filter(s=>/广告|推广|赞助|sponsor|promotion|#ad\b/i.test(s.label+' '+s.note)).map(s=>`${s.a}–${s.b} 秒　${s.label}`);
    return popup('cr','广告标记核对',crNote('依据镜头名称和备注查找广告、赞助或推广等标记。请逐段人工复看实际画面与声音。')+crNote(msg.join('\n')||'未发现文字标记。'))
 }
 default:throw Error('未知素材操作。')
 }
}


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

