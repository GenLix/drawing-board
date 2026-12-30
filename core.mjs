export const WIDTH = 1280, HEIGHT = 720;
export const DIRECTIONS = { 'tl-br': '↘ 左上 → 右下', 'bl-tr': '↗ 左下 → 右上', down: '↓ 从上往下', up: '↑ 从下往上', right: '→ 从左往右', left: '← 从右往左' };
export const EFFECTS = { brush: '涂刷显现', sand: '沙粒显现', stroke: '逐笔描线', write: '按笔顺书写', slide: '推入画面', trace: '描边上色', focus: '局部放大' };
export const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export function drawingSchedule(items) {
  let previous = { start: 0, finish: 0 };
  return items.map(item => {
    if (item.hidden) return null;
    const start = (item.join === 'with' ? previous.start : previous.finish) + item.delay;
    const end=start+item.duration,holdEnd=end+(item.hold??0);
    const exit=item.exit&&item.exit!=='none'?(item.exitDuration??.5):0;
    previous = { start,end,holdEnd,finish:holdEnd+exit };
    return previous;
  });
}
// A rehearsed stop freezes the whole board, including other parallel drawings.
// Keep a drawing clock and map it to elapsed video time at the boundary.
export function timedPauses(items,slots=drawingSchedule(items)) {
  const pauses=[];
  for(const [i,item] of items.entries()){
    if(!item.freeze||!slots[i])continue;
    pauses.push({id:item.id,at:slots[i].holdEnd,duration:item.freeze});
  }
  let shift=0;
  return pauses.sort((a,b)=>a.at-b.at).map(p=>{
    const start=p.at+shift;
    shift+=p.duration;
    return {...p,start,end:p.at+shift};
  });
}
export function elapsedTime(pauses,t,after=false) {
  let result=t;
  for(const p of pauses)if(p.at<t-1e-8||(after&&p.at<=t+1e-8))result+=p.duration;
  return result;
}
export function drawingTime(pauses,t) {
  let shift=0;
  for(const p of pauses){
    if(t<p.start)break;
    if(t<=p.end+1e-8)return p.at;
    shift+=p.duration;
  }
  return t-shift;
}
export function defaultExitDirection(item) {
  return item.exit==='wipe'?'right':(['tl-br','bl-tr'].includes(item.direction)?'left':item.direction);
}
export function schedule(items) {
  const slots=drawingSchedule(items);
  if(!items.some(i=>i.freeze))return slots;
  const pauses=timedPauses(items,slots);
  return slots.map(s=>s&&({
    start:elapsedTime(pauses,s.start,true),end:elapsedTime(pauses,s.end),
    holdEnd:elapsedTime(pauses,s.holdEnd,true),finish:elapsedTime(pauses,s.finish,s.holdEnd===s.finish)
  }));
}
export const sceneDuration = items => Math.max(0,...schedule(items).map(slot=>slot?.finish ?? 0));
export function audioEnd(track) {
  return track?track.start+track.duration:0;
}
export function projectDuration(project) {
  const animation=sceneDuration(project.items);
  return animation?Math.max(animation,project.captions?.at(-1)?.end??0,audioEnd(project.narration)):0;
}
// The previous subtitle stays visible on the exact frame at a manual pause.
// A seek to zero is always blank, even if the first subtitle starts at zero.
export function captionAt(project,time) {
  if(!time || !project.captions?.length)return null;
  if(Math.abs(projectDuration(project)-time)<1e-8||pausePoints(project.items).some(stop=>Math.abs(stop-time)<1e-8))time-=1e-7;
  const cue=project.captions.find(c=>time>=c.start && time<c.end);
  return cue??null;
}
export function validateCaptions(captions) {
  if(!Array.isArray(captions) || captions.length>500)throw new Error('一张画面最多可设 500 条字幕');
  let last=0;
  for(const [index,cue] of captions.entries()){
    const msg='第 '+(index+1)+' 条字幕';
    if(!cue||!Number.isFinite(cue.start)||!Number.isFinite(cue.end)||cue.start<0||cue.end>26400||cue.end-cue.start<.001-1e-8)throw new Error(msg+'的时间范围无效');
    if(cue.start<last)throw new Error(msg+'与上一条重叠，请按时间排序');
    if(typeof cue.text!=='string'||!cue.text.trim()||cue.text.length>120||cue.text.split(/\r?\n/).length>2)throw new Error(msg+'需要 1 至 2 行文字，最多 120 个字符');
    last=cue.end;
  }
  return captions;
}
// Subtracting a rehearsed hold can leave the clock a few ulps short of the
// final frame. Snap to the boundary so the tip disappears when the ink ends.
export const progressAt = (time, slot) => !slot || time<=slot.start+1e-8 ? 0 : time>=slot.end-1e-8 ? 1 : (time-slot.start)/(slot.end-slot.start);

