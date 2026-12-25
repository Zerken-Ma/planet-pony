function publicLink(url,text,tip,css=''){
 const label=esc(text||'—');
 return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="outside ${css}" title="${esc(tip+' · '+text)}" aria-label="${esc(tip+' '+text)}"><span class="cut">${label}</span><span aria-hidden="true">↗</span></a>`:`<span class="cut ${css}" title="${label}">${label}</span>`
}
function ledgerField(r,k){
 const v=r.fields[k];
 if(v==null||v==='')return '—';
 if(['账号','账号名称','账号（平台）','昵称','主页','主页链接'].includes(k))return publicLink(r.profile,v,'打开账号主页','acctName');
 if(['链接','标题','作品ID'].includes(k)&&r.video)return publicLink(r.video,v,'打开作品');
 return esc(typeof v==='number'?fn(v):v)
}
async function ledgerView(page=0,reset=false){
 const args=reset?{page}:{page,name:$('ledgerSource')?.value,term:$('ledgerQ')?.value||'',day:$('ledgerDay')?.value||''};
 if(!boss())return;
 const n=W.seqLedger=(W.seqLedger||0)+1,ver=W.version;
 const d=await workAPI('ledger',args);
 if(n!==W.seqLedger||W.version!==ver||(!reset&&(!$('panel').open||ui.dialog!=='ledger')))return;
 W.library=d;
 const meta=d.info.calendar;
 const front=['实采时间','账号名称','账号','平台','负责人','标题','播放','粉丝','作品ID','发起时间','账号数','成功数','部分成功数','失败数','原文','原表增量','链接','昵称','发布时间','日增粉期次','昨日新增粉丝','11月新增粉丝','12月新增粉丝'];
 const keys=[...new Set(d.rows.flatMap(r=>Object.keys(r.fields)))];
 const fields=[...front.filter(k=>keys.includes(k)),...keys.filter(k=>!front.includes(k))].slice(0,7);
 popup('ledger','历史库',`<section class="ledgerBox"><div class="sub">${meta?`${d.info.live?'本机采集库 · ':''}${meta[0]} 至 ${meta[1]} · ${meta[2]} 个采集日　|　飞书导入 ${esc(local(d.info.feishu_at))}`:d.info.fresh?'飞书只读快照 · '+esc(local(d.info.feishu_at)):'原工作流记录'}<br>这里保留全部原始数据，包括未登记、归档和未通过核验的记录。看板只计入已登记账号的可比数据。</div>
 <div class="ledgerSearch"><select id="ledgerSource" aria-label="历史表">${options(d.tables.map(t=>[t,t]),d.name)}</select>
 <input type="search" id="ledgerQ" aria-label="搜索历史库" placeholder="搜索账号、作品或关键词" value="${esc(args.term||'')}">
 ${d.calendar?`<input id="ledgerDay" aria-label="按原记录日期筛选" type="date" value="${esc(args.day||'')}">`:''}${wbtn('queryLedger','查询','btn primary')}${wbtn('resetLedger','清空','minor')}</div>
 <div class="bar ledgerPaging"><strong>${fn(d.total)} 条</strong><div class="fill"></div>${wbtn('ledgerPage:'+(page-1),'上一页','minor',page<=0)} <span>${page+1} / ${Math.max(1,Math.ceil(d.total/50))}</span> ${wbtn('ledgerPage:'+(page+1),'下一页','minor',(page+1)*50>=d.total)}</div>
 ${d.total?table(['查看',...fields],d.rows.map((r,j)=>[wbtn('ledgerRow:'+j,'详情','minor'),...fields.map(k=>`<div class="cut" title="${esc(r.fields[k]??'')}">${ledgerField(r,k)}</div>`)]),'ledgerTable'):empty('此条件下没有历史记录')}
 <div id="ledgerDetail" hidden></div></section>`);
 $('ledgerSource').onchange=()=>{if($('ledgerDay'))$('ledgerDay').value='';$('ledgerQ').value='';applyAction('queryLedger')};
 $('ledgerQ').onkeydown=e=>{if(e.key==='Enter')applyAction('queryLedger')};
}
function ledgerDetail(i){
 const r=W.library.rows[i],el=$('ledgerDetail');
 if(!r){el.hidden=true;document.querySelector('.ledgerTable').hidden=false;return}
 el.innerHTML=`<div class="bar"><b>原始记录</b><div class="fill"></div>${wbtn('ledgerRow:-1','返回列表','minor')}</div>`+Object.keys(r.fields).map(k=>`<div class="kv"><span>${esc(k)}</span><b>${ledgerField(r,k)}</b></div>`).join('');
 el.hidden=false;document.querySelector('.ledgerTable').hidden=true;el.scrollIntoView({block:'nearest'})
}


export { publicLink, ledgerView, ledgerDetail };
