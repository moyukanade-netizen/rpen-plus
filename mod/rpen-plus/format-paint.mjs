import { beatValue } from '@rpen/core/beat.mjs';
import { assertChart } from '@rpen/core/chart.mjs';
import { selectedEventEntries, eventListAt, chartWithEventLists } from '@rpen/application/event-commands.mjs';

export function copyEventFormats(entries) {
  const groups = new Map();
  for (const { type, event, lineIndex = 0 } of entries) {
    if (type === 'paintEvents') throw Error('格式刷暂不支持着色器事件');
    if (!groups.has(lineIndex)) groups.set(lineIndex, new Map());
    const tracks = groups.get(lineIndex);
    if (!tracks.has(type)) tracks.set(type, []);
    tracks.get(type).push(structuredClone(event));
  }
  for (const tracks of groups.values()) for (const list of tracks.values()) list.sort(byStart);
  return groups;
}

const byStart = (a,b) => beatValue(a.startTime) - beatValue(b.startTime);

// Preserve arbitrary beat subdivisions without snapping to a fixed denominator.
function shiftedEnd(target, source) {
  const beats = [target.startTime, source.endTime, source.startTime];
  let n = 0n, d = 1n;
  for (const [i, beat] of beats.entries()) {
    beatValue(beat);
    const [whole, part, denominator] = beat.map(BigInt);
    n = n * denominator + (i === 2 ? -1n : 1n) * (whole * denominator + part) * d;
    d *= denominator;
  }
  const remainder = (n % d + d) % d;
  let gcd = d, r = remainder;
  while (r) [gcd, r] = [r, gcd % r];
  const result = [(n - remainder) / d, remainder / gcd, d / gcd].map(Number);
  beatValue(result);
  return result;
}

export function replaceEventFormats(session, entries, source) {
  const lines = new Map();
  let removed = 0, inserted = 0, skipped = 0, overlaps = 0;
  const samples = [...source.keys()].sort((a,b) => a-b).map(key => source.get(key));
  const targetsByType = new Map();
  for (const {type, lineIndex} of entries) {
    if (!targetsByType.has(type)) targetsByType.set(type, new Set());
    targetsByType.get(type).add(lineIndex);
  }
  const mapping = new Map();
  for (const [type, targets] of targetsByType) {
    const groups = samples.filter(tracks => tracks.has(type));
    if (!groups.length) continue;
    if (groups.length > 1 && groups.length !== targets.size) {
      throw Error(`${type} 有 ${groups.length} 条来源线，请选择相同数量的同类型目标线（当前 ${targets.size} 条）`);
    }
    mapping.set(type, new Map([...targets].sort((a,b) => a-b).map((line, i) => [line, groups[groups.length === 1 ? 0 : i].get(type)])));
  }
  for (const { type, lineIndex, index } of entries) {
    if (!mapping.has(type)) { skipped++; continue; }
    if (!lines.has(lineIndex)) lines.set(lineIndex, new Map());
    const tracks = lines.get(lineIndex);
    if (!tracks.has(type)) tracks.set(type, new Set());
    tracks.get(type).add(index);
  }
  let chart = session.chart;
  for (const [lineIndex, tracks] of lines) {
    const updates = new Map();
    for (const [type, indices] of tracks) {
      const original = eventListAt(session, lineIndex, type);
      if ([...indices].some(index => !original[index])) throw Error('目标事件已变更，请重新选择');
      const formats = mapping.get(type).get(lineIndex);
      const ordered = [...indices].sort((a,b) => byStart(original[a],original[b]) || a-b);
      const updated = original.slice(), incoming = new Set();
      ordered.forEach((index, position) => {
        const target = original[index], sample = formats[position % formats.length];
        const copy = structuredClone(sample);
        copy.startTime = [...target.startTime];
        copy.endTime = shiftedEnd(target, sample);
        if (Object.hasOwn(target, '_rpeCollabId')) copy._rpeCollabId = target._rpeCollabId;
        else delete copy._rpeCollabId;
        updated[index] = copy;
        incoming.add(copy);
      });
      removed += indices.size;
      inserted += indices.size;
      // Sort only for overlap diagnostics; keep chart indices and unselected events intact.
      const merged = updated.slice().sort(byStart);
      let end = -Infinity, pastedEnd = -Infinity;
      for (const event of merged) {
        const left = beatValue(event.startTime), right = beatValue(event.endTime);
        const pasted = incoming.has(event);
        if (left < (pasted ? end : pastedEnd)) overlaps++;
        end = Math.max(end, right);
        if (pasted) pastedEnd = Math.max(pastedEnd, right);
      }
      updates.set(type, updated);
    }
    chart = chartWithEventLists(chart, lineIndex, session.eventLayer, updates);
  }
  if (!removed) throw Error('所选目标中没有与源事件同类型的事件');
  assertChart(chart);
  return { chart, removed, inserted, skipped, overlaps };
}

