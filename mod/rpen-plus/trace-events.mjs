import {beatValue,fromNumber} from '@rpen/core/beat.mjs';
import {createEvent,assertChart} from '@rpen/core/chart.mjs';
import {chartWithEventLists} from '@rpen/application/event-commands.mjs';
import {easing} from '@rpen/core/easing.mjs';
import {traceSamples} from './trace-model.mjs';

export function prepareTrace(points,{start,end,density,radius,offset,music,type}) {
  const span=end-start, count=Math.ceil(span*density-1e-8);
  if (!(start>=0 && span>0 && Number.isFinite(end))) throw Error('请检查起止拍');
  if (!Number.isInteger(density)||density<1||density>512||!(count>=1&&count<=16384)) throw Error('密度须为 1–512，每轴最多 16384 段');
  if (!Number.isInteger(radius)||radius<0||radius>64||!Number.isFinite(offset)) throw Error('平滑半径须为 0–64 的整数，角度偏移须为数字');
  const samples=traceSamples(points,{count,radius,music,offset,ease:u=>easing(u,type)});
  const times=samples.map((_,i)=>fromNumber(start+span*i/count));
  if(times.some((t,i)=>i&&beatValue(t)<=beatValue(times[i-1]))) throw Error('拍间隔太小，请降低密度');
  return {samples,times};
}
export function traceChart(chart,index,layer,{samples,times},rotate) {
  const tracks=chart.judgeLineList[index].eventLayers?.[layer]??{}, updates=new Map();
  const a=beatValue(times[0]),b=beatValue(times.at(-1));
  for(const [key,axis] of [['moveXEvents','x'],['moveYEvents','y'],['rotateEvents','angle']]) {
    if(axis==='angle'&&!rotate) continue;
    const events=[...(tracks[key]??[])];
    const hit=events.find(e=>beatValue(e.startTime)<b && beatValue(e.endTime)>a);
    if(hit) throw Error(`${axis==='angle'?'旋转':axis.toUpperCase()} 在 ${beatValue(hit.startTime)}–${beatValue(hit.endTime)} 拍已有事件，请调整区间`);
    for(let i=1;i<times.length;i++) {
      const from=samples[i-1][axis],to=samples[i][axis];
      if(!Number.isFinite(from)||!Number.isFinite(to)) throw Error('无效的轨迹坐标');
      events.push({...createEvent(from,to),startTime:[...times[i-1]],endTime:[...times[i]]});
    }
    updates.set(key,events.sort((l,r)=>beatValue(l.startTime)-beatValue(r.startTime)));
  }
  const next=chartWithEventLists(chart,index,layer,updates);
  assertChart(next); return next;
}
