import { WIDTH, HEIGHT, drawingSchedule, drawingTime, timedPauses, defaultExitDirection, progressAt, brushPath, prefixPath, strokeMetrics, strokeState, sandThreshold, clamp, captionAt, cameraAt } from './core.mjs';
import { traceContours } from './trace.mjs';
import { penGlyphs } from './pen-font.mjs';
// Opt out of the readback heuristic. Otherwise Chrome may switch rasterizers
// halfway through a capture pass, changing antialiasing on identical seeks.
const context2D=canvas=>canvas.getContext('2d',{willReadFrequently:false});
const surface=(w,h)=>{const c=document.createElement('canvas');c.width=Math.ceil(w);c.height=Math.ceil(h);return c;};
export const HAND_ASSET=Symbol('hand image');
export const SLIDE_ASSET=Symbol('sliding hand');
export const GLYPHS=Symbol('handwriting strokes');
export async function decodeImage(src) {
 const image=new Image();
 image.src=src;
 await image.decode();
 if(image.naturalWidth*image.naturalHeight>24000000)throw new Error('图片像素超过 2400 万，请先缩小图片');
 return image;
}
export async function loadAssets(project,handSource='./assets/hand-pen.png',glyphs={},slideSource) {
 const assets=new Map();
 assets.set(GLYPHS,glyphs);
 if(handSource)assets.set(HAND_ASSET,await decodeImage(handSource));
 if(slideSource)assets.set(SLIDE_ASSET,await decodeImage(slideSource));
 const images=new Map();
 for(const item of project.items) {
  if(item.type!=='image')continue;
  if(!images.has(item.src))images.set(item.src,await decodeImage(item.src));
  assets.set(item.id,images.get(item.src));
 }
 return assets;
}
function line(ctx,points) {
 if(!points.length)return;
 ctx.beginPath();ctx.moveTo(...points[0]); for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);ctx.stroke();
}
function drawPaths(ctx,item,paths) {
 ctx.save(); ctx.scale(item.width/item.viewWidth,item.height/item.viewHeight);
 ctx.strokeStyle=item.color;ctx.lineWidth=item.brush;ctx.lineCap='round';ctx.lineJoin='round';
 for(const path of paths){
  line(ctx,path);
  if(item.fill&&paths===item.paths){
   ctx.fillStyle=item.fill;ctx.fill();ctx.stroke();
  }
 }
 ctx.restore();
}
function art(ctx,item) {
 ctx.save();ctx.scale(item.width/455,item.height/300);
 ctx.lineWidth=2.6;ctx.lineCap='round';ctx.lineJoin='round';
 if(item.art==='landscape') {
  ctx.fillStyle='#f0e9d8';ctx.fillRect(0,0,455,300);
  ctx.fillStyle='#d58b54';ctx.beginPath();ctx.arc(335,78,35,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#a8b8a5';ctx.beginPath();ctx.moveTo(0,206);ctx.lineTo(115,65);ctx.lineTo(255,244);ctx.lineTo(345,153);ctx.lineTo(455,230);ctx.lineTo(455,300);ctx.lineTo(0,300);ctx.fill();
  ctx.fillStyle='#6e9081';ctx.beginPath();ctx.moveTo(0,263);ctx.bezierCurveTo(102,177,161,199,253,246);ctx.bezierCurveTo(324,277,363,237,455,257);ctx.lineTo(455,300);ctx.lineTo(0,300);ctx.fill();
  ctx.strokeStyle='#314c49';line(ctx,[[4,208],[116,66],[256,244]]);line(ctx,[[91,99],[116,112],[129,95],[147,109]]);
  ctx.beginPath();ctx.moveTo(20,263);ctx.bezierCurveTo(108,189,164,201,240,241);ctx.stroke();
  ctx.strokeStyle='#f7f2df';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(266,265);ctx.bezierCurveTo(230,272,225,284,205,300);ctx.stroke();
  ctx.strokeStyle='#314c49';ctx.lineWidth=2;line(ctx,[[45,57],[58,51],[70,57]]);line(ctx,[[70,43],[81,38],[91,43]]);
  ctx.font='12px ui-monospace, monospace';ctx.fillStyle='#314c49';ctx.fillText('A LITTLE ROOM TO WANDER',22,284);
 } else {
  ctx.fillStyle='#eceadf';ctx.beginPath();ctx.ellipse(222,163,141,112,-.16,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#375e51';ctx.lineWidth=4;
  ctx.beginPath();ctx.moveTo(209,280);ctx.bezierCurveTo(220,210,199,113,265,37);ctx.stroke();
  const leaves=[[218,227,149,186,-.5],[219,192,293,139,.3],[223,158,161,104,-.5],[237,122,312,78,.3],[248,83,220,28,-.4]];
  for(const [x,y,tx,ty,tilt] of leaves){ctx.fillStyle=tilt<0?'#86a18a':'#537d67';ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(tx-18,ty+30,tx,ty);ctx.quadraticCurveTo(tx+51,ty-10,x,y);ctx.fill();ctx.lineWidth=1.8;line(ctx,[[x,y],[tx,ty]]);}
  ctx.strokeStyle='#b87951';ctx.lineWidth=2;line(ctx,[[171,281],[249,280]]);
 }
 ctx.restore();
}

// One editable text item. Lay out the tail and the text separately, then
// reserve a short stroke and pen lift at the start of the handwriting effect.
function balloon(item) {
 if(!item.bubble||item.bubble==='none')return;
 const w=item.width,h=item.height,weight=clamp(Math.min(w,h)*.024,2,4.5);
 const tail=clamp(h*.2,3,38),edge=weight*.7;
 const top=item.bubble.startsWith('top'),right=item.bubble.endsWith('right');
 const l=edge,r=w-edge,t=edge,b=h-tail-edge;
 const radius=Math.max(0,Math.min((b-t)*.32,w*.11,30));
 const border=[[l+radius,t],[r-radius,t]];
 const turn=(x,y,toX,toY)=>{
  const [sx,sy]=border.at(-1);
  for(let n=1;n<=10;n++){
   const u=n/10,v=1-u;
   border.push([sx*v*v+2*x*u*v+toX*u*u,sy*v*v+2*y*u*v+toY*u*u]);
  }
 };
 turn(r,t,r,t+radius);
 border.push([r,b-radius]);turn(r,b,r-radius,b);
 border.push([w*.35,b],[w*.14,h-edge],[w*.21,b],[l+radius,b]);
 turn(l,b,l,b-radius);
 border.push([l,t+radius]);turn(l,t,...border[0]);
 for(const p of border){
  if(right)p[0]=w-p[0];
  if(top)p[1]=h-p[1];
 }
 const padX=Math.min(w*.1,25),padY=Math.min(h*.07,13);
 return {border,weight,x:padX,y:padY+(top?tail:0),width:w-padX*2,height:h-tail-padY*2};
}
function writeBubble(ctx,item,entry,p) {
 const {plan}=entry,{border}=plan.bubble;
 const fraction=plan.paths.length?clamp(.65/item.duration,.24,.43):1;
 if(p<fraction){
  const segment=prefixPath(border,p/fraction);
  drawText(ctx,item,plan,[],segment);
  return {point:segment.at(-1)};
 }
 const next=fraction+.065;
 if(p<next){
  drawText(ctx,item,plan,[]);
  const f=(p-fraction)/.065,a=border.at(-1),b=plan.paths[0][0];
  return {point:a.map((n,i)=>n+(b[i]-n)*f),lift:Math.sin(Math.PI*f)};
 }
 entry.metrics??=strokeMetrics(plan.paths);
 const state=strokeState(plan.paths,(p-next)/(1-next),entry.metrics);
 drawText(ctx,item,plan,state.paths);
 return {point:state.tip??plan.paths[0][0],lift:state.lift};
}

// Use one coordinate system for the still, progressive strokes and physical pen.
// Characters outside the stroke dictionary travel left to right in the system font.
function textPlan(ctx,item,glyphs) {
 const bubble=balloon(item);
 const box=bubble??{x:0,y:0,width:item.width,height:item.height};
 const size=item.fontSize, paths=[], fallbacks=new Map(), rows=[];
 const font='500 '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif';
 ctx.font=font;
 const writing=item.effect==='write';
 for(const paragraph of item.text.split('\n')) {
  let chars=[],width=0;
  for(const char of paragraph) {
   const latin=writing&&penGlyphs[char];
   const strokes=writing&&(latin?.strokes??glyphs?.[char]);
   const advance=strokes?size*(latin?.advance??1):ctx.measureText(char).width;
   if(chars.length && width+advance>box.width-4) {
    rows.push({chars,width});chars=[];width=0;
   }
   chars.push({char,strokes,advance});
   width+=advance;
  }
  rows.push({chars,width});
 }
 const leading=size*(writing?1.18:1.35);
 const height=leading*(rows.length-1)+size;
 let y=box.y+(writing||bubble?Math.max(0,(box.height-height)/2):3);
 const lines=[];
 for(const {chars,width} of rows) {
  if(y>=box.y+box.height)break;
  let x=box.x+(item.align==='center'?(box.width-width)/2:item.align==='right'?box.width-width-2:2);
  if(!writing)lines.push({x,y,text:chars.map(g=>g.char).join('')});
  else for(const {char,strokes,advance} of chars) {
   if(strokes) {
    for(const points of strokes) {
     paths.push(points.map(([px,py])=>[x+px*size/1024,y+(900-py)*size/1024]));
    }
   } else if(char.trim()) {
    fallbacks.set(paths.length,{char,x,y,advance});
    paths.push([[x,y+size*.65],[x+advance,y+size*.65]]);
   }
   x+=advance;
  }
  y+=leading;
 }
 return {font,paths,fallbacks,lines,bubble,overflow:height>box.height+1 || rows.some(r=>r.width>box.width)};
}
function drawText(ctx,item,plan,paths=plan.paths,border=plan.bubble?.border) {
 if(border){
  ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle=item.color;
  ctx.lineWidth=plan.bubble.weight;
  line(ctx,border);
  if(border===plan.bubble.border){ctx.fillStyle='#fffefb';ctx.fill();ctx.stroke();}
  if(!paths.length&&!plan.lines.length)return;
  const {x,y,width,height}=plan.bubble;
  ctx.save();ctx.beginPath();ctx.rect(x,y,width,height);ctx.clip();
 }
 ctx.font=plan.font;ctx.fillStyle=ctx.strokeStyle=item.color;
 ctx.lineWidth=item.brush;ctx.lineJoin=ctx.lineCap='round';ctx.textBaseline='top';
 for(const row of plan.lines)ctx.fillText(row.text,row.x,row.y);
 for(let i=0;i<paths.length;i++) {
  const glyph=plan.fallbacks.get(i);
  if(!glyph){line(ctx,paths[i]);continue;}
  const {char,x,y}=glyph;
  ctx.save();ctx.beginPath();ctx.rect(x-1,0,(paths[i].at(-1)?.[0]??x)-x+1,item.height);ctx.clip();
  ctx.fillText(char,x,y);ctx.restore();
 }
 if(border)ctx.restore();
}
function drawSource(ctx,item,image,plan) {
 if(item.type==='path')drawPaths(ctx,item,item.paths);
 else if(item.type==='art')art(ctx,item);
 else if(item.type==='text')drawText(ctx,item,plan);
 else if(image) {
  const scale=(item.fit==='cover'?Math.max:Math.min)(item.width/image.naturalWidth,item.height/image.naturalHeight);
  const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,(item.width-w)/2,(item.height-h)/2,w,h);
 }
}

// Geometry translation and timing edits never change an element's local pixels.
// Keep only the current layers of each canvas and allocate masks on first playback.
const caches=new WeakMap();
const pixelKeys=['width','height','type','fit','art','paths','viewWidth','viewHeight','text','fontSize','align','color','brush','direction','effect','bubble','fill'];
function layerFor(cache,item,assets) {
 const image=assets.get(item.id),glyphs=assets.get(GLYPHS);
 let entry=cache.get(item.id);
 if(entry && entry.image===image && entry.glyphs===glyphs && pixelKeys.every(k=>entry.item[k]===item[k]))return entry;
 const source=surface(item.width,item.height),ctx=context2D(source);
 const plan=item.type==='text'?textPlan(ctx,item,glyphs):null;
 drawSource(ctx,item,image,plan);
 entry={item:{...item},image,glyphs,source,plan};
 cache.set(item.id,entry);
 return entry;
}
export function textOverflows(canvas,id) {
 return caches.get(canvas)?.get(id)?.plan?.overflow??false;
}
export function hasInk(canvas,item,x,y) {
 const source=caches.get(canvas)?.get(item.id)?.source;
 if(!source)return false;
 const pixels=context2D(source).getImageData(Math.floor(x-item.x)-2,Math.floor(y-item.y)-2,5,5).data;
 for(let i=3;i<pixels.length;i+=4)if(pixels[i]>35)return true;
 return false;
}
function reveal(entry,item,p) {
 const {source}=entry;
 const {width:w,height:h}=source;
 entry.mask??=surface(w,h);
 entry.layer??=surface(w,h);
 const mask=context2D(entry.mask),layer=context2D(entry.layer);
 let tip;
 if(item.effect==='brush'||item.effect==='trace') {
  entry.path??=brushPath(item.width,item.height,item.direction,item.brush);
  const path=prefixPath(entry.path,p);
  mask.clearRect(0,0,w,h);
  mask.strokeStyle='#fff';mask.lineWidth=item.brush;mask.lineCap='round';mask.lineJoin='round';
  line(mask,path);
  mask.globalAlpha=.3;mask.lineWidth=item.brush+3;line(mask,path);mask.globalAlpha=1;
  const a=path.at(-2),b=path.at(-1);
  if(a && b)tip={point:b,angle:Math.atan2(b[1]-a[1],b[0]-a[0])};
 } else {
  if(!entry.thresholds) {
   entry.thresholds=new Float32Array(w*h);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)entry.thresholds[y*w+x]=sandThreshold(x,y,w,h,item.direction);
   entry.maskData=mask.createImageData(w,h);
  }
  const {thresholds,maskData}=entry;
  for(let i=0;i<thresholds.length;i++)maskData.data[i*4+3]=clamp((p-thresholds[i])/.055)*255;
  mask.putImageData(maskData,0,0);
 }
 layer.clearRect(0,0,w,h);
 layer.drawImage(source,0,0);
 layer.globalCompositeOperation='destination-in';
 layer.drawImage(entry.mask,0,0);
 layer.globalCompositeOperation='source-over';
 return tip;
}
// Outline passes use the detected curves as the pen path. An ordinary brush
// brings back the original pixels afterwards. Always finish on the source.
function drawTrace(ctx,item,entry,p) {
 entry.contours??=traceContours(entry.source,item.direction);
 const paths=entry.contours;
 if(!paths.length){
  const tip=reveal(entry,item,p);ctx.drawImage(entry.layer,0,0);return tip;
 }
 entry.metrics??=strokeMetrics(paths);
 const borderEnd=.56,colorStart=.62;
 const state=strokeState(paths,clamp(p/borderEnd),entry.metrics);
 const color=clamp((p-colorStart)/(1-colorStart));
 ctx.save();
 ctx.globalAlpha=clamp((1-color)/.26);
 ctx.strokeStyle='#302f30';ctx.lineJoin=ctx.lineCap='round';ctx.lineWidth=clamp(Math.max(item.width,item.height)*.0045,1.4,3.3);
 for(const path of state.paths)line(ctx,path);
 ctx.restore();
 if(p<borderEnd)return {point:state.tip,lift:state.lift};
 if(!color){
  entry.path??=brushPath(item.width,item.height,item.direction,item.brush);
  const f=(p-borderEnd)/(colorStart-borderEnd);
  return {point:state.tip.map((n,i)=>n+(entry.path[0][i]-n)*f),lift:Math.sin(f*Math.PI)};
 }
 const tip=reveal(entry,item,color);ctx.drawImage(entry.layer,0,0);
 return tip;
}
// Calibrated on the original 720 × 1280 PNG: pen tip (276, 1); extend the forearm past the canvas edge.
function drawPointer(ctx,point,image,angle=0,lift=0) {
 if(!image)return;
 const scale=HEIGHT/image.naturalHeight;
 ctx.save();ctx.translate(point[0],point[1]-lift*9);ctx.rotate(Math.cos(angle)*.035+lift*.055);
 ctx.globalAlpha=1-lift*.06;
 ctx.drawImage(image,-276*scale,-scale,image.naturalWidth*scale,image.naturalHeight*scale);
 ctx.restore();
}
function endpoint(item,entry,last) {
 const idx=last?-1:0;
 let point;
 if(item.effect==='stroke'){
  const [x,y]=item.paths.at(idx).at(idx);
  point=[x*item.width/item.viewWidth,y*item.height/item.viewHeight];
 }else if(item.effect==='write'){
  point=(!last&&entry.plan.bubble?.border[0])||entry.plan.paths.at(idx)?.at(idx)||entry.plan.bubble?.border.at(-1);
 }else{
  entry.path??=brushPath(item.width,item.height,item.direction,item.brush);
  point=entry.path.at(idx);
 }
 return point&&[item.x+point[0],item.y+point[1]];
}

