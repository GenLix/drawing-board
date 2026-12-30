import { audioEnd } from './core.mjs';

export const VOICE=Symbol('decoded narration');
export function voiceBytes(src){
  const binary=atob(src.slice(src.indexOf(',')+1));
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
export async function decodeVoice(src){
  try{
    // Decode and resample locally. This never requests microphone permission.
    const ctx=new OfflineAudioContext(1,1,48000);
    const decoded=await ctx.decodeAudioData(voiceBytes(src).buffer);
    if(decoded.duration>300.0001)throw new RangeError();
    const mono=ctx.createBuffer(1,decoded.length,48000);
    const dest=mono.getChannelData(0);
    for(let c=0;c<decoded.numberOfChannels;c++){
      const channel=decoded.getChannelData(c);
      for(let i=0;i<dest.length;i++)dest[i]+=channel[i]/decoded.numberOfChannels;
    }
    return mono;
  }catch(error){
    throw new Error(error instanceof RangeError?'单段旁白最长 5 分钟':'无法解码录音，请选用浏览器支持的 MP3 或 WAV 文件');
  }
}
export function voicePlayback(warn) {
  let ctx,active,media,timeout;
  function stop(){
    clearTimeout(timeout);
    if(media){media.pause();media=null;}
    if(!active)return;
    try{active.stop();}catch{/* Source ended before it was started. */}
    active.disconnect();active=null;
  }
  function play(track,buffer,from,until,rate=1){
    stop();
    if(!track||!buffer||from>=audioEnd(track)||until<=track.start)return;
    try{
      if(buffer instanceof HTMLAudioElement){
        media=buffer;
        media.volume=track.volume;media.playbackRate=rate;
        media.currentTime=Math.max(0,from-track.start);
        const begin=()=>media?.play().catch(error=>{if(error.name!=='AbortError')warn(error);});
        if(from>=track.start)begin();
        else timeout=setTimeout(begin,(track.start-from)*1000/rate);
        return;
      }
      ctx??=new AudioContext();
      if(ctx.state==='suspended')ctx.resume().catch(warn);
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      gain.gain.value=track.volume;
      source.buffer=buffer;source.playbackRate.value=rate;
      source.connect(gain);gain.connect(ctx.destination);
      active=source;
      source.onended=()=>{if(source===active)active=null;gain.disconnect();};
      const t=ctx.currentTime;
      source.start(t+Math.max(0,track.start-from)/rate,Math.max(0,from-track.start));
      source.stop(t+Math.min(audioEnd(track)-from,until-from)/rate);
    }catch(error){stop();warn(error);}
  }
  return {play,stop};
}

const waveCache=new WeakMap();
export function paintWaveform(canvas,buffer){
  if(!buffer||canvas.buffer===buffer)return;
  canvas.buffer=buffer;
  const data=buffer.getChannelData(0);
  const w=2048,h=canvas.height;
  canvas.width=w;
  const ctx=canvas.getContext('2d');
  const bins=waveCache.get(buffer)??new Float32Array(w);
  if(!waveCache.has(buffer)){
    for(let i=0;i<data.length;i++){
      const bin=Math.floor(i*w/data.length);
      bins[bin]=Math.max(bins[bin],Math.abs(data[i]));
    }
    waveCache.set(buffer,bins);
  }
  const max=Math.max(.01,...bins);
  ctx.fillStyle='#178188';
  for(let x=0;x<w;x++){
    const size=Math.max(2,bins[x]*h/max);
    ctx.fillRect(x,(h-size)/2,1,size);
  }
}

export function setupNarration({get,assets,stop,apply,position}){
  const $=id=>document.getElementById(id);
  const dialog=$('voice-dialog'),file=$('voice-file'),button=$('choose-voice'),input=$('voice-start');
  const preview=$('voice-preview'),hint=$('voice-hint'),volume=$('voice-volume');
  const save=$('apply-voice'),remove=$('remove-voice'),initialHint=hint.textContent;
  let draft,buffer,revision=0;
  function refresh(){
    save.disabled=!draft||!Number.isFinite(input.valueAsNumber)||input.valueAsNumber<0||input.valueAsNumber>600;
    $('voice-level').textContent=volume.value+'%';
    volume.style.setProperty('--fill',volume.value+'%');
    preview.volume=Number(volume.value)/100;
  }
  function draw(){
    $('voice-settings').hidden=!draft;
    hint.classList.remove('warning');
    hint.textContent=draft?draft.duration.toFixed(2)+' 秒 · 已在本机解码，点击上方文件名可替换。':initialHint;
    button.querySelector('span').textContent=draft?.name??'选择本地音频';
    remove.hidden=!get().narration;
    if(draft)preview.src=draft.src;
    input.value=draft?.start??0;
    volume.value=Math.round((draft?.volume??1)*100);
    refresh();
  }
  function show(){
    stop();draft=get().narration;buffer=assets().get(VOICE);
    draw();dialog.showModal();
  }
  function error(message){
    hint.textContent=message;hint.classList.add('warning');
  }
  async function load(source){
    const id=++revision;
    try{
      button.disabled=save.disabled=true;
      hint.textContent='正在读取录音…';
      const ext=source.name.split('.').pop().toLowerCase();
      const format=({mp3:'mpeg',m4a:'mp4',wav:'wav',ogg:'ogg',webm:'webm'})[ext];
      if(!format||typeof format!=='string')throw new Error('请选择 MP3、M4A、WAV、OGG 或 WebM 录音');
      if(!source.size||source.size>12*1024*1024)throw new Error('请选择不超过 12 MB 的录音');
      const src=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('无法读取录音'));
        reader.readAsDataURL(source.slice(0,source.size,'audio/'+format));
      });
      const decoded=await decodeVoice(src);
      if(id!==revision)return;
      const start=draft?.start??0;
      draft={name:source.name.slice(0,160),src,duration:Math.max(.001,Math.round(decoded.duration*1000)/1000),start,volume:draft?.volume??1};
      buffer=decoded;
      draw();
    }catch(e){if(id===revision)error(e.message);}
    finally{if(id===revision){button.disabled=false;refresh();}}
  }
  $('open-voice').onclick=show;
  $('anchor-voice').onclick=()=>{input.value=Math.min(600,Math.round(position()*1000)/1000);refresh();};
  button.onclick=()=>file.click();
  file.onchange=()=>{const source=file.files[0];file.value='';if(source)load(source);};
  input.oninput=volume.oninput=refresh;
  remove.onclick=()=>{if(apply(null,null))dialog.close();};
  save.onclick=()=>{
    const track={...draft,start:input.valueAsNumber,volume:Number(volume.value)/100};
    if(apply(track,buffer))dialog.close();else error('无法应用旁白，请检查录音时长及项目大小。');
  };
  dialog.onclose=()=>{
    revision++;button.disabled=false;
    preview.pause();preview.removeAttribute('src');preview.load();buffer=draft=null;
  };
  return {drop:source=>{show();load(source);}};
}
