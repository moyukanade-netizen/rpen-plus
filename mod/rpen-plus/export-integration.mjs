// The mod loader exposes only core/application/platform/ui imports, not host i18n.
const exportLabels = {
  'export-dialog.s50e57e1': ['导出谱面', 'Export chart'],
  'export-dialog.s2315651': ['文件名（不含扩展名）', 'File name (without extension)'],
  'export-dialog.sa7bc6e7': ['压缩 JSON（仅去掉多余空格和换行，保留全部属性）', 'Minify JSON (removes only extra whitespace and newlines, keeps all properties)'],
  'export-dialog.sb87f1b3': ['包含未使用的文件和素材', 'Include unused files and assets'],
  'export-dialog.s37ee0de': ['Bezier 极限控制点兼容处理（Phira）', 'Bezier extreme control point compatibility (Phira)'],
  'export-dialog.s413683d': ['拆分容忍度', 'Split tolerance'],
  'export-dialog.s8ee1ff0': ['Bezier X 边界保护距离', 'Bezier X boundary protection distance'],
  'files.sca076d2': ['不支持的导出格式', 'Unsupported export format'],
  'export-dialog.s4094dae': ['请先阅读并勾选确认噪域检查提示', 'Please read and check the noise check notice first'],
  'export-dialog.sac6ba5f': ['原 RPE 无法表示噪域，请改用 Next 格式，或勾选移除噪域', 'Original RPE cannot represent noise; switch to the Next format or check remove noise'],
  'export-dialog.se25f82b': ['原 RPE 无法表示全局事件，请改用 Next 格式，或勾选移除全局事件', 'Original RPE cannot represent global events; switch to the Next format or check remove global events'],
  'app.s94b8e7e': ['已发起下载：{p0}', 'Download started: {p0}'],
};
const matchesLabel = (value, key) => exportLabels[key].includes(value);
const messageFor = (doc, key, filename) => exportLabels[key][String(doc.querySelector('#modal-title')?.textContent) === 'Export chart' ? 1 : 0].replace('{p0}', () => String(filename ?? ''));
import { diagnoseNoiseAreas } from '@rpen/core/noise-areas.mjs';
import { createChartExport, download } from '@rpen/platform/files.mjs';
import { prepareShaderExport } from '@rpen/platform/shader-export.mjs';

import { ENDPOINT_FIELD, DEFAULT_RR_TAIL_OFFSET, KIND_TAIL, endpointKind } from './tools/hold-endpoint-decoration/model.mjs';
import { createOriginalRpeExport } from './original-rpe-export.mjs';

const FORMAT_VALUES = ['next:json', 'next:pez', 'rpe:json', 'rpe:pez'];
const RR_SELECTOR = '[data-rpen-plus-rr-export]';

// RR is an output projection only. Already-normalized tails encode the actual
// endpoint in endTime; using their old startTime would stack offsets, and using
// stale original metadata would lose endpoint moves made in the editor.
export function projectRrSnapshot(chart, tailOffset) {
  const offset = Math.max(4, Math.min(512, Math.round(Number(tailOffset) || DEFAULT_RR_TAIL_OFFSET)));
  let changed = false;
  const judgeLineList = chart.judgeLineList?.map(line => {
    let lineChanged = false;
    const notes = line.notes?.map(note => {
      const kind = endpointKind(note);
      if (!kind) return note;
      const standard = note.type === 2;
      const endpoint = standard && kind === KIND_TAIL ? note.endTime : note.startTime;
      if (!Array.isArray(endpoint) || endpoint.length !== 3 || !endpoint.every(Number.isSafeInteger) || endpoint[2] <= 0) throw Error('端点花饰拍数无效');
      const start = [endpoint[0] + (kind === KIND_TAIL ? offset : 0), endpoint[1], endpoint[2]];
      if (!Number.isSafeInteger(start[0])) throw Error('端点花饰拍数超出范围');
      const metadata = standard ? note[ENDPOINT_FIELD] : { kind, original: Object.fromEntries(['type', 'startTime', 'endTime', 'isFake', ENDPOINT_FIELD]
        .filter(key => Object.hasOwn(note, key)).map(key => [key, note[key]])) };
      lineChanged = true;
      return { ...note, type: 2, isFake: 1, startTime: start, endTime: [...endpoint], [ENDPOINT_FIELD]: metadata };
    });
    if (!lineChanged) return line;
    changed = true;
    return { ...line, notes };
  });
  return changed ? { ...chart, judgeLineList } : chart;
}

