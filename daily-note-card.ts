import{Canvas,loadImage}from'skia-canvas';
import{renderPng}from'@lotus-yunzai/skia';
import type{DailyNoteCardModel,DailyNoteCardOptions}from'../../packages/skia/daily-note-card.ts';
import{templateText as text,templateLines as lines,templateBox as box,boundedTemplate}from'../../packages/skia/template-canvas.ts';
import{createTranslator}from'../../packages/i18n/index.ts';
import catalog from'./i18n/zh-CN.json';
const $t=createTranslator('starrail',catalog.messages);
const assets=Promise.all(['bg.png','uidbg.png','game-logo.png'].map(n=>loadImage(new URL('./assets/daily-note/'+n,import.meta.url).pathname)));
export async function renderDailyNoteCard(model:DailyNoteCardModel,options:DailyNoteCardOptions={}){
 const group=model.groups[0]!,item=group.items[0]!,[bg,uidbg,gameLogo]=await assets;
 const measure=new Canvas(1,1).getContext('2d'),expeditions=item.expeditions??[],details=item.details??[];
 const rows=expeditions.map(row=>({...row,lines:lines(measure,row.name,440,30)}));
 const heights=rows.map(row=>Math.max(120,row.lines.length*38+35));
 const bottom=1030+heights.reduce((a,b)=>a+b+25,0),height=Math.max(1350,bottom+details.length*54+240);
 const avatars=new Map();for(const[url,bytes]of options.avatarArtwork??[]){try{avatars.set(url,await loadImage(Buffer.from(bytes)));}catch{}}
 return boundedTemplate(renderPng(1200,height,ctx=>{
  ctx.drawImage(bg!,0,0,1200,1450,0,0,1200,1450);
  if(height>1435)ctx.drawImage(bg!,0,1000,1200,400,0,1000,1200,height-1435);
  ctx.drawImage(bg!,0,1450,1200,385,0,height-385,1200,385);
  box(ctx,50,500,1100,height-770,'#d6d6d6',0);ctx.drawImage(uidbg!,50,195,670,200);
  text(ctx,`UID: ${item.uid??''}`,100,215,550,46,'#fff',true);text(ctx,item.nickname??group.name,100,300,550,38,'#fff');
  ctx.save();ctx.translate(820,38);ctx.rotate(.0698);box(ctx,0,0,280,460,'#fff',0);
  const portrait=item.avatar&&avatars.get(item.avatar);
  if(portrait){
   const size=Math.min(portrait.width,portrait.height);
   ctx.save();ctx.beginPath();ctx.arc(140,155,110,0,Math.PI*2);ctx.clip();
   ctx.drawImage(portrait,(portrait.width-size)/2,(portrait.height-size)/2,size,size,30,45,220,220);ctx.restore();
  }else if(gameLogo){
   const scale=Math.min(240/gameLogo.width,240/gameLogo.height);
   const width=gameLogo.width*scale,height=gameLogo.height*scale;
   ctx.drawImage(gameLogo,(280-width)/2,155-height/2,width,height);
  }
  text(ctx,item.gameName,30,310,240,27,'#302b25',true);text(ctx,model.generatedAt,25,370,240,21,'#808080');ctx.restore();
  box(ctx,100,560,1000,320,'#e5e5e5',14);
  text(ctx,item.resourceName??item.gameName,160,590,420,36,'#302b25',true);
  text(ctx,`${item.data?.current_stamina??'—'}/${item.data?.max_stamina??'—'}`,660,585,370,68,'#b47f4c',true);
  box(ctx,160,710,880,20,'#a1a1a1',10);
  const fraction=Math.max(0,Math.min(1,Number(item.data?.current_stamina??0)/Number(item.data?.max_stamina||1)));
  if(fraction)box(ctx,160,710,880*fraction,20,'#b47f4c',10);
  text(ctx,item.recovery,160,780,880,33,'#302b25');
  box(ctx,100,920,1000,80,'#302b25',0);box(ctx,100,920,24,80,'#b47f4c',0);
  text(ctx,details[0]?`${details[0].label} ${details[0].value}`:group.name,155,940,700,35,'#fff',true);
  if(item.checkin)text(ctx,`${$t('panel-card.text_6ca05b2485')} ${item.checkin}`,750,944,320,29,item.checkinStatus==='signed'?'#99bf9c':'#e7c788');
  let y=1030;
  for(const[i,row]of rows.entries()){
   box(ctx,100,y,1000,heights[i]!,'#e5e5e5',14);
   row.lines.forEach((s,j)=>text(ctx,s,130,y+20+j*38,440,30,'#302b25',true));text(ctx,row.remaining,610,y+25,200,29,'#302b25');
   row.avatars.slice(0,2).forEach((url,j)=>{const image=url&&avatars.get(url);if(image){ctx.save();ctx.beginPath();ctx.arc(900+j*85,y+52,35,0,Math.PI*2);ctx.clip();ctx.drawImage(image,865+j*85,y+17,70,70);ctx.restore();}});
   if(row.progress!==undefined&&row.progress>0)box(ctx,100,y+heights[i]!-6,1000*Math.min(1,row.progress),6,'#b47f4c',0);
   y+=heights[i]!+25;
  }
  for(const row of details.slice(1)){text(ctx,row.label,120,y,640,26,'#302b25');text(ctx,row.value,820,y,270,26,'#b47f4c',true);y+=54;}
  text(ctx,'Lotus-Yunzai',450,height-42,500,22,'#fff');
 },options.mode??'auto',{brandGame:'崩坏：星穹铁道',renderScale:1}),options);
}
