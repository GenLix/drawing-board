import { WIDTH, HEIGHT, clamp } from './core.mjs';
import { decodeImage, renderScene } from './renderer.mjs';
import { icon } from './icons.mjs';

const $=id=>document.getElementById(id);
const minimum=8;

export function gridRegions(width,height,columns,rows) {
  const boxes=[];
  const left=n=>Math.round(n*width/columns),top=n=>Math.round(n*height/rows);
  for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
    boxes.push({x:left(i),y:top(j),w:left(i+1)-left(i),h:top(j+1)-top(j)});
  }
  return boxes;
}

// Claim each pixel once, in speaking order. Unselected pixels can form an
// independent background. Omitted content must never enter the saved image.
export function partitionPixels(width,height,rgba,boxes,rest) {
  const owners=new Uint8Array(width*height),parts=[];
  let left=0;
  for(let i=0;i<owners.length;i++)if(rgba[i*4+3])left++;
  for(const [n,box] of boxes.entries()){
    const {x,y,w,h}=box;
    let found=0;
    for(let row=y;row<y+h;row++){
      for(let i=row*width+x,end=i+w;i<end;i++){
        if(!owners[i]&&rgba[i*4+3]){owners[i]=n+1;found++;}
      }
    }
    if(!found)throw new Error('第 '+(n+1)+' 区为空或已被前面的区域覆盖，请调整选框。');
    left-=found;
    parts.push({...box,index:n+1});
  }
  if(left&&rest!=='omit'){
    const outside={x:0,y:0,w:width,h:height,index:0};
    if(rest==='first')parts.unshift(outside);
    else parts.push(outside);
  }
  return {parts,owners};
}

export function regionSteps(item,parts,speed,wait) {
  const group=item.group??crypto.randomUUID();
  const total=Math.max(.1*parts.length,item.duration);
  const boundary=n=>n===parts.length?total:Math.floor(1000*n*total/parts.length+1e-7)/1000;
  const startX=clamp(Math.round(item.x),0,WIDTH-Math.round(item.width));
  const startY=clamp(Math.round(item.y),0,HEIGHT-Math.round(item.height));
  return parts.map(({x,y,w,h,index},n)=>{
    const last=n===parts.length-1;
    const duration=speed||Math.max(.1,Number((boundary(n+1)-boundary(n)).toFixed(9)));
    const step={...item,id:last?item.id:crypto.randomUUID(),group,
      name:(index?'区域 '+index:'框外')+' · '+item.name.slice(0,107),
      x:startX+x,y:startY+y,width:w,height:h,fit:'contain',
      duration,delay:n?0:item.delay,join:n?'after':item.join,hold:last?item.hold:0,
      wait:last?item.wait:wait,exit:'none'};
    if(!last)delete step.freeze;
    if(!item.group&&parts.length===1)delete step.group;
    // A smaller selection needs multiple brush passes even on a short row.
    if(['brush','trace'].includes(item.effect)){
      step.brush=Math.min(item.brush,Math.max(2,Math.round(Math.min(w,h)/3)));
    }
    return step;
  });
}

async function makeImages(source,result,steps) {
  const {parts,owners}=result,images=new Map();
  const tile=document.createElement('canvas'),g=tile.getContext('2d');
  const ctx=source.getContext('2d');
  for(const [i,{x,y,w,h,index}] of parts.entries()){
    const pixels=ctx.getImageData(x,y,w,h),data=pixels.data;
    for(let r=0;r<h;r++)for(let c=0;c<w;c++){
      if(owners[(r+y)*source.width+x+c]!==index)data.fill(0,4*(r*w+c),4*(r*w+c+1));
    }
    tile.width=w;tile.height=h;g.putImageData(pixels,0,0);
    const item=steps[i];
    item.src=tile.toDataURL('image/png');
    images.set(item.id,await decodeImage(item.src));
  }
  return images;
}

