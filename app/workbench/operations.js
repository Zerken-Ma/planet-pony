'use strict';
const editionNames={month:'月报',week:'周报',day:'日报'};
const postModes=['本期新增播放','期末累计播放','本期新作累计播放'];
function publicationTime(r){
 const t=r.published_at;
 if(!t&&r.publication_note)return '<span class="published" title="'+esc(r.publication_note)+'">'+(r.publication_inferred?'区间推定':r.flags?.includes('aged')?'已超窗口':'区间待核')+'</span>';
 if(!t||!Number.isFinite(Date.parse(t)))return '<span class="published">时间未知</span>';
 const stamp=local(t);
 return '<time class="published" datetime="'+esc(new Date(t).toISOString())+'" title="北京时间 '+esc(stamp)+'">'+stamp.slice(2,10)+'<span class="pubSlash">/</span>'+stamp.slice(11,16).replace(':','<span class="pubColon">：</span>')+'</time>';
}
function summaryCard(text,value,detail,action='',className=''){
 const body=`<span class="label">${text}</span><strong>${value}</strong><small>${esc(detail)}</small>`;
 return action?wbtn(action,body,'card tile '+className,false,text):`<section class="card tile ${className}">${body}</section>`;
}
function inventoryCards(g){
 return `<div class="kpis totals" id="inventory">${summaryCard('全库粉丝数',fn(g.fans_total),`${g.fan_coverage||0} 个账号有记录，含 ${g.prior_fans||0} 个较早快照`)}${summaryCard('全库作品数',fn(g.works_total),`截至期末按平台作品优化，${g.undated||0} 条缺发布时间`)}${summaryCard('涨粉率',pct(g.growth),`存量净涨 ÷ 可比期初粉丝 · ${g.comparable_accounts} 个账号`,'metric:1','t1')}</div>`;
}
function periodCards(g){
 return `<div class="kpis totals" id="periodTotals">${summaryCard('本期账号总量',fn(g.accounts_total),'筛选范围内的登记账号') }${summaryCard('本期播放总量',fn(g.views_total),`期末累计 · ${fn(g.view_coverage)} 条作品，含 ${fn(g.prior_plays)} 条较早快照`)}${summaryCard('本期发布作品数量',fn(g.published_total),'按平台发布时间统计，缺时间不计入')}</div>`;
}
function monthlySource(v){
 const h=v.archive;
 return h?`<section class="card editionInfo"><div><b>${esc(h.month.slice(1,5))} 年 ${esc(h.name)} · 飞书原榜</b><p>原榜保留原结算范围，与周三结算的业务月分开列示。</p></div><b>${h.rows.length} 个账号　${sign(h.total)} 人</b>${wbtn('opsArchive','查看原榜'+I('chev',14),'minor')}</section>`:'';
}
function preparePosts(){
 function stock(newOnly){
  const rows=W.report.works.filter(w=>w.stock!=null&&(!newOnly||w.new)).map(w=>({...w,observedDelta:w.delta,delta:w.stock}))
   .sort((x,y)=>y.delta-x.delta||x.account_id-y.account_id);
  rows.forEach((x,i)=>x.place=i&&rows[i-1].delta===x.delta?rows[i-1].place:i+1);return rows;
 }
 W.playLists=[W.ranks[1],stock(false),stock(true)];
 W.playMode??=0;
}
function workRanking(){
 const k=W.playMode,rows=W.playLists[k];
 return rankHeader(1)+'<div class="rankModes">'+postModes.map((n,i)=>wbtn('opsMode:'+i,n,i===k?'on':'')).join('')+'</div>'+rankFrame(1,rankRows(25,1,rows,k));
}
function opsTable(columns,rows,placeholder='本期没有此类记录'){
 return `<div class="opsScroll"><table class="opsData"><thead><tr>${columns.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(cells=>'<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')||`<tr><td class="sub" colspan="${columns.length}">${esc(placeholder)}</td></tr>`}</tbody></table></div>`;
}
function caseList(r,post,top){
 const rows=top?r.top:r.low;
 return `<div class="exampleList"><b>${top?'表现突出 · 前三':post?'播放增长靠后':'涨粉靠后'} </b>${rows.map(x=>`<div>${brand(x.platform)}<div>${post?publicLink(x.url,x.title||x.platform_post_id,'打开原作品','postName'):publicLink(x.profile_url,label(x),'打开主页','acctName')}<small>${post?'<b>'+esc(label(x))+'</b> · ':''}${esc(x.owner||'待填写')}${!post&&x.initial_followers!=null?' · 首次入账 '+fn(x.initial_followers):''}</small></div><strong>${sign(x.delta)}</strong></div>`).join('')||`<p class="sub">${!r.n?'没有可比数据':top?'本期没有正增长样本':'没有可区分的靠后样本'}</p>`}</div>`;
}
function groupBlock(g){
 if(!g)return '';
 const header=g.name?esc(g.name)+'负责的账号':'团队表现';
 if(!g.all)return `<div class="groupBlock"><h3>${header}</h3><p class="sub">${g.name?'可见登记中没有同名负责人，可修改姓名。':'暂无可见的登记账号。'}</p></div>`;
 return `<div class="groupBlock"><h3>${header} <small>${g.all} 个账号 · 发布 ${fn(g.published)} 条作品</small></h3><div class="caseGrid">${[g.accounts,g.works].map((r,j)=>`<div class="caseCard"><div class="sect"><b>${j?'作品新增播放':'账号总净涨粉'}</b><div class="fill"></div><strong>${sign(r.sum)}</strong></div><small>${fn(r.n)} ${j?'条作品可比':'个账号计入'+(r.initial_accounts?' · 新进 '+fn(r.initial_accounts)+' 个，贡献 '+sign(r.initial_growth):'')} · ${j?r.flat+' 条未增长':r.negative+' 个掉粉，'+r.flat+' 个持平'}</small>${caseList(r,j,true)}${caseList(r,j,false)}</div>`).join('')}</div></div>`;
}
function dailyTables(b){
 return `<div class="dailyTables"><h3>采集失败与缺采 <small>${b.losses.length} 个账号</small></h3>${opsTable(['账号','平台','负责人','采集结果','具体原因'],b.losses.map(x=>[publicLink(x.profile_url,label(x),'打开主页','acctName'),brand(x.platform),esc(x.owner||'待填写'),x.uncertain?'缺记录':'异常回执',esc(x.reason)]),'未检出失败或缺采记录')}<h3>账号变动 <small>只列增加和移除</small></h3>${b.since>b.start?`<p class="sub">变动留痕始于 ${esc(local(b.since))}，更早的变动无法核实。</p>`:''}${opsTable(['账号','平台','负责人','变动','时间'],b.changes.map(x=>['<b>'+esc(x.label||x.handle)+'</b>',brand(x.platform),esc(x.principal||'待填写'),esc(x.kind),esc(local(x.at))]),'暂无可核实的增减记录')}</div>`;
}
function edFindings(b,name,todo){
 const facts=(b.findings||[]).map(x=>`<b>${esc(x.label)}</b><span>${esc(x.text)}</span>`).join('');
 return `<div class="edLead">${facts}<b>${esc(name)}</b><span>${esc(todo)}</span></div>`
}
function edMovements(b){
 const rows=b.movements||[];
 if(!rows.length)return '';
 return `<details><summary><b>哪些账号的存量净涨变化最大</b><span>两期共同可比 ${fn(b.sameAccounts.n)} 个</span></summary>
 <p>剔除任一期首次入账的账号，按两期存量净涨差额的绝对值排列，最多列出 6 个。净涨减少时，账号本期仍可能在涨粉。</p>
 ${opsTable(['账号','平台','上期净涨','本期净涨','两期差额'],rows.map(x=>[publicLink(x.profile_url,x.display_name||'账号主页','打开账号主页','acctName'),brand(x.platform),sign(x.before),sign(x.after),sign(x.change)]))}
 </details>`
}
function edSide(item,side){
 if(item.phase==='original')return '';
 const back=side==='prev',date=item[side];
 return wbtn('opsView:'+item.kind+':'+(date||''),I(back?'back':'chev',19),'periodSide '+side,!date,(back?'上一期':'下一期')+editionNames[item.kind])
}
function editionHTML(item){
 const k=item.kind,b=item.body,day=item.day;
 const title=`<div class="editionTitle edControls">
 <div class="seg">${['day','week','month'].map(x=>wbtn('opsView:'+x+':',editionNames[x],x===k?'on':'')).join('')}</div>
 <div class="edDates">
 <input type="date" aria-label="选择结算日" id="edDate" value="${esc(day)}" min="2000-01-01" max="${esc(item.latest)}">
 ${wbtn('opsView:'+k+':'+item.latest,'本期','btn light',day===item.latest,'回到本期')}
 ${wbtn('opsRefresh',I('sync',16),'btn light edRefresh',false,'用当前本机数据重新核对该期')}</div></div>`;
 if(b?.metrics)return bzEdition(item,title);
 return `<section class="card edition bzEdition" id="edition-${k}">${title}<div class="periodFrame">${edSide(item,"prev")}<p>${b?'暂时无法核对最新数据，以下为原报表。':'本机暂时无法读取该期。'}</p>${edSide(item,'next')}</div>${b?bzOriginal(b):''}</section>`
}
function updateAnalysisBadge(){
 const target=document.querySelector('#nav [data-w="page:analysis"]');
 if(target)target.classList.toggle('news',!!W.briefNotice);
}
async function editionPoll(){
 if(!canTD()||W.exiting||W.reloading||W.editionBusy||!W.me.configured)return;
 W.editionBusy=true;
 try{
  const uid=W.me.user.id,x=await workAPI('brief');
  if(W.me?.user?.id!==uid||W.exiting||!x.configured)return;
  const ready=x.editions.filter(z=>z.phase!=='running');
  if(ready.length<x.editions.length){clearTimeout(W.edNoticeTimer);W.edNoticeTimer=setTimeout(editionPoll,3500);return}
  const changed=W.noticeDate!==x.date;
  W.briefNotice=x.unread;W.noticeDate=x.date;updateAnalysisBadge();
  if(changed&&x.unread){
   if(W.page==='analysis'&&!W.edLoading&&W.editions?.[W.edKind]?.day===W.editions?.[W.edKind]?.latest)await openEditions({kind:W.edKind});
   else flash('每日分析 · '+x.due.map(k=>editionNames[k]).join('、')+'已更新');
  }
 }catch{}finally{W.editionBusy=false}
}
async function openEditions(data={}){
 const v=W.version,n=W.edTicket=(W.edTicket||0)+1;
 clearTimeout(W.edTimer);W.edLoading=n;
 const old=W.editions?.[W.edKind];
 if(!data.action){W.editions={};W.edKind='day'}
 const params=data.action==='profile'&&old?{kind:old.kind,until:old.day}:{};
 try{
  const x=await workAPI('brief',{action:'read',...params,...data});
  if(!nowPage('analysis',v)||n!==W.edTicket)return;
  W.briefNotice=false;W.edInfo=x;updateAnalysisBadge();
  const header=panelTitle('每日分析','北京时间 08:00 结算 · 11:00 推送',wbtn('opsName',x.name?esc(x.name)+' · '+x.matched+' 个账号':'关联负责人','btn light'));
  $('page').innerHTML=header+'<div id="editions" aria-live="polite"></div>';
  const item=x.editions[0];W.edKind=item.kind;W.editions={[item.kind]:item};renderEditions()
 }finally{if(n===W.edTicket)W.edLoading=0}
}
function renderEditions(){
 const host=$('editions'),item=W.editions?.[W.edKind];
 if(!host||W.page!=='analysis'||!item)return;
 host.innerHTML=editionHTML(item);
 const input=$('edDate');if(input)input.onchange=()=>{
   if(!input.value||!input.validity.valid){input.value=item.day;return}
   viewEdition(item.kind,input.value).catch(e=>flash(e.message))
 }
}
async function viewEdition(kind,until){
 if(!editionNames[kind])return;
 const v=W.version,n=W.edTicket=(W.edTicket||0)+1;
 W.edLoading=n;$('editions')?.setAttribute('aria-busy','true');
 try{
   const res=await workAPI('brief',{action:'view',kind,until});
   if(!nowPage('analysis',v)||n!==W.edTicket)return;
   W.edKind=kind;W.editions[kind]=res.editions[0];renderEditions();$('page').scrollTop=0
 }catch(e){
   if(n===W.edTicket&&nowPage('analysis',v)){if($('edDate'))$('edDate').value=W.editions[W.edKind].day;throw e}
 }finally{
   if(n===W.edTicket){W.edLoading=0;$('editions')?.removeAttribute('aria-busy')}
 }
}
document.addEventListener('keydown',e=>{
 if(W.page!=='analysis'||e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||e.repeat||W.edLoading||
   !['ArrowLeft','ArrowRight'].includes(e.key)||document.querySelector('dialog[open]')||
   e.target?.closest?.('input,textarea,select,[contenteditable],#assistant,#nav,video,[role="slider"]'))return;
 const item=W.editions?.[W.edKind],day=e.key==='ArrowLeft'?item?.prev:item?.next;
 if(!day)return;
 e.preventDefault();viewEdition(item.kind,day).catch(e=>flash(e.message))
});
async function collectionStatus(){
 const v=W.version,info=await workAPI('keywords');
 if(!nowPage('capture',v))return;
 const counts=platforms.map(p=>{
  const group=info.groups.find(x=>x.code===p);
  return [brand(p),fn(W.me.people.filter(x=>!x.archived&&x.platform===p).length),
   esc(group?keywordTime(group.collected)||'未记录':'—'),esc(group?.asOf||'暂无有效榜单')]
 });
 $('page').innerHTML=panelTitle('数据采集','仅显示本机可见的账号和采集结果',wbtn('page:capture',I('sync')+' 刷新'))+
 `<section class="card edition"><h3>四平台采集</h3><p>采集任务由本机所有者设置和启动。尚无数据时，请联系所有者核对采集配置。</p>${opsTable(['平台','可见账号','热词采集时间（北京时间）','热词来源时间'],counts)}${wbtn('page:board','返回看板','btn primary')}</section>`;
 $('page').insertAdjacentHTML('beforeend',officialPanel());
 void showOfficial();
}
async function opsAction(k,a,b){
 if(k==='opsYT')return showOfficial(+a,b==='1');
 if(k==='opsMode'){W.playMode=+a;$('workRanks').innerHTML=workRanking();return}
 if(k==='opsAll'){
  const rows=W.playLists[W.playMode];return bizFull('作品播放榜 · '+postModes[W.playMode],rows,1,W.playMode)
 }
 if(k==='opsWork'){
  const row=W.playLists[W.playMode][+a];
  return evidence(W.playMode?{...row,delta:row.observedDelta,ranking:postModes[W.playMode]}:row,ui.dialog==='full'?'opsAll':'')
 }
 if(k==='opsArchive'){
  const h=W.report.archive;
  return popup('full','飞书原榜 · '+h.name,`<p>${h.rows.length} 个可核实账号，净涨 ${sign(h.total)} 人。按原表期次 ${esc(h.month)} 显示，不与业务月相加。</p>`+opsTable(['排名','账号','平台','负责人','净涨粉'],h.rows.map((r,i)=>[fn(i+1),publicLink(r.profile_url,label(r),'打开主页','acctName'),brand(r.platform),esc(r.owner||'待填写'),sign(r.delta)])))
 }
 if(k==='opsView')return viewEdition(a,b);
 if(k==='opsOriginal'){
   const old=W.editions?.[a]?.original;if(old)return popup('full','原报表 · '+editionNames[a],bzOriginal(old));return
 }
 if(k==='opsRefresh')return viewEdition(W.edKind,W.editions?.[W.edKind]?.day);
 if(k==='opsName')return popup('name','关联我的账号',`<label>负责人姓名<input id="principalName" maxlength="50" value="${esc(W.edInfo?.name||'')}" placeholder="与账号登记中的负责人一致"></label><p class="sub">仅匹配当前有权访问的账号。留空可恢复仅查看团队。保存后会更新本期分析。</p><div class="bar">${wbtn('opsSave','保存姓名','btn primary')}</div>`);
 if(k==='opsSave'){const name=$('principalName').value.trim();closePanel();return openEditions({action:'profile',name})}
}
setInterval(editionPoll,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void editionPoll()});

