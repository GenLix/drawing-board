import { clamp, schedule, timedPauses, projectDuration } from './core.mjs';
import { paintWaveform } from './narration.mjs';
import { icon } from './icons.mjs';

const $=id=>document.getElementById(id);
export const kind=item=>item.type==='art'?'image':item.type;
export function rangeFill(el) {
  el.style.setProperty('--fill',100*(el.value-el.min)/(el.max-el.min)+'%');
}
export const seconds=n=>Number(n.toFixed(2))+'s';

export function setupTimeline({seek,select,trim,editCaption,voice}) {
  const track=$('track'),scroll=$('track-scroll'),blocks=$('timeline-blocks'),slider=$('scrubber');
  const zoom=$('time-zoom'),ruler=$('ruler'),head=$('playhead');
  let project,selectedId,duration=0,lastTime=0,drag=null;

  function ticks(width) {
    ruler.replaceChildren();
    if(!duration)return;
    const tick=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,2400,4800,9600].find(n=>n*width/duration>=55)??14400;
    const marks=Math.floor(duration/tick*5+.000001);
    for(let i=0;i<=marks;i++){
      const t=i*tick/5;
      const mark=document.createElement('span');
      mark.style.left=(100*t/duration)+'%';
      if(i%5===0) {
        mark.className='major';
        const label=document.createElement('label');
        label.textContent=t<60?seconds(t):Math.floor(t/60)+'∶'+String(Math.floor(t%60)).padStart(2,'0');
        mark.append(label);
      }
      ruler.append(mark);
    }
  }

  function layout() {
    if(!project)return;
    const slots=schedule(project.items),pauses=timedPauses(project.items),lanes=[];
    duration=projectDuration(project);
    slider.max=duration;
    slider.disabled=!duration;
    track.style.width=zoom.value*100+'%';
    const width=track.clientWidth;
    ticks(width);
    const clips=new Map(Array.from(blocks.querySelectorAll('.time-block'),el=>[el.dataset.id,el]));
    for(const el of blocks.querySelectorAll('.hold-block,.cue-mark,.exit-block,.freeze-block'))el.remove();
    const captions=$('caption-track');
    captions.hidden=!project.captions?.length||!duration;
    captions.replaceChildren();
    if(!captions.hidden)project.captions.forEach((cue,i)=>{
      const button=document.createElement('button');
      button.style.left=100*cue.start/duration+'%';
      button.style.width='max(1px, calc('+100*(cue.end-cue.start)/duration+'% - 2px))';
      button.textContent=cue.text;
      button.title=seconds(cue.start)+' – '+seconds(cue.end)+' · 点击定位，双击修改';
      button.onclick=()=>seek(Math.min(cue.end-.0001,cue.start+.001));
      button.ondblclick=()=>editCaption(i);
      captions.append(button);
    });
    const audio=$('voice-track'),wave=$('voice-wave');
    audio.hidden=!project.narration||!duration;
    if(!audio.hidden){
      const {name,start,duration:length}=project.narration;
      wave.style.left=100*start/duration+'%';
      wave.style.width=100*length/duration+'%';
      wave.title=name+' · 点击定位，双击调整旁白';
      paintWaveform(wave,voice());
      audio.onclick=e=>seek((e.clientX-track.getBoundingClientRect().left)/track.clientWidth*duration);
      audio.ondblclick=()=>$('open-voice').click();
    }else{wave.buffer=null;}
    const lane=clamp(scroll.clientHeight-47-captions.offsetHeight-audio.offsetHeight,24,62);
    blocks.style.setProperty('--lane',lane+'px');
    project.items.forEach((item,index)=>{
      const slot=slots[index];if(!slot)return;
      let row=lanes.findIndex(end=>end-slot.start<1e-7);
      if(row===-1)row=lanes.length;
      lanes[row]=slot.finish;
      const top=(lane+5)*row+'px';
      let block=clips.get(item.id);
      if(!block) {
        block=document.createElement('button');
        block.type='button';block.dataset.id=item.id;
        block.innerHTML=icon(item.type==='path'?'sketch':kind(item),15)+'<span></span><span class="trim"></span>';
        blocks.append(block);
      }
      clips.delete(item.id);
      const span=slot.end-slot.start,w=span/duration*width;
      block.type='button';block.className='time-block';
      block.dataset.id=item.id;block.dataset.kind=kind(item);
      block.classList.toggle('selected',item.id===selectedId);
      block.classList.toggle('compact-clip',w<61);
      block.style.top=top;block.style.left=(slot.start/duration*100)+'%';
      block.style.width='max(1px, calc('+(span/duration*100)+'% - '+(w>16?3:1)+'px))';
      const camera=item.type==='camera';
      block.title=item.name+' · '+seconds(slot.start)+' – '+seconds(slot.end)+'\n拖动右边缘调整'+(camera?'推近':'绘制')+'时长';
      block.setAttribute('aria-label','定位到 '+item.name);
      const [,name,edge]=block.children;
      name.textContent=item.name;
      edge.title='拖动调整时长';edge.hidden=w<18;
      block.onclick=e=>{
        if(e.target===edge)return;
        select(item.id);
        const offset=e.detail?clamp((e.clientX-block.getBoundingClientRect().left)/w):0;
        seek(slot.start+offset*span);
      };
      edge.onpointerdown=e=>{
        if(e.button!==0||drag)return;
        e.preventDefault();
        drag={id:item.id,start:e.clientX,pointer:e.pointerId,initial:item.duration,width,duration};
        blocks.setPointerCapture(e.pointerId);
      };
      const freeze=pauses.find(p=>p.id===item.id);
      if(item.hold) {
        const hold=document.createElement('div');hold.className='hold-block';
        hold.style.top=top;hold.style.left=(slot.end/duration*100)+'%';
        hold.style.width=((freeze?.start??slot.holdEnd)-slot.end)/duration*100+'%';
        hold.title='停顿 '+item.hold+' 秒';
        if(item.hold*width/duration>45)hold.textContent=seconds(item.hold);
        blocks.append(hold);
      }
      if(item.wait) {
        const cue=document.createElement('button');
        cue.className='cue-mark';cue.title='等待点击继续 · 点击查看停顿画面';
        cue.setAttribute('aria-label','定位到 '+item.name+' 的停顿点');
        cue.onclick=()=>{select(item.id);seek(slot.holdEnd);};
        cue.innerHTML=icon('pause',12);cue.style.top=top;cue.style.left=slot.holdEnd/duration*100+'%';
        blocks.append(cue);
      }
      if(slot.finish>slot.holdEnd){
        const exit=document.createElement('button'),span=slot.finish-slot.holdEnd;
        exit.className='exit-block';exit.style.top=top;
        exit.style.left=slot.holdEnd/duration*100+'%';exit.style.width=span/duration*100+'%';
        const label=camera?'拉回':'退场';
        exit.title=item.name+' · '+label+' '+seconds(span);exit.setAttribute('aria-label',exit.title);
        if(span*width/duration>=32)exit.textContent=label;
        exit.onclick=()=>{select(item.id);seek(slot.holdEnd+span/2);};
        blocks.append(exit);
      }
    });
    for(const p of pauses){
      const strip=document.createElement('button');
      strip.className='freeze-block';
      strip.style.left=100*p.start/duration+'%';
      strip.style.width=100*p.duration/duration+'%';
      strip.title='排练停顿 '+seconds(p.duration)+' · 点击修改';
      strip.setAttribute('aria-label',strip.title);
      strip.onclick=()=>$('rehearse').click();
      if(p.duration*width/duration>38)strip.textContent=seconds(p.duration);
      blocks.append(strip);
    }
    for(const block of clips.values())block.remove();
    blocks.style.height=Math.max(1,lanes.length)*(lane+5)-5+'px';
    update(lastTime);
  }
  function update(time,follow=false) {
    lastTime=time;
    const left=duration?clamp(time/duration):0;
    slider.value=time;head.style.left=100*left+'%';head.hidden=!duration;
    if(follow&&Number(zoom.value)>1) {
      const x=track.clientWidth*left;
      if(x<scroll.scrollLeft||x>scroll.scrollLeft+scroll.clientWidth-54)scroll.scrollLeft=Math.max(0,x-40);
    }
  }
  blocks.onpointermove=e=>{
    if(!drag||drag.pointer!==e.pointerId)return;
    const value=clamp(Math.round((drag.initial+(e.clientX-drag.start)*drag.duration/drag.width)*10)/10,.1,30);
    if(value===drag.value)return;
    drag.value=value;
    trim(drag.id,value,'preview');
  };
  function finish(e,cancel=false) {
    if(!drag||drag.pointer!==e.pointerId)return;
    if(drag.value!==undefined)trim(drag.id,cancel?drag.initial:drag.value,cancel?'cancel':'commit');
    drag=null;
  }
  blocks.onpointerup=e=>finish(e);
  blocks.onpointercancel=e=>finish(e,true);
  blocks.onclick=e=>{
    if(e.target===blocks||e.target.classList.contains('hold-block'))seek((e.clientX-track.getBoundingClientRect().left)/track.clientWidth*duration);
  };
  slider.oninput=()=>seek(Number(slider.value));
  zoom.oninput=()=>{
    rangeFill(zoom);
    $('time-in').disabled=zoom.value===zoom.max;$('time-out').disabled=zoom.value===zoom.min;
    layout();
    update(lastTime,true);
  };
  $('time-in').onclick=()=>{zoom.stepUp(2);zoom.oninput();};
  $('time-out').onclick=()=>{zoom.stepDown(2);zoom.oninput();};
  zoom.oninput();
  new ResizeObserver(layout).observe(scroll);
  return {
    draw(value,id){project=value;selectedId=id;layout();},
    update,
    get dragging(){return !!drag;}
  };
}
