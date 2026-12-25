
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
 ${W.me.collector?`<label>YouTube Data API v3 Key<input id="youtubeKey" type="password" autocomplete="new-password" placeholder="${W.me.youtubeReady?'已保存，留空保留':'仅用于 YouTube 官方采集'}"></label>
 <div class="aiNote">请使用已启用 YouTube Data API v3 的 Google 项目密钥。保存时只检查格式，实际采集消耗项目配额。</div>
 ${W.me.youtubeReady?'<label class="hubCheck"><input type="checkbox" id="clearYoutube">移除已保存的 YouTube 密钥</label>':''}`:''}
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
 const yt=$('youtubeKey')?.value.trim(),clearYT=$('clearYoutube')?.checked;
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
 if(op==='save'&&clearYT&&(yt||!confirm('确认移除本机 YouTube 密钥？')))return aiMessage('请确认是否移除已保存的 YouTube 密钥。');
 const controls=[...$('panel').querySelectorAll('button,select,input')].filter(el=>!el.disabled);
 ui.aiBusy=true;
 controls.forEach(el=>el.disabled=true);
 const notice=[];
 try{
   if(op==='save'&&(yt||clearYT)){
     const r=await workAPI('youtubeKey',clearYT?{action:'clear'}:{key:yt});
     W.me.youtubeReady=r.configured;$('youtubeKey').value='';
     if($('clearYoutube'))$('clearYoutube').checked=false;
     notice.push(r.configured?'YouTube 密钥已保存。':'YouTube 密钥已移除。');
   }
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
   else{closePanel();flash(msg);if(W.page==='capture'&&boss()&&(hubChanged||yt||clearYT))await deskPage('capture')}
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

