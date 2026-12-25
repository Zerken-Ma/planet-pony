from pathlib import Path
here=Path(__file__).resolve().parent
td=here.parent/'TD'/'web'/'static'
orig=here.parent.parent/'docs'/'source'
def read(f):return (td/f).read_text(encoding='utf8')
def write(f,s):(here/f).write_text(s,encoding='utf8')
def sub(s,l,r,x):
    a=s.index(l);b=s.index(r,a+len(l))
    return s[:a]+x+s[b:]
s=read('ark.html')
s=s.replace("style-src 'self'","style-src 'self' 'unsafe-inline'").replace('PathPony · 视频轻微优化','PathPony · 运营工作台')
s=s.replace('</head>','''<link rel="stylesheet" href="./home.css">
<script src="./theme.js" defer></script><script src="./home.js" defer></script>
<script src="./desk.js" defer></script><script src="./studio.js" defer></script>
<script src="./operations.js" defer></script><script src="./keywords.js" defer></script><script src="./splitter.js" defer></script>
</head>''').replace('src="./ark.js"','src="./desktop.js"')
s=sub(s,'<div class="shell">','<header class="head">','''<div id="login">正在打开工作空间…</div>
<div class="shell" id="shell" hidden>
<nav class="rail" id="nav" aria-label="PathPony导航"></nav>
<main id="page"></main>
<main id="work" hidden>
''')
s=s.replace('<div class="toolbar">','<div class="toolbar"><button type="button" class="btn light" data-w="td:src">分步处理</button>')
s=s.replace('<aside class="card lens assistant">','<aside class="card lens assistant" id="assistant">')
s=s.replace('新对话</button>','新对话</button><button data-w="hideAI" class="minor" aria-label="收起小马">—</button>')
s=sub(s,'<div class="talk"','<div class="ask">','''<div class="talk" id="talk"><div id="greeting"></div><div id="messages" aria-live="polite"></div></div>
''')
s=s.replace('data-go="tutorial"','data-w="tour"').replace('发送时会将对话和当前文案交给所选模型。','<span id="privacy">仅在发送时将问题和当前范围的摘要交给所选模型。</span>')
s=s.replace('<dialog id="panel">','''
<div id="guide" hidden></div><dialog id="panel">''')
s=s.replace('PathPony　','PathPony　').replace('<div id="warning"', '''<div id="tdRoutes" role="group" aria-label="视频工具 功能"></div>
<iframe title="视频工具 分步处理工具" id="advancedTD" hidden></iframe>
<div id="warning"''')
s=s.replace('<button class="minor" data-w="tour">重看教程</button>','''<div class="netBar"><label id="netTools" title="自动识别时效问题，也可以指定只搜索公开信息，或关闭外网" hidden>
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c6 5 6 13 0 18-6-5-6-13 0-18Z"/></svg>
<select id="netMode" aria-label="小马联网方式"><option value="auto">自动联网</option><option value="on">联网搜索</option><option value="off">关闭联网</option></select></label>
<button class="minor" data-w="tour">重看教程</button></div>''')
s=s.replace('<div class="aiNote" id="aiStatus"></div>','<div class="ponyStatus"><div class="aiNote" id="aiStatus"></div><button class="minor" type="button" data-pony="chats" id="ponyHistory" aria-label="历史会话和偏好" hidden>历史会话</button></div>')
s=s.replace('<button class="btn primary" data-go="oneClick">','<button class="btn light" data-w="crOutput">导出设置</button><button class="btn primary" data-go="oneClick">')
s=s.replace('</head>', '<link rel="stylesheet" href="./systemdesk.css"><script defer src="./systemdesk.js"></script>\n<link rel="stylesheet" href="./radar.css"><script defer src="./radar.js"></script>\n<link rel="stylesheet" href="./creative.css"><script defer src="./creative.js"></script>\n<link rel="stylesheet" href="./business.css"><script defer src="./business.js"></script>\n</head>')
s=s.replace('</head>', '<link rel="stylesheet" href="./pony.css"><link rel="stylesheet" href="./horizon.css"><script defer src="./seasons.js"></script></head>')
s=s.replace("img-src 'self' data:", "img-src 'self' data: blob:")
s=s.replace('<div id="login">','<div id="seasons" aria-hidden="true"></div><div id="login">')
s=s.replace('<span class="spark"><i data-icon="magic"></i></span><h3>小马 AI 助手</h3>','<img class="maAvatar" src="./pony.webp" alt=""><h3>小马助手</h3>')
s=s.replace('aria-label="收起小马">—','aria-label="收起小马" title="收起为悬浮小马"><i data-icon="panel"></i>')
write('home.html',s)
js=read('ark.js').replace("const promptSetup=()=>!ui.config?.providers?.gemini?.has_key||", "const promptSetup=()=>").replace("const missing=promptSetup()?", "const missing=!ui.config?.providers?.gemini?.has_key?").replace('void boot();','').replace('const id=ui.focus||','const id=conversationID()||').replace("ui.chat.delete(ui.focus||'none')","ui.chat.delete(conversationID()||'none')")
js=js.replace("const tools= f&&terminal(f)", "let tools= f&&terminal(f)").replace(" $('caption').innerHTML=tdCard", """ if(f?.out)tools+=wbtn('handoff','转入精细化制作'+I('arrow',16),'btn primary');
 $('caption').innerHTML=tdCard""")
