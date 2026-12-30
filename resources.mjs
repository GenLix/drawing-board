// The standalone editor carries the same application resources as the HTTP build.
function embedded(id) {
  const el=typeof document==='undefined'?null:document.getElementById(id);
  return el?JSON.parse(el.textContent):null;
}
const bundle=embedded('editor-resources');
// Export the player from the same module sources that booted the editor.
if(bundle)Object.assign(bundle,embedded('editor-modules'));

export function source(name) {
  if(bundle)return bundle[name];
  return new URL(name,import.meta.url).href;
}

export async function readAsset(name) {
  if(bundle)return bundle[name];
  const response=await fetch(source(name));
  if(!response.ok)throw new Error('无法读取 '+name+'，请确认本地服务仍在运行');
  if(!/\.(png|webp)$/.test(name))return response.text();
  const blob=await response.blob();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('手势图片打包失败'));
    reader.readAsDataURL(blob);
  });
}