export function setupRegions({current,get,assets,stop,apply}) {
  const dialog=$('regions'),sheet=$('region-sheet'),source=$('region-source');
  const overlay=$('region-boxes'),list=$('region-list'),button=$('region-apply');
  const message=$('region-message'),rest=$('region-rest'),speed=$('region-speed');
  const undo=$('region-undo');
  let boxes=[],history=[],selected=-1,drag,sourcePixels,item,working=false,plan;
  const maxSteps=()=>41-get().items.length;

  function record(next,index=next.length-1) {
    history.push({boxes,selected});if(history.length>60)history.shift();
    boxes=next;selected=index;refresh();
  }
  function select(index){
    selected=index;
    for(const parent of [overlay,list]){
      for(const [n,el] of Array.from(parent.children).entries())el.classList.toggle('active',n===index);
    }
    const row=list.children[index];
    if(row){
      const y=row.getBoundingClientRect().top-list.getBoundingClientRect().top;
      if(y<0)list.scrollTop+=y;
      else if(y+row.offsetHeight>list.clientHeight)list.scrollTop+=y+row.offsetHeight-list.clientHeight;
    }
  }
  function position(el,{x,y,w,h}){
    const W=source.width,H=source.height;
    Object.assign(el.style,{left:100*x/W+'%',top:100*y/H+'%',width:100*w/W+'%',height:100*h/H+'%'});
  }
  function rectangle(box,n) {
    const el=document.createElement('div');
    el.dataset.index=n;
    el.innerHTML='<b>'+(n+1)+'</b><i></i>';
    position(el,box);
    overlay.append(el);
    return el;
  }
  function info(text,error=false) {
    message.textContent=text;message.classList.toggle('warning',error);
  }
  function summarize(){
    plan=null;button.disabled=true;
    button.textContent='应用分区';
    if(!boxes.length)return info('选择预设或在图上框选第一个区域。');
    try{
      const result=partitionPixels(source.width,source.height,sourcePixels,boxes,rest.value);
      const count=result.parts.length;
      if(count>maxSteps())throw new Error('最多还能拆成 '+maxSteps()+' 层，请减少选框或忽略框外内容。');
      const seconds=Number(speed.value)||Math.max(.1,item.duration/count);
      const total=Number((seconds*count).toFixed(2));
      let note=item.exit&&item.exit!=='none'?'原退场已取消，可分区设置。':'';
      const {items}=get();
      if(count>1&&items.slice(items.indexOf(item)+1).find(i=>!i.hidden)?.join==='with')note+='下一项会与最后一个分区同时开始。';
      info('绘制共 '+total+' 秒'+(count>boxes.length?'，含框外区域':'')+'。'+note);
      button.textContent=count===1?'提取区域':'生成 '+count+' 个图层';
      plan=result;button.disabled=false;
    }catch(error){info(error.message,true);}
  }
  function refresh(){
    overlay.replaceChildren();list.replaceChildren();
    undo.disabled=!history.length;$('region-clear').disabled=!boxes.length;
    $('region-count').textContent=boxes.length;
    if(!boxes.length)list.textContent='框选后在这里调整顺序';
    boxes.forEach((box,n)=>{
      rectangle(box,n);
      const row=document.createElement('div');
      const action=(name,label,content,fn,disabled=false)=>{
        const b=document.createElement('button');b.className=name;
        b.innerHTML=content;b.title=label;b.setAttribute('aria-label',label);
        b.onclick=fn;b.disabled=disabled;row.append(b);
      };
      const move=delta=>{
        const next=boxes.slice();next.splice(n+delta,0,...next.splice(n,1));record(next,n+delta);
      };
      const area='第 '+(n+1)+' 区';
      action('region-pick','选择'+area,'<b>'+(n+1)+'</b>'+box.w+' × '+box.h,()=>select(n));
      action('earlier','提前绘制'+area,icon('up',14),()=>move(-1),n===0);
      action('later','推后绘制'+area,icon('down',14),()=>move(1),n===boxes.length-1);
      action('discard','移除'+area,icon('close',15),()=>record(boxes.filter((_,i)=>n!==i),Math.min(n,boxes.length-2)));
      list.append(row);
    });
    select(selected);summarize();
  }
  function fit(){
    if(!dialog.open)return;
    const view=$('region-view');
    const scale=Math.min(view.clientWidth/source.width,view.clientHeight/source.height);
    sheet.style.width=source.width*scale+'px';sheet.style.height=source.height*scale+'px';
  }
  new ResizeObserver(fit).observe($('region-view'));
  $('split-image').onclick=()=>{
    stop();item=current();
    if(item?.type!=='image')return;
    boxes=[];history=[];selected=-1;drag=null;
    rest.value='last';speed.value='0';$('region-wait').checked=false;
    source.width=Math.round(item.width);source.height=Math.round(item.height);
    // Render exactly the visible crop, including transparent margins, without
    // the board, captions, other layers, selection outlines or pointer image.
    const layer={...item,x:0,y:0,width:source.width,height:source.height,hidden:false};
    renderScene(source,{background:'#00000000',items:[layer]},0,assets(),{editing:true});
    sourcePixels=source.getContext('2d').getImageData(0,0,source.width,source.height).data;
    for(const control of dialog.querySelectorAll('[data-grid]')){
      const [cols,rows]=control.dataset.grid.split(',').map(Number);
      control.disabled=cols*rows>maxSteps()||Math.floor(source.width/cols)<minimum||Math.floor(source.height/rows)<minimum;
      control.onclick=()=>record(gridRegions(source.width,source.height,cols,rows),0);
    }
    refresh();dialog.showModal();fit();
  };
  dialog.onclose=()=>{drag=sourcePixels=plan=item=null;source.width=source.height=1;};
  dialog.oncancel=e=>{if(working)e.preventDefault();};
  rest.onchange=speed.onchange=summarize;
  $('region-clear').onclick=()=>record([]);
  undo.onclick=()=>{
    if(!history.length)return;
    ({boxes,selected}=history.pop());refresh();
  };
  document.addEventListener('keydown',e=>{
    if(!dialog.open||working||drag||e.isComposing)return;
    const key=e.key.toLowerCase();
    if((e.metaKey||e.ctrlKey)&&key==='z'){e.preventDefault();undo.click();}
    if(!e.target.matches('select')&&(key==='delete'||key==='backspace')){e.preventDefault();list.children[selected]?.querySelector('.discard').click();}
  });
  function pointer(e){
    const b=source.getBoundingClientRect();
    const at=(p,size,length)=>clamp(Math.round(p/size*length),0,length);
    return [at(e.clientX-b.left,b.width,source.width),at(e.clientY-b.top,b.height,source.height)];
  }
  sheet.onpointerdown=e=>{
    if(e.button!==0||drag||working)return;
    e.preventDefault();
    sheet.focus({preventScroll:true});
    const [x,y]=pointer(e),handle=e.target.closest('[data-index]');
    if(handle)select(Number(handle.dataset.index));
    else if(boxes.length>=maxSteps()){info('当前项目最多可分为 '+maxSteps()+' 层。',true);return;}
    const n=handle?selected:boxes.length;
    const el=handle||rectangle({x,y,w:0,h:0},n);
    el.classList.add('active');
    drag={x,y,n,id:e.pointerId,el,mode:handle?(e.target.tagName==='B'?'move':'resize'):'add'};
    sheet.setPointerCapture(e.pointerId);
  };
  sheet.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const [x,y]=pointer(e),{x:sx,y:sy,n,mode}=drag,box=boxes[n];
    if(mode==='add')drag.box={x:Math.min(sx,x),y:Math.min(sy,y),w:Math.abs(x-sx),h:Math.abs(y-sy)};
    else if(mode==='move')drag.box={...box,x:clamp(box.x+x-sx,0,source.width-box.w),y:clamp(box.y+y-sy,0,source.height-box.h)};
    else drag.box={...box,w:clamp(box.w+x-sx,minimum,source.width-box.x),h:clamp(box.h+y-sy,minimum,source.height-box.y)};
    position(drag.el,drag.box);
  };
  function finish(e,cancel=false) {
    if(!drag||e.pointerId!==drag.id)return;
    if(!cancel)sheet.onpointermove(e);
    const {n,box,mode}=drag;drag=null;
    if(cancel||!box||mode!=='add'&&JSON.stringify(box)===JSON.stringify(boxes[n])){refresh();return;}
    if(box.w<minimum||box.h<minimum){
      refresh();info('请拖动框选至少 8 × 8 像素的区域。',true);return;
    }
    const next=boxes.slice();next[n]=box;record(next,n);
  }
  sheet.onpointerup=e=>finish(e);
  sheet.onpointercancel=sheet.onlostpointercapture=e=>finish(e,true);
  button.onclick=async()=>{
    if(working||!plan||drag)return;
    working=true;dialog.inert=true;info('正在生成独立图层…');
    try{
      const steps=regionSteps(item,plan.parts,Number(speed.value),$('region-wait').checked);
      const images=await makeImages(source,plan,steps);
      apply(item,steps,images);dialog.close();
    }catch(error){info(error.message,true);}
    finally{dialog.inert=false;working=false;}
  };
}
