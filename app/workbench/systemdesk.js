'use strict';
const sdState={tab:'health',before:0,work:null};
const sdCall=(action,args={})=>workAPI('systemdesk',{action,...args});
const sdDate=stamp=>stamp?esc(local(stamp)):'尚无记录';
const sdField=(label,id,type='text',value='')=>'<label>'+label+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'"></label>';
const sdBlock=(title,body)=>'<section class="card sdBlock"><h3>'+title+'</h3>'+body+'</section>';
const sdSelect=(title,id,rows,current)=>'<label>'+title+'<select id="'+id+'">'+options(rows,current)+'</select></label>';
const sdButton=(key,label,primary=false)=>wbtn('sd'+key,label,primary?'btn primary':'btn light');
const sdTable=(labels,rows)=>rows.length?table(labels,rows):'<p class="sub">暂无记录</p>';
const sdPill=(i)=>'<span class="sdPill p'+i+'">'+['未处理','正处理','已处理'][i]+'</span>';

async function feedbackPage(){
 const n=W.version, result=await sdCall('feedback');
 if(!nowPage('feedback',n))return;
 sdState.feedback=result;
 $('page').innerHTML=panelTitle('吐槽建议','匿名投稿，帮助PathPony变得更好用。',sdButton('Refresh',I('sync',15)+' 刷新'))+
 sdBlock('哪里不好用？还想增加什么功能？','<p class="sub">写下你在做什么、卡在哪一步、希望如何改进。请勿填写个人身份、账号或密钥。</p>'+
 '<textarea id="sdText" rows="4" maxlength="800" placeholder="例如，查看周榜时，我想直接看到上周的排名变化，以便找到需要跟进的账号。"></textarea>'+
 '<div class="bar"><small>'+(result.connected?'本机保存并加密投递到采集机，连接恢复后重试。':'本机留存，工作空间所有者可跟进处理。')+' 本机成员能查看内容和时间。</small><div class="fill"></div>'+sdButton('Submit','匿名提交',true)+'</div>')+
 '<section class="card sdBlock"><div class="bar"><h3>反馈记录</h3><div class="fill"></div><select id="sdFeedbackFilter" aria-label="按进度筛选">'+options([['','全部进度'],[0,'未处理'],[1,'正处理'],[2,'已处理']],sdState.filter||'')+'</select></div><div id="sdNotes"></div></section>';
 const filter=$('sdFeedbackFilter');
 filter.onchange=()=>{
   sdState.filter=filter.value;
   $('sdNotes').innerHTML=result.rows.map((r,i)=>{
    if(filter.value!==''&&r.status!==+filter.value)return '';
    const delivery={queued:' · 待投递，稍后会自动重试',sent:' · 已投递，等待采集机接收',synced:' · 已送达'}[r.delivery]||'';
    return '<article class="sdNote"><div class="bar">'+sdPill(r.status)+'<small>'+sdDate(r.at)+delivery+'</small><div class="fill"></div>'+
      (result.admin?sdButton('Next:'+i,r.status===2?'重新打开':r.status===1?'标记已处理':'开始处理'):'')+'</div><p>'+esc(r.body)+'</p></article>';
   }).join('')||'<p class="sub">暂无符合条件的反馈。</p>';
 };
 filter.onchange();
}

async function summaryOnlyPage(){
 const n=W.version,k=sdState.summary||'day',r=await sdCall('summary',{kind:k});
 if(!nowPage('board',n))return;
 W.report=null;W.trend=[];W.ranks=[];
 $('page').innerHTML=panelTitle('团队汇总',sdDate(r.start)+' 至 '+sdDate(r.end),['日','周','月'].map((s,i)=>sdButton('Summary:'+i,s,['day','week','month'][i]===k)).join(''))+
 '<div class="sdGrid">'+[['净涨粉',sign(r.net)],['新增播放',fn(r.added_views)],['全库粉丝',fn(r.fans_total)],['登记账号',fn(r.accounts_total)],['发布作品',fn(r.published_total)],['涨粉率',pct(r.growth)]].map(([name,val])=>sdBlock(name,'<strong>'+val+'</strong>')).join('')+'</div><p class="sub">仅开放全团队汇总，账号、负责人和作品明细已隐藏。缺少有效记录的指标显示为 —。</p>';
}

