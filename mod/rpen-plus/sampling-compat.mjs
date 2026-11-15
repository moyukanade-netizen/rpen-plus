import { localPreferences } from '@rpen/platform/local-preferences.mjs';
import { normalizeSampling, unwrapAngle, snapSampleAngle } from './sampling-grid.mjs';
import { eventListAt } from '@rpen/application/event-commands.mjs';
export function samplingPreferences() {
  try {
    const value = JSON.parse(localPreferences.getItem('rpen-sampling-v1') || '{}');
    return normalizeSampling(value && typeof value === 'object' ? value : {});
  } catch { return normalizeSampling(); }
}
export function samplingContext(sampler) {
  const context = sampler.context;
  return typeof context === 'function' ? context.call(sampler) : context ?? sampler.getContext?.();
}
export function samplingState(sampler, scale) {
  const scene = sampler.scene, index = sampler.mode.lineIndex;
  if (typeof scene?.sampler === 'function') return scene.sampler(sampler.seconds, scale)(index);
  if (typeof scene?.sample === 'function') return scene.sample(sampler.seconds, scale)?.[index];
  throw Error('当前编辑器缺少取样场景状态，无法计算旋转取样');
}
export function applySamplingRotation(sampler, point, scale, { free = false, origin = 0 } = {}) {
  if (typeof sampler.snapTargets?.get === 'function') {
    sampler.applyPoint(point, true, free);
    return;
  }
  const mode = sampler.mode;
  const value = eventListAt({ chart: sampler.draftChart, eventLayer: mode.layer }, mode.lineIndex, mode.type)?.[mode.index]?.[mode.field];
  const current = sampler.handle(sampler.draftChart);
  const state = samplingState(sampler, scale);
  const angleAt = handle => {
    const dx = handle.x - state.x, dy = handle.y + state.y;
    if (Math.hypot(dx, dy) < 1e-8) throw Error('旋转取样参考方向无效');
    return Math.atan2(-dx, dy) * 180 / Math.PI;
  };
  const angle = unwrapAngle(angleAt(current), state.rotation);
  let response;
  try {
    response = unwrapAngle(angleAt(sampler.handle(sampler.eventChart(value + 1))), angle) - angle;
  } finally { sampler.handle(sampler.draftChart); }
  if (!Number.isFinite(response) || Math.abs(response) < 1e-8) throw Error('当前旋转事件无法换算取样角度');
  const desired = unwrapAngle(angleAt(point), angle);
  const snapped = snapSampleAngle(desired, { settings: samplingPreferences(), previous: sampler.angleSnap, free, origin });
  const next = value + (snapped.angle - angle) / response;
  if (!Number.isFinite(next)) throw Error('旋转取样角度无效');
  sampler.angleSnap = snapped;
  sampler.draftChart = sampler.eventChart(Math.round(next * 10000) / 10000);
  sampler.invalidate();
}
export function beginSampling(sampler, target, session) {
  const result = sampler.begin(target);
  if (result === false || !sampler.mode) return false;
  const mode = sampler.mode;
  if (mode.base === undefined) mode.base = session.chart;
  if (mode.owner === undefined) mode.owner = session;
  if (mode.layer === undefined) mode.layer = session.eventLayer;
  return true;
}
