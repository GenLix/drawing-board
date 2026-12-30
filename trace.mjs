// Trace dark ink and the alpha silhouette in a bounded preview. Each crossing
// belongs to the grid edge shared by two cells, so adjacent segments chain
// without a pixel search. No external model, random order or async rendering.
export function traceContours(source,direction) {
  const scale=Math.min(1,420/Math.max(source.width,source.height));
  const w=Math.ceil(source.width*scale)+2,h=Math.ceil(source.height*scale)+2;
  const raster=document.createElement('canvas');
  raster.width=w;raster.height=h;
  const ctx=raster.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';ctx.drawImage(source,1,1,w-2,h-2);
  const pixels=ctx.getImageData(0,0,w,h).data;
  const tone=new Uint8Array(w*h),alpha=new Uint8Array(w*h);
  for(let i=0;i<tone.length;i++) {
    const a=pixels[4*i+3],l=.27*pixels[4*i]+.62*pixels[4*i+1]+.11*pixels[4*i+2];
    tone[i]=Math.round((255-l)*a/255);alpha[i]=a;
  }
  const stepX=source.width/(w-2),stepY=source.height/(h-2);
  const loops=[];
  function edges(data,threshold) {
    const first=new Int32Array(w*h*2),second=new Int32Array(w*h*2);
    first.fill(-1);second.fill(-1);
    function join(a,b) {
      if(first[a]===-1)first[a]=b;else second[a]=b;
      if(first[b]===-1)first[b]=a;else second[b]=a;
    }
    for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++) {
      const k=y*w+x,top=k*2,right=top+3,bottom=top+2*w,left=top+1;
      const bits=(data[k]>=threshold?1:0)|(data[k+1]>=threshold?2:0)|
        (data[k+1+w]>=threshold?4:0)|(data[k+w]>=threshold?8:0);
      switch(bits){
        case 1:case 14:join(top,left);break;
        case 2:case 13:join(top,right);break;
        case 3:case 12:join(left,right);break;
        case 4:case 11:join(right,bottom);break;
        case 5:join(top,right);join(left,bottom);break;
        case 6:case 9:join(top,bottom);break;
        case 7:case 8:join(left,bottom);break;
        case 10:join(top,left);join(right,bottom);break;
      }
    }
    const pos=e=>{
      const k=e>>1,vertical=e%2;
      const f=(threshold-data[k])/(data[k+(vertical?w:1)]-data[k]);
      return [(k%w-.5+(vertical?0:f))*stepX,((k/w|0)-.5+(vertical?f:0))*stepY];
    };
    for(let e=0;e<first.length;e++){
      if(first[e]===-1)continue;
      const points=[];
      let cur=e,prev=-1;
      while(cur>=0&&first[cur]!==-1){
        points.push(pos(cur));
        const next=prev===first[cur]?second[cur]:first[cur];
        first[cur]=-1;prev=cur;cur=next;
      }
      if(points.length>=12)loops.push(points);
    }
  }
  edges(tone,136);
  // A pale subject or a cutout without ink still has a useful silhouette.
  if(!loops.length||loops.reduce((n,p)=>n+p.length,0)<(w+h)*.8)edges(alpha,128);
  const [vx,vy]=({'tl-br':[1,1],'bl-tr':[1,-1],right:[1,0],left:[-1,0],down:[0,1],up:[0,-1]})[direction];
  const score=([x,y])=>x*vx+y*vy;
  const paths=[];
  let budget=17000;
  for(const loop of loops.sort((a,b)=>b.length-a.length).slice(0,100)){
    if(budget<10)break;
    const length=loop.length;
    let start=0;
    for(let i=1;i<length;i++)if(score(loop[i])<score(loop[start]))start=i;
    const path=[];
    const stride=Math.max(1,Math.ceil(length/budget));
    for(let n=0;n<length;n+=stride) {
      const i=(n+start)%length,a=loop[(i+length-1)%length],b=loop[i],c=loop[(i+1)%length];
      path.push([.25*(a[0]+2*b[0]+c[0]),.25*(a[1]+2*b[1]+c[1])]);
    }
    path.push(path[0]);budget-=path.length;
    paths.push(path);
  }
  // Prefer the next nearby line to limit jumps across the board.
  const ordered=[];
  let tip=[vx<0?source.width:0,vy<0?source.height:0];
  while(paths.length){
    let best=Infinity,index=0;
    for(const [i,path] of paths.entries()){
      const p=path[0],cost=Math.hypot(tip[0]-p[0],tip[1]-p[1])+.38*score(p);
      if(cost<best){best=cost;index=i;}
    }
    const [path]=paths.splice(index,1);ordered.push(path);tip=path.at(-1);
  }
  return ordered;
}
