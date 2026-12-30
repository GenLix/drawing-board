import { WIDTH, HEIGHT, clamp, newItem, cameraBox } from './core.mjs';
import { icon } from './icons.mjs';
import { hasInk } from './renderer.mjs';

const $=id=>document.getElementById(id);
const round=value=>Math.round(value*100)/100;
const drawingTools=['pen','arrow','circle','box','boldArrow','highlight','camera'];
const marks={
  camera:{name:'放大'},
  pen:{name:'自由笔画'},circle:{name:'圆圈'},arrow:{name:'箭头'},
  box:{name:'重点框',brush:4,color:'#db4040'},
  boldArrow:{name:'粗箭头',brush:4,color:'#232631',fill:'#78c5f8'},
  highlight:{name:'荧光笔',brush:30,color:'#ffd427',opacity:.48}
};

// Fit each new batch, preserving file order and the aspect ratios of the
// sources. Leave space for headings, captions and anything already on stage.
export function arrangeImages(added,existing,{captions=false,columns=0}={}) {
  existing=existing.filter(i=>i.type!=='camera');
  const top=Math.max(58,...existing.filter(i=>!i.hidden&&i.y+i.height<=HEIGHT*.36).map(i=>i.y+i.height+18));
  const bottom=Math.min(captions?HEIGHT-112:HEIGHT-58,...existing.filter(i=>!i.hidden&&i.y>HEIGHT*.72).map(i=>i.y-18));
  const gap=added.length>12?14:28,w=WIDTH-100,h=bottom-top;
  const grid=cols=>{
    const rows=Math.ceil(added.length/cols),cw=(w+gap)/cols-gap,ch=(h+gap)/rows-gap;
    if(Math.min(cw,ch)<8)return;
    let score=0;
    const boxes=added.map((item,i)=>{
      const row=Math.floor(i/cols),n=Math.min(added.length-row*cols,cols);
      const x=WIDTH/2+(i%cols-(n-1)/2)*(cw+gap),y=top+row*(ch+gap)+ch/2;
      const k=Math.min(cw/item.width,ch/item.height);
      const width=Math.round(item.width*k),height=Math.round(item.height*k);
      score+=Math.sqrt(width*height);
      return {...item,x:Math.round(x-width/2),y:Math.round(y-height/2),width,height};
    });
    if(boxes.some(i=>Math.min(i.width,i.height)<8))return;
    return {boxes,score:score*(.85+.15*added.length/(cols*rows))};
  };
  const best=columns?grid(columns):Array.from({length:added.length},(_,i)=>grid(i+1))
    .filter(Boolean).sort((a,b)=>b.score-a.score)[0];
  if(!best)throw new Error('图片比例差异较大，请改用自动布局或分批导入');
  return best.boxes;
}

export function resizeBox(item,corner,dx,dy,lock) {
  const sx=corner.includes('w')?-1:1,sy=corner.includes('n')?-1:1;
  const right=item.x+item.width,bottom=item.y+item.height;
  const maxW=sx>0?WIDTH-item.x:right,maxH=sy>0?HEIGHT-item.y:bottom;
  let width=clamp(item.width+dx*sx,8,maxW),height=clamp(item.height+dy*sy,8,maxH);
  if(item.type==='camera'){
    width=clamp(Math.abs(dx)>Math.abs(dy)?width:height*WIDTH/HEIGHT,WIDTH/4,Math.min(maxW,maxH*WIDTH/HEIGHT));
    height=width*HEIGHT/WIDTH;
    return {x:sx>0?item.x:Math.max(0,right-width),y:sy>0?item.y:Math.max(0,bottom-height),width,height};
  }
  if(lock) {
    const factor=Math.abs(dx)>Math.abs(dy)?width/item.width:height/item.height;
    const ratio=clamp(factor,Math.max(8/item.width,8/item.height),Math.min(maxW/item.width,maxH/item.height));
    width=item.width*ratio;height=item.height*ratio;
  }
  return {x:round(sx>0?item.x:right-width),y:round(sy>0?item.y:bottom-height),width:round(width),height:round(height)};
}