// A camera is an ordinary timed step. Its rectangle is the visible board area,
// never a new image layer. Fit any selection to the output aspect ratio.
export function cameraBox(cx,cy,width,height=0) {
  const w=clamp(Math.max(width,height*WIDTH/HEIGHT),WIDTH/4,WIDTH),h=w*HEIGHT/WIDTH;
  return {x:clamp(cx-w/2,0,WIDTH-w),y:clamp(cy-h/2,0,HEIGHT-h),width:w,height:h};
}
export function cameraAt(items,slots,time) {
  const full={x:0,y:0,scale:1},steps=[];
  items.forEach((item,i)=>{
    if(item.type==='camera'&&slots[i]&&slots[i].start<=time)steps.push({item,slot:slots[i]});
  });
  if(!steps.length)return full;
  // Overlaps hand off at the new step's start, including during a return.
  steps.sort((a,b)=>a.slot.start-b.slot.start);
  const mix=(a,b,t)=>{
    const f=t*t*(3-2*t);
    if(t<=0)return a;
    if(t>=1)return b;
    return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,scale:a.scale+(b.scale-a.scale)*f};
  };
  let view=full;
  for(const [n,{item,slot}] of steps.entries()){
    const at=steps[n+1]?.slot.start??time,scale=WIDTH/item.width;
    const target={x:-item.x*scale,y:-item.y*scale,scale};
    if(at>slot.holdEnd&&item.exit==='return'){
      view=mix(target,full,progressAt(at,{start:slot.holdEnd,end:slot.finish}));
    }else view=mix(view,target,progressAt(at,slot));
  }
  return view;
}

