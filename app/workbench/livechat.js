// Every explicit refresh issues a new request. A completed response belongs to
// the conversation that sent it, even if a member changes pages in the meantime.
function webMode(){
 return $('netMode')?.value||'auto'
}
function webPrivacy(){
 const off=webMode()==='off',td=W.page==='td';
 const tip=td?'常规问答会将问题和当前文案发送给所选模型。':'常规问答会将问题和看板摘要、部分明细发送给所选模型。';
 if(!canTD()){ponyMediaControls(talk());return}
 $('netTools').hidden=false;
 $('privacy').textContent=off?tip+' 已关闭外网查询。':(td?'当前文案':'看板明细')+'仅发给所选模型。外网只查公开词或地区。';
 $('privacy').title=tip+' 查公开资讯时会把提炼出的关键词提交给新闻搜索服务。平台检索仅使用公开关键词或地区。'+(ui.download?.trends?'使用 TikHub 前逐次确认。':'未启用付费趋势查询。');
 $('netTools').classList.toggle('noWeb',off);ponyMediaControls(talk())
}
function openHotTopics(){
 if(!W.me.configured)return setup();
 const terms=[
 ['跨平台速览','各平台近期热词','合并查询 5 个平台'],
 ['TikTok','近期 TikTok 热词','热门标签'],
 ['Instagram','近期 IG 热词','创作者标签'],
 ['YouTube','近期 YouTube 热门视频','视频与标题关键词'],
 ['X','近期 X 热词','地区趋势'],
 ['Facebook','近期 Facebook 热词','公开报道话题'],
 ['Google','美国 Google 趋势','热门搜索'],
 ['科技资讯','今天 AI 有哪些新消息？','近期新闻']
 ];
 popup('webTopics','查各平台热点',`<div class="topicGrid">${terms.map(([name,,info],j)=>`<button type="button" data-topic="${j}"><b>${name}</b><span>${info}</span></button>`).join('')}</div>
 <p class="aiNote">也可以直接提问，例如「日本 X 热词」「北京现在天气怎么样」。每次重新查询都会联网。</p>
 <p class="aiNote">${ui.download?.trends?'使用 TikHub 前会提示本次调用次数并请你确认。':'当前使用公开来源。可在偏好设置中启用 TikHub 趋势查询。'}</p>`);
 $('panel').querySelectorAll('button[data-topic]').forEach(b=>b.onclick=async()=>{
   const content=terms[Number(b.dataset.topic)][1];closePanel();
   try{await ask(false,{content,follow:null})}catch(e){flash(e.message)}
 })
}
function platformCard(z,i){
 return z.panels.map((g,j)=>{
  const reading=g.title.startsWith('公开报道'),list=reading||g.title.startsWith('热门视频');
  const names=g.rows.map(x=>x.term||(!list&&x.text)).filter(Boolean);
  return `<details class="pulseGroup" ${!j||z.panels.length===1?'open':''}>
   <summary><span><b>${esc(g.platform)}</b>${g.region?' · '+esc(g.region):''}<small>${esc(g.title)}</small></span></summary>
   ${g.url?`<div class="netMeta">${publicLink(g.url,g.source,g.source==='TikHub'?'查看接口说明':'查看来源','netSource')}<time>${esc(g.stamp)} ${esc(g.asOf)}</time></div>`:''}
   ${g.caption?`<small class="pulseNote">${esc(g.caption)}</small>`:''}
   <ul>${g.rows.map(r=>`<li>${r.term?`<b class="pulseTerm">${esc(r.term)}</b>`:''}${publicLink(r.url,r.text,reading?'核对原报道':g.platform==='YouTube'&&g.title.startsWith('热门视频')?'打开视频':'打开相关内容','pulseLink')}${r.detail?`<small>${esc(r.detail)}</small>`:''}</li>`).join('')}</ul>
   ${names.length?`<button type="button" class="netCopy" data-pulse-copy="${i}:${j}">复制${list?'标题关键词':'这组词'}</button>`:''}
  </details>`
 }).join('')
}
function livePanel(t,i){
 const z=t.web;
 const top=`<header class="netHead"><b>🐎 ${esc(z.heading)}</b>${z.checked?'<time title="'+esc(z.checked)+'">北京时间 '+esc(z.checked.slice(5))+' 查询</time>':''}</header>`;
 let parts='';
 if(z.kind==='pulse'){parts=(z.summary?`<div class="liveSummary">${esc(z.summary)}</div>`:'')+platformCard(z,i)}else if(z.kind==='tags'){
   parts=z.tables.map((b,n)=>`<section class="netRank">
    <div class="netMethod"><b>${esc(b.title)}</b></div>
    <div class="netMeta">${publicLink(b.url,b.source,'打开榜单来源','netSource')}<span title="日期及时间以来源标注为准，具体时刻已换算为北京时间">${b.dated?'榜期':b.source==='SlashLoop'?'榜期':'更新'} ${esc(b.asOf)}</span></div>
    <ol>${b.rows.map(x=>`<li><span>${x.rank}</span>${publicLink('https://www.tiktok.com/tag/'+encodeURIComponent(x.tag.substring(1)),x.tag,'打开 TikTok 标签','tagGo')}${x.posts?`<small title="${esc(x.views)} 播放 · K 为千，M 为百万">${esc(x.posts)} 帖</small>`:''}</li>`).join('')}</ol>
    <button type="button" class="netCopy" data-net-copy="${i}:${n}">复制这组标签</button>
   </section>`).join('');
   if(z.summary)parts+=`<div class="liveSummary">${esc(z.summary)}</div>`;
   if(z.idea)parts+=`<div class="netIdea"><b>拍摄建议 · ${esc(z.idea.tag)}</b><div>${esc(z.idea.text)}</div></div>`;
 }else if(z.articles){
   parts=(z.summary?`<div class="liveSummary">${esc(z.summary)}</div>`:'')+z.articles.map(a=>`<section class="netArticle">
    ${a.brief&&a.brief!==a.title&&(!z.summary||!/[一-龥]/.test(a.title))?`<p>${esc(a.brief)}</p>`:''}
    ${publicLink(a.url,a.title,a.engine,'netNews')}
    <div class="netMeta"><span>${a.cited?'引用 · ':''}${esc(a.source)}</span> <time>${esc(a.asOf)}</time></div>
    ${a.engine.startsWith('Bing')?'<small>点击标题在 Bing 新闻核对</small>':''}
   </section>`).join('')
 }else parts=`<p class="noResults">${esc(z.reply)}</p>`;
 return `<div class="msg assistant webAnswer" data-result="${i}">${top}${parts}${z.note?'<small class="netFoot">'+esc(z.note)+'</small>':''}<footer>${z.summary?'<span>小马解读</span>':'<span></span>'}${z.kind!=='notice'||z.reply.includes('联网已关闭')?'<button type="button" data-net-repeat="'+i+'">重新查询 ↻</button>':''}</footer></div>`
}
function chatView(){
 const convo=talk(),b=convo.busy,may=canTD(),net=b&&convo.online;
 const openGroups=ui.visibleChat===convo?[...$('messages').querySelectorAll('.pulseGroup')].map(x=>x.open):[];
 ponyDraw(convo);
 $('messages').querySelectorAll('.pulseGroup').forEach((x,i)=>{if(i<openGroups.length)x.open=openGroups[i]});
 $('netTools').hidden=!may;$('netMode').disabled=b||!may;webPrivacy();
 $('send').disabled=b||!may||!convo.ready||!!convo.imaging;$('ask').value=convo.draft;
 $('messages').querySelectorAll('[data-net-repeat]').forEach(x=>x.disabled=b);
 const wrap=$('talk'),last=$('messages').lastElementChild;
 const same=c=>c===convo&&c.lastVisible===convo.turns.at(-1)&&c.showingBusy===!!b;
 const oldScroll=convo.lastScroll;const preserve=same(ui.visibleChat)&&typeof oldScroll==='number';
 ui.visibleChat=convo;convo.lastVisible=convo.turns.at(-1);convo.showingBusy=!!b;
 if(!b&&preserve&&last?.classList.contains('webAnswer'))wrap.scrollTop=oldScroll;
 else if(last?.classList.contains('webAnswer'))wrap.scrollTop+=last.getBoundingClientRect().top-wrap.getBoundingClientRect().top-6;
 else wrap.scrollTop=last?wrap.scrollHeight:0;
 convo.lastScroll=wrap.scrollTop;
}
$('talk').addEventListener('scroll',()=>{if(ui.visibleChat)ui.visibleChat.lastScroll=$('talk').scrollTop},{passive:true});
$('netMode').onchange=webPrivacy;
$('messages').addEventListener('click',async e=>{
 const copy=e.target.closest('[data-net-copy]'),again=e.target.closest('[data-net-repeat]');
 const words=e.target.closest('[data-pulse-copy]');
 if(words){
   const [i,j]=words.dataset.pulseCopy.split(':').map(Number),g=talk().turns[i].web.panels[j];
   const text=g.rows.map(x=>x.term||(!g.title.startsWith('公开报道')&&!g.title.startsWith('热门视频')&&x.text)).filter(Boolean).join('、');
   try{await navigator.clipboard.writeText(text);flash('已复制关键词')}
   catch{popup('copy','选中后复制','<textarea id="selected" readonly>'+esc(text)+'</textarea>');$('selected').select()}
 }
 if(copy){
   const [i,j]=copy.dataset.netCopy.split(':').map(Number);
   const text=talk().turns[i].web.tables[j].rows.map(x=>x.tag).join(' ');
   try{await navigator.clipboard.writeText(text);flash('已复制标签')}
   catch{popup('copy','选中后复制','<textarea id="selected" readonly>'+esc(text)+'</textarea>');$('selected').select()}
 }
 if(again&&!talk().busy){
    const index=Number(again.dataset.netRepeat),original=talk().turns[index-1];
    if(original?.role==='user')await ask(false,original).catch(e=>flash(e.message));
 }
});