js=js.replace(" $('aiStatus').textContent=ui.config", " if(W.page!=='td')return;\n $('aiStatus').textContent=ui.config")
js=js.replace("document.addEventListener('drop',e=>{e.preventDefault();","document.addEventListener('drop',e=>{e.preventDefault();if(W.page!=='td')return;")
js=js.replace('TikHub 密钥（仅授权链接下载需要）','TikHub 密钥（四平台采集及授权链接下载）').replace('本地文件无需填写','仅处理本地视频可留空')
js=js.replace("await readSettings();$('userKey')","await readSettings();W.me.configured=!promptSetup();if(W.page!=='td')welcome();$('userKey')")
js=js.replace("if(!$('panel').open)$('panel').showModal();","if(!$('panel').open)$('panel').showModal();$('panel').scrollTop=0;")
js=js.replace("if(!r.ok||(!v.ok&&!v.waiting)){","if(!r.ok||(!v.ok&&!v.waiting)){\n   if(r.status===403&&window.workspaceReady&&path!=='/api/work/init')void verifySession();")
ui=(orig/'ui.js').read_text(encoding='utf8')
write('theme.js',ui[ui.index('function plat('):ui.index('const act=')])


logo=Path(__file__).resolve().parent/'theme.js'
logo.write_text(logo.read_text(encoding='utf8').replace('url(#insta)','#dc3273'),encoding='utf8')

def replace_control(a,b):
    global js
    assert a in js,a
    js=js.replace(a,b)
replace_control("async function submit(){","async function submit(localOnly=false){")
replace_control("const r=await send('/api/autoflow',links?{share_urls:items}:{local_paths:paths});","const r=await send('/api/autoflow',links?{share_urls:items}:{local_paths:paths,video_only:localOnly});")
replace_control("case 'start':await submit();break;", "case 'localOnly':await submit(true);break;case 'start':await submit();break;")
replace_control('仅处理有权使用的素材。', '仅处理有权使用的素材。选择「一键全流程」时，')
replace_control('链接先经 TikHub 下载。','链接先经 TikHub 下载。')
replace_control('请先设置个人模型服务。','一键全流程需在偏好设置中选配视觉模型。')
replace_control("一键文案和小马需要个人模型服务。分步处理可单独优化。","可直接导入视频在本机优化。生成文案和使用小马需配置个人模型服务。")
replace_control('<a href="./index.html">改用分步处理</a><div class="fill"></div>', '''<a href="./index.html">分步处理</a><div class="fill"></div>${links?'':btn('localOnly','仅本机优化','btn light')}''')
replace_control(" const names=[f&&!f.local",''' const localOnly=f?.video_only;
 const names=[f&&!f.local''')
replace_control(" const completed=i===4?",''' const skipped=localOnly&&(i===2||i===3);
   if(skipped)status[i]='已跳过';
   const completed=skipped?false:i===4?''')
