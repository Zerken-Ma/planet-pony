// Local companion wardrobe. The original transparent artwork supplies texture and lighting.
(()=>{
 'use strict';
 const parts={coat:'衣服',scarf:'围巾',bag:'包包',mane:'头发',tail:'马尾',skin:'皮肤',hooves:'马蹄'};
 const base={coat:'#178e87',scarf:'#aec192',bag:'#42776a',mane:'#7e4027',tail:'#692f1b',skin:'#c77641',hooves:'#583324'};
 const styles=[
  ['旅行原装',{}],
  ['圣诞限定',{hat:true,coat:'#c6233a',scarf:'#137756',bag:'#a71b30',hooves:'#552539'}],
  ['湖畔薄荷',{coat:'#007b79',scarf:'#ffe494',bag:'#146976',mane:'#673a31',tail:'#6e3529'}],
  ['星空派对',{coat:'#4d449e',scarf:'#e995ca',bag:'#534091',skin:'#d3b3e4',mane:'#70489c',tail:'#974794',hooves:'#442953'}]
 ];
 const key=()=>'ark.pet.look.v1.'+W.me?.user?.id;
 function current(){
  let data;
  try{data=JSON.parse(localStorage.getItem(key()))}catch{}
  const val={hat:data?.hat===true};
  for(const name of Object.keys(parts))if(/^#[0-9a-f]{6}$/i.test(data?.[name]))val[name]=data[name];
  return val
 }
 // Coordinates are in the original pony.webp viewBox. Keep the face, eyes and white socks intact.
 const regions={
  skin:'M62 54Q49 31 64 4L84 20L109 20Q134 -12 144 6L143 32L149 63L154 80Q140 65 110 71Q92 75 93 97L112 110L98 124L129 132L140 151L137 193L112 193L105 173L100 187L79 187L78 175L70 187L48 186L44 183L24 181L19 164L26 144L38 126L61 116L82 112L83 100L65 82Z',
  mane:'M42 78L47 37L58 40L65 52L72 55L81 47Q87 23 76 20Q96 4 119 12L124 21Q147 27 154 43L139 50L125 48Q136 65 96 42Q86 35 73 54Q62 78 83 104L54 106Z',
  tail:'M1 98L64 98L54 121Q29 134 28 161L13 173L0 166Z',
  hooves:'M15 196L44 195L48 198L47 190L68 191L70 204H46V214H14ZM76 201L103 200L102 210L108 196L136 196V218H74Z',
  scarf:'M63 106Q71 100 86 107L106 111L132 108L138 129L122 146L97 126L80 116L63 132L67 118L76 112Z',
  bag:'M39 136L63 135L69 139L99 122L110 132L72 157L69 175L37 178Z'
 };
 function render(val,id){
  let defs='',paint='';
  const path=(d,c,attrs='')=>'<path d="'+d+'" fill="'+c+'" '+attrs+'/>';
  for(const [name,d] of Object.entries(regions)){
   const hex=val[name];if(!hex)continue;
   const ref=id+name;
   const m=hex.slice(1).match(/../g).map(c=>{
    const v=parseInt(c,16)/255;
    return [0.23,0.66,0.11].map(x=>(x*(.62+.44*v)).toFixed(3)).join(' ')+' 0 '+(v*.8-(name==='skin'?.30:.17)).toFixed(3)
   }).join(' ');
   defs+='<clipPath id="'+ref+'C">'+path(d,'white')+'</clipPath><filter color-interpolation-filters="sRGB" id="'+ref+'"><feColorMatrix type="matrix" values="'+m+' 0 0 0 1 0"/></filter>';
   paint+='<use href="#'+id+'" clip-path="url(#'+ref+'C)" filter="url(#'+ref+')"/>'
  }
  const ball=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
  const trim='#fff9ed',gold='#ffe09b';
  let dress='';
  if(val.coat){
   const fabric=val.coat;
   defs+='<linearGradient id="'+id+'coatShade" x1="0" x2=".8" y1="1" y2="0"><stop stop-color="#231129" stop-opacity=".36"/><stop offset=".55" stop-opacity="0"/><stop offset="1" stop-color="white" stop-opacity=".21"/></linearGradient>';
   const coat='M35 135Q47 115 79 114Q112 110 132 127Q140 144 134 158Q123 170 108 166Q92 159 73 165Q63 145 35 135Z';
   dress+=path(coat,fabric)+path(coat,'url(#'+id+'coatShade)')+path('M73 162Q92 156 110 163Q122 167 135 155L135 162Q124 174 109 170Q90 163 73 169Z',trim);
   dress+=path('M106 133L103 164M88 143L90 156','none','stroke="#fff8" stroke-width="2"')+ball(110,146,3,gold)+ball(109,156,3,gold);
   dress+=path('M65 143L101 122L109 130L68 158Z',val.bag||base.bag)+path('M42 136Q38 137 37 157Q34 174 55 175Q70 176 72 148Q74 134 42 136Z',val.bag||base.bag,'stroke="#3a222455" stroke-width="2"')+path('M38 145Q52 163 71 148','none','stroke="#ffecca" stroke-width="1.5" stroke-dasharray="3 2"')+ball(54,154,4,gold);
   dress+=path('M80 104Q107 118 134 105L137 126L122 145L101 126L81 116L64 130L71 115Z',val.scarf||base.scarf)+path('M84 113Q112 125 134 116M107 127L122 139L132 127','none','stroke="#ffffff8c" stroke-width="2"')
  }
  if(val.hat){
   dress+=path('M65 26Q76 -19 107 -19Q137 -21 160 21Q133 1 130 31Z','#c12239')+path('M73 14Q102 -32 148 5Q108 -15 91 19Z','#ef5361')+path('M60 26Q63 9 101 9Q142 10 144 32Q144 44 133 38Q97 20 68 36Q56 38 60 26Z',trim,'stroke="#d6c2aa" stroke-width="1.2"')+ball(156,21,12,trim)+ball(74,24,6,'#107154')+ball(82,21,4,'#bd092a')+ball(82,28,4,'#f44a46')
  }
  return '<svg viewBox="'+(val.hat?'-9 -23 184 241':'0 0 158 216')+'" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>'+defs+'</defs><image id="'+id+'" href="./pony.webp" width="158" height="216"/>'+paint+dress+'</svg>'
 }
 function mount(){
  const slot=document.getElementById('petLook');
  if(slot&&slot.dataset.dressed!==key()){slot.dataset.dressed=key();slot.innerHTML=render(current(),'petArt')}
 }
 function open(){
  if(document.getElementById('petCloset'))return;
  const wearer=key(),dlg=document.createElement('dialog');
  let look=current();
  dlg.id='petCloset';dlg.setAttribute('aria-label','小马衣橱');
  dlg.innerHTML='<header><h2>小马衣橱</h2><button data-close aria-label="关闭衣橱">×</button></header><section><div class="fitting"></div><div class="swatches">'+Object.entries(parts).map(([k,label])=>'<label>'+label+'<input type="color" aria-label="'+label+'颜色" data-part="'+k+'"></label>').join('')+'<label>圣诞帽<input type="checkbox" data-hat></label></div></section><div class="looks">'+styles.map(([title],i)=>'<button data-style="'+i+'">'+title+'</button>').join('')+'</div><footer><small>仅保存在这台电脑</small><button data-close>取消</button><button data-save>穿上</button></footer>';
  document.body.append(dlg);
  function draw(){
   dlg.querySelector('.fitting').innerHTML=render(look,'closetArt');
   dlg.querySelector('[data-hat]').checked=!!look.hat;
   for(const el of dlg.querySelectorAll('[data-part]'))el.value=look[el.dataset.part]||base[el.dataset.part];
   for(const el of dlg.querySelectorAll('[data-style]')){
    const preset=styles[+el.dataset.style][1];
    el.setAttribute('aria-pressed',String(!!look.hat===!!preset.hat&&Object.keys(parts).every(k=>look[k]===preset[k])))
   }
  }
  dlg.addEventListener('input',e=>{
   if(e.target.dataset.part)look[e.target.dataset.part]=e.target.value;
   else look.hat=e.target.checked;
   draw()
  });
  dlg.addEventListener('click',e=>{
   const btn=e.target.closest('button');if(!btn)return;
   if('style' in btn.dataset){look={...styles[+btn.dataset.style][1]};draw();return}
   if('save' in btn.dataset&&wearer===key()){
    try{localStorage.setItem(wearer,JSON.stringify(look))}catch{dlg.querySelector('small').textContent='本机未能保存，请检查存储权限';return}
    const slot=document.getElementById('petLook');if(slot)delete slot.dataset.dressed;
    mount()
   }
   dlg.close()
  });
  dlg.addEventListener('close',()=>dlg.remove(),{once:true});
  draw();dlg.showModal()
 }
 window.arkDress={mount,open};
})();
