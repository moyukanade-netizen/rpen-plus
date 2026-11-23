import { lineScrollOptions, buildLineScrollModel, visibleStripRange, stripProjection, visibleStripNotes } from './line-scroll-model.mjs';
import { mergeLineNotes } from './line-minimap-model.mjs';
const BOOL_FIELDS = ['showBeats', 'backgroundMask', 'showLineIndex'];
const COLORS = { 1: '#70c9ff', 2: '#7de3ba', 3: '#ff809b', 4: '#ffe080', 5: '#7de3ba', 6: '#7de3ba' };
const FIELDS = [
  ['beatsPerStrip', '每条拍数', .25, 128], ['bottomHeight', '底部留白高度', 0, 400],
  ['stripWidth', '条带宽度', 40, 600], ['gap', '条带间距', 0, 400],
  ['minX', '横坐标最小值'], ['maxX', '横坐标最大值'],
  ['noteHalfWidth', '音符半宽', 1, 60], ['noteHalfHeight', '音符半高', 1, 30],
  ['labelScale', '标记文字比例', .5, 3], ['beatsPerMeasure', '每小节拍数', .25, 32],
  ['dimAmount', '背景暗度', 0, 1],
];
const MAX_PIXELS = 16 * 1024 * 1024;
export function installLineMinimap(api, settings) {
  const e = api.editor, doc = globalThis.document;
  const tools = doc?.querySelector('.inspector [data-panel="chart"] .action-grid');
  const stage = doc?.querySelector('.stage'), inspector = doc?.querySelector('.inspector');
  if (!tools || !stage || !inspector) throw Error('未找到编辑舞台或右侧谱面工具区');
  const node = (tag, text, parent) => { const el = doc.createElement(tag); if (text) el.textContent = text; parent?.append(el); return el; };
  const entry = node('button', '配置缩略图', tools); entry.type = 'button'; entry.dataset.rpenPlus = 'line-minimap'; entry.dataset.modInteractive = 'true'; entry.setAttribute('aria-expanded', 'false');
  const view = node('section', null, stage); view.className = 'rpp-line-scroll'; view.hidden = true; view.dataset.modInteractive = 'true'; view.setAttribute('aria-label', '配置缩略图独立视图');
  const canvas = node('canvas', null, view); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', '时间自下向上，每条八拍，条带随播放向左滚动');
  const footer = node('div', null, view); footer.className = 'rpp-line-scroll-footer';
  const status = node('span', '', footer); status.setAttribute('role', 'status');
  const progress = node('progress', null, footer); progress.max = 1; progress.value = 0; progress.setAttribute('aria-label', '播放进度（只读）');
  const panel = node('section', null, inspector); panel.className = 'rpp-line-scroll-controls'; panel.hidden = true; panel.dataset.modInteractive = 'true';
  const title = node('h3', '配置缩略图', panel), close = node('button', '返回编辑', panel); close.type = 'button';
  node('p', '时间向上 · 条带从左到右 · 播放时自动向左滚动。下方进度仅供查看。', panel);
  const inputs = new Map();
  for (const [key, label, min, max] of FIELDS) {
    const row = node('label', label, panel), input = node('input', null, row); input.type = 'number'; input.step = 'any';
    if (min != null) input.min = String(min); if (max != null) input.max = String(max);
    input.setAttribute('aria-label', label); input.dataset.option = key; inputs.set(key, input);
  }
  for (const [key, label] of [['showBeats', '显示拍数（关闭时显示小节数）'], ['backgroundMask', '背景遮罩（关闭显示真实预览）'], ['showLineIndex', '显示音符来源 Line index']]) {
    const row = node('label', label, panel), input = node('input', null, row); input.type = 'checkbox'; input.dataset.option = key; inputs.set(key, input);
  }
  const selectionRow = node('label', '切线选择行为', panel), selectionMode = node('select', null, selectionRow);
  for (const [value, label] of [['follow', '跟随当前线'], ['add', '切线时加入合并']]) { const option = node('option', label, selectionMode); option.value = value; }
  selectionMode.value = 'follow';
  const lineList = node('div', null, panel); lineList.className = 'rpp-line-scroll-lines';
  let selectedLines = new Set(), lastLineIndex = null, lineListKey = null;
  const updateLines = () => {
    const s = e.session, index = s?.lineIndex ?? 0, lines = e.chart?.judgeLineList ?? [];
    if (lastLineIndex !== index) { if (selectionMode.value === 'follow') selectedLines = new Set([index]); else selectedLines.add(index); lastLineIndex = index; }
    const nextKey = `${lines.length}:${[...selectedLines].join(',')}`;
    if (nextKey === lineListKey) return; lineListKey = nextKey;
    lineList.replaceChildren();
    for (let i = 0; i < lines.length; i++) {
      const row = node('label', `Line ${i}`, lineList), input = node('input', null, row); input.type = 'checkbox'; input.checked = selectedLines.has(i); input.dataset.lineIndex = String(i);
      input.onchange = () => { selectionMode.value = 'add'; if (input.checked) selectedLines.add(i); else selectedLines.delete(i); lineListKey = null; dirty = true; schedule(); };
    }
  };
  selectionMode.onchange = () => { if (selectionMode.value === 'follow') selectedLines = new Set([e.session?.lineIndex ?? 0]); lineListKey = null; dirty = true; schedule(); };
  const style = api.style(`.stage[data-rpp-scroll] > :not(.rpp-line-scroll):not(dialog):not([role=dialog]),.inspector[data-rpp-scroll] > :not(.rpp-line-scroll-controls):not(dialog):not([role=dialog]){visibility:hidden!important;pointer-events:none!important}.inspector[data-rpp-scroll]{position:relative;overflow:hidden}.rpp-line-scroll{position:absolute;inset:0;z-index:50;overflow:hidden;background:var(--rpen-surface,#10161e);color:var(--rpen-text,#eee)}.rpp-line-scroll[hidden],.rpp-line-scroll-controls[hidden]{display:none!important}.rpp-line-scroll canvas{display:block;width:100%;height:100%}.rpp-line-scroll-footer{position:absolute;bottom:14px;left:18px;right:18px;display:grid;gap:8px;pointer-events:none;font:12px sans-serif}.rpp-line-scroll progress{width:100%;height:8px;pointer-events:none}.rpp-line-scroll-controls{position:absolute;inset:0;z-index:50;overflow:auto;padding:16px;box-sizing:border-box;background:var(--rpen-surface,#181b20);color:var(--rpen-text,#eee)}.rpp-line-scroll-controls label{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:12px 0}.rpp-line-scroll-controls input[type=number]{width:90px;min-width:0}.rpp-line-scroll-controls p{font-size:12px;line-height:1.6}.rpp-line-scroll *,.rpp-line-scroll-controls *{animation:none!important;transition:none!important}`);
  let disposed = false, open = false, snapshot = null, offFrame = null, raf = null, dirty = false, model = null, key = null, options;
  const tiles = new Map(); let tilePixels = 0;
  const loadOptions = () => { try { return lineScrollOptions(JSON.parse(settings.value('lineScrollOptions') || '{}')); } catch { return lineScrollOptions(); } };
  const clearTiles = () => { for (const tile of tiles.values()) tile.canvas.width = tile.canvas.height = 0; tiles.clear(); tilePixels = 0; };
  const available = () => !disposed && settings.get('line-minimap') && e.hasDocument && !e.home;
  const same = (a, b) => a && b.every((value, index) => value === a[index]);
  const hide = () => {
    if (!open) return;
    open = false; view.hidden = panel.hidden = true; stage.removeAttribute('data-rpp-scroll'); inspector.removeAttribute('data-rpp-scroll'); entry.setAttribute('aria-expanded', 'false');
    offFrame?.(); offFrame = null; if (raf != null) globalThis.cancelAnimationFrame?.(raf); raf = null;
    clearTiles(); model = key = null; canvas.width = canvas.height = 0;
    if (snapshot?.timeline) snapshot.timeline.hoverArea = snapshot.hoverArea;
    if (snapshot?.inspectorScroll != null) inspector.scrollTop = snapshot.inspectorScroll;
    const pane = snapshot?.pane; snapshot = null;
    if (pane != null && e.activePane === 'chart') e.activatePane?.(pane);
    e.invalidate?.();
  };
  const makeTile = (index, range, ratio, budget) => {
    const width = options.stripWidth, height = range.height;
    ratio = Math.min(ratio, Math.sqrt(Math.max(1, budget) / (width * height)));
    const tile = doc.createElement('canvas'); tile.width = Math.max(1, Math.floor(width * ratio)); tile.height = Math.max(1, Math.floor(height * ratio));
    const c = tile.getContext('2d'); if (!c) return null;
    const local = { ...range, baseX: -index * range.pitch }, p = stripProjection(local, index);
    c.setTransform(tile.width / width, 0, 0, tile.height / height, 0, 0);
    c.fillStyle = options.backgroundMask ? '#252c34' : '#252c3438'; c.fillRect(0, range.top, width, range.bottom - range.top);
    c.strokeStyle = '#424a54'; c.fillStyle = '#b7c0c9'; c.font = `${12 * options.labelScale}px sans-serif`; c.textAlign = 'left';
    const start = index * options.beatsPerStrip, end = start + options.beatsPerStrip;
    const step = options.showBeats ? Math.max(1, Math.ceil(options.beatsPerStrip / 32)) : options.beatsPerMeasure * Math.max(1, Math.ceil(options.beatsPerStrip / options.beatsPerMeasure / 32));
    for (let beat = Math.ceil(start / step) * step, n = 0; beat <= end && n < 34; beat += step, n++) {
      const y = p.y(beat); c.beginPath(); c.moveTo(0, y); c.lineTo(width, y); c.stroke();
      c.fillText(String(Number((options.showBeats ? beat : beat / options.beatsPerMeasure + 1).toFixed(3))), 4, Math.max(range.top + 12, y - 3));
    }
    c.fillText(`${Number(start.toFixed(3))}–${Number(end.toFixed(3))} 拍`, 4, range.bottom + 18);
    c.save(); c.beginPath(); c.rect(0, range.top, width, range.bottom - range.top); c.clip();
    for (const segment of visibleStripNotes(model, index, index).sort((a, b) => {
      const pass = item => item.type === 2 || item.endpoint ? 0 : item.fake ? 1 : 2;
      return pass(a.item) - pass(b.item);
    })) {
      const { item } = segment, x = p.x(item.x), y = p.y(item.start), hw = options.noteHalfWidth, hh = options.noteHalfHeight;
      c.fillStyle = COLORS[item.type] || COLORS[1]; c.globalAlpha = item.fake ? .45 : .95;
      if (item.type === 2 && !item.endpoint) {
        const top = p.y(segment.end), bottom = p.y(segment.start); c.fillRect(x - hw / 3, top, hw * 2 / 3, Math.max(1, bottom - top));
        if (segment.showHead) c.fillRect(x - hw, y - hh, hw * 2, hh * 2);
        if (segment.showTail) c.fillRect(x - hw, p.y(item.end) - hh, hw * 2, hh * 2);
      } else c.fillRect(x - hw, y - hh, hw * 2, hh * 2);
      if (options.showLineIndex && Number.isInteger(item.sourceLine)) { c.font = `${10 * options.labelScale}px sans-serif`; c.fillText(`L${item.sourceLine}`, x + hw + 2, y); }
    }
    c.restore(); return { canvas: tile, pixels: tile.width * tile.height };
  };
  const paint = () => {
    if (!open) return;
    if (!available() || e.session !== snapshot.session || e.chart !== snapshot.chart || e.session?.largeDocument) { hide(); return; }
    const s = e.session, line = s?.line ?? e.chart?.judgeLineList?.[s?.lineIndex];
    updateLines();
    const lines = [...(e.chart?.judgeLineList ?? [])]; if (line) lines[s.lineIndex ?? 0] = line;
    const indices = [...selectedLines].filter(i => lines[i]);
    const next = [s, e.chart, s?.lineIndex, e.tempo ?? s?.tempo, ...indices.flatMap(i => [i, lines[i], lines[i].notes, lines[i].notes?.length ?? 0, lines[i].bpmfactor]), line?.bpmfactor];
    if (dirty || !same(key, next) || key?.length !== next.length) { model = buildLineScrollModel(mergeLineNotes(lines, indices, s?.lineIndex ?? 0, e.tempo ?? s?.tempo), options); key = next; dirty = false; clearTiles(); title.textContent = `线 ${Number(s?.lineIndex ?? 0) + 1} · 配置缩略图 · 合并 ${indices.length} 线`; }
    const width = Math.max(1, stage.clientWidth || 800), height = Math.max(4, stage.clientHeight || 600);
    const ratio = Math.max(.1, Math.min(2, globalThis.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / 2 / (width * height))));
    const cw = Math.max(1, Math.floor(width * ratio)), ch = Math.max(1, Math.floor(height * ratio));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; clearTiles(); }
    const seconds = typeof e.chartSeconds === 'function' ? e.chartSeconds() : s?.editSeconds ?? 0;
    const beat = (e.tempo ?? s?.tempo)?.beat?.(seconds, line?.bpmfactor ?? 1) ?? 0;
    const range = visibleStripRange(model, beat, width, height, options), c = canvas.getContext('2d'); if (!c) return;
    c.setTransform(cw / width, 0, 0, ch / height, 0, 0); c.globalAlpha = 1; c.fillStyle = '#10161e'; c.fillRect(0, 0, width, height);
    let backgroundReady = options.backgroundMask;
    if (!options.backgroundMask) {
      const renderer = e.preview?.visible ? e.preview : e.realtimePreview?.visible ? e.realtimePreview : null;
      const source = renderer?.canvas;
      if (source && source !== canvas && source.width > 0 && source.height > 0 && !source.closest?.('.rpp-line-scroll')) {
        c.drawImage(source, 0, 0, width, height); backgroundReady = true;
        // Shader and overlay are host-owned live surfaces; never capture this overlay itself.
        for (const layer of [renderer.shaderCanvas, renderer.overlayCanvas]) if (layer && layer !== canvas && layer.width > 0 && layer.height > 0 && layer.style?.visibility === 'visible' && !layer.closest?.('.rpp-line-scroll')) c.drawImage(layer, 0, 0, width, height);
        c.fillStyle = `rgba(0,0,0,${options.dimAmount})`; c.fillRect(0, 0, width, height);
      }
    }
    const budget = MAX_PIXELS - cw * ch, perTile = budget / Math.max(1, range.strips.length);
    for (const index of range.strips) {
      let tile = tiles.get(index);
      if (tile) { tiles.delete(index); tiles.set(index, tile); }
      else {
        tile = makeTile(index, range, ratio, perTile); if (!tile) continue;
        while (tiles.size && (tiles.size >= Math.max(20,range.strips.length+2) || tilePixels + tile.pixels > budget)) { const first = tiles.keys().next().value, stale = tiles.get(first); tilePixels -= stale.pixels; stale.canvas.width = stale.canvas.height = 0; tiles.delete(first); }
        tiles.set(index, tile); tilePixels += tile.pixels;
      }
      const p = stripProjection(range, index); c.drawImage(tile.canvas, p.left, 0, options.stripWidth, height);
      if (index === range.currentStrip) { c.fillStyle = '#70aaff24'; c.fillRect(p.left, range.top, options.stripWidth, range.bottom - range.top); c.strokeStyle = '#78efb0'; c.lineWidth = 2; c.beginPath(); c.moveTo(p.left, p.y(beat)); c.lineTo(p.right, p.y(beat)); c.stroke(); }
    }
    const duration = e.audio?.duration, audioTime = e.audio?.time;
    progress.value = Number.isFinite(duration) && duration > 0 && Number.isFinite(audioTime) ? Math.max(0, Math.min(1, audioTime / duration)) : range.progress;
    status.textContent = `${model.items.length.toLocaleString()} 个音符 · ${Number(range.currentBeat.toFixed(3))} 拍${model.invalid ? ` · ${model.invalid} 个无效音符已跳过` : ''}${model.items.length ? '' : ' · 所选线为空'}${backgroundReady ? '' : ' · 请开启宿主预览以显示真实背景'}`;
  };
  const schedule = () => { if (!open || raf != null) return; if (globalThis.requestAnimationFrame) raf = globalThis.requestAnimationFrame(() => { raf = null; paint(); }); else paint(); };
  const sync = () => {
    entry.hidden = !available(); if (!available()) { hide(); return; }
    const nextOptions = loadOptions();
    if (JSON.stringify(nextOptions) !== JSON.stringify(options)) { options = nextOptions; dirty = true; clearTiles(); }
    for (const [key, input] of inputs) { if (BOOL_FIELDS.includes(key)) input.checked = options[key]; else input.value = String(options[key]); }
    if (open) paint();
  };
  entry.onclick = event => {
    event.stopPropagation(); if (open) return hide(); if (!available()) return;
    if (e.session?.largeDocument) return api.notify?.('磁盘大谱使用分页加载，暂不支持完整配置缩略图。', 'warning');
    if (e.interactionBusy || e.timeline?.drag || e.timeline?.eventInteraction?.drag || e.directPlacement?.active || e.spatialTool?.enabled || e.noiseEditor?.active || e.globalEvents?.active || e.quickCurve?.active || doc.querySelector('dialog[open]')) return api.notify?.('请先结束当前编辑操作或退出专用工具', 'warning');
    snapshot = { session: e.session, chart: e.chart, pane: e.activePane, timeline: e.timeline, hoverArea: e.timeline?.hoverArea, inspectorScroll: inspector.scrollTop };
    inspector.scrollTop = 0;
    if (e.timeline) e.timeline.hoverArea = '';
    lastLineIndex = null; selectedLines.clear(); lineListKey = null;
    e.activatePane?.('chart'); open = true; view.hidden = panel.hidden = false;
    stage.setAttribute('data-rpp-scroll', ''); inspector.setAttribute('data-rpp-scroll', ''); entry.setAttribute('aria-expanded', 'true');
    paint(); offFrame = api.onFrame?.(schedule); e.invalidate?.();
  };
  close.onclick = () => { hide(); entry.focus(); };
  const save = () => {
    const raw = {};
    for (const [key, input] of inputs) {
      input.setCustomValidity('');
      if (BOOL_FIELDS.includes(key)) { raw[key] = input.checked; continue; }
      const value = Number(input.value), field = FIELDS.find(f => f[0] === key);
      if (!input.value.trim() || !Number.isFinite(value) || field[2] != null && value < field[2] || field[3] != null && value > field[3]) { input.setCustomValidity('请输入有效范围内的有限数值'); input.reportValidity(); return; }
      raw[key] = value;
    }
    if (!(raw.minX < raw.maxX)) { inputs.get('maxX').setCustomValidity('最大值必须大于最小值'); inputs.get('maxX').reportValidity(); return; }
    options = lineScrollOptions(raw); dirty = true; clearTiles(); settings.setValue('lineScrollOptions', JSON.stringify(options)); schedule();
  };
  for (const input of inputs.values()) { input.onchange = save; input.oninput = () => input.setCustomValidity(''); }
  const offInput = api.hook?.('input:before', payload => {
    if (!open) return;
    const event = payload.event, target = event.target;
    // UI/dialogs have their own shortcuts. Do not turn an independent view into a global input lock.
    if (doc.querySelector('dialog[open]') || target?.closest?.('dialog,.rpp-line-scroll-controls,.transport,button,a,input,select,textarea,[contenteditable="true"]')) return;
    const inStage = target === stage || target?.closest?.('.stage');
    const keyboard = event.type === 'keydown' || event.type === 'keyup';
    if (keyboard) {
      if (target !== doc.body && !inStage) return;
      if ((event.code === 'Space' || event.key === ' ') && !event.ctrlKey && !event.altKey && !event.metaKey) return;
      // SwitchLine's modifiers are host-configurable. Forward modifier+digits (and modifier release) unchanged.
      if (/^\d$/.test(event.key ?? '') && (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) || /^(Control|Shift|Alt|Meta)$/.test(event.key ?? '')) return;
      if (event.key === 'Escape') { if (event.type === 'keydown') hide(); return; }
      const key = String(event.key ?? '').toLowerCase();
      const dangerous = ['delete', 'backspace'].includes(key) || /^[a-z0-9]$/.test(key) && !(event.ctrlKey || event.metaKey) || (event.ctrlKey || event.metaKey) && ['x', 'v', 'z', 'y', 'a'].includes(key);
      if (dangerous) payload.handled = true;
      return;
    }
    if (inStage && ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'drop', 'dragstart', 'wheel'].includes(event.type)) payload.handled = true;
  }, 2000);
  const offs = [settings.onChange?.(sync), api.on?.('editor:state', sync), api.on?.('editor:chart', () => { dirty = true; schedule(); }), offInput];
  const resize = () => { clearTiles(); schedule(); }; globalThis.addEventListener?.('resize', resize); sync();
  return () => { if (disposed) return; hide(); disposed = true; for (const off of offs.reverse()) off?.(); globalThis.removeEventListener?.('resize', resize); for (const input of inputs.values()) input.onchange = input.oninput = null; for (const row of lineList.children) for (const input of row.children) input.onchange = null; selectionMode.onchange = null; entry.onclick = close.onclick = null; view.remove(); panel.remove(); entry.remove(); style.remove(); };
}
