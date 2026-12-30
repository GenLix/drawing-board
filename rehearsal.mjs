import { clamp, drawingSchedule, timedPauses, drawingTime, elapsedTime, projectDuration, validateCaptions } from './core.mjs';
import { renderScene } from './renderer.mjs';

const ms=n=>Math.round(n*1000)/1000;

// A manual stop may coincide with another layer's animation. Unlike adding
// to its local hold, recording a stop must also suspend all parallel layers.
// Captions are stored in elapsed seconds so exported SRTs match the MP4.
export function retimeStops(project,changes) {
  const old=timedPauses(project.items);
  const items=project.items.map(item=>{
    if(!changes.has(item.id))return item;
    const freeze=changes.get(item.id);
    if(freeze===null){
      const copy={...item,wait:true};
      delete copy.freeze;
      return copy;
    }
    return {...item,freeze,wait:false};
  });
  const result={...project,items};
  if(!project.captions?.length)return result;
  const next=timedPauses(items);
  const retime=t=>{
    // Preserve custom boundaries within a previously recorded wait.
    const inside=old.find(p=>t>=p.start-1e-8&&t<p.end-1e-8);
    const changed=inside&&next.find(p=>p.id===inside.id);
    if(changed)return ms(changed.start+changed.duration*clamp((t-inside.start)/inside.duration));
    return ms(elapsedTime(next,drawingTime(old,t),true));
  };
  const cues=project.captions.map(c=>({...c,start:retime(c.start),end:retime(c.end)}));
  try{result.captions=validateCaptions(cues);}
  catch{throw new Error('调整后字幕时间冲突。请先在字幕面板调整停顿内的字幕或缩短总时长。');}
  return result;
}

function stopsFor(items) {
  const slots=drawingSchedule(items);
  const stops=[];
  items.forEach((item,i)=>{
    if(!slots[i]||(!item.wait&&item.freeze===undefined))return;
    let entry=stops.find(s=>Math.abs(s.at-slots[i].holdEnd)<1e-8);
    if(!entry){
      entry={at:slots[i].holdEnd,items:[],value:0};
      stops.push(entry);
    }
    entry.items.push(item);entry.value=ms(entry.value+(item.freeze??0));
  });
  return stops.sort((a,b)=>a.at-b.at);
}