// Scope to the native 0.14 export modal. The original apply handler closes over
// ESM imports, so there is no mod hook for replacing both JSON and PEZ output.
// Only bind when the translated labels and native control layout both match.
function nativeDialog(doc) {
  const modal = doc.querySelector('#modal'), host = doc.querySelector('#modal-content');
  const apply = doc.querySelector('#modal-apply'), error = doc.querySelector('#modal-error');
  if (!modal?.open || !modal.contains(host) || !modal.contains(apply) || !error || apply.hidden ||
      typeof apply.onclick !== 'function' || !matchesLabel(doc.querySelector('#modal-title')?.textContent, 'export-dialog.s50e57e1')) return null;
  const format = host.querySelector('select');
  if (!format || [...format.options].map(option => option.value).join('|') !== FORMAT_VALUES.join('|')) return null;
  const checkboxes = [...host.querySelectorAll('input[type="checkbox"]')].filter(input => !input.closest(RR_SELECTOR));
  const numbers = [...host.querySelectorAll('input[type="number"]')];
  const name = [...host.querySelectorAll('input')].find(input => matchesLabel(input.getAttribute('aria-label'), 'export-dialog.s2315651'));
  if (checkboxes.length !== 8 || numbers.length !== 2 || !name ||
      !matchesLabel(checkboxes[0].getAttribute('aria-label'), 'export-dialog.sa7bc6e7') ||
      !matchesLabel(checkboxes[1].getAttribute('aria-label'), 'export-dialog.sb87f1b3') ||
      !matchesLabel(checkboxes[7].getAttribute('aria-label'), 'export-dialog.s37ee0de') ||
      !matchesLabel(numbers[0].getAttribute('aria-label'), 'export-dialog.s413683d') ||
      !matchesLabel(numbers[1].getAttribute('aria-label'), 'export-dialog.s8ee1ff0')) return null;
  const [compact, unused, acknowledgement, removeNoise, removeGlobal, bake, simplify, clampBezier] = checkboxes;
  const [tolerance, margin] = numbers;
  return { modal, host, apply, error, format, name, compact, unused, acknowledgement, removeNoise, removeGlobal, bake, simplify, clampBezier, tolerance, margin };
}

