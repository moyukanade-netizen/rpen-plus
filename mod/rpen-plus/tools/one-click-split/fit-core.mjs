import { beatValue, fromNumber } from '@rpen/core/beat.mjs';

export const FIT_DEFAULTS = { speedFit: true, fitPrecision: .01, fitDensity: 256, fitSubdivisions: 2 };
const MAX_EVENTS = 20000, MAX_SAMPLES = 1000000;
export function validateFit(o) {
  if (typeof o.speedFit !== 'boolean') throw Error('速度拟合开关无效');
  for (const [key, min, max, integer] of [['fitPrecision', .0001, 10, false], ['fitDensity', 16, 4096, true], ['fitSubdivisions', 2, 8, true]]) {
    if (!Number.isFinite(o[key]) || o[key] < min || o[key] > max || integer && !Number.isInteger(o[key])) throw Error(`${key} 必须为 ${min} 至 ${max} 的${integer ? '整数' : '有限数值'}`);
  }
  if (o.fitSubdivisions > o.fitDensity) throw Error('拟合细分数不能超过拟合密度');
}
export const fitEvent = (start, end, a, b) => ({ startTime: fromNumber(a, 1000000000), endTime: fromNumber(b, 1000000000), start, end, easingType: 1, easingLeft: 0, easingRight: 1, bezier: 0, bezierPoints: [0, 0, 1, 1], linkgroup: 0 });

// Preserve the original integration intervals as well as every easing/custom field.
// Reparameterizing a nonlinear speed event changes the host's 20-step quadrature.
export function speedLayers(source, tempo, hit = null) {
  const factor = source.bpmfactor ?? 1, layers = [];
  const count = (source.eventLayers ?? []).reduce((n, layer) => n + (layer?.speedEvents?.length ?? 0), 0);
  if (count * (hit === null ? 1 : 2) > MAX_EVENTS) throw Error('原速度事件超过拆线事件预算，请简化速度层');
  for (const layer of source.eventLayers ?? []) {
    const events = structuredClone(layer?.speedEvents ?? []);
    for (const e of events) if (!Number.isFinite(e.start) || !Number.isFinite(e.end)) throw Error('原速度事件包含非有限数值（NaN/Infinity）');
    layers.push({ speedEvents: events });
    if (hit === null) continue;
    const before = events.filter(e => beatValue(e.startTime) < hit).map(e => {
      const negative = { ...structuredClone(e), start: -e.start, end: -e.end };
      if (negative.customEasing && 'sourceStart' in negative.customEasing) {
        const custom = negative.customEasing;
        if (!Number.isFinite(custom.sourceStart) || !Number.isFinite(custom.sourceEnd)) throw Error('自定义速度缓动端点必须为有限数值');
        custom.sourceStart = -custom.sourceStart; custom.sourceEnd = -custom.sourceEnd;
      }
      return negative;
    });
    const first = [...events].sort((a, b) => beatValue(a.startTime) - beatValue(b.startTime))[0];
    if (!before.length && first && hit > 0) before.push(fitEvent(-first.start, -first.start, 0, hit));
    // A later zero event overrides the original tail without changing its easing.
    before.push(fitEvent(0, 0, hit, Math.max(hit + 1, tempo.beat(tempo.seconds(hit, factor) + 1, factor))));
    layers.push({ speedEvents: before });
  }
  return layers;
}

export function trajectoryCuts(source, chart, tempo, from, until) {
  const factor = source.bpmfactor ?? 1, cuts = [from, until];
  for (const layer of source.eventLayers ?? []) for (const events of Object.values(layer ?? {})) if (Array.isArray(events)) for (const e of events) {
    if (e?.startTime) cuts.push(beatValue(e.startTime));
    if (e?.endTime) cuts.push(beatValue(e.endTime));
  }
  for (const events of Object.values(source.extended ?? {})) if (Array.isArray(events)) for (const e of events) {
    if (e?.startTime) cuts.push(beatValue(e.startTime));
    if (e?.endTime) cuts.push(beatValue(e.endTime));
  }
  for (const p of tempo.points) cuts.push(p.beat, tempo.beat(p.seconds, factor));
  return [...new Set(cuts.filter(b => Number.isFinite(b) && b >= from && b <= until))].sort((a, b) => a - b);
}

