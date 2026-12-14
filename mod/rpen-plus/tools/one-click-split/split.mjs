import { beatValue, fromNumber } from '@rpen/core/beat.mjs';
import { TempoMap } from '@rpen/core/tempo.mjs';
import { SceneRuntime } from '@rpen/core/scene.mjs';
import { EventTrack } from '@rpen/core/events.mjs';
import { FIT_DEFAULTS, validateFit, speedLayers, trajectoryCuts, fitTrajectory, controlCuts, fitEvent } from './fit-core.mjs';
import { preflightTargets, checkGenerated } from './conflicts.mjs';
const preservedSpeeds = new WeakSet();
function installSpeeds(destination, source, tempo, hit = null) {
  for (const layer of speedLayers(source, tempo, hit)) {
    for (const e of layer.speedEvents) preservedSpeeds.add(e);
    destination.eventLayers.push(layer);
  }
}
const clone = value => structuredClone(value);
const time = value => fromNumber(value, 1000000000);
const event = (start, end = start, a = 0, b = a) => ({ startTime: time(a), endTime: time(b), start, end, easingType: 1, easingLeft: 0, easingRight: 1, bezier: 0, bezierPoints: [0, 0, 1, 1], linkgroup: 0 });
const sort = (a, b) => beatValue(a.startTime) - beatValue(b.startTime);
const eventTypes = ['moveXEvents', 'moveYEvents', 'rotateEvents', 'alphaEvents', 'speedEvents'];
const generatedBaselines = new WeakSet();
const baseline = () => { const value = { ...event(0, 0, 0, 1), startTime: [0, 0, 1], endTime: [1, 0, 1] }; generatedBaselines.add(value); return value; };
const emptyLayer = endBeat => Object.fromEntries(eventTypes.map(key => [key, [baseline(endBeat)]]));
function chartDuration(chart, tempo, supplied) {
  if (Number.isFinite(supplied) && supplied > 0) return supplied;
  let end = tempo.seconds(1);
  for (const line of chart.judgeLineList) {
    const factor = line.bpmfactor ?? 1;
    const visit = value => {
      if (!value || typeof value !== 'object') return;
      for (const key of ['startTime', 'endTime']) if (Array.isArray(value[key])) end = Math.max(end, tempo.seconds(value[key], factor));
      for (const child of Object.values(value)) if (child && typeof child === 'object') visit(child);
    };
    visit(line);
  }
  return end;
}
function clampEvents(value, tempo, factor, endBeat) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value.startTime) && Array.isArray(value.endTime)) {
    const a = beatValue(value.startTime), b = beatValue(value.endTime);
    const left = Math.max(0, Math.min(endBeat, a)), right = Math.max(left, Math.min(endBeat, b));
    if (a !== left || b !== right) {
      const track = new EventTrack([value], tempo, factor);
      const start = track.value(tempo.seconds(left, factor)), end = track.value(tempo.seconds(right, factor));
      Object.assign(value, event(start, end, left, right));
      delete value.trajectory;
    }
  }
  for (const child of Object.values(value)) if (child && typeof child === 'object') clampEvents(child, tempo, factor, endBeat);
}
function hiddenChild(source, parent, tempo, duration) {
  const child = clone(source), endBeat = tempo.beat(duration, source.bpmfactor ?? 1);
  Object.assign(child, { Name: `${source.Name ?? 'Line'} split`, father: parent, rotateWithFather: true, notes: [], numOfNotes: 0 });
  delete child._rpeCollabId;
  child.eventLayers = [emptyLayer(endBeat)];
  // Keep the editable speed track at the original layer index.
  speedLayers(source, tempo).forEach((layer, i) => {
    for (const e of layer.speedEvents) preservedSpeeds.add(e);
    if (i === 0) child.eventLayers[0].speedEvents = layer.speedEvents;
    else child.eventLayers.push(layer);
  });
  for (const [key, events] of Object.entries(child.extended ?? {})) {
    if (Array.isArray(events)) child.extended[key] = events.map(clone).filter(item => Array.isArray(item?.startTime) && Array.isArray(item?.endTime)).map(item => { clampEvents(item, tempo, source.bpmfactor ?? 1, endBeat); return item; });
  }
  return child;
}
function check(chart, entries, o) {
  if (!chart || !Array.isArray(chart.judgeLineList) || !Array.isArray(entries) || !entries.length) throw Error("请至少选择一个音符");
  if (!['together', 'individual'].includes(o.group) || !['new', 'existing', 'mixed'].includes(o.destination) || !['normal', 'bound'].includes(o.mode)) throw Error("拆线选项无效");
  if (!Number.isFinite(o.leadBeats) || o.leadBeats < 0 || o.leadBeats > 1024) throw Error("提前下落拍数必须为 0 至 1024");
  validateFit(o);
  if (typeof o.reverseHold !== 'boolean' || (o.reverseHold && o.mode !== 'bound')) throw Error('Hold 倒置仅支持绑线拆');
  const keys = new Set();
  for (const e of entries) {
    if (!Number.isInteger(e.lineIndex) || !Number.isInteger(e.index) || !chart.judgeLineList[e.lineIndex]?.notes?.[e.index]) throw Error("所选音符数据无效");
    const key = `${e.lineIndex}:${e.index}`;
    if (keys.has(key)) throw Error("所选音符包含重复项"); keys.add(key);
  }
  if (!Array.isArray(o.targets)) throw Error("目标判定线列表无效");
  if (o.mode === 'bound' && entries.length > 1 && o.group !== 'individual') throw Error('多选音符使用绑线拆时，请选择所有音符单独拆线');
}