export function installExportIntegration(api, settings, {
  document: doc = globalThis.document, Observer = globalThis.MutationObserver,
  originalRpe = createOriginalRpeExport, next = createChartExport, prepare = prepareShaderExport,
  startDownload = download,
} = {}) {
  if (!doc?.body || typeof Observer !== 'function') return () => {};
  const editor = api.editor;
  let disposed = false, active;
  const rrEnabled = () => settings.get('hold-decoration') === true;
  const reports = (message, level) => api.notify?.(message, level);
  const dialogAlive = owner => active === owner && !disposed && owner.modal.open && owner.host.contains(owner.format) && owner.apply.onclick === owner.run;
  const sameChart = owner => editor.session === owner.session && editor.chart === owner.chart && editor.assets === owner.assets && editor.chartName === owner.chartName;
  const unbind = () => {
    if (!active) return;
    const owner = active; active = undefined;
    owner.modal.removeEventListener('close', owner.closed);
    if (owner.apply.onclick === owner.run) {
      owner.apply.onclick = owner.original;
      if (owner.busy) owner.apply.disabled = false;
    }
    owner.label.remove();
  };
  const syncRR = owner => {
    if (!rrEnabled()) { owner.input.checked = false; owner.label.remove(); }
    else if (!owner.host.contains(owner.label)) owner.host.append(owner.label);
  };
  function observe() {
    if (disposed) return;
    if (active && dialogAlive(active)) { syncRR(active); return; }
    unbind();
    const ui = nativeDialog(doc);
    if (!ui || !editor?.chart || editor?.session?.largeDocument) return;
    const owner = { ...ui, original: ui.apply.onclick, session: editor.session, chart: editor.chart, chartName: editor.chartName, assets: editor.assets,
      label: doc.createElement('label'), input: doc.createElement('input'), busy: false };
    owner.label.className = 'field'; owner.label.setAttribute('data-rpen-plus-rr-export', '');
    owner.input.type = 'checkbox'; owner.input.checked = false; owner.input.setAttribute('aria-label', 'RR 可读端点花饰');
    owner.label.append(owner.input, 'RR 可读端点花饰');
    owner.closed = () => { if (active === owner && !owner.modal.open) unbind(); };
    owner.run = async function (event) {
      if (!dialogAlive(owner) || owner.apply.disabled || owner.busy) return;
      const [compatibility, format] = owner.format.value.split(':');
      if (!FORMAT_VALUES.includes(owner.format.value)) { owner.error.textContent = messageFor(doc, 'files.sca076d2'); return; }
      const rr = rrEnabled() && owner.input.checked;
      const optimizeRpe = compatibility === 'rpe' && settings.get('original-rpe-export') === true;
      if (!optimizeRpe && !rr) return owner.original.call(this, event);
      owner.busy = true; owner.apply.disabled = true; owner.error.textContent = '';
      try {
        if (!sameChart(owner)) throw Error('导出窗口中的谱面已变化，请重新打开导出。');
        const oldChart = owner.chart;
        const legacy = compatibility === 'rpe';
        if (diagnoseNoiseAreas(oldChart.blockAreaList).length && !owner.acknowledgement.checked) throw Error(messageFor(doc, 'export-dialog.s4094dae'));
        if (legacy && oldChart.blockAreaList?.length && !owner.removeNoise.checked) throw Error(messageFor(doc, 'export-dialog.sac6ba5f'));
        if (legacy && Object.values(oldChart.globalEvents?.types ?? {}).some(type => Object.values(type.columns).some(column => column.events.length)) && !owner.removeGlobal.checked) throw Error(messageFor(doc, 'export-dialog.se25f82b'));
        const options = {
          compatibility, format, name: owner.name.value, compact: owner.compact.checked, bakeCustomEasing: owner.bake.checked,
          includeUnusedFiles: owner.unused.checked, includeBackupCharts: editor.editorPreferences?.includeBackupCharts === true,
          identifier: editor.libraryProject?.identifier ?? editor.libraryProject?.info?.Path,
          clampBezier: legacy && owner.clampBezier.checked, bezierMargin: Number(owner.margin.value),
          removeNoiseAreas: legacy && owner.removeNoise.checked, removeGlobalEvents: legacy && owner.removeGlobal.checked,
          split: { simplify: owner.simplify.checked, tolerance: Number(owner.tolerance.value) },
        };
        const snapshot = structuredClone(oldChart), assets = new Map(owner.assets), chartName = owner.chartName;
        const chart = rr ? projectRrSnapshot(snapshot, settings.value('holdRrTailOffset')) : snapshot;
        const current = () => dialogAlive(owner) && sameChart(owner) && (!rr || rrEnabled());
        const prepared = format === 'pez' ? await prepare(chart, assets, chartName) : { chart, assets };
        if (!current()) return;
        // Keep synchronous JSON downloads within the original click when possible.
        let result = (optimizeRpe ? originalRpe : next)(prepared.chart, prepared.assets, chartName, options);
        if (typeof result?.then === 'function') result = await result;
        if (!current()) return;
        // This is the download's suggested name, not a confirmed write. Never
        // update backup state from this path, for either JSON or PEZ.
        const filename = startDownload(result.blob, result.name);
        if (typeof filename === 'string' && filename && current()) {
          owner.modal.close();
          const status = doc.querySelector('#status');
          const message = messageFor(doc, 'app.s94b8e7e', filename);
          if (status) status.textContent = message; else reports(message, 'info');
        }
      } catch (error) {
        if (dialogAlive(owner)) owner.error.textContent = error.message;
      } finally {
        owner.busy = false;
        if (owner.apply.onclick === owner.run) owner.apply.disabled = false;
      }
    };
    active = owner;
    owner.apply.onclick = owner.run;
    owner.modal.addEventListener('close', owner.closed);
    syncRR(owner);
  }
  const observer = new Observer(observe);
  const modal = doc.querySelector('#modal'), host = doc.querySelector('#modal-content');
  if (modal && host) {
    observer.observe(modal, { attributes: true, attributeFilter: ['open'] });
    observer.observe(host, { childList: true });
  }
  const off = settings.onChange?.(key => { if (key === 'hold-decoration' && active) syncRR(active); });
  observe();
  return () => { disposed = true; observer.disconnect(); off?.(); unbind(); };
}
