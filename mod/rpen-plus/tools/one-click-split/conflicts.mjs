import { beatValue } from '@rpen/core/beat.mjs';
const labels = { moveXEvents:'X 位移', moveYEvents:'Y 位移', rotateEvents:'旋转', alphaEvents:'透明度', speedEvents:'速度' };
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function neutral(e, value) {
  if (!e || e.trajectory || !same(e.start,value) || !same(e.end,value)) return false;
  const c=e.customEasing;
  return !c || !('sourceStart' in c) || same(c.sourceStart,value) && same(c.sourceEnd,value);
}
function span(e) {
  try { return `[${beatValue(e.startTime)}, ${beatValue(e.endTime)}] 拍`; } catch { return '全时段（区间无效）'; }
}
/** Binding changes the parent for all time, so even disjoint authored content is unsafe. */
export function preflightTargets(chart, entries, o) {
  if (o.destination !== 'existing') return;
  const problems=[], sources=new Set(entries.map(e=>e.lineIndex));
  if (new Set(o.targets).size !== o.targets.length) problems.push('目标线号重复，请为每组选择不同目标线');
  if (o.mode !== 'bound') { if(problems.length) throw Error(problems.join('\n')); return; }
  for (const index of new Set(o.targets)) {
    const line=chart.judgeLineList[index];
    const add=(kind, interval='全时段')=>problems.push(`线号 ${index}：${kind}冲突，区间 ${interval}`);
    if(sources.has(index)) add('来源线/自身，目标必须为空的独立线');
    for(const note of line.notes??[]) add('已有音符（目标必须为空线）',span(note));
    if(line.numOfNotes!=null&&line.numOfNotes!==(line.notes??[]).length) add(`音符计数 numOfNotes=${line.numOfNotes} 与实际不一致`);
    if((line.father??-1)!==-1) add(`父线 ${line.father}`);
    if((line.bpmfactor??1)!==1) add(`拍速因子 bpmfactor=${line.bpmfactor}`);
    // Only native empty-line structural defaults may be replaced by source properties.
    const structural={Texture:'line.png',rotateWithFather:true,isCover:1,zOrder:0,anchor:[.5,.5],isGif:false,attachUI:''};
    for(const [key,value] of Object.entries(structural)) if(line[key]!=null&&!same(line[key],value)) add(`结构属性 ${key}=${JSON.stringify(line[key])}`);
    if('_rpeCollabId' in line&&(typeof line._rpeCollabId!=='string'||!line._rpeCollabId.length||line._rpeCollabId.length>100)) add('协作身份 _rpeCollabId 无效');
    const handled=new Set(['_rpeCollabId','Name','Group','father','bpmfactor','notes','numOfNotes','eventLayers','extended','posControl','yControl','alphaControl','sizeControl','skewControl',...Object.keys(structural)]);
    for(const key of Object.keys(line)) if(!handled.has(key)) add(`未识别的结构属性 ${key}`);
    // Any descendant would inherit this operation's full-time parent/motion changes.
    for(let child=0;child<chart.judgeLineList.length;child++) {
      if(child===index) continue;
      let cursor=child; const seen=new Set();
      while(chart.judgeLineList[cursor] && !seen.has(cursor)) {
        if(cursor===index) { add(`占用后代线 ${child}`); break; }
        seen.add(cursor); cursor=chart.judgeLineList[cursor].father??-1;
      }
    }
    for(const source of sources) {
      let cursor=source; const seen=new Set();
      while(chart.judgeLineList[cursor]) {
        if(cursor===index || seen.has(cursor)) { add('父线循环'); break; }
        seen.add(cursor); cursor=chart.judgeLineList[cursor].father??-1;
      }
    }
    for(const [li,layer] of (line.eventLayers??[]).entries()) for(const [key,events] of Object.entries(layer??{})) {
      const values=key==='speedEvents'&&li===0?[0,1,10]:key==='alphaEvents'&&li===0?[0,255]:[0];
      if(!Array.isArray(events)) {add(`事件层 ${li} ${labels[key]??key}`);continue;}
      const list=events;
      // A default track is constant throughout, not a sequence switching defaults.
      const accepted=key in labels && values.some(v=>list.every(e=>neutral(e,v)));
      if(!accepted) for(const e of list.length?list:[null]) add(`事件层 ${li} ${labels[key]??key}`,e?span(e):'全时段');
    }
    const defaults={scaleXEvents:1,scaleYEvents:1,inclineEvents:0,textEvents:'',colorEvents:line.attachUI||line.Texture&&line.Texture!=='line.png'?[255,255,255]:[241,216,148]};
    for(const [key,events] of Object.entries(line.extended??{})) {
      if(!Array.isArray(events)) {add(`扩展 ${key}`);continue;}
      for(const e of events) if(!(key in defaults)||!neutral(e,defaults[key])) add(`扩展 ${key}`,span(e));
    }
    for(const [key,property] of Object.entries({posControl:'pos',yControl:'y',alphaControl:'alpha',sizeControl:'size',skewControl:'skew'})) {
      if((line[key]??[]).some(p=>p[property]!==(property==='skew'?0:1))) add(`控件 ${key}`);
    }
  }
  if(problems.length) throw Error(`绑线拆已阻止：仅可使用无后代的默认空线，不会覆盖已有内容。\n${[...new Set(problems)].join('\n')}`);
}
/** Check only generated tracks, never cross-layer sums or copied authored speed curves. */
export function checkGenerated(line,index,isPreserved=()=>false) {
  for(const [li,layer] of (line.eventLayers??[]).entries()) for(const [key,events] of Object.entries(layer??{})) {
    if(!Array.isArray(events)) continue;
    let right=-Infinity;
    for(const e of [...events].sort((a,b)=>beatValue(a.startTime)-beatValue(b.startTime))) {
      const a=beatValue(e.startTime),b=beatValue(e.endTime);
      if(!Number.isFinite(a)||!Number.isFinite(b)||!Number.isFinite(e.start)||!Number.isFinite(e.end)||b<a) throw Error(`线号 ${index}：生成事件层 ${li} ${labels[key]??key}数值/区间无效，区间 ${span(e)}`);
      if(isPreserved(e)) continue;
      if(a<right-1e-9 && b>a) throw Error(`线号 ${index}：生成事件层 ${li} ${labels[key]??key}重叠冲突，区间 ${span(e)}`);
      if(b>a) right=Math.max(right,b);
    }
  }
}