export function orderEntries(chart, entries, tempo = new TempoMap(chart.BPMList)) {
  const seconds = ({ lineIndex, index }) => {
    const line = chart.judgeLineList[lineIndex];
    return tempo.seconds(line.notes[index].startTime, line.bpmfactor ?? 1);
  };
  return [...entries].sort((a, b) => seconds(a) - seconds(b));
}

// Plan all assignments before touching line data. A new-line token identifies one child.
function planTargets(chart, entries, ordered, o) {
  const existing = target => Number.isInteger(target) && !!chart.judgeLineList[target];
  const fresh = group => ({ group, target: Symbol() });
  if (o.destination === 'mixed') {
    if (o.group !== 'individual' || o.targets.length !== entries.length) throw Error('混合拆线须为每个音符指定一个目标');
    const byEntry = new Map(entries.map((entry, i) => [entry, o.targets[i]]));
    const parents = new Map();
    const seen = new Set();
    return ordered.map(entry => {
      const target = byEntry.get(entry);
      if (target === null || target === 'new') return fresh([entry]);
      if (!existing(target) && !(typeof target === 'string' && /^new:\d+$/.test(target))) throw Error('所选目标判定线无效');
      if (o.mode === 'bound' && seen.has(target)) throw Error('绑线拆目标重复，每个音符必须独占目标线');
      seen.add(target);
      if (typeof target === 'string') {
        if (parents.has(target) && parents.get(target) !== entry.lineIndex) throw Error('不同来源的音符不能共用一条新线');
        parents.set(target, entry.lineIndex);
      }
      return { group: [entry], target };
    });
  }
  if (o.destination === 'existing') {
    if (Array.from(o.targets).some(target => !existing(target))) throw Error('所选目标判定线无效');
    if (o.group === 'together') {
      if (o.targets.length !== 1) throw Error('所选目标线数量与拆分音符数不匹配');
      return [{ group: ordered, target: o.targets[0] }];
    }
    const freshCount = o.newLineCount ?? 0;
    if (!Number.isInteger(freshCount) || freshCount < 0 || freshCount > ordered.length) throw Error('新线数量无效');
    const remaining = ordered.length - freshCount;
    if (o.targets.length > remaining || (!o.targets.length && remaining) || (o.mode === 'bound' && o.targets.length !== remaining)) throw Error('所选目标线数量与拆分音符数不匹配');
    return ordered.map((entry, i) => i < freshCount ? fresh([entry]) : { group: [entry], target: o.targets[(i - freshCount) % o.targets.length] });
  }
  if (o.mode === 'bound') {
    if (o.newLineCount != null && o.newLineCount !== ordered.length) throw Error('绑线拆每个音符必须独占一条新线');
    return ordered.map(entry => fresh([entry]));
  }
  const sources = new Map();
  for (const entry of ordered) {
    if (!sources.has(entry.lineIndex)) sources.set(entry.lineIndex, []);
    sources.get(entry.lineIndex).push(entry);
  }
  const count = o.newLineCount ?? (o.group === 'individual' ? ordered.length : sources.size);
  if (!Number.isInteger(count) || count < sources.size || count > ordered.length) throw Error(`新线数量必须为 ${sources.size} 至 ${ordered.length}（每个来源至少一条）`);
  if (count === ordered.length && o.group === 'individual') return ordered.map(entry => fresh([entry]));
  const buckets = [...sources.values()].map(notes => ({ notes, count: 1 }));
  for (let n = sources.size; n < count; n++) {
    let choice;
    for (const bucket of buckets) if (bucket.count < bucket.notes.length && (!choice || bucket.notes.length / bucket.count > choice.notes.length / choice.count)) choice = bucket;
    choice.count++;
  }
  return buckets.flatMap(({ notes, count }) => {
    const groups = Array.from({ length: count }, () => []);
    notes.forEach((entry, i) => groups[i % count].push(entry));
    return groups.map(fresh);
  });
}
// Conservative occupancy: use the runtime's integrated floor, not the speed at hit.
// On non-monotone or transformed paths reserve the entire visible-time window.
function smartPlan(chart, ordered, o, tempo, scene) {
  const lines = chart.judgeLineList, bound = o.mode === 'bound';
  const selected = new Set(ordered.map(e=>`${e.lineIndex}:${e.index}`));
  const monotone = new Map();
  function interval(note, src, dest, binding=false) {
    const factor = lines[src].bpmfactor ?? 1, target = lines[dest], runtime = scene.lines[dest];
    const hit = tempo.seconds(note.startTime,factor), end = note.type===2 ? Math.max(hit,tempo.seconds(note.endTime,factor)) : hit;
    let start = Math.min(hit, Math.max(-Number(chart.META?.offset??0)/1000,hit-Math.max(0,note.visibleTime??999999)));
    if (binding) start = Math.min(start,tempo.seconds(Math.max(0,beatValue(note.startTime)-o.leadBeats),factor));
    if (!monotone.has(dest)) {
      const safe=(target.eventLayers??[]).every(l=>(l?.speedEvents??[]).every(e=>e.start>=0&&e.end>=0&&!e.customEasing&&!e.bezier&&(e.easingType??1)===1)
        && ['moveXEvents','moveYEvents','rotateEvents'].every(k=>(l?.[k]??[]).every(e=>!e.trajectory&&!e.customEasing&&e.start===0&&e.end===0)));
      monotone.set(dest,safe && (target.father??-1)<0 && (target.yControl??[]).every(c=>c.y===1) && (target.extended?.inclineEvents??[]).every(e=>!e.start&&!e.end));
    }
    const speed = Math.abs(note.speed??1);
    if (monotone.get(dest) && speed>0 && !note.speedCurve) {
      const limit = (540+Math.max(160,160*Math.abs(note.size??1)))/speed + Math.abs(note.yOffset??0);
      const floor = runtime.floor(hit);
      if (floor-runtime.floor(start)>limit) {
        let a=start,b=hit;
        for(let i=0;i<42;i++){const mid=(a+b)/2;if(floor-runtime.floor(mid)>limit)a=mid;else b=mid;}
        start=a;
      }
    }
    if(binding) start=Math.min(start,tempo.seconds(Math.max(0,beatValue(note.startTime)-o.leadBeats),factor));
    return {start,hit,end,src,hold:note.type===2};
  }
  const conflict=(a,b)=>a.start<=b.end+1e-8 && b.start<=a.end+1e-8;
  const reservations=new Map(), plan=[], parents=new Map();
  const noteOf=e=>lines[e.lineIndex].notes[e.index];
  const windowOf=(e,d=e.lineIndex)=>interval(noteOf(e),e.lineIndex,d,bound);
  const compatible=(slot,w)=>!slot.some(v=>conflict(v,w)||bound&&(v.src!==w.src||v.hold||w.hold));
  const reserve=(e,target,w)=>{
    const slot=reservations.get(target)??[];
    if(!compatible(slot,w))throw Error(`第 ${beatValue(noteOf(e).startTime)} 拍目标冲突：音符占用区间重叠或绑线不兼容，请增加目标线`);
    slot.push(w);reservations.set(target,slot);plan.push({group:[e],target});
  };
  const byStart=ordered.map(e=>({e,w:windowOf(e)})).sort((a,b)=>a.w.start-b.w.start||a.w.hit-b.w.hit);
  if(o.destination==='new'){
    const count=o.newLineCount??ordered.length;
    if(!Number.isInteger(count)||count<1||count>ordered.length)throw Error('新线数量无效');
    const pools=new Map();let peak;
    for(const {e,w} of byStart){
      if(!pools.has(w.src))pools.set(w.src,[]);
      const pool=pools.get(w.src);let target=pool.find(t=>compatible(reservations.get(t),w));
      if(!target){target=Symbol();pool.push(target);if(reservations.size===count)peak=e;}
      reserve(e,target,w);
    }
    if(reservations.size>count)throw Error(`第 ${beatValue(noteOf(peak).startTime)} 拍目标线不足：安全分配需要 ${reservations.size} 条，当前 ${count} 条（双押、入窗重叠及 Hold 占用不能共线）`);
    let extra=count-reservations.size;
    for(const item of plan){if(!extra)break;const slot=reservations.get(item.target);if(slot.length>1){slot.pop();item.target=Symbol();extra--;}}
  } else {
    const fixed=o.destination==='mixed'?new Map(o.originalEntries.map((e,i)=>[e,o.targets[i]])):null;
    if(fixed&&o.targets.length!==ordered.length)throw Error('混合拆线须为每个音符指定目标');
    if(!fixed&&!o.targets.length)throw Error('请至少选择一条已有目标线');
    for(const d of new Set(o.targets))if(Number.isInteger(d)&&lines[d]){
      reservations.set(d,(lines[d].notes??[]).flatMap((n,i)=>selected.has(`${d}:${i}`)?[]:[interval(n,d,d)]));
    }else if(!fixed||!(d===null||d==='new'||typeof d==='string'&&/^new:\d+$/.test(d)))throw Error('目标线无效');
    for(const {e,w} of byStart){
      const raw=fixed?.get(e);let choice;
      for(const t of fixed?[raw===null||raw==='new'?Symbol():raw]:o.targets){
        if(typeof t==='string'){if(parents.has(t)&&parents.get(t)!==w.src)throw Error('不同来源不能共享新线');parents.set(t,w.src);}
        const actual=Number.isInteger(t)&&!bound?windowOf(e,t):w;
        if(compatible(reservations.get(t)??[],actual)){choice={t,actual};break;}
      }
      if(!choice)throw Error(`第 ${beatValue(noteOf(e).startTime)} 拍没有可复用目标线：请检查双押、入窗重叠、Hold 占用或父线，增加或更换目标线`);
      reserve(e,choice.t,choice.actual);
    }
  }
  const rank=new Map(ordered.map((entry,i)=>[entry,i]));
  return plan.sort((a,b)=>rank.get(a.group[0])-rank.get(b.group[0]));
}
function bind(sourceChart, sourceIndex, noteIndex, destination, tempo, lead, duration, o, scene) {
  const reverseHold = o.reverseHold;
  const source = sourceChart.judgeLineList[sourceIndex], note = source.notes[noteIndex];
  const factor = source.bpmfactor ?? 1, endBeat = tempo.beat(Math.max(0,duration - Number(sourceChart.META?.offset??0)/1000), factor);
  const hit = beatValue(note.startTime), from = Math.max(0, Math.min(endBeat, hit - lead)), until = Math.max(from, Math.min(endBeat, hit));
  if (!scene) { scene = new SceneRuntime(); scene.compile(sourceChart, tempo); }
  const runtime = scene.lines[sourceIndex], entry = runtime.notes[noteIndex];
  const side = Number(note.above ?? 1) === 1 ? 1 : -1;
  const offsetY = (note.yOffset ?? 0) * (note.speed ?? 1) * side;
  const endpoint = beat => {
    const seconds = tempo.seconds(beat, factor), state = runtime.state(seconds);
    const point = runtime.noteState(entry, state, seconds);
    return { x: point.x - (note.type === 2 ? note.positionX : 0), y: point.y - (note.type === 2 ? offsetY : 0) };
  };
  const first = endpoint(from), last = endpoint(until);
  destination.father = sourceIndex;
  destination.rotateWithFather = true;
  destination.bpmfactor = factor;
  destination.eventLayers = [emptyLayer(endBeat)];
  const layer = destination.eventLayers[0];
  if (note.type === 2) installSpeeds(destination, source, tempo, hit);
  let segments;
  if (o.speedFit && until > from) {
    let cuts = trajectoryCuts(source, sourceChart, tempo, from, until);
    cuts = controlCuts(runtime, entry, tempo, factor, cuts, o);
    segments = fitTrajectory(endpoint, cuts, tempo, factor, o);
  } else segments = [{ a: from, b: until > from ? until : Math.max(from + 1, endBeat), first, last }];
  for (const [key, axis] of [['moveXEvents', 'x'], ['moveYEvents', 'y']]) {
    layer[key].push(event(first[axis], first[axis], 0, from));
    for (const s of segments) layer[key].push(event(s.first[axis], s.last[axis], s.a, s.b));
  }
  for (const key of ['posControl', 'yControl']) delete destination[key];
  destination.extended = { ...destination.extended, inclineEvents: [baseline(endBeat)] };
  clampEvents(destination.extended, tempo, factor, endBeat);
  const moved = clone(note);
  if (note.type !== 2) { moved.speed = 0; moved.positionX = 0; }
  if (reverseHold && note.type === 2) {
    const finish = beatValue(note.endTime), speed = note.speed ?? 1;
    const startFloor = runtime.floor(tempo.seconds(hit, factor));
    const endFloor = runtime.floor(tempo.seconds(finish, factor));
    const correction = beat => ((endFloor - (beat <= hit ? startFloor : runtime.floor(tempo.seconds(Math.min(beat, finish), factor)))) * speed * side + 2 * offsetY);
    const layer = emptyLayer(endBeat), moves = [event(correction(hit), correction(hit), 0, hit)];
    const cuts = trajectoryCuts(source, sourceChart, tempo, hit, finish);
    const fitted = fitTrajectory(b => ({ x: 0, y: correction(b) }), cuts, tempo, factor, o, 'Hold 倒置');
    for (const s of fitted) moves.push(fitEvent(s.first.y, s.last.y, s.a, s.b));
    layer.moveYEvents = moves;
    destination.eventLayers.push(layer);
    moved.speed = -speed;
    destination.isCover = 0;
  }
  return moved;
}
export function splitNotes(chart, entries, options = {}) {
  const o = { group: 'together', destination: 'new', targets: [], mode: 'normal', leadBeats: 4, reverseHold: false, ...FIT_DEFAULTS, ...options };
  check(chart, entries, o);
  const tempo = new TempoMap(chart.BPMList);
  if (o.allocation==='smart' && o.group==='individual' && o.destination==='new' && o.newLineCount===entries.length) o.allocation='exclusive';
  const smart = o.allocation === 'smart' && o.group === 'individual';
  const ordered = orderEntries(chart, entries, tempo);
  const scene = smart || o.mode === 'bound' ? new SceneRuntime() : null;
  scene?.compile(chart,tempo);
  const groups = smart ? smartPlan(chart,ordered,{...o,originalEntries:entries},tempo,scene) : planTargets(chart, entries, ordered, o);
  const targets = groups.map(({ target }) => target).filter(Number.isInteger);
  preflightTargets(chart, entries, o, smart ? [...new Set(targets)] : targets);
  const boundUses=new Map();
  if(smart && o.mode==='bound')for(const {target} of groups)boundUses.set(target,(boundUses.get(target)??0)+1);
  const output = clone(chart), duration = chartDuration(chart, tempo, o.durationSeconds);
  const created = [], destinations = [], additions = new Map(), newTargets = new Map();
  for (const { group, target } of groups) {
    const first = group[0], source = chart.judgeLineList[first.lineIndex];
    const isNew = !Number.isInteger(target);
    if (isNew && !newTargets.has(target)) {
      const index = output.judgeLineList.length;
      output.judgeLineList.push(hiddenChild(source, first.lineIndex, tempo, duration));
      newTargets.set(target, index);
      created.push(index);
    }
    const targetIndex = isNew ? newTargets.get(target) : target;
    const destination = output.judgeLineList[targetIndex];
    if(o.mode==='bound' && !isNew && !additions.has(targetIndex)) {
      // Match every new-child runtime property (cover, texture, controls, etc.).
      // Keep only the selected target's display identity; its content passed preflight.
      const name=destination.Name, group=destination.Group, identity=destination._rpeCollabId, inherited=hiddenChild(source,first.lineIndex,tempo,duration);
      for(const key of Object.keys(destination)) delete destination[key];
      Object.assign(destination,inherited,{Name:name});
      if(group!==undefined) destination.Group=group;
      if(identity!==undefined) destination._rpeCollabId=identity;
    }
    if (o.mode === 'bound') {
      const repeated = additions.has(targetIndex), working = repeated ? {extended:{}} : destination;
      const moved = bind(chart,first.lineIndex,first.index,working,tempo,o.leadBeats,duration,o,scene);
      if ((boundUses.get(target)??0)>1) {
        const hit=beatValue(moved.startTime), from=Math.max(0,hit-o.leadBeats), factor=source.bpmfactor??1;
        if (!(hit>from) || tempo.seconds(hit,factor)>duration-Number(chart.META?.offset??0)/1000) throw Error('绑线复用需要有效的提前下落区间');
        // A stationary bound note must not appear on a previous note's motion.
        moved.visibleTime=Math.min(moved.visibleTime??999999,tempo.seconds(hit,factor)-tempo.seconds(from,factor));
        if(repeated)for(const key of ['moveXEvents','moveYEvents']){
          const track=destination.eventLayers[0][key], next=working.eventLayers[0][key].slice(2);
          if(!next.length||beatValue(track.at(-1).endTime)>=beatValue(next[0].startTime))throw Error('绑线位移冲突，请增加线数');
          track.push(...next);
        }
      }
      if(!repeated)additions.set(targetIndex,[]);
      additions.get(targetIndex).push(moved);
    }
    else {
      const moved = group.map(e => {
        const sourceLine = chart.judgeLineList[e.lineIndex], note = clone(sourceLine.notes[e.index]);
        if ((sourceLine.bpmfactor ?? 1) !== (destination.bpmfactor ?? 1)) for (const key of ['startTime', 'endTime']) note[key] = time(tempo.beat(tempo.seconds(note[key], sourceLine.bpmfactor ?? 1), destination.bpmfactor ?? 1));
        return note;
      });
      additions.set(targetIndex, [...(additions.get(targetIndex) ?? []), ...moved]);
    }
    destinations.push(targetIndex);
  }
  for (const index of new Set(entries.map(e => e.lineIndex))) {
    const removed = new Set(entries.filter(e => e.lineIndex === index).map(e => e.index));
    output.judgeLineList[index].notes = output.judgeLineList[index].notes.filter((_, i) => !removed.has(i));
  }
  for (const [index, notes] of additions) output.judgeLineList[index].notes.push(...notes);
  const offset=Number(chart.META?.offset??0)/1000;
  const eventTargets=new Set([...created,...(o.mode==='bound'?destinations:[])]);
  for(const index of eventTargets){
    const line=output.judgeLineList[index],factor=line.bpmfactor??1;
    const first=tempo.beat(-offset,factor),last=tempo.beat(Math.max(-offset,duration-offset),factor);
    const visit=value=>{
      if(!value||typeof value!=='object'||preservedSpeeds.has(value))return;
      if(Array.isArray(value.startTime)&&Array.isArray(value.endTime)){
        const a=beatValue(value.startTime),b=beatValue(value.endTime),left=Math.max(first,Math.min(last,a)),right=Math.max(left,Math.min(last,b));
        if(a!==left||b!==right){const track=new EventTrack([value],tempo,factor);const start=track.value(tempo.seconds(left,factor)),end=track.value(tempo.seconds(right,factor));Object.assign(value,event(start,end,left,right));delete value.trajectory;}
      }
      for(const child of Object.values(value))if(child&&typeof child==='object')visit(child);
    };
    for(const [li,layer] of (line.eventLayers??[]).entries())if(layer)for(const key of eventTypes){
      const events=layer[key]??[];
      if (key==='speedEvents' && o.mode==='normal') continue;
      if(li===0&&key==='speedEvents'){
        for(const ev of events)if(!(beatValue(ev.startTime)===0&&beatValue(ev.endTime)===1))visit(ev);
        layer[key]=events.filter(ev=>beatValue(ev.endTime)>beatValue(ev.startTime)).sort(sort);
        if(!layer[key].length)layer[key]=[baseline()];
      }else visit(events);
      if(o.mode==='bound'){
        const generated=events.filter(ev=>!generatedBaselines.has(ev));
        if(generated.length){
          const start=Math.min(...generated.map(ev=>beatValue(ev.startTime)));
          layer[key]=events.filter(ev=>{
            if(!generatedBaselines.has(ev))return beatValue(ev.endTime)>beatValue(ev.startTime)||preservedSpeeds.has(ev);
            if(start<=beatValue(ev.startTime))return false;
            if(beatValue(ev.endTime)>start)ev.endTime=time(start);
            return beatValue(ev.endTime)>beatValue(ev.startTime);
          });
        }
      }
    }
    visit(line.extended);
    if(o.mode==='bound')line.extended.inclineEvents=[baseline()];
  }
  if(o.mode==='bound') for(const index of eventTargets) checkGenerated(output.judgeLineList[index],index,e=>preservedSpeeds.has(e));
  for (const index of new Set([...entries.map(e => e.lineIndex), ...destinations])) {
    const line = output.judgeLineList[index]; line.notes.sort(sort); line.numOfNotes = line.notes.length;
  }
  return { chart: output, created, destinations };
}
