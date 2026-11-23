import{fanLayout}from'./overlap-geometry.mjs';
export function installOverlapFan(api){
 const t=api.editor.timeline,skin=t.skin??api.editor.skin;let current=null,last=[],lastChart=null,lastOrigin=null,lastScale=null,lastViewKey=null;
 const viewKey=()=>{const s=t.getSession();return JSON.stringify([s.lineIndex,s.multiLineActive,s.multiLineMode,s.multiLineMerge,s.targetLineIndices,t.multiLineWidth,t.notesCanvas.clientWidth,t.notesCanvas.clientHeight,t.multiLineScroll?.notes]);};
 if(!skin?.head||!skin?.hold)throw Error("未找到编辑器音符皮肤资源");
 const build=()=>{const s=t.getSession();if(t.noteView?.flow||t.drag||t.pendingHold)return[];const multi=s.multiLineActive&&s.multiLineMode==='notes',lines=multi?s.targetLineIndices:[s.lineIndex],items=[];for(const lineIndex of lines)for(const entry of t.visible(lineIndex)){if(items.length>=512)return[];const n=entry.item;if(![1,3,4].includes(n.type))continue;const x=t.noteHorizontal(n.positionX,lineIndex),y=t.noteVertical(n,'startTime',lineIndex),end=t.noteVertical(n,'endTime',lineIndex),width=t.noteBaseWidth(n);if(Number.isFinite(x+y+end+width))items.push({...entry,x,y,end,width,height:Math.max(10,8*t.renderNoteScale),panel:multi&&!s.multiLineMerge?lineIndex:0});}if(items.length>512)return[];return fanLayout(items,{spread:0}).map(item=>({...item,offsetX:0,offsetY:0}));};
 const offDraw=api.patch(t,'draw',original=>function(...args){
  const items=build(),buckets=new Map(),rotated=items.some(item=>item.angle);
  for(const item of items){const key=item.item.type+':'+Math.floor(item.x)+':'+Math.floor(item.y);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(item);}
  const own=Object.hasOwn(this,'skin'),oldSkin=this.skin,target=oldSkin??skin,previous=current;
  if(items.length){
   const head=wrap('head',target.head.bind(target));
   this.skin=new Proxy(target,{get(base,key){
    if(key==='head')return head;
    if(key==='noteBatchCompatible'&&rotated)return false;
    const value=Reflect.get(base,key,base);return typeof value==='function'?value.bind(base):value;
   }});
  }
  current={items,used:new Set(),buckets};
  try{return original.apply(this,args);}finally{
   if(items.length){if(own)this.skin=oldSkin;else delete this.skin;}
   current=previous;
   last=items;lastChart=this.getSession().chart;lastOrigin=this.origin;lastScale=this.scale;lastViewKey=viewKey();
  }
 });
 const wrap=(kind,original)=>function(...args){if(!current)return original.apply(this,args);const type=kind==='head'?args[1]:2,x=kind==='head'?args[2]:args[1],y=kind==='head'?args[3]:args[2],context=args[0];let item;for(let dx=-1;dx<=1&&!item;dx++)for(let dy=-1;dy<=1&&!item;dy++){const bucket=current.buckets.get(type+':'+(Math.floor(x)+dx)+':'+(Math.floor(y)+dy));const index=bucket?.findIndex(i=>!current.used.has(i)&&Math.abs(i.x-x)<.5&&Math.abs(i.y-y)<.5);if(index>=0)item=bucket.splice(index,1)[0];}if(!item)return original.apply(this,args);current.used.add(item);item.x=x;item.y=y;item.painted=true;if(!item.angle)return original.apply(this,args);context.save();try{context.translate(item.x,item.y);context.rotate(item.angle);context.translate(-item.x,-item.y);return original.apply(this,args);}finally{context.restore();}};
 const offHit=api.patch(t,'hit',original=>function(point){if(t.noteView?.flow||t.drag||!last.some(i=>i.painted&&i.angle)||t.getSession().chart!==lastChart||t.origin!==lastOrigin||t.scale!==lastScale||viewKey()!==lastViewKey)return original.call(this,point);const ordered=[...last].sort((a,b)=>Number(b.item.type===2)-Number(a.item.type===2));for(let i=ordered.length-1;i>=0;i--){const item=ordered[i];if(!item.painted)continue;const dx=point.x-item.x-item.offsetX,dy=point.y-item.y-item.offsetY,c=Math.cos(item.angle),s=Math.sin(item.angle),x=dx*c+dy*s,y=-dx*s+dy*c;const tolerance=item.angle&&item.item.type!==2?item.height/2+1:9;if(Math.abs(x)<=item.width/2&&y>=Math.min(0,item.end-item.y)-tolerance&&y<=Math.max(0,item.end-item.y)+tolerance)return{item:item.item,index:item.index,lineIndex:item.lineIndex};}const native=original.call(this,point);if(native&&last.some(i=>i.painted&&i.angle&&i.index===native.index&&i.lineIndex===native.lineIndex))return undefined;return native;});
 t.rpenPlusFanGeometry=()=>current?.items??last;
 api.editor.invalidate();return()=>{offHit();offDraw();delete t.rpenPlusFanGeometry;last=[];api.editor.invalidate();};
}
