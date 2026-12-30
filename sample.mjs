import { newItem } from './core.mjs';
import { recordedPath } from './stage.mjs';
import { decodeImage } from './renderer.mjs';
import { source } from './resources.mjs';

// The illustrations are ordinary embedded images after insertion. Each part
// of this sample can be edited, replaced or rearranged just like an imported file.
const crops={
  seed:[0,434,534,426],sprout:[545,300,530,560],flower:[1090,5,684,855],
  stand:[19,110,580,749],queue:[1020,44,754,810],
  teacher:[57,48,454,446],think:[611,40,336,460],bulb:[1114,58,340,423],
  shop:[33,594,446,397],coins:[514,636,482,318],growth:[1081,580,410,381]
};
async function illustrations(name) {
  const sheet=await decodeImage(source('assets/'+name+'.webp'));
  return (id,name,x,width,duration,direction)=>{
    const [left,top,w,h]=crops[id];
    const tile=document.createElement('canvas');
    tile.width=w;tile.height=h;
    tile.getContext('2d').drawImage(sheet,left,top,w,h,0,0,w,h);
    const height=Math.round(width*h/w);
    return {...newItem('image'),id,name,src:tile.toDataURL('image/webp',.94),
      x,y:552-height,width,height,duration,delay:0,direction,brush:48};
  };
}
export async function sunflowerProject() {
  const illustration=await illustrations('sunflower');
  const label=(id,text,cx,hold)=>({...newItem('text'),id,name:text,text,x:cx-90,y:576,
    width:180,height:66,fontSize:51,brush:3.5,delay:0,duration:.8,hold,color:'#342d25'});
  const path=(id,name,x,y,width,height,paths,color,brush,duration)=>({
    ...newItem('path'),id,name,x,y,width,height,viewWidth:width,viewHeight:height,
    paths,color,brush,delay:0,duration,effect:'stroke'
  });
  const arrow=(id,x,y)=>path(id,'引导箭头',x,y,125,66,[
    [[6,53],[14,42],[28,30],[43,22],[57,18],[73,17],[88,19],[104,24],[117,32]],
    [[102,8],[108,20],[119,33],[102,35],[90,40]]
  ],'#3d3529',5.5,.5);

  return {version:1,title:'一粒种子的旅行',background:'#fffefb',items:[
    {...newItem('text'),id:'heading',name:'一粒种子的旅行',text:'一粒种子的旅行',
      x:312,y:42,width:656,height:100,fontSize:80,brush:5.4,delay:0,duration:2,color:'#2d2823'},
    path('underline','标题装饰',278,54,724,125,[
      [[18,45],[45,48]],[[27,16],[53,31]],[[59,5],[68,19]],
      [[89,103],[131,99],[197,96],[288,94],[351,95],[430,93],[523,96],[594,100],[628,104]],
      [[259,111],[342,106],[443,106],[508,109]],
      [[652,21],[667,5]],[[673,31],[697,14]],[[682,47],[714,41]]
    ],'#f9b51b',7,.6),
    illustration('seed','向日葵种子',70,282,1.5,'tl-br'),
    label('seed-name','种子',211,.35),
    arrow('arrow-1',350,355),
    illustration('sprout','幼苗',491,280,1.6,'bl-tr'),
    label('sprout-name','发芽',631,.35),
    arrow('arrow-2',772,355),
    {...illustration('flower','向日葵',900,333,1.9,'up'),effect:'sand'},
    label('flower-name','开花',1040,.65)
  ]};
}

export async function coffeeProject() {
  const illustration=await illustrations('coffee');
  const text=(id,label,x,y,width,height,fontSize,duration,extra={})=>({
    ...newItem('text'),id,name:label.replaceAll('\n',''),text:label,x,y,width,height,
    fontSize,duration,delay:0,brush:Math.round(fontSize*.072*10)/10,color:'#292524',...extra
  });
  const mark=(id,type,points,extra)=>({...recordedPath(type,points),id,...extra});
  return {
    version:1,title:'咖啡摊为什么排队',paper:true,background:'#faf8f2',
    captionStyle:'outline',captionSize:35,
    captions:[
      {start:.1,end:2.4,text:'这家咖啡摊，为什么排起了长队？'},
      {start:2.4,end:5.3,text:'摊主只有一台机器，每分钟能做两杯。'},
      {start:5.3,end:9.5,text:'这时，每分钟都有三位客人来买咖啡。'},
      {start:9.5,end:11.3,text:'一分钟过去，就有一位客人还得等。'},
      {start:11.3,end:15,text:'队伍每分钟多一人，五分钟就会多出五人。'}
    ],
    items:[
      text('question','咖啡摊为什么排队？',280,25,720,94,70,2),
      mark('stroke','highlight',[[413,110],[837,105]],{name:'标题划线',duration:.4,brush:15,opacity:.6}),
      {...illustration('stand','咖啡摊',55,300,1.1,'right'),effect:'slide',y:214},
      text('barista','每分钟\n做两杯',212,137,275,157,44,1.8,{bubble:'left',wait:true}),
      {...illustration('queue','排队的顾客',840,370,2.3,'bl-tr'),effect:'trace',y:204,brush:65},
      text('orders','每分钟\n来三人',626,137,262,157,44,1.9,{bubble:'right',wait:true}),
      mark('compare','boldArrow',[[748,391],[500,391]],{name:'顾客走向咖啡摊',duration:.85,hold:.95}),
      text('finding','每分钟多一人',393,470,466,90,51,1.9,{color:'#235e54'}),
      mark('emphasis','box',[[452,468],[800,564]],{name:'圈出结论',duration:.65,hold:1.15})
    ]
  };
}