// Adjacent pen actions share a short lift inside the incoming item's time.
// Never bridge an explicit pause, parallel track, sand reveal or hidden layer.
function handoff(previous,item,entry,slot,time) {
 if(!previous||item.join!=='after'||item.pointer!=='hand'||['slide','sand','trace'].includes(item.effect))return;
 const last=previous.item;
 if(last.pointer!=='hand'||['slide','sand','trace'].includes(last.effect)||last.hold||last.wait||last.freeze||item.delay||last.exit&&last.exit!=='none')return;
 const from=endpoint(last,previous.entry,true),to=endpoint(item,entry,false);
 if(!from||!to)return;
 const dx=to[0]-from[0],dy=to[1]-from[1];
 const duration=Math.min(.22,item.duration*.25,Math.hypot(dx,dy)/3100);
 if(duration<.015)return;
 const f=clamp((time-slot.start)/duration);
 if(f>=1)return {progress:clamp((time-slot.start-duration)/(item.duration-duration))};
 const eased=f*f*(3-2*f);
 return {point:[from[0]+dx*eased,from[1]+dy*eased],lift:Math.sin(Math.PI*f)*1.8};
}
// Compute the image and fingertip from the same translation. The final
// quarter of the action is reserved for releasing the picture and withdrawing.
function pushIn(ctx,item,entry,p,pointers) {
 const dx={right:-1,left:1,'tl-br':-1,'bl-tr':-1}[item.direction]??0;
 const dy={up:1,down:-1,'tl-br':-1,'bl-tr':1}[item.direction]??0;
 const ox=dx<0?-item.x-item.width-12:dx>0?WIDTH-item.x+12:0;
 const oy=dy<0?-item.y-item.height-12:dy>0?HEIGHT-item.y+12:0;
 const u=clamp(p/(item.pointer==='hand'?.67:1)),offset=1-u*u*(3-2*u);
 const x=item.x+ox*offset,y=item.y+oy*offset;
 ctx.drawImage(entry.source,x,y);
 if(item.pointer!=='hand')return;
 const f=clamp((p-.71)/.29),pull=f*f*(2-f);
 pointers.push({slide:true,x:x+item.width*(.5+dx*.16)+ox*pull,y:y+item.height*(.5+dy*.16)+oy*pull,
  angle:Math.atan2(-ox,oy),lift:Math.sin(f*Math.PI)});
}
function slideHand(ctx,gesture,image) {
 if(!image)return;
 // Fingertips at (512, 38) on the original 1024 x 1536 transparent photo.
 // Extend only the straight section below the wrist, never the hand itself.
 const s=.32+gesture.lift*.01;
 ctx.save();ctx.translate(gesture.x,gesture.y);ctx.rotate(gesture.angle);
 ctx.translate(-512*s,-38*s);
 ctx.drawImage(image,0,0,1024,1050,0,0,1024*s,1050*s);
 ctx.drawImage(image,0,1049,1024,487,0,1049*s,1024*s,Math.hypot(WIDTH,HEIGHT));
 ctx.restore();
}

