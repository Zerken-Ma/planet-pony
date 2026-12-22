/* Locally encoded 1080p120 loops. One decoder per window. */
(()=>{
'use strict';
const names=['spring','summer','autumn','winter','lunch','taiwan','paris','santorini','banff','lofoten'];
const labels=['春 · 呼伦贝尔','夏 · 马尔代夫','秋 · 东京','冬 · 伦敦','午间 · 干饭啦','午间 · 台北午睡','春 · 巴黎','夏 · 圣托里尼','秋 · 班夫','冬 · 罗弗敦'];
const timeSG=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Singapore',hourCycle:'h23',hour:'2-digit'});
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const root=document.querySelector('#seasons'),shell=document.querySelector('#shell'),page=document.querySelector('#page');
const make=(tag,cls)=>{const el=document.createElement(tag);el.className=cls;return el};
const scene=make('div','sceneFrame'),hero=make('div','sceneFrame headScene');
root.append(scene);
const film=make('video','vistaFilm');
film.loop=true;film.muted=true;film.defaultMuted=true;film.playsInline=true;film.disablePictureInPicture=true;
film.setAttribute('aria-hidden','true');film.setAttribute('disableRemotePlayback','');
const layers=[scene,hero].map((el,i)=>{
 const photos=[make('img','vista'),make('img','vista')];
 el.setAttribute('aria-hidden','true');
 for(const picture of photos){picture.alt='';el.append(picture)}
 if(!i)el.append(film);
 return photos
});
const dock=make('div','vistaDock');
dock.hidden=true;dock.setAttribute('role','dialog');dock.setAttribute('aria-label','风景预览与设置');
dock.innerHTML=`<div><b id="vistaName"></b><small>每季 15 分钟 · 新加坡时间 12 点干饭，13 点午睡，14 点恢复</small></div>
<div class="vistaPicks"><button data-set="0">初见四季</button><button data-set="1">环球四季</button></div><div class="vistaPicks"><button data-scene="-1">自动轮播</button>${labels.slice(0,6).map((s,i)=>`<button data-scene="${i}">${s.split(' · ')[0]==='午间'?['干饭','午睡'][i-4]:s[0]}</button>`).join('')}</div>
<label class="glassTune">看板透明度 <input id="glassLevel" type="range" min="10" max="55" step="5"><output id="glassText"></output></label><button id="vistaMotion"></button><button id="vistaBack">返回工作台</button>`;
document.body.append(dock);
const tag=make('button','seasonTag');tag.type='button';tag.title='预览动态风景与设置';
const liveGlass=make('label','liveGlass');
liveGlass.innerHTML='<span>透明度</span><input type="range" aria-label="调整看板透明度" min="10" max="55" step="5"><output></output>';
const slider=liveGlass.querySelector('input');
function bindGlass(input){
 let frame;
 input.addEventListener('input',()=>{
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>setGlass(input.value))
 });
 input.addEventListener('change',()=>{cancelAnimationFrame(frame);setGlass(input.value);save()})
}
bindGlass(slider);
let current=-1,side=1,base=Date.now(),preview=false,oneOff=-1;
let pref={set:0,fixed:-1,glass:55,still:reduced.matches};
try{const saved=JSON.parse(localStorage.getItem('ark.scenery.v1'));if(saved&&[-1,0,1,2,3].includes(saved.fixed))pref={set:saved.set===1?1:0,fixed:saved.fixed,glass:Number.isInteger(saved.glass)&&saved.glass>=10&&saved.glass<=55&&(saved.glass!==35||saved.glassSet)?saved.glass:55,still:!!saved.still}}catch{}
function save(){try{localStorage.setItem('ark.scenery.v1',JSON.stringify({...pref,glassSet:true}))}catch{}}
const wrap=(x,r)=>(x%r+r)%r;
const glass=dock.querySelector('#glassLevel');
function setGlass(value){
 pref.glass=Number(value);slider.value=value;liveGlass.querySelector('output').textContent=value+'%';glass.value=pref.glass;
 dock.querySelector('#glassText').textContent=pref.glass+'%';
 document.documentElement.style.setProperty('--glass',String(1-pref.glass/100));
}
setGlass(pref.glass);
bindGlass(glass);
// Keep the last full-resolution frame on screen while panning the dashboard.
let held=null,scrolling=false,idleTimer;
const board=()=>!page.hidden||!document.querySelector('#work')?.hidden;
function release(e){
 if(e.pointerId!==held)return;
 held=null;if(loaded===current)start()
}
document.addEventListener('pointerdown',e=>{
 if(!board()||!e.isPrimary||e.button!==0)return;
 if(e.target.closest('input[type=range],#arkSplit,#ponyFloat')){held=e.pointerId;film.pause()}
},true);
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,release,true);
window.addEventListener('blur',()=>{if(held!==null)release({pointerId:held})});
page.addEventListener('scroll',()=>{
 if(!board())return;
 scrolling=true;film.pause();clearTimeout(idleTimer);
 idleTimer=setTimeout(()=>{scrolling=false;if(loaded===current)start()},170)
},{passive:true});
function start(){
 if(held!==null||scrolling||document.hidden||pref.still||loaded<0){film.pause();return}
 if(film.dataset.clip!==names[loaded]){
   film.classList.remove('on');
   film.dataset.clip=names[loaded];
   film.src='./season-'+names[loaded]+'.mp4'
 }
 film.play().catch(e=>{if(e.name!=='AbortError'){film.classList.remove('on')}})
}
film.addEventListener('playing',()=>{film.classList.add('on')});
film.addEventListener('error',()=>{film.classList.remove('on')});

