import { parseBeat } from '@rpen/core/beat.mjs';
import { TempoMap } from '@rpen/core/tempo.mjs';
import { SceneRuntime } from '@rpen/core/scene.mjs';
const PANE = 'measure-intersection';
const STORE_KEY = 'records';
const STYLE = `
.mi-body { display: flex; flex-direction: column; gap: 8px; padding: 10px; }
.mi-field { display: flex; align-items: center; gap: 8px; }
.mi-field > span { flex: 0 0 62px; color: var(--muted); }
.mi-field input, .mi-field select { flex: 1; min-width: 0; }
.mi-actions { display: flex; gap: 6px; }
.mi-actions button { flex: 1; }
.mi-result { display: flex; flex-direction: column; gap: 6px; }
.mi-line { display: flex; align-items: center; gap: 6px; }
.mi-line > span:first-child { flex: 0 0 26px; color: var(--muted); }
.mi-value { flex: 1; min-width: 0; font-family: Consolas, monospace; padding: 3px 6px; background: #2b2b2b; border: 1px solid #555; overflow: hidden; text-overflow: ellipsis; }
.mi-copy { flex: 0 0 auto; font-size: 11px; padding: 2px 8px; }
.mi-hint { color: #9aa; font-size: 11px; line-height: 1.5; }
.mi-record { display: flex; flex-direction: column; gap: 4px; padding: 6px; border: 1px solid #464646; background: #2a2a2a; }
.mi-record .meta { color: #a9a9a9; font-size: 11px; display: flex; justify-content: space-between; gap: 6px; }
.mi-record .meta button { font-size: 10px; padding: 1px 6px; }
.mi-record .values { display: flex; gap: 6px; }
.mi-record .values .mi-value { font-size: 11px; }
.mi-empty { color: #888; font-size: 11px; }
`;
function formatNumber(value, decimals) {
  if (!Number.isFinite(value)) return '—';
  const text = value.toFixed(decimals);
  return text === '-0' || /^-0\.0+$/.test(text) ? text.slice(1) : text;
}
function intersection(first, second) {
  const toRadians = degrees => degrees * Math.PI / 180;
  const direction = state => ({ x: Math.cos(toRadians(state.rotation)), y: -Math.sin(toRadians(state.rotation)) });
  const d1 = direction(first), d2 = direction(second);
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((second.x - first.x) * d2.y - (second.y - first.y) * d2.x) / den;
  return { x: first.x + t * d1.x, y: first.y + t * d1.y };
}
export function activate(api) {
  const read = name => api.settings.get(name);
  const decimals = () => {
    const value = Number(read('decimals'));
    return Number.isInteger(value) && value >= 0 && value <= 6 ? value : 3;
  };
  const chartPanel = document.querySelector('[data-panel="chart"]');
  const grid = chartPanel?.querySelector('.action-grid');
  const anchorPanel = document.querySelector('[data-panel="bpm"]') ?? chartPanel;
  const panels = anchorPanel?.parentElement;
  if (!grid || !panels) { api.log("交点测量：未找到谱面工具面板"); return () => {}; }
  api.style(STYLE);
  const entry = document.createElement('button');
  entry.type = 'button';
  entry.id = 'measure-intersection-tool';
  entry.innerHTML = '<span>交点测量</span>';
  const section = document.createElement('section');
  section.dataset.panel = PANE;
  section.hidden = true;
  section.innerHTML = `
    <div class="panel-title"><span>交点测量</span></div>
    <div class="mi-body">
      <label class="mi-field"><span>拍数</span><input id="mi-beat" type="text" placeholder="例如 128 或 128:1/2" autocomplete="off"></label>
      <label class="mi-field"><span>线 A</span><select id="mi-a"></select></label>
      <label class="mi-field"><span>线 B</span><select id="mi-b"></select></label>
      <div class="mi-actions"><button type="button" id="mi-run">计算交点</button></div>
      <div class="mi-result" id="mi-result"><div class="mi-hint">输入拍数并选择两条判定线。</div></div>
      <div class="mi-actions"><button type="button" id="mi-save" disabled>保存记录</button></div>
      <div class="mi-hint" id="mi-status"></div>
      <div id="mi-records"></div>
      <button type="button" class="wide-button" id="mi-return">返回谱面</button>
    </div>`;
  api.mount(entry, grid);
  api.mount(section, panels);
  const beatInput = section.querySelector('#mi-beat');
  const selectA = section.querySelector('#mi-a');
  const selectB = section.querySelector('#mi-b');
  const runButton = section.querySelector('#mi-run');
  const saveButton = section.querySelector('#mi-save');
  const resultBox = section.querySelector('#mi-result');
  const statusBox = section.querySelector('#mi-status');
  const recordsBox = section.querySelector('#mi-records');
  const store = api.storage.read({ records: [], last: null });
  if (!Array.isArray(store.records)) store.records = [];
  let pending = null;
  const say = (text, tone = 'normal') => {
    statusBox.textContent = text;
    statusBox.style.color = tone === 'error' ? '#e46e6e' : tone === 'ok' ? '#8dd6ee' : '';
  };
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); say('已复制 ' + text, 'ok'); return; }
    catch {}
    if (api.signal.aborted) return;
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      say('已复制 ' + text, 'ok');
    } catch { say('复制失败，请手动选择文本', 'error'); }
  };
  const lineLabel = (line, index) => `第 ${index + 1} 条 · ${String(line?.Name ?? '').trim() || '未命名'}`;
  const refreshLines = () => {
    const chart = api.editor?.chart;
    const lines = chart?.judgeLineList ?? [];
    const previousA = selectA.value, previousB = selectB.value;
    selectA.replaceChildren();
    selectB.replaceChildren();
    lines.forEach((line, index) => {
      selectA.append(new Option(lineLabel(line, index), String(index)));
      selectB.append(new Option(lineLabel(line, index), String(index)));
    });
    selectA.value = previousA && lines[Number(previousA)] ? previousA : '0';
    selectB.value = previousB && lines[Number(previousB)] ? previousB : (lines.length > 1 ? '1' : '0');
    const disabled = !lines.length;
    runButton.disabled = disabled;
    if (!lines.length) say('请先打开一份谱面。');
    else say('');
  };
  const renderResult = () => {
    resultBox.replaceChildren();
    if (!pending) { resultBox.innerHTML = '<div class="mi-hint">输入拍数并选择两条判定线。</div>'; return; }
    const lines = [
      ['X', formatNumber(pending.x, decimals()), String(pending.x)],
      ['Y', formatNumber(pending.y, decimals()), String(pending.y)],
    ];
    for (const [name, shown] of lines) {
      const row = document.createElement('div');
      row.className = 'mi-line';
      const label = document.createElement('span');
      label.textContent = name;
      const value = document.createElement('span');
      value.className = 'mi-value';
      value.textContent = shown;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mi-copy';
      button.textContent = '复制';
      button.onclick = () => copy(shown);
      row.append(label, value, button);
      resultBox.append(row);
    }
    const meta = document.createElement('div');
    meta.className = 'mi-hint';
    meta.textContent = `拍 ${pending.beatText} · ${pending.labelA} × ${pending.labelB}`;
    resultBox.append(meta);
  };
  const renderRecords = () => {
    recordsBox.replaceChildren();
    const title = document.createElement('div');
    title.className = 'mi-hint';
    title.textContent = store.records.length ? `已保存 ${store.records.length} 条` : '还没有保存的记录。';
    recordsBox.append(title);
    for (const record of store.records) {
      const row = document.createElement('div');
      row.className = 'mi-record';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const info = document.createElement('span');
      info.textContent = `拍 ${record.beatText} · ${record.labelA} × ${record.labelB}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '删除';
      remove.onclick = () => {
        store.records = store.records.filter(entry => entry !== record);
        api.storage.write(store);
        renderRecords();
      };
      meta.append(info, remove);
      const values = document.createElement('div');
      values.className = 'values';
      for (const [name, value] of [['X', record.xText], ['Y', record.yText]]) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'mi-value';
        chip.textContent = `${name} ${value}`;
        chip.title = '点击复制';
        chip.onclick = () => copy(value);
        values.append(chip);
      }
      row.append(meta, values);
      recordsBox.append(row);
    }
  };
  const compute = () => {
    const chart = api.editor?.chart;
    if (!chart) { say('请先打开一份谱面。', 'error'); return; }
    const indexA = Number(selectA.value), indexB = Number(selectB.value);
    if (!Number.isInteger(indexA) || !Number.isInteger(indexB)) { say('请选择两条判定线。', 'error'); return; }
    if (indexA === indexB) { say('请选择两条不同的判定线。', 'error'); return; }
    try {
      const tempo = new TempoMap(chart.BPMList);
      const scene = new SceneRuntime();
      scene.compile(chart, tempo);
      const beat = parseBeat(beatInput.value.trim());
      const seconds = tempo.seconds(beat);
      const sample = scene.sampler(seconds);
      const first = sample(indexA), second = sample(indexB);
      if (!first || !second) { say('判定线不存在。', 'error'); return; }
      const point = intersection(first, second);
      if (!point) {
        pending = null;
        saveButton.disabled = true;
        resultBox.innerHTML = '<div class="mi-hint">两条线在该拍平行或重合，没有唯一交点。</div>';
        saveButton.disabled = true;
        return;
      }
      pending = {
        beatText: beatInput.value.trim(),
        indexA, indexB,
        labelA: selectA.selectedOptions[0]?.textContent ?? `线 ${indexA + 1}`,
        labelB: selectB.selectedOptions[0]?.textContent ?? `线 ${indexB + 1}`,
        x: point.x, y: point.y,
      };
      renderResult();
      saveButton.disabled = false;
      say('已计算，可保存或直接复制。', 'ok');
    } catch (error) {
      pending = null;
      saveButton.disabled = true;
      say(String(error?.message ?? error), 'error');
    }
  };
  runButton.onclick = compute;
  beatInput.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); compute(); } };
  selectA.onchange = selectB.onchange = () => { if (pending) { pending = null; saveButton.disabled = true; renderResult(); } };
  saveButton.onclick = () => {
    if (!pending) return;
    const record = {
      beatText: pending.beatText,
      labelA: pending.labelA,
      labelB: pending.labelB,
      xText: formatNumber(pending.x, decimals()),
      yText: formatNumber(pending.y, decimals()),
      at: Date.now(),
    };
    store.records.unshift(record);
    store.records = store.records.slice(0, 200);
    store.last = { beatText: pending.beatText, a: pending.labelA, b: pending.labelB };
    api.storage.write(store);
    renderRecords();
    say('已保存。', 'ok');
  };
  let paneSnapshot = null;
  const restorePane = () => {
    if (!paneSnapshot) return;
    if (!section.hidden) for (const [node, hidden, active] of paneSnapshot) {
      if (!node.isConnected) continue;
      if (hidden !== null) node.hidden = hidden;
      if (active !== null) node.classList.toggle('active', active);
    }
    paneSnapshot = null;
  };
  api.dispose(restorePane);
  const show = () => {
    if (section.hidden) paneSnapshot = [
      ...[...document.querySelectorAll('[data-panel]')].filter(node => node !== section).map(node => [node, node.hidden, null]),
      ...[...document.querySelectorAll('[data-pane]')].map(node => [node, null, node.classList.contains('active')]),
    ];
    if (typeof api.editor?.activatePane === 'function') api.editor.activatePane(PANE);
    else {
      for (const panel of document.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== PANE;
      for (const button of document.querySelectorAll('[data-pane]')) button.classList.toggle('active', button.dataset.pane === PANE);
    }
    refreshLines();
    renderRecords();
    renderResult();
    beatInput.focus({ preventScroll: true });
  };
  entry.onclick = show;
  section.querySelector('#mi-return').onclick = () => {
    if (typeof api.editor?.activatePane === 'function') api.editor.activatePane('chart');
    else for (const panel of document.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== 'chart';
  };
  if (store.last?.beatText) beatInput.value = store.last.beatText;
  refreshLines();
  renderRecords();
  renderResult();
  api.log('measure-intersection ready');
  return () => {
    restorePane();
    entry.remove();
    section.remove();
  };
}
