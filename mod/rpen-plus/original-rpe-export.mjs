import { assertChart, serializeChart, stringifyPreservingNumbers } from '@rpen/core/chart.mjs';
import { chartExportStem, safeExportStem } from '@rpen/core/export-filename.mjs';
import { legacyChart, packageEntries } from '@rpen/platform/files.mjs';
import { writeZip } from '@rpen/platform/archive.mjs';
import { decodeLegacy, parseInfo } from '@rpen/platform/legacy-text.mjs';

// The sampled RPE layout has four basic editable slots, optionally followed by
// null slots. Existing explicit null slots must not be shifted or replaced.
const RPE_BASIC_SLOTS = 4;
const ADDITIVE_TRACKS = ['moveXEvents', 'moveYEvents', 'rotateEvents', 'alphaEvents'];
const CONTROLS = { alpha: 1, pos: 1, size: 1, skew: 0, y: 1 };
const encode = new TextEncoder();
const neutralEvent = () => ({ startTime: [0, 0, 1], endTime: [1, 0, 1], start: 0, end: 0,
  easingType: 1, easingLeft: 0, easingRight: 1, bezier: 0, bezierPoints: [0, 0, 0, 0], linkgroup: 0 });
const controlDefault = (key, value) => [0, 9999999].map(x => ({ x, easing: 1, [key]: value }));

function normalizeRpeShape(chart) {
  for (const line of chart.judgeLineList ?? []) {
    for (const [key, value] of Object.entries(CONTROLS)) {
      const control = key + 'Control';
      if (line[control] == null || line[control].length === 0) line[control] = controlDefault(key, value);
    }
    if (line.notes?.length) {
      for (const note of line.notes) {
        note.judgeArea ??= 1;
        // `color` is a playback alias on the host. Do not mask a valid tint or
        // discard the alias, which may matter to a different editor.
        note.tint ??= note.color == null ? [255, 255, 255] : structuredClone(note.color);
      }
    } else if (line.notes == null || Array.isArray(line.notes)) delete line.notes;
    line.numOfNotes = line.notes?.length ?? 0;
    const layers = line.eventLayers ??= [];
    while (layers.length < RPE_BASIC_SLOTS) layers.push({});
    for (const layer of layers) {
      if (!layer) continue;
      for (const kind of ADDITIVE_TRACKS) {
        // Missing tracks have fallback zero in the host's additive playback.
        // Never pad a nonempty track: a new start can change its interpolation.
        if (layer[kind] == null || layer[kind].length === 0) layer[kind] = [neutralEvent()];
      }
    }
    line.extended ??= {};
    // Unlike scale or color (whose neutral values are not universally zero),
    // incline falls back to zero in both native line evaluators.
    if (line.extended.inclineEvents == null || line.extended.inclineEvents.length === 0) line.extended.inclineEvents = [neutralEvent()];
  }
}