// Error is checked against real runtime samples, in chart coordinate units.
// This is a sampled numerical tolerance, not a proof for arbitrary user curves.
export function fitTrajectory(sample, cuts, tempo, factor, o, label = '速度拟合') {
  const result = [], cache = new Map(); let evaluations = 0;
  const get = b => {
    if (!cache.has(b)) {
      if (++evaluations > MAX_SAMPLES) throw Error(`${label}采样预算不足，请缩短范围或降低密度`);
      const value = sample(b);
      if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) throw Error(`${label}遇到非有限坐标（NaN/Infinity），请检查速度与控件`);
      cache.set(b, value);
    }
    return cache.get(b);
  };
  const append = (a, b, depth = 0) => {
    const va = get(a), vb = get(b), sa = tempo.seconds(a, factor), sb = tempo.seconds(b, factor);
    let error = 0;
    for (let i = 1; i < 8; i++) {
      const beat = a + (b - a) * i / 8, v = get(beat), t = (tempo.seconds(beat, factor) - sa) / (sb - sa);
      error = Math.max(error, Math.hypot(v.x - va.x - (vb.x - va.x) * t, v.y - va.y - (vb.y - va.y) * t));
    }
    if (error > o.fitPrecision / 2) {
      if ((b - a) / o.fitSubdivisions < 1 / o.fitDensity - 1e-12 || depth >= 32) throw Error(`${label}误差 ${error.toPrecision(4)} 超出精度 ${o.fitPrecision}；fitDensity=${o.fitDensity} 密度不足，请提高密度或放宽精度`);
      for (let i = 0; i < o.fitSubdivisions; i++) append(a + (b - a) * i / o.fitSubdivisions, a + (b - a) * (i + 1) / o.fitSubdivisions, depth + 1);
      return;
    }
    if (result.length >= MAX_EVENTS) throw Error(`${label}事件超过 ${MAX_EVENTS}，请缩短范围或放宽精度`);
    result.push({ a, b, first: va, last: vb });
  };
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i];
    const count = Math.max(1, Math.ceil((b - a) * 2));
    if (count > MAX_EVENTS) throw Error(`${label}范围超过事件预算，请缩短范围`);
    for (let j = 0; j < count; j++) append(a + (b - a) * j / count, a + (b - a) * (j + 1) / count);
  }
  if (!result.length && cuts.length) get(cuts[0]);
  return result;
}

export function controlCuts(runtime, noteEntry, tempo, factor, cuts, o) {
  const points = [...(runtime.line.posControl ?? []), ...(runtime.line.yControl ?? [])].map(p => p.x).filter(Number.isFinite);
  if (!points.length) return cuts;
  const distance = b => noteEntry.startFloor - runtime.floor(tempo.seconds(b, factor)) + (noteEntry.note.yOffset ?? 0);
  const extra = [], start = cuts[0], end = cuts.at(-1), count = Math.ceil((end - start) * o.fitDensity);
  if (count > 250000) throw Error('控件边界采样预算不足，请缩短提前下落范围');
  let a = start, va = distance(a);
  for (let i = 1; i <= count; i++) {
    const b = start + (end - start) * i / count, vb = distance(b);
    for (const p of points) if ((va - p) * (vb - p) < 0) {
      let l = a, r = b, v = va;
      for (let k = 0; k < 40; k++) { const m = (l + r) / 2, vm = distance(m); if ((v - p) * (vm - p) <= 0) r = m; else { l = m; v = vm; } }
      extra.push((l + r) / 2);
    }
    a = b; va = vb;
  }
  return [...new Set([...cuts, ...extra])].sort((a, b) => a - b);
}