export function installFormatPaint(api) {
  const editor = api.editor;
  const doc = document, win = window;
  const menu = doc.querySelector('#timeline-context-menu');
  if (!menu) return () => {};
  // Both packages have private module instances. Share only a provider queue,
  // never retain an unloaded package's API, event handlers or sampled events.
  const key = Symbol.for('rpen-plus.format-paint.providers.v1');
  const providers = menu[key] ??= new Set();
  let source = new Map(), owner = editor.session;
  const button = doc.createElement('button'), clear = doc.createElement('button');
  const tool = doc.createElement('button');
  button.dataset.rppFormatPaint = 'true';
  tool.dataset.rppFormatPaintTool = 'true';
  for (const item of [button, clear, tool]) {
    item.type = 'button'; item.hidden = item !== tool; item.dataset.modInteractive = 'true';
  }
  clear.textContent = '清除格式刷取样';
  // Classic owns page visibility and scaling. Its secondary container is the
  // second child, not the third (both pages) row. Use its native icon mask.
  const brush = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><g transform="rotate(38 20 20)" fill="white"><path fill-rule="evenodd" d="M16 5a4 4 0 0 1 8 0v10h6a2 2 0 0 1 2 2v5H8v-5a2 2 0 0 1 2-2h6ZM18.5 6a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z"/><path d="M8 24h24v9q0 2-2 2h-3l-1-6-1 6h-8l-1-8-1 8H8q-2 0-1-2Z"/></g></svg>`;
  const picture = `url("data:image/svg+xml,${encodeURIComponent(brush)}")`;
  let classic = false, observer, mounted = false, queued = false;
  function placeTool() {
    if (!mounted) return;
    const root = doc.documentElement;
    const layout = doc.querySelector('#rpe-classic-toolbar');
    classic = Boolean(layout && (root?.hasAttribute?.('data-rpe-classic-active') || root?.dataset?.editorSkin === 'rpe-classic'));
    const parent = classic ? layout.children[1] : doc.querySelector('.editor-toolbar');
    if (!parent) { tool.remove(); return; }
    if (tool.parentNode !== parent) {
      const mode = !classic && parent.querySelector('#toolbar-mode');
      parent.insertBefore(tool, mode && mode.parentNode === parent ? mode.nextSibling : null);
    }
    if (tool.style) tool.style.cssText = classic
      ? `--rc-x:402.4;--rc-y:17.8;--rc-w:40;--rc-h:40;--rc-picture:${picture};min-width:0;min-height:0;`
      : 'white-space:nowrap;flex-shrink:0;';
    sync();
  }
  function scheduleTool() {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; placeTool(); });
  }
  function sync() {
    if (owner !== editor.session) { owner = editor.session; source = new Map(); }
    button.textContent = source.size ? '取消格式刷' : '格式刷：复制所选事件';
    tool.className = classic ? `rc-icon rc-positioned${source.size ? ' rc-accent' : ''}` : (source.size ? 'active' : '');
    const label = classic ? '' : source.size ? '取消格式刷' : '格式刷';
    if (tool.textContent !== label) tool.textContent = label;
    tool.title = source.size ? '点选或框选目标自动刷入，按 Esc 或再次点击取消' : '复制所选事件，随后点选或框选目标自动刷入';
    tool.setAttribute('aria-label', button.textContent);
    tool.setAttribute('aria-pressed', String(Boolean(source.size)));
  }
  const available = () => owner?.focus === 'events' && !owner.largeDocument && !editor.home
    && editor.hasDocument !== false && !editor.globalEvents?.active && !editor.noiseEditor?.active;
  const refresh = event => {
    sync();
    const visible = available() && editor.timeline?.eventsCanvas?.contains(event.target);
    button.hidden = !visible || source.size > 0 || !selectedEventEntries(owner).length;
    clear.hidden = !visible || !source.size;
  };
  clear.onclick = () => { source = new Map(); menu.hidden = true; sync(); };
  tool.oncontextmenu = event => { event.preventDefault(); event.stopPropagation(); clear.onclick(); };
  tool.onclick = button.onclick = () => {
    menu.hidden = true;
    sync();
    if (source.size) { clear.onclick(); return; }
    try {
      if (!available() || editor.timeline.rectangleSelection?.() || editor.timeline.eventInteraction?.pending) throw Error('请先完成普通事件选区');
      const entries = selectedEventEntries(owner);
      if (!entries.length) throw Error('请先选择事件');
      source = copyEventFormats(entries);
      owner.eventSelection = new Set(); owner.multiEventSelection = new Map();
      sync(); owner.notify(); editor.invalidate();
      api.notify(`已取样 ${entries.length} 个事件；点选或框选目标自动刷入，Esc 取消`);
    } catch (error) { api.notify(error.message || String(error), 'warning'); }
  };
  function paint(session) {
    try {
      const entries = selectedEventEntries(session);
      if (!entries.length) return;
      const result = replaceEventFormats(session, entries, source);
      // Indices no longer refer to the same events after deleting and sorting.
      const originalChart = session.chart, beforeSelection = session.selectionState();
      const previous = session.eventSelection, previousMulti = session.multiEventSelection;
      session.eventSelection = new Set();
      session.multiEventSelection = new Map();
      try {
        if (session.commit('事件格式刷', result.chart, beforeSelection) === false) throw Error('未能应用格式刷');
      } catch (error) {
        if (session.chart === originalChart) {
          session.eventSelection = previous;
          session.multiEventSelection = previousMulti;
        }
        throw error;
      }
      editor.invalidate();
      api.notify(`已替换 ${result.removed} 个事件，粘贴 ${result.inserted} 个${result.skipped ? `；保留 ${result.skipped} 个不同类型事件` : ''}${result.overlaps ? `；存在 ${result.overlaps} 处时间重叠，已保留未选事件` : ''}`);
    } catch (error) { api.notify(error.message || String(error), 'warning'); }
  }
  const escape = event => {
    if (event.key !== 'Escape' || !source.size || event.isComposing || doc.querySelector('dialog[open]')) return;
    clear.onclick(); event.preventDefault(); event.stopImmediatePropagation();
  };
  let unpatch;
  function mount() {
    // EventInteraction.up completes clicks/strokes; Timeline.finishRectangle
    // completes the box on its second Shift+left or middle press. Ctrl+A has no event.
    unpatch = api.patch(editor.timeline, 'completeSelection', original => function(area, event, ...rest) {
      const session = editor.session, chart = session?.chart;
      const result = original.call(this, area, event, ...rest);
      if (area !== 'events' || !source.size) return result;
      sync();
      const pointer = (event?.type === 'pointerup' && event.button === 0 && editor.timeline.eventsCanvas.contains(event.target))
        || (event?.type === 'pointerdown' && (event.button === 1 || event.button === 0 && event.shiftKey));
      if (pointer && source.size && owner === session && session.chart === chart && available()
          && !event.altKey && !event.metaKey && !doc.querySelector('dialog[open]') && !this.eventInteraction?.pending) paint(session);
      return result;
    });
    win.addEventListener('keydown', escape, true);
    mounted = true;
    menu.append(button, clear);
    placeTool();
    doc.addEventListener?.('rpen-editor-skin-changed', scheduleTool);
    if (win.MutationObserver && doc.documentElement) {
      observer = new win.MutationObserver(changes => {
        if (!tool.isConnected || changes.some(change => change.type === 'attributes' || [...change.addedNodes, ...change.removedNodes].some(node =>
          node.nodeType === 1 && (node.matches?.('#rpe-classic-toolbar,.editor-toolbar') || node.querySelector?.('#rpe-classic-toolbar,.editor-toolbar'))))) scheduleTool();
      });
      observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-editor-skin','data-rpe-classic-active'] });
      observer.observe(doc.querySelector('.transport')?.parentElement ?? doc.body, { childList: true, subtree: true });
    }
    win.addEventListener('contextmenu', refresh, true);
  }
  providers.add(mount);
  if (providers.size === 1) mount();
  return () => {
    const active = providers.values().next().value === mount;
    if (!providers.delete(mount) || !active) return;
    mounted = false;
    observer?.disconnect();
    doc.removeEventListener?.('rpen-editor-skin-changed', scheduleTool);
    unpatch?.();
    win.removeEventListener('keydown', escape, true);
    win.removeEventListener('contextmenu', refresh, true);
    button.remove(); clear.remove(); tool.remove();
    if (providers.size) providers.values().next().value();
    else delete menu[key];
  };
}
