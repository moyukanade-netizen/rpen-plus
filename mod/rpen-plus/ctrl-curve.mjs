import{beatValue}from'@rpen/core/beat.mjs';
import{shortcutAction}from'@rpen/core/preferences.mjs';
import{parseShortcut}from'@rpen/core/shortcut-spec.mjs';
import{shortcutFromEvent}from'@rpen/ui/mod-runtime.mjs';
import{effectiveHostShortcuts}from'./host-shortcuts.mjs';
const placementTypes={AddTap:1,AddDrag:4,AddFlick:3,AddHold:2};
const withoutCtrl=event=>new Proxy(event,{get(target,key){if(key==='ctrlKey')return false;const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
const unavailable=e=>e.home||!e.hasDocument||e.preview?.visible||e.directPlacement?.active||e.spatialTool?.enabled||e.quickCurve?.active||e.noiseEditor?.active||e.globalEvents?.active||document.querySelector('dialog[open]')||globalThis.rpenMods?.runtime?.locks?.size;
const lineNotes=(session,lineIndex)=>{const notes=session.chart.judgeLineList?.[lineIndex]?.notes;return Array.isArray(notes)?notes:[];};
const epochs=new WeakMap();
const epoch=e=>epochs.get(e)??0;
const invalidate=e=>epochs.set(e,epoch(e)+1);
export function capturePlacement(api,lineIndex,invoke,receive){
 const e=api.editor,s=e.session,generation=epoch(e),doc=s.largeDocument;
 const valid=()=>e.session===s&&epoch(e)===generation&&(!doc||s.largeDocument===doc&&!doc.disposed);
 if(!doc){const before=new Set(lineNotes(s,lineIndex)),result=invoke();if(result!==false){const added=lineNotes(s,lineIndex).filter(n=>!before.has(n));if(added.length===1)receive({session:s,lineIndex,note:added[0],generation});}return result;}
 if(typeof s.insertNotesAt!=='function'||typeof doc.call!=='function'||!doc.pending?.then){const result=invoke();api.notify('当前大谱面接口无法确认曲线端点的插入结果','warning');return result;}
 const insertDescriptor=Object.getOwnPropertyDescriptor(s,'insertNotesAt'),callDescriptor=Object.getOwnPropertyDescriptor(doc,'call');
  const insert=s.insertNotesAt,call=doc.call,previous=doc.pending;let inserting=null,edit=null;
 const wrappedInsert=function(index,notes,...args){const prior=inserting;inserting={index,notes};try{return insert.call(this,index,notes,...args);}finally{inserting=prior;}};
 const wrappedCall=function(method,...args){
  const result=call.call(this,method,...args);
  if(method==='edit'&&inserting&&!edit){
   const payload=args[1],changes=payload?.changes??[],selected=payload?.selectionAfter?.noteIds??[];
   const candidates=selected.filter(v=>Number.isInteger(v?.change)).map(v=>v.change).filter(i=>changes[i]?.line===inserting.index&&!changes[i]?.id&&changes[i]?.note);
   if(inserting.notes?.length===1&&candidates.length===1){const index=candidates[0];edit={lineIndex:inserting.index,note:structuredClone(changes[index].note),index,response:Promise.resolve(result)};}
  }
  return result;
 };
 let result;
 s.insertNotesAt=wrappedInsert;doc.call=wrappedCall;
 try{result=invoke();}finally{if(s.insertNotesAt===wrappedInsert){if(insertDescriptor)Object.defineProperty(s,'insertNotesAt',insertDescriptor);else delete s.insertNotesAt;}if(doc.call===wrappedCall){if(callDescriptor)Object.defineProperty(doc,'call',callDescriptor);else delete doc.call;}}
 const pending=doc.pending;
 if(result===false||pending===previous)return result;
 if(!edit){api.notify('当前大谱面接口未返回可确认的曲线端点','warning');return result;}
 const captured=edit;
 Promise.all([pending,captured.response]).then(([,summary])=>{
  const id=summary?.result?.[captured.index];if(!valid()||!Number.isSafeInteger(id))return;
  receive({session:s,lineIndex:captured.lineIndex,note:{...captured.note,_rpenLargeRef:{id}},largeDocument:doc,largeId:id,lineId:summary.chart?.judgeLineList?.[captured.lineIndex]?._rpenLargeLine,capturedChart:s.chart,generation});
 },()=>{});
 return result;
}
export function installCtrlPlacementKeys(api){
 const e=api.editor,t=e.timeline;let disposed=false;
 const blur=()=>invalidate(e);window.addEventListener('blur',blur);
 const off=api.hook('input:before',p=>{
  const event=p.event;
  if(event.type==='keyup'&&event.key==='Control'||event.type==='keydown'&&event.key==='Escape'){invalidate(e);return;}
  if(p.handled||event.type!=='keydown'||event.repeat||event.isComposing||!event.ctrlKey||event.altKey||event.shiftKey||event.metaKey||unavailable(e)||event.target?.isContentEditable||event.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])')||t.hoverArea!=='notes'||!t.cursor||typeof t.addAtCursor!=='function')return;
  const s=e.session,hasSelection=!!(s.selection?.size||s.eventSelection?.size||[...(s.multiLineSelection?.values?.()??[])].some(v=>v.size)||[...(s.multiEventSelection?.values?.()??[])].some(v=>v.size));
  const hostAction=shortcutAction(event,e.preferences,'notes',{hasSelection});
  if(hostAction&&!Object.hasOwn(placementTypes,hostAction))return;
  const bindings=effectiveHostShortcuts(e.preferences),original=shortcutFromEvent(event),plain=shortcutFromEvent(withoutCtrl(event));
  const action=hostAction??Object.keys(placementTypes).find(name=>{const binding=parseShortcut(bindings[name]);return !binding.error&&binding.value&&binding.value===(binding.parts.includes('LEFTCTRL')?original:plain);});
  if(!action)return;
  const lineIndex=t.cursorLineIndex??s.lineIndex;
   api.emit('ctrl-note-before',{session:s,chart:s.chart});
  const placed=entry=>{if(!disposed&&entry.note.type!==2)api.emit('ctrl-note-placed',entry);};
  const result=action==='AddHold'?t.addAtCursor(2):capturePlacement(api,lineIndex,()=>t.addAtCursor(placementTypes[action]),placed);
  if(result!==false)p.handled=true;
 },130);
 return()=>{disposed=true;invalidate(e);off();window.removeEventListener('blur',blur);};
}
export function installCtrlCurve(api){
 const e=api.editor,t=e.timeline;let first=null,pending=null,disposed=false;
 const clear=()=>{first=null;pending=null;invalidate(e);};
 const blocked=event=>unavailable(e)||event.target!==t.notesCanvas||event.button!==0||!event.ctrlKey||event.shiftKey||event.altKey||event.metaKey||t.pendingHold||![1,3,4].includes(t.tool);
 const still=entry=>{
  if(!entry||entry.session!==e.session||entry.generation!==undefined&&entry.generation!==epoch(e))return false;
  if(entry.largeDocument)return e.session.largeDocument===entry.largeDocument&&!entry.largeDocument.disposed&&(!entry.lineId||e.session.chart.judgeLineList?.[entry.lineIndex]?._rpenLargeLine===entry.lineId);
  const notes=lineNotes(e.session,entry.lineIndex);return notes.includes(entry.note)||entry.note._rpeCollabId&&notes.some(n=>n._rpeCollabId===entry.note._rpeCollabId);
 };
 const open=(a,b)=>{if(!still(a)||!still(b))return;const ordered=[a,b].sort((x,y)=>beatValue(x.note.startTime)-beatValue(y.note.startTime));if(beatValue(ordered[0].note.startTime)===beatValue(ordered[1].note.startTime)){api.notify('请在不同拍数放置第二枚音符','warning');first=b;return;}if(a.lineIndex!==b.lineIndex){api.notify('请在同一判定线上放置曲线的两个端点','warning');first=b;return;}const start=document.querySelector('#curve-start'),end=document.querySelector('#curve-end');if(!start||!end||typeof t.curvePick!=='function'){api.notify('当前编辑器缺少曲线端点捕获入口','error');clear();return;}e.session.selectLine(a.lineIndex);start.click();t.curvePick(ordered[0].note);end.click();t.curvePick(ordered[1].note);const type=document.querySelector('#curve-type');if(type){type.value=String(ordered[0].note.type);type.dispatchEvent(new Event('input',{bubbles:true}));}clear();};
 const accept=(entry,pointer)=>{if(disposed||!still(entry)||entry.note.type===2)return;if(!still(first))first=null;if(first){if(pointer&&!pointer.released)pending={a:first,b:entry,id:pointer.id};else{pending=null;open(first,entry);}}else first=entry;};
 const validateFirst=()=>{if(first?.largeDocument&&first.capturedChart!==e.session.chart){first=null;pending=null;}};
  const beforePlaced=api.on('mod:'+api.id+':ctrl-note-before',validateFirst);
  const placed=api.on('mod:'+api.id+':ctrl-note-placed',entry=>accept(entry));
 const pointers=new Map();
 const off=api.hook('input:before',p=>{const event=p.event;if(disposed)return;if(event.type==='keydown'&&event.key==='Escape'||event.type==='keyup'&&event.key==='Control'){pointers.clear();clear();return;}if(p.handled||event.type!=='pointerdown'||blocked(event))return;
  const s=e.session,point=t.point?.(event),targetLine=point&&t.lineIndexAt?t.lineIndexAt(point.x,t.notesCanvas.clientWidth,'notes'):s.lineIndex,pointer={id:event.pointerId,released:false};pointers.set(pointer.id,pointer);
  validateFirst();capturePlacement(api,targetLine,()=>t.down(withoutCtrl(event)),entry=>{accept(entry,pointer);if(pointer.released)pointers.delete(pointer.id);});p.handled=true;
 },140);
 const up=event=>{const pointer=pointers.get(event.pointerId);if(pointer){pointer.released=true;pointers.delete(event.pointerId);}if(!pending||event.pointerId!==pending.id)return;const pair=pending;pending=null;open(pair.a,pair.b);};
 const blur=()=>{pointers.clear();clear();};window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',blur,true);window.addEventListener('blur',blur);
 const change=api.on('editor:chart',()=>{if(first&&!still(first))clear();});return()=>{disposed=true;blur();off();beforePlaced();placed();change();window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',blur,true);window.removeEventListener('blur',blur);};
}
