// Stable identifiers are persisted; labels are only used to present the tools.
export const CLASSIC_TOOL_PAIRS = [
  ['id:clipboard-history', 'id:bpm'],
  ['id:note-tracking-tool', 'id:metadata'],
  ['id:collaboration-tool', 'pane:lines'],
  ['id:diagnose', 'id:audio-analysis-tool'],
];
export function classicToolKey(node) {
  if (node.hasAttribute?.('data-rpen-plus')) return null;
  const id = node.getAttribute?.('id');
  if (id && !/^rpe-classic-home-(prev|next)$/.test(id) && id !== 'rpe-classic-back') return 'id:' + id;
  const pane = node.getAttribute?.('data-pane');
  return pane ? 'pane:' + pane : null;
}
export function classicDefaultOrder(keys) {
  const order = [...keys];
  for (const [a, b] of CLASSIC_TOOL_PAIRS) {
    const ai = order.indexOf(a), bi = order.indexOf(b);
    if (ai !== -1 && bi !== -1) [order[ai], order[bi]] = [order[bi], order[ai]];
  }
  return order;
}
export function readClassicToolOrder(value) {
  try {
    const parsed = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) && parsed.length <= 1000 && parsed.every(key => typeof key === 'string' && /^(id|pane):.+/.test(key)) ? [...new Set(parsed)] : [];
  } catch { return []; }
}
export function resolveClassicToolOrder(defaults, saved) {
  const known = new Set(defaults), result = saved.filter(key => known.has(key));
  return [...new Set(result), ...defaults.filter(key => !result.includes(key))];
}
function children(node) { return [...(node?.children ?? [])]; }
function toolsIn(home) {
  const found = [], seen = new Set();
  function visit(parent) {
    for (const slot of children(parent)) {
      if (slot.matches?.('.rc-home-slot[data-rc-page]')) {
        for (const node of children(slot)) {
          if ((node.tagName?.toLowerCase() ?? node.tag) !== 'button') continue;
          const key = classicToolKey(node);
          if (key && !seen.has(key)) { seen.add(key); found.push({ node, slot, key }); }
        }
      } else visit(slot);
    }
  }
  visit(home); return found;
}
export function installClassicToolLayout(api, settings, requestRefresh = () => {}) {
  const doc = globalThis.document;
  let home = null, entries = [], disposed = false, enabled = false, dialog = null;
  function close() { const owned = dialog; dialog = null; owned?.remove(); }
  function restore() {
    for (const entry of entries) {
      // A skin can reclaim its native controls before removing its home. Never
      // pull those controls back into a detached home or revive removed tools.
      if (entry.anchor.isConnected && entry.node.isConnected && entry.node.parentNode === entry.destination)
        entry.anchor.before(entry.node);
      entry.anchor.remove();
    }
    entries = []; home = null;
  }
  function defaults() { return classicDefaultOrder(entries.map(entry => entry.key)); }
  function currentOrder() {
    return resolveClassicToolOrder(defaults(), readClassicToolOrder(settings?.value?.('classicToolOrder')));
  }
  function refresh(next) {
    if (disposed) return;
    enabled = next;
    const nextHome = next ? doc?.querySelector('#rpe-classic-home') : null;
    if (!nextHome) { close(); restore(); return; }
    const found = toolsIn(nextHome);
    const valid = home === nextHome && found.length === entries.length && entries.every(entry =>
      entry.anchor.isConnected && entry.anchor.parentNode === entry.slot &&
      entry.node.parentNode === entry.destination && found.some(tool => tool.node === entry.node && tool.key === entry.key));
    if (!valid) {
      close(); restore(); home = nextHome;
      entries = toolsIn(home).map(tool => {
        const anchor = doc.createComment('rpp-classic-tool-return'); tool.node.before(anchor);
        return { ...tool, anchor, destination: tool.slot };
      });
    }
    const byKey = new Map(entries.map(entry => [entry.key, entry]));
    currentOrder().forEach((key, index) => {
      const entry = byKey.get(key), target = entries[index];
      // Inserting only when necessary keeps the host and our observer quiet.
      if (entry.node.parentNode !== target.slot) target.anchor.after(entry.node);
      entry.destination = target.slot;
    });
  }
  function open() {
    if (disposed || !enabled || !home?.isConnected || !entries.length || !doc.createElement) {
      api.notify?.('请先启用 RPE Classic 经典布局优化适配，并切换到经典皮肤。', 'warning'); return;
    }
    close();
    const owned = doc.createElement('dialog'); dialog = owned;
    owned.dataset.rpenPlus = 'classic-tool-layout';
    owned.style.cssText = 'width:min(680px,90vw);max-height:85vh;overflow:auto;padding:24px;background:#20232b;color:#f5f6fa;border:1px solid #64748b;border-radius:12px;';
    const make = (tag, text) => { const node = doc.createElement(tag); if (text) node.textContent = text; return node; };
    const title = make('h2', '右侧工具自定义排布');
    const hint = make('p', '使用上移／下移调整顺序，保存后按原有槽位顺序跨页排布。恢复默认会采用 RPEN++ 的经典默认布局。');
    const list = make('ol'), status = make('p'); status.setAttribute('role', 'status');
    const actions = make('div'); actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:18px;';
    let draft = currentOrder(), useDefault = false;
    function button(text, click) { const node = make('button', text); node.type = 'button'; node.onclick = click; return node; }
    function render() {
      list.replaceChildren();
      draft.forEach((key, index) => {
        const entry = entries.find(tool => tool.key === key), slot = entries[index].slot;
        const row = make('li'); row.style.cssText = 'padding:7px 0;';
        const label = entry.node.getAttribute('aria-label') || entry.node.textContent?.trim() || entry.node.getAttribute('title') || key;
        const page = Number(slot.getAttribute('data-rc-page'));
        const position = entries.slice(0, index + 1).filter(tool => tool.slot.getAttribute('data-rc-page') === slot.getAttribute('data-rc-page')).length;
        const caption = make('span', label + '（第 ' + (Number.isFinite(page) ? page + 1 : '?') + ' 页 · 位置 ' + position + '）');
        caption.style.cssText = 'display:inline-block;width:70%;';
        function move(offset) {
          const to = index + offset; [draft[index], draft[to]] = [draft[to], draft[index]]; useDefault = false; render();
          list.children[to]?.querySelector(offset < 0 ? '[data-move="up"]' : '[data-move="down"]')?.focus();
        }
        const up = button('上移', () => move(-1)), down = button('下移', () => move(1));
        up.dataset.move = 'up'; down.dataset.move = 'down'; up.disabled = index === 0; down.disabled = index === draft.length - 1;
        up.setAttribute('aria-label', label + ' 上移'); down.setAttribute('aria-label', label + ' 下移');
        row.append(caption, up, down); list.append(row);
      });
    }
    const reset = button('恢复默认', () => { draft = defaults(); useDefault = true; render(); status.textContent = '已恢复默认顺序，点击保存后生效。'; });
    const cancel = button('取消', close);
    const save = button('保存', () => {
      try { settings.setValue('classicToolOrder', JSON.stringify(useDefault ? [] : draft)); requestRefresh(); close(); }
      catch (error) { status.textContent = error.message; }
    });
    actions.append(reset, cancel, save); owned.append(title, hint, list, status, actions);
    owned.addEventListener('close', () => { if (dialog === owned) close(); });
    owned.addEventListener('cancel', event => { event.preventDefault(); close(); });
    doc.body.append(owned); render();
    try { owned.showModal(); } catch (error) { close(); throw error; }
  }
  const offOpen = api?.on?.('mod:' + api.id + ':classic-layout:open', open);
  const offSettings = settings?.onChange?.(key => { if (key === 'classicToolOrder') requestRefresh(); });
  return {
    refresh, open,
    dispose() { if (disposed) return; disposed = true; close(); restore(); if (typeof offOpen === 'function') offOpen(); if (typeof offSettings === 'function') offSettings(); },
  };
}