replace_control("const current=i===idx&&!completed;", "const current=i===idx&&!completed&&!skipped;")
replace_control("row?'重新生成':'重试生成文案'", "row?'重新生成':f.video_only?'生成文案':'重试生成文案'")
replace_control(" case 'regenerate':await another(f,s,true);break;", " case 'regenerate':if(!ui.config?.providers?.gemini?.has_key){ui.back=false;setup();break}if(f?.video_only&&!confirm('将把该视频或关键帧发送至个人模型服务，用于理解和生成文案。继续吗？'))break;await another(f,s,true);break;")
replace_control(" if(row&&!tr)void translate",''' if(f?.video_only&&!row){
    const help=document.querySelector('.tdEn');if(help)help.textContent=f.out?'视频已在本机优化。需要英文和译文时，点击下方「生成文案」。':terminal(f)?'本次本机优化未完成，可重新导入。':'正在本机处理视频，不会上传素材。';
 }
 if(row&&!tr)void translate''')

replace_control('<div class="bar"><a href="./index.html">分步处理与更多选项', '''<div class="sub"><button class="minor" type="button" data-go="checkSaved" id="checkSaved">验证已保存的连接</button>　仅请求模型文字和账户状态，不上传视频或业务记录。<div aria-live="polite" id="checkResult"></div></div>
 <div class="bar"><a href="./index.html">分步处理与更多选项''')
replace_control(" case 'save':await saveSettings();break;"," case 'checkSaved':await verifyChannels();break;case 'save':await saveSettings();break;")
replace_control("r.status===403?'服务已重启，请刷新页面。':v.error", "r.status===403?(v.error||'登录已失效，请重新进入PathPony。'):v.error")



replace_control("context:{english:row?.caption,translated:row?.translations", "context:manualRequest()||{english:row?.caption,translated:row?.translations")
replace_control("case 'manual':location.href='./index.html';", "case 'manual':await routeTD('src');")
replace_control("if(W.page!=='td')return;\n $('aiStatus')","if(W.page!=='td'||tdSection()!=='quick')return;\n $('aiStatus')")
replace_control("ui.back=false;prepare();","ui.back=false;if(tdSection()!=='quick')await routeTD('quick');prepare();")

replace_control("if(W.page!=='td')return;if(!ui.submitting", "if(W.page!=='td'||tdSection()!=='quick')return;if(!ui.submitting")
replace_control("if(ui.back===true){","if(originalTD())await originalTD().reload();if(ui.back===true){")
replace_control("case 'open':ui.focus=arg;", "case 'open':if(tdSection()!=='quick')await routeTD('quick');ui.focus=arg;")
js=sub(js,"async function readSettings(){","function prepare(",'')
replace_control("case 'checkSaved':", """case 'connectAI':await configureModels('connect');break;
 case 'removeAI':await configureModels('clear');break;
 case 'useDefault':resetChoices();break;
 case 'checkSaved':""")
