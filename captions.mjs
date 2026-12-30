import { validateCaptions, projectDuration, sceneDuration } from './core.mjs';
import { icon } from './icons.mjs';

const ms=n=>Math.round(n*1000)/1000;
function parseStamp(value) {
  const match=/^(\d+):([0-5]\d):([0-5]\d)[,.](\d{1,3})$/.exec(value);
  if(!match)throw new Error('字幕时间格式有误，请使用 00:00:01,000 一类的时间');
  const [,h,m,s,f]=match;
  return ms(h*3600+m*60+Number(s)+Number('0.'+f));
}
export function readSRT(text) {
  const source=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!source)throw new Error('没有找到字幕');
  return validateCaptions(source.split(/\n[ \t]*\n+/).map((block,i)=>{
    const lines=block.trim().split('\n');
    if(/^\d+$/.test(lines[0].trim()))lines.shift();
    const times=lines.shift()?.trim().split(/\s*-->\s*/);
    if(times?.length!==2)throw new Error('第 '+(i+1)+' 条字幕缺少时间');
    const [start,end]=times.map(parseStamp);
    return {start,end,text:lines.join('\n').trim()};
  }));
}
export function writeSRT(captions) {
  const stamp=n=>{
    const t=Math.round(n*1000),two=v=>String(Math.floor(v)).padStart(2,'0');
    return two(t/3600000)+':'+two(t/60000%60)+':'+two(t/1000%60)+','+String(t%1000).padStart(3,'0');
  };
  return validateCaptions(captions).map((c,i)=>
    (i+1)+'\n'+stamp(c.start)+' --> '+stamp(c.end)+'\n'+c.text.trim()+'\n').join('\n');
}

export function setupCaptions({get,time,apply,save,stop}) {
  const $=id=>document.getElementById(id);
  const dialog=$('captions'),rows=$('caption-rows'),info=$('caption-info');
  let active=null,position=0;
  const warn=message=>{info.textContent=message;info.classList.add('warning');};
  const read=()=>Array.from(rows.children,row=>{
    const [start,end,text]=row.children;
    return {start:start.valueAsNumber,end:end.valueAsNumber,text:text.value.trim()};
  });
  function refresh(){
    const cues=read();
    $('align-caption').disabled=!cues.length;
    $('export-captions').disabled=!cues.length;
    $('add-caption').disabled=cues.length>=500;
    info.classList.remove('warning');
    const end=sceneDuration(get().items);
    if(!cues.length){info.textContent='点击「添加一句」输入字幕，或导入 UTF-8 编码的 SRT。';return;}
    try{validateCaptions(cues);}
    catch(error){warn(error.message);return;}
    const excess=ms(cues.at(-1).end-end);
    info.textContent=excess>0?'字幕比画面长 '+excess+' 秒，最后一帧将自动延长。':
      '字幕按秒计时，可跨越多个元素。演示时字幕随画面一起暂停。';
  }
  function focus(row){
    active?.classList.remove('active');active=row;
    row?.classList.add('active');
  }
  function addCue(cue) {
    const row=document.createElement('div');
    row.className='subtitle-grid';
    row.innerHTML='<input aria-label="字幕开始时间" type="number" step=".001" min="0" max="26400">'+
      '<input aria-label="字幕结束时间" type="number" step=".001" min="0" max="26400">'+
      '<textarea aria-label="字幕内容" rows="2" placeholder="输入解说词" maxlength="120"></textarea>'+
      '<button title="删除本句" aria-label="删除本句">'+icon('trash',16)+'</button>';
    const [start,end,content,button]=row.children;
    start.value=ms(cue.start);end.value=ms(cue.end);content.value=cue.text;
    button.onclick=()=>{
      const next=row.nextElementSibling??row.previousElementSibling;
      row.remove();focus(next);refresh();
    };
    row.addEventListener('focusin',()=>focus(row));
    row.oninput=refresh;
    rows.append(row);
    return row;
  }
  function replace(cues) {
    rows.replaceChildren();focus(null);
    for(const cue of cues)addCue(cue);
    focus(rows.firstElementChild);
    refresh();
  }
  function open(index) {
    stop();
    const project=get();
    position=ms(time());
    $('caption-position').textContent=position+' 秒';
    $('caption-style').value=project.captionStyle??'outline';
    const size=$('caption-size');
    size.value=String(project.captionSize??35);
    if(!size.value)size.add(new Option(project.captionSize+' px',project.captionSize,false,true));
    replace(project.captions??[]);
    dialog.showModal();
    if(!rows.children.length){$('add-caption').click();return;}
    const row=rows.children[index]??rows.children[project.captions.findIndex(c=>c.start<=position&&position<c.end)]??rows.firstElementChild;
    row.children[2].focus();
    row.scrollIntoView({block:'nearest'});
  }
  $('open-captions').onclick=()=>open();
  $('add-caption').onclick=()=>{
    const cues=read();
    const start=cues.length?cues.at(-1).end:position<projectDuration(get())?position:0;
    if(!Number.isFinite(start))return warn('请先填好上一句的结束时间');
    const end=Math.max(ms(start+.1),Math.min(ms(start+2.5),ms(projectDuration(get()))));
    const row=addCue({start,end:start>=projectDuration(get())?ms(start+2.5):end,text:''});
    row.children[2].focus();row.scrollIntoView({block:'nearest'});
    $('align-caption').disabled=false;
    $('export-captions').disabled=false;
    $('add-caption').disabled=rows.children.length>=500;
    info.classList.remove('warning');
    info.textContent='输入一到两行文字。开始与结束时间可精确到毫秒。';
  };
  $('align-caption').onclick=()=>{
    if(!active)return;
    const [start,end]=active.children;
    const duration=Math.max(.1,end.valueAsNumber-start.valueAsNumber);
    start.value=position;
    if(end.valueAsNumber<=position)end.value=ms(position+duration);
    refresh();
  };
  $('import-captions').onclick=()=>$('caption-file').click();
  $('caption-file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    try{
      if(file.size>1024*1024)throw new Error('字幕文件请控制在 1 MB 以内');
      const cues=readSRT(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
      if(dialog.open)replace(cues);
    }catch(error){warn(error instanceof TypeError?'请提供 UTF-8 编码的 SRT 文件':error.message);}
  };
  $('export-captions').onclick=()=>{
    try{save(writeSRT(read()),'application/x-subrip;charset=utf-8','srt');}
    catch(error){warn(error.message);}
  };
  $('apply-captions').onclick=()=>{
    try{
      const cues=validateCaptions(read().map(c=>({...c,start:ms(c.start),end:ms(c.end)})));
      const patch={captions:cues,captionStyle:$('caption-style').value,captionSize:Number($('caption-size').value)};
      const current=get();
      if(Object.keys(patch).every(k=>JSON.stringify(patch[k])===JSON.stringify(current[k]))||apply({...current,...patch}))dialog.close();
      else warn('项目过大，请减少图片或字幕后重试');
    }catch(error){warn(error.message);}
  };
  return {open};
}
