import { WIDTH, HEIGHT, DIRECTIONS, EFFECTS, clamp, schedule, timedPauses, defaultExitDirection, projectDuration, demoProject, validateProject, readProject, projectJSON, pausePoints, nextPause, newItem, cameraBox } from './core.mjs';
import { renderScene, loadAssets, decodeImage, textOverflows, HAND_ASSET, SLIDE_ASSET, GLYPHS } from './renderer.mjs';
import { createHTML } from './export.mjs';
import { decodeVoice, voicePlayback, setupNarration, VOICE } from './narration.mjs';
import { renderPackage } from './package.mjs';
import { exportVideo, videoAvailable, audioAvailable } from './video.mjs';
import { sunflowerProject, coffeeProject, reportProject, libraryItems } from './sample.mjs';
import { setupRehearsal, retimeStops } from './rehearsal.mjs';
import { setupCaptions } from './captions.mjs';
import { setupTimeline, rangeFill, seconds, kind } from './timeline.mjs';
import { setupStage, resizeBox, arrangeImages } from './stage.mjs';
import { setupRegions } from './regions.mjs';
import { icon, initIcons } from './icons.mjs';
import { source, readAsset } from './resources.mjs';
import { penGlyphs } from './pen-font.mjs';

const $=id=>document.getElementById(id),canvas=$('scene');
initIcons();
const empty=()=>({version:1,title:'未命名画面',background:'#ffffff',items:[]});
const undoStack=[],redoStack=[];
let project=empty(),assets=new Map(),selectedId=null,strokes;
let saved=project,busy=true,time=0,playing=false,waiting=false,editing=true,raf,lastFrame,playUntil=null;
let pending=null,messageTimeout,draftTimeout,draftDB,dragRow=null;
let encoderReady=false,soundReady=false;
let draftOwner=crypto.randomUUID(),wroteDraft=false;
const selected=()=>project.items.find(i=>i.id===selectedId);
const total=()=>projectDuration(project);
const snapshot=()=>({project,assets,selectedId});
const replace=(id,patch)=>({...project,items:project.items.map(i=>i.id===id?{...i,...patch}:i)});
const locked=()=>$('lock-ratio').getAttribute('aria-pressed')==='true';
const linked=item=>item?.group?project.items.filter(i=>i.group===item.group):[];
function compactGroups(items){
  const counts=new Map();
  for(const i of items)if(i.group)counts.set(i.group,(counts.get(i.group)??0)+1);
  return items.map(i=>i.group&&counts.get(i.group)===1?{...i,group:undefined}:i);
}
function shiftGroup(item,patch) {
  const base=pending?.project??project;
  const group=base.items.filter(i=>i.group===item.group);
  const anchor=group.find(i=>i.id===item.id);
  const dx=clamp((patch.x??anchor.x)-anchor.x,-Math.min(...group.map(i=>i.x)),WIDTH-Math.max(...group.map(i=>i.x+i.width)));
  const dy=clamp((patch.y??anchor.y)-anchor.y,-Math.min(...group.map(i=>i.y)),HEIGHT-Math.max(...group.map(i=>i.y+i.height)));
  return {...base,items:base.items.map(i=>i.group===item.group?{...i,x:i.x+dx,y:i.y+dy}:i)};
}

