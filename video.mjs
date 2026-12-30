import { WIDTH, HEIGHT, projectDuration, schedule, captionAt } from './core.mjs';
import { renderScene } from './renderer.mjs';

import { VOICE } from './narration.mjs';

// AVC in decoding order, with an optional mono AAC track. No B-frames.
const FPS=30;
const config={
  codec:'avc1.42001F',width:WIDTH,height:HEIGHT,framerate:FPS,bitrate:4500000,
  // A file export can buffer frames. Some Firefox builds advertise realtime
  // H.264 but fail on the first frame. Baseline keeps display order intact.
  latencyMode:'quality',avc:{format:'avc'}
};
const u32=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n);
const u16=n=>Uint8Array.of(n>>>8,n);
const bytes=n=>new Uint8Array(n);
const ascii=s=>new TextEncoder().encode(s);
const size=parts=>parts.reduce((n,part)=>n+part.byteLength,0);
function box(type,...parts){
  const data=bytes(8+size(parts));
  data.set(u32(data.length));data.set(ascii(type),4);
  let offset=8;
  for(const part of parts){data.set(part,offset);offset+=part.length;}
  return data;
}
const full=(type,flags,...parts)=>box(type,u32(flags),...parts);
function table(numbers) {
  const view=new DataView(new ArrayBuffer(numbers.length*4));
  numbers.forEach((n,i)=>view.setUint32(i*4,n));
  return new Uint8Array(view.buffer);
}
const rate=48000;
const audioConfig={codec:'mp4a.40.2',sampleRate:rate,numberOfChannels:1,bitrate:96000};
export async function audioAvailable(){
  try{return !!window.AudioEncoder&&!!window.AudioData&&(await AudioEncoder.isConfigSupported(audioConfig)).supported;}
  catch{return false;}
}
async function encodeSamples(pcm,gain,signal,lead=0){
  const samples=[];
  let config,error;
  const encoder=new AudioEncoder({
    output(chunk,meta){
      if(meta?.decoderConfig)config=meta.decoderConfig;
      const data=bytes(chunk.byteLength);chunk.copyTo(data);samples.push(data);
    },
    error:e=>{error=e;}
  });
  try{
    encoder.configure(audioConfig);
    const total=lead+pcm.length;
    for(let i=0;i<total;i+=4096){
      signal.throwIfAborted();
      if(error)throw error;
      const batch=new Float32Array(Math.min(4096,total-i));
      if(i+batch.length>lead)batch.set(pcm.subarray(Math.max(0,i-lead),i+batch.length-lead),Math.max(0,lead-i));
      if(gain!==1)for(let k=0;k<batch.length;k++)batch[k]*=gain;
      const frame=new AudioData({data:batch,format:'f32',numberOfChannels:1,sampleRate:rate,
        numberOfFrames:batch.length,timestamp:Math.round(i*1e6/rate)});
      try{encoder.encode(frame);}finally{frame.close();}
      if(encoder.encodeQueueSize>20)await new Promise(resolve=>setTimeout(resolve,0));
    }
    await encoder.flush();
    if(error)throw error;
    if(!samples.length||!config?.description)throw new Error('无法读取 AAC 编码参数，请使用 HyperFrames 工程包。');
    return {samples,config};
  }finally{if(encoder.state!=='closed')encoder.close();}
}

