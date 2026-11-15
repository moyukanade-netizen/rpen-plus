import { beatFromFraction, fraction } from './edit-core.mjs';
import { fromNumber } from '@rpen/core/beat.mjs';
const precisionError = () => new Error('网格拍数超出可保存的精度范围');
const value = beat => beat[0] + beat[1] / beat[2];
function exactTick(timeline, vertical, side, session, lineIndex) {
  const division = timeline.division;
  if (!Number.isSafeInteger(division) || division <= 0) throw precisionError();
  const factor = session.chart.judgeLineList[lineIndex]?.bpmfactor ?? 1;
  const seconds = timeline.noteView?.flow
    ? timeline.noteView.timeAt(vertical, side)
    : session.multiLineActive && typeof timeline.baseline === 'function'
      ? timeline.tempo.seconds(timeline.origin, factor) + (timeline.baseline() - vertical) / timeline.scale
      : timeline.timeAt(vertical, side);
  const beat = Math.max(0, timeline.tempo.beat(seconds, factor));
  const lower = Math.floor(beat * division);
  if (!Number.isFinite(seconds) || !Number.isSafeInteger(lower) || !Number.isSafeInteger(lower + 1)) throw precisionError();
  const a = timeline.tempo.seconds(lower / division, factor);
  const b = timeline.tempo.seconds((lower + 1) / division, factor);
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw precisionError();
  const tick = Math.abs(a - seconds) <= Math.abs(b - seconds) ? lower : lower + 1;
  return beatFromFraction(fraction(beatFromFraction([BigInt(tick), BigInt(division)])));
}
function temporaryMethod(target, key, replacement) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value: replacement });
  return () => {
    if (target[key] !== replacement) return;
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else delete target[key];
  };
}
export function installExactGridPlacement(api, settings) {
  const timeline = api.editor?.timeline;
  if (typeof timeline?.addAtCursor !== 'function') return () => {};
  let pending = new WeakMap();
  const off = api.patch(timeline, 'addAtCursor', original => function(type, ...args) {
    if (!settings.get('grid-lines')) {
      pending = new WeakMap();
      return original.call(this, type, ...args);
    }
    if (!this.cursor) return original.call(this, type, ...args);
    const session = this.getSession();
    if (session.multiLineActive && !session.multiLineIndices.length) return original.call(this, type, ...args);
    if (typeof session.createNote !== 'function') return original.call(this, type, ...args);
    const prior = this.pendingHold;
    const side = this.noteView?.flow ? prior?.side ?? this.noteView.sideAt(this.cursor.y) : 1;
    const targetLine = (type === 2 ? prior?.lineIndex : undefined) ?? this.cursorLineIndex ?? session.lineIndex;
    const current = exactTick(this, this.cursor.y, side, session, targetLine);
    const saved = prior && pending.get(prior);
    let start = current, end = current;
    if (type === 2 && prior) {
      const head = saved?.session === session ? saved.beat : fromNumber(prior.beat);
      [start, end] = value(head) <= value(current) ? [head, current] : [current, head];
    }
    const create = session.createNote, restores = [];let constructed=false;
    try {
      if(this.noteView?.flow){const timeAt=this.timeAt,targetFactor=session.chart.judgeLineList[targetLine]?.bpmfactor??1,nativeFactor=this.factor;restores.push(temporaryMethod(this,'timeAt',function(...parameters){const seconds=timeAt.apply(this,parameters);return this.tempo.seconds(this.tempo.beat(seconds,targetFactor),nativeFactor);}));}
      restores.push(temporaryMethod(this, 'snappedBeat', function(vertical) {
        return value(vertical === this.cursor.y ? current : exactTick(this, vertical, side, session, targetLine));
      }));
      restores.push(temporaryMethod(session, 'createNote', function(...parameters) {
        const note = create.apply(this, parameters);
        if (this !== session || !start || constructed || parameters[0]!==type) return note;
        constructed=true;
        return { ...note, startTime: [...start], endTime: [...end] };
      }));
      const result = original.call(this, type, ...args);
      if (type === 2 && !prior && this.pendingHold) pending.set(this.pendingHold, { session, beat: current });
      if (prior && this.pendingHold !== prior) pending.delete(prior);
      return result;
    } finally {
      for (const restore of restores.reverse()) restore();
    }
  });
  return () => { pending = new WeakMap(); off(); };
}