function snap(position,size,bound,targets,threshold,guide) {
  let result=position,closest=threshold,match;
  for(const target of targets)for(const delta of [0,size/2,size]) {
    const distance=Math.abs(target-(position+delta));
    if(distance<closest && target>=delta && target-delta+size<=bound) {
      closest=distance;result=target-delta;match=target;
    }
  }
  guide.hidden=match===undefined;
  if(!guide.hidden)guide.style[bound===WIDTH?'left':'top']=100*match/bound+'%';
  return round(clamp(result,0,bound-size));
}
function shape(tool,points) {
  const [x,y]=points[0],[ex,ey]=points.at(-1);
  if(tool==='highlight')return [[[x,y],[ex,ey]]];
  if(tool==='box')return [[[x,y],[ex,y],[ex,ey],[x,ey],[x,y]]];
  if(tool==='boldArrow'){
    const d=Math.hypot(ex-x,ey-y)||1,ux=(ex-x)/d,uy=(ey-y)/d;
    const radius=Math.min(48,d*.28),neck=d-radius*1.18;
    const map=([a,b])=>[x+a*ux-b*uy*radius,y+a*uy+b*ux*radius];
    return [[[0,-.43],[neck,-.43],[neck,-1],[d,0],[neck,1],[neck,.43],[0,.43],[0,-.43]].map(map)];
  }
  if(tool==='arrow') {
    const angle=Math.atan2(ey-y,ex-x),radius=Math.min(32,Math.hypot(ex-x,ey-y)*.35);
    const wing=offset=>[ex-radius*Math.cos(angle+offset),ey-radius*Math.sin(angle+offset)];
    return [[points[0],[ex,ey]],[wing(-.48),[ex,ey],wing(.48)]];
  }
  if(tool==='circle') {
    const cx=(x+ex)/2,cy=(y+ey)/2;
    return [Array.from({length:81},(_,i)=>{
      const a=i*Math.PI/40;
      return [cx+(ex-cx)*Math.sin(a),cy-(ey-cy)*Math.cos(a)];
    })];
  }
  return [points];
}

export function recordedPath(tool,points) {
  const paths=shape(tool,points).map(path=>path.map(([x,y])=>[round(clamp(x,0,WIDTH)),round(clamp(y,0,HEIGHT))]));
  const all=paths.flat(),xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
  const pad=tool==='highlight'?22:6;
  const x=clamp(Math.floor(Math.min(...xs))-pad,0,WIDTH-8),y=clamp(Math.floor(Math.min(...ys))-pad,0,HEIGHT-8);
  const width=clamp(Math.ceil(Math.max(...xs))-x+pad,8,WIDTH-x),height=clamp(Math.ceil(Math.max(...ys))-y+pad,8,HEIGHT-y);
  return {...newItem('path'),x,y,width,height,viewWidth:width,viewHeight:height,
    effect:'stroke',brush:5,duration:.8,delay:0,...marks[tool],
    paths:paths.map(path=>path.map(p=>[round(p[0]-x),round(p[1]-y)]))};
}

function focusRegion(points){
  const [x,y]=points[0],[x2,y2]=points.at(-1);
  const width=Math.abs(x2-x),height=Math.abs(y2-y);
  return cameraBox((x+x2)/2,(y+y2)/2,width+height<6?WIDTH/2:width,height);
}