// Platform AAC encoders add different amounts of priming. Measure a separate
// in-memory impulse, never part of the exported track, then trim via edit list.
async function measureDelay(signal){
  if(!window.AudioDecoder)return 0;
  const pcm=new Float32Array(8192);
  pcm[2560]=.75;
  const {samples,config}=await encodeSamples(pcm,1,signal);
  let frames=0,delay=0,peak=0,failed=false;
  const decoder=new AudioDecoder({
    output(frame){
      const data=new Float32Array(frame.numberOfFrames);
      try{frame.copyTo(data,{planeIndex:0,format:'f32-planar'});}finally{frame.close();}
      for(let i=0;i<data.length;i++)if(Math.abs(data[i])>peak){peak=Math.abs(data[i]);delay=frames+i-2560;}
      frames+=data.length;
    },
    error(){failed=true;}
  });
  try{
    decoder.configure(config);
    samples.forEach((data,i)=>decoder.decode(new EncodedAudioChunk({type:'key',data,timestamp:Math.round(i*1024e6/rate)})));
    await decoder.flush();
    return !failed&&delay>=0&&delay<=4096?delay:0;
  }catch{return 0;}
  finally{if(decoder.state!=='closed')decoder.close();}
}
async function encodeVoice(track,buffer,signal){
  if(!buffer||!await audioAvailable())throw new Error('浏览器不支持 AAC 编码，请使用 HyperFrames 工程包。');
  const priming=await measureDelay(signal);
  const lead=Math.round(track.start*rate);
  const {samples,config}=await encodeSamples(buffer.getChannelData(0),track.volume,signal,lead);
  const length=Math.min(lead+Math.round(track.duration*rate),samples.length*1024-priming);
  if(length<=lead)throw new Error('未能完整编码旁白，请使用 HyperFrames 工程包。');
  samples.length=Math.ceil((length+priming)/1024);
  return {samples,description:new Uint8Array(config.description),length,priming};
}
function audioTrack(audio,offset,matrix,dinf) {
  const {samples,description,length,priming}=audio;
  const count=samples.length;
  const descriptor=(tag,...parts)=>{
    if(size(parts)>=128)throw new Error('AAC 数据不兼容，请使用 HyperFrames 工程包。');
    const data=bytes(2+size(parts));
    data[0]=tag;data[1]=data.length-2;
    let offset=2;
    for(const part of parts){data.set(part,offset);offset+=part.length;}
    return data;
  };
  const esds=full('esds',0,descriptor(3,u16(2),bytes(1),
    descriptor(4,Uint8Array.of(0x40,0x15),bytes(3),u32(128000),u32(audioConfig.bitrate),descriptor(5,description)),
    descriptor(6,Uint8Array.of(2))));
  const entry=box('mp4a',bytes(6),u16(1),bytes(8),u16(1),u16(16),bytes(4),u32(rate*65536),esds);
  const tkhd=full('tkhd',7,bytes(8),u32(2),bytes(4),u32(length),bytes(12),u16(256),bytes(2),matrix,bytes(8));
  const mdhd=full('mdhd',0,bytes(8),u32(rate),u32(length+priming),u16(0x55c4),bytes(2));
  const hdlr=full('hdlr',0,bytes(4),ascii('soun'),bytes(12),ascii('SoundHandler\0'));
  const last=length+priming-(count-1)*1024;
  const durations=count===1?[1,1,last]:[2,count-1,1024,1,last];
  const stbl=box('stbl',full('stsd',0,u32(1),entry),full('stts',0,table(durations)),
    full('stsc',0,table([1,1,count,1])),full('stsz',0,u32(0),u32(count),table(samples.map(s=>s.length))),
    full('stco',0,u32(1),u32(offset)));
  const mdia=box('mdia',mdhd,hdlr,box('minf',full('smhd',0,bytes(4)),dinf,stbl));
  const edts=box('edts',full('elst',0,table([1,length,priming,65536])));
  return box('trak',tkhd,edts,mdia);
}
function mp4(samples,sync,description,audio) {
  const count=samples.length,unit=1<<16;
  const matrix=table([unit,0,0,0,unit,0,0,0,1<<30]);
  const ftyp=box('ftyp',ascii('isom'),u32(512),ascii('isomiso2avc1mp41'));
  const duration=count*rate/FPS;
  const mvhd=full('mvhd',0,bytes(8),u32(rate),u32(duration),u32(unit),u16(256),bytes(10),matrix,bytes(24),u32(audio?3:2));
  const tkhd=full('tkhd',7,bytes(8),u32(1),bytes(4),u32(duration),bytes(16),matrix,u32(WIDTH*unit),u32(HEIGHT*unit));
  const mdhd=full('mdhd',0,bytes(8),u32(FPS),u32(count),u16(0x55c4),bytes(2));
  const hdlr=full('hdlr',0,bytes(4),ascii('vide'),bytes(12),ascii('VideoHandler\0'));
  const vmhd=full('vmhd',1,bytes(8));
  const dinf=box('dinf',full('dref',0,u32(1),full('url ',1)));
  const entry=box('avc1',bytes(6),u16(1),bytes(16),u16(WIDTH),u16(HEIGHT),
    u32(72*unit),u32(72*unit),bytes(4),u16(1),bytes(32),u16(24),u16(65535),box('avcC',description));
  const stsd=full('stsd',0,u32(1),entry);
  const stts=full('stts',0,u32(1),u32(count),u32(1));
  const stss=full('stss',0,u32(sync.length),table(sync));
  const stsc=full('stsc',0,u32(1),u32(1),u32(count),u32(1));
  const stsz=full('stsz',0,u32(0),u32(count),table(samples.map(s=>s.byteLength)));
  function movie(offset) {
    const stco=full('stco',0,u32(1),u32(offset));
    const stbl=box('stbl',stsd,stts,stss,stsc,stsz,stco);
    const mdia=box('mdia',mdhd,hdlr,box('minf',vmhd,dinf,stbl));
    return box('moov',mvhd,box('trak',tkhd,mdia),audio?audioTrack(audio,offset+size(samples),matrix,dinf):bytes(0));
  }
  const moov=movie(ftyp.length+movie(0).length+8);
  const media=samples.concat(audio?.samples??[]);
  return new Blob([ftyp,moov,u32(8+size(media)),ascii('mdat'),...media],{type:'video/mp4'});
}
export async function videoAvailable() {
  try{return !!window.VideoEncoder&&!!window.VideoFrame&&(await VideoEncoder.isConfigSupported(config)).supported;}
  catch{return false;}
}

