const GREEN=Object.freeze([0,255,0]),close=(a,b)=>Math.abs(a-b)<.5;
export function installSelectionGreen(api){
 const timeline=api.editor.timeline,skin=timeline.skin??api.editor.skin;
 if(!timeline?.draw||!skin?.head||!skin?.hold)throw Error("未找到编辑时间轴或音符皮肤资源");
 let scope=null;
 const wrap=(kind,original)=>function(...args){
  if(!scope)return original.apply(this,args);
  const head=kind==='head',type=head?args[1]:2,x=args[head?2:1],y=args[head?3:2],width=args[4];
  let entry;
  for(let dx=-1;dx<=1&&!entry;dx++)for(let dy=-1;dy<=1&&!entry;dy++){
   const bucket=scope.buckets.get(`${type}:${Math.floor(x)+dx}:${Math.floor(y)+dy}`);
   const index=bucket?.findIndex(e=>close(e.x,x)&&close(e.y,y)&&close(e.width,width)&&(head||close(e.end,args[3])));
   if(index>=0)entry=bucket.splice(index,1)[0];
  }
  if(!entry)return original.apply(this,args);
  if(entry.selected)args[head?6:7]=GREEN;
  return original.apply(this,args);
 };
 const offDraw=api.patch(timeline,'draw',original=>function(...args){
  if(this.noteView?.flow)return original.apply(this,args);
  const session=this.getSession(),selected=session.selectedNoteEntries();
  if(!selected.length)return original.apply(this,args);
  const selection=new Map();for(const e of selected){if(!selection.has(e.lineIndex))selection.set(e.lineIndex,new Set());selection.get(e.lineIndex).add(e.note);}
  const multi=session.multiLineActive&&session.multiLineMode==='notes',lines=multi?session.targetLineIndices:[session.lineIndex],entries=[];
  for(const lineIndex of lines){
   const visible=[...this.visible(lineIndex)];
   if(!multi)visible.sort((a,b)=>Number(b.item.type===2)-Number(a.item.type===2));
   for(const e of visible){const selected=selection.get(lineIndex)?.has(e.item)??false,note=selected&&(!multi||this.drag?.lineIndex===lineIndex&&!this.bulkPreview)?this.movedNote?.(e.item)??e.item:e.item;
    const highlight=this.highlight!==false&&this.simultaneous?.has(e.item),width=this.noteBaseWidth(note),outlineWidth=this.noteWidth?.(note,highlight)??width*(skin.noteScale?.(highlight)??1);
    const horizontal=this.noteHorizontal(note.positionX,lineIndex),x=this.clampNoteHorizontal?this.clampNoteHorizontal(horizontal,outlineWidth,this.notesCanvas.clientWidth,lineIndex):horizontal;
    if(x==null)continue;
    entries.push({selected,type:note.type,x,y:this.noteVertical(note,'startTime',lineIndex),end:this.noteVertical(note,'endTime',lineIndex),width});
   }
  }
  const buckets=new Map();for(const entry of entries){const key=`${entry.type}:${Math.floor(entry.x)}:${Math.floor(entry.y)}`;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(entry);}
  const own=Object.hasOwn(this,'skin'),oldSkin=this.skin;
  const target=oldSkin??skin;
  const head=wrap('head',target.head.bind(target)),hold=wrap('hold',target.hold.bind(target));
  const previous=scope;scope={buckets};
  this.skin=new Proxy(target,{get(base,key){
   if(key==='head')return head;
   if(key==='hold')return hold;
   if(key==='noteBatchCompatible')return false;
   const value=Reflect.get(base,key,base);return typeof value==='function'?value.bind(base):value;
  }});
  try{return original.apply(this,args);}finally{if(own)this.skin=oldSkin;else delete this.skin;scope=previous;}
 });
 api.editor.invalidate();return()=>{offDraw();api.editor.invalidate();};
}
