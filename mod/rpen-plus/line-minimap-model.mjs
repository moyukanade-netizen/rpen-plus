export const MINIMAP_SCALE = { default: 0.15, min: 0.05, max: 0.5 };
export function minimapScale(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= MINIMAP_SCALE.min && value <= MINIMAP_SCALE.max ? value : MINIMAP_SCALE.default;
}
export function minimapSize(scale, availableWidth = 640, availableHeight = 440) {
  const ratio = minimapScale(scale);
  return { width: Math.round(Math.max(80, Math.min(2400 * ratio, availableWidth))), height: Math.round(Math.max(80, Math.min(1467 * ratio, availableHeight))) };
}
export function noteBeat(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (!Array.isArray(value) || value.length < 3 || !value.every(v => typeof v === 'number' && Number.isFinite(v)) || value[2] === 0) return NaN;
  return value[0] + value[1] / value[2];
}
function endpointKind(note) {
  if (note.type === 5) return 'head';
  if (note.type === 6) return 'tail';
  const meta = note['x-rpen-hold-endpoint'];
  const kind = typeof meta === 'string' ? meta : meta?.kind;
  return note.type === 2 && ['head', 'tail'].includes(kind) ? kind : null;
}
// Map independently timed lines through real seconds, not a beat-factor ratio (BPM may change).
export function mergeLineNotes(lines = [], indices = [], referenceIndex = 0, tempo) {
  const merged = [], reference = lines[referenceIndex], factor = reference?.bpmfactor ?? 1;
  for (const index of new Set(indices)) {
    const line = lines[index]; if (!line) continue;
    for (const note of line.notes ?? []) {
      if (!note) { merged.push(note); continue; }
      const convert = value => {
        const beat = noteBeat(value);
        if (!Number.isFinite(beat)) return NaN;
        if (index === referenceIndex) return beat;
        if (!tempo?.seconds || !tempo?.beat) return NaN;
        try { return tempo.beat(tempo.seconds(beat, line.bpmfactor ?? 1), factor); } catch { return NaN; }
      };
      merged.push({ ...note, startTime: convert(note.startTime), endTime: note.type === 2 ? convert(note.endTime) : convert(note.startTime), sourceLine: index });
    }
  }
  return merged;
}
export function buildLineOverview(notes = []) {
  const items = []; let minX = -675, maxX = 675, minBeat = 0, maxBeat = 1, invalid = 0;
  for (const note of notes) {
    if (!note || !Number.isFinite(note.positionX)) { invalid++; continue; }
    const endpoint = endpointKind(note);
    let start = noteBeat(note.startTime), end = note.type === 2 ? noteBeat(note.endTime) : start;
    if (endpoint && note.type === 2) start = end = noteBeat(note.endTime);
    if (![start, end].every(Number.isFinite)) { invalid++; continue; }
    minX = Math.min(minX, note.positionX); maxX = Math.max(maxX, note.positionX);
    minBeat = Math.min(minBeat, start, end); maxBeat = Math.max(maxBeat, start, end);
    items.push({ x: note.positionX, start, end, type: note.type, endpoint, fake: Boolean(note.isFake), sourceLine: note.sourceLine });
  }
  return { items, minX, maxX, minBeat, maxBeat, invalid };
}
export function overviewProjection(model, width, height) {
  const left = 42, right = Math.max(left + 1, width - 12), top = 18, bottom = Math.max(top + 1, height - 24);
  return { left, right, top, bottom,
    x: value => left + (value - model.minX) / (model.maxX - model.minX) * (right - left),
    y: value => top + (value - model.minBeat) / (model.maxBeat - model.minBeat) * (bottom - top) };
}
export function overviewBeatStep(span) {
  const raw = Math.max(Number.MIN_VALUE, span / 6), power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(v => v * power).find(v => v >= raw);
}
