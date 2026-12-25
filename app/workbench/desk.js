
const statusNames={done:'完成',partial:'部分成功',active:'采集中',queued:'等待执行',failed:'失败',cancelled:'已取消',interrupted:'已中断'};
const badgeText=t=>`<span class="badge ${['done','active'].includes(t)?'':'orange'}">${esc(statusNames[t]||t)}</span>`;
const table=(heads,rows,cls='')=>`<div class="sheetTable ${cls}"><table><thead><tr>${heads.map(n=>`<th>${n}</th>`).join('')}</tr></thead><tbody>${rows.map(cells=>`<tr>${cells.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const membersOptions=current=>options([[0,'未分配'],...W.me.members.filter(x=>x.enabled).map(x=>[x.id,x.name])],current);
const platformOptions=current=>options(platforms.map((p,i)=>[p,brands[i]]),current);
const pfName=p=>brands[platforms.indexOf(p)]||'';
async function deskPage(k){
 const n=W.version;
 if(k==='capture')return capturePage(n);
 await syncMe();if(!nowPage(k,n))return;
 if(k==='people')peoplePage();
 if(k==='members')membersPage();
}
function captureRules(x){
 return x.retry_enabled?`先跑完全部账号，再对缺项和原因未明的失败账号复跑，最多 2 轮，每轮每账号一次。作品分页不设页数上限，YouTube 复跑使用官方配额。`:'异常重抓已关闭，本批只运行一轮。';
}
async function capturePage(n){
 const x=await workAPI('capture');
 if(!nowPage('capture',n))return;
 W.capture=x;
 const p=x.plan;
 const prev=x.runs[0];
 const details=prev?await workAPI('receipt',{id:prev.id}):[];
 if(!nowPage('capture',n))return;
 const watched=W.me.people.filter(r=>r.watched&&!r.archived);
 const linked=W.report?.feed?.mode==='live';
 const countdown=!x.scheduled?'工作台定时任务未开启':linked?'本机采集库直连 · 每日 08:00':p.enabled?`每日 08:${String(p.minute).padStart(2,'0')} · 运行期间执行`:'自动采集已关闭';
 $('page').innerHTML=panelTitle('数据采集','工作空间所有者管理采集名单、任务和回执',(W.me.historical?wbtn('ledger','历史库'):'')+wbtn('keywords','热词采集')+wbtn('plan',I('calendar')+'采集计划')+`<span id="beginCapture">${x.running?wbtn('cancelCap','取消本批','btn light'):wbtn('prepareCap',I('play')+'立即采集','btn primary')}</span>`)+
 `<section class="card section"><div class="bar"><h3>${countdown}</h3><div class="fill"></div>${wbtn('page:people','管理名单 →','minor')}</div>
 ${linked?`<p class="sub">YouTube 按频道查看官方数据，其他平台沿用原采集流程。已登记 ${W.me.people.filter(r=>!r.archived).length} 个账号。下方为额外手动采集与补采，请勿重复开采。</p>`:''}
 <p class="sub">YouTube 官方接口 · ${x.youtube_ready?'已配置':'尚未配置'}　·　有效登记 ${x.watch} 个账号　·　YouTube 核对全部公开作品，其他平台采集近 30 天</p>
 <p class="sub">${x.running?`<b>${x.phase?`第 ${x.phase} 轮复跑`:'首轮采集'}中</b> · `:''}${captureRules(x)}</p>
 <div class="sub">北京时间 08:00 起的首条有效记录进入看板，10:00 以后标记为非准点实采。</div>
 ${!x.ready||!x.youtube_ready?`<div class="warn bar">${!x.ready?'TikTok、Instagram 和 X 需配置 TikHub。':''}${!x.youtube_ready?'YouTube 需配置 Google API 密钥。':''}${wbtn('captureKeys','配置采集 →','minor')}</div>`:''}</section>
 ${officialPanel()}<div class="cardGrid">${platforms.map((platform,i)=>{
 const current=details.filter(r=>r.platform===platform),total=watched.filter(r=>r.platform===platform).length;
 return `<section class="card section">${brand(platform)}<strong>${linked?W.me.people.filter(r=>!r.archived&&r.platform===platform).length:total} <small>${linked?'个已登记':'个在采'}</small></strong><small>${current.length?`本批 ${current.filter(v=>v.state==='done').length} / ${current.length} 通过 · ${current.reduce((a,r)=>a+(r.valid_count||0),0)} 条作品有值`:linked?'有效登记 '+total+' 个':'本批暂无任务'}</small><div>${wbtn('prepareCap:'+platform,'单独采集 →','minor',!!x.running||!total)}</div></section>`}).join('')}</div>
 <section class="card section"><div class="bar"><h3>PathPony采集记录</h3><div class="fill"></div>${wbtn('latest','实采对比','minor')}${wbtn('refreshCap',I('sync')+'刷新','minor')}</div>
 ${x.runs.length?table(['批次','执行时间','类型','状态','已完成','请求次数','操作'],x.runs.map(j=>['ARK-'+j.id,brief(j.opened),{manual:'手动',auto:'定时',youtube:'YouTube 官方',retry:'补采'}[j.mode],badgeText(j.state),j.success+' / '+j.total,j.request_cap?j.counted+' / '+j.request_cap:j.counted,wbtn('receipt:'+j.id,'查看回执','minor')])):empty('还没有PathPony自采批次',wbtn('page:people','选择要采集的账号','btn light'))}</section>
 ${W.report?.source?`<section class="card section"><div class="bar"><h3>历史数据核验</h3><div class="fill"></div>${wbtn('issues','查看未计入账号','minor')}</div><p class="sub">当前看板 ${brief(W.report.start)} 至 ${brief(W.report.end)}，可比账号 ${W.report.overall.comparable_accounts} 个，拦截归零 ${W.report.overall.rejected_zero} 个。</p>${Object.entries(W.report.receipts).map(([day,files])=>kv(day,files.length?files.length+' 份回执，共 '+files.reduce((n,r)=>n+r.failed,0)+' 次失败，'+files.reduce((n,r)=>n+r.rejected_zero,0)+' 次拒绝归零':'未找到回执')).join('')}</section>`:''}`;
 void showOfficial(W.ytSelected||0);
 if(x.running){clearTimeout(W.poll);W.poll=setTimeout(()=>capturePage(n).catch(e=>flash(e.message)),1800)}
}
function editPlan(){
 const p=W.capture.plan;
 popup('plan','采集计划',`<label class="check"><input id="auto" type="checkbox" ${p.enabled?'checked':''}>开启每天自动采集</label>
 <p class="sub">${W.capture.scheduled?'运行期间按计划执行，请在北京时间 10:00 前打开应用。':'当前只保存计划。设置 PONY_SCHEDULE=1 后重新启动才能执行工作台定时任务。'}该计划用于其他平台。YouTube 官方采集单独在每天 08:00 运行。</p>
 <label>计划时间（北京时间 08 点）<input type="time" id="clock" value="08:${String(p.minute).padStart(2,'0')}" min="08:00" max="08:59"></label>
 <p class="sub">作品不设页数上限。遇到分页异常保留已采数据，未完成的账号将显示在回执中。</p>
 ${wbtn('savePlan','保存采集计划','btn primary')}`);
}
function prepareCapture(platform='',retry=0){
 const watched=W.me.people.filter(r=>!r.archived&&r.watched&&(!platform||r.platform===platform));
 if(!watched.length)return popup('empty','没有可采集的账号','<p>请在账号管理核对平台与主页，仅采集已到采集时间且未暂停、未归档的登记账号。</p>'+wbtn('page:people','打开账号管理','btn primary'));
 if(!W.capture.ready&&platform!=='youtube'){ui.back=false;setup();return}
 W.capArgs={platform,retry};
 popup('run','确认采集',`<p>${retry?'仅重试 ARK-'+retry+' 内尚未恢复、仍在名单上的异常账号。':`本次采集 ${pfName(platform)||'全部平台'} 的 ${watched.length} 个账号。`}YouTube 使用 Google 官方配额，其他平台按 TikHub 实际调用计费。</p>
 <p class="sub">${captureRules(W.capture)}</p>
 <p class="sub">实际采样时间随回执保存。补采不会回填过去某天的采样时刻，也不会改写已冻结的历史。</p>${wbtn('runCap',retry?'只补采缺项':'开始采集','btn primary')}`);
}
function captureReason(r){
 const attempts=r.attempts||[],last=attempts.at(-1);
 if(!last)return esc(r.reason||'—');
 const round=x=>x.phase?'复跑 '+x.phase:'首轮';
 const label=r.state==='done'?(last.phase?round(last)+' 已补齐':'首轮完成'):
  r.state==='cancelled'||r.state==='interrupted'?r.reason:
  (r.reason||'待核实')+(!last.retryable?' · 不自动复跑':last.phase>=2?' · 复跑已达 2 轮':'');
 if(!last.phase&&r.state==='done')return label;
 return `<details style="min-width:12em;max-width:22em;white-space:normal"><summary style="cursor:pointer">${esc(label)}</summary>${attempts.map(a=>`<p class="sub"><b>${round(a)}</b>　${brief(a.sampled)} · 请求 ${fn(a.calls)} 次<br>${a.reason?esc(a.reason):'缺项已补齐'}</p>`).join('')}</details>`;
}
async function receipt(id){
 const rows=await workAPI('receipt',{id}),failed=rows.some(x=>['failed','partial','interrupted','cancelled'].includes(x.state));
 popup('receipt','账号回执 · ARK-'+id,'<p class="sub">显示各轮合并后的有效数据。展开原因可看每轮的采集时间与请求次数。</p>'+table(['账号','平台','状态','采样时间','粉丝','作品有效 / 已取','原因与轮次'],rows.map(r=>[publicLink(W.me.people.find(v=>v.id===r.aid)?.profile_url,r.handle,'打开主页','acctName'),brand(r.platform),badgeText(r.state),brief(r.sampled),fn(r.followers),fn(r.valid_count)+' / '+fn(r.post_count),captureReason(r)]),'wideList')+`<div class="bar">${wbtn('receipt:'+id,'刷新')}<div class="fill"></div>${failed?wbtn('retryCap:'+id,'只补采缺项','btn primary',!!W.capture.running):''}</div>`);
}
function membersPage(){
 $('page').innerHTML=panelTitle('成员管理','本机工作空间 · 同设备分账号登录',wbtn('member:0',I('plus')+'新增成员','btn primary',!W.me.secure))+
 `<section class="card section"><div class="bar"><h3>${W.me.secure?'团队登录已开启':'设置所有者密码后可开启团队登录'}</h3>${wbtn('member:1','管理所有者','minor')}</div>
 <p class="sub">所有者管理全量数据、任务与内容工具。运营成员可查看分配给自己的账号、使用视频工具和个人 AI，只读成员仅可查阅分配范围内的数据。成员登录在本机生效。</p>
 ${table(['成员','角色','分配账号','状态','操作'],W.me.members.map(u=>[esc(u.name),{owner:'所有者',staff:'运营',reader:'只读'}[u.role],u.role==='owner'?'全部':W.me.people.filter(r=>r.handler===u.id&&!r.archived).length,u.enabled?'正常':'停用',wbtn('member:'+u.id,'编辑','minor')]))}</section>`;
}
function editMember(id){
 const m=W.me.members.find(r=>r.id===id);
 popup('member',id?'编辑成员':'添加成员',`<label>成员名<input id="memName" maxlength="40" value="${esc(m?.name||'')}"></label>${id===1?'<p>保存后需使用新成员名和密码重新登录。请妥善保管所有者密码。</p>':`<label>权限<select id="role">${options([['reader','只读'],['staff','运营']],m?.role)}</select></label><label class="check"><input id="enable" type="checkbox" ${m?.enabled===0?'':'checked'}>允许登录</label>`}
 <label>密码<input type="password" id="memPwd" autocomplete="new-password" placeholder="${id&&W.me.secure?'留空不修改':'至少 8 位'}"></label>
 <label>确认密码<input type="password" id="memPwd2" autocomplete="new-password"></label>${wbtn('saveMember:'+id,'保存成员','btn primary')}`);
}
async function deskAction(k,a){
 const id=Number(a);
 switch(k){
 case 'plan':editPlan();break;
 case 'savePlan':{
  if(!/^08:\d\d$/.test($('clock').value))throw Error('请选择 08:00 至 08:59 的时间。');
  await workAPI('plan',{enabled:$('auto').checked,minute:+$('clock').value.slice(3)});closePanel();return capturePage(W.version)
 }
 case 'prepareCap':return prepareCapture(a);
 case 'retryCap':return prepareCapture('',id);
 case 'runCap':await workAPI('begin',W.capArgs);closePanel();return capturePage(W.version);
 case 'cancelCap':await workAPI('stop',{id:W.capture.running});return capturePage(W.version);
 case 'receipt':return receipt(id);
 case 'refreshCap':return capturePage(W.version);
 case 'latest':W.filters.kind='latest';return gotoPage('board');
 case 'reconcile':{const count=await workAPI('reconcile');await deskPage('people');flash(`核对完成，新增或关联 ${count} 个账号。`);break}
 case 'peopleView':$('personStatus').value=a;$('personStatus').onchange();break;
 case 'usage':return changeUsage(id);
 case 'usageRefresh':if(await syncMe())refreshPeopleRows();break;
 case 'personPage':peopleRows(id);break;
 case 'archiveOne':case 'recoverOne':return changeOnePerson(id,k==='archiveOne');
 case 'profile':return profile(id);
 case 'register':return profile();
 case 'saveReg':return saveReg();
 case 'ledger':return ledgerView(0,true);
 case 'ledgerPage':return ledgerView(id);
 case 'queryLedger':return ledgerView();
 case 'resetLedger':$('ledgerQ').value='';if($('ledgerDay'))$('ledgerDay').value='';return ledgerView();
 case 'ledgerRow':return ledgerDetail(id);
 case 'saveProfile':return updatePeople({edit:'profile',ids:[id],handler:+$('owner').value,label:$('label').value,watched:true});
 case 'byPerson':W.filters={...W.filters,owner:0,principal:'',platform:'',aid:id};return gotoPage('board');
 case 'selectAll':W.chosen=W.chosen.size===W.pickable.length?new Set():new Set(W.pickable.map(i=>i.id));peopleRows(W.personPage);break;
 case 'bulk':popup('confirm','确认批量修改',`<p>对所选 ${W.chosen.size} 个账号执行「${{watch:'加入采集',unwatch:'退出采集',archive:'归档',recover:'恢复'}[a]}」。历史记录保留。</p>`+wbtn('doBulk:'+a,'确认修改','btn primary'));break;
 case 'doBulk':return updatePeople({edit:a,ids:[...W.chosen]});
 case 'assign':popup('assign','分配访问权限',`<label>为 ${W.chosen.size} 个账号选择可访问成员，登记负责人保持不变<select id="owner">${membersOptions(0)}</select></label>`+wbtn('doAssign','确认分配','btn primary'));break;
 case 'doAssign':return updatePeople({edit:'assign',ids:[...W.chosen],handler:+$('owner').value});
 case 'bulkAdd':popup('register','批量登记',`<label>平台<select id="regP">${platformOptions('tiktok')}</select></label><label>每行一个账号，逗号后可填显示名<textarea id="entries" placeholder="@账号名, 显示名"></textarea></label><p class="sub">按平台和账号名跳过重复。新账号加入采集名单，是否定时执行以采集计划为准。</p>`+wbtn('registerNow','保存账号','btn primary'));break;
 case 'registerNow':return updatePeople({edit:'register',entries:$('entries').value.trim().split(/\r?\n/).filter(s=>s.trim()).map(l=>{let [h,...parts]=l.split(/[,，\t]/);return {platform:$('regP').value,handle:h.trim(),label:parts.join(',').trim()}})});
 case 'member':editMember(id);break;
 case 'saveMember':{
  if($('memPwd').value!==$('memPwd2').value)throw Error('两次输入的密码不一致。');
  await workAPI('member',{id,name:$('memName').value,password:$('memPwd').value,role:$('role')?.value,enabled:$('enable')?.checked});if(id===1)return location.reload();closePanel();return deskPage('members')
 }
 }
}

