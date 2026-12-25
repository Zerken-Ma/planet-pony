
async function studioPage(){
 const items=await workAPI('studio/projects');
 if(W.page!=='studio')return;
 W.edit=null;
 $('page').innerHTML=panelTitle('精细化制作','导入视频，按镜头剪辑、合成与审片。',wbtn('crMotion',I('video')+'动作迁移','btn primary')+wbtn('crNodes','人物与动作画布','btn light cbEnter')+wbtn('crTemplates','创意模板')+wbtn('page:td','从 视频工具 转入')+wbtn('st_new',I('plus')+'新建项目','btn light'))+
 `<section class="card section" id="projects"><div class="bar"><h3>制作项目</h3><div class="fill"></div><small>${items.length} 个项目</small></div>${items.length?table(['项目名称','原片时长','版本','状态','更新时间','操作'],items.map(v=>[`<div class="cut">${esc(v.title)}</div>`,v.duration.toFixed(1)+' 秒','V'+v.revision,esc(v.review),brief(v.modified),wbtn('st_open:'+v.id,'打开 →','minor')])):empty('尚未创建项目',wbtn('st_new','导入视频','btn primary'))}</section>`;
}
async function toEditor(doc){
 closePanel();W.edit=doc;W.dirty=false;W.shot=0;
 W.page='studio';W.version++;$('work').hidden=true;$('page').hidden=false;$('player')?.pause();nav();welcome();await editorUI();
}
function shotForm(){
 const doc=W.edit,s=doc.shots[W.shot];
 $('strip').innerHTML=doc.shots.map((x,i)=>wbtn('st_shot:'+i,esc(x.label||'镜头 '+(i+1)),i===W.shot?'btn primary':'btn light')).join('');
 $('strip').children[W.shot]?.scrollIntoView({block:'nearest',inline:'nearest'});
 $('shotInputs').innerHTML=`<div class="editGrid"><label>镜头名<input id="shotName" value="${esc(s.label)}" maxlength="100"></label><label>分组<input id="groupName" value="${esc(s.group)}" maxlength="48"></label><label>起点（秒）<input id="cutIn" type="number" step="0.01" min="0" value="${s.a}"></label><label>终点（秒）<input id="cutOut" type="number" step="0.01" min="0" value="${s.b}"></label></div>
 <div class="fullRow">${wbtn('st_in','当前帧设为起点','minor')}${wbtn('st_out','设为终点','minor')}<label style="display:flex;align-items:center"><input id="shotMute" style="width:16px" type="checkbox" ${s.mute?'checked':''}>静音</label></div>
 <label>镜头备注<input id="shotNote" maxlength="500" value="${esc(s.note)}"></label>
 <div class="fullRow">${wbtn('st_left','前移','btn light',!W.shot)}${wbtn('st_right','后移','btn light',W.shot===doc.shots.length-1)}${wbtn('st_split','按当前帧拆分','btn light',doc.shots.length>=80)}${wbtn('st_remove','删除镜头','btn light',doc.shots.length===1)}</div>`;
}
function getEdits(){
 const d=W.edit,s=d.shots[W.shot];
 d.title=$('stTitle').value.trim();d.caption=$('stCaption').value;d.translations=$('stTr').value;
 const a=$('cutIn').valueAsNumber,b=$('cutOut').valueAsNumber;
 if(!(a>=0&&Math.round(b*1000)-Math.round(a*1000)>=50&&b<=d.duration+.01))throw Error('起止时间需要在视频范围内，镜头时长至少 0.05 秒。');
 Object.assign(s,{a,b,label:$('shotName').value,group:$('groupName').value,note:$('shotNote').value,mute:$('shotMute').checked});
}
async function editorUI(){
 const d=W.edit;
 $('page').innerHTML=panelTitle('精细化制作',`版本 V${d.revision}　·　${esc(d.review)}　·　${d.duration} 秒`,wbtn('st_list','项目列表')+wbtn('crApply','创意改编')+wbtn('st_save','保存修改')+wbtn('st_render',I('play')+'合成成片','btn primary',d.renders.some(x=>x.state==='running')))+
 `<div id="projects" class="editorLayout"><section class="card section"><div class="bar"><h3 id="playTitle">素材预览</h3><div class="fill"></div>${wbtn('st_raw','原片','minor')}${wbtn('st_play','预览镜头','minor')}</div>
 <video id="raw" controls playsinline preload="metadata"></video><div id="mediaError"></div><div id="renderList"></div></section>
 <section class="card section"><label>项目名称<input id="stTitle" value="${esc(d.title)}" maxlength="120"></label>
 <div id="crApplied"></div><div id="strip" class="shotStrip"></div><div id="shotInputs" style="display:grid;gap:11px"></div><label>英文发布文案<textarea id="stCaption" class="workspaceText" maxlength="2000">${esc(d.caption)}</textarea></label>
 <label>对应译文<textarea id="stTr" class="workspaceText" maxlength="2000">${esc(d.translations)}</textarea></label>
 <div class="bar"><small>文案单独交付，不烧录进画面。</small><div class="fill"></div>${wbtn('st_text',I('download',14)+'导出文案','minor')}</div>
 </section></div>`;
 $('projects').oninput=()=>W.dirty=true;
 showCreativeTemplate(d);shotForm();renderHistory();
 try{await playSource(d.path,false)}catch(e){if($('mediaError'))$('mediaError').textContent=e.message}
}
async function playSource(path,rendered){
 const player=$('raw');player.ontimeupdate=null;player.muted=false;
 const result=await send('/api/ark/media',{path});
 if(player!==$('raw'))return;
 player.src=result.url;W.rendered=rendered;$('playTitle').textContent=rendered?'合成审片':'素材预览';$('mediaError').textContent='';
 return result;
}
function renderHistory(){
 const d=W.edit;
 const subtitle=document.querySelector('#page .head p');
 if(subtitle)subtitle.textContent='版本 V'+d.revision+'　·　'+d.review+'　·　'+d.duration+' 秒';
 clearTimeout(W.editorTimer);
 $('renderList').innerHTML=`<h3>成片记录</h3>`+d.renders.map(r=>`<div class="fullRow" style="padding:8px 0"><b>V${r.revision}</b><span class="sub">${r.state==='running'?'合成中…':r.state==='failed'?esc(r.error):brief(r.opened)}</span>
 ${r.state==='done'?wbtn('st_review:'+r.id,'审片','minor')+wbtn('st_download:'+r.id,'下载','minor'):''}</div>`).join('')+
 (d.review==='待审片'&&d.renders.some(r=>r.revision===d.revision&&r.state==='done')?`<div class="bar">${wbtn('st_approve','审片通过','btn primary')}${wbtn('st_reject','需修改')}</div>`:'');
 if(d.renders.some(x=>x.state==='running'))W.editorTimer=setTimeout(async()=>{
   try{const updated=await workAPI('studio/project',{id:d.id});if(W.page!=='studio'||W.edit!==d)return;d.renders=updated.renders;d.review=updated.review;
   if(d.renders.every(r=>r.state!=='running')){const b=document.querySelector('[data-w=st_render]');if(b)b.disabled=false;flash(d.review)}
   renderHistory()}catch(e){flash(e.message)}
 },1500);
}
async function saveProject(){
 getEdits();const d=W.edit;
 const {id,title,caption,translations,revision,shots}=d;
 W.edit=await workAPI('studio/save',{id,title,caption,translations,revision,shots,creative:d.creative});W.dirty=false;
}
async function studioAction(k,a,edited=null){
 const d=W.edit,i=+a,player=$('raw');
 if(k==='handoff'){
   const f=active(),s=session(f),r=s.rows[s.at];if(!f?.out)throw Error('请先完成视频处理。');
   const {path}=await workAPI('manual/film',{output:f.out});
   const caption=edited?[edited.body,edited.tags].filter(Boolean).join('\n'):r?.caption||'';
   const translation=edited?edited.translation:r?.translations.get(s.lang)?.caption||'';
   const title=edited?.title||nameOf(f).replace(/\.[^.]+$/,'');
   if(caption.length>2000||translation.length>2000)throw Error('制作项目的文案和译文各限 2000 字。编辑稿已保存，请缩短后再转入。');
   return toEditor(await workAPI('studio/create',{path,caption,translation,title}));
 }
 if(k==='st_new')return popup('studio','新建制作项目','<label>项目名称<input id="projectName" placeholder="留空使用视频文件名"></label><label>选择授权视频<input type="file" id="projVideo" accept=".mp4,.m4v,.webm,.avi,.mkv,.mov"></label>'+wbtn('st_create','导入并创建','btn primary'));
 if(k==='st_create'){
   const f=$('projVideo').files[0];if(!f)throw Error('请选择视频。');
   const title=$('projectName').value||f.name;
   $('problem').textContent='正在导入本机素材…';
   const data=await send('/api/upload?name='+encodeURIComponent(f.name),f,'PUT');
   return toEditor(await workAPI('studio/create',{path:data.path,title}));
 }
 if(k==='st_open')return toEditor(await workAPI('studio/project',{id:i}));
 if(k==='st_list'){if(W.dirty&&!confirm('修改未保存，确认返回列表？'))return;W.dirty=false;clearTimeout(W.editorTimer);return studioPage()}
 if(k==='st_save'||k==='st_render'){
   await saveProject();
   if(k==='st_render')W.edit=await workAPI('studio/render',{id:W.edit.id,revision:W.edit.revision});
   await editorUI();flash(k==='st_render'?'已开始合成。':'已保存。');return
 }
 if(k==='st_raw')return playSource(d.path,false);
 if(k==='st_download'||k==='st_review'){
   const r=d.renders.find(x=>x.id===i);
   if(k==='st_review'){await playSource(r.path,true);await player.play();return}
   const m=await send('/api/ark/media',{path:r.path});const link=document.createElement('a');link.href=m.url+'?download=1';link.download='';link.click();return
 }
 if(k==='st_approve'||k==='st_reject'){
   if(W.dirty)throw Error('请先保存修改并重新合成。');
   W.edit=await workAPI('studio/review',{id:d.id,revision:d.revision,approve:k==='st_approve'});return editorUI()
 }
 if(k==='st_text')return downloadText('PathPony-文案.txt',[$('stCaption').value,$('stTr').value].join('\r\n\r\n'));
 if(['st_in','st_out','st_split'].includes(k)&&W.rendered)throw Error('请先切换回原片。');
 if(k==='st_in'||k==='st_out'){$(k==='st_in'?'cutIn':'cutOut').value=player.currentTime.toFixed(3);W.dirty=true;return}
 getEdits();const s=d.shots[W.shot];
 if(k==='st_play'){
   if(W.rendered)await playSource(d.path,false);
   player.currentTime=s.a;player.muted=s.mute;player.ontimeupdate=()=>{if(player.currentTime>=s.b){player.pause();player.ontimeupdate=null}};await player.play();return
 }
 if(k==='st_shot'){W.shot=i;if(!W.rendered){player.pause();player.currentTime=d.shots[i].a}}
 else if(k==='st_remove'){d.shots.splice(W.shot,1);W.shot=Math.min(d.shots.length-1,W.shot);W.dirty=true}
 else if(k==='st_split'){
   const p=+player.currentTime.toFixed(3);if(Math.round(p*1000)-Math.round(s.a*1000)<50||Math.round(s.b*1000)-Math.round(p*1000)<50)throw Error('请选择当前镜头中间的位置。');
   const next={...s,a:p,label:s.label+' B'};s.b=p;d.shots.splice(++W.shot,0,next);W.dirty=true
 }else if(k==='st_left'||k==='st_right'){
   const pos=W.shot+(k==='st_left'?-1:1);d.shots.splice(W.shot,1);d.shots.splice(pos,0,s);W.shot=pos;W.dirty=true
 }
 shotForm()
}
// Wait for every deferred workbench script before restoring the signed-in dashboard.
document.addEventListener('DOMContentLoaded',()=>{
 void main().catch(e=>{
  const area=$('shell').hidden?$('login'):$('page');area.hidden=false;
  area.innerHTML=empty(esc(e.message),wbtn('reloadWorkspace','重新打开'));
 });
},{once:true});