export function setupRehearsal({get,images,selected,mark,stop,apply,applied}) {
  const $=id=>document.getElementById(id);
  const dialog=$('rehearsal'),canvas=$('rehearse-canvas'),intro=$('rehearse-intro');
  const stage=$('rehearse-stage'),state=$('rehearse-state'),time=$('rehearse-time');
  const go=$('rehearse-go'),skip=$('rehearse-skip'),reset=$('rehearse-reset'),save=$('rehearse-apply');
  const review=$('rehearse-review'),list=$('rehearse-list'),summary=$('rehearse-summary');
  const instructions=intro.textContent;
  let scene,stops=[],index=0,mode='idle',recorded=false,raf=0,started=0,position=0,hiddenAt=0;
  const changes=clear=>new Map(stops.flatMap(s=>s.items.map((item,n)=>[item.id,clear?null:n===0?s.value:0])));
  function changeMode(next){
    mode=next;
    cancelAnimationFrame(raf);
    const reviewing=next==='review',empty=next==='empty';
    stage.hidden=reviewing||empty;
    review.hidden=save.hidden=!reviewing;
    reset.hidden=!reviewing||!recorded;
    skip.hidden=!['ready','drawing'].includes(next);
    go.hidden=empty&&(!selected()||selected().hidden);
    go.textContent=({ready:'开始排练',drawing:'暂停',paused:'继续播放',waiting:index===stops.length-1?'完成计时':'继续绘制',review:'重新排练',empty:'为当前元素设停顿'})[next];
    dialog.dataset.mode=next;
    if(!go.hidden&&!reviewing)go.focus({preventScroll:true});
    intro.hidden=next==='drawing'||next==='waiting'||next==='paused';
  }
  function refresh(){
    const values=Array.from(list.querySelectorAll('input'));
    try{
      for(const [i,field] of values.entries()){
        if(!Number.isFinite(field.valueAsNumber)||field.valueAsNumber<0||field.valueAsNumber>600)throw new Error('停顿范围为 0 至 600 秒');
        stops[i].value=ms(field.valueAsNumber);
      }
      const value=retimeStops(get(),changes(false));
      summary.textContent='预计视频 '+ms(projectDuration(value))+' 秒'+(value.captions?.length?'，字幕将同步调整':'')+'。';
      summary.classList.remove('warning');save.disabled=false;
    }catch(error){
      summary.textContent=error.message;summary.classList.add('warning');save.disabled=true;
    }
  }
  function showReview(){
    changeMode('review');
    intro.textContent='确认每处讲解需要的时间。应用后自动停留相应秒数，演示和视频都会保留。';
    list.replaceChildren();
    for(const [i,s] of stops.entries()){
      const row=document.createElement('label'),label=document.createElement('span');
      label.textContent=(i+1)+'　'+s.items.map(item=>item.name).join('、');
      label.title=label.textContent;
      const input=document.createElement('input');
      input.type='number';input.value=s.value;input.min=0;input.max=600;input.step=.1;
      input.setAttribute('aria-label','第 '+(i+1)+' 处停顿时长');
      input.oninput=refresh;
      row.append(label,input,'秒');list.append(row);
    }
    refresh();
  }
  function open(){
    stop();
    if(!dialog.open)dialog.showModal();
    stops=stopsFor(get().items);
    recorded=stops.some(s=>s.items.some(i=>i.freeze!==undefined));
    if(!stops.length){
      changeMode('empty');
      intro.textContent='先选中要停下讲解的元素，开启「等待点击继续」，再来排练。';
      return;
    }
    if(recorded){showReview();return;}
    prepare();
  }
  function prepare(){
    scene=retimeStops(get(),changes(true));
    index=position=hiddenAt=0;
    changeMode('ready');
    intro.textContent=instructions;
    state.textContent='共 '+stops.length+' 处停顿 · 按空格开始';
    time.textContent='0.0 秒';
    renderScene(canvas,scene,stops[0].at,images());
  }
  function arrive(){
    const s=stops[index];
    position=s.at;
    changeMode('waiting');
    renderScene(canvas,scene,position,images());
    state.textContent='停顿 '+(index+1)+' / '+stops.length+'　讲完按空格';
    started=performance.now();tick();
  }
  function tick(){
    if(!dialog.open||document.hidden)return;
    const now=performance.now();
    if(mode==='drawing'){
      position=Math.max(position,(now-started)/1000);
      if(position>=stops[index].at){arrive();return;}
      renderScene(canvas,scene,position,images());
      time.textContent=position.toFixed(1)+' 秒';
    }else if(mode==='waiting'){
      const elapsed=Math.min(600,(now-started)/1000);
      time.textContent=elapsed.toFixed(1)+' 秒';
      if(elapsed>=600){state.textContent='已到 600 秒上限，按空格继续';return;}
    }else return;
    raf=requestAnimationFrame(tick);
  }
  function advance(){
    if(mode==='empty'){
      if(!go.hidden&&mark())open();
      return;
    }
    if(mode==='review'){
      try{prepare();}catch(error){summary.textContent=error.message;summary.classList.add('warning');}
      return;
    }
    if(mode==='waiting'){
      const s=stops[index];
      s.value=clamp(Math.round((performance.now()-started)/100)/10,0,600);
      if(++index>=stops.length){showReview();return;}
    }else if(mode==='drawing'){
      changeMode('paused');state.textContent='已暂停，按空格继续';return;
    }
    changeMode('drawing');
    state.textContent='正在绘制 · 到停顿点自动计时';
    started=performance.now()-position*1000;
    tick();
  }
  function finish(clear){
    try{
      const value=retimeStops(get(),changes(clear));
      if(apply(value)){dialog.close();applied();}
      else throw new Error('无法保存，请检查项目体积。');
    }catch(error){summary.textContent=error.message;summary.classList.add('warning');}
  }
  $('rehearse').onclick=$('frozen-note').onclick=open;
  skip.onclick=arrive;
  go.onclick=advance;
  canvas.onclick=advance;
  save.onclick=()=>finish(false);
  reset.onclick=()=>finish(true);
  document.addEventListener('keydown',e=>{
    if(!dialog.open||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.target.matches('input')||mode==='review')return;
    if([' ','ArrowRight','PageDown'].includes(e.key)){
      e.preventDefault();if(!e.repeat&&(e.key===' '||mode!=='drawing'))advance();
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(!dialog.open||!['drawing','waiting'].includes(mode))return;
    if(document.hidden){hiddenAt=performance.now();cancelAnimationFrame(raf);}
    else if(hiddenAt){started+=performance.now()-hiddenAt;hiddenAt=0;tick();}
  });
  dialog.onclose=()=>{cancelAnimationFrame(raf);mode='idle';scene=null;stops=[];};
}
