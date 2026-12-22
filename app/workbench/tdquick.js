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
