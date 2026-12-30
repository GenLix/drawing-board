// node build-editor.mjs [output.html] — no package install or runtime server.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';

const destination=resolve(process.argv[2]||'dist/drawing-board.html');
const bytes=name=>readFile(new URL(name,import.meta.url));
const text=async name=>(await bytes(name)).toString('utf8');
const encode=value=>JSON.stringify(value).replace(/</g,'\\u003c');
const modules=['resources','icons','core','trace','pen-font','renderer','narration','package','export','video','stage','regions','sample','timeline','captions','rehearsal','app'].map(name=>name+'.mjs');
const resources={};
const code={};
for(const name of modules)code[name]=await text(name);
for(const name of ['assets/ARPHICPL.TXT','assets/LICENSE-hand.txt','assets/strokes.json','LICENSE']){
  resources[name]=await text(name);
}
for(const name of ['assets/sunflower.webp','assets/coffee.webp','assets/library.webp','assets/hand-pen.png','assets/hand-slide.webp']){
  resources[name]='data:image/'+name.split('.').pop()+';base64,'+(await bytes(name)).toString('base64');
}
resources['core.mjs']=code['core.mjs'];
resources['trace.mjs']=code['trace.mjs'];
resources['renderer.mjs']=code['renderer.mjs'];

// Blob module URLs preserve ES module scope and work directly from file://.
// Modules are emitted in dependency order. No data or code leaves the document.
function start() {
  const code=JSON.parse(document.getElementById('editor-modules').textContent);
  const urls=new Map();
  for(const [name,body] of Object.entries(code)){
    const linked=body.replace(/^(import .+ from )'\.\/([\w-]+\.mjs)'/gm,(_,prefix,dep)=>{
      if(!urls.has(dep))throw new Error('模块依赖缺失 '+dep);
      return prefix+JSON.stringify(urls.get(dep));
    });
    urls.set(name,URL.createObjectURL(new Blob([linked],{type:'text/javascript'})));
  }
  import(urls.get('app.mjs')).catch(error=>{
    document.getElementById('loading').textContent='无法加载编辑器，'+error.message;
  });
}

const embedded=[
  '<script type="application/json" id="editor-resources">'+encode(resources)+'</script>',
  '<script type="application/json" id="editor-modules">'+encode(code)+'</script>',
  '<script>('+start.toString()+')();</script>'
].join('\n');
const css=await text('style.css');
const html=(await text('index.html'))
  .replace('<link rel="stylesheet" href="./style.css">',()=>'<style>'+css+'</style>')
  .replace('<script type="module" src="./app.mjs"></script>',()=>embedded);
if(!html.includes('id="editor-modules"')||html.includes('href="./style.css"'))throw new Error('无法定位编辑器入口');
await mkdir(dirname(destination),{recursive:true});
await writeFile(destination,html);
console.log('Built '+destination+' ('+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB)');
