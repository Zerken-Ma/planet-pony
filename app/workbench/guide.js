'use strict';
// Both tutorial entry points open the same role-aware, local guide. Tasks contain
// only navigation targets. Creating jobs and submitting forms stay with the user.
function tutorialTasks(){
 const tasks=[],detail=!W.me.summaryOnly,owner=boss(),admin=owner&&W.me.collector;
 const add=(group,icon,title,path,steps,note,page,spot='',tab='',sample='')=>tasks.push({group,icon,title,path,steps,note,page,spot,tab,sample});
 if(!detail)add('看数据','board','查看团队汇总','数据看板 / 团队汇总',[
 '按日、周或月切换，核对标题下的起止时间。','对照净涨粉、新增播放和发布作品，先看变化，再看团队规模。','遇到空项，记下周期和指标，联系管理人员核对采集。'
 ],'当前只开放团队汇总。横线表示缺少有效记录，账号与作品明细需要另外授权。','board','.sdGrid');
 if(detail){
 add('看数据','board','从看板读懂一天','数据看板 / 日、周、月 / 筛选',[
 '先看标题下的起止时间。按北京时间 08:00 结算，周三切周，每月最后一个周三切月。','选平台，点「筛选」限定负责人、账号或截止日。回到全部范围时记得清除这些条件。','先看总净涨粉和本期新增播放，再看下方的粉丝、作品和发布量。点主卡查看构成与缺项。'
 ],'总净涨粉包含新进账号贡献，涨粉率只用两端可比账号计算。筛选只改变你本机看到的范围。','board','#platformTabs');
 add('看数据','trend','把趋势拉回往期','数据看板 / 趋势时间范围 / 双趋势图',[
 '日、周、月默认展示截至所选结算日的全部历史。指向任一点，同时查看涨粉和播放。','点「近 8 天」放大日趋势，拖动图底选区或按住 Shift 滚轮回看。点「全部」恢复全景。','点图右上角放大，按日期查明细。周、月也可以在顶部选「档期内逐日」。'
 ],'看趋势时，底部选区只移动图表。要让榜单和指标一起切期，请在明细里点日期或调整看板截止日。','board','#curve');
 add('看数据','medal','查账号和作品排名','数据看板 / 账号涨粉榜 / 作品播放榜',[
 '向下找到账号涨粉榜、作品播放榜和账号播放榜。用榜头左右箭头切期，上下滚动查看更多名次。','点账号榜表头「总净涨粉」旁的日期，查看近 7 天或自选范围。小图虚线为零，末端圆点标出最近有效值。','切换作品榜的新增、累计和本期新作视角。点名称去主页或原作，点行尾箭头查记录。'
 ],'小图的日期只作用于该列。缺测会断线，零增长才会贴着零线。榜单的局部筛选也要单独检查。','board','#ranks');
 add('看数据','help','解释缺采与播放待核','数据看板 / 总净涨粉、作品新增播放 / 数据校对',[
 '点总净涨粉卡，在未计入列表按原因找账号。点主页链接确认账号状态，再看期初和期末证据。','点播放卡查看待核作品。先分清发布时间缺失、播放回退和缺少有效快照。','新作用期末有效播放，往期只算期末前 30 天内发布作品的区间增量。用两项明细核对本期新增播放。'
 ],'粉丝字段为空、没有新作、播放为零是不同情况。只有有效的两端记录才能证明往期作品没有增长。','board','#tiles');
 add('看数据','chart','比较负责人和内容表现','经营分析 / 负责人 / 环比与对比',[
 '用「筛选」统一平台和时间，再在「负责人」看总量、参与账号和单账号表现。','切到「作品与爆款」「题材标签」或「平台」，用「指标说明」核对样本和分母。','到「环比与对比」选另一个档期。需要交付时检查范围，再点「完整 Excel」。'
 ],'比较时先看样本覆盖和账号数量。新增播放只计算所选期内的贡献，累计播放还包括更早的播放。','biz','.bzTabs','bzTab:owners');
 add('看数据','table','把问题变成跟进任务','经营分析 / 数据健康 / 行动跟进',[
 '打开「数据健康」，按异常类型看涉及的账号和作品。','切到「行动跟进」，选一条建议点「加入跟进」。','回到相同范围核对后续表现，再点「标记已复盘」。'
 ],'任务保存在本人工作区。加入跟进不会替你发布内容。','biz','#bzBody','bzTab:health');
 add('看数据','users','按负责人找账号','账号管理 / 全部负责人 / 全部登记',[
 '先选平台，再按负责人筛选，也可直接搜名称或平台账号。','在「全部登记」下拉菜单切换「纳入看板」「待核对」或「已归档」。',owner?'仅改名可在「资料」中更新主页，采集时核对平台 ID。换新号应归档旧号，再单独登记。':'找不到时先清除筛选，再请所有者核对登记状态和你的可见范围。'
 ],'点「资料」可查看团队登记。登录信息需逐项点「查看」，30 秒后自动隐藏。数据看板的访问范围单独设置。','people','#personOwner');
 add('找选题','globe','核对 72 小时热词','数据看板 / 近期热词 / 全部热词',[
 '从看板顶部打开「全部热词」，选择要看的平台。','对照原文和中文，核对榜单时间与采集时间。','记录关键词、平台和日期，结合账号题材筛选选题。'
 ],'四个平台的榜单来源不同。缺榜时，先核对来源时间，别把旧榜当作今天的排行。','board','#keywordStrip');
 }
 if(canTD()){
 add('看数据','file','读日报、周报和月报','每日分析 / 关联负责人 / 往期报表',[
 '选日报、周报或月报，用日期旁箭头翻到要复盘的一期。','点「关联负责人」，按登记表中的姓名匹配个人账号。先核对匹配数量，再看个人表现。','对照涨粉和播放变化、贡献账号、作品与采集异常，挑一条建议跟进。'
 ],'关联姓名不能增加查看权限。历史报表有生成时间和版本，补采后的看板可能已经更新。','analysis','#editions');
 add('找选题','spark','从热门作品找同类素材','选题雷达 / 热门作品 / 找同类素材',[
 '先从「讨论热度」或「上升词」找方向，点关联作品数查看样本依据。','到「热门作品」按平台、题材或地区筛选，点「详情」核对播放、授权与使用次数。','在「找同类素材」先做本地筛选。找到合适的作品，打开详情点「收藏到素材库」。'
 ],'热度来自可见样本。管理员启用后，联网抖音搜索会计费，关键词和候选记录可能对团队可见。','radar','.rdTabs','rdTab:posts');
 add('找选题','history','追踪对标账号','选题雷达 / 对标监测',[
 '查看近期提醒，关注新作破万或新增万播的作品。','在对标作品中点「详情」，核对来源、发布时间和最近观察时间。',admin?'要添加账号，填写公开账号名、平台、题材与地区。先核实定时监测设置和费用。':'需要增加对标账号时，将公开主页和选题理由交给本机所有者。'
 ],'对标作品用于观察，不能算作团队自有账号的业绩。','radar','.rdTabs','rdTab:watch');
 add('做视频','folder','收藏、查重并转入视频工具','素材库 / 新增素材 / 转入视频工具',[
 '添加公开作品链接或本机视频，填写题材、负责人、目标账号和授权依据。','先查「有相似素材」及历史转入次数，确认可用范围再勾选授权，点「保存素材」。','本人素材点「转入视频工具」。共享条目先「另存为我的」，核对权限并关联可用视频。'
 ],'共享资料不包含本机视频文件。外部链接是否能直接转入取决于来源，必要时选已授权的本地文件。','materials','#crFilter');
 add('做视频','magic','用 视频工具 快速做成片','视频轻微优化 / 导出设置 / 一键处理',[
 '在「新建任务」和「一键全流程」之间点「导出设置」，选择本人可写的文件夹。','在「一键处理」选择本地视频或粘贴已授权的链接，核对素材后启动「一键全流程」。','按进度检查画面优化、视频理解和文案。完成后预览成片，从输出目录取文件，或转入精细化制作。'
 ],'改导出位置只影响后续任务。一键全流程会将视频或关键帧发给配置的个人模型，可能产生费用。','td','[data-w="crOutput"]','td:quick');
 add('做视频','copy','分步处理、改文案与译文','视频轻微优化 / 素材与批量 / 画面设置',[
 '用「素材与批量」选片，到「画面设置」确认输出目录和处理方式，再手动开始。','需要文案时使用「文案与标签」。一键处理页可查看英文和译文，默认译文为粤语。','在推荐文案区切换语言或点「换一条」，核对人名和事实。可从「处理记录」找回任务。'
 ],'只想在本机处理时完成优化即可。调用视频理解、文案或翻译前，核对模型配置与素材授权。','td','#tdRoutes','td:src');
 add('做视频','clap','剪镜头并审片','精细化制作 / 新建项目 / 合成成片',[
 '从 视频工具 成品转入，或点「新建项目」导入视频。','播放至需要的位置，点「按当前帧拆分」。调整起止、顺序和静音，先预览再「保存修改」。','点「合成成片」，完成后点「审片」。检查画面、声音及字幕，再下载确认过的版本。'
 ],'修改后要重新合成并核对版本。离开项目或打开其他工具前，先保存正在编辑的内容。','studio','[data-w="st_new"]');
 add('做视频','panel','用画布编排分镜','精细化制作 / 人物与动作画布 / 新建画布',[
 '新建或打开画布，分别准备人物、场景等参考素材。','从参考素材连向分镜，在分镜里填写动作、构图和时长，再从分镜连向成片。','核对底部「分镜顺序」，点「保存」。需要交付分镜单时，在「导出」里选「保存并导出分镜单」。'
 ],'只导出接入成片的分镜。分镜单用于交接方案，参考文件保留在本机。','studio','[data-w="crNodes"]');
 add('做视频','video','给人物做动作迁移','精细化制作 / 动作迁移 / 三组分镜',[
 '新画布默认勾选授权，请先核实素材使用范围。用「批量选视频」分配最多 3 段动作，再点「统一人物图」。也可从「最近素材」挑选或逐组拖入。','默认取前 5 秒。「更多设置」可改分镜、时段和音轨。本机裁剪用「准备素材」，可看片段或导入成片。','可直接点「单组生成」或「生成选中组」，自动裁剪后弹出上传和计费确认。生成后同步对比，写入分镜或转入剪辑。'
 ],'RunningHub 在线生成需上传并按 Token 收费，片段 4 至 15 秒，目标 720p。未配服务端密钥时仅在专用输入框填写。','studio','#moConsent','crMotion');
 add('用小马','edit','粘贴截图，整理成 Excel','小马分析助手 / 图片 / 做表格',[
 '在右侧小马会话点图片按钮，或直接在输入框粘贴截图。最多放 3 张，检查缩略图并移除无关图片。','点「做表格」，写清列名和单位，也可以只提供文字。例如“按日期、账号、播放量分列，缺失值留空”。','发送后核对预览中的名称、日期、小数和空值，确认后下载 Excel。普通回复里的表格也支持下载。'
 ],'图片会发送至已配置的识图模型。请先遮盖敏感信息。模型可能读错数字，请对照原图核验。','assistant','#ask','','把截图整理成 Excel，按日期、账号、平台、播放量、粉丝数分列。看不清的单元格留空，在备注列标记待核。');
 add('用小马','edit','让小马写短视频脚本','小马助手 / 新对话 / 分镜脚本',[
 '说明平台、观众、时长和想让观众做什么，再补充能拍到的场景和不能说的内容。','要求小马写出开场、分镜时间、画面、口播与字幕。可把下方示例带入输入框，改好再发送。','通读一遍，核对时长、事实和素材授权。让小马只重写不满意的镜头。'
 ],'示例只填入空白输入框，不会自动发送。已有草稿会保留。','assistant','#ask','','给新手咖啡爱好者写一条 20 秒竖屏短视频脚本，主题是冰咖啡不变淡。用家里能拍的材料，开头 2 秒展示反差。按秒列出画面、口播、字幕，结尾邀请观众分享做法。');
 if(detail)add('用小马','bulb','向小马追问数据依据','数据看板 / 小马助手 / 历史会话',[
 '先选好平台、周期和负责人。点悬浮小马唤回助手，新问题可以另开对话。','提问时写清楚指标、对比范围和希望的输出。查看回复里的引用，回到看板核实。','点「历史会话」找回讨论，在「个人偏好」保存希望小马记住的表达方式。'
 ],'发送时会将问题和当前范围的摘要、部分明细交给所选模型。不要在问题里粘贴密钥。','board','#ask','assistant','按当前看板给我列出总净涨粉贡献最大的三个账号，拆开存量和新进贡献，说明缺采会怎样影响判断。');
 add('用小马','set','连接个人模型','偏好设置 / 模型服务 / 默认模型 ID',[
 '从「模型服务」选择服务商或自定义接口，核对地址和协议。远程服务需要个人 API Key。','点击「获取模型列表」选择默认模型，或直接填写模型 ID。只用文字时填这一个模型就够了。','看图或分析视频时，展开「按功能选模型」指定视觉模型。点击「保存并启用」，验证通过后生效。'
 ],'验证和后续调用可能计费。密钥只填入专用设置，避免放进会话、反馈或截图。','settings','#myAI');
 }
 if(admin){
 add('团队协作','db','查回执并定向补采','数据采集 / PathPony采集记录 / 查看回执',[
 '先看采集计划和执行记录，确认同一批任务是否仍在运行。','打开对应批次的「查看回执」，展开原因与轮次，核对采样时间、粉丝和作品有效数。','仍有失败或缺项时，使用可用的「只补采缺项」，核对范围后再确认。完成后回看回执。'
 ],'TikHub 请求可能计费。补采保留真实采样时间，不会把旧时点的数据凭空补齐。','capture','#beginCapture');
 add('团队协作','table','核对调用和账单','选题雷达 / 用量与费用',[
 '选择天数，按调用量、耗时或未成功次数排序。','展开请求明细，核对来源和平台账单。未定价的请求单独检查。','需要变更监测或重抓时，在「采集与费用设置」核对具体项目。'
 ],'失败请求也可能计入调用量。已核对费用覆盖对应估算，不能重复加总。','radar','.rdTabs','rdTab:cost');
 }
 if(owner){
 add('团队协作','users','分配本机成员权限','成员管理 / 新增成员 / 系统管理',[
 '先在「管理所有者」设置密码并妥善保管，再点「新增成员」。','选择运营或只读角色。到「系统管理 → 查看权限」设置可见范围。','请成员使用自己的身份登录，核对能查看的账号和可用工具。'
 ],'填写负责人姓名也不会自动授予访问权。','members','[data-w="member:0"]');
 add('团队协作','shield','检查故障与备份','系统管理 / 运行状态 / 备份恢复',[
 '在「运行状态」核对有效采集和本机备份的时间。','到「备份恢复」选择恢复点，点「校验与预览」检查范围、日期与记录数量。','必要时在「操作日志」追查变动，查看操作时间和涉及的记录。'
 ],'恢复可能覆盖现有记录。先保留当前副本，再核实恢复点和影响范围。','systemdesk','#sdBody','sdTab:health');
 add('团队协作','calendar','核对结算与目标','经营分析 / 结算与修订 / 目标',[
 '先在看板确认结算期、可见账号和缺项，再查「结算与修订」中的历史版本。','核对实际采样和证据，需要更正时记录变更依据。','在「目标」选择范围和指标，按已确认的运营目标填入数值。没有目标就留空。'
 ],'已冻结报表保留当时的计算结果。复盘时先看版本，避免混用实时修订后的数字。','biz','.bzTabs','bzTab:history');
 }
 add('团队协作','bulb','匿名提建议并看进度','吐槽建议 / 匿名提交 / 反馈记录',[
 '写明在哪个页面、做了什么、遇到什么情况，以及希望怎样改进。','检查内容后点「匿名提交」。记下提交时间，方便回查。','在「反馈记录」按未处理、正处理或已处理筛选。待投递时先检查连接，再刷新。'
 ],'本机成员能看到内容和提交时间。不要填写姓名、账号、密钥或敏感业务信息。','feedback','#sdText');

 return tasks
}
function tour(open){
 const host=$('guide');
 if(open<0){host.querySelector('dialog[open]')?.close();host.hidden=true;W.tour=-1;return}
 if(!W.me?.user||W.tour>=0||$('panel')?.open)return;
 const tasks=tutorialTasks(),groups=['全部',...new Set(tasks.map(t=>t.group))];
 const role=W.me.collector?'本机所有者':({owner:'本机所有者',staff:'运营成员',reader:'只读成员'})[W.me.user.role];
 const fromChat=document.activeElement?.closest('#assistant');
 let current=tasks.find(t=>t.page===(fromChat?'assistant':W.page))||tasks[0];
 let category='全部',visible=tasks,busy=false;
 host.innerHTML=`<dialog id="tourBook" aria-labelledby="tourHeading">
 <header><i>${I('help',23)}</i><h2 id="tourHeading">新手教程</h2><span>${role}${W.me.summaryOnly?' · 仅团队汇总':''}</span>
 <button type="button" id="tourExit" aria-label="关闭教程" title="关闭教程 (Esc)">${I('close',20)}</button></header>
 <div class="tourTools"><label>${I('search',19)}<input id="tourSearch" type="search" autofocus autocomplete="off" placeholder="搜任务、页面或关键词" aria-label="搜索教程"></label>
 <div id="tourGroups" role="group" aria-label="按任务筛选">${groups.map((x,i)=>`<button type="button" data-group="${i}">${x}</button>`).join('')}</div></div>
 <div class="tourSplit"><section class="tourIndex"><small aria-live="polite" id="tourTotal"></small>
 <div id="tourList" role="navigation" aria-label="教程目录"></div></section>
 <section class="tourRead"><div id="tourInfo"></div><footer><span id="tourPosition"></span>
 <button type="button" id="tourPrev" aria-label="上一项" title="上一项">${I('back',16)}</button>
 <button type="button" id="tourNext" aria-label="下一项" title="下一项">${I('chev',16)}</button>
 <button type="button" id="tourGo"></button></footer><div id="tourMsg" role="status"></div></section></div></dialog>`;
 const book=$('tourBook'),search=$('tourSearch'),list=$('tourList'),info=$('tourInfo'),go=$('tourGo');
 const close=()=>{if(host.contains(book))tour(-1)};
 function show(task,focus=false){
  current=task;
  W.tour=Math.max(0,tasks.indexOf(task));
  const at=visible.indexOf(task);
  $('tourMsg').textContent='';
  $('tourPosition').textContent=task?(at+1)+' / '+visible.length:'';
  $('tourPrev').disabled=!task||at===0;$('tourNext').disabled=!task||at===visible.length-1;
  list.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-current',String(i===at)));
  const active=list.children[at];
  if(active){active.scrollIntoView({block:'nearest'});if(focus)active.focus({preventScroll:true})}
  go.hidden=!task;
  if(!task){
   info.innerHTML='<div class="tourEmpty">'+I('search',28)+'<h3>没有匹配的教程</h3><p>试试更短的词，或切换分类。这里只列出当前角色可用的功能。</p><button id="tourClear" type="button">查看全部教程</button></div>';
   return
  }
  const path=task.path.split(' / ');
  info.innerHTML=`<div class="tourTrail">${path.map(esc).join(I('chev',13))}</div><h3>${esc(task.title)}</h3>
  <ol>${task.steps.map(s=>'<li>'+esc(s)+'</li>').join('')}</ol>
  ${task.sample?'<div class="tourExample"><b>试着这样问</b><p>'+esc(task.sample)+'</p></div>':''}
  <aside>${I('bulb',18)}<p>${esc(task.note)}</p></aside>`;
  info.scrollTop=0;
  go.innerHTML=(task.sample?'带示例去小马':task.tab==='crMotion'?'前往动作迁移':'前往'+esc(path[0]))+I('arrow',16);
 }
 function filter(preferred){
  const words=search.value.toLowerCase().trim().split(/[\s，、]+/).filter(Boolean);
  visible=tasks.filter(t=>{
   if(category!=='全部'&&category!==t.group)return false;
   const body=[t.title,t.path,t.group,...t.steps,t.note,t.sample].join(' ').toLowerCase();
   return words.every(w=>body.includes(w)||(/^[\u4e00-\u9fff]{3,10}$/.test(w)&&[...w].every(ch=>body.includes(ch))))
  });
  $('tourGroups').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(category===groups[i])));
  $('tourTotal').textContent=(words.length?'匹配结果':'任务目录')+'  ·  '+visible.length;
  list.innerHTML=visible.map((t,i)=>`<button type="button" data-lesson="${i}">${I(t.icon,17)}<span>${esc(t.title)}</span>${I('chev',14)}</button>`).join('');
  show(visible.includes(preferred)?preferred:visible[0])
 }
 async function jump(task){
  if(!task||busy)return;
  const msg=$('tourMsg');
  if(ui.submitting){msg.textContent='正在导入，请完成当前操作后再跳转。';return}
  if(!tutorialTasks().some(v=>v.title===task.title)){msg.textContent='可见范围已变化，请重新打开教程。';return}
  if(task.page==='settings'){close();ui.back=false;await setup();document.querySelector(task.spot)?.scrollIntoView({block:'nearest'});return}
  const assistant=task.page==='assistant'||task.tab==='assistant',motion=task.tab==='crMotion';
  if(motion&&W.dirty){msg.textContent='请先保存当前项目，再进入动作迁移。';return}
  if(motion&&(window.arkBusy()||document.querySelector('#moRoom[aria-busy="true"],[data-w="st_render"]:disabled')||$('cbStatus')?.textContent==='处理中…')){
   msg.textContent='当前任务还在进行，请完成后再打开动作迁移。';return
  }
  if(W.page==='studio'&&task.page==='studio'&&!document.querySelector(task.spot)&&W.dirty){
   msg.textContent='请先保存当前项目，再从制作项目列表进入。';return
  }
  busy=true;go.disabled=true;book.setAttribute('aria-busy','true');msg.textContent='正在打开…';
  try{
   if(task.page!=='assistant'&&(W.page!==task.page||task.page==='studio'&&!document.querySelector(task.spot))){
    await gotoPage(task.page);
    if(!book.open)return;
    if(W.page!==task.page){msg.textContent='已留在当前页面，编辑内容保留。';return}
   }
   if(motion){
    // Reuse the pairing view without replacing current slots or confirming consent.
    if(!$('moRoom'))await onWork('crMotion');
    else if(!$('moRoom').querySelector('.moGrid'))$('moRoom').querySelector('[data-mo="groups"]')?.click();
    if(!$('moRoom')){msg.textContent='请先保存当前项目，再从精细化制作打开动作迁移。';return}
   }else if(!assistant&&task.tab){
    const target=document.querySelector('[data-w="'+task.tab+'"]');
    if(target&&!target.disabled)await onWork(task.tab)
   }
   if(!book.open)return;
   close();
   if(assistant){
    displayAI(true);
    const input=$('ask'),c=talk();
    if(c.ready&&!c.busy&&!input.value&&!c.draft){
     input.value=task.sample;c.draft=task.sample;input.dispatchEvent(new Event('input',{bubbles:true}))
    }else flash(c.ready?'已保留原会话和草稿。':'正在恢复会话，请稍后再试。')
   }
   const spot=document.querySelector(task.spot);
   if(spot?.getClientRects().length){
    spot.scrollIntoView({block:'nearest',inline:'nearest'});
    if(spot.matches('button,input,textarea,select'))spot.focus({preventScroll:true});
    spot.classList.add('tourTarget');setTimeout(()=>spot.classList.remove('tourTarget'),2400)
   }
  }finally{busy=false;go.disabled=false;book.removeAttribute('aria-busy')}
 }
 search.oninput=()=>{if(search.value.trim())category='全部';filter()};
 book.oncancel=e=>{e.preventDefault();close()};
 book.onkeydown=e=>{
  e.stopPropagation();
  if(e.isComposing)return;
  if(e.key==='Escape'){e.preventDefault();close();return}
  if(busy||!visible.length)return;
  if(e.target===search&&e.key==='Enter'){e.preventDefault();show(current,true);return}
  if((e.target===search||list.contains(e.target))&&['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault();
   const i=visible.indexOf(current)+(e.key==='ArrowDown'?1:-1);
   show(visible[Math.min(visible.length-1,Math.max(0,i))],e.target!==search)
  }
 };
 book.onclick=e=>{
  const b=e.target.closest('button');
  if(!b||b.disabled)return;
  if(b.id==='tourExit'){close();return}
  if(busy)return;
  if(b.id==='tourClear'||b.dataset.group!=null){
   category=groups[Number(b.dataset.group||0)];search.value='';filter();
   if(b.id==='tourClear')search.focus()
  }else if(b.dataset.lesson!=null)show(visible[+b.dataset.lesson]);
  else if(b.id==='tourPrev'||b.id==='tourNext')show(visible[visible.indexOf(current)+(b.id==='tourNext'?1:-1)]);
  else if(b===go)jump(current).catch(err=>{if(book.open)$('tourMsg').textContent=err.message;else flash(err.message)})
 };
 host.hidden=false;book.showModal();filter(current);search.focus()
}

export { tour };
