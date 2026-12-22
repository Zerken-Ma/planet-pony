const LANGS=[['yue','粤语','yue-Hant-HK'],['fr','法语','fr'],['es','西班牙语','es'],['pt-BR','葡萄牙语','pt-BR'],['ja','日语','ja'],['ko','韩语','ko'],['ru','俄语','ru']];
const safeHTML=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function tdCard({source='',language='yue',english='',translated='',tags=[],status='ready',hasPrev=false,busy=false,selected=[],tool='',pinned=false}){
 const [code,label,locale]=LANGS.find(r=>r[0]===language)||LANGS[0];
 const btn=(a,text,css='',disabled=false)=>`<button type="button" class="${css}" data-go="${a}"${disabled?' disabled':''}>${text}</button>`;
 const ready=status==='ready'&&!!translated;
 const tip=status==='failed'?'译文暂不可用，英文和成品已保留。':status==='loading'?'正在翻译当前文案…':status==='stale'?'当前视频已切换，请重新生成。':'生成英文后，将在这里显示对应的'+label+'译文。';
 return `<section class="card lens slab copy tdSheet">
 <div class="tdHeading"><h3>推荐文案</h3><div class="fill"></div><label class="targetPicker"><span>译文语言</span><select aria-label="切换译文语言" id="tdTarget">${LANGS.map(([k,n])=>`<option value="${k}"${k===code?' selected':''}>${n}</option>`).join('')}</select></label></div>
 ${source}
 <div class="englishPane"><div class="sect"><b>英文文案</b><div class="fill"></div>${btn('english',I('copy',16)+'复制英文','minor',!english)}</div><p lang="en" class="tdEn" aria-live="polite">${safeHTML(english)||'完成视频理解后，这里会显示一条英文推荐文案。'}</p></div>
 <div class="translation"><div class="sect"><b>${label}译文</b><div class="fill"></div>${btn('translated',I('copy',16)+'复制译文','minor',!ready)}</div><p class="tdOut ${ready?'':'muted'}" lang="${locale}" role="status">${ready?safeHTML(translated):tip}</p>${status==='failed'?btn('retryTranslation','重试翻译','minor'):''}</div>
 <div class="tdTags" ${tags.length?'':'hidden'}><div class="sect"><b>英文标签</b><div class="fill"></div>${btn('tagCopy',I('copy',15)+'复制选中标签','minor',!selected.length)}</div><div class="tagList">${tags.map((t,i)=>`<button data-go="tag:${i}" aria-pressed="${selected.includes(i)}">${safeHTML(t)}</button>`).join('')||'<small>暂无标签</small>'}</div></div>
 <div class="tdSwitch">${btn('previous',I('back',15)+'上一条','btn light',busy||!hasPrev)}${btn('another',I('sync',16)+(busy?'切换中…':'换一条'),'btn primary',busy||!english)}${btn('captionCopy',I('copy',16)+'复制英文和标签','btn light',!english)}</div>
 ${tool?`<div class="bottomAct">${tool}</div>`:''}
 </section>`
}
