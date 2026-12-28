import {beatValue,fromNumber,formatBeat} from '@rpen/core/beat.mjs';
import {assertChart} from '@rpen/core/chart.mjs';
import {SpeedIntegral} from '@rpen/core/events.mjs';
import {linearCurve} from '@rpen/core/animation-curve.mjs';
import {cropCustomEvent,eventNumericValue,withCustomEasing} from '@rpen/core/event-easing.mjs';
import {eventListAt,chartWithEventLists} from '@rpen/application/event-commands.mjs';
import {restoreSelection} from '@rpen/application/selection-history.mjs';

const numeric=e=>e&&!e.trajectory&&Number.isFinite(e.start)&&Number.isFinite(e.end);
export function cutParts(event,time,tempo,factor=1){
  if(!numeric(event))throw Error('仅支持普通数值事件');
  const sec=t=>tempo.seconds(t,factor),a=sec(event.startTime),b=sec(event.endTime);
  const u=(sec(time)-a)/(b-a);
  if(!(u>0&&u<1))throw Error('请在事件内部选择横线');
  let source=event;
  if(event.bezier&&!event.customEasing){
    const [x1,y1,x2,y2]=event.bezierPoints??[];
    if(![x1,y1,x2,y2].every(Number.isFinite)||x1<0||x1>1||x2<0||x2>1)throw Error('此 Bézier 控制点无法无损转换');
    source=withCustomEasing(event,{version:1,name:'',nodes:[{x:0,y:0,mode:'corner',out:[x1,y1]},{x:1,y:1,mode:'corner',in:[x2,y2]}]});
  }
  let parts;
  if(source.customEasing){
    parts=[cropCustomEvent(source,0,u,event.startTime,time),cropCustomEvent(source,u,1,time,event.endTime)];
  }else{
    const l=event.easingLeft??0,r=event.easingRight??1,m=l+(r-l)*u;
    const value=eventNumericValue(event,u);
    parts=[{...event,endTime:time,end:value,easingRight:m},{...event,startTime:time,start:value,easingLeft:m}];
  }
  return parts.map(p=>structuredClone(p));
}

export function cutChart({chart,line,layer,type,index,time,tempo}){
  const list=eventListAt({chart,eventLayer:layer},line,type),source=list?.[index];
  const factor=chart.judgeLineList[line].bpmfactor??1;
  if(!numeric(source))throw Error('请在普通数值事件内部截断');
  if(list.some((e,i)=>i!==index&&beatValue(e.startTime)<beatValue(source.endTime)&&beatValue(e.endTime)>beatValue(source.startTime)))throw Error('该事件与同轨事件重叠，请先处理重叠');
  let parts=cutParts(source,time,tempo,factor);
  if(type==='alphaEvents'&&!parts[0].customEasing&&!Number.isInteger(parts[0].end)&&(source.easingType??1)===1){
    parts=cutParts(withCustomEasing(source,linearCurve()),time,tempo,factor);
  }
  const updated=list.slice();
  updated.splice(index,1,...parts);
  const next=chartWithEventLists(chart,line,layer,new Map([[type,updated]]));
  const result=eventListAt({chart:next,eventLayer:layer},line,type);
  if(list.some((e,i)=>i!==index&&result[i+(i>index?1:0)]!==e))throw Error('宿主会改写同轨其他事件，已取消');
  // Native easing falls back to linear on a zero-range crop. Also catch
  // integer alpha coercion and host-specific Bezier conversion differences.
  const sec=t=>tempo.seconds(t,factor),start=sec(source.startTime),duration=sec(source.endTime)-start;
  const tolerance=1e-7*Math.max(1,Math.abs(source.end-source.start));
  for(const part of result.slice(index,index+2)){
    const a=(sec(part.startTime)-start)/duration,b=(sec(part.endTime)-start)/duration;
    for(let i=0;i<=256;i++){
      const t=i/256,error=Math.abs(eventNumericValue(source,a+(b-a)*t)-eventNumericValue(part,t));
      if(!(error<=tolerance))throw Error(type==='alphaEvents'?'透明度取整会改变原曲线，请改选横线':'该位置无法保留原曲线，请改选横线');
    }
  }
  if(type==='speedEvents'){
    const oldSpeed=new SpeedIntegral([source],tempo,factor),newSpeed=new SpeedIntegral(parts,tempo,factor);
    for(let i=0;i<=128;i++){
      const t=start+duration*i/128;
      if(!(Math.abs(oldSpeed.distance(t)-newSpeed.distance(t))<=.001))throw Error('截断会改变速度积分，已取消');
    }
  }
  assertChart(next);return next;
}

export function installEventCut(api){
  const e=api.editor,t=e.timeline,menu=document.getElementById('timeline-context-menu');
  if(!menu||!t?.eventInteraction?.hit)throw Error('未找到事件右键菜单');
  const item=document.createElement('button');item.type='button';item.textContent='事件截断';item.hidden=true;
  let target=null;
  function capture(ev){
    item.hidden=true;target=null;
    if(ev.target!==t.eventsCanvas||e.home||!e.hasDocument||e.noiseEditor?.active||e.globalEvents?.active||e.session.largeDocument)return;
    const point=t.point(ev,t.eventsCanvas),hit=t.eventInteraction.hit(point);if(!hit)return;
    const session=e.session,chart=session.chart,layer=t.layer,line=hit.lineIndex??session.lineIndex;
    const {index,type}=hit;
    if(type==='paintEvents')return;
    const event=eventListAt({chart,eventLayer:layer},line,type)?.[index];if(!numeric(event))return;
    const beat=t.eventBeatAt(point.y,type,true),time=fromNumber(beat,t.division);
    item.hidden=false;item.disabled=!(beatValue(event.startTime)<beatValue(time)&&beatValue(time)<beatValue(event.endTime));
    item.title=item.disabled?'截点不能是事件端点':`截断于 ${formatBeat(time)}`;
    target={session,chart,layer,line,index,type,event,time,tempo:t.tempo};
  }
  item.onclick=()=>{
    const p=target;target=null;menu.hidden=true;if(!p||item.disabled)return;
    try{
      if(e.home||!e.hasDocument||e.session!==p.session||e.session.chart!==p.chart||t.layer!==p.layer||eventListAt({chart:p.chart,eventLayer:p.layer},p.line,p.type)?.[p.index]!==p.event)throw Error('目标已变化，请重新右键');
      const next=cutChart(p),s=p.session,before=s.selectionState();
      if(s.lineIndex===p.line)s.eventSelection.clear();
      s.multiEventSelection?.get(p.line)?.clear();
      try{
        if(s.commit('RPEN++ 事件截断',next,before)===false)throw Error('宿主未接受截断');
      }catch(error){restoreSelection(s,before);throw error;}
    }catch(error){api.notify(error.message,'warning');}
  };
  menu.append(item);document.addEventListener('contextmenu',capture,true);
  return ()=>{document.removeEventListener('contextmenu',capture,true);item.remove();target=null;};
}
