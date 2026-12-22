
const aiUses=[['assistant','小马助手'],['vision','视频理解'],['writer','英文文案'],['translation','译文与原文翻译']];
function adoptAI(a){
 ui.ai=a;W.me.configured=a.configured;
 const provider=m=>({has_key:a.configured,model:m});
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
function showSettings(message,advanced=false){
 const a=ui.ai,chosen=a.choices;
 const typed=a.models.map(r=>r.id);
 const ctrl=(id,title)=>{
  const value=chosen[id]||'';
  return `<label>${title}<select id="ai-${id}" data-use="${id}" aria-label="${esc(title||'全部 AI 功能')}" ${a.models.length?'':'disabled'}>${id==='default'?'':'<option value="">跟随上方选择</option>'}${value&&!typed.includes(value)?`<option selected disabled value="${esc(value)}">${esc(value)}${a.hasKey?' · 未列出':''}</option>`:''}${options(a.models.map(m=>[m.id,m.id+(m.input==='video'?' · 视频':m.input==='image'?' · 图片':m.input==='both'?' · 图片与视频':'')]),value)}</select></label>`;
 };
 const custom=aiUses.filter(([id])=>!!chosen[id]).length;
 if(!message&&a.hasKey&&!a.configured&&typed.length&&!typed.includes(chosen.default))message='已保存 Key。请从下方列表选择模型并保存。';
 popup('config','个人偏好设置',`<section id="myAI">
 <div class="whoAi"><div><b>${esc(W.me.user.name)}</b>　<span class="aFlag ${a.configured?'active':''}">${a.configured?'AI 已启用':a.hasKey?'模型待验证':'AI 未配置'}</span></div> <button type="button" id="arkDesktopLink" class="btn light">创建桌面快捷方式</button></div>
 ${W.me.user.id===1&&boss()?'<section id="netJoin" aria-live="polite"></section>':''}
 <p class="aiNote">一个 Key 共用小马、每日分析和 视频工具。保存后始终允许调用个人模型，按实际用量计费。密钥仅加密保存在这台电脑。</p>
 <div class="aiGet"><label>个人模型服务 Key<input id="userKey" type="password" autocomplete="new-password" spellcheck="false" maxlength="4096" placeholder="${a.hasKey?'已保存，留空保持原密钥':'粘贴个人密钥'}"></label>
 ${btn('connectAI',a.hasKey?'获取并验证':'保存并获取模型','btn primary')}</div>
 <div class="aiNote">验证会用所选模型的最高档发送合成色块图，必要时使用测试短片，可能消耗少量额度。不会发送业务数据。</div>
 ${a.legacy?`<div class="aiNotice">${esc(a.legacy)}</div>`:''}
 <div id="checkResult" role="status" aria-live="polite" class="aiNotice" ${message?'':'hidden'}>${esc(message)}</div>
 <section class="modelArea">
 <div class="whoAi"><b>全部 AI 功能</b><div class="aiGet"><small>${a.updated?`列表 ${a.models.length} 个${a.excluded?' · 已过滤 '+a.excluded+' 个':''}`:'默认设置'}</small>${a.hasKey?btn('refreshAI','刷新列表','minor'):''}</div></div>
 ${ctrl('default','')}
 <div class="whoAi proofLine"><div class="aiNote" id="proofAI"></div>${a.hasKey?btn('resetAI','恢复默认','minor'):''}</div>
 <details id="overrideAI" ${custom||advanced?'open':''}><summary>按功能单独选择 <small>${custom?custom+' 项自定义':'全部跟随'}</small></summary>
 <div class="aiGrid">${aiUses.map(t=>ctrl(...t)).join('')}</div>${btn('useDefault','清除单独选择','minor')}</details>
 </section>
 <details id="captureSettings"><summary>${W.me.collector?'数据采集与授权链接':'授权链接下载 · 个人 TikHub'} <small>TikHub · ${ui.download?.has_key?'已配置':'可选'}</small></summary>
 <label>TikHub Key<input id="downloadKey" type="password" autocomplete="new-password" placeholder="${ui.download?.has_key?'留空保留已存密钥':'用于采集、授权下载或趋势查询'}"></label>
 <div class="aiNote">本地优化和小马的公开联网无需 TikHub。</div>
 <label>TikHub 服务地址<select id="downloadBase">${options(['https://api.tikhub.io','https://api.tikhub.dev'].map(x=>[x,x]),ui.download?.base_url||'https://api.tikhub.io')}</select></label>
 <label class="hubCheck"><input type="checkbox" id="allowHub" ${ui.download?.trends?'checked':''}>允许小马在我明确要求时用 TikHub 查趋势</label>
 <div class="aiNote">按 TikHub 套餐计费。小马调用前会逐次确认费用范围，按平台和市场各计 1 次。仅发送公开关键词或地区。关闭后仍可查公开来源。</div></details>
 <div class="aiFoot">${btn('checkSaved','验证已存连接','minor')}${a.hasKey?btn('removeAI','移除密钥','minor aiRemove'):''}<div class="fill"></div>${btn('save','保存设置','btn primary')}</div>
 </section>`);
 const link=$('arkDesktopLink');
 if(link)link.onclick=async()=>{
  link.disabled=true;
  try{const result=await workAPI('desktopShortcut');link.textContent='桌面已有「'+result.name+'」'}
  catch(e){link.disabled=false;flash(e.message)}
 };
 if($('netJoin'))void teamJoin();
 renderProof();
 $('myAI').onchange=e=>{renderProof();if(e.target.dataset.use)$('checkResult').hidden=true};
 $('userKey').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();handle('connectAI')}};
}
function resetChoices(defaultModel){
 const a=ui.ai;
 if(defaultModel&&!a.models.some(x=>x.id===a.defaultModel))return aiMessage('当前列表暂未提供 '+a.defaultModel+'，请先刷新列表或检查权限。');
 if(defaultModel)$('ai-default').value=a.defaultModel;
 for(const [name] of aiUses)$('ai-'+name).value='';

 renderProof();
}
function renderProof(){
 const a=ui.ai;
 const overrides=aiUses.filter(([id])=>$('ai-'+id).value).length;
 $('overrideAI').querySelector('small').textContent=overrides?overrides+' 项自定义':'全部跟随';

 const names=[...new Set(aiUses.map(([id])=>$('ai-'+id).value||$('ai-default').value))],pending=names.filter(m=>!Object.hasOwn(a.verified,m));
 const proved=names.filter(m=>!pending.includes(m));
 $('proofAI').textContent=!a.hasKey?'获取模型列表后，请选择可用模型。':
    (proved.length?proved.map(m=>m+' · '+(a.verified[m].mode==='image'?'图片':'视频')+'验证通过').join('　'):'')+
    (pending.length?'　保存时验证所选模型的图片或视频理解能力。':'');
}
function aiMessage(t){
 const n=$('checkResult');if(!n)return;
 n.textContent=t;n.hidden=false;n.scrollIntoView({block:'nearest'});
}
function readChoice(){return Object.fromEntries([...document.querySelectorAll('#myAI [data-use]')].map(el=>[el.dataset.use,el.value]))}
async function configureModels(op){
 if(ui.aiBusy||!$('myAI'))return;
 const key=$('userKey').value.trim(),dl=$('downloadKey').value.trim(),choices=readChoice();
 const trends=$('allowHub').checked, hubChanged=trends!==!!ui.download?.trends;
 if(op==='save'&&trends&&!dl&&ui.download?.source!=='local')return aiMessage('请先配置自己的 TikHub Key，或取消勾选趋势查询。');
 const base=$('downloadBase').value.trim(),baseChanged=base!==(ui.download?.base_url||'https://api.tikhub.io');
  const changed=['default',...aiUses.map(x=>x[0])].some(u=>(ui.ai.choices[u]||'')!==choices[u]);
 if(op==='clear'&&!confirm('移除当前成员的个人 AI 密钥和模型偏好？原有任务与成品保留。'))return;
 if(op==='connect'&&changed&&!key&&!dl&&!baseChanged)op='save';
 if(op==='connect'&&(dl||baseChanged||changed||hubChanged))return aiMessage('你也改了其他设置，请先点下方「保存设置」。');
  if(['refresh','check'].includes(op)&&(key||changed||dl||baseChanged||hubChanged))return aiMessage('有未保存的更改，请先保存。');
 if(op==='connect'&&!key&&!ui.ai.hasKey)return aiMessage('请先填写自己的个人模型服务 Key。');
 if(op==='check'&&!ui.ai.hasKey&&!ui.download?.has_key)return aiMessage('请先配置个人 OneAPI。');
 if(['save','connect'].includes(op)&&!key&&ui.ai.hasKey&&(!ui.ai.configured||changed)&&ui.ai.models.length&&!dl&&!baseChanged&&aiUses.some(([id])=>!ui.ai.models.some(m=>m.id===(choices[id]||choices.default)))&&op==='save')return aiMessage('请选择列表中可用的模型，再点「保存设置」。');
 if(op==='save'&&key&&changed)return aiMessage('更换密钥会重新获取模型。请先清空输入框保存选型，或关闭后单独更换密钥。');
  if(op==='save'&&baseChanged&&ui.download?.has_key&&!dl)return aiMessage('更改 TikHub 地址时，请同时填写相应的 TikHub Key。');
  const keep=$('overrideAI').open;
 const box=$('myAI');ui.aiBusy=true;
 const controls=[...$('panel').querySelectorAll('button,select,input')].filter(el=>!el.disabled);
 controls.forEach(el=>el.disabled=true);
 const notice=[];
 let result=null;
 try{
   if(op==='save'&&(dl||baseChanged||hubChanged)){
      await send('/api/download/settings',{key:dl,base_url:base,trends});$('downloadKey').value='';
      ui.download=await send('/api/download/settings');notice.push('TikHub 已保存。');
      if(originalTD())await originalTD().reload();
   }
   const action=op==='save'?key?'connect':changed?'apply':ui.ai.hasKey&&!ui.ai.configured?'connect':null:op;
   if(action&&(op!=='check'||ui.ai.hasKey)){
     aiMessage(action==='refresh'?'正在读取当前分组的模型列表…':action==='clear'?'正在移除…':'正在向模型网关获取模型并验证所选能力，请稍候…');
     result=await workAPI('ai',{action,rev:ui.ai.rev,key:action==='connect'?key:'',choices});
     $('userKey').value='';adoptAI(result);
     if(result.warning)notice.push(result.warning);
     else if(action==='clear')notice.push('个人 AI 密钥已移除。');
     else if(action==='refresh')notice.push(result.configured?'已更新模型列表。':'列表已更新，选择可用模型并保存后即可启用。');
     else if(result.configured)notice.push(action==='connect'?'个人 Key 已保存，已启用所选模型。':'已验证所选模型。');
     refreshBanner();welcome();if(W.page==='analysis')void openEditions();else if(W.me.configured)void editionPoll();
     if(originalTD())await originalTD().reload();
   }
   if(op==='check'&&ui.download?.has_key){
     try{await send('/api/download/settings/test',{});notice.push('TikHub 账户可用。')}catch(e){notice.push('TikHub '+e.message)}
   }
   if(ui.dialog!=='config'||!box.isConnected)return;
   const msg=notice.join(' ')||'个人设置已保存。';
   if(!result?.warning&&(op==='save'||(ui.back&&op==='connect'&&ui.ai.configured))){
     ui.aiBusy=false;
     if(ui.back){ui.back=false;prepare(ui.source,ui.files)}else{closePanel();flash(msg);if(W.page==='capture'&&boss()&&(dl||baseChanged))await deskPage('capture')}
   }else showSettings(msg,keep);
 }catch(e){if(box.isConnected)aiMessage([...notice,e.message].join(' '))}
 finally{ui.aiBusy=false;controls.forEach(el=>el.disabled=false)}
}
function verifyChannels(){return configureModels('check')}
function saveSettings(){return configureModels('save')}
function modelStamp(f){
 const m=f.models;if(!m?.vision||f.video_only)return '';
 const label=m.vision===m.writer&&m.writer===m.translation?m.writer:`理解 ${m.vision} · 文案 ${m.writer} · 翻译 ${m.translation}`;
 return `<small class="jobModels">${esc(label)} · 最高档</small>`;
}