let grain;
function paperGrain(ctx) {
 if(!grain) {
  grain=surface(256,256);
  const tile=context2D(grain),pixels=tile.createImageData(256,256);
  let seed=12345;
  const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)/16777216;
  for(let y=0;y<256;y++){
   const row=noise()-.5;
   let fiber=0;
   for(let x=0;x<256;x++){
    fiber=.91*fiber+.09*(noise()-.5);
    const n=row*3+fiber*40+noise()*8-4,i=(y*256+x)*4;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=n>0?255:0;
    pixels.data[i+3]=Math.abs(n)*1.9;
   }
  }
  tile.putImageData(pixels,0,0);
 }
 ctx.fillStyle=ctx.createPattern(grain,'repeat');ctx.fillRect(0,0,WIDTH,HEIGHT);
}

function drawCaption(ctx,cue,project) {
 if(!cue)return;
 ctx.save();
 const dark=project.captionStyle==='dark',size=project.captionSize??35;
 const width=WIDTH-108;
 ctx.font='600 '+size+'px "PingFang SC","Microsoft YaHei",sans-serif';
 const lines=cue.text.trim().split(/\r?\n/);
 if(lines.length===1&&ctx.measureText(lines[0]).width>width){
  const chars=Array.from(lines[0]),mid=Math.ceil(chars.length/2);
  let cut=mid;
  for(let d=0;d<Math.min(mid/3,10);d++){
   const match=[mid-d,mid+d].find(i=>/[\s、，。？！；,!?]/.test(chars[i-1]));
   if(match){cut=match;break;}
  }
  lines.splice(0,1,chars.slice(0,cut).join('').trimEnd(),chars.slice(cut).join('').trimStart());
 }
 ctx.textBaseline='middle';ctx.textAlign='center';ctx.lineJoin='round';
 const lineHeight=size*1.27,bottom=HEIGHT-22;
 let y=bottom-(lines.length-.5)*lineHeight;
 if(dark){
  const w=Math.min(width,Math.max(...lines.map(row=>ctx.measureText(row).width)))+36;
  ctx.fillStyle='rgba(27,26,34,.85)';ctx.beginPath();
  ctx.roundRect((WIDTH-w)/2,bottom-lineHeight*lines.length-5,w,lineHeight*lines.length+10,10);ctx.fill();
 }
 ctx.fillStyle=dark?'#ffffff':'#17171b';ctx.strokeStyle='rgba(255,255,255,.96)';ctx.lineWidth=size*.21;
 for(const row of lines){
  if(!dark)ctx.strokeText(row,WIDTH/2,y,width);
  ctx.fillText(row,WIDTH/2,y,width);y+=lineHeight;
 }
 ctx.restore();
}