replace_control("if(f?.out)tools+=", "if(f?.out&&canTD())tools+=")
replace_control("$('caption').innerHTML=tdCard", "if(f&&terminal(f))tools+=creativeTools(f); $('caption').innerHTML=tdCard")
replace_control("if(row&&!tr)void translate", "if(row&&!tr&&!promptSetup())void translate")
replace_control("status:row?(tr?.state||'loading')", "status:row?(tr?.state||(promptSetup()?'failed':'loading'))")
replace_control("case 'another':await", "case 'another':if(promptSetup()&&s.at+1>=s.rows.length){ui.back=false;setup();break}await")
replace_control("case 'retryTranslation':row", "case 'retryTranslation':if(promptSetup()){ui.back=false;setup();break}row")
assert "ui.config.providers[ui.config.writer_provider].model" not in js
replace_control("${esc(nameOf(f))}</b><span>", "${esc(nameOf(f))}${modelStamp(f)}</b><span>")
replace_control("${esc(nameOf(f))}</h4>", "${esc(nameOf(f))}</h4>${modelStamp(f)}")
replace_control("if(!ui.submitting){$('panel').close()", "if(!ui.submitting&&!ui.aiBusy){$('panel').close()")
replace_control("if(ui.submitting)e.preventDefault()", "if(ui.submitting||ui.aiBusy)e.preventDefault()")
replace_control("if(ui.submitting)return;\n switch(k)", "if(ui.submitting||ui.aiBusy)return;\n switch(k)")
replace_control("case 'close':closePanel();", "case 'close':if(ui.dialog==='config'&&ui.back){ui.back=false;prepare(ui.source);break}closePanel();")
replace_control("$('send').disabled=convo.busy;", "$('send').disabled=convo.busy||!canTD();")
js=sub(js,'`<button class="drop" data-go="create">',':`<div class="drop"><span>',"quickInputs()")
replace_control(":'<div class=\"sub\">选好视频后，一键完成画面优化、视频理解、英文文案和粤语翻译。</div>'",":''")
replace_control("!f||!f.out?btn('oneClick',I('magic')+'一键全流程','btn primary'):''","''")
replace_control("ui.group=r.ids;","ui.group=r.ids;if($('quickLink'))$('quickLink').value='';")
replace_control("return {caption:result.caption,tags", "return {original:payload.original,caption:result.caption,tags")
replace_control("tdCard({english:row?.caption","tdCard({source:sourcePane(f,s,row,lang),english:row?.caption")
replace_control(" case 'file':case 'links':",""" case 'pickLocal':$('localChooser').click();break;
 case 'quickLinkStart':ui.back=false;prepare('links');if(!$('links').value.trim())$('links').focus();break;
 case 'dlOnly':await openDownloadPanel();break;
 case 'editOriginal':editOriginal(f,s);break;
 case 'submitOriginal':await submitOriginal(f,s);break;
 case 'sourceEnglish':if(s){s.showOriginalEnglish=!s.showOriginalEnglish;paint()}break;
 case 'retryOriginal':if(promptSetup()){ui.back=false;setup();break}if(s){s.sourceRequested=true;sourceState(f,s,row).translations.delete(lang);paint()}break;
 case 'copyOriginal':{
   const source=sourceDisplay(f,s,row,lang);if(!source)return;
   try{await navigator.clipboard.writeText(source);flash('已复制原文'+(s.showOriginalEnglish?'英文':sourceLanguageName(lang))+'译文')}
   catch{popup('copy','选中后复制','<textarea id="selected" readonly>'+esc(source)+'</textarea>');$('selected').select()}break
 }
 case 'file':case 'links':""")
replace_control('<span class="mini" id="videoState">','${f?.out?wbtn(\'td:dl\',\'链接下载\',\'minor\'):\'\'}<span class="mini" id="videoState">')
replace_control("case 'create':case 'oneClick':ui.back=false;if(tdSection()!=='quick')await routeTD('quick');prepare();break;", "case 'create':case 'oneClick':ui.back=false;if(tdSection()!=='quick')await routeTD('quick');prepare(k==='oneClick'&&$('quickLink')?.value.trim()?'links':'file');break;")
replace_control("ui.group=r.ids;if($('quickLink'))$('quickLink').value='';", "ui.group=r.ids;if($('quickLink'))$('quickLink').value='';")
replace_control("if(active())session(active()).lang=e.target.value;", "if(active()){const s=session(active());s.lang=e.target.value;s.showOriginalEnglish=false;s.sourceRequested=true}")
replace_control(" if(row&&!tr&&!promptSetup())void translate",""" if(f&&s&&(originalRaw(f,s,row)||originalEnglish(f,s,row))&&!s.showOriginalEnglish&&!promptSetup()&&(!f.archived||s.sourceRequested))void ensureOriginalTranslation(f,s,row,lang);
 if(row&&!tr&&!promptSetup())void translate""")
js+='\n'+(here/'tdquick.js').read_text(encoding='utf8')
js=sub(js,'function chatView(){','function teach(i){',(here/'livechat.js').read_text(encoding='utf8')+'\n')
replace_control("ui.chat.delete(conversationID()||'none');chatView();","ponyNext();")
js+='\n'+(here/'wardrobe.js').read_text(encoding='utf8')+'\n'+(here/'agentchat.js').read_text(encoding='utf8')

write('desktop.js',js+'\n'+(here/'people.js').read_text(encoding='utf8')+'\n'+(here/'history.js').read_text(encoding='utf8')+'\n'+(here/'channels.js').read_text(encoding='utf8'))


# Keep the product navigation and consent notice when rebuilding.
entry=Path(__file__).resolve().parent/'home.html'
page=entry.read_text(encoding='utf8').replace('PathPony　·　画面优化、视频理解与文案','仅限原创或已授权素材。拒绝用于视频搬运、侵权转载或规避平台审核。')
if './lab.js' not in page:
    page=page.replace('</head>','<link rel="stylesheet" href="./lab.css"><script defer src="./lab.js"></script></head>')
entry.write_text(page,encoding='utf8')
