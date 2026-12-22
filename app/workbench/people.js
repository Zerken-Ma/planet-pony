function usagePending(p){return p.usage_state==='queued'||p.usage_state==='sent'}
function usageNote(p){
 if(usagePending(p))return (p.usage_target?'暂停':'恢复')+'待同步';
 if(['failed','rejected','conflict'].includes(p.usage_state))return '未生效，请刷新后重试';
 return p.paused?'保留历史 · 已停止采集':p.issue||'';
}
function personActions(x){
 if(!x.id)return boss()?wbtn('profile:'+x.reg_id,'补全','minor'):'';
 const detail=wbtn('profile:'+x.reg_id,'资料','minor');
 if(x.profile_only)return detail;
 const title=x.label||x.handle;
 const label=x.paused?'恢复使用':'暂停使用';
 const pause=x.archived||W.me.user.role==='reader'?'':wbtn('usage:'+x.id,usagePending(x)?'待同步':label,'minor usageBtn'+(x.paused?' resumeBtn':''),!x.can_pause||usagePending(x),!x.can_pause?'请先同步支持暂停的团队版本':label+'「'+title+'」 · '+(x.paused?'从下一轮继续采集':'停止后续采集，账号和历史保留'));
 const scope=W.me.collector?'团队登记':'仅本机，团队采集不变';
 const archive=!boss()?'':x.archived&&x.source_archived?'<small>由采集机恢复</small>':wbtn((x.archived?'recoverOne:':'archiveOne:')+x.id,x.archived?'移回列表':'归档','minor archiveOne'+(x.archived?' recoverOne':''),usagePending(x),scope+' · 保留历史记录');
 return '<div class="personActions">'+detail+pause+archive+'</div>';
}
function refreshPeopleRows(){
 if(W.page!=='people'||!$('personQuery'))return;
 const scroll=$('peopleRows').querySelector('.sheetTable');
 const top=scroll?.scrollTop||0,left=scroll?.scrollLeft||0;
 peopleRows(W.personPage);
 $('peopleRows').querySelector('.sheetTable')?.scrollTo(left,top);
}
async function changeUsage(id){
 const x=W.me.people.find(p=>p.id===id);
 if(!x?.can_pause||usagePending(x)||W.changingPerson)return;
 W.changingPerson=true;
 try{
  const result=await workAPI('business',{action:'pauseAccount',aid:id,epoch:x.pause_epoch,paused:!x.paused,identity:[x.platform,x.handle,x.public_handle]});
  W.chosen.delete(id);
  flash(result.message);
 }finally{
  W.changingPerson=false;
  if(await syncMe())refreshPeopleRows();
 }
}
function peopleViews(status){
 const a=directoryRows(),arch=a.filter(p=>p.archived).length,paused=a.filter(p=>!p.archived&&p.paused).length;
 const count=a.length-arch,drafts=W.me.drafts?.length||0;
 $('personCounts').textContent=registrationCounts(count,drafts);
 const view=['paused','archived'].includes(status)?status:'live';
 $('usageTabs').innerHTML=[['live','账号列表',count+drafts],['paused','已暂停',paused],['archived','归档仓库',arch]].map(([key,title,n])=>wbtn('peopleView:'+key,title+' <b>'+n+'</b>','usageTab'+(view===key?' current':''))).join('');
 $('usageHelp').textContent=view==='archived'?'归档账号不再采集。移回列表后保留原暂停状态。':(W.me.collector?'暂停立即对全队生效':'团队账号由采集机确认后全队生效')+'，保留账号和历史。';
 clearTimeout(W.usageTimer);
 if(a.some(usagePending))W.usageTimer=setTimeout(async()=>{
  if(W.page!=='people'||!$('personQuery'))return;
  try{if(!W.changingPerson&&await syncMe())refreshPeopleRows()}catch{flash('暂时无法读取同步状态，请稍后刷新。')}
 },8000);
}
async function changeOnePerson(id,archive){
 const x=W.me.people.find(r=>r.id===id);
 if(!boss()||!x||!!x.archived===archive||W.changingPerson)return;
 W.changingPerson=true;
 try{
  await workAPI('roster',{edit:archive?'archive':'recover',ids:[id]});
  W.chosen.delete(id);
  if(archive&&+W.filters.aid===id)W.filters.aid=0;
  if(!await syncMe())return;
  if(W.page==='people'&&$('personQuery')){
   const scroll=$('peopleRows').querySelector('.sheetTable');
   const top=scroll?.scrollTop||0,left=scroll?.scrollLeft||0;
   const n=W.me.people.filter(p=>!p.archived).length,m=W.me.drafts?.length||0;
   if($('personCounts'))$('personCounts').textContent=registrationCounts(n,m);
   peopleRows(W.personPage);
   $('peopleRows').querySelector('.sheetTable')?.scrollTo(left,top);
  }
  flash((archive?'已归档':'已恢复')+'「'+(x.label||x.handle)+'」'+(x.origin==='团队同步'?'，仅对本机生效。':'。')+(archive?'可在「归档仓库」移回列表。':''));
 }finally{W.changingPerson=false}
}
function registrationCounts(n,m){return (n+m)+' 个账号 · '+directoryRows().filter(p=>!p.archived&&!p.paused).length+' 个使用中'+(m?' · '+m+' 个待核对':'')}
function peoplePage(){
 W.chosen.clear();
 const current=directoryRows().filter(p=>!p.archived),pending=W.me.drafts||[];
 const owner=boss();
 $('page').innerHTML=panelTitle('账号管理','<span id="personCounts">'+registrationCounts(current.length,pending.length)+'</span>',owner?(W.me.alignment?wbtn('registrationDiff','核对飞书登记'):'')+(W.me.historical?wbtn('ledger','历史库'):'')+wbtn('register',I('plus')+'登记账号','btn primary'):'')+
 `<section class="card section peopleCard"><div class="usageNav"><div id="usageTabs" aria-label="账号分类"></div><small id="usageHelp"></small>${wbtn('usageRefresh','刷新','minor')}</div><div class="fullRow peopleFind"><input id="personQuery" class="searchBox" placeholder="搜索账号名称、平台账号或负责人" aria-label="搜索账号"><select id="personPlat" aria-label="账号平台"><option value="">全部平台</option>${platformOptions('')}<option value="facebook">Facebook</option></select>
 <select id="personOwner" aria-label="负责人">${options([['','全部负责人'],['!','未填写'],...Array.from(new Set([...current,...pending,...W.me.people].map(p=>p.owner).filter(Boolean))).sort().map(x=>[x,x])],W.personOwner||'')}</select>
 <select id="personStatus" aria-label="账号状态">${options([['live','全部状态'],['board','使用中'],['check','待核对'],['paused','已暂停'],['archived','归档仓库']],W.personStatus||'live')}</select></div>
 <div class="bar peopleTools"><span class="sub" id="peopleTotal"></span><div class="fill"></div><div id="multi" class="fullRow"></div></div>
 <div id="peopleRows"></div><div id="personPages" class="fullRow"></div></section>`;
 $('personQuery').oninput=$('personPlat').onchange=$('personOwner').onchange=$('personStatus').onchange=()=>{W.personOwner=$('personOwner').value;W.chosen.clear();W.personStatus=$('personStatus').value;peopleRows(0)};peopleRows(0)
}
function personBrand(p){return platforms.includes(p)?brand(p):p==='facebook'?'Facebook':'待填写'}
function peopleRows(page=0){
 const term=$('personQuery').value.toLowerCase().trim(),plat=$('personPlat').value,status=$('personStatus').value;
 peopleViews(status);
 W.filtered=[...directoryRows(),...(W.me.drafts||[])].filter(x=>(!W.personOwner||(x.owner||'!')===W.personOwner)&&(!plat||x.platform===plat)&&[x.handle,x.public_handle,x.label,x.owner,x.subject,x.influencer?'合作账号':x.origin].join(' ').toLowerCase().includes(term)&&
  (status==='archived'?x.archived:!x.archived&&(status==='live'||(status==='check'?!x.id:x.id&&(status==='paused'?x.paused:!x.paused)))));
 const platformIndex=p=>{const n=platforms.indexOf(p);return n<0?platforms.length:n};
 W.filtered.sort((a,b)=>platformIndex(a.platform)-platformIndex(b.platform)||
   String(a.label||a.handle||'').localeCompare(String(b.label||b.handle||''),'zh-CN',{numeric:true})||a.reg_id-b.reg_id);
 W.pickable=W.filtered.filter(r=>r.id&&!r.profile_only&&!r.source_archived&&!usagePending(r));
 const selectable=new Set(W.pickable.map(r=>r.id));
 for(const i of W.chosen)if(!selectable.has(i))W.chosen.delete(i);
 page=Math.max(0,Math.min(page,Math.ceil(W.filtered.length/25)-1));W.personPage=page;const slice=W.filtered.slice(page*25,page*25+25);
 const selectAll=boss()?'<input id="selectPage" type="checkbox" aria-label="选择当前页可操作的账号">':'';
 $('peopleRows').innerHTML=slice.length?table([selectAll,'账号名称','分发平台','负责人','看板 / 采集','来源','操作'],slice.map(x=>{
   const title=x.label||x.handle||'待填写名称';
   return [boss()&&selectable.has(x.id)?`<input type="checkbox" data-person="${x.id}" aria-label="选择 ${esc(title)}" ${W.chosen.has(x.id)?'checked':''}>`:'',
   `<div class="cut accountCell">${publicLink(x.profile_url,title,'打开账号主页','acctName')}${x.handle?'<small class="acctName">@'+esc(x.public_handle||x.handle)+'</small>':'<small>暂未关联</small>'}</div>`,personBrand(x.platform),esc(x.owner||'待填写'),
   `<span class="badge ${!x.id||x.archived||x.paused||usagePending(x)?'orange':''}">${!x.id?'待核对':x.archived?'已归档':x.paused?'已暂停':'使用中'}</span><small>${esc(usageNote(x))}</small>`,x.influencer?'<span class="badge">合作账号</span>'+(x.origin==='团队同步'?'<small>团队同步</small>':''):esc(x.origin),personActions(x)]
 })):empty('没有符合条件的账号');
 $('personPages').innerHTML=`${wbtn('personPage:'+(page-1),'上一页','btn light',!page)}<small>${page+1} / ${Math.ceil(W.filtered.length/25)||1}</small>${wbtn('personPage:'+(page+1),'下一页','btn light',(page+1)*25>=W.filtered.length)}`;
 if($('selectPage')){
   $('selectPage').checked=slice.some(x=>selectable.has(x.id))&&slice.every(x=>!selectable.has(x.id)||W.chosen.has(x.id));
   $('selectPage').onchange=e=>{slice.filter(x=>selectable.has(x.id)).forEach(x=>e.target.checked?W.chosen.add(x.id):W.chosen.delete(x.id));document.querySelectorAll('[data-person]').forEach(box=>box.checked=e.target.checked);multi()};
 }
 document.querySelectorAll('[data-person]').forEach(box=>box.onchange=()=>{box.checked?W.chosen.add(+box.dataset.person):W.chosen.delete(+box.dataset.person);multi()});
 multi();
}
function multi(){
 $('peopleTotal').textContent=W.filtered.length+' 个账号'+(boss()?'　已选 '+W.chosen.size+' 个':'');
 if(!boss())return;
 $('multi').innerHTML=wbtn('selectAll',W.chosen.size===W.pickable.length&&W.chosen.size?'取消全选':'选中全部筛选结果','minor',!W.pickable.length)+(!W.chosen.size?'':W.personStatus==='archived'?wbtn('bulk:recover','恢复','minor'):
 wbtn('assign','分配访问权限','minor')+wbtn('bulk:archive','归档','minor'));
}
async function updatePeople(args){
 const out=await workAPI('roster',args);closePanel();await syncMe();
 if(args.edit==='saveRegistration'||args.edit==='register')W.personStatus='live';
 peoplePage();
 flash(args.edit==='register'?`已登记 ${out.inserted} 个，跳过重复 ${out.same} 个`:args.edit==='saveRegistration'?(out.issue?'已保存，'+out.issue+'。可在「待核对」中补全。':'资料已保存。看板按账号登记统计。'):`已更新 ${out.modified} 个账号。`);
}
const regFields=[['name','账号名称','显示的名称或 @账号名'],['principal','负责人','选择或输入负责人'],['subject','账号内容','例如旅行、美食'],['platform','分发平台'],['homepage','主页链接','粘贴平台账号主页，自动识别账号'],['launched','启动时间','年/月/日'],['initial','账号初始粉丝量','例如 0 或 1250']];
function directoryRows(){return W.me.people.concat(W.me.directory||[])}
let cardSession=null;
function coverTeamFields(){
 const state=cardSession;
 if(!state)return;
 clearTimeout(state.timer);
 state.seq++;
 state.visible='';
 for(const output of state.root.querySelectorAll('[data-card-value]'))output.textContent='••••••••';
 for(const btn of state.root.querySelectorAll('[data-w^="cardField:"]')){
  btn.disabled=false;btn.textContent='查看';btn.setAttribute('aria-pressed','false');
 }
}
function dropTeamCard(){
 coverTeamFields();
 cardSession=null;
}
window.addEventListener('pagehide',dropTeamCard);
window.addEventListener('blur',coverTeamFields);
document.addEventListener('visibilitychange',()=>{if(document.hidden)coverTeamFields()});
async function revealTeamField(field){
 const state=cardSession;
 if(!state||!state.root.isConnected||!$('panel').open||!['email','password','factor'].includes(field))return;
 const btn=state.root.querySelector('[data-w="cardField:'+field+'"]');
 const output=state.root.querySelector('[data-card-value="'+field+'"]');
 if(!btn||!output)return;
 const hide=state.visible===field;
 coverTeamFields();
 if(hide)return;
 const seq=state.seq;
 btn.disabled=true;btn.textContent='核验中';
 try{
  const data=await workAPI('teamProfile',{id:state.id,key:state.key,field});
  if(cardSession!==state||seq!==state.seq||!state.root.isConnected||!$('panel').open||document.hidden)return;
  output.textContent=data.value;
  state.visible=field;
  btn.textContent='隐藏';btn.setAttribute('aria-pressed','true');
  state.timer=setTimeout(coverTeamFields,30000);
 }catch(e){
  if(state===cardSession&&state.seq===seq){coverTeamFields();flash(e.message)}
 }finally{btn.disabled=false}
}
async function showTeamCard(item){
 const id=item.reg_id,version=W.version;
 const r=await workAPI('teamProfile',{id});
 if(W.page!=='people'||version!==W.version)return;
 dropTeamCard();
 const cell=(t,v)=>'<div><small>'+t+'</small><strong>'+esc(v==null||v===''?'未填写':String(v))+'</strong></div>';
 const row=([k,title])=>{
  const saved=r.fields[k]==='saved';
  const content=saved?'<output data-card-value="'+k+'">••••••••</output>'+wbtn('cardField:'+k,'查看','minor',false,'查看或隐藏'+title):'<small>'+({empty:'未填写',unavailable:'等待团队同步',error:'请在采集机重新保存'}[r.fields[k]]||'暂不可用')+'</small>';
  return '<div class="teamLoginLine"><b>'+title+'</b>'+content+'</div>';
 };
 const edit=boss()?wbtn('editProfile:'+id,r.remote?'编辑本机资料':'编辑资料','btn light'):'';
 popup('profile','账号资料','<section class="teamProfileCard" id="teamProfileCard">'+
  '<header>'+brand(r.platform)+'<div><strong>'+publicLink(r.homepage,r.name||r.handle,'打开账号主页','acctName')+'</strong><small>@'+esc(r.handle)+'</small></div><span class="badge">全员可查看</span></header>'+
  '<div class="teamFacts">'+cell('负责人',r.principal)+cell('账号内容',r.subject)+cell('启动时间',r.launched)+cell('初始粉丝量',r.initial)+'</div>'+
  '<small>仅显示账号公开资料和工作分工，不收集平台登录信息。</small></section>');
 const root=$('teamProfileCard');
 cardSession={id,key:r.key,root,seq:0};
 $('panel').addEventListener('close',()=>{if(cardSession?.root===root)dropTeamCard()},{once:true});
}
async function profile(id=0,editing=false){
 const item=directoryRows().find(x=>x.reg_id===id);
 if(item?.team_card&&(!editing||!boss()))return showTeamCard(item);
 dropTeamCard();
 if(!boss()){
   if(!item)return;
   return popup('profile','账号资料',brand(item.platform)+publicLink(item.profile_url,item.label,'打开账号主页','acctName')+kv('账号','@'+(item.public_handle||item.handle))+kv('负责人',item.owner||'待填写')+kv('账号内容',item.subject||'待填写')+(item.archived?'':wbtn('byPerson:'+item.id,'看这个账号')))
 }
 const r=id?await workAPI('registration',{id}):{};
 if(W.page!=='people')return;
 const field=([k,t,hint])=>{
   const locked=['password','factor'].includes(k);
   const input=k==='platform'?`<select id="regP"><option value="">选择平台</option>${platformOptions(r.platform)}<option value="facebook" ${r.platform==='facebook'?'selected':''}>Facebook · 仅登记</option></select>`:
    `<input id="reg-${k}" type="${locked?'password':k==='email'?'email':'text'}" ${k==='principal'?'list="signers"':''} maxlength="${locked?2048:k==='homepage'?1024:k==='subject'?400:k==='name'?140:k==='principal'?120:k==='email'?254:50}" value="${locked?'':esc(r[k]??'')}" autocomplete="${locked?'new-password':'off'}" placeholder="${locked&&r['has_'+k]?'已加密保存，留空不修改':hint}">`;
   return `<div class="regItem reg-${k}"><label>${t}${input}</label>${locked&&r['has_'+k]?`<label class="check clearSecret"><input id="clear-${k}" type="checkbox">清除已保存的${t}</label>`:''}</div>`
 };
 const choices=[...new Set([...W.me.people,...W.me.drafts].map(x=>x.owner).concat(W.me.members.map(x=>x.name)).filter(Boolean))];
 popup('register',id?'账号资料':'登记账号',`<div class="regForm"><div class="regIntro"><span>可先保存，再补全资料。仅已登记、能识别的四平台账号进入看板。</span>${!id?wbtn('bulkAdd','批量登记','minor'):''}</div>
 ${r.issue?'<div class="warn">'+esc(r.issue)+'</div>':''}
 <datalist id="signers">${options(choices.map(x=>[x,x]),'')}</datalist>
 <section class="regGrid">${regFields.map(field).join('')}</section>
 <div class="regFoot"><small><b id="regProgress"></b> 仅登记运营信息，请勿填写账号口令。</small>
 <div class="fullRow">${item?`<label class="access">看板分配<select id="owner">${membersOptions(item.handler)}</select></label>`:''}
 <small>暂停或归档后停止后续采集。</small>
 <div class="fill"></div>${item&&!item.archived?wbtn('byPerson:'+item.id,'看这个账号','minor'):''}${wbtn('saveReg','保存账号','btn primary')}</div>
 </div></div>`);
 $('reg-name').classList.add('acctName');

 const complete=()=>{
   const n=regFields.filter(([k])=>$(k==='platform'?'regP':'reg-'+k).value.trim()||(['password','factor'].includes(k)&&r['has_'+k]&&!$('clear-'+k)?.checked)).length;
   $('regProgress').textContent='已填 '+n+' / 7 项';
 };
 document.querySelector('.regGrid').oninput=complete;complete();
 W.regEdit={id,revision:r.revision,oldHome:r.homepage,oldPlatform:r.platform,linked:!!r.aid};
}
async function saveReg(){
 const doc={edit:'saveRegistration',id:W.regEdit.id,revision:W.regEdit.revision};
 if($('owner'))doc.handler=+$('owner').value;
 for(const [k] of regFields){
  doc[k]=$(k==='platform'?'regP':'reg-'+k).value;
  if($('clear-'+k))doc['clear_'+k]=$('clear-'+k).checked
 }
 if(W.regEdit.linked&&W.regEdit.oldPlatform===doc.platform&&doc.homepage&&doc.homepage.trim()!==(W.regEdit.oldHome||'').trim()){
   if(!confirm('这是同一账号的新主页吗？确认后保留历史，并在采集时核对平台固定 ID。若已换成另一个账号，请取消，归档旧号后单独登记。'))return;
   doc.verifyRename=true
 }
 if(!doc.email)doc.clear_email=true;
 return updatePeople(doc)
}