// Single channel view. Google data never enters the cross-platform KPI cards.
function officialPanel(){
 return W.me?.summaryOnly?'':'<section class="card section" id="ytOfficial" aria-label="YouTube 官方数据"><div class="bar"><h3>YouTube 官方数据</h3><span class="sub">正在读取频道…</span></div></section>';
}
async function showOfficial(aid=0,previous=false,page=0){
 const host=$('ytOfficial');
 if(!host)return;
 const seq=W.ytSeq=(W.ytSeq||0)+1;
 try{
 const r=await workAPI('youtubePublic',{aid:+aid,previous});
 if(seq!==W.ytSeq||host!==$('ytOfficial'))return;
 const channels=r.channels.slice().sort((a,b)=>a.name.localeCompare(b.name,'zh'));
 aid=r.selected||aid;
 const active=channels.find(x=>x.aid===+aid);
 if(active)W.ytSelected=active.aid;else W.ytSelected=0;
 const opts=[...channels.map(x=>[x.aid,x.name+' · '+x.handle+(x.paused?' · 暂停':!x.watched?' · 待启用':!x.at?' · 待采集':x.state==='partial'?' · 待核':'')])];
 const usage=r.usage?('<small class="sub">'+esc(r.usage.day)+' 太平洋时间 · 本机已发 '+fn(r.usage.requests)+' 次常规请求 · '+fn(r.usage.search)+' 次搜索'+(r.usage.exhausted?' · 项目配额已用尽':'')+'</small>'):'';
 host.innerHTML='<div class="bar" style="flex-wrap:wrap"><h3>'+brand('youtube')+' 官方数据</h3>'+usage+'<div class="fill"></div><select aria-label="选择 YouTube 频道" style="max-width:min(360px,100%)" id="ytChannel">'+options(opts,aid)+'</select></div>'+
 '<p class="sub">仅展示该频道公开数据，独立于团队合计。订阅数向下保留三位有效数字，隐藏或缺失显示为 —。时间为北京时间。</p>';
 $('ytChannel').onchange=e=>showOfficial(+e.target.value);
 const gaps=channels.filter(v=>v.state==='partial'||(!v.at&&!v.paused&&v.watched));
 if(gaps.length)host.insertAdjacentHTML('beforeend','<div class="bar" style="flex-wrap:wrap"><small class="sub">待核频道</small>'+gaps.map(v=>wbtn('opsYT:'+v.aid+':0',esc(v.name)+(v.at?' · 数据不齐':' · 未取得'),'minor')).join('')+'</div>');
 if(!active){host.insertAdjacentHTML('beforeend','<p class="sub">暂无可用的官方频道记录。</p>');return}
 const x=r.detail;
 host.insertAdjacentHTML('beforeend','<div class="bar"><strong>'+esc(active.name)+'</strong><div class="fill"></div>'+wbtn('opsYT:'+aid+':1','上次记录','btn light',previous)+wbtn('opsYT:'+aid+':0','最近记录','btn light',!previous)+'</div>');
 if(!x){host.insertAdjacentHTML('beforeend','<p class="sub">'+(previous?'暂无上次记录':'尚未收到该频道的官方数据')+'</p>');return}
 const n=x.items.length,start=Math.min(Math.max(page*10,0),Math.max(0,Math.floor((n-1)/10)*10));
 if(x.via_id)host.insertAdjacentHTML('beforeend','<p class="sub">原用户名已无法查询，已按历史频道 ID 核实。当前用户名 '+esc(x.alias||'待核')+'</p>');
 const rows=x.items.slice(start,start+10).map(v=>[publicLink('https://www.youtube.com/watch?v='+v.platform_post_id,v.title||v.platform_post_id,'打开 YouTube 视频','acctName'),v.published_at?esc(local(v.published_at)):'—',fn(v.views),fn(v.likes),fn(v.comments_count)]);
 host.insertAdjacentHTML('beforeend','<p class="bar">'+badgeText(x.state)+'<b>公开订阅 '+fn(x.followers)+'</b><b>已取作品 '+fn(n)+' / '+fn(x.expected)+'</b><small class="sub">采集于 '+esc(local(x.at))+'</small></p>'+(x.reason?'<p class="warn">'+esc(x.reason)+'</p>':'')+opsTable(['作品','公开发布时间','播放','点赞','评论'],rows,'未取得公开视频')+
 (n>10?'<div class="bar" style="justify-content:center">'+wbtn('opsYTP:'+start+':-1','上一页','btn light',!start)+'<small>'+(start+1)+' – '+Math.min(start+10,n)+' / '+n+'</small>'+wbtn('opsYTP:'+start+':1','下一页','btn light',start+10>=n)+'</div>':''));
 host.querySelectorAll('[data-w^="opsYTP:"]').forEach(btn=>{btn.removeAttribute('data-w');btn.onclick=()=>showOfficial(aid,previous,start/10+(btn.textContent==='下一页'?1:-1))});
 }catch{if(host===$('ytOfficial')&&seq===W.ytSeq)host.textContent='YouTube 官方数据暂时无法读取，请刷新。'}
}
