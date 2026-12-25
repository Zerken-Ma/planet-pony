'use strict';
// Exercise the shipped browser entry against a disposable, offline workspace.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

async function check(page) {
  const go = key => page.locator('#nav [data-w="page:'+key+'"]').click();
  const click = key => page.locator('[data-experiment-action="'+key+'"]').first().click();
  await page.waitForSelector('#platformTabs');
  assert.equal(await page.locator('#seasons,#landscape,.headScene').count(),0);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundImage),'none');
  async function capture(file) {
    if (!process.argv.includes('--screenshots')) return;
    await page.locator('#toast').waitFor({state:'hidden'});
    await page.waitForTimeout(800);
    await page.screenshot({path:path.join(__dirname,'docs',file+'.png')});
  }
  await capture('overview');
  // A failed refresh must be recoverable, without a reload or a second login.
  await page.route('**/api/work/report', route=>route.fulfill({
    status:200,json:{ok:false,error:'offline-fixture'}
  }),{times:1});
  await page.locator('[data-w="refreshBoard"]').click();
  await page.getByText('offline-fixture',{exact:false}).first().waitFor();
  await page.evaluate(()=>gotoPage('board'));
  await page.locator('[data-w="captureKeys"]').first().click();
  await page.locator('#youtubeKey').waitFor();
  await page.locator('[data-go=close]').first().click();
  await go('systemdesk');
  await page.waitForSelector('#sdBody');
  assert.doesNotMatch(await page.locator('#page').innerText(),/版本管理|签名补丁|团队同步/);
  await go('lab');
  await click('plan');
  const fields = {title:'小马的云端邮局',experiment:'云海来信 · 第一镜',account:'@pony.studio',
    subject:'奇幻冒险',region:'北美',A:'先给信封特写',B:'先给小马腾空的全景'};
  for (const [k,v] of Object.entries(fields))
    await page.locator('.ponyEditor [name="'+k+'"]').fill(v);
  await page.locator('.ponyEditor [type=submit]').click();
  await page.getByText('还没有播放读数').waitFor();
  await click('brief');
  for (const text of [fields.A,fields.B]) assert((await page.locator('#ask').inputValue()).includes(text));
  await page.locator('#ask').fill('');
  await go('release');
  await page.waitForSelector('#ponyBody tbody tr');
  assert.equal(await page.locator('#ponyBody tbody tr').count(),2);
  await page.evaluate(async()=>{
    const {items}=await workAPI('lab',{action:'list'});
    for(const r of items) {
      const a=r.variant==='A';
      for(let i=0;i<8;i++) {
        const views=(a?[15800,12700,17300,16100,14800,13800,14400,16800]:
                       [9400,10600,8300,9500,8500,10700,10200,11300])[i];
        await workAPI('lab',{action:'save',id:i?'':r.id,revision:r.revision,item:{...r,
          title:['穿过云海的信','星光邮票','谁寄来了晚霞','飞向彩虹的邮差','风把信吹向远方','月亮的回信','云层之间','带着星光出发'][i],
          status:'已发布',window:'24',publishedAt:'2026-04-0'+(i+1)+'T'+(a===!!(i%2)?'10':'11')+':00',
          followerBase:1000+3*i,views,interactions:Math.round(views*(a?0.064:0.039))}});
      }
    }
  });
  await go('lab');
  await page.getByText(/播放中位数 · A/).first().waitFor();
  await capture('lab');
  await page.locator('[data-filter="mode"]').selectOption('paired');
  await page.getByText('A 组在这批历史样本中播放较高').waitFor();
  await page.locator('[data-filter="mode"]').selectOption('matched');
  await page.getByText('A 组在这批历史样本中播放较高').waitFor();
  await page.locator('[data-filter="window"]').selectOption('72');
  await page.getByText('还没有播放读数').waitFor();
  await page.setViewportSize({width:1100,height:780});
  await page.locator('[data-filter="window"]').selectOption('24');
  await page.getByText('A 组在这批历史样本中播放较高').waitFor();
  assert(await page.locator('#page').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.locator('#nav [data-w=settings]').click();
  await page.locator('#aiService').selectOption('custom');
  assert.equal(await page.locator('#aiBase').inputValue(),'');
  await page.locator('[data-go=close]').first().click();
  for(const [action,selector] of [['crNodes','#cb'],['crMotion','#moRoom']]){
    await go('studio');
    await page.locator('[data-w="'+action+'"]').first().click();
    await page.waitForSelector(selector);
    await go('board');
  }
  for(const key of ['biz','capture','people','feedback','materials','analysis','radar','td']) {
    await page.evaluate(k=>gotoPage(k),key);
    assert(!await page.locator(key==='td'?'#work':'#page').isHidden(),key);
  }
}

(async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pathpony-ui-'));
  const errors=[];
  let browser,proc;
  try {
    const env={PONY_SCHEDULE:'0',TK_DEDUP_NO_BROWSER:'1',ARK_LOCAL_PORT:'29131'};
    for(const k of ['WINDIR','SystemRoot','PATH','TEMP','TMP','ProgramFiles','ProgramData'])
      if(process.env[k])env[k]=process.env[k];
    for(const dir of ['workbench','TD'])
      fs.cpSync(path.join(__dirname,'app',dir),path.join(tmp,'app',dir),{recursive:true,
        filter:f=>!['data','runtime','__pycache__','raw','out'].includes(path.basename(f))});
    proc=spawn(path.resolve(__dirname,'app/TD/runtime/python/python.exe'),
      ['-B','-X','utf8','app/workbench/run.py'],{cwd:tmp,env,windowsHide:true,stdio:['ignore','pipe','inherit']});
    const url=await new Promise((resolve,reject)=>{
      proc.stdout.on('data',s=>{const m=String(s).match(/http:\/\/127\.0\.0\.1:\d+\//);if(m)resolve(m[0])});
      proc.once('error',reject);
      proc.once('exit',code=>reject(Error('Server exit '+code)));
      setTimeout(()=>reject(Error('Server timeout')),20000).unref();
    });
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:1560,height:968},locale:'zh-CN',timezoneId:'Asia/Singapore'});
    page.setDefaultTimeout(10000);
    await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/\/season[s-]/.test(r.url()))errors.push('Background asset requested')});
    page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)});
    await page.goto(url);
    try { await check(page); } catch (err) {
      console.error((await page.locator('body').innerText()).slice(0,800));
      throw err;
    }
    assert.deepEqual(errors,[]);
    console.log('Browser smoke test passed');
  } finally {
    if(errors.length)console.error(errors);
    if(browser)await browser.close();
    if(proc?.pid&&proc.exitCode===null){const exit=once(proc,'exit');proc.kill();await exit}
    fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
