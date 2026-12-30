import { voiceBytes } from './narration.mjs';

// An uncompressed ZIP with fixed relative file names. The render tool reads
// audio from disk while the standalone player keeps its own embedded copy.
const u16=n=>Uint8Array.of(n,n>>>8);
const u32=n=>Uint8Array.of(n,n>>>8,n>>>16,n>>>24);
const table=Uint32Array.from({length:256},(_,i)=>{
  let n=i;
  for(let bit=0;bit<8;bit++)n=(n>>>1)^((n&1)?0xedb88320:0);
  return n;
});
function crc32(data){
  let crc=0xffffffff;
  for(const byte of data)crc=(crc>>>8)^table[(crc^byte)&255];
  return ~crc;
}
export function voiceFilename(track){
  if(!track)return '';
  const type=track.src.slice(11,track.src.indexOf(';'));
  return 'narration.'+({mpeg:'mp3',mp4:'m4a'}[type]??type);
}
export function renderPackage(html,track){
  const utf8=new TextEncoder();
  const files=[['index.html',utf8.encode(html)]];
  if(track)files.push([voiceFilename(track),voiceBytes(track.src)]);
  const local=[],central=[];
  let offset=0;
  for(const [name,data] of files){
    const file=utf8.encode(name);
    const common=[u16(20),u16(0x800),u16(0),u16(0),u16(33),u32(crc32(data)),
      u32(data.length),u32(data.length),u16(file.length),u16(0)];
    local.push(u32(0x04034b50),...common,file,data);
    central.push(u32(0x02014b50),u16(20),...common,u16(0),u16(0),u16(0),u32(0),u32(offset),file);
    offset+=30+file.length+data.length;
  }
  const length=central.reduce((n,part)=>n+part.length,0);
  return new Blob([...local,...central,u32(0x06054b50),u16(0),u16(0),u16(files.length),u16(files.length),
    u32(length),u32(offset),u16(0)],{type:'application/zip'});
}