function status(message,error=false) {
  clearTimeout(messageTimeout);
  $('status').textContent=message;
  $('status').hidden=!message;
  $('status').classList.toggle('error',error);
  if(message)messageTimeout=setTimeout(()=>$('status').hidden=true,error?5600:2400);
}
function report(error) {status(error.message||'操作未完成，请重试。',true);}
async function task(message,work) {
  if(busy)return;
  stop();busy=true;$('editor').inert=true;
  status(message);
  try{await work();}
  catch(error){report(error);}
  finally{busy=false;$('editor').inert=false;showTime();}
}
function filename(ext) {
  const title=(project.title||'drawing-board').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').replace(/[. ]+$/,'');
  return (title||'drawing-board')+'.'+ext;
}
function download(content,type,ext) {
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');
  a.href=url;a.download=filename(ext);a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

// Autosave is a local recovery slot. A downloaded JSON is still the portable project.
function setupDrafts() {
  let request;
  try{
    if(!window.indexedDB)return;
    request=indexedDB.open('drawing-board-editor',1);
  }catch{return;}
  request.onupgradeneeded=()=>request.result.createObjectStore('drafts');
  request.onsuccess=()=>{
    draftDB=request.result;
    draftDB.onversionchange=()=>{draftDB.close();draftDB=null;};
    const check=draftDB.transaction('drafts').objectStore('drafts').getKey('latest');
    check.onsuccess=()=>{$('recover-project').hidden=check.result===undefined||project!==saved;};
  };
}
function saveDraft() {
  clearTimeout(draftTimeout);
  if(!draftDB||project===saved||stage.dragging||timeline.dragging)return;
  const value=project;
  try{
    const transaction=draftDB.transaction('drafts','readwrite');
    const store=transaction.objectStore('drafts');
    store.put(projectJSON(value),'latest');
    store.put(draftOwner,'owner');
    wroteDraft=true;
    transaction.oncomplete=()=>{
      if(value===project&&value!==saved)$('save-state').textContent='草稿已存本机';
    };
    transaction.onabort=()=>{$('save-state').textContent='请手动保存';};
  }catch{$('save-state').textContent='请手动保存';}
}
function discardSavedDraft() {
  if(!draftDB||!wroteDraft)return;
  const owner=draftOwner;
  try{
    // A second tab may have edited a different scene in the meantime.
    const store=draftDB.transaction('drafts','readwrite').objectStore('drafts');
    const current=store.get('owner');
    current.onsuccess=()=>{
      if(current.result!==owner)return;
      store.delete('latest');store.delete('owner');
    };
    wroteDraft=false;
  }catch{/* Browser storage can become unavailable while editing. */}
}
function markDirty() {
  clearTimeout(draftTimeout);
  $('save-state').textContent=project===saved?'':'未保存';
  if(project!==saved){
    $('recover-project').hidden=true;
    draftTimeout=setTimeout(saveDraft,800);
  }else discardSavedDraft();
}

// History snapshots share immutable items and decoded images. A drag or live input
// has one starting snapshot, irrespective of how many pointer/input events it fires.
function restore(frame) {
  ({project,assets,selectedId}=frame);
  pending=null;
  stage.tool('select');
  sync();markDirty();
}
function remember(frame) {
  undoStack.push(frame);
  if(undoStack.length>40)undoStack.shift();
  redoStack.length=0;
}
function commit(next,{id=selectedId,images=assets}={}) {
  const before=pending??snapshot();
  pending=null;
  try{validateProject(next,{copy:false});}
  catch(error){restore(before);report(error);return false;}
  remember(before);
  project=next;assets=images;selectedId=id;
  sync();markDirty();
  return true;
}
function previewChange(patch,phase='commit') {
  const item=selected();
  if(!item)return;
  if(phase==='cancel'){if(pending)restore(pending);return;}
  const translates=item.group&&('x' in patch||'y' in patch)&&!('width'in patch||'height'in patch);
  const next=translates?shiftGroup(item,patch):replace(item.id,patch);
  if(phase==='commit'){
    if(!pending&&Object.entries(patch).every(([key,value])=>item[key]===value)){sync();return;}
    commit(next);
  }else{
    pending??=snapshot();
    project=next;
    returnToEdit();
    if(item.type==='camera')cameraScale(selected());
    for(const key of ['x','y','width','height','duration'])if(document.activeElement!==$(key))$(key).value=selected()[key];
  }
}
function finishInput() {
  if(pending&&!stage.dragging&&!timeline.dragging)commit(project);
}
function undo(from,to) {
  finishInput();
  if(!from.length)return;
  to.push(snapshot());restore(from.pop());
}
$('undo').onclick=()=>undo(undoStack,redoStack);
$('redo').onclick=()=>undo(redoStack,undoStack);

const sound=voicePlayback(()=>status('播放旁白失败，请检查浏览器音频设置。',true));
function playVoice(){
  if(!playing)return;
  const until=nextPause(pausePoints(project.items),time,playUntil)??playUntil;
  sound.play(project.narration,assets.get(VOICE),time,until,Number($('speed').value));
}
$('speed').onchange=playVoice;
function showTime() {
  const duration=total();
  const clock=$('clock');
  if(!clock.firstChild)clock.append(document.createTextNode(''),document.createElement('span'));
  const value=time.toFixed(1)+'s',end='/ '+duration.toFixed(1)+'s';
  if(clock.firstChild.data!==value)clock.firstChild.data=value;
  if(clock.lastChild.textContent!==end)clock.lastChild.textContent=end;
  timeline.update(time,playing);
  const holding=playing&&(timedPauses(project.items).some(p=>p.start<=time&&p.end>time)||
    !schedule(project.items).some(slot=>slot&&(time>=slot.start&&time<slot.end||time>=slot.holdEnd&&time<slot.finish)));
  const state=waiting?'等待继续':holding?'停顿中':'';
  if($('play-state').textContent!==state)$('play-state').textContent=state;
  $('back-to-edit').hidden=editing;
  stage.show(selected(),editing);
}
function paint() {
  renderScene(canvas,project,time,assets,{editing});
  showTime();
  if(editing)$('overflow-note').hidden=!textOverflows(canvas,selectedId);
}
function showPlay() {
  $('play').innerHTML=icon(playing?'pause':'play',17);
  $('play').toggleAttribute('data-waiting',waiting);
  const label=playing?'暂停绘制':waiting?'继续绘制':'播放预览';
  $('play').setAttribute('aria-label',label);$('play').title=label+' (空格)';
}
function stop(wait=false) {
  if(!playing&&!waiting&&!wait)return;
  sound.stop();cancelAnimationFrame(raf);
  playing=false;waiting=wait;showPlay();
}
function returnToEdit() {
  stop();editing=true;
  time=total();paint();
}
function seek(value) {
  stop();editing=false;stage.tool('select');
  time=clamp(value,0,total());paint();
}
function tick(now) {
  if(!playing)return;
  // The first frame timestamp can predate the input event within this refresh.
  // A negative step would put us back on the wrong side of the same pause.
  const next=Math.min(playUntil,time+Math.max(0,now-lastFrame)/1000*Number($('speed').value));
  const point=nextPause(pausePoints(project.items),time,next);
  lastFrame=Math.max(lastFrame,now);
  time=point??next;
  if(time>=playUntil||point!==undefined)stop(point!==undefined&&time<total());
  paint();
  if(playing)raf=requestAnimationFrame(tick);
}
function play(onlySelected=false) {
  if(busy||!total())return;
  finishInput();
  if(playing&&!onlySelected){stop();paint();return;}
  stop();
  stage.tool('select');editing=false;
  if(onlySelected) {
    const slot=schedule(project.items)[project.items.indexOf(selected())];
    if(!slot)return;
    time=slot.start;playUntil=selected().type==='camera'||slot.finish>slot.holdEnd?slot.finish:slot.end;
  }else{
    if(time>=total())time=0;
    playUntil=total();
  }
  playing=true;lastFrame=performance.now();showPlay();paint();playVoice();
  raf=requestAnimationFrame(tick);
}
$('play').onclick=()=>play();
$('restart').onclick=()=>seek(0);
$('fit-view').onclick=$('back-to-edit').onclick=returnToEdit;
$('preview-item').onclick=()=>play(true);
$('camera-preview').onclick=()=>play(true);

function select(id,openPanel=false) {
  finishInput();
  const changed=selectedId!==id;
  selectedId=id;
  if(openPanel&&id)showPanel(false);
  if(changed){sync();$('properties').scrollTop=0;}
  else returnToEdit();
}
function add(item,images=assets) {
  if(commit({...project,items:[...project.items,item]},{id:item.id,images})) {
    $('layers').scrollTop=$('layers').scrollHeight;
    $('properties').scrollTop=0;showPanel(false);
    return true;
  }
  return false;
}
function reorder(from,to) {
  if(from===to||from<0||to<0||to>=project.items.length)return;
  const items=project.items.slice();
  const [moved]=items.splice(from,1);items.splice(to,0,moved);
  commit({...project,items},{id:moved.id});
  $('layers').children[to]?.scrollIntoView({block:'nearest'});
}
function move(delta) {
  const index=project.items.indexOf(selected());
  reorder(index,index+delta);
}
$('move-up').onclick=()=>move(-1);
$('move-down').onclick=()=>move(1);
$('duplicate-item').onclick=()=>{
  const i=selected();if(!i)return;
  const item={...i,group:undefined,id:crypto.randomUUID(),name:i.name.slice(0,116)+' 副本',x:Math.min(WIDTH-i.width,i.x+24),y:Math.min(HEIGHT-i.height,i.y+24)};
  const items=project.items.slice(),images=new Map(assets);
  const index=items.indexOf(i)+1;
  items.splice(index,0,item);
  if(i.type==='image')images.set(item.id,assets.get(i.id));
  if(commit({...project,items},{id:item.id,images}))$('layers').children[index].scrollIntoView({block:'nearest'});
};
$('delete-item').onclick=()=>{
  const item=selected();if(!item)return;
  const index=project.items.indexOf(item),items=project.items.filter(i=>i!==item);
  const images=new Map(assets);images.delete(item.id);
  commit({...project,items:compactGroups(items)},{id:items[index]?.id??items.at(-1)?.id??null,images});
};

const stage=setupStage({
  items:()=>project.items,current:selected,select:id=>select(id,true),change:previewChange,
  add,returnToEdit,locked,editText:focusText
});
setupRegions({
  current:selected,get:()=>project,assets:()=>assets,
  stop:()=>{finishInput();stage.tool('select');returnToEdit();},
  apply(original,steps,parts){
    const items=project.items.slice(),index=items.indexOf(original);
    const images=new Map(assets);
    for(const [id,src] of parts)images.set(id,src);
    items.splice(index,1,...steps);
    if(commit({...project,items},{id:steps[0].id,images})){
      $('layers').children[index].scrollIntoView({block:'nearest'});
      $('properties').scrollTop=0;
      status(steps.length>1?'已分成 '+steps.length+' 个图层，拖动时一起移动。':'已提取选区，可撤销。');
    }
  }
});
const narration=setupNarration({
  get:()=>project,assets:()=>assets,position:()=>editing?0:time,
  stop:()=>{finishInput();stop();showTime();},
  apply(track,buffer){
    const next={...project},images=new Map(assets);
    if(track){next.narration=track;images.set(VOICE,buffer);}
    else{delete next.narration;images.delete(VOICE);}
    const before=time,show=!editing;
    if(!commit(next,{images}))return false;
    if(show)seek(before);
    status(track?'已添加旁白，点击波形可定位。':'已移除旁白。');
    return true;
  }
});
setupRehearsal({
  get:()=>project,images:()=>assets,apply:commit,selected,
  mark:()=>commit(replace(selectedId,{wait:true})),
  stop:()=>{finishInput();stop();showTime();},
  applied:()=>status('已更新停顿时长与字幕，可撤销。')
});
const captions=setupCaptions({
  get:()=>project,time:()=>time,stop:()=>{stop();showTime();},save:download,
  apply(value){
    const before=time,show=!editing;
    if(!commit(value))return false;
    if(show)seek(before);
    return true;
  }
});
const timeline=setupTimeline({
  seek,select,editCaption:captions.open,voice:()=>assets.get(VOICE),
  trim(id,duration,phase){
    if(phase==='preview'&&!pending)select(id);
    previewChange({duration},phase);
    if(phase==='preview'){timeline.draw(project,id);$('play-state').textContent=seconds(duration);}
  }
});

// The handle works with touch as well as a mouse. Keep the active row in the
// document until pointerup, including while scrolling the layer list.
function startRowDrag(e,index,li) {
  if(e.button!==0||dragRow)return;
  e.preventDefault();li.setPointerCapture(e.pointerId);
  dragRow={from:index,to:index,li,pointer:e.pointerId,start:e.clientY};
}
$('layers').onpointermove=e=>{
  if(!dragRow||e.pointerId!==dragRow.pointer||Math.abs(dragRow.start-e.clientY)<3&&!dragRow.moving)return;
  const list=$('layers'),bounds=list.getBoundingClientRect();
  if(e.clientY<bounds.top+20)list.scrollTop-=15;
  if(e.clientY>bounds.bottom-20)list.scrollTop+=15;
  dragRow.li.classList.add('dragging');dragRow.moving=true;
  const rows=Array.from(list.children);
  const index=rows.findIndex(row=>{
    const rect=row.getBoundingClientRect();return rect.top+rect.height/2>e.clientY;
  });
  const insertion=index===-1?rows.length:index;
  dragRow.to=insertion-(insertion>dragRow.from?1:0);
  for(const [i,row] of rows.entries()){
    row.classList.toggle('drop-before',i===insertion);
    row.classList.toggle('drop-after',i===rows.length-1&&insertion===rows.length);
  }
};
function finishRow(e,cancel=false) {
  if(!dragRow||e.pointerId!==dragRow.pointer)return;
  const {from,to}=dragRow;dragRow=null;
  if(cancel||from===to)buildLayers();
  else reorder(from,to);
}
$('layers').onpointerup=e=>finishRow(e);
$('layers').onpointercancel=e=>finishRow(e,true);

function buildLayers() {
  const list=$('layers'),scroll=list.scrollTop;
  // Keep click targets mounted when an input blur commits a pending edit.
  // Also avoid decoding thumbnails again on every change to the timing.
  const rows=new Map(Array.from(list.children,row=>[row.dataset.id,row]));
  project.items.forEach((item,index)=>{
    let li=rows.get(item.id);
    if(!li){
      li=document.createElement('li');
      li.dataset.id=item.id;
      li.innerHTML='<span class="handle" title="拖动调整绘制顺序">'+icon('grip',16)+'</span>'+
        '<button class="layer-main"><span class="thumb"></span><span class="layer-copy">'+
        '<span class="layer-name"></span><span class="layer-meta"></span></span></button>'+
        '<button class="visibility"></button>';
    }
    rows.delete(item.id);
    if(list.children[index]!==li)list.insertBefore(li,list.children[index]??null);
    const [handle,button,eye]=li.children;
    const [thumb,text]=button.children;
    const [name,meta]=text.children;
    li.className='layer-item';li.dataset.kind=kind(item);
    li.classList.toggle('selected',item.id===selectedId);
    li.classList.toggle('muted',!!item.hidden);
    handle.onpointerdown=e=>startRowDrag(e,index,li);
    button.title=item.name+' · '+EFFECTS[item.effect];
    button.setAttribute('aria-pressed',item.id===selectedId);
    button.setAttribute('aria-label','选择 '+item.name);
    if(thumb.source!==(item.src??item.type)){
      thumb.source=item.src??item.type;
      thumb.classList.toggle('has-image',item.type==='image');
      if(item.type==='image'){
        const img=document.createElement('img');img.src=item.src;img.alt='';img.draggable=false;thumb.replaceChildren(img);
      }else thumb.innerHTML=icon(kind(item)==='path'?'sketch':kind(item),19);
    }
    name.textContent=item.name;
    meta.textContent=item.hidden?'已隐藏':(item.type==='camera'?Number((WIDTH/item.width).toFixed(2))+'×':EFFECTS[item.effect])+' · '+seconds(item.duration);
    if(item.wait&&!item.hidden)meta.insertAdjacentHTML('beforeend',icon('pause',10));
    if(item.group)meta.insertAdjacentHTML('beforeend',icon('link',11));
    li.classList.toggle('linked',!!item.group&&item.group===selected()?.group&&item.id!==selectedId);
    button.onclick=e=>{
      stage.tool('select');
      if(e.shiftKey&&selected()&&item.id!==selectedId)toggleLink(item);
      else select(item.id,true);
    };
    eye.innerHTML=icon(item.hidden?'hidden':'eye',15);
    eye.title=item.hidden?'显示元素':'隐藏并跳过此元素';
    eye.setAttribute('aria-label',eye.title+' '+item.name);
    eye.onclick=()=>commit(replace(item.id,{hidden:!item.hidden}));
  });
  for(const row of rows.values())row.remove();
  list.scrollTop=scroll;
  $('item-count').textContent=project.items.length;
  $('no-layers').hidden=!!project.items.length;
}

const numbers=['x','y','width','height','brush','fontSize','duration','delay','hold','exitDuration'];
const colors=['#272622','#7e8291','#6744ef','#2878ce','#13856d','#f5aa12','#de455b'];
for(const color of colors) {
  const swatch=document.createElement('button');
  swatch.type='button';swatch.dataset.color=color;
  swatch.style.setProperty('--color',color);swatch.title=color;
  swatch.setAttribute('aria-label','使用颜色 '+color);
  swatch.onclick=()=>previewChange({color});
  $('swatches').append(swatch);
}
for(const [value,label] of Object.entries(DIRECTIONS))$('direction').add(new Option(label.replaceAll(' → ','到'),value));
function effectOptions(item) {
  const effects=['brush','sand'];
  if(kind(item)==='image')effects.push('slide','trace');
  if(item.type==='text')effects.unshift('write');
  if(item.type==='path')effects.unshift('stroke');
  if($('effect').dataset.forType!==item.type){
    $('effect').dataset.forType=item.type;
    $('effect').replaceChildren();
  }
  for(const effect of effects) {
    let button=$('effect').querySelector('[data-effect="'+effect+'"]');
    if(!button){
      button=document.createElement('button');button.type='button';
      button.dataset.effect=effect;
      button.innerHTML=icon(({write:'pen',stroke:'sketch',brush:'brush',sand:'sand',slide:'slide',trace:'pen'})[effect],20);
      button.append(EFFECTS[effect]);
      $('effect').append(button);
    }
    button.setAttribute('aria-pressed',item.effect===effect);
    button.onclick=()=>{
      if(effect===item.effect)return;
      const patch={effect};
      if(effect==='write')patch.brush=Math.max(1,Math.round(item.fontSize/15*10)/10);
      if(effect==='brush'&&item.effect!=='brush'&&item.type==='text')patch.brush=32;
      if(effect==='stroke'&&item.brush>16)patch.brush=5;
      previewChange(patch);
    };
  }
}

const normalExitOptions=Array.from($('exit').options);
const focusExitOptions=[new Option('回到全图','return'),new Option('保持特写','none')];
function cameraScale(item) {
  $('camera-zoom').value=WIDTH/item.width;
  rangeFill($('camera-zoom'));
  $('camera-value').textContent=Number((WIDTH/item.width).toFixed(2))+'×';
}
$('camera-zoom').oninput=e=>{
  const item=pending?.project.items.find(i=>i.id===selectedId)??selected();
  if(item?.type!=='camera')return;
  previewChange(cameraBox(item.x+item.width/2,item.y+item.height/2,WIDTH/Number(e.target.value)),'preview');
};
$('camera-zoom').onchange=finishInput;
function inspector(item) {
  $('properties').hidden=!item;$('empty-selection').hidden=!!item;
  $('preview-item').disabled=!item||item.hidden;
  if(!item)return;
  const focus=item.type==='camera';
  $('render-options').hidden=$('lock-ratio').hidden=focus;
  $('camera-options').hidden=!focus;
  if(focus)cameraScale(item);
  const labels=focus?['推近时长','开始延迟','特写停留','拉回时长']:['绘制时长','画前延迟','画后停顿','退场时长'];
  ['duration','delay','hold','exitDuration'].forEach((key,n)=>{
    $(key+'-label').textContent=labels[n];
    $(key).setAttribute('aria-label',labels[n]+' / 秒');
  });
  $('exit-label').textContent=focus?'停留结束':'画后退场';
  $('exit').setAttribute('aria-label',focus?'镜头结束方式':'退场方式');
  const options=focus?focusExitOptions:normalExitOptions;
  if($('exit').firstElementChild!==options[0])$('exit').replaceChildren(...options);
  $('exit-note').textContent=focus?'停留结束或手动继续后，镜头拉回完整画面。':'停顿结束后退场。编辑时保留完整内容，试播可看退场。';
  $('width').min=focus?WIDTH/4:8;$('height').min=focus?HEIGHT/4:8;
  $('type-icon').dataset.kind=kind(item);
  $('type-icon').innerHTML=icon(item.type==='path'?'sketch':kind(item),17);
  $('text-fields').hidden=item.type!=='text';
  $('replace-image').hidden=$('image-layout').hidden=item.type!=='image';
  $('arrange-row').hidden=item.type!=='image'||project.items.filter(i=>!i.hidden&&i.type==='image').length<2;
  $('arrange-images').value='';
  $('palette').hidden=!['text','path'].includes(item.type);
  $('shape-fill').hidden=!item.fill;
  if(item.fill)$('fill').value=item.fill;
  $('shape-opacity').hidden=item.type!=='path';
  $('opacity').value=Math.round((item.opacity??1)*100);
  $('bubble').value=item.bubble??'none';
  $('wait').checked=!!item.wait;$('wait-note').hidden=!item.wait;
  $('frozen-note').hidden=item.freeze===undefined;
  $('frozen-note').textContent='排练停顿 '+seconds(item.freeze??0)+' · 调整';
  $('exit').value=item.exit??'none';
  $('exit-direction').hidden=!['wipe','slide'].includes(item.exit);
  $('exitDirection').value=item.exitDirection??defaultExitDirection(item);
  $('exit-duration').hidden=$('exit-note').hidden=$('exit').value==='none';
  $('pointer').checked=item.pointer==='hand';
  $('pointer-label').textContent=item.effect==='slide'?'手掌推入':'手持笔跟随';
  $('pointer-row').hidden=item.effect==='sand';
  $('direction-row').hidden=['write','stroke'].includes(item.effect);
  $('brush-row').hidden=['sand','slide'].includes(item.effect);
  $('brush-label').textContent=['write','stroke'].includes(item.effect)?'笔画粗细':'笔刷宽度';
  $('brush-slider').max=item.effect==='write'?Math.max(12,item.brush):item.effect==='stroke'?Math.max(24,item.brush):150;
  $('brush-slider').step=item.effect==='brush'?1:.5;
  $('brush-slider').value=item.brush;
  rangeFill($('brush-slider'));
  const note=$('effect-note');
  note.textContent=item.effect==='trace'?'先描出深色线条，再刷出原图。适合轮廓清晰的插画，建议预留 2 秒以上。':
    item.effect==='slide'?(item.pointer==='hand'?'手掌将图片推到当前位置，再从原方向退出。':'图片从画面外滑入。'):
    item.effect==='sand'?'沙粒按所选方向浮现，绘制时隐藏手持笔。':
    item.effect==='write'&&Array.from(item.text).some(c=>c.trim()&&!strokes.glyphs[c]&&!penGlyphs[c])?'未收录的字符按从左到右的顺序逐个显现。':'';
  note.hidden=!note.textContent;
  for(const key of [...numbers,'name','text','color','direction','join']) {
    const field=$(key);
    const value=item[key]??(key==='hold'?0:key==='exitDuration'?.5:'');
    const display=focus&&['width','height','x','y'].includes(key)?Number(value.toFixed(2)):value;
    if(field.value!==String(display))field.value=display;
  }
  if(!focus)effectOptions(item);
  for(const button of $('align').children)button.setAttribute('aria-pressed',button.dataset.align===(item.align??'left'));
  for(const button of $('swatches').children)button.setAttribute('aria-pressed',button.dataset.color===item.color);
}
function sync() {
  stop();
  const item=selected(),index=project.items.indexOf(item);
  $('move-up').disabled=index<=0;$('move-down').disabled=!item||index>=project.items.length-1;
  $('delete-item').disabled=!item;$('duplicate-item').disabled=!item||project.items.length>=40;
  $('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length;
  $('play').disabled=$('present').disabled=$('export-html').disabled=$('more-export').disabled=!total();
  $('background').value=project.background;
  $('toggle-paper').setAttribute('aria-pressed',!!project.paper);
  $('link-items').hidden=!item||project.items.length<2;
  $('link-items').setAttribute('aria-pressed',!!item?.group);
  $('link-items').querySelector('span').textContent=item?.group?'已组合 · '+linked(item).length:'组合移动';
  $('open-voice').disabled=!total()&&!project.narration;
  $('open-voice').classList.toggle('has-voice',!!project.narration);
  $('editor').classList.toggle('with-voice',!!project.narration);
  showFormats();
  $('rehearse').disabled=!total();
  $('rehearse').classList.toggle('has-stops',project.items.some(i=>!i.hidden&&(i.wait||i.freeze!==undefined)));
  $('open-captions').disabled=!total()&&!project.captions?.length;
  $('open-captions').classList.toggle('has-captions',!!project.captions?.length);
  $('project-title').value=project.title??'未命名画面';
  fitName();
  buildLayers();inspector(item);
  time=total();editing=true;
  timeline.draw(project,selectedId);paint();
}
function fitName() {
  const title=$('project-title');
  const wide=Array.from(title.value).reduce((len,c)=>len+(/[\u0000-\u007f]/.test(c)?.62:1),0);
  title.style.width=(Math.max(6,wide)+1.3)+'em';
}
$('project-title').oninput=fitName;
$('project-title').onchange=()=>{
  const title=$('project-title').value.trim()||'未命名画面';
  if(title!==project.title)commit({...project,title});
};
$('project-title').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur();};
$('background').onchange=e=>commit({...project,background:e.target.value});
$('toggle-paper').onclick=()=>commit({...project,paper:!project.paper});
$('opacity').onchange=e=>previewChange({opacity:e.target.value?clamp(Number(e.target.value)/100,.05,1):selected().opacity??1});
$('fill').onchange=e=>previewChange({fill:e.target.value});
$('bubble').onchange=e=>previewChange({bubble:e.target.value});
$('properties').onsubmit=e=>e.preventDefault();
$('lock-ratio').onclick=()=>{
  const value=!locked();
  $('lock-ratio').setAttribute('aria-pressed',value);
  $('lock-ratio').innerHTML=icon(value?'link':'unlink',16);
};
$('center-x').onclick=()=>previewChange({x:(WIDTH-selected().width)/2});
$('center-y').onclick=()=>previewChange({y:(HEIGHT-selected().height)/2});
for(const button of $('align').children)button.onclick=()=>previewChange({align:button.dataset.align});
for(const key of ['name','color','join','direction','pointer','wait','exit','exitDirection',...numbers])$(key).onchange=e=>{
  const field=e.target,item=selected();
  if(!item)return;
  if(numbers.includes(key)&&!field.value){inspector(item);return;}
  let value=numbers.includes(key)?clamp(Number(field.value),Number(field.min),Number(field.max)):field.value;
  if(key==='name')value=value.trim()||'未命名元素';
  if(key==='pointer')value=field.checked?'hand':'none';
  if(key==='wait'){
    value=field.checked;
    if(value&&item.freeze!==undefined){
      try{commit(retimeStops(project,new Map([[item.id,null]])));}
      catch(error){inspector(item);report(error);}
      return;
    }
  }
  if(key==='x')value=Math.min(value,WIDTH-item.width);
  if(key==='y')value=Math.min(value,HEIGHT-item.height);
  if(key==='width'||key==='height'){
    previewChange(resizeBox(item,'se',key==='width'?value-item.width:0,key==='height'?value-item.height:0,locked()));
    return;
  }
  const patch={[key]:value};
  if(key==='fontSize'&&item.effect==='write')patch.brush=clamp(Math.round(item.brush*value/item.fontSize*10)/10,1,150);
  previewChange(patch);
};
$('brush-slider').oninput=e=>{
  rangeFill(e.target);$('brush').value=e.target.value;
  previewChange({brush:Number(e.target.value)},'preview');
};
$('brush-slider').onchange=finishInput;
$('text').oninput=e=>{
  const text=e.target.value;
  const old=pending?.project.items.find(i=>i.id===selectedId)??selected();
  const patch={text};
  const firstLine=value=>value.trim().split('\n')[0].slice(0,120)||'未命名文字';
  if(old.name===firstLine(old.text)){
    patch.name=firstLine(text);$('name').value=patch.name;
  }
  previewChange(patch,'preview');
  markDirty();
};
$('text').onchange=$('text').onblur=finishInput;
function focusText() {
  if($('editor').classList.contains('focus-view'))$('focus-view').click();
  showPanel(false);
  $('properties').scrollTop=0;
  $('text').focus();$('text').select();
}
$('add-text').onclick=()=>{
  stage.tool('select');
  if(add(newItem('text')))focusText();
};
$('add-bubble').onclick=()=>{
  stage.tool('select');
  const text='说点什么吧';
  if(add({...newItem('text'),name:text,text,bubble:'left',fontSize:46,brush:3.2,
    x:427,y:200,width:426,height:186,duration:2,delay:0}))focusText();
};
$('annotations').addEventListener('beforetoggle',e=>{
  if(e.newState!=='open')return;
  const r=$('more-tools').getBoundingClientRect();
  $('annotations').style.left=Math.max(8,Math.min(innerWidth-182,r.right-174))+'px';
  $('annotations').style.top=r.bottom+7+'px';
});
function showPanel(layers) {
  $('editor').classList.toggle('layers-open',layers);
  $('show-layers').setAttribute('aria-pressed',layers);
  $('show-properties').setAttribute('aria-pressed',!layers);
}
$('show-layers').onclick=()=>showPanel(true);
$('show-properties').onclick=()=>showPanel(false);

function setLinked(ids) {
  const old=selected().group,group=ids.size>1?old??crypto.randomUUID():undefined;
  const items=project.items.map(i=>{
    if(ids.has(i.id))return {...i,group};
    return old&&i.group===old?{...i,group:undefined}:i;
  });
  commit({...project,items:compactGroups(items)});
}
function toggleLink(item) {
  const anchor=selected();
  const ids=new Set([anchor.id,...linked(anchor).map(i=>i.id)]);
  if(ids.has(item.id))ids.delete(item.id);else ids.add(item.id);
  setLinked(ids);
}
$('link-items').onclick=()=>{
  const anchor=selected();
  if(!anchor||project.items.length<2)return;
  stop();showTime();
  const ids=new Set([anchor.id,...linked(anchor).map(i=>i.id)]);
  const list=$('group-list'),dialog=$('group-box'),button=$('link-apply');
  const update=()=>{
    button.disabled=ids.size<2;
    button.textContent='组合 '+ids.size+' 项';
  };
  list.replaceChildren();
  for(const item of project.items){
    const label=document.createElement('label'),check=document.createElement('input'),name=document.createElement('span');
    check.type='checkbox';check.checked=ids.has(item.id);check.disabled=item===anchor;
    name.textContent=item.name;
    label.append(check,name);
    if(item===anchor||item.group&&item.group!==anchor.group||item.hidden){
      const tag=document.createElement('small');
      tag.textContent=item===anchor?'已选':item.hidden?'已隐藏':'从其他组移入';
      label.append(tag);
    }
    check.onchange=()=>{
      if(check.checked)ids.add(item.id);else ids.delete(item.id);
      update();
    };
    list.append(label);
  }
  update();
  button.onclick=()=>{dialog.close();setLinked(ids);};
  $('unlink-items').hidden=!anchor.group;
  $('unlink-items').onclick=()=>{dialog.close();setLinked(new Set());};
  dialog.showModal();
};

const dataURL=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('无法读取文件'));
  reader.readAsDataURL(file);
});
function imageLayout(image,cover=false,width=WIDTH,height=HEIGHT) {
  const scale=Math.min(width/image.naturalWidth,height/image.naturalHeight);
  const w=cover?width:Math.round(image.naturalWidth*scale);
  const h=cover?height:Math.round(image.naturalHeight*scale);
  if(Math.min(w,h)<8)throw new Error('图片长宽比例过于极端，请先裁切');
  return {width:w,height:h,x:Math.round((WIDTH-w)/2),y:Math.round((HEIGHT-h)/2),fit:cover?'cover':'contain'};
}
for(const button of [$('fit-image'),$('cover-image')])button.onclick=()=>{
  try{previewChange(imageLayout(assets.get(selectedId),button.id==='cover-image'));}
  catch(error){report(error);}
};
$('arrange-images').onchange=e=>{
  if(e.target.value==='')return;
  const columns=Number(e.target.value),images=project.items.filter(i=>!i.hidden&&i.type==='image');
  const others=project.items.filter(i=>i.type!=='image');
  try{
    const inputs=images.map(i=>{
      const src=assets.get(i.id);
      return {...i,width:src.naturalWidth,height:src.naturalHeight,fit:'contain'};
    });
    const boxes=arrangeImages(inputs,others,{columns,captions:!!project.captions?.length});
    const layout=new Map(boxes.map(i=>[i.id,i]));
    if(commit({...project,items:project.items.map(i=>layout.get(i.id)??i)}))status('已排好 '+images.length+' 张图片，可撤销。');
  }catch(error){report(error);}
  e.target.value='';
};
function importImages(files,replacing=false) {
  if(!files.length)return;
  stage.tool('select');
  return task('正在读取图片…',async()=>{
    if(!replacing&&project.items.length+files.length>40)throw new Error('最多支持 40 个元素');
    const items=project.items.slice(),images=new Map(assets);
    let id;
    for(const file of files){
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)throw new Error('请使用不超过 8 MB 的 PNG、JPG 或 WebP。原画面已保留。');
      const src=await dataURL(file),image=await decodeImage(src);
      if(replacing){
        const item=selected();
        if(item?.type!=='image')throw new Error('请先选择要替换的图片');
        id=item.id;images.set(id,image);
        items[items.indexOf(item)]={...item,src};
        break;
      }
      const single=!items.length&&files.length===1;
      const layout=files.length>1?{width:image.naturalWidth,height:image.naturalHeight,fit:'contain'}:
        single?imageLayout(image):imageLayout(image,false,540,340);
      const item={...newItem('image'),src,name:file.name.replace(/\.[^.]+$/,'').slice(0,120)||'图片',...layout,
        direction:'tl-br',brush:single?125:54,delay:0,duration:single?2.5:1.5};
      items.push(item);images.set(item.id,image);id=item.id;
    }
    if(!replacing&&files.length>1){
      const batch=items.splice(project.items.length);
      items.push(...arrangeImages(batch,project.items,{captions:!!project.captions?.length}));
    }
    if(commit({...project,items},{id,images})){
      status(replacing?'已替换图片，保留原有位置和时间。':'已导入 '+files.length+' 张图片。');
      if(!replacing)$('layers').scrollTop=$('layers').scrollHeight;
      showPanel(false);$('properties').scrollTop=0;
    }
  });
}
$('add-image').onclick=()=>$('image-file').click();
let materials;
$('open-library').onclick=()=>task('',async()=>{
  materials??=await libraryItems();
  const grid=$('library-grid'),insert=$('insert-material'),chosen=[];
  grid.replaceChildren();
  const update=()=>{
    for(const [i,button] of Array.from(grid.children).entries()){
      const order=chosen.indexOf(i)+1;
      button.setAttribute('aria-pressed',order>0);
      button.dataset.order=order;
    }
    insert.disabled=!chosen.length||project.items.length+chosen.length>40;
    insert.textContent=chosen.length?(insert.disabled?'超出 40 个元素':'插入 '+chosen.length+' 张'):'插入画布';
  };
  for(const [i,material] of materials.entries()){
    const button=document.createElement('button'),image=new Image();
    image.src=material.src;image.alt='';
    button.append(image,material.name);
    button.onclick=()=>{
      const at=chosen.indexOf(i);
      if(at<0)chosen.push(i);else chosen.splice(at,1);
      update();
    };
    grid.append(button);
  }
  update();
  insert.onclick=()=>{
    $('library').close();
    task('正在放置素材…',async()=>{
      const images=new Map(assets);
      const added=await Promise.all(chosen.map(async index=>{
        const item={...materials[index],id:crypto.randomUUID()};
        images.set(item.id,await decodeImage(item.src));
        return {...item,x:(WIDTH-item.width)/2,y:(HEIGHT-item.height)/2};
      }));
      const batch=added.length>1?arrangeImages(added,project.items,{captions:!!project.captions?.length}):added;
      stage.tool('select');
      if(commit({...project,items:[...project.items,...batch]},{id:batch[0].id,images})){
        showPanel(false);$('properties').scrollTop=0;
        $('layers').children[project.items.length-batch.length].scrollIntoView({block:'nearest'});
        status('已按选择顺序插入 '+batch.length+' 张素材。');
      }
    });
  };
  $('library').showModal();
});
$('replace-image').onclick=()=>$('replace-file').click();
for(const id of ['image-file','replace-file'])$(id).onchange=e=>{
  const files=Array.from(e.target.files);e.target.value='';
  importImages(files,id==='replace-file');
};
const inputTarget=el=>el instanceof Element && el.matches('input:not([type=checkbox],[type=range]),textarea,select,[contenteditable]');
document.addEventListener('paste',e=>{
  if(busy||inputTarget(e.target)||document.querySelector('dialog[open]'))return;
  const images=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));
  if(images.length){e.preventDefault();importImages(images);}
});
window.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  if(!busy&&!document.querySelector('dialog[open]')){
    $('drop-zone').textContent=total()?'松开以添加图片、旁白或打开项目':'松开以添加图片或打开项目';
    $('drop-zone').hidden=false;
  }
});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop-zone').hidden=true;});
window.addEventListener('drop',e=>{
  e.preventDefault();$('drop-zone').hidden=true;
  if(busy||document.querySelector('dialog[open]'))return;
  const files=Array.from(e.dataTransfer.files);
  if(files.length===1&&/\.(?:json|html?)$/i.test(files[0].name)){
    if(allowReplace())openFile(files[0]);
  }else if(files.length===1&&/\.(?:mp3|m4a|wav|ogg|webm)$/i.test(files[0].name)){
    if(!$('open-voice').disabled)narration.drop(files[0]);
    else status('请先添加图片或文字，再添加旁白。');
  }else importImages(files);
});