// A manual stop belongs to the live player, never to the continuous video clock.
// Sort by actual time because parallel items can finish out of order.
export function pausePoints(items) {
  const slots=schedule(items);
  return items.flatMap((item,i)=>item.wait && slots[i] ? [slots[i].holdEnd] : []).sort((a,b)=>a-b);
}
export function nextPause(stops,from,to) {
  return stops.find(t=>t>from+1e-8 && t<=to);
}
const vectors = { 'tl-br': [Math.SQRT1_2, Math.SQRT1_2], 'bl-tr': [Math.SQRT1_2, -Math.SQRT1_2], down: [0,1], up: [0,-1], right: [1,0], left: [-1,0] };
export function brushPath(w, h, direction, size) {
  const [nx,ny] = vectors[direction];
  const pad = size * .3, corners = [[-pad,-pad],[w+pad,-pad],[w+pad,h+pad],[-pad,h+pad]];
  const projected = corners.map(([x,y]) => x*nx+y*ny);
  const min = Math.min(...projected), max = Math.max(...projected);
  const steps = Math.ceil((max-min)/(size*.7));
  const points = [];
  for (let i=0; i<=steps; i++) {
    const level = min+(max-min)*(i+.05)/(steps+.1), hits = [];
    for (let j=0;j<4;j++) {
      const a=corners[j], b=corners[(j+1)%4], da=a[0]*nx+a[1]*ny, db=b[0]*nx+b[1]*ny;
      if (Math.abs(db-da)<1e-9) continue;
      const f=(level-da)/(db-da);
      if(f>=0 && f<=1) hits.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);
    }
    hits.sort((a,b)=>(-ny*a[0]+nx*a[1])-(-ny*b[0]+nx*b[1]));
    // Start each direction at the appropriate edge; alternate to form real brush passes.
    if ((i%2===0) === (ny<0 || (ny===0 && nx>0))) hits.reverse();
    if(hits.length>=2) points.push(hits[0],hits.at(-1));
  }
  return points;
}
export function pathLength(points) {
  let n=0; for(let i=1;i<points.length;i++) n+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
  return n;
}
export function prefixPath(points, progress, length) {
  if(progress<=0 || !points.length) return [];
  if(progress>=1) return points;
  let remaining=(length??pathLength(points))*progress;
  const result=[points[0]];
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(remaining>=len) { result.push(b); remaining-=len; }
    else { const f=len ? remaining/len : 0; result.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]); break; }
  }
  return result;
}
export function strokeMetrics(paths) {
  const lengths=paths.map(pathLength);
  const gaps=paths.map((path,i)=>{
    if(i===paths.length-1)return 0;
    const a=path.at(-1),b=paths[i+1][0];
    return Math.hypot(b[0]-a[0],b[1]-a[1])*.45;
  });
  return {lengths,gaps,total:lengths.reduce((a,b)=>a+b,0)+gaps.reduce((a,b)=>a+b,0)};
}
// Drawing and the visible pen share this state, including lifts between separate strokes.
export function strokeState(paths,progress,metrics) {
  if(!paths.length || progress<=0)return {paths:[],tip:null,drawing:false,lift:0};
  if(progress>=1)return {paths,tip:paths.at(-1).at(-1),drawing:false,lift:0};
  const {lengths,gaps,total}=metrics??strokeMetrics(paths);
  let remaining=clamp(progress)*total;
  const visible=[];
  for(let i=0;i<paths.length;i++) {
    if(remaining<lengths[i]) {
      const partial=remaining>0?prefixPath(paths[i],remaining/lengths[i],lengths[i]):[paths[i][0]];
      visible.push(partial);
      return {paths:visible,tip:partial.at(-1),drawing:true,lift:0};
    }
    visible.push(paths[i]);remaining-=lengths[i];
    if(remaining<gaps[i]) {
      const f=remaining/gaps[i],a=paths[i].at(-1),b=paths[i+1][0];
      return {paths:visible,tip:[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f],drawing:false,lift:Math.sin(Math.PI*f)};
    }
    remaining-=gaps[i];
  }
  return {paths:visible,tip:paths.at(-1).at(-1),drawing:false,lift:0};
}
export function brushTip(path,progress=1) {
  const partial=prefixPath(path,progress),point=partial.at(-1);
  if(!point)return null;
  const before=partial.at(-2)??point;
  return {point,angle:Math.atan2(point[1]-before[1],point[0]-before[0]),lift:0};
}
export function sandThreshold(x,y,w,h,direction) {
  const [nx,ny]=vectors[direction];
  const min=Math.min(0,nx*w)+Math.min(0,ny*h), max=Math.max(0,nx*w)+Math.max(0,ny*h);
  let seed=Math.imul((x>>1)+1,374761393)^Math.imul((y>>1)+1,668265263);
  seed=Math.imul(seed^(seed>>>13),1274126177);
  const noise=((seed^(seed>>>16))>>>0)/4294967296;
  return clamp(.04+.78*((nx*x+ny*y-min)/(max-min))+.16*noise);
}
const titleStrokes = [
 [[93,18],[42,31]],[[26,56],[108,53]],[[16,86],[117,81]],[[70,27],[70,120],[65,136],[51,129]],
 [[157,24],[133,64],[157,60]],[[168,48],[137,95],[169,87]],[[133,121],[174,105]],
 [[213,23],[195,50],[177,65]],[[213,23],[234,47],[253,57]],[[192,69],[236,67]],
 [[181,89],[251,87]],[[211,89],[191,121],[237,116]],[[228,104],[245,126]]
];
const base = { x:0,y:0,width:300,height:100,duration:1,delay:.12,hold:0,pointer:'hand',join:'after',effect:'brush',direction:'right',brush:32,color:'#253e42' };
export function demoProject() {
 return { version:1,background:'#fffdf8',items:[
  {...base,id:'title',name:'手绘 · 笔画标题',type:'path',x:90,y:70,width:280,height:145,duration:1.4,delay:0,effect:'stroke',brush:5,paths:titleStrokes,viewWidth:270,viewHeight:150},
  {...base,id:'subtitle',pointer:'none',name:'让想法，一笔一笔成形。',type:'text',text:'让想法，\n一笔一笔成形。',x:420,y:91,width:650,height:125,fontSize:43,duration:1,join:'with',delay:.4},
  {...base,id:'landscape',hold:.8,name:'左侧 · 山间风景',type:'art',art:'landscape',x:90,y:282,width:455,height:300,duration:2,effect:'brush',direction:'tl-br',brush:42},
  {...base,id:'arrow',name:'连接 · 一条手绘箭头',type:'path',x:568,y:388,width:175,height:75,duration:.6,brush:3.5,effect:'stroke',paths:[[[4,55],[23,34],[48,22],[82,17],[116,21],[158,33]],[[142,14],[161,33],[139,44]]],viewWidth:170,viewHeight:70,color:'#b96443'},
  {...base,id:'plant',name:'右侧 · 生长的枝叶',type:'art',art:'plant',x:800,y:285,width:270,height:275,duration:1.6,effect:'sand',direction:'bl-tr',brush:28},
  {...base,id:'caption',hold:1,name:'把细节，留给每一次生长。',type:'text',text:'把细节，留给每一次生长。',x:750,y:594,width:430,height:55,fontSize:23,color:'#65736e',duration:.8,direction:'right'}
 ]};
}
export const MAX_PROJECT_BYTES=32*1024*1024;
export function projectJSON(value) {
 const json=JSON.stringify(value);
 if(new TextEncoder().encode(json).length>MAX_PROJECT_BYTES) throw new Error('项目超过 32 MB，请减少图片或缩小素材');
 return json;
}
export async function readProject(file) {
 // Older editors indented every single path coordinate, sometimes quintupling the size.
 if(file.size>MAX_PROJECT_BYTES*5)throw new Error('文件过大，请选择描画项目');
 let source=(await file.text()).trimStart();
 if(source.startsWith('<')){
  // Read only our inert data block. Never navigate to or parse untrusted markup
  // in a browser document, even one detached from the editor.
  const header='<'+'script id="scene-data" type="application/json">';
  const from=source.indexOf(header);
  if(from<0)throw new Error('请选择由描画导出的演示 HTML 文件');
  const start=from+header.length,end=source.indexOf('</'+'script>',start);
  if(end<0)throw new Error('演示文件中的项目数据不完整');
  source=source.slice(start,end);
 }
 let value;
 try{value=JSON.parse(source);}catch{throw new Error('项目数据损坏，请检查文件是否完整');}
 return validateProject(value,{copy:false});
}
export function validateProject(value,{copy=true}={}) {
 const fail=message=>{throw new Error(message);};
 if(!value || value.version!==1 || typeof value.background!=='string' || !/^#[0-9a-f]{6}$/i.test(value.background)) fail('项目格式或背景色无效');
 if(value.title!==undefined && (typeof value.title!=='string' || value.title.length>80))fail('项目名称最多 80 个字符');
 projectJSON(value);
 if(value.paper!==undefined && typeof value.paper!=='boolean')fail('纸纹设置无效');
 if(value.narration!==undefined){
  const n=value.narration;
  if(typeof n?.src==='string'&&n.src.startsWith('narration.'))fail('此工程的旁白存放在外部，请打开项目 JSON 或独立演示 HTML');
  if(!n||typeof n.src!=='string'||n.src.length>16*1024*1024+64||!/^data:audio\/(?:wav|mpeg|mp4|ogg|webm);base64,[A-Za-z0-9+/]+={0,2}$/.test(n.src))fail('旁白需要内嵌的本地音频');
  if(typeof n.name!=='string'||n.name.length>160)fail('旁白名称无效');
  if(!Number.isFinite(n.duration)||n.duration<=0||n.duration>300)fail('单段旁白最长为 5 分钟');
  if(!Number.isFinite(n.start)||n.start<0||n.start>600)fail('旁白开始时间应在 0 至 600 秒之间');
  if(!Number.isFinite(n.volume)||n.volume<=0||n.volume>1)fail('旁白音量无效');
 }
 if(value.captions!==undefined)validateCaptions(value.captions);
 if(value.captionSize!==undefined && (!Number.isFinite(value.captionSize)||value.captionSize<22||value.captionSize>52))fail('字幕字号须在 22 至 52 之间');
 if(value.captionStyle!==undefined && !['outline','dark'].includes(value.captionStyle))fail('字幕样式无效');
 if(!Array.isArray(value.items) || value.items.length>40) fail('项目最多支持 40 个元素');
 const ids=new Set();
 for(const item of value.items) {
  if(!item || typeof item.id!=='string' || !item.id || item.id.length>100 || ids.has(item.id)) fail('元素编号重复或无效'); ids.add(item.id);
  if(typeof item.name!=='string' || item.name.length>120) fail('元素名称过长或无效');
  for(const [key,min,max] of [['x',0,WIDTH],['y',0,HEIGHT],['width',8,WIDTH],['height',8,HEIGHT],['duration',.1,30],['delay',0,30],['brush',1,150]]) {
   if(!Number.isFinite(item[key]) || item[key]<min || item[key]>max) fail(`元素 ${item.name} 的 ${key} 超出范围`);
  }
  if(item.hold!==undefined && (!Number.isFinite(item.hold) || item.hold<0 || item.hold>600)) fail('画后停顿应在 0 到 600 秒之间');
  if(item.freeze!==undefined&&(!Number.isFinite(item.freeze)||item.freeze<0||item.freeze>600||item.freeze&&item.wait))fail('排练停顿应在 0 到 600 秒之间，不能与手动停顿同时开启');
  const exits=item.type==='camera'?['none','return']:['none','fade','wipe','slide'];
  if(item.exit!==undefined&&!exits.includes(item.exit))fail('退场方式无效');
  if(item.exitDirection!==undefined&&!['left','right','up','down'].includes(item.exitDirection))fail('退场方向无效');
  if(item.exitDuration!==undefined&&(!Number.isFinite(item.exitDuration)||item.exitDuration<.1||item.exitDuration>10))fail('退场时间应在 0.1 到 10 秒之间');
  if(item.group!==undefined&&(typeof item.group!=='string'||!item.group||item.group.length>100))fail('移动组合无效');
  if(item.pointer!==undefined && !['none','hand'].includes(item.pointer)) fail('绘制工具无效');
  for(const key of ['hidden','wait'])if(item[key]!==undefined && typeof item[key]!=='boolean')fail('元素显示或停顿设置无效');
  if(item.x+item.width>WIDTH+.01 || item.y+item.height>HEIGHT+.01) fail('元素超出画面边界');
  if(typeof item.effect!=='string'||typeof item.direction!=='string'||!Object.hasOwn(EFFECTS,item.effect) || !Object.hasOwn(DIRECTIONS,item.direction) || !['after','with'].includes(item.join)) fail('绘制效果、方向或时序无效');
  if(typeof item.color!=='string'||!/^#[0-9a-f]{6}$/i.test(item.color)) fail('颜色格式无效');
  if(item.type==='camera') {
   if(item.width<WIDTH/4-.01||Math.abs(item.height-item.width*HEIGHT/WIDTH)>.01)fail('镜头区域应为 16∶9，最大放大 4 倍');
  } else if(item.type==='text') {
   if(item.bubble!==undefined && !['none','left','right','top-left','top-right'].includes(item.bubble))fail('对话框方向无效');
   if(typeof item.text!=='string' || item.text.length>1000 || !Number.isFinite(item.fontSize) || item.fontSize<10 || item.fontSize>200) fail('文字内容或字号无效');
   if(item.align!==undefined && !['left','center','right'].includes(item.align))fail('文字对齐方式无效');
  } else if(item.type==='image') {
   if(item.fit!==undefined && !['contain','cover'].includes(item.fit))fail('图片适配方式无效');
   if(typeof item.src!=='string' || item.src.length>12*1024*1024 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(item.src)) fail('图片必须是嵌入的 PNG、JPEG 或 WebP');
  } else if(item.type==='art') {
   if(!['landscape','plant'].includes(item.art)) fail('未知示例素材');
  } else if(item.type==='path') {
   if(item.fill!==undefined && (typeof item.fill!=='string'||!/^#[0-9a-f]{6}$/i.test(item.fill)))fail('填充颜色无效');
   if(item.opacity!==undefined && (!Number.isFinite(item.opacity)||item.opacity<.05||item.opacity>1))fail('笔画透明度无效');
   if(!Number.isFinite(item.viewWidth) || !Number.isFinite(item.viewHeight) || item.viewWidth<=0 || item.viewHeight<=0 || item.viewWidth>1280 || item.viewHeight>720) fail('笔画尺寸无效');
   if(!Array.isArray(item.paths) || item.paths.length>100 || !item.paths.length) fail('笔画数量无效');
   let count=0;
   for(const points of item.paths) {
    if(!Array.isArray(points) || points.length<2) fail('笔画至少需要两个点');
    count+=points.length;
    for(const p of points) if(!Array.isArray(p) || p.length!==2 || !p.every(Number.isFinite) || p[0]<0 || p[0]>item.viewWidth || p[1]<0 || p[1]>item.viewHeight) fail('笔画坐标无效');
   }
   if(count>20000) fail('笔画过于复杂');
  } else fail('未知元素类型');
  if(item.effect==='stroke' && item.type!=='path') fail('逐笔描线需要笔画路径');
  if((item.effect==='focus')!==(item.type==='camera'))fail('局部放大需要镜头区域');
  if(item.effect==='write' && item.type!=='text') fail('按笔顺书写需要文字');
  if(['slide','trace'].includes(item.effect) && !['image','art'].includes(item.type)) fail('推入或描边需要图片');
 }
 return copy?structuredClone(value):value;
}
export function newItem(type) {
 const id=crypto.randomUUID();
 if(type==='camera')return {...base,id,type,name:'局部放大',effect:'focus',pointer:'none',duration:.6,delay:0,hold:1.5,exit:'return',exitDuration:.6,...cameraBox(WIDTH/2,HEIGHT/2,WIDTH/2)};
 return {...base,id,name:type==='text'?'写下你的想法':'新的图片',type,x:390,y:300,width:500,height:120,duration:1.5,color:'#272622',...(type==='text'?{text:'写下你的想法',fontSize:56,align:'center',effect:'write',brush:4}:{})};
}