function normalizePath(path) {
  const parts = [];
  for (const part of path.replaceAll('\\', '/').split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/').toLowerCase();
}

function sourceInfo(assets, chartName) {
  const matches = [];
  for (const [name, bytes] of assets) {
    const path = name.replaceAll('\\', '/');
    if (path.split('/').at(-1).toLowerCase() !== 'info.txt') continue;
    const text = decodeLegacy(bytes), fields = parseInfo(text);
    if (fields.Chart && normalizePath(path.slice(0, path.lastIndexOf('/') + 1) + fields.Chart) === normalizePath(chartName)) {
      if (path.toLowerCase() === 'info.txt') return text;
      matches.push(text);
    }
  }
  return matches.length === 1 ? matches[0] : '';
}

function rpeInfo(generated, prior) {
  // Keep host-generated reference paths and metadata authoritative. Preserve
  // recognized key/value lines the host does not synthesize, including Group,
  // Length, LastEditTime or custom properties, without inventing any of them.
  const keys = new Set(Object.keys(parseInfo(generated)).map(key => key.toLowerCase()));
  const passthrough = prior.split(/\r?\n/).filter(line => {
    const at = line.indexOf(':');
    return at > 0 && line.slice(0, at).trim() && !keys.has(line.slice(0, at).trim().toLowerCase());
  });
  return generated.trimEnd().split(/\r?\n/).concat(passthrough, '').join('\r\n');
}

function retainEditTime(chart, info) {
  // The host edit clock reads the maximum of these three legacy/current
  // representations. Keep it under the original RPE key in the chart.
  const fromInfo = parseInfo(info).EditTime;
  const candidates = [chart.chartTime, chart.rpeNextEditTime, fromInfo?.trim() ? Number(fromInfo) : undefined];
  const times = candidates.filter(value => Number.isFinite(value) && value >= 0);
  if (times.length) chart.chartTime = chart.rpeNextEditTime = Math.max(...times);
}

function findSidecar(files, chartPath) {
  const expected = normalizePath(chartPath).split('/').slice(0, -1).concat('extra.json').join('/');
  const path = [...files.keys()].find(name => normalizePath(name) === expected);
  return path ? JSON.parse(decodeLegacy(files.get(path))) : null;
}

function movePackagedEffects(chart, extra) {
  const embedded = [chart.effects, chart.shaderEvents, chart.META?.effects].filter(Array.isArray);
  const paint = (chart.judgeLineList ?? []).map(line => line.extended?.paintEvents).filter(Array.isArray);
  const count = [...embedded, ...paint].reduce((total, events) => total + events.length, 0);
  if (count && (!Array.isArray(extra?.effects) || extra.effects.length < count)) {
    throw Error('无法将全部特效写入 RPE 的 extra.json');
  }
  // The host has already serialized these into extra.json. Leaving both
  // representations would hide or duplicate effects on subsequent import.
  for (const obj of [chart, chart.META]) if (Array.isArray(obj.effects)) delete obj.effects;
  if (Array.isArray(chart.shaderEvents)) delete chart.shaderEvents;
  for (const line of chart.judgeLineList ?? []) if (Array.isArray(line.extended?.paintEvents)) delete line.extended.paintEvents;
}

/**
 * Original-RPE-shaped JSON / PEZ, after native compatibility conversions.
 * Uses the native asset packer and never mutates caller data. Standalone JSON
 * retains embedded effects because it cannot deliver a sidecar. RPENext's
 * embedded legacy-source record is retained and the packer still handles its
 * .rpe.json name / original asset as usual. This is structural normalization,
 * not a guarantee that the original editor implements all RPENext fields.
 */
export function createOriginalRpeExport(chart, assets, chartName, options = {}) {
  const { format = 'pez', split = {}, name, compact = true } = options;
  if (format !== 'pez' && format !== 'json') throw Error('不支持的 RPE 导出格式');
  if (name !== undefined && !String(name).trim()) throw Error('导出文件名不能为空');
  const stem = name === undefined ? chartExportStem(chart, chartName) : safeExportStem(name);
  const source = options.removeNoiseAreas || options.removeGlobalEvents ? { ...chart } : chart;
  if (options.removeNoiseAreas) source.blockAreaList = [];
  if (options.removeGlobalEvents) delete source.globalEvents;
  assertChart(source);
  const snapshot = legacyChart(source, split, {
    clampBezier: options.clampBezier === true, bezierMargin: options.bezierMargin,
    bakeCustomEasing: options.bakeCustomEasing, curveBake: options.curveBake,
  });
  const prior = sourceInfo(assets, chartName);
  retainEditTime(snapshot, prior);
  normalizeRpeShape(snapshot);
  assertChart(snapshot);
  if (format === 'json') {
    if (Number.isFinite(snapshot.rpeNextEditTime) && snapshot.chartTime === snapshot.rpeNextEditTime) delete snapshot.rpeNextEditTime;
    return { blob: new Blob([serializeChart(snapshot, { compact: compact !== false })], { type: 'application/json' }), name: stem + '.json' };
  }
  const incomingExtra = findSidecar(assets, chartName);
  // Mirror import precedence (an explicit top-level effects array wins, even
  // if empty). Direct callers need not hydrate matching sidecar effects first;
  // without this, the native packer would replace them when paintEvents exist.
  if (!Array.isArray(snapshot.effects) && Array.isArray(incomingExtra?.effects)) snapshot.effects = incomingExtra.effects;
  const files = packageEntries(snapshot, assets, chartName, options);
  const info = decodeLegacy(files.get('info.txt'));
  const chartPath = parseInfo(info).Chart;
  if (!chartPath || !files.has(chartPath)) throw Error('RPE 压缩包缺少 info.txt 引用的谱面');
  const packed = JSON.parse(decodeLegacy(files.get(chartPath)).replace(/^\uFEFF/, ''));
  assertChart(packed);
  movePackagedEffects(packed, findSidecar(files, chartPath));
  if (Number.isFinite(packed.rpeNextEditTime) && packed.chartTime === packed.rpeNextEditTime) delete packed.rpeNextEditTime;
  assertChart(packed);
  files.set(chartPath, encode.encode(stringifyPreservingNumbers(packed, compact === false ? 2 : 0) + (compact === false ? '\n' : '')));
  // Older hosts omit EditTime from the generated info, letting stale metadata win.
  const editTime = snapshot.rpeNextEditTime;
  const generated = Number.isFinite(editTime) && parseInfo(info).EditTime == null
    ? info.trimEnd() + '\r\nEditTime: ' + editTime + '\r\n' : info;
  files.set('info.txt', encode.encode(rpeInfo(generated, prior)));
  return { blob: writeZip(files), name: stem + '.pez' };
}