export async function libraryItems() {
  const [figures,coffee,plants]=await Promise.all(['library','coffee','sunflower'].map(illustrations));
  return [
    [figures,'teacher','讲解者'],[figures,'think','思考者'],[figures,'bulb','灵感'],
    [figures,'shop','小店'],[figures,'coins','资金'],[figures,'growth','增长'],
    [coffee,'stand','咖啡摊'],[coffee,'queue','排队的顾客'],
    [plants,'seed','种子'],[plants,'sprout','幼苗'],[plants,'flower','向日葵']
  ].map(([make,id,name])=>{
    const item=make(id,name,0,300,2.1,'tl-br');
    return {...item,effect:make===plants?'brush':'trace',brush:58};
  });
}

// The income statement is made of editable labels and strokes. Grouping a row
// keeps its three values aligned without coupling their animation durations.
export async function reportProject() {
  const make=await illustrations('library');
  const text=(id,label,x,y,width,fontSize,duration,extra={})=>({
    ...newItem('text'),id,name:label,text:label,x,y,width,height:Math.round(fontSize*1.42),fontSize,
    duration,delay:0,brush:Math.round(fontSize*.07*10)/10,color:'#292524',...extra
  });
  const mark=(id,type,points,extra)=>({...recordedPath(type,points),id,...extra});
  const row=(group,label,previous,current,y,color='#302d2a')=>[
    text(group+'-name',label,552,y,154,44,.6,{group,color}),
    text(group+'-before',previous,759,y,170,44,.4,{group,color}),
    text(group+'-now',current,971,y,170,44,.4,{group,color})
  ];
  return {version:1,title:'小店利润表',background:'#fffdf8',paper:true,captionSize:34,captionStyle:'outline',
    captions:[
      {start:.1,end:2.7,text:'这家小店，卖得更多就一定赚得更多吗？'},
      {start:2.7,end:5.6,text:'我们对比上月和本月的账单，金额都用元来算。'},
      {start:5.6,end:7,text:'收入增加了 200 元。'},
      {start:7,end:8.8,text:'但成本多了 260 元。'},
      {start:8.8,end:13.3,text:'剩下的利润从 300 元降到 240 元。'},
      {start:13.3,end:15,text:'这家店本月少赚了 60 元。'}
    ],
    items:[
      text('question','卖得更多，赚得更多吗？',175,26,930,67,2.3),
      mark('stroke','highlight',[[627,111],[900,106]],{name:'标题划线',duration:.4,brush:16,opacity:.6}),
      {...make('shop','小店',73,352,1.3,'right'),effect:'slide',y:246},
      text('last','上月',759,184,170,42,.6,{color:'#256458'}),
      text('now','本月',971,184,170,42,.6,{color:'#256458'}),
      mark('rule','highlight',[[546,258],[1148,258]],{name:'表头横线',duration:.4,brush:3,opacity:1,color:'#3e3b39'}),
      ...row('income','收入','1000','1200',283),
      ...row('cost','成本','700','960',373),
      mark('line','highlight',[[546,460],[1148,460]],{name:'小计横线',duration:.4,brush:3,opacity:1,color:'#3e3b39'}),
      ...row('profit','利润','300','240',488,'#256458'),
      mark('profit-box','box',[[539,478],[1159,563]],{name:'圈出利润',duration:.6,brush:4}),
      {...newItem('camera'),id:'profit-focus',name:'看清利润变化',duration:.6,hold:1.9,wait:true,exitDuration:.6,x:438,y:157,width:832,height:468},
      text('answer','少赚 60 元',81,566,338,46,.8,{color:'#bd4537',hold:.3})
    ]};
}
