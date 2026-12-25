const rankCache=new WeakMap();
const rankScopes=Array.from({length:3},()=>({platform:[],owner:[]}));
function rankSource(k){return k===1?W.playLists[W.playMode]:W.ranks[k]}
function rankValue(r,key){return String(r[key]||'').trim()}
function rankText(v,key){return !v?'未填写':key==='owner'?v:brands[platforms.indexOf(v)]||v}
function rankSelected(k,rows=rankSource(k)){
 const f=rankScopes[k];
 if(!f.platform.length&&!f.owner.length)return rows;
 const last=rankCache.get(rows);
 if(last&&last.k===k&&last.owner===f.owner&&last.platform===f.platform)return last.out;
 const out=[];
 rows.forEach((row,index)=>{
  if(['owner','platform'].every(key=>!f[key].length||f[key].includes(rankValue(row,key)))){
   const prev=out.at(-1);
   out.push({...row,rankIndex:index,place:prev&&prev.delta===row.delta?prev.place:out.length+1});
  }
 });
 rankCache.set(rows,{k,out,owner:f.owner,platform:f.platform});
 return out
}
function rankPicker(k,key){
 const selected=rankScopes[k][key],title=key==='platform'?'平台':'负责人';
 const hint=selected.length?selected.map(x=>rankText(x,key)).join('、'):'全部'+title;
 return '<button type="button" class="rankPicker'+(selected.length?' picked':'')+'" data-pick="'+key+'" data-list="'+k+'" aria-label="筛选'+title+'" title="'+esc(hint)+'" aria-haspopup="dialog">'+title+I('down',12)+'</button>'
}
function rankRefresh(k){
 const area=$(['ranks','workRanks','accountPlays'][k]);
 if(area)area.innerHTML=k===1?workRanking():ranking(k);
 if($('bzRoll')&&$('panel').open)bizFull($('title').textContent,rankSource(k),k,k===1?W.playMode:-1)
}
function rankPopover(b,html){
 document.querySelector('.rankMenu')?.remove();
 const box=document.createElement('div');
 box.popover='auto';box.className='rankMenu';box.setAttribute('role','dialog');box.setAttribute('aria-label',b.getAttribute('aria-label'));
 box.innerHTML=html;
 (b.closest('dialog')||document.body).append(box);
 box.addEventListener('toggle',e=>{if(e.newState==='closed')box.remove()});
 box.showPopover();
 const r=b.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight;
 box.style.left=Math.min(innerWidth-w-8,Math.max(8,r.left+r.width/2-w/2))+'px';
 box.style.top=Math.max(8,Math.min(innerHeight-h-8,r.bottom+h+8>innerHeight?r.top-h-6:r.bottom+6))+'px';
 return box
}
function pickRanks(b){
 const k=+b.dataset.list,key=b.dataset.pick,active=rankScopes[k][key];
 const items=[...new Set([...rankSource(k),...W.report.accounts].map(x=>rankValue(x,key)).concat(active))].sort((a,b)=>rankText(a,key).localeCompare(rankText(b,key),'zh-CN'));
 const title=key==='owner'?'负责人':'平台';
 const box=rankPopover(b,'<header><b>'+title+' · 多选</b><button type="button" class="pickAll">全选</button><button type="button" class="pickNone">清空</button></header>'+
 (items.length>7?'<input type="search" placeholder="搜索'+title+'" aria-label="搜索'+title+'">':'')+
 '<section>'+items.map((v,i)=>'<label><input type="checkbox" value="'+i+'" '+(active.includes(v)?'checked':'')+'>'+esc(rankText(v,key))+'</label>').join('')+'</section>'+
 '<footer><button type="button" class="pickReset">不限'+title+'</button><button type="button" class="pickApply">应用</button></footer>');
 const check=Array.from(box.querySelectorAll('[type=checkbox]'));
 const apply=box.querySelector('.pickApply'),search=box.querySelector('[type=search]');
 const update=()=>{const n=check.filter(c=>c.checked).length;apply.textContent=n?'应用（'+n+'）':'应用';apply.disabled=!n};
 if(search)search.oninput=()=>check.forEach(c=>c.parentElement.hidden=!c.parentElement.textContent.toLowerCase().includes(search.value.trim().toLowerCase()));
 box.onchange=update;
 box.querySelector('.pickAll').onclick=()=>{check.forEach(c=>{if(!c.parentElement.hidden)c.checked=true});update()};
 box.querySelector('.pickNone').onclick=()=>{check.forEach(c=>c.checked=false);update()};
 const commit=values=>{box.hidePopover();if(b.isConnected){rankScopes[k][key]=values;rankRefresh(k)}};
 box.querySelector('.pickReset').onclick=()=>commit([]);
 apply.onclick=()=>commit(check.filter(c=>c.checked).map(c=>items[+c.value]));
 update();(search||check[0])?.focus({preventScroll:true})
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-pick],[data-reset-rank],[data-net-range]');
 if(!b)return;
 if(b.hasAttribute('data-net-range'))return pickNetRange(b);
 if(b.dataset.pick)return pickRanks(b);
 const k=+b.dataset.resetRank;rankScopes[k]={platform:[],owner:[]};rankRefresh(k)
});
function dayShift(day,offset){return new Date(Date.parse(day.slice(0,10)+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10)}
function netRange(){
 const last=dayShift(W.report.end,-1);
 return W.netRange||[dayShift(last,-6),last]
}
function netHeading(){
 if(W.filters.frozen||W.filters.kind==='latest')return '账号 ↗';
 const [lo,hi]=netRange();
 return '<div class="fanIdentity"><span>账号 ↗</span><button type="button" data-net-range aria-label="选择总净涨粉趋势日期" title="每日总净涨粉 · '+lo+' 至 '+hi+'">总净涨粉 · '+(W.netRange?((Date.parse(hi)-Date.parse(lo))/86400000+1)+' 天':'近 7 天')+I('down',12)+'</button></div>'
}
function pickNetRange(b){
 const [lo,hi]=netRange(),last=dayShift(W.me.until,-1);
 const box=rankPopover(b,'<b>每日总净涨粉</b><small>按业务日开始日期选择，北京时间 08:00 起。仅调整榜内走势，虚线为零，缺测留空。</small>'+
 ['开始','结束'].map((t,i)=>'<label>'+t+'<input type="date" value="'+[lo,hi][i]+'" min="2000-01-01" max="'+last+'"></label>').join('')+
 '<small class="rangeError" role="alert"></small><footer><button type="button" class="pickReset">恢复近 7 天</button><button type="button" class="pickApply">应用</button></footer>');
 const save=range=>{
  if(!b.isConnected)return;
  W.netRange=range;box.hidePopover();W.netDays=null;rankRefresh(0);void fetchNetDays()
 };
 box.querySelector('.pickReset').onclick=()=>save(null);
 box.querySelector('.pickApply').onclick=()=>{
  const fields=[...box.querySelectorAll('input')],values=fields.map(v=>v.value),[a,z]=values;
  if(!a||!z||fields.some(v=>!v.validity.valid)||a>z||dayShift(a,365)<z){
   box.querySelector('.rangeError').textContent='请选择已结算的连续 1 至 366 个业务日。';return
  }
  save(values)
 }
}
let sparkSerial=0;
function netSpark(id){
 const rows=W.netDays;
 if(!rows?.length)return '<small>'+(rows===null?'读取中…':rows===false?'读取失败':'暂无日数据')+'</small>';
 const vals=rows.map(x=>x.accountNet?.[id]),good=vals.filter(Number.isFinite);
 if(!good.length)return '<small>暂无可比记录</small>';
 // A real daily series: never connect missing dates or invent intraday prices.
 const min=Math.min(...good,0),max=Math.max(...good,0),span=max-min;
 const y=n=>span?+(29-24*(n-min)/span).toFixed(2):17;
 const x=i=>vals.length===1?80:+(5+150*i/(vals.length-1)).toFixed(2);
 const base=y(0),uid='netLine'+(++sparkSerial);
 const tint=n=>n>0?'#008578':n<0?'#c0502e':'#637d91';
 let path='',fill='',dots='',last=0;
 for(let i=0;i<vals.length;i++){
  if(!Number.isFinite(vals[i]))continue;
  const start=i;
  let line='M'+x(i)+' '+y(vals[i]);
  while(Number.isFinite(vals[i+1])){i++;line+='L'+x(i)+' '+y(vals[i])}
  if(i===start)dots+='<circle cx="'+x(i)+'" cy="'+y(vals[i])+'" fill="'+tint(vals[i])+'" r="1.8"/>';
  else{path+=line;fill+=line+'V'+base+'H'+x(start)+'Z'}
  last=i
 }
 const layer=(key,top,bottom,color)=>!path||top===bottom?'':`<defs>
 <clipPath id="${uid+key}"><rect x="0" y="${top}" width="160" height="${bottom-top}"/></clipPath>
 <linearGradient id="${uid+key}Fill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${top===0?top:bottom}" y2="${base}">
 <stop stop-color="${color}" stop-opacity=".36"/><stop offset="1" stop-color="${color}" stop-opacity=".035"/></linearGradient></defs>
 <g clip-path="url(#${uid+key})" fill="${color}"><path d="${fill}" fill="url(#${uid+key}Fill)"/>
 <path d="${path}" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/></g>`;
 const hint=rows.length<=14?rows.map((r,i)=>r.day.slice(5)+'　'+(Number.isFinite(vals[i])?sign(vals[i])+' 人':'缺测')).join('\n'):rows[0].day+' 至 '+rows.at(-1).day+' · '+good.length+' 天可比\n最近有效 '+rows[last].day+'　'+sign(vals[last])+' 人';
 return `<svg role="img" aria-label="每日总净涨粉，最近有效 ${rows[last].day} ${sign(vals[last])} 人" viewBox="0 0 160 34" preserveAspectRatio="none"><title>${esc(hint)}</title>
 <path d="M2 ${base}H158" stroke="#819aac" stroke-width="1" stroke-dasharray="3 3" opacity=".65"/>
 ${layer('up',0,base,tint(max))}${layer('down',base,34,tint(min))}
 ${dots}<g transform="translate(${x(last)} ${y(vals[last])})" fill="${tint(vals[last])}"><circle r="5" opacity=".16"/><circle r="3" stroke="white" stroke-width="1.1"/></g></svg>`
}
function rankIdentity(r,k){
 const name=publicLink(r.profile_url,label(r),'在浏览器打开账号主页','acctName');
 if(k!==0||W.filters.frozen||W.filters.kind==='latest')return name;
 return '<div class="fanIdentity">'+name+'<span class="netSpark" data-net-id="'+r.account_id+'">'+netSpark(r.account_id)+'</span></div>'
}
async function fetchNetDays(){
 if(W.filters.frozen||W.filters.kind==='latest'||!W.ranks[0].length)return;
 const version=W.version,request=W.netRequest=(W.netRequest||0)+1;
 const [since,to]=netRange(),until=dayShift(to,1);
 let rows=W.trend.filter(x=>x.accountNet&&x.day>=since&&x.day<=to);
 try{
  if(rows.length!==(Date.parse(until)-Date.parse(since))/86400000)
   rows=await workAPI('trend',{...W.filters,kind:'custom',since,until,accountNet:true});
 }catch{rows=false}
 if(!nowPage('board',version)||request!==W.netRequest)return;
 W.netDays=rows;
 document.querySelectorAll('[data-net-id]').forEach(el=>el.innerHTML=netSpark(el.dataset.netId))
}

function prepared(){
 const v=W.report;
 const acct=new Map(v.accounts.map(x=>[x.account_id,x]));
 const accounts=v.accounts.filter(r=>r.delta!=null).map(x=>({...x,rate:x.initial_followers==null&&x.first?.followers?x.delta/x.first.followers:null}));
 const works=[],owners=new Map();
 for(const w of v.works){
   if(w.delta==null)continue;
   const a=acct.get(w.account_id)||{account_id:w.account_id,handle:w.handle,owner:w.owner,display_name:w.display_name,platform:w.platform,profile_url:w.profile_url};works.push({...w,owner:w.owner??a.owner,display_name:w.display_name??a.display_name});
   if(!owners.has(w.account_id))owners.set(w.account_id,{...a,delta:0,works:[]});
   const holder=owners.get(w.account_id);holder.delta+=w.delta;holder.works.push(w);
 }
 W.ranks=[accounts,works,Array.from(owners.values())].map(list=>{
   list.sort((a,b)=>b.delta-a.delta||a.account_id-b.account_id);
   list.forEach((r,i)=>r.place=i&&list[i-1].delta===r.delta?list[i-1].place:i+1);return list;
 });
}
function workPeriodMark(r,report=W.report){
 if(r.publication_inferred&&!r.published_at)return r.new?'新发作品':'往期作品';
 const t=/(?:Z|[+-]\d{2}:?\d{2})$/i.test(r.published_at||'')?Date.parse(r.published_at):NaN,from=Date.parse(report.start),to=Date.parse(report.end);
 if(!Number.isFinite(t)||!Number.isFinite(from)||!Number.isFinite(to)||t>=to)return '时间待核';
 return t>=from?'新发作品':'往期作品'
}
function rankedPost(r){
 const text=workPeriodMark(r);
 const tag=text==='新发作品'?'fresh':text==='往期作品'?'earlier':'uncertain';
 return `<div class="rankedPost"><span class="postPeriod ${tag}">${text}</span>${publicLink(r.url,r.title||r.platform_post_id,'在浏览器打开作品','postName')}</div>`
}
function rankNumber(n){
 const title='第 '+n+' 名';
 if(n>3)return `<span class="rankNumber" aria-label="${title}">${fn(n)}</span>`;
 return `<span class="rankNumber prize prize${n}" aria-label="${title}"><svg viewBox="0 0 32 34" aria-hidden="true"><path d="M9 19 5 33l6-3 4 3 2-11m6-3 4 14-6-3-4 3-2-11" fill="var(--ribbon)"/><circle cx="16" cy="14" r="13" fill="var(--medal)" stroke="var(--edge)"/><circle cx="16" cy="14" r="10.4" stroke="#fff" stroke-opacity=".78" fill="none"/></svg><b>${n}</b></span>`
}
function rankBatch(k,list,workMode,from,to,max){
 return list.slice(from,to).map((r,j)=>{
  const i=r.rankIndex??(from+j);
  return `<div class="rankRow rankData">
  ${rankNumber(r.place)}
  ${k===1?rankedPost(r):rankIdentity(r,k)}
  ${brand(r.platform)}<span class="cut">${esc(r.owner||'待填写')}</span><span class="meter"><i style="width:${Math.max(r.delta?1:0,Math.abs(r.delta)/max*100)}%;background:${r.delta<0?'#c3603e':'#009988'}"></i></span>
  <strong>${k?fn(r.delta):sign(r.delta)}</strong>${k===1?publicationTime(r):`<span class="percent cut">${k===0?r.initial_followers!=null?'<span title="'+esc(bzInitial(r))+'">首次入账</span>':pct(r.rate):r.works.length}</span>`}
  ${wbtn((workMode<0?'evidence:':'opsWork:')+i+(workMode<0?':'+k:''),I('chev',14),'evidenceBtn',false,'查看数据明细 · '+(r.title||label(r)))} </div>`
 }).join('')
}
function rankRows(limit=25,k=W.rank,list=W.ranks[k],workMode=-1,full=false){
 const chosen=rankScopes[k],filters=['platform','owner'].map(key=>rankPicker(k,key)).join('');
 const summary=['platform','owner'].filter(key=>chosen[key].length).map(key=>chosen[key].map(x=>rankText(x,key)).join('、')).join(' · ');
 const tools='<div class="rankNarrow">'+filters+'</div>'+(summary?'<div class="rankSelected"><span class="cut" title="'+esc(summary)+'">'+esc(summary)+'</span><button data-reset-rank="'+k+'">清除筛选</button></div>':'');
 list=rankSelected(k,list);
 if(!list.length){
  if(summary)return '<div class="rankEmpty">'+tools+'<p>当前筛选没有可排名的记录</p></div>';
  if(!W.me.people.length&&boss())return empty('登记账号后即可开始采集',wbtn('page:people','进入账号管理','btn primary'));
  const earlier=W.filters.kind==='month'?wbtn('period:day','查看所选截止日前一天','minor'):'';
  return empty('当前范围没有可排名记录',wbtn('issues','查看缺项','minor')+earlier);
 }
 const max=list.reduce((m,x)=>Math.max(m,Math.abs(x.delta)),1);
 const info=k!==1?'':workMode>0?(workMode===2?'仅看本期发布的作品，按期末累计播放排名':'按期末累计播放排名，含往期作品'):'按本期新增播放排名，含期末前 30 天内发布的往期作品';
 const note=info?`<div class="rankRule"><b>${brief(W.report.start)} – ${brief(W.report.end)}</b> · 北京时间　${info}</div>`:'';
 const table=`<div class="rankTable${k===1?' postTable':''}" tabindex="0" aria-label="${titles[k]}，共 ${list.length} 条，可上下滚动" data-rank="${k}" data-mode="${workMode}" data-maximum="${max}" data-batch="${limit}">
 <div class="rankRow lead"><span>排名</span><span>${k===1?'作品 ↗':k===0?netHeading():'账号 ↗'}</span><span>${rankPicker(k,'platform')}</span><span>${rankPicker(k,'owner')}</span><span></span><span class="percent">${workMode>0?'累计播放':k?'新增播放':'总净涨粉'}</span><span class="percent">${['涨粉率','作品发布时间','作品数'][k]}</span><span></span></div>`+rankBatch(k,list,workMode,0,limit,max)+'</div>';
 return note+tools+table+(list.length<=5||full?'':`<div class="rankFoot"><output>1 – 5 / ${fn(list.length)}</output><button type="button" data-rank-move="-1" disabled aria-label="往上看五条">${I('down',14)}上五条</button><button type="button" data-rank-move="1" aria-label="往下看五条">下五条${I('down',14)}</button></div>`)
}
function syncRankScroll(table){
 const {rank,mode,maximum,batch}=table.dataset;
 const k=+rank,m=+mode,list=rankSelected(k,m<0?W.ranks[k]:W.playLists[m]);
 const start=table.querySelector('.rankData');
 if(!start||!list)return;
 const h=start.offsetHeight,loaded=table.childElementCount-1;
 if(loaded<list.length&&table.scrollTop+table.clientHeight>=table.scrollHeight-h*3)
  table.insertAdjacentHTML('beforeend',rankBatch(k,list,m,loaded,loaded+Number(batch),Number(maximum)));
 const foot=table.nextElementSibling;
 if(!foot?.matches('.rankFoot'))return;
 const first=Math.floor((table.scrollTop+.5)/h),end=Math.min(first+5,list.length);
 foot.querySelector('output').textContent=fn(first+1)+' – '+fn(end)+' / '+fn(list.length);
 foot.querySelector('[data-rank-move="-1"]').disabled=table.scrollTop<1;
 foot.querySelector('[data-rank-move="1"]').disabled=table.scrollTop+table.clientHeight>=table.scrollHeight-1
}
document.addEventListener('scroll',e=>{
 if(e.target.matches?.('.rankTable[data-rank]'))syncRankScroll(e.target)
},true);
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-rank-move]');
 if(!b)return;
 const table=b.closest('.rankFoot').previousElementSibling;
 table.scrollTop+=Number(b.dataset.rankMove)*5*table.querySelector('.rankData').offsetHeight;
 syncRankScroll(table)
});
function rankNavigation(k){
 const nav=W.report.navigation;
 if(!nav||W.filters.frozen)return '';
 const date=W.report.end.slice(0,10);
 return '<div class="rankNav" aria-label="切换整个看板的结算期">'+
 '<span>'+esc(date)+' 结算</span>'+
 wbtn('rankDate:'+k+':current','本期','minor',!nav.next,'回到本期')+'</div>'
}
function rankFrame(k,body){
 const nav=W.report.navigation;
 if(!nav||W.filters.frozen)return body;
 return '<div class="periodFrame">'+
 wbtn('rankDate:'+k+':previous',I('back',19),'periodSide prev',!nav.previous,'上一期 · 整个看板')+
 '<div class="rankBody">'+body+'</div>'+
 wbtn('rankDate:'+k+':next',I('chev',19),'periodSide next',!nav.next,'下一期 · 整个看板')+'</div>'
}
function rankHeader(k){
 return '<div class="sect rankHead"><h3>'+titles[k]+'</h3>'+rankNavigation(k)+'<div class="fill"></div>'+
 wbtn(k===1?'opsAll':'all:'+k,'全部排名'+I('chev',15),'minor')+'</div>'
}
function ranking(k=0){
 return rankHeader(k)+rankFrame(k,rankRows(25,k,W.ranks[k],-1))
}
async function rankDate(k,action){
 const until=W.report.navigation?.[action];
 if(!until||W.switchingRanks||W.filters.frozen)return;
 const id=['ranks','workRanks','accountPlays'][k],top=$(id).getBoundingClientRect().top;
 const prior=W.filters,old=W.report;
 W.switchingRanks=true;
 const next=W.filters={...prior,until};
 try{
  await loadBoard();
  const el=$(id);
  if(W.page!=='board'||!el||W.filters!==next)return;
  const scroller=$('page');
  let par=el.parentElement;
  while(par&&par.scrollHeight<=par.clientHeight)par=par.parentElement;
  (par||scroller).scrollTop+=el.getBoundingClientRect().top-top;
  el.querySelector('.rankTable,.rankNav button:enabled')?.focus({preventScroll:true})
 }catch(e){
  if(W.filters===next&&W.report===old){W.filters=prior;W.loading=false}
  throw e
 }finally{W.switchingRanks=false}
}
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.repeat||e.altKey||e.metaKey||e.ctrlKey||!['ArrowLeft','ArrowRight'].includes(e.key)||W.page!=='board'||document.querySelector('dialog[open]'))return;
 const section=e.target.closest?.('#page .ranks');
 if(!section||!section.querySelector('.rankNav'))return;
 e.preventDefault();
 applyAction('rankDate:'+['ranks','workRanks','accountPlays'].indexOf(section.id)+':'+(e.key==='ArrowLeft'?'previous':'next'))
});


export { rankSelected, fetchNetDays, prepared, workPeriodMark, rankRows, syncRankScroll, rankFrame, rankHeader, ranking, rankDate };
