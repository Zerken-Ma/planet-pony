/* Maldives. Transparent physical foreground, fixed camera. Time is in seconds. */
(()=>{
'use strict';
const renderers=new WeakMap(),TAU=2*Math.PI;
// Nine shoreline survey points and a soft occlusion matte for the mascot.
const horizon=.382,shore=[.829,.807,.790,.775,.761,.737,.723,.716,.702];
const mascot=[.856,.663,.122,.322];
const profiles=can=>can.arkSurfProfile||{};
function seedRandom(){
 let state=719361;
 return ()=>((state=(Math.imul(1664525,state)+1013904223)>>>0) / 4294967296)
}
// One seamless, mipmapped texture. The blue channel measures distance to
// the local bubble wall, keeping the foam sharp without a Voronoi loop per fragment.
function seaTexture(){
 const size=256,out=new Uint8Array(size*size*4),rng=seedRandom();
 const grid=side=>{
   const data=Float32Array.from({length:side*side},rng),mask=side-1;
   const at=(x,y)=>data[(x&mask)+side*(y&mask)];
   return (x,y)=>{
     x*=side/size;y*=side/size;
     const u=x|0,v=y|0;
     x-=u;y-=v;x*=x*(3-2*x);y*=y*(3-2*y);
     return (at(u,v)*(1-x)+at(u+1,v)*x)*(1-y)+(at(u,v+1)*(1-x)+at(u+1,v+1)*x)*y
   }
 };
 const a=grid(4),b=grid(8),c=grid(16),d=grid(32),e=grid(64),fine=grid(128);
 const cells=Float32Array.from({length:1024*2},rng);
 let p=0;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   let best=10,next=10;
   for(let j=(y>>3)-1;j<=(y>>3)+1;j++)for(let i=(x>>3)-1;i<=(x>>3)+1;i++){
     const k=((j&31)*32+(i&31))*2,dx=x/8-i-cells[k],dy=y/8-j-cells[k+1],r=dx*dx+dy*dy;
     if(r<best){next=best;best=r}else if(r<next)next=r
   }
   out[p++]=255*(a(x,y)*.44+b(x,y)*.29+c(x,y)*.16+d(x,y)*.08+e(x,y)*.03);
   out[p++]=255*(c(x,y)*.4+d(x,y)*.33+e(x,y)*.18+fine(x,y)*.09);
   out[p++]=255*Math.max(0,1-(Math.sqrt(next)-Math.sqrt(best))*3.7);
   out[p++]=255*rng()
 }
 return out
}
const common=`
precision highp float;
uniform float uT,uH,uS[9];
uniform vec2 uSize;
uniform sampler2D atlas;
const float tau=6.28318530718;
float sat(float x){return clamp(x,0.,1.);}
float shoreAt(float x){
 float k=clamp(x*8.,0.,7.999999),f=fract(k);int j=int(k);
 float a=uS[max(0,j-1)],b=uS[j],c=uS[j+1],d=uS[min(8,j+2)];
 return b+.5*f*((c-a)+f*(2.*a-5.*b+4.*c-d+f*(3.*(b-c)+d-a)));
}
vec4 tex(vec2 p){return texture(atlas,p);}
// Preserve the scarf, muzzle, mane, tail and hooves; their silhouette is not sampled.
float visibility(vec2 p,vec4 mask){
 if(mask.z<=0.)return 1.;
 if(abs(mask.x-.856)>.0001)return smoothstep(.82,1.,length((p-mask.xy)/mask.zw));
 float left=.789-.019*smoothstep(.43,.46,p.y)-.017*smoothstep(.507,.555,p.y)
           +.024*smoothstep(.582,.632,p.y)+.004*smoothstep(.698,.73,p.y)-.008*smoothstep(.736,.81,p.y);
 float right=.88+.029*smoothstep(.445,.525,p.y)+.043*smoothstep(.592,.659,p.y)
            +.01*smoothstep(.675,.700,p.y)-.045*smoothstep(.735,.766,p.y);
 return max(1.-smoothstep(.387,.414,p.y),max(1.-smoothstep(left-.021,left,p.x),smoothstep(right,right+.013,p.x)));
}
float approach(float x){return 1.-.82*smoothstep(.55,.79,x);}
float rough(float x,float p){
 return (tex(vec2(.82*x,.25+.025*sin(p))).r-.5)*.067+
        (tex(vec2(2.34*x+.012*cos(p),.63+.02*sin(p))).g-.5)*.024;
}
vec3 wash(float x,float shore){
 float phase=tau*uT;
 float p=phase+.48*sin(x*8.+.4)+.32*cos(23.*x)+.09*sin(47.*x+phase);
 float swell=.5-.5*cos(p+.48*sin(p));
 float wind=.5-.5*cos(p*2.+.75*sin(10.*x)-.6);
 float surge=swell*.79+wind*.21;
 float high=shore+(.042+.008*sin(x*10.)+rough(x,.4)*.72)*approach(x);
 float front=mix(shore-.014,high,surge)+rough(x,phase)*.61;
 return vec3(front,high,sat(.47+.53*sin(p+.44*sin(p))+.2*sin(2.*p)));
}
`;
const vertex=`#version 300 es
void main(){
 vec2 pt=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(pt*2.-1.,0.,1.);
}`;
const fragment=`#version 300 es
${common}
out vec4 rgba;
uniform vec4 mask;
vec4 layer=vec4(0.);
void over(vec3 c,float alpha){
 float a=sat(alpha);layer=vec4(c*a,a)+layer*(1.-a);
}
const vec3 ice=vec3(.99,1.,1.),aqua=vec3(.19,.82,.83),teal=vec3(.01,.47,.55);
void main(){
 vec2 uv=vec2(gl_FragCoord.x/uSize.x,1.-gl_FragCoord.y/uSize.y);
 float x=uv.x,y=uv.y,s=shoreAt(x),span=max(.08,s-uH),d=(y-uH)/span;
 float t=uT*tau;
 if(d<0.||y>s+.09){rgba=vec4(0.);return;}
 float visible=visibility(uv,mask);
 vec2 turn=vec2(cos(t),sin(t));
 // Shimmer is compressed towards the vanishing line. Displacement is applied
 // to the virtual water field only. Nothing samples or bends the painting.
 if(d<1.){
   float inv=1./(.19+min(1.,d));
   vec2 surface=vec2((x-.44)*1.17*inv,-1.37*inv);
   vec4 r=tex(surface+turn*.023);
   vec4 l=tex(surface*vec2(2.8,4.8)-turn.yx*.049+r.r*.11);
   float glint=smoothstep(.56,.72,l.g*.68+r.g*.32)*smoothstep(.39,.68,r.r);
   float glare=1.-smoothstep(.025,.245,abs(x-.295));
   float spark=glare*smoothstep(.555,.742,l.g)*smoothstep(.34,.70,r.g+.09*sin(t*5.+surface.x*28.));
   float edge=smoothstep(.025,.14,d)*(1.-smoothstep(.82,1.,d));
   over(mix(teal,ice,l.g),edge*abs(l.g-.46)*.48);
   over(ice,edge*(.80*glint+.38*smoothstep(.65,.84,l.g)*l.a+spark*.81));
   // Two translating sets with depth-dependent phase speed and breaking width.
   // Each packet is invisible before wrapping through its periodic boundary.
   for(int i=0;i<3;i++){
     float j=float(i),f=fract(uT+j/3.+.04);
     float q=.22+f*(1.28-.30*f);
     float breadth=.0015+.013*q*q;
     float crest=uH+span*q;
     if(abs(y-crest)>breadth*4.)continue;
     vec4 gust=tex(vec2(x*(1.18-.48*f),.23+.4*j+.045*turn.x));
     float drift=(gust.r-.48)*3.5+(gust.g-.5)*1.15+.25*sin(x*21.+j*4.+t);
     vec2 p=vec2(x*2.0/(.46+.62*q),(y-crest)*8.2/(.3+q)+.35*j);
     vec4 a=tex(p+turn*.035);
     float k=(y-crest)/breadth-drift-(a.g-.5)*1.43;
     vec4 b=tex(p*2.45+a.rg*.18-turn*.034);
     float broken=smoothstep(.33,.68,.5*gust.g+.25*a.r+.25*gust.r+.2*(q-.68));
     float energy=smoothstep(.0,.18,f)*(1.-smoothstep(.75,.97,f))*smoothstep(.20,.70,q)*(1.-smoothstep(.90,.99,d));
     float rim=1.-smoothstep(.03,.56,abs(k+(b.g-.45)*.75));
     float tail=(1.-smoothstep(-.25,.18,k))*smoothstep(-2.7,-.3,k);
     float foam=sat(rim*(.39+.83*b.b)+tail*smoothstep(.42,.68,b.g*.67+a.g*.33)*(.55+b.b));
     over(teal,energy*(1.-smoothstep(.05,1.26,abs(k-.51)))*(.05+.17*broken));
     over(ice,energy*broken*foam*.99);
   }
 }
 if(y>s-.115){
   vec3 wave=wash(x,s);
   float run=wave.x,high=wave.y,inflow=wave.z,dist=run-y;
   float adj=dist*6.;
   // Backwash advects the foam tongues more slowly than the leading edge.
   vec2 p=vec2(1.62*x,adj);
   vec4 current=tex(vec2(x*.83,(s-y)*2.4)+turn*.026);
   vec4 roll=tex(p*.83+current.rg*.19+turn.yx*.022);
   vec4 froth=tex(p*2.15+roll.rg*.22+turn*.039);
   vec4 air=tex(p*4.8+froth.rg*.17+turn.yx*.057);
   float turbulence=(current.g-.5)*.027+(roll.g-.5)*.021+(froth.g-.5)*.009+(air.g-.5)*.004;
   float z=dist+turbulence;
   float wet=(1.-smoothstep(high-.009,high+.004,y-.011*(current.g-.45)))*smoothstep(s-.013,s+.014,y);
   float reflection=.48+.22*current.r+.3*froth.g;
   over(vec3(.56,.52,.42),wet*(.19+.14*(1.-inflow)));
   over(vec3(.95,1.,1.),wet*smoothstep(.54,.76,reflection*.72+air.g*.28)*.28);
   float water=smoothstep(-.0015,.0015,z);
   float shoal=smoothstep(s-.050,s+.005,y);
   float rim=1.-smoothstep(.0,.004,abs(z+.0021));
   over(vec3(.30,.31,.25),rim*(.17+.19*inflow));
   over(mix(vec3(.18,.74,.74),vec3(.79,.88,.78),sat(.24+.48*shoal+.30*roll.g)),
        water*shoal*(.21+.10*inflow));
   // The littoral film softens the stationary beach edge below the moving lace.
   float film=1.-smoothstep(.000,.037,abs(s-y-.004));
   float variation=(froth.g-.48)*.18+(current.r-.47)*.17;
   over(mix(vec3(.73,.70,.68),vec3(.59,.71,.73),sat((s-y)*14.+.14+roll.g*.47))+variation,film*(.18+.30*water));
   float lace=(.42*roll.g+.27*froth.g+.19*air.g+.12*current.r);
   float vein=air.b*.33+froth.b*.5+roll.b*.17;
   float width=.009+inflow*.010+max(-.006,(roll.r-.45)*.046);
   float band=1.-smoothstep(.0002,width,abs(z-.001));
   float wake=1.-smoothstep(.005,.048+.047*inflow,z);
   float plume=smoothstep(.431,.66,lace+vein*.16+band*.096-.055*(1.-wake));
   float flecks=smoothstep(.60,.73,air.g*.55+froth.g*.28+air.a*.17);
   float scallop=(1.-smoothstep(.0,.0022,abs(z)))*(.56+.36*air.a);
   float foam=(plume*(.72+.39*vein)+flecks*.28)*wake;
   float remnant=film*smoothstep(.54,.72,lace+vein*.22);
   float dense=sat(foam*.95+band*(.13+.3*air.b)+scallop+remnant*.63);
   dense*=.70+.24*air.b+.15*air.a;
   float washMask=smoothstep(s-.092,s-.044,y);
   over(mix(vec3(.84,.93,.93),ice,sat(dense+.19)),dense*water*washMask*(.83+.22*inflow));
   over(ice,scallop*(.41+.38*inflow)*washMask);
   float pebbles=wet*(1.-water)*(1.-smoothstep(.001,.019,-z))*smoothstep(.61,.80,air.a*.28+air.g*.52+froth.g*.2);
   over(ice,.62*pebbles);
 }
 rgba=layer*visible;
}`;


const sprayVertex=`#version 300 es
${common}
uniform vec4 mask;
out float strength;
float rnd(float f){return fract(sin(f*.2441)*4789.627);}
void main(){
 float n=float(gl_VertexID);
 float group=floor(n*.125);
 float scale=rnd(n+178.);
 float life=fract(7.*uT+rnd(group+36.)+scale*.11);
 float x=rnd(group+129.)+(rnd(n+91.)-.5)*.017;
 float s=shoreAt(x);vec3 w=wash(x,s);
 float thrust=(.003+scale*scale*.018)*(.4+w.z);
 vec2 pos=vec2(x+life*.008*(rnd(n+95.)-.4),w.x+(.001+rnd(n+1.)*.01)*life-thrust*life*(1.-life)*4.);
 gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
 gl_PointSize=max(1.,(.8+scale*2.8)*(1.-.58*life)*uSize.y/1080.);
 strength=(1.-life*life)*smoothstep(0.,.1,life)*(.08+.54*w.z)*smoothstep(.28,.8,rnd(group+314.));
 strength*=visibility(pos,mask);
}`;
const sprayFragment=`#version 300 es
precision highp float;
in float strength;
out vec4 rgba;
void main(){
 float v=strength*(1.-smoothstep(.12,.51,length(gl_PointCoord-.5)));
 rgba=vec4(v,v,v,v);
}`;
let texture;
function webgl(can,g){
 function compile(type,code){
   const id=g.createShader(type);g.shaderSource(id,code);g.compileShader(id);
   if(!g.getShaderParameter(id,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(id));
   return id
 }
 function make(v,f){
   const p=g.createProgram();
   for(const s of [compile(g.VERTEX_SHADER,v),compile(g.FRAGMENT_SHADER,f)]){
     g.attachShader(p,s);g.deleteShader(s)
   }
   g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));
   const names=['uT','uH','uS[0]','uSize','mask'];
   const [t,h,line,size,mask]=names.map(name=>g.getUniformLocation(p,name));
   return (phase,cfg)=>{
     g.useProgram(p);g.uniform1f(t,phase);g.uniform1f(h,cfg.horizon??horizon);
     g.uniform1fv(line,cfg.shore||shore);g.uniform2f(size,can.width,can.height);
     g.uniform4fv(mask,cfg.mask||mascot)
   }
 }
 const sea=make(vertex,fragment),spray=make(sprayVertex,sprayFragment);
 g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,g.createTexture());
 g.texImage2D(g.TEXTURE_2D,0,g.RGBA,256,256,0,g.RGBA,g.UNSIGNED_BYTE,texture??=seaTexture());
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);
 g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
 g.generateMipmap(g.TEXTURE_2D);
 g.disable(g.DEPTH_TEST);g.disable(g.CULL_FACE);g.disable(g.DITHER);
 g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
 g.clearColor(0,0,0,0);
 return phase=>{
   if(g.isContextLost())return;
   const cfg=profiles(can),w=can.width,h=can.height;
   const top=Math.floor((cfg.horizon??horizon)*h),bottom=Math.min(h,Math.ceil((Math.max(...(cfg.shore||shore))+.1)*h));
   g.viewport(0,0,w,h);
   g.disable(g.SCISSOR_TEST);g.clear(g.COLOR_BUFFER_BIT);
   g.enable(g.SCISSOR_TEST);g.scissor(0,h-bottom,w,bottom-top);
   g.disable(g.BLEND);sea(phase,cfg);g.drawArrays(g.TRIANGLES,0,3);
   g.enable(g.BLEND);spray(phase,cfg);g.drawArrays(g.POINTS,0,1456)
 }
}
// Low-power path. Draw sparse highlights and advection directly instead of
// iterating over pixels with getImageData / putImageData on the CPU.
function light(can,c){
 const {sin,cos,pow,max,min,floor}=Math;
 const rng=seedRandom(),xs=Float32Array.from({length:800},rng),ys=Float32Array.from({length:800},rng);
 const width=1280,height=720,count=320,line=new Float32Array(count+1),water=new Float32Array(count+1);
 return phase=>{
   const cfg=profiles(can),base=cfg.shore||shore,h=height*(cfg.horizon??horizon),t=phase*TAU;
   c.save();c.clearRect(0,0,can.width,can.height);c.scale(can.width/width,can.height/height);
   for(let i=0;i<=count;i++){
     const k=min(floor(i/40),7),f=i/40-k;
     line[i]=(base[k]*(1-f)+base[k+1]*f)*height
   }
   c.fillStyle='#ffffff9e';
   for(let i=0;i<320;i++){
     const x=xs[i]*width,z=.04+.81*ys[i],y=h+z*(line[floor(x/4)]-h);
     const glint=max(0,cos(xs[i]*31+i+t*(3+i%2)));
     if(glint>.65){c.globalAlpha=glint**8*.58;c.fillRect(x+sin(t+i)*2,y+z*3*sin(t+xs[i]),z*6,.4+z*.91)}
   }
   c.globalAlpha=1;
   for(let j=0;j<3;j++){
     const a=(phase+j/3+.04)%1,d=.22+a*(1.28-.3*a);
     const strength=max(0,min(1,a*8,(1-d)*5))*d*d;
     if(strength<.01)continue;
     c.fillStyle='#f1ffff';c.globalAlpha=strength*.64;
     for(let i=0;i<count;i++){
       const y=h+(line[i]-h)*d+6*d*(sin(i*.062+j)+.26*cos(i*.31+t)+.18*sin(i*.96-t));
       if(sin(i*.14+j+t)+ys[i]>.35)c.fillRect(i*4,y+3*d*xs[i],3+xs[i]*8,.4+ys[i]*3*d)
     }
   }
   c.globalAlpha=1;
   for(let i=0;i<=count;i++){
     const x=i/count,p=t+.48*sin(x*8+.4)+.32*cos(23*x)+.09*sin(47*x+t);
     const surge=.5-.395*cos(p+.48*sin(p))-.105*cos(p*2+.75*sin(x*10)-.6);
     water[i]=line[i]-10+surge*(42+6*sin(x*10))+4*sin(x*31)+2*cos(x*80+t)+1.5*sin(x*178-t)+2*(xs[i]-.5)
   }
   const polygon=(heightFn,pad,paint)=>{
     c.beginPath();
     for(let i=0;i<=count;i++)c.lineTo(i*4,heightFn(i));
     for(let i=count;i>=0;i--)c.lineTo(i*4,line[i]+pad);
     c.closePath();c.fillStyle=paint;c.fill()
   };
   polygon(i=>line[i]+31+6*sin(i*.031)+3*cos(i*.085)+xs[i],-3,'#9478492e');
   polygon(i=>water[i],-11,'#68d5d96b');
   c.lineJoin='round';c.beginPath();for(let i=0;i<=count;i++)c.lineTo(i*4,water[i]);
   c.lineWidth=2.3;c.strokeStyle='#f5ffffdd';c.stroke();
   c.fillStyle='#ffffff9f';
   for(let i=0;i<800;i++){
     const x=xs[i]*width+sin(i+t)*2,y=water[min(320,max(0,Math.round(x/4)))]-22*ys[i]*ys[i]+sin(t*2+i)*1.8;
     c.fillRect(x,y,2+3*ys[i],.5+xs[i]*2.5)
   }
   if((cfg.mask||mascot)[2]>0){
     const [x,y,a,b]=cfg.mask||mascot;c.globalCompositeOperation='destination-out';
     c.translate(x*width,y*height);c.scale(a*width,b*height);
     const fade=c.createRadialGradient(0,0,.82,0,0,1);fade.addColorStop(0,'#000');fade.addColorStop(1,'#0000');
     c.fillStyle=fade;c.fillRect(-1,-1,2,2)
   }
   c.restore()
 }
}
function init(can){
 const gl=can.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power'});
 if(!gl)return light(can,can.getContext('2d'));
 can.addEventListener?.('webglcontextlost',e=>e.preventDefault(),{once:true});
 can.addEventListener?.('webglcontextrestored',()=>renderers.delete(can),{once:true});
 return webgl(can,gl)
}
window.arkSurf=(can,t)=>{
 let paint=renderers.get(can);
 if(!paint){paint=init(can);renderers.set(can,paint)}
 paint(((t%5)+5)%5/5)
}
})();