export function setupStage({items,current,select,editText,change,add,returnToEdit,locked}) {
  const canvas=$('scene'),ink=$('ink'),selection=$('selection'),viewport=$('viewport');
  let mode='select',drag=null,zoom=1;
  function point(e) {
    const r=canvas.getBoundingClientRect();
    return [clamp((e.clientX-r.left)/r.width*WIDTH,0,WIDTH),clamp((e.clientY-r.top)/r.height*HEIGHT,0,HEIGHT)];
  }
  function hit([x,y],precise=false) {
    const inside=i=>!i.hidden&&x>=i.x&&x<=i.x+i.width&&y>=i.y&&y<=i.y+i.height;
    const target=current();
    if(target?.type==='camera'&&!selection.hidden&&inside(target))return target;
    const candidates=items().filter(i=>i.type!=='camera'&&inside(i));
    if(precise&&candidates.length>1) {
      const visible=candidates.findLast(i=>hasInk(canvas,i,x,y));
      if(visible)return visible;
      return candidates.findLast(i=>i.type==='text')??candidates.at(-1);
    }
    return candidates.at(-1);
  }
  function begin(e) {
    if(e.button!==0||drag||mode!=='select')return;
    const start=point(e),corner=e.target.dataset.corner;
    const item=corner?current():hit(start,true);
    select(item?.id??null);
    if(!item)return;
    e.preventDefault();
    const others=items().filter(i=>i.id!==item.id&&!i.hidden&&(!item.group||i.group!==item.group));
    drag={id:e.pointerId,start,item,corner,
      horizontal:[WIDTH/2,...others.flatMap(i=>[i.x,i.x+i.width/2,i.x+i.width])],
      vertical:[HEIGHT/2,...others.flatMap(i=>[i.y,i.y+i.height/2,i.y+i.height])]
    };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor=corner?getComputedStyle(e.target).cursor:'grabbing';
  }
  canvas.onpointerdown=selection.onpointerdown=begin;
  canvas.ondblclick=e=>{
    const item=hit(point(e),true);
    if(item?.type==='text'){select(item.id);editText();}
  };
  canvas.onpointermove=e=>{
    const [x,y]=point(e);
    if(!drag){canvas.style.cursor=hit([x,y])?'move':'default';return;}
    if(drag.id!==e.pointerId||drag.points)return;
    const {item,corner,start}=drag;
    const dx=x-start[0],dy=y-start[1];
    if(!drag.value&&Math.hypot(dx,dy)<2)return;
    if(corner)drag.value=resizeBox(item,corner,dx,dy,e.shiftKey||locked());
    else {
      const distance=e.altKey?0:4*WIDTH/canvas.clientWidth;
      drag.value={
        x:snap(item.x+dx,item.width,WIDTH,drag.horizontal,distance,$('x-guide')),
        y:snap(item.y+dy,item.height,HEIGHT,drag.vertical,distance,$('y-guide'))
      };
    }
    change(drag.value,'preview');
  };
  function end(e,cancel=false) {
    if(!drag||e.pointerId!==drag.id)return;
    const data=drag;drag=null;
    $('x-guide').hidden=$('y-guide').hidden=true;
    canvas.style.cursor='';
    if(data.points) {
      paintInk();
      if(cancel||data.points.length<2&&mode!=='camera')return;
      const item=mode==='camera'?{...newItem('camera'),...focusRegion(data.points)}:recordedPath(mode,data.points);
      if(mode!=='pen')tool('select');
      add(item);
    }else if(data.value)change(data.value,cancel?'cancel':'commit');
  }
  canvas.onpointerup=ink.onpointerup=e=>end(e);
  canvas.onpointercancel=ink.onpointercancel=e=>end(e,true);
  canvas.onlostpointercapture=ink.onlostpointercapture=e=>end(e,true);

  function paintInk() {
    const ctx=ink.getContext('2d');
    ctx.clearRect(0,0,WIDTH,HEIGHT);
    if(!drag?.points)return;
    if(mode==='camera'){
      const {x,y,width,height}=focusRegion(drag.points);
      ctx.save();ctx.globalAlpha=1;
      ctx.fillStyle='#18172c75';ctx.fillRect(0,0,WIDTH,HEIGHT);
      ctx.clearRect(x,y,width,height);
      ctx.strokeStyle='#6750e8';ctx.lineWidth=3;ctx.strokeRect(x,y,width,height);
      ctx.restore();
      return;
    }
    const style=marks[mode];
    ctx.strokeStyle=style.color??'#272622';ctx.lineWidth=style.brush??5;ctx.lineCap=ctx.lineJoin='round';
    ctx.globalAlpha=style.opacity??1;
    for(const path of shape(mode,drag.points)){
      ctx.beginPath();ctx.moveTo(...path[0]);
      for(let i=1;i<path.length;i++)ctx.lineTo(...path[i]);
      if(style.fill){ctx.fillStyle=style.fill;ctx.fill();}
      ctx.stroke();
    }
  }
  ink.onpointerdown=e=>{
    if(e.button!==0||drag)return;
    $('camera-hint').hidden=true;
    drag={id:e.pointerId,points:[point(e)]};
    ink.setPointerCapture(e.pointerId);paintInk();
  };
  ink.onpointermove=e=>{
    if(!drag?.points||e.pointerId!==drag.id)return;
    const p=point(e),last=drag.points.at(-1);
    if(Math.hypot(p[0]-last[0],p[1]-last[1])<1.8||drag.points.length>=5000)return;
    if(mode!=='pen')drag.points.length=1;
    drag.points.push(p);paintInk();
  };
  function tool(next) {
    if(drag)end({pointerId:drag.id},true);
    mode=next;
    $('camera-hint').hidden=mode!=='camera';
    ink.hidden=!drawingTools.includes(next);
    for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',button.dataset.mode===mode);
    const extra=$('annotations').querySelector('[aria-pressed=true]');
    $('more-tools').setAttribute('aria-pressed',!!extra);
    $('more-tools').innerHTML=icon(extra?next:'shapes',19)+'<span>'+(extra?marks[next].name:'标注')+'</span>'+icon('chevron',13);
    canvas.style.cursor='';
  }
  for(const button of document.querySelectorAll('[data-mode]'))button.onclick=()=>{
    if(button.closest('#annotations:popover-open'))$('annotations').hidePopover();
    tool(mode===button.dataset.mode?'select':button.dataset.mode);
    returnToEdit();
  };
  function updateScale() {
    $('scale').textContent=Math.round(canvas.clientWidth/WIDTH*100)+'%';
    $('zoom-out').disabled=zoom<=.5;$('zoom-in').disabled=zoom>=3;
  }
  function setZoom(value) {
    const cx=(viewport.scrollLeft+viewport.clientWidth/2)/viewport.scrollWidth;
    const cy=(viewport.scrollTop+viewport.clientHeight/2)/viewport.scrollHeight;
    zoom=clamp(value,.5,3);
    $('paper').style.setProperty('--zoom',zoom);
    viewport.scrollLeft=cx*viewport.scrollWidth-viewport.clientWidth/2;
    viewport.scrollTop=cy*viewport.scrollHeight-viewport.clientHeight/2;
    updateScale();
  }
  new ResizeObserver(updateScale).observe(canvas);
  $('scale').onclick=()=>setZoom(1);
  $('zoom-out').onclick=()=>setZoom(zoom-.25);
  $('zoom-in').onclick=()=>setZoom(zoom+.25);
  $('focus-view').onclick=()=>{
    const focus=$('editor').classList.toggle('focus-view');
    $('focus-view').setAttribute('aria-pressed',focus);
    $('focus-view').innerHTML=icon(focus?'collapse':'expand',16);
    $('focus-view').title=focus?'退出专注 (Esc)':'专注画布';
  };
  return {
    tool,setZoom,
    get mode(){return mode;},
    get dragging(){return !!drag;},
    show(item,editing) {
      selection.hidden=!editing||!item||item.hidden||mode!=='select';
      $('camera-shade').hidden=selection.hidden||item.type!=='camera';
      $('blank').hidden=mode!=='select'||!!items().length;
      const linked=$('linked-selection');
      linked.hidden=selection.hidden||!item?.group;
      if(!linked.hidden){
        const members=items().filter(i=>i.group===item.group&&i!==item&&!i.hidden);
        while(linked.children.length>members.length)linked.lastElementChild.remove();
        members.forEach((member,n)=>{
          const rect=linked.children[n]??linked.appendChild(document.createElement('span'));
          Object.assign(rect.style,{left:member.x/WIDTH*100+'%',top:member.y/HEIGHT*100+'%',width:member.width/WIDTH*100+'%',height:member.height/HEIGHT*100+'%'});
        });
      }
      if(selection.hidden)return;
      const focus=item.type==='camera';
      selection.classList.toggle('camera-region',focus);
      if(focus){
        const l=item.x/WIDTH*100,t=item.y/HEIGHT*100,r=(item.x+item.width)/WIDTH*100,b=(item.y+item.height)/HEIGHT*100;
        $('camera-shade').style.clipPath='polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,'+l+'% '+t+'%,'+r+'% '+t+'%,'+r+'% '+b+'%,'+l+'% '+b+'%,'+l+'% '+t+'%)';
        selection.dataset.scale=Number((WIDTH/item.width).toFixed(2))+'×';
      }
      Object.assign(selection.style,{left:item.x/WIDTH*100+'%',top:item.y/HEIGHT*100+'%',width:item.width/WIDTH*100+'%',height:item.height/HEIGHT*100+'%'});
    }
  };
}
