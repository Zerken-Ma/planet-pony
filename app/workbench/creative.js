import {crAPI, crRead} from './creative-api.js';
import {crNodes} from './canvas.js';
import {crMotion} from './motion.js';
// All actions stay local until a user explicitly starts a TD task.
const crState={assets:[],draft:{},filter:{},nodes:[],templates:[]};
const crBtn=(cmd,label,primary=false)=>wbtn('cr'+cmd,label,primary?'btn primary':'btn light');
const crField=(k,title,value='',hint='',multi=false)=>`<label>${esc(title)}${multi?`<textarea name="${k}" rows="3" placeholder="${esc(hint)}">${esc(value)}</textarea>`:`<input name="${k}" value="${esc(value)}" placeholder="${esc(hint)}" autocomplete="off">`}</label>`;
const crSelect=(k,title,opts,value)=>`<label>${title}<select name="${k}">${options(opts.map(x=>Array.isArray(x)?x:[x,x]),value)}</select></label>`;
const crCheck=(k,label,on)=>`<label class="crCheck"><input name="${k}" type="checkbox" ${on?'checked':''}>${label}</label>`;
const crForm=(html,id="crForm")=>`<form id="${id}" class="crForm">${html}</form>`;
document.addEventListener('submit',e=>{if(e.target.id==='crForm')e.preventDefault()});
const crValues=(form='crForm')=>Object.fromEntries([...$(form).elements].filter(e=>e.name).map(e=>[e.name,e.type==='checkbox'?e.checked:e.value.trim()]));
const crButtons=html=>`<div class="crActions">${html}</div>`;
const crNote=t=>`<p class="crNote">${esc(t)}</p>`;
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


export { creativeTools, crOutput, materialsPage, creativeCandidate, showCreativeTemplate, crTemplates, creativeAction };