const motion=dock.querySelector('#vistaMotion');
const back=dock.querySelector('#vistaBack');
const period=15*60*1000;
let lastFocus,request=0,loaded=-1;
function attach(){
 const el=document.querySelector('#page:not([hidden])>.head,#work:not([hidden])>.head');
 if(el&&el!==hero.parentElement){el.append(hero,tag,liveGlass)}
}
const observer=new MutationObserver(attach);
for(const el of [shell,page,document.querySelector('#work')])if(el)observer.observe(el,{childList:true,attributes:true,attributeFilter:['hidden']});
attach();
function update(now=Date.now()){
 const hour=Number(timeSG.format(now));
 const seasonal=pref.fixed<0?wrap(Math.floor((now-base)/period),4):pref.fixed;
 const index=preview&&oneOff>=0?oneOff:preview?seasonal+(pref.set?6:0):hour===12?4:hour===13?5:seasonal+(pref.set?6:0);
 if(index===current)return;
 current=index;const job=++request,slot=1-side;
 const pair=layers.map(l=>l[slot]);const src='./season-'+names[index]+'.png';
 for(const img of pair)img.src=src;
 Promise.all(pair.map(img=>img.decode())).then(()=>{
   if(job!==request)return;
   for(const l of layers){l[side].classList.remove('on');l[slot].classList.add('on')}
   side=slot;loaded=index;document.documentElement.dataset.scene=names[index];
   tag.textContent=labels[index]+'　↗';dock.querySelector('#vistaName').textContent=labels[index];
   film.pause();film.classList.remove('on');
   start()
 }).catch(()=>{if(job===request){tag.textContent='背景未载入';document.documentElement.dataset.scene='error'}});
}
function sync(){
 motion.textContent=pref.still?'开启动画':'暂停动画';
 for(const btn of dock.querySelectorAll('[data-set]'))btn.setAttribute('aria-pressed',String(+btn.dataset.set===pref.set));
 for(const btn of dock.querySelectorAll('[data-scene]'))btn.setAttribute('aria-pressed',String(+btn.dataset.scene===(oneOff>=0?oneOff:pref.fixed)));
 document.documentElement.classList.toggle('still',pref.still);
 save();update();if(loaded===current)start()
}
function open(){
 if(preview)return;
 lastFocus=document.activeElement;oneOff=[4,5].includes(current)?current:-1;preview=true;shell.inert=true;dock.hidden=false;
 document.body.classList.add('viewScenery');sync();back.focus()
}
function close(){
 if(!preview)return;
 preview=false;oneOff=-1;shell.inert=false;dock.hidden=true;
 document.body.classList.remove('viewScenery');sync();
 (lastFocus?.isConnected?lastFocus:document.querySelector('#landscape'))?.focus({preventScroll:true})
}
dock.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b===back){close();return}
 if(b===motion){pref.still=!pref.still}
 if(b.hasAttribute('data-set')){pref.set=+b.dataset.set;pref.fixed=-1;pref.still=false;oneOff=-1;base=Date.now()}
 if(b.hasAttribute('data-scene')){
  const n=+b.dataset.scene;oneOff=n>=4?n:-1;
  if(oneOff<0){pref.fixed=n;if(n<0){pref.still=false;base=Date.now()}}
 }
 sync()
});
document.addEventListener('keydown',e=>{
 if(!preview)return;
 if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}
 if(e.key==='Tab'){
  const first=dock.querySelector('button');
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();back.focus()}
  else if(!e.shiftKey&&document.activeElement===back){e.preventDefault();first.focus()}
 }
},true);
document.addEventListener('click',e=>{if(e.target.closest('#landscape,.seasonTag'))open()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)film.pause();else{update();if(loaded===current)start()}});
sync();setInterval(()=>{if(!document.hidden)update()},250);
})();
