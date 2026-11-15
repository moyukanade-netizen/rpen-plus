import { beatValue, fromNumber } from '@rpen/core/beat.mjs';
export const TYPE_HEAD = 5;
export const TYPE_TAIL = 6;
export const ENDPOINT_FIELD = 'x-rpen-hold-endpoint';
export const KIND_HEAD = 'head';
export const KIND_TAIL = 'tail';
export const DEFAULT_RR_TAIL_OFFSET = 64;
export function endpointType(kind) {
  return kind === KIND_TAIL ? TYPE_TAIL : TYPE_HEAD;
}
export function endpointKind(noteOrType) {
  const type = typeof noteOrType === 'object' ? noteOrType?.type : noteOrType;
  if (type === TYPE_HEAD) return KIND_HEAD;
  if (type === TYPE_TAIL) return KIND_TAIL;
  if (type === 2 && noteOrType && typeof noteOrType === 'object') {
    const metadata = noteOrType[ENDPOINT_FIELD];
    const kind = typeof metadata === 'string' ? metadata : metadata?.kind;
    if (kind === KIND_HEAD || kind === KIND_TAIL) return kind;
  }
  return null;
}
export function isEndpointNote(note) {
  return endpointKind(note) !== null;
}
function projectionMetadata(note, kind) {
  const original = {};
  for (const key of ['type', 'startTime', 'endTime', 'isFake', ENDPOINT_FIELD]) {
    if (Object.hasOwn(note, key)) original[key] = note[key];
  }
  return { kind, original };
}
function clampOffset(value) {
  return Math.max(4, Math.min(512, Math.round(Number(value) || DEFAULT_RR_TAIL_OFFSET)));
}
export function projectNote(note, tailOffset = DEFAULT_RR_TAIL_OFFSET) {
  if (note?.type !== TYPE_HEAD && note?.type !== TYPE_TAIL) return note;
  const kind = endpointKind(note);
  const beat = beatValue(note.startTime);
  return {
    ...note,
    type: 2,
    startTime: fromNumber(beat + (kind === KIND_TAIL ? clampOffset(tailOffset) : 0)),
    endTime: fromNumber(beat),
    isFake: 1,
    [ENDPOINT_FIELD]: projectionMetadata(note, kind),
  };
}
export function projectChart(chart, tailOffset = DEFAULT_RR_TAIL_OFFSET) {
  if (!chart || !Array.isArray(chart.judgeLineList)) return chart;
  const offset = clampOffset(tailOffset);
  let changed = false;
  const judgeLineList = chart.judgeLineList.map(line => {
    if (!Array.isArray(line?.notes) || !line.notes.length) return line;
    let lineChanged = false;
    const notes = line.notes.map(note => {
      const next = projectNote(note, offset);
      if (next !== note) lineChanged = true;
      return next;
    });
    if (!lineChanged) return line;
    changed = true;
    return { ...line, notes };
  });
  return changed ? { ...chart, judgeLineList } : chart;
}
export function transformSessionCharts(session, transform) {
  const history = session?.history;
  if (!history) return false;
  const cache = new Map();
  let changed = false;
  const convert = chart => {
    if (!chart || typeof chart !== 'object') return chart;
    if (!cache.has(chart)) cache.set(chart, transform(chart));
    const next = cache.get(chart);
    changed ||= next !== chart;
    return next;
  };
  history.document = convert(history.document);
  history.savedDocument = convert(history.savedDocument);
  for (const command of [...(history.undoStack ?? []), ...(history.redoStack ?? [])]) {
    command.before = convert(command.before);
    command.after = convert(command.after);
  }
  if (Array.isArray(session.clipboard) && session.clipboard.length) {
    const wrapper = { judgeLineList: [{ notes: session.clipboard }] };
    session.clipboard = transform(wrapper).judgeLineList[0].notes;
  }
  if (changed) session.notify?.();
  return changed;
}
export const restoreChart = chart => normalizeChart(chart);
export function normalizeChart(chart) {
  return projectChart(chart);
}
