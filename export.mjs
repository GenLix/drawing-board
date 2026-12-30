import { validateProject, projectDuration } from './core.mjs';
import { readAsset as local } from './resources.mjs';
import { voicePlayback, decodeVoice, voiceBytes } from './narration.mjs';
import { voiceFilename } from './package.mjs';
import { penGlyphs } from './pen-font.mjs';
export async function createHTML(project,strokes,pack=false) {
  const writing=project.items.some(i=>!i.hidden&&i.effect==='write');
  const sliding=project.items.some(i=>!i.hidden&&i.effect==='slide'&&i.pointer==='hand');
  const tracing=project.items.some(i=>!i.hidden&&i.effect==='trace');
  const [core,renderer,hand,license,glyphLicense,data,slide,trace]=await Promise.all([
    local('core.mjs'),local('renderer.mjs'),local('assets/hand-pen.png'),local('assets/LICENSE-hand.txt'),
    writing?local('assets/ARPHICPL.TXT'):'',
    writing&&!strokes?local('assets/strokes.json').then(JSON.parse):strokes,
    sliding?local('assets/hand-slide.webp'):null,
    tracing?local('trace.mjs'):''
  ]);
  return buildHTML(project,[core,trace,renderer],{hand,license,glyphLicense,strokes:data,slide,pack});
}

const encode=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const escapeText=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

export function buildHTML(value,sources,{hand,license,glyphLicense,strokes,slide=null,pack=false}) {
  if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(hand))throw new Error('手持笔图片缺失');
  validateProject(value,{copy:false});
  // Hidden layers are private editing material. Do not send them to the audience.
  const project={...value,items:value.items.filter(i=>!i.hidden)},duration=projectDuration(project);
  if(!duration)throw new Error('请先添加图片、文字或笔画');
  if(project.items.some(i=>i.effect==='slide'&&i.pointer==='hand')&&!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(slide))throw new Error('推图手势素材缺失');
  const glyphs={},latin={};
  for(const item of project.items) {
    if(item.effect!=='write')continue;
    if(!strokes?.glyphs||!glyphLicense)throw new Error('缺少笔顺数据或许可');
    for(const char of item.text){
      if(penGlyphs[char])latin[char]=penGlyphs[char];
      else if(strokes.glyphs[char])glyphs[char]=strokes.glyphs[char];
    }
  }
  const notices=[license];
  if(Object.keys(glyphs).length)notices.push(strokes.notice+'\nExport contains only the stroke medians used in this scene.',glyphLicense);
  const voice=project.narration;
  if(pack&&voice)project.narration={...voice,src:voiceFilename(voice)};
  const track=pack&&voice?'<audio id="board-voice" preload="auto" data-track-index="1" data-start="'+voice.start+'" data-end="'+(voice.start+voice.duration)+'" data-duration="'+voice.duration+'" data-volume="'+voice.volume+'" src="'+voiceFilename(voice)+'"></audio>':'';
  const voiceCode=voice?(pack?[voicePlayback]:[voiceBytes,decodeVoice,voicePlayback]).map(fn=>fn.toString()).join('\n'):'';
  const runtime=sources.map(s=>s.replace(/^import[^\n]*\n/gm,'').replace(/^export /gm,'')).join('\n');
  if(/<\/script/i.test(runtime))throw new Error('导出模块包含不安全的脚本结束标记');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeText(project.title||'描画 · 单画面动画')}</title>