async function registrationDiff(op){
 if(!boss())return;
 if(op==='registrationAdopt'){
   if(!W.registryNonce)return;
   const r=await workAPI('align',{action:'apply',nonce:W.registryNonce});
   W.registryNonce=null;closePanel();await gotoPage('people');flash('已同步 '+r.count+' 条登记变动');return
 }
 const v=await workAPI('align'),n=v.rows.filter(r=>r.op!=='skip').length;
 W.registryNonce=v.nonce;
 const fields={homepage:'主页',name:'账号名称',launched:'启动时间',platform:'平台',subject:'账号内容',principal:'负责人',initial:'初始粉丝'};
 const types={update:'更新',skip:'保留本机',add:'新增',archive:'归档',replace:'归档并新建'};
 popup('align','核对飞书登记',`<p>飞书快照 ${esc(local(v.at))}。${n?'下列 '+n+' 条变动等待确认。':'暂无可自动同步的变动。'}</p>
 ${v.rows.map(r=>`<section class="subgroup"><div class="bar"><b>${esc(r.label)}</b> ${esc(pfName(r.platform)||r.platform)}<div class="fill"></div>${types[r.op]}</div>
 <small>${esc(r.before||'—')} → ${esc(r.after||'—')}　${esc(r.diff.map(k=>fields[k]).join('、'))}</small></section>`).join('')}
 <p class="sub">归档会移出看板并停止跟踪，原记录保留。更换平台账号会另建登记，不转移历史或成员权限。已在本机编辑或含登录资料的记录保留原样。不会改动飞书。</p>
 ${n?wbtn('registrationAdopt','确认同步 '+n+' 条变动','btn primary'):''}`)
}
