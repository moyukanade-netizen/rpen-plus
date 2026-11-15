import{shaderLine}from'@rpen/core/shader-events.mjs';
import { fraction, addFraction, beatFromFraction } from './edit-core.mjs';
const reduce = (n, d) => {
  if (d <= 0n) throw Error('拍数分母必须大于 0');
  let a = n < 0n ? -n : n, b = d;
  while (b) [a, b] = [b, a % b];
  return [n / (a || 1n), d / (a || 1n)];
};
const compare = (a, b) => { const n = a[0] * b[1] - b[0] * a[1]; return n < 0n ? -1 : n > 0n ? 1 : 0; };
export function parseSignedBeat(text) {
  const value = String(text).trim();
  let m = /^([+-]?\d+)\s*:\s*(\d+)\s*\/\s*(\d+)$/.exec(value);
  if (m) return reduce(BigInt(m[1]) * BigInt(m[3]) + BigInt(m[2]), BigInt(m[3]));
  m = /^([+-]?\d+)\s*\/\s*(\d+)$/.exec(value);
  if (m) return reduce(BigInt(m[1]), BigInt(m[2]));
  m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!m) throw Error('拍数须为整数、分数、小数或 整数:分子/分母');
  const decimals = m[3] || '', d = 10n ** BigInt(decimals.length);
  return reduce((m[1] === '-' ? -1n : 1n) * BigInt(m[2] + decimals), d);
}
const valueFraction = value => Array.isArray(value) ? fraction(value) : parseSignedBeat(value);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const timeFields = item => own(item, 'startTime') ? ['startTime', 'endTime'] : ['start', 'end'];
const timed = item => item && typeof item === 'object' && !Array.isArray(item) && (own(item, 'startTime') || own(item, 'start')) && (own(item, 'endTime') || own(item, 'end'));
export function collectShiftObjects(chart) {
  const result = [], lines = chart.judgeLineList ?? [];
  const push = (item, path, kind, lineIndex, type, layer, index) => result.push({ key: JSON.stringify(path), kind, lineIndex, type, layer, index, item, path });
  const walk = (value, path, lineIndex, layer, active = new Set()) => {
    if (!value || typeof value !== 'object' || active.has(value)) return;
    active.add(value);
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (timed(item)) push(item, [...path, index], 'event', lineIndex, path.at(-1), layer, index);
        else walk(item, [...path, index], lineIndex, layer, active);
      });
    } else for (const [key, child] of Object.entries(value)) walk(child, [...path, key], lineIndex, layer, active);
    active.delete(value);
  };
  lines.forEach((line, lineIndex) => {
    const base = ['judgeLineList', lineIndex];
    (line.notes ?? []).forEach((item, index) => push(item, [...base, 'notes', index], 'note', lineIndex, item.type, null, index));
    (line.eventLayers ?? []).forEach((layer, index) => walk(layer, [...base, 'eventLayers', index], lineIndex, index));
    if(line.extended)walk(line.extended,[...base,'extended'],lineIndex,'extended');
  });
  for (const path of [['effects'], ['shaderEvents'], ['META', 'effects']]) {
    const array = path.reduce((value, key) => value?.[key], chart);
    if (Array.isArray(array)) array.forEach((item, index) => {
      if (timed(item)) push(item, [...path, index], 'event', shaderLine(item,chart), 'paintEvents', 'shader', index);
    });
  }
  return result;
}
export function selectShiftObjects(all, { lineIndices, from, to, noteTypes, eventTypes, layers, exactKeys } = {}) {
  const lower = from == null || from === '' ? null : valueFraction(from), upper = to == null || to === '' ? null : valueFraction(to);
  if (lower && upper && compare(lower, upper) > 0) throw Error('范围起点不能大于终点');
  const includes = (values, value) => values == null || new Set(values).has(value);
  return all.filter(entry => {
    if (!includes(lineIndices, entry.lineIndex) || !includes(exactKeys, entry.key)) return false;
    if (entry.kind === 'note' ? !includes(noteTypes, entry.type) : !includes(eventTypes, entry.type) || !includes(layers, entry.layer)) return false;
    const start = valueFraction(entry.item[timeFields(entry.item)[0]]);
    return (!lower || compare(start, lower) >= 0) && (!upper || compare(start, upper) <= 0);
  });
}
function replaceAt(value, path, replacement, depth = 0) {
  if (depth === path.length) return replacement;
  const key = path[depth], next = Array.isArray(value) ? value.slice() : { ...value };
  Object.defineProperty(next, key, { value: replaceAt(value[key], path, replacement, depth + 1), writable: true, enumerable: true, configurable: true });
  return next;
}
export function shiftObjects(chart, descriptors, deltaText) {
  const delta = parseSignedBeat(deltaText), all = new Map(collectShiftObjects(chart).map(entry => [entry.key, entry])), chosen = new Map();
  for (const descriptor of descriptors) {
    const key = typeof descriptor === 'string' ? descriptor : descriptor?.key, entry = all.get(key);
    if (!entry || (typeof descriptor !== 'string' && (descriptor.item !== entry.item || ['kind', 'lineIndex', 'type', 'layer', 'index'].some(field => descriptor[field] !== entry[field]) || (descriptor.path && JSON.stringify(descriptor.path) !== key)))) throw Error('选区已变化，请重新选择');
    chosen.set(key, entry);
  }
  if (delta[0] === 0n || !chosen.size) return { chart, moved: 0, notes: 0, events: 0 };
  const arrays = new Map(); let notes = 0, events = 0;
  for (const entry of chosen.values()) {
    const fields = timeFields(entry.item), replacement = { ...entry.item };
    for (const field of fields) {
      if (!own(entry.item, field)) continue;
      const shifted = addFraction(valueFraction(entry.item[field]), delta);
      if (shifted[0] < 0n) throw Error(`线 ${entry.lineIndex} · ${entry.kind==='note'?'音符类型 '+entry.type:'事件 '+entry.type+' 层 '+entry.layer} · #${entry.index} 位移后拍数小于0，未提交`);
      replacement[field] = beatFromFraction(shifted);
    }
    if(entry.type==='paintEvents'&&entry.item.vars&&typeof entry.item.vars==='object'){replacement.vars=Object.fromEntries(Object.entries(entry.item.vars).map(([key,value])=>[key,Array.isArray(value)?value.map(parameter=>{if(!parameter||typeof parameter!=='object'||!own(parameter,'startTime'))return parameter;const next={...parameter};for(const field of ['startTime','endTime'])if(own(parameter,field)){const shifted=addFraction(valueFraction(parameter[field]),delta);if(shifted[0]<0n)throw Error(`线 ${entry.lineIndex} Shader参数 ${key} 位移后拍数小于0，未提交`);next[field]=beatFromFraction(shifted);}return next;}):value]));}
    const path = entry.path.slice(0, -1), key = JSON.stringify(path);
    if (!arrays.has(key)) arrays.set(key, { path, changes: new Map() });
    arrays.get(key).changes.set(entry.index, replacement);
    if (entry.kind === 'note') notes++; else events++;
  }
  let next = chart;
  for (const { path, changes } of arrays.values()) {
    const array = path.reduce((value, key) => value[key], next);
    const ordered = array.map((item, index) => ({ item: changes.get(index) ?? item, index }));
    const start = item => valueFraction(item[timeFields(item)[0]]);
    const slots = ordered.filter(entry => timed(entry.item) || (entry.item && own(entry.item, 'startTime')));
    slots.sort((a, b) => compare(start(a.item), start(b.item)) || a.index - b.index);
    let at = 0;
    const sorted = ordered.map(entry => timed(entry.item) || (entry.item && own(entry.item, 'startTime')) ? slots[at++].item : entry.item);
    next = replaceAt(next, path, sorted);
  }
  return { chart: next, moved: notes + events, notes, events };
}