<link rel="icon" href="data:,">
<style>
*{box-sizing:border-box}html,body,#drawing-board{margin:0;width:100%;height:100%;overflow:hidden;background:${project.background}}
body{font:14px system-ui,sans-serif;-webkit-font-smoothing:antialiased}canvas{display:block;width:100%;height:100%;object-fit:contain;cursor:pointer}
#controls{position:fixed;z-index:2;bottom:clamp(8px,3vh,24px);left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center;padding:7px 14px 7px 7px;border:1px solid #ffffff25;border-radius:15px;background:#222130ed;color:white;box-shadow:0 6px 24px #16143126;max-width:96vw;transition:opacity .18s}
button{cursor:pointer;border:0;border-radius:9px;padding:8px 12px;color:inherit;background:transparent;font:inherit;white-space:nowrap}button:hover{background:#ffffff20}#play{background:#7251ef;min-width:60px}
input{width:min(32vw,340px);min-width:50px;accent-color:#af9bff;cursor:pointer}output{white-space:nowrap;font:12px ui-monospace,monospace}
:focus-visible{outline:2px solid #9979ff;outline-offset:2px}
[data-capture] #controls,[data-capture] #cue,[data-capture] #error,[hidden]{display:none!important}
#cue{position:fixed;bottom:86px;left:50%;transform:translateX(-50%);color:white;background:#242237e0;padding:8px 15px;border-radius:20px;font-size:13px;white-space:nowrap;pointer-events:none}
.idle #controls:not(:focus-within){opacity:0;pointer-events:none}.idle canvas{cursor:none}
body.subtitled #controls{bottom:clamp(8px,1.8vh,18px)}
body.subtitled #cue{top:14px;right:14px;bottom:auto;left:auto;transform:none;background:#282639b3;font-size:12px}
body.subtitled #controls.active-caption{bottom:clamp(66px,15vh,140px)}
body.running:not(.show-controls) #controls:not(:focus-within),body.waiting:not(.show-controls) #controls:not(:focus-within){opacity:0;pointer-events:none}
body.running.show-controls #controls,body.waiting.show-controls #controls{opacity:1;pointer-events:auto}
body.waiting #cue{transition:opacity .2s}
body.idle #cue{opacity:0}
@media(max-width:600px){body.subtitled #cue{font-size:10px;padding:5px 8px;top:6px;right:6px}}
#error{position:fixed;inset:20px;color:#a33;pointer-events:none}
@media(max-width:520px){#controls{gap:4px;padding-right:9px}button{padding:8px}output{font-size:10px}input{width:22vw}}
@media(max-width:500px){#controls:has(#sound) output{display:none}#play{min-width:42px}}
@media(max-width:355px){#controls output{display:none}}
</style></head><body class="${project.captions?.length?'subtitled':''}">
<div id="drawing-board" data-composition-id="drawing-board" data-no-timeline data-start="0" data-duration="${duration}" data-width="1280" data-height="720"><canvas id="drawing-canvas" class="clip" data-start="0" data-duration="${duration}" data-track-index="0" width="1280" height="720" aria-label="绘制动画"></canvas>${track}</div>
<div id="cue" role="status" hidden>按空格或点击画面继续</div>
<div id="controls"><button id="play" disabled>播放</button><button id="reset">重播</button><input id="time" type="range" min="0" max="${duration}" step="0.001" value="0" aria-label="动画进度"><output id="clock"></output>
${voice?'<button id="sound" aria-label="旁白静音" title="切换旁白声音" aria-pressed="false">静音</button>':''}
<button id="full" aria-label="全屏" title="全屏 (F)"><svg width="16" height="16" viewBox="0 0 20 20"><path d="M8 3H3V8 M12 3H17V8 M3 12V17H8 M17 12V17H12" fill="none" stroke="currentColor" stroke-width="2"/></svg></button></div><div id="error" role="alert"></div>
<pre hidden id="asset-license">${escapeText(notices.join('\n\n'))}</pre>
<script id="scene-data" type="application/json">${encode(project)}</script>
<script>
(()=>{
const penGlyphs=${encode(latin)};
${runtime}
${voiceCode}
(${player.toString()})(JSON.parse(document.getElementById('scene-data').textContent),${encode(hand)},${encode(glyphs)},${encode(slide)});
})();
</script></body></html>`;
}

// This function runs inside the standalone document with core + renderer in scope.
function player(project,hand,glyphs,slide) {
 const $=id=>document.getElementById(id);
 const canvas=$('drawing-canvas'),slider=$('time'),button=$('play'),clock=$('clock');
 const duration=projectDuration(project),stops=pausePoints(project.items);
 const voice=project.narration;
 const sound=voice?voicePlayback(()=>$('error').textContent='浏览器未能播放旁白'):null;
 let buffer,muted=false;
 function playVoice(){
  if(!muted&&playing)sound?.play(voice,buffer,time,nextPause(stops,time,duration)??duration);
 }
 if(sound)$('sound').onclick=()=>{
  muted=!muted;
  $('sound').textContent=muted?'开声':'静音';
  $('sound').setAttribute('aria-pressed',muted);
  if(muted)sound.stop();else playVoice();
 };
 let assets,loaded=false,time=0,playing=false,previewTimer=0,previewClock=null,idleTimer=0;
 function wake(event) {
  clearTimeout(idleTimer);
  document.body.classList.remove('idle');
  document.body.classList.toggle('running',playing);
  document.body.classList.toggle('waiting',!$('cue').hidden);
  document.body.classList.toggle('show-controls',!!event);
  if(!event&&playing&&document.activeElement?.matches('#controls>*:not(:focus-visible)'))document.activeElement.blur();
  if(playing||time>=duration||!$('cue').hidden)idleTimer=setTimeout(()=>{
   document.body.classList.add('idle');document.body.classList.remove('show-controls');
  },1500);
 }
 function stop(waiting=false) {
  playing=false;sound?.stop();clearInterval(previewTimer);previewClock?.pause();
  button.textContent=waiting?'继续':'播放';$('cue').hidden=!waiting;wake();
 }
 function paint(value) {
  time=clamp(value,0,duration);
  if(loaded){
   renderScene(canvas,project,time,assets);
   $('controls').classList.toggle('active-caption',!!captionAt(project,time));
  }
  slider.value=time;clock.textContent=time.toFixed(1)+' / '+duration.toFixed(1)+' s';
 }
 function renderAt(value) {
  if(!Number.isFinite(value))throw new TypeError('时间必须是有限数字');
  stop();document.documentElement.setAttribute('data-capture','');paint(value);return time;
 }
 const ready=(async()=>{
  await document.fonts.ready;
  assets=await loadAssets(project,hand,glyphs,slide);
  if(voice){
   try{buffer=$('board-voice')??await decodeVoice(voice.src);}
   catch(error){$('error').textContent=error.message;$('sound').disabled=true;}
  }
  loaded=true;paint(time);button.disabled=false;
 })();
 window.__hf=window.__hf||{};
 window.__hf.buildReady=window.__hf.buildReady||{};
 window.__hf.buildReady['drawing-board']=ready;
 window.drawingBoard={ready,canvas,duration,renderAt,getProject:()=>structuredClone(project)};
 window.addEventListener('hf-seek',event=>{renderAt(event.detail.time);if(!loaded)event.detail.waitUntil?.(ready);});
 // Only explicit viewer input runs a preview clock. Rendering is strictly seek-driven.
 function toggle() {
  if(!loaded||document.documentElement.hasAttribute('data-capture'))return;
  if(playing){stop();return;}
  if(time>=duration)paint(0);
  previewClock??=new Animation(new KeyframeEffect(canvas,[],{duration:duration*1000,fill:'both'}));
  previewClock.currentTime=time*1000;previewClock.play();playing=true;playVoice();
  button.textContent='暂停';$('cue').hidden=true;wake();
  previewTimer=setInterval(()=>{
   const next=Math.max(time,Number(previewClock.currentTime)/1000),point=nextPause(stops,time,next);
   paint(point??next);
   if(time>=duration||point!==undefined)stop(time<duration);
  },16);
 }
 button.onclick=canvas.onclick=e=>{if(e.detail)button.blur();toggle();};
 $('reset').onclick=()=>{stop();paint(0);toggle();};
 slider.oninput=()=>{paint(Number(slider.value));stop();};
 $('full').hidden=!document.fullscreenEnabled;
 $('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
 document.addEventListener('keydown',e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||document.documentElement.hasAttribute('data-capture'))return;
  if(e.key==='Escape' && window.parent!==window){window.parent.postMessage('close-drawing-board','*');return;}
  if(e.key.toLowerCase()==='f'){$('full').click();return;}
  if(e.target===slider&&e.key.startsWith('Arrow'))return;
  if([' ','ArrowRight','PageDown','ArrowLeft','PageUp','Home'].includes(e.key)) {
   e.preventDefault();
   if(e.repeat)return;
   if(['ArrowLeft','PageUp','Home'].includes(e.key)) {
    paint(e.key==='Home'?0:stops.filter(t=>t<time-.001).at(-1)??0);stop();
   }else if(e.key===' '||!playing)toggle();
  }
 });
 document.addEventListener('pointermove',wake);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)stop();});
 ready.catch(error=>{$('error').textContent='画面载入失败，'+error.message;button.disabled=true;});
}
