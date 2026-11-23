import { buildLineOverview } from './line-minimap-model.mjs';
export const LINE_SCROLL_DEFAULTS = Object.freeze({ beatsPerStrip: 8, bottomHeight: 40, stripWidth: 200, gap: 50, minX: -675, maxX: 675, noteHalfWidth: 15, noteHalfHeight: 2, labelScale: 1, beatsPerMeasure: 4, showBeats: true, backgroundMask: true, dimAmount: .65, showLineIndex: false });
const limits = { beatsPerStrip: [.25, 128], bottomHeight: [0, 400], stripWidth: [40, 600], gap: [0, 400], noteHalfWidth: [1, 60], noteHalfHeight: [1, 30], labelScale: [.5, 3], beatsPerMeasure: [.25, 32], dimAmount: [0, 1] };
export function lineScrollOptions(raw = {}) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const result = { ...LINE_SCROLL_DEFAULTS };
  for (const [key, [min, max]] of Object.entries(limits)) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max) result[key] = value;
  }
  if (typeof raw.minX === 'number' && Number.isFinite(raw.minX)) result.minX = raw.minX;
  if (typeof raw.maxX === 'number' && Number.isFinite(raw.maxX)) result.maxX = raw.maxX;
  if (!(result.minX < result.maxX)) { result.minX = LINE_SCROLL_DEFAULTS.minX; result.maxX = LINE_SCROLL_DEFAULTS.maxX; }
  for (const key of ['showBeats', 'backgroundMask', 'showLineIndex']) if (typeof raw[key] === 'boolean') result[key] = raw[key];
  return result;
}
function intervalTree(spans, left = 0, right = spans.length) {
  if (left >= right) return null;
  const middle = Math.floor((left + right) / 2), span = spans[middle];
  const a = intervalTree(spans, left, middle), b = intervalTree(spans, middle + 1, right);
  return { span, left: a, right: b, max: Math.max(span.last, a?.max ?? -Infinity, b?.max ?? -Infinity) };
}
function queryIntervals(tree, first, last, visit) {
  if (!tree || tree.max < first) return;
  queryIntervals(tree.left, first, last, visit);
  if (tree.span.first <= last && tree.span.last >= first) visit(tree.span);
  if (tree.span.first <= last) queryIntervals(tree.right, first, last, visit);
}
export function buildLineScrollModel(notes = [], rawOptions = {}) {
  const options = lineScrollOptions(rawOptions), overview = buildLineOverview(notes);
  const buckets = new Map(), longHolds = [], bps = options.beatsPerStrip;
  let references = 0, invalid = overview.invalid;
  const items = overview.items.filter(item => {
    const valid = Number.isSafeInteger(Math.floor(Math.min(item.start, item.end) / bps)) && Number.isSafeInteger(Math.floor(Math.max(item.start, item.end) / bps));
    if (!valid) invalid++;
    return valid;
  });
  let minBeat = 0, maxBeat = 1;
  for (const item of items) {
    const start = Math.min(item.start, item.end), end = Math.max(item.start, item.end);
    minBeat = Math.min(minBeat, start); maxBeat = Math.max(maxBeat, end);
    const first = Math.floor(start / bps);
    const last = end > start ? Math.ceil(end / bps) - 1 : first;
    if (last - first >= 64 || references + last - first + 1 > 2_000_000) {
      longHolds.push({ item, first, last });
    } else {
      for (let index = first; index <= last; index++) {
        if (!buckets.has(index)) buckets.set(index, []);
        buckets.get(index).push(item); references++;
      }
    }
  }
  longHolds.sort((a, b) => a.first - b.first);
  const firstStrip = Math.floor(minBeat / bps), lastStrip = Math.floor(maxBeat / bps);
  return { ...overview, items, minBeat, maxBeat, invalid, options, firstStrip, lastStrip, buckets, longHolds: intervalTree(longHolds), indexedReferences: references, longHoldCount: longHolds.length };
}
export function visibleStripRange(model, currentBeat, width, height, rawOptions = model.options) {
  const options = lineScrollOptions(rawOptions);
  options.beatsPerStrip = model.options.beatsPerStrip;
  width = typeof width === 'number' && Number.isFinite(width) ? Math.min(16384, Math.max(1, width)) : 640;
  height = typeof height === 'number' && Number.isFinite(height) ? Math.min(16384, Math.max(4, height)) : 440;
  currentBeat = typeof currentBeat === 'number' && Number.isFinite(currentBeat) && Number.isSafeInteger(Math.floor(currentBeat / options.beatsPerStrip)) ? currentBeat : 0;
  const pitch = options.stripWidth + options.gap;
  const baseX = width * .6 - options.stripWidth / 2 - currentBeat / options.beatsPerStrip * pitch;
  const first = Math.max(model.firstStrip, Math.floor(-baseX / pitch) - 1);
  const last = Math.min(model.lastStrip, Math.ceil((width - baseX) / pitch));
  const strips = [];
  for (let index = first; index <= last; index++) strips.push(index);
  const top = Math.min(24, height / 4), bottom = Math.min(height, Math.max(top + 1, height - options.bottomHeight - 24));
  const span = model.maxBeat - model.minBeat;
  const progress = Math.min(1, Math.max(0, (currentBeat - model.minBeat) / span));
  return { first, last, strips, baseX, pitch, width, height, top, bottom, options, currentBeat, currentStrip: Math.floor(currentBeat / options.beatsPerStrip), progress };
}
export function stripProjection(range, index) {
  const { options, pitch, baseX, top, bottom } = range;
  const left = baseX + index * pitch, right = left + options.stripWidth;
  const start = index * options.beatsPerStrip, end = start + options.beatsPerStrip;
  return { left, right, top, bottom, start, end,
    x(value) {
      const ratio = (value / 2 - options.minX / 2) / (options.maxX / 2 - options.minX / 2);
      return left + Math.min(1, Math.max(0, Number.isNaN(ratio) ? .5 : ratio)) * options.stripWidth;
    },
    y(beat) { return bottom - Math.min(1, Math.max(0, (beat - start) / options.beatsPerStrip)) * (bottom - top); }
  };
}
export function piecewiseHold(item, index, beatsPerStrip = 8) {
  if (!Number.isSafeInteger(index) || !Number.isFinite(beatsPerStrip) || beatsPerStrip <= 0) return null;
  const low = Math.min(item.start, item.end), high = Math.max(item.start, item.end);
  const stripStart = index * beatsPerStrip, stripEnd = stripStart + beatsPerStrip;
  if (low === high ? low < stripStart || low >= stripEnd : high <= stripStart || low >= stripEnd) return null;
  return { index, item, start: Math.max(low, stripStart), end: Math.min(high, stripEnd), showHead: item.start >= stripStart && (item.start < stripEnd || (item.start === high && high > low && item.start === stripEnd)), showTail: item.end <= stripEnd && (item.end > stripStart || (item.end === low && high > low && item.end === stripStart)) };
}
export function visibleStripNotes(model, first, last) {
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last) return [];
  first = Math.max(first, model.firstStrip); last = Math.min(last, model.lastStrip, first + 29);
  const result = [], bps = model.options.beatsPerStrip;
  for (let index = first; index <= last; index++) {
    for (const item of model.buckets.get(index) ?? []) {
      const segment = piecewiseHold(item, index, bps);
      if (segment) result.push(segment);
    }
  }
  queryIntervals(model.longHolds, first, last, span => {
    for (let index = Math.max(first, span.first); index <= Math.min(last, span.last); index++) {
      const segment = piecewiseHold(span.item, index, bps);
      if (segment) result.push(segment);
    }
  });
  return result;
}