export function renderScene(canvas,project,time,assets=new Map(),{editing=false}={}) {
 const ctx=context2D(canvas);
 ctx.clearRect(0,0,WIDTH,HEIGHT);ctx.fillStyle=project.background;ctx.fillRect(0,0,WIDTH,HEIGHT);
 if(project.paper)paperGrain(ctx);
 const cache=caches.get(canvas)??new Map(),slots=drawingSchedule(project.items),pointers=[];
 const elapsed=time;
 if(!editing&&project.items.some(i=>i.freeze))time=drawingTime(timedPauses(project.items,slots),time);
 if(editing)time=Infinity;
 const camera=!editing&&cameraAt(project.items,slots,time);
 const zoomed=camera&&camera.scale>1;
 if(zoomed){
  ctx.save();
  ctx.setTransform(camera.scale,0,0,camera.scale,camera.x,camera.y);
 }
 caches.set(canvas,cache);
 for(const id of cache.keys())if(!project.items.some(i=>i.id===id&&!i.hidden))cache.delete(id);
 let previous=null;
 project.items.forEach((item,index)=>{
  const slot=slots[index];
  if(!slot)return;
  if(item.type==='camera'){previous=null;return;}
  if(time<slot.start){previous=null;return;}
  let p=progressAt(time,slot);
  const leaving=!editing&&slot.finish>slot.holdEnd&&time>slot.holdEnd+1e-8;
  if(leaving&&time>=slot.finish-1e-8){previous=null;return;}
  const entry=layerFor(cache,item,assets);
  const move=p<1&&handoff(previous,item,entry,slot,time);
  previous={item,entry};
  if(move?.point){pointers.push(move);return;}
  if(move)p=move.progress;
  if(p<=0)return;
  if(p<1&&item.effect==='slide'){pushIn(ctx,item,entry,p,pointers);return;}
  ctx.save();ctx.translate(item.x,item.y);
  if(item.type==='path')ctx.globalAlpha=item.opacity??1;
  if(leaving){
   const v=clamp((time-slot.holdEnd)/(slot.finish-slot.holdEnd)),f=v*v*(3-2*v);
   if(item.exit==='fade')ctx.globalAlpha*=1-f;
   const side=item.exitDirection??defaultExitDirection(item);
   if(item.exit==='wipe'){
    const horizontal=side==='left'||side==='right';
    ctx.beginPath();
    ctx.rect(side==='right'?item.width*f:0,side==='down'?item.height*f:0,
      item.width*(horizontal?1-f:1),item.height*(horizontal?1:1-f));
    ctx.clip();
   }
   if(item.exit==='slide'){
    if(['up','down'].includes(side))ctx.translate(0,(side==='up'?-item.y-item.height:HEIGHT-item.y)*f);
    else ctx.translate((side==='left'?-item.x-item.width:WIDTH-item.x)*f,0);
   }
  }
  ctx.beginPath();ctx.rect(0,0,item.width,item.height);ctx.clip();
  let tip;
  // Repaint complete layers from their originals when magnified. A cached
  // board-resolution thumbnail would lose report text and fine pen strokes.
  if(p>=1&&zoomed)drawSource(ctx,item,entry.image,entry.plan);
  else if(p>=1)ctx.drawImage(entry.source,0,0);
  else if(item.effect==='trace')tip=drawTrace(ctx,item,entry,p);
  else if(item.effect==='write'&&entry.plan.bubble)tip=writeBubble(ctx,item,entry,p);
  else if(item.effect==='stroke'||item.effect==='write') {
   const fillProgress=clamp((p-.86)/.14);
   if(item.fill)p=clamp(p/.86);
   const write=item.effect==='write';
   const paths=write?entry.plan.paths:item.paths;
   entry.metrics??=strokeMetrics(paths);
   const state=strokeState(paths,p,entry.metrics);
   if(write)drawText(ctx,item,entry.plan,state.paths);
   else if(p===1){
    ctx.globalAlpha*=fillProgress;
    ctx.drawImage(entry.source,0,0);ctx.globalAlpha=item.opacity??1;
    drawPaths(ctx,item,[...item.paths]);
   } else drawPaths(ctx,item,state.paths);
   if(state.tip)tip={point:write?state.tip:[state.tip[0]*item.width/item.viewWidth,state.tip[1]*item.height/item.viewHeight],lift:state.lift};
  } else {
   tip=reveal(entry,item,p);
   ctx.drawImage(entry.layer,0,0);
  }
  ctx.restore();
  if(tip && item.pointer==='hand')pointers.push({...tip,point:[item.x+tip.point[0],item.y+tip.point[1]]});
 });
 if(zoomed)ctx.restore();
 // Keep the hand life-sized on screen while the nib follows the board.
 for(const pen of pointers){
  if(zoomed){
   const move=(x,y)=>[camera.x+x*camera.scale,camera.y+y*camera.scale];
   if(pen.slide)[pen.x,pen.y]=move(pen.x,pen.y);
   else pen.point=move(...pen.point);
  }
  if(pen.slide)slideHand(ctx,pen,assets.get(SLIDE_ASSET));
  else drawPointer(ctx,pen.point,assets.get(HAND_ASSET),pen.angle,pen.lift);
 }
 if(!editing)drawCaption(ctx,captionAt(project,elapsed),project);
}
