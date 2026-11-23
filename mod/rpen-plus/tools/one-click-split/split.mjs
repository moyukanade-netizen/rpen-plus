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
  installSpeeds(child, source, tempo);
  for (const [key, events] of Object.entries(child.extended ?? {})) {
    if (Array.isArray(events)) child.extended[key] = events.map(clone).filter(item => Array.isArray(item?.startTime) && Array.isArray(item?.endTime)).map(item => { clampEvents(item, tempo, source.bpmfactor ?? 1, endBeat); return item; });
  }
  return child;
}
function check(chart, entries, o) {
  if (!chart || !Array.isArray(chart.judgeLineList) || !Array.isArray(entries) || !entries.length) throw Error("请至少选择一个音符");
  if (!['together', 'individual'].includes(o.group) || !['new', 'existing'].includes(o.destination) || !['normal', 'bound'].includes(o.mode)) throw Error("拆线选项无效");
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
  if (o.destination === 'existing') {
    if (o.targets.length !== (o.group === 'together' ? 1 : entries.length)) throw Error("所选目标线数量与拆分音符数不匹配");
    if (o.targets.some(index => !Number.isInteger(index) || !chart.judgeLineList[index])) throw Error("所选目标判定线无效");
  }
  if (o.mode === 'bound' && entries.length > 1 && o.group !== 'individual') throw Error('多选音符使用绑线拆时，请选择所有音符单独拆线');
}
function bind(sourceChart, sourceIndex, noteIndex, destination, tempo, lead, duration, o) {
  const reverseHold = o.reverseHold;
  const source = sourceChart.judgeLineList[sourceIndex], note = source.notes[noteIndex];
  const factor = source.bpmfactor ?? 1, endBeat = tempo.beat(duration, factor);
  const hit = beatValue(note.startTime), from = Math.max(0, Math.min(endBeat, hit - lead)), until = Math.max(from, Math.min(endBeat, hit));
  const scene = new SceneRuntime(); scene.compile(sourceChart, tempo);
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
  preflightTargets(chart, entries, o);
  const tempo = new TempoMap(chart.BPMList), output = clone(chart);
  const duration = chartDuration(chart, tempo, o.durationSeconds);
  const ordered = [...entries].sort((a, b) => tempo.seconds(chart.judgeLineList[a.lineIndex].notes[a.index].startTime, chart.judgeLineList[a.lineIndex].bpmfactor ?? 1) - tempo.seconds(chart.judgeLineList[b.lineIndex].notes[b.index].startTime, chart.judgeLineList[b.lineIndex].bpmfactor ?? 1));
  const groups = o.group === 'individual' ? ordered.map(e => [e]) : o.destination === 'new' ? [...new Set(ordered.map(e => e.lineIndex))].map(index => ordered.filter(e => e.lineIndex === index)) : [ordered];
  const created = [], destinations = [], additions = new Map();
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i], first = group[0], source = chart.judgeLineList[first.lineIndex];
    const targetIndex = o.destination === 'new' ? output.judgeLineList.length : o.targets[i];
    if (o.mode === 'bound' && o.destination === 'existing') {
      let ancestor = first.lineIndex; const visited = new Set();
      while (ancestor >= 0 && chart.judgeLineList[ancestor]) {
        if (ancestor === targetIndex || visited.has(ancestor)) throw Error("绑定该目标线会形成父线循环");
        visited.add(ancestor); ancestor = Number(chart.judgeLineList[ancestor].father ?? -1);
      }
    }
    if (o.destination === 'new') { output.judgeLineList.push(hiddenChild(source, first.lineIndex, tempo, duration)); created.push(targetIndex); }
    const destination = output.judgeLineList[targetIndex];
    if(o.mode==='bound' && o.destination==='existing') {
      // Match every new-child runtime property (cover, texture, controls, etc.).
      // Keep only the selected target's display identity; its content passed preflight.
      const name=destination.Name, group=destination.Group, identity=destination._rpeCollabId, inherited=hiddenChild(source,first.lineIndex,tempo,duration);
      for(const key of Object.keys(destination)) delete destination[key];
      Object.assign(destination,inherited,{Name:name});
      if(group!==undefined) destination.Group=group;
      if(identity!==undefined) destination._rpeCollabId=identity;
    }
    if (o.mode === 'bound') additions.set(targetIndex, [bind(chart, first.lineIndex, first.index, destination, tempo, o.leadBeats, duration, o)]);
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