export async function exportVideo(project,assets,signal,progress) {
  if(!await videoAvailable())throw new Error('浏览器不支持 H.264 编码，请使用 HyperFrames 工程包。');
  const duration=projectDuration(project);
  if(!duration)throw new Error('请添加可见元素');
  const audio=project.narration?await encodeVoice(project.narration,assets.get(VOICE),signal):null;
  const count=Math.ceil(duration*FPS-1e-8);
  const canvas=document.createElement('canvas');
  canvas.width=WIDTH;canvas.height=HEIGHT;
  const slots=schedule(project.items).filter(Boolean);
  const samples=[],sync=[];
  let description,error,totalBytes=0;
  const encoder=new VideoEncoder({
    output(chunk,meta){
      if(error)return;
      if(Math.round(chunk.timestamp*FPS/1e6)!==samples.length){
        error=new Error('当前编码器改变了帧顺序，请使用 HyperFrames 渲染。');return;
      }
      if(meta?.decoderConfig?.description)description=new Uint8Array(meta.decoderConfig.description);
      if(chunk.type==='key')sync.push(samples.length+1);
      totalBytes+=chunk.byteLength;
      if(totalBytes>256*1024*1024){error=new Error('视频过大，请使用 HyperFrames 渲染较长的画面。');return;}
      const data=bytes(chunk.byteLength);chunk.copyTo(data);samples.push(data);
    },
    error(e){error=e;}
  });
  const timestamp=i=>Math.round(i*1e6/FPS);
  const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));
  let lastPaint=-1,lastUpdate=performance.now();
  try{
    encoder.configure(config);
    for(let i=0;i<count;i++){
      signal.throwIfAborted();
      if(error)throw error;
      const t=i===count-1?duration:i/FPS;
      // Hold frames reuse the same bitmap. User-controlled stops have no video duration.
      if(lastPaint<0||captionAt(project,lastPaint)!==captionAt(project,t)||slots.some(slot=>
        slot.end>lastPaint&&slot.start<=t||slot.finish>slot.holdEnd&&slot.finish>lastPaint&&slot.holdEnd<=t)){
        renderScene(canvas,project,t,assets);
        lastPaint=t;
      }
      const frame=new VideoFrame(canvas,{timestamp:timestamp(i),duration:timestamp(i+1)-timestamp(i)});
      try{encoder.encode(frame,{keyFrame:i%(FPS*2)===0});}finally{frame.close();}
      if(encoder.encodeQueueSize>6||performance.now()-lastUpdate>50) {
        progress((i+1)/count);
        do{await yieldUI();signal.throwIfAborted();}while(encoder.encodeQueueSize>6&&!error);
        lastUpdate=performance.now();
      }
    }
    await encoder.flush();
    signal.throwIfAborted();
    if(error)throw error;
    if(!description||!sync.length||samples.length!==count)throw new Error('未能生成完整视频，请尝试导出 HTML。');
    progress(1);
    return mp4(samples,sync,description,audio);
  }catch(e){
    if(e.name==='EncodingError'||e.name==='NotSupportedError')throw new Error('本机无法编码 H.264 视频，请导出 HyperFrames 工程包。');
    throw e;
  }finally{
    if(encoder.state!=='closed')encoder.close();
    canvas.width=canvas.height=0;
  }
}