function replaceProject(value,images,id=value.items[0]?.id??null) {
  clearTimeout(draftTimeout);
  draftOwner=crypto.randomUUID();wroteDraft=false;
  pending=null;stage.tool('select');stage.setZoom(1);
  project=value;assets=images;selectedId=id;saved=value;
  undoStack.length=redoStack.length=0;
  $('properties').scrollTop=0;$('layers').scrollTop=0;
  $('time-zoom').value='1';$('time-zoom').oninput();
  $('lock-ratio').setAttribute('aria-pressed','true');$('lock-ratio').click();
  showPanel(false);markDirty();sync();
}
function baseImages(){
  return new Map([[HAND_ASSET,assets.get(HAND_ASSET)],[SLIDE_ASSET,assets.get(SLIDE_ASSET)],[GLYPHS,strokes.glyphs]]);
}
async function decodeProject(value) {
  const images=baseImages(),seen=new Map();
  if(value.narration){
    const buffer=await decodeVoice(value.narration.src);
    if(Math.abs(buffer.duration-value.narration.duration)>.1)throw new Error('录音时长与项目不匹配');
    images.set(VOICE,buffer);
  }
  for(const item of value.items)if(item.type==='image'){
    if(!seen.has(item.src))seen.set(item.src,await decodeImage(item.src));
    images.set(item.id,seen.get(item.src));
  }
  return images;
}
function allowReplace() {
  if(project===saved)return true;
  return confirm('当前修改还没有下载保存。替换画面后，当前撤销记录会清空。继续吗？');
}
$('new-project').onclick=()=>{
  if(!allowReplace())return;
  replaceProject(empty(),baseImages());status('已新建空白画面。');
};
$('open-project').onclick=()=>{if(allowReplace())$('project-file').click();};
$('project-file').onchange=e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  openFile(file);
};
function openFile(file) {
  task('正在打开项目…',async()=>{
    try{
      const value=await readProject(file);
      replaceProject(value,await decodeProject(value));
      status(/\.html?$/i.test(file.name)?'已从演示 HTML 恢复可见内容。':'项目已打开。');
    }catch(error){throw new Error('打开失败，原画面已保留。'+error.message);}
  });
}
$('save-project').onclick=()=>{
  finishInput();
  try{
    download(projectJSON(project),'application/json','json');
    saved=project;markDirty();$('save-state').textContent='已下载 JSON';
    status('已保存可编辑的 JSON 项目。');
  }catch(error){report(error);}
};
$('recover-project').onclick=()=>{
  if(!allowReplace())return;
  task('正在恢复本机草稿…',async()=>{
    const {text,owner}=await new Promise((resolve,reject)=>{
      const transaction=draftDB.transaction('drafts');
      const store=transaction.objectStore('drafts');
      const read=store.get('latest'),owner=store.get('owner');
      transaction.oncomplete=()=>resolve({text:read.result,owner:owner.result});
      transaction.onabort=()=>reject(transaction.error);
    });
    if(!text)throw new Error('未找到草稿');
    const value=validateProject(JSON.parse(text),{copy:false});
    replaceProject(value,await decodeProject(value));
    if(owner){draftOwner=owner;wroteDraft=true;}
    saved=null;markDirty();
    status('已恢复本机草稿，请保存项目以便带走。');
  });
};
$('export-html').onclick=()=>task('正在打包图片和动画…',async()=>{
  const html=await createHTML(project,strokes);
  download(html,'text/html','html');
  status('已导出独立 HTML，双击文件即可离线播放。');
});
$('menu-html').onclick=()=>{$('formats').hidePopover();$('export-html').click();};
$('export-package').onclick=()=>{
  $('formats').hidePopover();
  task('正在准备 HyperFrames 工程…',async()=>{
    download(renderPackage(await createHTML(project,strokes,true),project.narration),'application/zip','zip');
    status('已打包。解压后在 index.html 所在目录渲染即可。');
  });
};
$('export-png').onclick=()=>{
  $('formats').hidePopover();stop();showTime();
  const capture=document.createElement('canvas');capture.width=WIDTH;capture.height=HEIGHT;
  renderScene(capture,project,time,assets);
  capture.toBlob(blob=>{
    if(!blob)return status('图片导出失败。',true);
    download(blob,'image/png','png');status('已导出当前帧 PNG。');
  },'image/png');
};
function showFormats(){
  const voice=!!project.narration;
  $('export-mp4').disabled=!encoderReady||voice&&!soundReady;
  $('video-support').textContent=!encoderReady?'请用 HyperFrames 工程包渲染':voice&&!soundReady?'缺少 AAC 编码，请选工程包':
    voice?'720p · 30 帧/秒 · 包含旁白':'720p · 30 帧/秒 · 仅保留定时停顿';
}
Promise.all([videoAvailable(),audioAvailable()]).then(([v,a])=>{encoderReady=v;soundReady=a;showFormats();});
$('export-mp4').onclick=()=>{
  $('formats').hidePopover();
  task('',async()=>{
    const dialog=$('encoding'),controller=new AbortController();
    const update=value=>{
      $('progress').value=value;$('percent').textContent=Math.floor(value*100)+'%';
    };
    dialog.oncancel=$('cancel-video').onclick=()=>controller.abort();
    update(0);dialog.showModal();
    try{
      const blob=await exportVideo(project,assets,controller.signal,update);
      download(blob,'video/mp4','mp4');status('已导出 MP4 视频。');
    }catch(error){
      if(controller.signal.aborted)status('已取消视频导出。');
      else throw error;
    }finally{dialog.close();}
  });
};
const presentation=$('presentation'),frame=presentation.querySelector('iframe');
$('present').onclick=()=>task('正在准备演示…',async()=>{
  frame.srcdoc=await createHTML(project,strokes);
  frame.onload=()=>frame.contentWindow.focus();
  presentation.showModal();status('');
});
window.addEventListener('message',e=>{
  if(e.source===frame.contentWindow&&e.data==='close-drawing-board')presentation.close();
});
presentation.onclose=()=>{frame.onload=null;frame.removeAttribute('srcdoc');$('present').focus();};
$('templates').onclick=()=>{$('examples').showModal();};
$('hotkeys').onclick=()=>$('shortcuts').showModal();
for(const button of document.querySelectorAll('[data-dismiss]'))button.onclick=()=>button.closest('dialog').close();
for(const button of document.querySelectorAll('[data-sample]'))button.onclick=()=>{
  $('examples').close();
  if(!allowReplace())return;
  task('正在载入示例…',async()=>{
    const name=button.dataset.sample;
    const load={classic:demoProject,coffee:coffeeProject,report:reportProject,sunflower:sunflowerProject};
    const value=await load[name]();
    const id=name==='report'?'profit-focus':value.items[2].id;
    replaceProject(validateProject(value,{copy:false}),await decodeProject(value),id);
    if(name==='report')$('layers').querySelector('.selected').scrollIntoView({block:'nearest'});
    status('已载入示例。');
  });
};
$('file-toggle').onclick=e=>{
  e.stopPropagation();const button=$('file-toggle');
  button.setAttribute('aria-expanded',button.getAttribute('aria-expanded')!=='true');
};
document.addEventListener('click',()=>$('file-toggle').setAttribute('aria-expanded','false'));

