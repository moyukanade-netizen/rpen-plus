import{beatValue,fromNumber}from'@rpen/core/beat.mjs';
import{assertChart,noteIsAbove}from'@rpen/core/chart.mjs';
import{createPlacedNote}from'@rpen/core/placement-defaults.mjs';
import{parseShortcut}from'@rpen/core/shortcut-spec.mjs';
import{shortcutFromEvent}from'@rpen/ui/mod-runtime.mjs';
import{effectiveHostShortcuts}from'./host-shortcuts.mjs';
import{capturePlacement}from'./ctrl-curve.mjs';
import{generateCurveNotes}from'./curve-generator.mjs';
const types={AddTap:1,AddDrag:4,AddFlick:3,AddHold:4},cycle=[1,4,3];
const plainCtrl=event=>new Proxy(event,{get(target,key){if(key==='ctrlKey')return false;const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
const textTarget=target=>target?.isContentEditable||target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])');
export function latchedCurveNotes(source,endBeat,endX,{type=4,middleType=type,division=4,density=1,easingType=1,noteDefaults}={}){
 const start=beatValue(source.startTime),finish=beatValue(endBeat);if(start===finish)throw Error('请在不同拍数放置曲线终点');
 const reverse=finish<start,interior=generateCurveNotes({startTime:reverse?endBeat:source.startTime,endTime:reverse?source.startTime:endBeat,startX:reverse?endX:source.positionX,endX:reverse?source.positionX:endX,type:middleType,division,density,easingType,noteDefaults,maxDensity:Infinity});if(interior.length>=20000)throw Error('本次曲线生成超过20000枚音符，请降低密度或缩短范围');
 const tail={...createPlacedNote(type,finish,endX,undefined,noteDefaults),startTime:[...endBeat],endTime:[...endBeat]};
 return[...interior,tail].map(note=>({...note,above:noteIsAbove(source)?1:2}));
}
export function installLatchedCurve(api,settings){
 const e=api.editor,t=e.timeline;let active=null,pending=null,disposed=false,committing=false,placing=false,rightDown=false;
 const unavailable=()=>e.home||!e.hasDocument||e.preview?.visible||e.directPlacement?.active||e.spatialTool?.enabled||e.quickCurve?.active||e.noiseEditor?.active||e.globalEvents?.active||document.querySelector('dialog[open]')||globalThis.rpenMods?.runtime?.locks?.size;
 const repaint=()=>e.invalidate?.();
 const clear=()=>{pending=null;active=null;rightDown=false;t.quickCurveGhost=null;t.quickCurveLabel='';repaint();};
 const valid=state=>state&&state.session===e.session&&state.chart===e.session.chart&&!unavailable()&&e.session.chart.judgeLineList?.[state.lineIndex]?.notes?.includes(state.note);
 function update(type){
  if(!active)return false;if(!valid(active)){clear();return false;}
  const a=active;if(type)a.tailType=type;
  try{
   const p=a.point;if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))throw Error('请将指针移入音符区域');
   const target=t.lineIndexAt?t.lineIndexAt(p.x,t.notesCanvas.clientWidth,'notes'):a.lineIndex;
   if(!Number.isInteger(target)||!a.chart.judgeLineList[target]||p.x<0||p.x>t.notesCanvas.clientWidth||p.y<0||Number.isFinite(t.notesCanvas.clientHeight)&&p.y>t.notesCanvas.clientHeight)throw Error('请将指针移入音符区域');
   const tempo=t.tempo??e.tempo,factor=a.chart.judgeLineList[target].bpmfactor??1,sourceFactor=a.chart.judgeLineList[a.lineIndex].bpmfactor??1;
   const raw=t.noteView?.flow?t.snappedBeat(p.y):tempo.beat(t.timeAt(p.y),factor),endBeat=fromNumber(Math.max(0,Math.round(raw*t.division)/t.division),t.division);
   const source=target===a.lineIndex?a.note:{...a.note,startTime:fromNumber(tempo.beat(tempo.seconds(a.note.startTime,sourceFactor),factor))};
   const notes=latchedCurveNotes(source,endBeat,t.notePositionAt(p.x,target),{type:a.tailType,middleType:a.middleType??a.tailType,division:t.division,density:a.density,easingType:a.easingType,noteDefaults:a.session.noteDefaults});
   a.notes=notes.map((note,index)=>index===notes.length-1||target===a.lineIndex?note:{...note,startTime:fromNumber(tempo.beat(tempo.seconds(note.startTime,factor),sourceFactor)),endTime:fromNumber(tempo.beat(tempo.seconds(note.endTime,factor),sourceFactor))});a.target=target;
   t.quickCurveGhost=a.notes.map((note,index)=>({...note,lineIndex:index===a.notes.length-1?target:a.lineIndex}));
   t.quickCurveLabel=`锁定曲线 · 缓动 ${a.easingType} · 密度 ${a.density} · 中间 ${a.middleType==null?'默认':({1:'Tap',4:'Drag',3:'Flick'}[a.middleType])} · ${notes.length} 枚 · 右键切换 / Z X 密度 / Esc 取消`;a.error=null;
  }catch(error){a.notes=null;a.error=error;t.quickCurveGhost=[];t.quickCurveLabel=error.message;}
  repaint();return !!a.notes;
 }
 function begin(entry,point){
  if(disposed)return;if(entry.session?.largeDocument){api.notify('锁定曲线暂不支持大谱面模式，请使用双 Ctrl 端点模式','warning');return;}
  const state={...entry,chart:entry.session.chart,point,tailType:entry.note.type===2?4:entry.note.type,middleType:null,density:1,easingType:1,firstDigit:0};
  if(!valid(state))return;active=state;e.pause?.();t.cancelPlacement?.();update();
 }
 const pointAtCursor=()=>t.cursor&&Number.isFinite(t.cursor.x)&&Number.isFinite(t.cursor.y)?{x:t.cursor.x,y:t.cursor.y}:null;
 const placed=api.on('mod:'+api.id+':ctrl-note-placed',entry=>{if(!active&&!pending)begin(entry,pointAtCursor());});
 const change=api.on('editor:chart',()=>{if(!committing&&!placing&&active&&!valid(active))clear();});
 function apply(type){
  if(!update(type))return;const a=active;if(!valid(a)){clear();return;}
  try{
   const lines=[...a.chart.judgeLineList];for(const index of new Set([a.lineIndex,a.target])){const additions=[...(index===a.lineIndex?a.notes.slice(0,-1):[]),...(index===a.target?[a.notes.at(-1)]:[])],line=lines[index],notes=[...line.notes,...additions];lines[index]={...line,notes,numOfNotes:notes.length};}
   const chart={...a.chart,judgeLineList:lines};assertChart(chart);committing=true;clear();a.session.commit('RPEN++ 锁定曲线',chart);
  }catch(error){api.notify(error.message,'error');}finally{committing=false;}
 }
 const actionFor=event=>{if(event.altKey||event.metaKey||event.shiftKey)return null;const original=shortcutFromEvent(event),plain=shortcutFromEvent(plainCtrl(event)),bindings=effectiveHostShortcuts(e.preferences);return Object.keys(types).find(name=>{const binding=parseShortcut(bindings[name]);return !binding.error&&binding.value&&binding.value===(binding.parts.includes('LEFTCTRL')?original:plain);});};
 const off=api.hook('input:before',p=>{
  const event=p.event;if(disposed)return;
  if(event.type==='keydown'&&event.key==='Escape'&&(active||pending)){clear();p.handled=true;return;}
  if(active&&!valid(active)){clear();return;}
  if(active){
   if(['pointerdown','mousedown','pointerup','mouseup','click','dblclick','contextmenu'].includes(event.type)&&event.target===t.notesCanvas){
    p.handled=true;if(event.type==='pointerdown'&&event.button===2){rightDown=true;active.middleType=cycle[(cycle.indexOf(active.middleType)+1)%cycle.length];update();}
    if(event.type==='contextmenu'){if(!rightDown){active.middleType=cycle[(cycle.indexOf(active.middleType)+1)%cycle.length];update();}rightDown=false;}return;
   }
   if((event.type==='keydown'||event.type==='keyup')&&!textTarget(event.target)){
    const key=event.key?.toLowerCase();if(key==='z'||key==='x'){p.handled=true;if(event.type==='keydown'&&!event.repeat){active.density=key==='z'?(active.density<1?active.density*2:active.density+1):active.density>1?active.density-1:active.density/2;update();}return;}
    if(event.type==='keydown'&&!event.repeat&&!event.isComposing){
     if(/^[0-9]$/.test(key)&&!event.ctrlKey&&!event.altKey&&!event.metaKey){p.handled=true;const digit=Number(key),now=performance.now();if(active.firstDigit&&now-active.digitTime<2000){const value=active.firstDigit*10+digit;if(value<=29)active.easingType=value;active.firstDigit=0;}else if(digit){active.easingType=digit;active.firstDigit=digit<=2?digit:0;active.digitTime=now;}update();return;}
     const action=actionFor(event);if(action&&t.hoverArea==='notes'){p.handled=true;apply(types[action]);}
    }
   }
   return;
  }
  if(p.handled||pending||event.type!=='pointerdown'||event.button!==0||!event.ctrlKey||event.shiftKey||event.altKey||event.metaKey||event.target!==t.notesCanvas||unavailable()||t.pendingHold||![1,3,4].includes(t.tool))return;
  if(e.session.largeDocument){api.notify('锁定曲线暂不支持大谱面模式，请使用双 Ctrl 端点模式','warning');return;}
  const point=t.point(event),lineIndex=t.lineIndexAt?t.lineIndexAt(point.x,t.notesCanvas.clientWidth,'notes'):e.session.lineIndex,pointer={id:event.pointerId,point,entry:null};pending=pointer;
  placing=true;try{capturePlacement(api,lineIndex,()=>t.down(plainCtrl(event)),entry=>{if(pending===pointer)pointer.entry=entry;});}finally{placing=false;}p.handled=true;
 },10000);
 const move=event=>{if(active){active.point=t.point(event);update();}};
 const up=event=>{if(pending?.id!==event.pointerId)return;const pointer=pending;pending=null;if(pointer.entry)begin(pointer.entry,t.point(event));};
 const cancel=()=>clear();window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
 return()=>{disposed=true;clear();off();placed();change();window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
