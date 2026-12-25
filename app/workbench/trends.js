'use strict';
const chartFields=['总净涨粉','涨粉率','新增播放'];
const chartUnits=['人','%','次'];
function pointValue(r,k){
 const v=r[fields[k]];
 return v==null?'不可比':k===1?pct(v):k===0?sign(v)+' 人':fn(v)+' 次'
}
function axis(v,k){
 const x=Math.abs(v),short=(n,t)=>Number(n.toFixed(2))+t;
 if(k===1)return short(v*100,'%');
 return x>=1e8?short(v/1e8,'亿'):x>=1e4?short(v/1e4,'万'):fn(Math.round(v));
}
// Keep the settled report fixed while moving both series over the same dates.
function browseFilter(f){
 // Fetch once for panning. The selected span only changes the visible window.
 return !f.frozen&&['day','week','month'].includes(f.kind)&&f.span!=='inside'?{...f,span:'all'}:f
}
let trendEnd=0,trendSize=0,trendLimit=0;
function resetTrend(rows, filter){
 W.trend=rows;
 trendEnd=rows.length;
 trendLimit=filter.frozen?0:Number(filter.span)||0;
}
function trendBounds(){
 const count=W.trend.length;
 trendSize=Math.min(count,trendLimit||count);
 trendEnd=Math.min(count,Math.max(trendSize,trendEnd));
 return [trendEnd-trendSize,trendEnd]
}
function trendPreset(){
 const kind=W.trend[0]?.kind||W.filters.kind;
 return {size:kind==='month'?6:8,unit:({day:'天',week:'周',month:'个月'})[kind]||'期'}
}
function trendScope(size,end=W.trend.length){
 trendLimit=size;
 const select=$('trendRange');
 if(select&&W.filters.span!=='inside'){
  W.filters.span=size?String(size):'all';
  select.value=W.filters.span
 }
 showTrend(end,true)
}
function stepTrend(amount){
 if(trendSize===W.trend.length)return trendScope(trendPreset().size,amount<0?trendEnd+amount:trendEnd);
 showTrend(trendEnd+amount)
}
function trendView(k){
 const [start,end]=trendBounds();
 const rows=W.trend.slice(start,end);
 const valid=rows.filter(r=>Number.isFinite(r[fields[k]])).length;
 const label=W.filters.kind==='latest'?'按采集批次':bizPeriodLabel();
 return '<div class="plotSub"><span>'+label+' · '+chartUnits[k]+'</span><span class="curveCoverage">'+(W.loading?'':valid+' / '+rows.length+' 期有效')+'</span></div>'+trendSVG(k,false,start,end)
}
function scrubber(k){
 const total=W.trend.length;
 if(W.loading||!total)return '';
 const points=W.trend.map(r=>r[fields[k]]);
 const valid=points.filter(Number.isFinite),min=Math.min(0,...valid),max=Math.max(0,...valid);
 const y=v=>21-18*(v-min)/(max-min||1),x=i=>(i+.5)*100/total;
 const marks=points.map((v,i)=>{
  if(!Number.isFinite(v))return '';
  if(!k)return '<rect x="'+(i+.18)*100/total+'" width="'+64/total+'" rx=".45" y="'+Math.min(y(v),y(0))+'" height="'+Math.max(1,Math.abs(y(v)-y(0)))+'"/>';
  if(!Number.isFinite(points[i-1]))return '<rect x="'+x(i)+'" width=".65" y="'+y(v)+'" height="1.5"/>';
  return '<path d="M'+x(i-1)+' '+y(points[i-1])+' L'+x(i)+' '+y(v)+'" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/>'
 }).join('');
 return `<div class="pastTrack metric${k}">
 <button type="button" data-shift="-1" aria-label="较早一期">${I('back',14)}</button>
 <div class="microRange" title="点击或拖动看往期，也可按住 Shift 滚动，两图同步">
 <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">${marks}</svg>
 <i class="microWindow"></i>
 <input type="range" step="1" aria-label="${chartFields[k]}趋势，左右拖动查看往期"></div>
 <button type="button" data-shift="1" aria-label="较晚一期">${I('chev',14)}</button>
 <output></output><button type="button" data-shift="0" title="回到最新一期">最新</button><button type="button" data-zoom></button></div>`
}
// Retain the keyboard behavior of the native range. Dragging inside the selection
// preserves where the pointer grabbed it, so the dates never jump on pointerdown.
document.addEventListener('pointerdown',e=>{
 const slider=e.target.closest('.microRange input');
 if(!slider||slider.disabled||e.button!==0||!e.isPrimary)return;
 e.preventDefault();
 slider.focus({preventScroll:true});
 const rect=slider.getBoundingClientRect(),total=W.trend.length;
 const pos=x=>(x-rect.left)/rect.width*total;
 if(trendSize===total)trendScope(trendPreset().size,Math.round(pos(e.clientX)+trendPreset().size/2));
 const x=pos(e.clientX),shift=x>=trendEnd-trendSize&&x<=trendEnd?trendEnd-x:trendSize/2;
 const move=ev=>{if(ev.pointerId===e.pointerId)showTrend(Math.round(pos(ev.clientX)+shift))};
 slider.setPointerCapture(e.pointerId);
 slider.addEventListener('pointermove',move);
 slider.addEventListener('lostpointercapture',()=>slider.removeEventListener('pointermove',move),{once:true});
 move(e)
});
function syncTracks(){
 const total=W.trend.length;
 for(const bar of document.querySelectorAll('.pastTrack')){
  const el=bar.querySelector('input'),msg=bar.querySelector('output');
  const win=bar.querySelector('.microWindow');
  win.style.width=(100*trendSize/total)+'%';win.style.left=(100*(trendEnd-trendSize)/total)+'%';
  const all=trendSize===total,preset=trendPreset();
  const quick=bar.querySelector('[data-zoom]'),latest=bar.querySelector('[data-shift="0"]');
  quick.textContent=all?'近 '+preset.size+' '+preset.unit:'全部';
  quick.title=all?'放大最近几期':'恢复全部趋势';
  quick.hidden=all&&total<=preset.size;
  latest.hidden=all;latest.disabled=trendEnd>=total;
  el.min=all?Math.min(total,preset.size):trendSize;el.max=total;el.value=trendEnd;el.disabled=+el.min>=total;
  bar.querySelector('[data-shift="-1"]').disabled=trendEnd<=+el.min;
  bar.querySelector('[data-shift="1"]').disabled=trendEnd>=total;
  const day=r=>r.ref?'#'+r.ref:r.day.slice(5).replace('-','/');
  const a=W.trend[trendEnd-trendSize],b=W.trend[trendEnd-1];
  if(!a||!b)continue;
  msg.textContent=day(a)+' – '+day(b);
  msg.title=a.day+' 至 '+b.day;
  el.setAttribute('aria-valuetext',msg.title)
 }
}
function showTrend(end,force=false){
 if(!$('curve')||!W.trend.length)return;
 const was=trendSize,old=trendEnd;
 trendEnd=end;trendBounds();
 if(!force&&trendEnd===old&&was===trendSize)return;
 for(const pane of document.querySelectorAll('.trendWindow')){
  const k=Number(pane.dataset.metric);
  pane.innerHTML=pane.closest('.detailPlot')?trendSVG(k,true,...trendBounds()):trendView(k)
 }
 document.querySelectorAll('.trendTip').forEach(el=>el.remove());
 syncTracks()
}
document.addEventListener('input',e=>{
 if(e.target.matches('.pastTrack input'))stepTrend(+e.target.value-trendEnd)
});
document.addEventListener('click',e=>{
 const b=e.target.closest('.pastTrack button');
 if(!b)return;
 if(b.hasAttribute('data-zoom'))return trendScope(trendSize===W.trend.length?trendPreset().size:0);
 if(+b.dataset.shift)stepTrend(+b.dataset.shift);
 else showTrend(W.trend.length)
});
// Preserve vertical dashboard scrolling. A horizontal wheel or Shift+wheel
// moves both plots, even when the pointer is on the expanded chart.
let wheelDelta=0,wheelAt=0;
document.addEventListener('wheel',e=>{
 if(e.ctrlKey||!e.target.closest('.trendWindow,.pastTrack'))return;
 const delta=e.shiftKey&&!e.deltaX?e.deltaY:Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:0;
 if(!delta||W.trend.length<=trendPreset().size&&trendSize===W.trend.length)return;
 e.preventDefault();
 if(e.timeStamp-wheelAt>180||wheelDelta*delta<0)wheelDelta=0;
 wheelAt=e.timeStamp;wheelDelta+=delta*(e.deltaMode?32:1);
 if(Math.abs(wheelDelta)>=24){stepTrend(Math.sign(wheelDelta));wheelDelta=0}
},{passive:false});
const trendResize=new ResizeObserver(()=>showTrend(trendEnd,true));
function trendChartWidth(expanded){
 const graph=expanded?document.querySelector('.detailPlot'):$('curve');
 if(!graph||!graph.clientWidth)return 280;
 const css=getComputedStyle(graph);
 return Math.max(80,graph.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-60)
}
// Keep every observation. Only the text density changes with available space.
function trendLabels(values,width,k,acrossYears){
 const n=values.length,at=i=>(i+.5)*width/n;
 const slots=new Map(),ticks=new Set(),text=v=>k===1?pct(v):fn(v);
 const dense=width/n<31;
 const reserve=i=>{
   if(!Number.isFinite(values[i]))return;
   const half=Math.ceil(text(values[i]).length*3.6+3);
   if(2*half>=width)return;
   const center=Math.min(width+12-half,Math.max(half-2,at(i)));
   for(const v of slots.values())if(Math.abs(center-v.center)<v.half+half+3)return;
   slots.set(i,{center,half,shift:center-at(i)})
 };
 const indices=values.map((_,i)=>i).filter(i=>Number.isFinite(values[i]));
 if(indices.length){
  reserve(indices.reduce((a,b)=>values[a]>values[b]?a:b));
  const low=indices.reduce((a,b)=>values[a]<values[b]?a:b);
  if(!dense||values[low]<0)reserve(low);
  reserve(indices.at(-1));
  if(!dense)for(let i=0;i<n;i++)reserve(i)
 }
 const step=acrossYears?60:38;
 const center=i=>Math.min(width-(acrossYears?19:10),Math.max(acrossYears?22:13,at(i)));
 ticks.add(n-1);
 if(center(n-1)-center(0)>=step){
  ticks.add(0);
  const count=width/n>=step?n-1:Math.floor((center(n-1)-center(0))/(step+width/n));
  let prev=0;
  for(let j=1;j<count;j++){
   const i=Math.round(j*(n-1)/count);
   if(center(i)-center(prev)<step||center(n-1)-center(i)<step)continue;
   ticks.add(i);prev=i
  }
 }
 return {ticks,slots,text}
}
function trendSVG(k,expanded=false,from=0,to=W.trend.length){
 const values=W.trend.slice(from,to).map(r=>r[fields[k]]),numbers=values.filter(Number.isFinite),n=values.length;
 if(!numbers.length)return `<div class="noSeries">${W.loading?'正在加载记录…':W.filters.kind==='latest'?'暂无可比的两次采集':`暂无可比的${chartFields[k]}记录`}<small>${W.loading?'':W.filters.kind==='latest'?'在「数据采集」查看各批次':'缺采不按 0 计算'}</small></div>`;
 const min=Math.min(0,...numbers),max=Math.max(0,...numbers);
 const unit=k===1?.0001:1;
 const raw=Math.max((max-min)/3,unit),p=10**Math.floor(Math.log10(raw)),step=[1,1.5,2,2.5,3,4,5,6,8,10].map(x=>x*p).find(x=>x+1e-11>=raw&&(k===1||x%1===0))||10*p;
 const top=max===0&&min<0?0:Math.max(max?step:0,step*Math.ceil(max/step)),bottom=step*Math.floor(min/step);
 const high=top===bottom?step:top;
 const x=i=>((i+.5)*100/n),y=v=>(high-v)/(high-bottom)*100,base=y(0);
 const axisTicks=Array.from(new Set([high,bottom,...Array.from({length:Math.ceil((high-bottom)/step)},(_,i)=>bottom+i*step).filter(z=>z>bottom&&z<high-step*.01)])).sort((a,b)=>b-a);
 const rows=axisTicks.map(v=>`<div class="gridLine${Math.abs(v)<1e-10?' baseline':''}" style="top:${y(v)}%"><span>${axis(v,k)}</span></div>`).join('');
 const acrossYears=W.trend[from].day.slice(0,4)!==W.trend[to-1].day.slice(0,4);
 const width=trendChartWidth(expanded),{ticks,slots,text}=trendLabels(values,width,k,acrossYears);
 const marks=values.map((v,i)=>{
    const r=W.trend[i+from],t=r.ref?'#'+r.ref:r.day.slice(acrossYears?2:5).replaceAll('-','/');
    const tick=ticks.has(i)?`<span class="dateLabel" style="left:clamp(${acrossYears?22:13}px,${x(i)}%,calc(100% - ${acrossYears?19:10}px))">${esc(t)}</span>`:'';
    const label=[r.day,...(k===1?[0,1,2]:[0,2]).map(a=>chartFields[a]+' '+pointValue(r,a))].join('，');
    const button=`<button data-w="point:${i+from}:${k}" data-pos="${i+from}" aria-label="${esc(label)}" class="dayHit" style="left:${100*i/n}%;width:${100/n}%"></button>`;
    if(!Number.isFinite(v))return tick+button;
    const slot=slots.get(i),showDot=slot||width/n>=12||!Number.isFinite(values[i-1])||!Number.isFinite(values[i+1]);
    const shape=k===0?`<i class="dailyBar ${v<0?'minus':''} ${v===0?'flat':''}" style="left:${x(i)}%;top:${Math.min(base,y(v))}%;height:${Math.abs(y(v)-base)}%;width:${(width/n>20?40:62)/n}%"></i>`:
      showDot?`<i class="dailyDot" style="left:${x(i)}%;top:${y(v)}%"></i>`:'';
    if(!slot)return tick+button+shape;
    const below=k===0?v<0:(y(v)<78&&v<values[i-1]&&v<values[i+1]);
    const value='<b aria-hidden="true" class="pointLabel '+(below?'under':'over')+'" style="left:calc('+x(i)+'% + '+slot.shift.toFixed(2)+'px);top:'+y(v)+'%">'+text(v)+'</b>';
    return tick+button+shape+value;
 }).join('');
 const segments=[];
 if(k!==0)for(let i=0;i<n;i++){
   if(values[i]==null)continue;
   const start=i;let line=`M ${x(i)} ${y(values[i])}`;
   while(i+1<n&&values[i+1]!=null){i++;line+=` L ${x(i)} ${y(values[i])}`}
   if(i===start){
    segments.push(`<path d="M${x(i)} ${base}V${y(values[i])}" stroke="currentColor" stroke-opacity=".36" stroke-width="2" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>`);
   }else{
    segments.push(`<path fill="url(#shade${k}${+expanded})" d="${line} L ${x(i)} ${base} L ${x(start)} ${base} Z"/><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" vector-effect="non-scaling-stroke" d="${line}"/>`);
   }
 }
 const path=segments.length?`<svg aria-hidden="true" class="lineChart" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="shade${k}${+expanded}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".20"/><stop offset="1" stop-color="currentColor" stop-opacity=".025"/></linearGradient></defs>${segments.join('')}</svg>`:'';
 return `<div class="plot plot${k}" role="group" aria-label="${chartFields[k]}趋势，单位${chartUnits[k]}">${rows}${path}${marks}</div>`;
}
function trendPanel(k){
 return `<div class="sect"><i class="curveIcon">${I(k?"trend":"chart",17)}</i><h3>${chartFields[k]}趋势</h3><div class="fill"></div>${wbtn('metric:'+k,I('expand',15),'minor',W.loading,`放大${chartFields[k]}趋势`)}</div>`+
 `<div class="trendWindow" data-metric="${k}">${trendView(k)}</div>`+scrubber(k);
}
function chartDetails(k,highlight=-1){
 if(!W.report)return;
 const latest=W.report.kind==='latest';
 const head=latest?'采集批次':'日期';
 const list=W.trend.map((r,i)=>`<tr${highlight===i?' class="focusRow"':''}><td>${latest?esc(r.day):wbtn('reviewDay:'+i,esc(r.day)+' ›','minor')}</td>${latest?'':'<td>'+esc(r.clock)+(r.observed_accounts?' · 实采还原':r.approx_accounts||r.approx_posts?' · 非准点':'')+'</td>'}${[0,1,2].map(j=>`<td${k===j?' class="focusMetric"':''}>${pointValue(r,j)}${j===0&&r.initial_accounts?'<small>含新进 '+sign(r.initial_growth)+'</small>':''}</td>`).join('')}</tr>`).reverse().join('');
 popup('trends',chartFields[k]+'趋势',`<div class="detailPlot"><div class="trendWindow" data-metric="${k}">${trendSVG(k,true,...trendBounds())}</div>${scrubber(k)}</div>`+
 `<div class="sub">${latest?'与上一次实采比较，补采只计入所属批次。':'总净涨粉含新进账号贡献，涨粉率只看两端可比账号。点日期查看对应档期的榜单。按原流程 08:00 或 09:30 结算，非准点表示含当日其他时段实采。早期无完整结算时按两天实采还原。缺采、异常归零及冲突不补零。'}</div>`+
 (list?`<div class="detailTable"><table><thead><tr><th>${head}</th>${latest?'':'<th>结算时点</th>'}<th>总净涨粉</th><th>涨粉率</th><th>新增播放</th></tr></thead><tbody>${list}</tbody></table></div>`:''));
 showTrend(trendEnd,true);
 $('panel').querySelector('.focusRow')?.scrollIntoView({block:'nearest'});
}
function traceDay(e){
 const hit=e.target.closest('.dayHit'),area=e.target.closest('.visuals,.detailPlot');
 if(!area)return;
 area.querySelectorAll('.traceOn').forEach(x=>x.classList.remove('traceOn'));
 let pop=area.querySelector('.trendTip');
 if(!hit||e.type==='focusout'||e.type==='pointerout'){pop?.remove();return}
 const i=Number(hit.dataset.pos),r=W.trend[i];if(!r)return;
 area.querySelectorAll(`[data-pos="${i}"]`).forEach(x=>x.classList.add('traceOn'));
 if(!pop){pop=document.createElement('div');pop.className='trendTip';area.appendChild(pop)}
 pop.innerHTML=`<strong>${esc(r.day)} ${esc(r.clock||'')}</strong>`+(area.querySelector('.plot1')?[0,1,2]:[0,2]).map(k=>`<div><i class="p${k}"></i>${chartFields[k]}<b>${pointValue(r,k)}</b></div>`).join('')+(r.initial_accounts?'<small>'+esc(bzFanBreakdown(r))+'</small>':'');
 const a=area.getBoundingClientRect(),rect=hit.getBoundingClientRect(),right=rect.right+10-a.left;
 pop.style.top=Math.max(0,rect.top-a.top-8)+'px';
 pop.style.left=Math.max(0,right+pop.offsetWidth<a.width?right:rect.left-a.left-pop.offsetWidth-10)+'px';
}
for(const n of ['pointerover','pointerout','focusin','focusout'])document.addEventListener(n,traceDay);

export { chartFields, browseFilter, resetTrend, trendScope, syncTracks, trendResize, trendPanel, chartDetails };