document.addEventListener('keydown',e=>{
  if(e.isComposing||busy||document.querySelector('dialog[open],:popover-open'))return;
  const key=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(key==='escape') {
    e.preventDefault();
    if(inputTarget(e.target))e.target.blur();
    if($('editor').classList.contains('focus-view'))$('focus-view').click();
    $('file-toggle').setAttribute('aria-expanded','false');
    stage.tool('select');returnToEdit();return;
  }
  if(stage.dragging||timeline.dragging||dragRow)return;
  if(mod&&key==='s'){e.preventDefault();e.target.blur?.();$('save-project').click();return;}
  if(inputTarget(e.target))return;
  if(mod) {
    const action=key==='g'?'link-items':key==='d'?'duplicate-item':key==='z'&&!e.shiftKey?'undo':key==='y'||key==='z'?'redo':null;
    if(action){e.preventDefault();$(action).click();}
    return;
  }
  if(e.altKey)return;
  if(e.shiftKey&&key==='enter'){e.preventDefault();$('present').click();return;}
  if(key===' '){e.preventDefault();if(!e.repeat)play();return;}
  if(key==='?'||key==='/'){e.preventDefault();$('hotkeys').click();return;}
  if(key==='home'||key==='end'){e.preventDefault();$(key==='home'?'restart':'fit-view').click();return;}
  if(key==='delete'||key==='backspace'){e.preventDefault();$('delete-item').click();return;}
  const tool={t:'add-text',i:'add-image',p:'draw-ink',v:'select-tool',b:'add-bubble',c:'open-captions',l:'open-library'}[key];
  if(tool){e.preventDefault();$(tool).click();return;}
  const mode={a:e.shiftKey?'boldArrow':'arrow',o:'circle',r:'box',h:'highlight',z:'camera'}[key];
  if(mode){
    e.preventDefault();document.querySelector('[data-mode="'+mode+'"]').click();return;
  }
  if(e.target.matches('input[type=range]'))return;
  const delta={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]}[key];
  if(delta&&selected()){
    e.preventDefault();const i=selected(),step=e.shiftKey?10:1;
    previewChange({x:clamp(i.x+step*delta[0],0,WIDTH-i.width),y:clamp(i.y+step*delta[1],0,HEIGHT-i.height)});
  }
});
window.addEventListener('beforeunload',e=>{
  if(project!==saved){e.preventDefault();e.returnValue='';}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(playing){stop();paint();}
    if(project!==saved)saveDraft();
  }
});
const ready=(async()=>{
  setupDrafts();
  $('sample-image').src=source('assets/sunflower.webp');
  $('coffee-image').src=source('assets/coffee.webp');
  const [data,value]=await Promise.all([
    readAsset('assets/strokes.json').then(JSON.parse),sunflowerProject(),document.fonts.ready
  ]);
  strokes=data;
  const images=await loadAssets(value,source('assets/hand-pen.png'),strokes.glyphs,source('assets/hand-slide.webp'));
  replaceProject(validateProject(value,{copy:false}),images,'seed');
  busy=false;$('editor').inert=false;$('loading').hidden=true;
})();
window.drawingBoard={
  ready,canvas,getProject:()=>structuredClone(project),get duration(){return total();},
  renderAt(seconds){
    if(!Number.isFinite(seconds))throw new TypeError('时间必须是有限数字');
    seek(seconds);return time;
  }
};
ready.catch(error=>{$('loading').textContent='画布载入失败。'+error.message;});