async function systemPage(){
 const n=W.version,r=await sdCall('system');
 if(!nowPage('systemdesk',n))return;
 sdState.result=r;
 if(!boss())sdState.tab='work';
 const tabs=boss()?[['health','运行状态'],['scope','查看权限'],['backup','备份恢复'],['logs','操作日志'],['work','成果记录'],['update','版本管理']]:[];
 $('page').innerHTML=panelTitle(boss()?'系统管理':'成果记录','此工作空间的设置和记录独立保存在本机。',sdButton('Refresh',I('sync',15)+' 刷新'))+
 '<nav class="sdTabs">'+tabs.map(([tab,title])=>sdButton('Tab:'+tab,title,sdState.tab===tab)).join('')+'</nav><div id="sdBody"></div>';
 const body=$('sdBody');
 const work=r.work;
 if(sdState.tab==='work'){
    body.innerHTML=sdBlock('工作量统计 '+(work.enabled?'· 已开启':'· 未开启'),'<p class="sub">仅记录接入PathPony的业务成果及手动补充的外部成果，开启前不回填。关闭后保留历史。</p>'+
       (boss()?sdButton('Enable',work.enabled?'关闭统计':'开启统计'):'')+
       (work.enabled?'<div class="sdFields">'+sdSelect('外部完成的工作','sdKind',['新增素材','完成视频','生成文案','审核通过','退回修改','处理异常','增加','移除','外部发布'].map(x=>[x,x]))+sdField('数量','sdQty','number',1)+sdField('简要说明','sdDetail')+sdButton('Record','确认补记',true)+'</div>':''))+
       (work.enabled?sdBlock('近 7 天成果',sdTable(['成员','类别','数量'],work.rows.map(x=>[esc(x.name),esc(x.kind),fn(x.qty)]))):'');return;
 }
 const h=r.health;
 if(sdState.tab==='health'){
    body.innerHTML=sdBlock(h.host?'采集机':'本机状态','<p class="sub">'+(h.alarms.length?'请核实以下提示。':'当前未发现本机可检测的异常。')+'</p>'+h.alarms.map(t=>'<p class="sdAlarm">'+esc(t)+'</p>').join('')+
     sdTable(['检查项','最近时间'],[['有效采集',sdDate(h.last)],['团队同步',sdDate(h.sync)],['本机备份',sdDate(r.last)]])+
     '<p class="sub">超过 26 小时未同步或采集机超过 27 小时没有有效采集时提示。单机停机期间无法在该机提示，可在已联网成员端检查。恢复后请先核对最新批次，再补采缺项。</p><div class="sdTabs">'+sdButton('Tab:backup','查看备份')+sdButton('Tab:update','核对版本')+'</div>');return;
 }
 if(sdState.tab==='scope'){
   const members=W.me.members.filter(m=>m.id!==1&&m.enabled);
   const accounts=W.me.people.filter(x=>!x.archived);
   const list=accounts.map(x=>[x.id,label(x)+' · '+x.platform+' @'+x.handle]);
   const multi=(id,opts)=>'<select multiple size="8" aria-label="多选授权范围" id="'+id+'">'+options(opts,undefined)+'</select>';
   body.innerHTML=sdBlock('成员可见范围','<p class="sub">'+(r.defaultScope==='all'?'个人工作区已授权，未单独设置的成员默认可看全团队经营数据。':'未单独设置的成员默认跟随本机成员分配。')+'其他设备上的本机所有者仍能查看其已获授权的团队副本。修改权限后受影响成员需重新登录。</p>'+
    (members.length?'<div class="sdFields">'+sdSelect('成员','sdMember',members.map(m=>[m.id,m.name]))+sdSelect('范围','sdMode',[['assigned','跟随成员分配'],['all','全团队'],['summary','仅团队汇总'],['principal','指定负责人'],['accounts','指定账号'],['team','指定团队']])+'</div><div id="sdRange"></div>'+sdButton('SaveScope','保存权限',true):'<p>请先在成员管理中新增本机成员。</p>'))+
    sdBlock('团队账号分组',sdField('团队名称 · 同名保存将更新原分组','sdGroup')+'<small>按 Ctrl 多选，也可点下方已有分组查看并编辑。</small>'+multi('sdList',list)+'<div class="sdTabs">'+sdButton('Group','保存分组',true)+r.teams.map((g,i)=>sdButton('GroupEdit:'+i,esc(g.name))).join('')+'</div>');
   if(!members.length)return;
   const member=$('sdMember'),mode=$('sdMode');
   const render=()=>{
     const old=r.scopes.find(x=>x.uid===+member.value),ids=old?.mode===mode.value?JSON.parse(old.items):[];
     const choices={accounts:list,principal:[...new Set(accounts.map(x=>x.owner).filter(Boolean))].map(x=>[x,x]),team:r.teams.map(x=>[x.name,x.name])}[mode.value];
     $('sdRange').innerHTML=choices?'<small>按 Ctrl 多选，至少选择一项。</small>'+multi('sdItems',choices):'';
     if(choices)for(const o of $('sdItems').options)o.selected=ids.includes(mode.value==='accounts'?+o.value:o.value);
   };
   member.onchange=()=>{mode.value=r.scopes.find(x=>x.uid===+member.value)?.mode||r.defaultScope||'assigned';render()};
   mode.onchange=render;member.onchange();return;
 }
 if(sdState.tab==='logs'){
    body.innerHTML=sdBlock('查询关键业务事件','<div class="sdFields">'+sdField('成员','sdUser')+sdField('操作类型','sdType')+sdField('账号编号、任务编号或说明','sdQuery')+sdField('开始','sdStart','date')+sdField('截止','sdStop','date')+sdButton('Find','查询',true)+'</div><div id="sdLogs"></div>');
    return systemAction('sdFind');
 }
 if(sdState.tab==='backup'){
    body.innerHTML=sdBlock('本机加密备份','<p class="sub">PathPony运行时每日检查，间隔 7 天生成完整备份，其余日期保存相对完整基线变化的数据块。仅原 Windows 用户能解密。备份包括业务数据库、制作项目记录和本机可用的采集库，视频、外部附件、设备授权文件和程序包不包含在内。</p><div class="sdFields">'+
         sdSelect('保留周期','sdDays',[14,28,60,90].map(d=>[d,d+' 天']),r.retention)+sdButton('Retention','保存周期')+sdButton('Backup','立即完整备份',true)+'</div><p class="sub">保留期内的增量所依赖的完整备份会一并保留。恢复前先核对影响范围，仅恢复至隔离目录。</p>')+
        sdBlock('恢复点',sdTable(['时间','类型','归档体积','操作'],r.backups.map((x,i)=>[x.kind==='无法解密'?esc(x.id):sdDate(x.at),esc(x.kind),(x.size/1048576).toFixed(2)+' MB',sdButton('Verify:'+i,'校验与预览')])));return;
 }
 const devices=h.host?await sdCall('releaseTargets'):[];
 if(!nowPage('systemdesk',n)||sdState.tab!=='update')return;
 body.innerHTML=sdBlock('团队程序更新','<p class="sub">通过已授权设备同步签名补丁，安装前会校验当前版本并备份程序。更新前请先保存工作。</p>'+sdButton('CheckRelease',h.host?'查看发布状态':'检查已同步的更新',true)+(h.host?'<p class="sub"><strong>全体成员 · 当前 '+devices.length+' 台已授权设备</strong><br>新设备获批后，下一次团队同步即可领取当前发布的更新，无需重新发布。安装由成员确认。</p>'+sdField('签名更新包完整路径（.arkupd）','sdRelease')+sdButton('Publish','核对并发布')+sdButton('Remove','撤下更新'):''))+
   sdBlock('版本核对',sdTable(['程序','核心代码摘要'],[['本机',esc(h.version)],['采集机',esc(h.remote||'暂无记录')]])+
   '<p class="sub">比对核心脚本和页面资源，程序摘要不同请联系发行管理员。请只使用可信来源提供的正式包和独立校验值。</p>')+
   sdBlock('离线升级准备',sdField('本机发行包完整路径（ZIP）','sdPath')+sdField('发行方 SHA-256 校验值','sdSha')+'<p class="sub">验证之后先执行完整备份，再将新程序准备到独立目录。不会自动启动或迁移在用数据，失败时仍使用原程序。</p>'+sdButton('Update','检查安装包',true));
}


async function systemAction(v){
 const [action,index]=v.slice(2).split(':'),r=sdState.result;
 const values=id=>[...$(id).selectedOptions].map(o=>o.value);
 switch(action){
 case 'CheckRelease':return sdRelease(true);
 case 'Publish':{
  const path=$('sdRelease').value,recipient='all';
  if(!path.trim())throw Error('请填写签名更新包路径。');
  const info=await sdCall('releasePublish',{path,recipient});
  if(!confirm('确定通过下一次团队同步向「'+info.label+'」分发补丁？ '+info.base+' → '+info.version+'\n'+info.notes))return;
  await sdCall('releasePublish',{path,recipient,confirm:info.confirm});flash('已设置分发，请核对下次团队同步结果。');return;
 }
 case 'Remove':
  if(confirm('撤下后下次同步将停止分发，已下载的安装文件仍可使用。')){await sdCall('releaseRemove',{confirm:'remove'});flash('已撤下')}
  return;
 case 'Refresh':return W.page==='feedback'?feedbackPage():systemPage();
 case 'Summary':sdState.summary=['day','week','month'][index];return summaryOnlyPage();
 case 'Submit':
   await sdCall('submit',{body:$('sdText').value});sdState.filter='';flash('已匿名提交');return feedbackPage();
 case 'Next':{
   const x=sdState.feedback.rows[index];
   await sdCall('status',{id:x.id,changed:x.changed,status:(x.status+1)%3});return feedbackPage();
 }
 case 'Tab':sdState.tab=index;return systemPage();
 case 'GroupEdit':{
   const g=r.teams[index];$('sdGroup').value=g.name;
   for(const o of $('sdList').options)o.selected=JSON.parse(g.items).includes(+o.value);return;
 }
 case 'Group':
   if(!confirm('保存分组并更新关联成员权限？'))return;
   await sdCall('team',{name:$('sdGroup').value,items:values('sdList').map(Number)});break;
 case 'SaveScope':{
   const mode=$('sdMode').value;
   if(!confirm('确认调整所选成员权限？该成员需要重新登录。'))return;
   await sdCall('scope',{uid:+$('sdMember').value,mode,items:$('sdItems')?values('sdItems').map(v=>mode==='accounts'?+v:v):[]});break;
 }
 case 'Find':case 'More':{
   const data=await sdCall('logs',{before:action==='Find'?0:sdState.before,query:$('sdQuery').value,member:$('sdUser').value,kind:$('sdType').value,start:$('sdStart').value,stop:$('sdStop').value});
   if(!$('sdLogs'))return;
   sdState.before=data.at(-1)?.id;
   $('sdLogs').innerHTML=sdTable(['时间','成员','事件','说明'],data.map(x=>[sdDate(x.at),esc(x.name),esc(x.kind),esc(x.detail)]))+(data.length===100?sdButton('More','下一页'):'');return;
 }
 case 'Enable':
   if(!confirm(r.work.enabled?'关闭工作量统计并保留历史？':'开启业务成果统计？请先告知成员统计范围。'))return;
   await sdCall('settings',{work:!r.work.enabled,retention:r.retention});break;
 case 'Retention':
   if(!confirm('更新保留策略？下次完成备份时会清理超期且未被引用的恢复点。'))return;
   await sdCall('settings',{work:r.work.enabled,retention:+$('sdDays').value});break;
 case 'Record':
   await sdCall('work',{kind:$('sdKind').value,qty:+$('sdQty').value,detail:$('sdDetail').value});break;
 case 'Backup':
   flash('正在备份并逐块校验…');await sdCall('backup');break;
 case 'Verify':{
   const {rows,current}=await sdCall('verify',{id:r.backups[index].id});
   const names={registrations:'登记账号',measurements:'测量记录',projects:'制作项目',local_editions:'报表',biz_close:'结算快照',account_snapshots:'账号快照',post_snapshots:'作品快照'};
   return popup('recovery','备份校验通过',sdTable(['数据','恢复点','当前工作库'],rows.flatMap(x=>Object.entries(x.counts).map(([k,count])=>[esc(x.file)+' · '+esc(names[k]||k),fn(count),fn(current[k])])))+
     '<p>将在本机恢复至独立目录，恢复出的数据库包含内部资料，请妥善保管。当前程序和权限不变。</p>'+sdButton('Restore:'+index,'确认恢复到独立目录',true));
 }
 case 'Restore':{
   const id=r.backups[index].id,result=await sdCall('restore',{id,confirm:id});
   return popup('recovered','已恢复至隔离目录','<p class="sdPath">'+esc(result.path)+'</p><p>请由本机管理员核对数据与人员权限后安排切换。原工作区未变更。</p>');
 }
 case 'Update':{
   const path=$('sdPath').value.trim(),sha=$('sdSha').value.trim().toLowerCase();
   const check=await sdCall('update',{path,sha});
   if(!confirm('校验通过，共 '+check.files+' 个文件。确认备份并准备新版到独立目录？'))return;
   const out=await sdCall('update',{path,sha,confirm:sha});
   return popup('upgrade','新版已准备','<p class="sdPath">'+esc(out.path)+'</p><p>备份编号 '+esc(out.backup)+'。当前程序和业务数据保持不变，新版尚未接入原工作区。</p>');
 }
 default:throw Error('未知系统操作。');
 }
 flash('已完成');return systemPage();
}


let sdNotified='',sdChecking=false;
async function sdRelease(manual=false){
 if(sdChecking)return;
 sdChecking=true;
 try{
  const r=await sdCall('releaseStatus');
  if(!r.available){if(manual)alert(r.message);return}
  if(!manual&&(sdNotified===r.sha256||document.hidden||(typeof window.arkBusy==='function'&&window.arkBusy())))return;
  sdNotified=r.sha256;
  if(confirm(r.message+'\n\n现在打开更新助手？请保存工作并正常退出PathPony，再点「备份并更新」。取消可稍后在系统管理中检查。')){
   await sdCall('releaseLaunch',{confirm:r.sha256});flash('请关闭PathPony，在更新助手中继续。')
  }
 }finally{sdChecking=false}
}
function sdAutoCheck(){
 if(typeof W!=='undefined'&&W.me?.user?.id===1&&W.me.user.role==='owner'&&!W.me.collector&&!document.hidden)sdRelease().catch(()=>{});
}
setTimeout(sdAutoCheck,15000);
setInterval(sdAutoCheck,120000);
