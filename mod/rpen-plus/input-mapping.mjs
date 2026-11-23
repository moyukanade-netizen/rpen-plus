import { selectedEvents, eventListAt } from '@rpen/application/event-commands.mjs';
const DEFAULT_MAPPING = '{"q":"6","w":"7"}';
const SETTING = 'inputMapping';
const CURVE_IDS = new Set(['curve-start-time', 'curve-end-time']);
export function validateInputMapping(raw) {
  if (typeof raw === 'string' && raw.length > 16384) throw Error('输入映射配置过长');
  const map = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!map || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > 94) throw Error('输入映射须为 JSON 对象，最多 94 项');
  if (typeof raw === 'string') {
    const keys = new Set();
    for (const match of raw.matchAll(/"((?:\\.|[^"\\])*)"\s*:/g)) {
      const key = JSON.parse('"' + match[1] + '"').toLowerCase();
      if (keys.has(key)) throw Error('映射键重复：' + key);
      keys.add(key);
    }
  }
  const result = Object.create(null);
  for (const [source, target] of Object.entries(map)) {
    const key = source.toLowerCase();
    if (!/^[!-~]$/.test(source) || typeof target !== 'string' || !/^[0-9.+\-/:]{1,8}$/.test(target)) throw Error('映射键须为单个 ASCII 字符，结果限数字、点、正负号、冒号或斜杠（最多 8 字符）');
    if (Object.hasOwn(result, key)) throw Error('映射键大小写重复：' + source);
    result[key] = target;
  }
  return result;
}
function hasSelectedTextEvent(editor) {
  const session = editor?.session;
  if (session?.eventSelection) {
    if (session.multiLineActive && session.multiLineMode === 'events') {
      return [...(session.multiEventSelection ?? new Map())].some(([lineIndex, keys]) => [...keys].some(key => {
        const [type, index] = String(key).split(':');
        return type === 'textEvents' && !!eventListAt(session, lineIndex, type)?.[Number(index)];
      }));
    }
    return selectedEvents(session).some(entry => entry.type === 'textEvents');
  }
  return editor?.timeline?.eventType === 'textEvents';
}
export function isInputMappingTarget(input, editor) {
  if (input?.tagName !== 'INPUT' || input.disabled || input.readOnly || input.isContentEditable || input.closest?.('[inert],[contenteditable="true"],.rpp,[data-rpen-plus]')) return false;
  const type = (input.type || 'text').toLowerCase();
  if (type !== 'number' && type !== 'text') return false;
  const field = input.dataset?.rpenField;
  if (input.closest?.('#event-properties') && ['start', 'end'].includes(field) && hasSelectedTextEvent(editor)) return false;
  const curve = CURVE_IDS.has(input.id) && !!input.closest?.('#curve-editor');
  if (input.closest?.('dialog,[role="dialog"],[aria-modal="true"]') && !curve && !input.closest?.('#curve-editor')) return false;
  if (type === 'number') return true;
  return curve || input.id === 'seek-beat' || input.classList?.contains('numeric-expression-number') ||
    ['decimal', 'numeric'].includes(input.inputMode) || input.dataset?.numericExpression === 'beat' || !!input.closest?.('.beat-input-wrap') ||
    (['time', 'startTime', 'endTime'].includes(field) && !!input.closest?.('#properties,#event-properties'));
}
export function translateInputKey(event, mapping) {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented || !/^[!-~]$/.test(event.key || '')) return null;
  return mapping[event.key.toLowerCase()] ?? null;
}
export function insertMappedText(input, text, root = input.ownerDocument) {
  if (root?.activeElement !== input) return false;
  const previous = input.value;
  let delivered = false;
  const onInput = () => { delivered = true; };
  input.addEventListener('input', onInput);
  try {
    const inserted = root.execCommand?.('insertText', false, text);
    if (inserted || delivered || input.value !== previous) return true;
  } catch {} finally { input.removeEventListener('input', onInput); }
  if (!Number.isInteger(input.selectionStart) || !Number.isInteger(input.selectionEnd) || typeof input.setRangeText !== 'function') return false;
  input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
  const Input = root.defaultView?.InputEvent ?? globalThis.InputEvent;
  input.dispatchEvent(new Input('input', { bubbles: true, inputType: 'insertText', data: text }));
  return true;
}
const QUICK_DIGITS = ['5', '6', '7', '8', '9', '0'];
const QUICK_OUTPUT = /^[0-9.+\-/:]{1,8}$/;
const keyLabel = key => key.toUpperCase();

function createMappingDialog(root, settings, onDispose) {
  const make = (tag, text = '') => { const node = root.createElement(tag); node.textContent = text; return node; };
  const button = (text, action) => { const node = make('button', text); node.type = 'button'; if (action) node.dataset.action = action; return node; };
  const dialog = make('dialog'); dialog.dataset.modInteractive = ''; dialog.dataset.rpenPlus = 'input-mapping';
  dialog.setAttribute('aria-label', 'RPEN++ 输入映射设置');
  dialog.style.cssText = 'box-sizing:border-box;width:min(640px,calc(100vw - 28px));max-height:calc(100dvh - 28px);overflow:hidden;padding:0;';
  const shell = make('div'), header = make('header'), scroll = make('div'), footer = make('footer');
  shell.style.cssText = 'display:flex;flex-direction:column;max-height:min(840px,calc(100dvh - 30px));';
  header.style.cssText = 'flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:16px 20px;border-bottom:1px solid #8885;';
  const title = make('h2', '输入映射'); title.style.margin = '0';
  scroll.dataset.mappingScroll = ''; scroll.style.cssText = 'flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px 20px;';
  footer.style.cssText = 'flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 20px;border-top:1px solid #8885;';
  const toggle = button('切换到 JSON 编辑', 'switch-view'), quick = make('section'), advanced = make('section');
  quick.dataset.mappingPage = 'quick'; advanced.dataset.mappingPage = 'json';
  header.append(title, toggle);
  const status = make('p'), draftNotice = make('p'); status.setAttribute('role', 'status'); status.style.cssText = 'margin:0;overflow-wrap:anywhere';
  const label = make('label', '按键映射（JSON）'), area = make('textarea');
  area.rows = 9; area.style.cssText = 'display:block;width:100%;box-sizing:border-box;font-family:monospace';
  area.setAttribute('aria-label', '输入映射 JSON'); area.spellcheck = false; label.append(area);
  const save = button('保存'), reset = button('放弃草稿并载入当前配置'), overwrite = button('用草稿覆盖外部更改'), close = button('关闭');
  advanced.append(make('p', '例如 {"q":"6","w":"7"}。两页共享同一份映射。'), label, save, reset, overwrite);
  const rowsHost = make('div'), add = button('新增映射', 'add');
  rowsHost.dataset.mappingRows = ''; rowsHost.style.cssText = 'display:grid;gap:12px;margin:12px 0 18px;';
  const quickNotice = make('p'); quickNotice.setAttribute('aria-live', 'polite');
  const keepQuick = button('保留快捷草稿'), discardQuick = button('放弃快捷草稿并载入当前配置');
  quick.append(make('p', '左侧录制单个来源键；右侧填写 1～8 个数字或 . + - : /。回车或离开结果框时保存；空行不生效。'), quickNotice, keepQuick, discardQuick, rowsHost, add);
  scroll.append(make('p', '只对数字与拍数输入生效；普通文字、文字事件内容、组合键、输入法和粘贴不映射。'), draftNotice, quick, advanced);
  footer.append(status, close); shell.append(header, scroll, footer); dialog.append(shell);

  let closed = false, json = false, recording = null, baseRaw, baseText = '', writing = false, invalid = false;
  let quickConflict = false, rowsRaw;
  const listeners = [], rows = [];
  const listen = (target, type, fn) => { target.addEventListener(type, fn); listeners.push(() => target.removeEventListener(type, fn)); };
  const current = () => settings.value(SETTING) ?? DEFAULT_MAPPING;
  const dirty = () => area.value !== baseText;
  const load = raw => {
    baseRaw = raw;
    try { baseText = JSON.stringify(validateInputMapping(raw), null, 2); }
    catch { baseText = String(raw); }
    area.value = baseText;
    baseText = area.value; // Match the textarea's normalized line endings.
  };
  const makeRow = (source, value, saved) => {
    const el = make('div'), record = button('', 'record'), output = make('input'), remove = button('移除', 'remove');
    el.dataset.mappingRow = '';
    el.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) minmax(74px,1fr) auto;align-items:center;gap:10px;min-height:64px;padding:10px;border:1px solid #8885;border-radius:6px;';
    record.style.cssText = 'min-height:40px;min-width:0;white-space:normal;overflow-wrap:anywhere;';
    output.type = 'text'; output.maxLength = 8; output.spellcheck = false; output.autocomplete = 'off';
    output.dataset.action = 'output'; output.value = value; output.placeholder = '输入结果';
    output.style.cssText = 'box-sizing:border-box;width:100%;min-width:0;min-height:40px;padding:7px 8px;font:inherit;';
    el.append(record, output, remove);
    const row = { el, record, output, remove, source, saved, savedSource: saved === null ? '' : source, seed: saved === null ? value : '' };
    rowsHost.append(el); return row;
  };
  const initialRows = map => {
    const entries = Object.entries(map);
    for (const digit of QUICK_DIGITS) {
      const group = entries.filter(([, value]) => value === digit);
      if (!group.length) rows.push(makeRow('', digit, null));
      else for (const [source, value] of group) rows.push(makeRow(source, value, value));
    }
    for (const [source, value] of entries) if (!QUICK_DIGITS.includes(value)) rows.push(makeRow(source, value, value));
  };
  const parseCurrent = () => {
    try { const map = validateInputMapping(current()); invalid = false; return map; }
    catch { invalid = true; return Object.create(null); }
  };
  const rowDirty = row => row.source !== row.savedSource || row.output.value !== (row.saved ?? row.seed);
  const quickDirty = () => rows.some(rowDirty);
  const syncRows = (map, keepDrafts = false) => {
    recording = null;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i], keep = keepDrafts && rowDirty(row), key = row.savedSource;
      if (row.saved === null) {
        if (!keepDrafts) { row.source = ''; row.output.value = row.seed; row.output.removeAttribute('aria-invalid'); }
        continue;
      }
      if (Object.hasOwn(map, key)) {
        const value = map[key];
        if (!keep) { row.source = key; row.output.value = value; row.output.removeAttribute('aria-invalid'); }
        row.saved = value;
        delete map[key];
      } else if (keep) {
        row.saved = null; row.savedSource = ''; row.seed = '';
      } else { row.el.remove(); rows.splice(i, 1); }
    }
    for (const [source, value] of Object.entries(map)) rows.push(makeRow(source, value, value));
  };
  const reconcileRows = () => {
    if (current() === rowsRaw) return;
    const map = parseCurrent();
    recording = null;
    if (quickDirty()) quickConflict = true;
    if (!invalid) { syncRows(map, quickConflict); rowsRaw = current(); }
  };
  const refresh = () => {
    const raw = current();
    reconcileRows();
    if (!dirty() && raw !== baseRaw) load(raw);
    const pending = dirty(), conflict = pending && raw !== baseRaw;
    draftNotice.textContent = conflict ? '外部配置已更改，JSON 草稿已保留。请在 JSON 页选择覆盖或载入当前配置。' :
      pending ? 'JSON 有未保存草稿，已原样保留。请先保存或放弃草稿，再使用快捷编辑。' :
      invalid ? '当前配置无效，请切换到 JSON 修正。' : '';
    draftNotice.hidden = !draftNotice.textContent;
    save.disabled = !pending || conflict;
    reset.hidden = !pending; overwrite.hidden = !conflict;
    quick.hidden = json; advanced.hidden = !json;
    toggle.textContent = json ? '切换到快捷添加' : '切换到 JSON 编辑';
    const hasQuickDraft = quickDirty();
    quickNotice.textContent = quickConflict ? '当前配置已更改，快捷草稿原样保留。请选择保留草稿或放弃草稿并载入。' :
      hasQuickDraft ? '快捷草稿尚未保存。可继续修改、回车保存完整有效的行，或放弃草稿。' : '';
    quickNotice.hidden = !quickNotice.textContent;
    keepQuick.hidden = !quickConflict;
    keepQuick.disabled = invalid;
    discardQuick.hidden = !hasQuickDraft && !quickConflict;
    discardQuick.disabled = invalid;
    const quickLocked = pending || invalid || quickConflict;
    add.disabled = quickLocked || rows.length >= 100;
    for (const row of rows) {
      const armed = recording === row, source = row.source ? keyLabel(row.source) : '未映射';
      row.el.dataset.source = row.source;
      row.record.disabled = row.output.disabled = row.remove.disabled = quickLocked;
      row.record.textContent = armed ? '取消录制' : `${source} · 录制按键`;
      row.record.setAttribute('aria-pressed', String(armed));
      row.record.setAttribute('aria-label', armed ? '取消录制' : `录制来源键（${source}）`);
      row.output.setAttribute('aria-label', `映射结果（${source}）`);
      row.remove.setAttribute('aria-label', `移除此行（${source}）`);
    }
  };
  const stopRecording = (message = '') => {
    if (!recording) return;
    recording = null; refresh(); status.textContent = message;
  };
  const write = (map, quickWrite = true) => {
    const normalized = JSON.stringify(validateInputMapping(map));
    writing = true;
    try { settings.setValue(SETTING, normalized); } finally { writing = false; }
    if (quickWrite) rowsRaw = current();
    load(current()); status.textContent = '已保存';
  };
  const saveRow = (row, source) => {
    refresh();
    if (json || dirty() || invalid || quickConflict || !rows.includes(row)) return false;
    const output = row.output.value;
    if (source && rows.some(other => other !== row && other.source === source)) {
      const other = rows.find(item => item !== row && item.source === source);
      status.textContent = `${keyLabel(source)} 已${other.saved === null ? '在另一行待绑定' : `映射到 ${other.saved}`}，不会覆盖。`;
      return false;
    }
    try {
      const map = validateInputMapping(current());
      if (source && Object.hasOwn(map, source) && source !== row.savedSource) {
        status.textContent = `${keyLabel(source)} 已映射到 ${map[source]}，不会覆盖。`; return false;
      }
      if (!QUICK_OUTPUT.test(output)) {
        row.source = source;
        if (output || row.saved !== null) {
          row.output.setAttribute('aria-invalid', 'true');
          status.textContent = '结果须为 1～8 个数字、点、正负号、冒号或斜杠。快捷草稿已保留。';
        } else {
          row.output.removeAttribute('aria-invalid'); status.textContent = '请填写结果后保存。';
        }
        refresh(); return true;
      }
      row.output.removeAttribute('aria-invalid');
      if (!source) { status.textContent = '请录制来源键后保存。'; return true; }
      if (source === row.savedSource && row.saved === output) { row.source = source; refresh(); status.textContent = '映射未改动'; return true; }
      row.source = source;
      if (row.saved !== null) delete map[row.savedSource];
      map[source] = output;
      write(map); row.savedSource = source; row.saved = output; refresh(); return true;
    } catch (error) { refresh(); status.textContent = error.message; return false; }
  };
  const saveDraft = allowOverwrite => {
    refresh();
    if (!dirty() || (!allowOverwrite && baseRaw !== current())) return;
    try { write(validateInputMapping(area.value), false); refresh(); }
    catch (error) { status.textContent = error.message; }
  };
  const setMode = next => {
    stopRecording(); json = next; status.textContent = ''; scroll.scrollTop = 0; refresh();
    (json ? area : toggle).focus();
  };
  const owner = {
    dialog,
    cancelRecording() { stopRecording('已取消录制'); },
    record(event) {
      if (!recording) return false;
      if (closed || !dialog.open || json || recording.record.disabled || root.activeElement !== recording.record || event.target !== recording.record) {
        owner.cancelRecording(); return false;
      }
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.repeat || event.isComposing || event.keyCode === 229) return true;
      if (event.key === 'Escape') { owner.cancelRecording(); return true; }
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !/^[!-~]$/.test(event.key || '')) {
        status.textContent = '请按单个 ASCII 键，不使用组合键；按 Esc 取消'; return true;
      }
      const row = recording;
      if (saveRow(row, event.key.toLowerCase())) { recording = null; refresh(); }
      return true;
    },
    dispose() {
      if (closed) return;
      closed = true; recording = null;
      for (const off of listeners.splice(0).reverse()) off?.();
      if (dialog.open) dialog.close();
      dialog.remove(); onDispose();
    },
  };
  const requestClose = () => {
    if (dirty()) { setMode(true); status.textContent = 'JSON 有未保存草稿，请先保存或明确放弃，再关闭。'; return; }
    if (quickDirty() || quickConflict) { setMode(false); status.textContent = '快捷映射有未保存草稿，请先保存或明确放弃，再关闭。'; return; }
    owner.dispose();
  };
  rowsRaw = current(); load(rowsRaw); initialRows(parseCurrent()); refresh();
  listen(toggle, 'click', () => setMode(!json));
  listen(add, 'click', () => {
    refresh();
    if (json || dirty() || invalid || quickConflict || rows.length >= 100) return;
    stopRecording(); const row = makeRow('', '', null); rows.push(row); refresh(); row.output.focus();
  });
  const actionRow = (target, field) => rows.find(row => row[field] === target);
  listen(rowsHost, 'click', event => {
    const action = event.target.closest?.('button[data-action]');
    if (!action) return;
    refresh();
    if (!dialog.open || action.disabled || json || dirty() || invalid || quickConflict) return;
    if (action.dataset.action === 'record') {
      const row = actionRow(action, 'record'); if (!row) return;
      if (recording === row) { owner.cancelRecording(); return; }
      recording = row; refresh(); action.focus();
      status.textContent = '请按一个来源键（Esc 取消）';
    } else if (action.dataset.action === 'remove') {
      const row = actionRow(action, 'remove'); if (!row) return;
      stopRecording();
      try {
        if (row.saved !== null) {
          const map = validateInputMapping(current()); delete map[row.savedSource]; write(map);
        }
        rows.splice(rows.indexOf(row), 1); row.el.remove(); refresh(); add.focus();
      } catch (error) { status.textContent = error.message; }
    }
  });
  listen(dialog, 'focusout', event => { if (recording && event.target === recording.record) owner.cancelRecording(); });
  listen(dialog, 'focusin', event => { if (recording && event.target !== recording.record) owner.cancelRecording(); });
  listen(rowsHost, 'input', event => { if (actionRow(event.target, 'output')) refresh(); });
  const commitOutput = event => { const row = actionRow(event.target, 'output'); if (row) saveRow(row, row.source); };
  listen(rowsHost, 'change', commitOutput);
  listen(rowsHost, 'keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || !actionRow(event.target, 'output')) return;
    event.preventDefault(); event.stopPropagation(); commitOutput(event);
  });
  listen(area, 'input', () => { status.textContent = ''; refresh(); });
  listen(save, 'click', () => saveDraft(false));
  listen(overwrite, 'click', () => saveDraft(true));
  const resolveQuick = keep => {
    const map = parseCurrent();
    if (invalid) { refresh(); return; }
    syncRows(map, keep); rowsRaw = current(); quickConflict = false;
    refresh(); status.textContent = keep ? '快捷草稿已保留，未写入。请检查后回车保存。' : '已放弃快捷草稿并载入当前配置';
  };
  listen(keepQuick, 'click', () => resolveQuick(true));
  listen(discardQuick, 'click', () => resolveQuick(false));
  listen(reset, 'click', () => { load(current()); refresh(); status.textContent = '已载入当前配置'; area.focus(); });
  listen(close, 'click', requestClose);
  listen(dialog, 'cancel', event => { event.preventDefault(); if (recording) owner.cancelRecording(); else requestClose(); });
  listen(dialog, 'close', () => owner.dispose());
  listeners.push(settings.onChange?.(key => {
    if (key !== SETTING || writing) return;
    stopRecording(); refresh();
  }));
  return owner;
}

export function installInputMapping(api, settings) {
  const root = document;
  let disposed = false, composing = false, inserting = false, active = null;
  const cleanups = [];
  const read = () => { try { return validateInputMapping(settings.value(SETTING) ?? DEFAULT_MAPPING); } catch { return Object.create(null); } };
  const listen = (node, type, fn, options) => { node.addEventListener(type, fn, options); cleanups.push(() => node.removeEventListener(type, fn, options)); };
  const apply = (event, key) => {
    if (disposed || composing || inserting || event.isComposing || event.defaultPrevented || event.cancelable === false || !isInputMappingTarget(event.target, api.editor)) return false;
    const mapped = translateInputKey({ key, ...Object.fromEntries(['isComposing','keyCode','ctrlKey','altKey','metaKey','defaultPrevented'].map(name => [name, event[name]])) }, read());
    if (mapped === null) return false;
    inserting = true;
    let inserted;
    try { inserted = insertMappedText(event.target, mapped, root); } finally { inserting = false; }
    if (!inserted) return false;
    event.preventDefault(); event.stopImmediatePropagation();
    return true;
  };
  cleanups.push(api.hook('input:before', payload => {
    if (!payload.handled && payload.event?.type === 'keydown' && (active?.record(payload.event) || apply(payload.event, payload.event.key))) payload.handled = true;
  }, 1000));
  listen(root, 'beforeinput', event => { if (event.inputType === 'insertText') apply(event, event.data); }, true);
  listen(root, 'compositionstart', () => { composing = true; }, true);
  listen(root, 'compositionend', () => { composing = false; }, true);
  listen(root.defaultView ?? window, 'blur', () => { composing = false; active?.cancelRecording(); });
  const open = () => {
    if (disposed) return;
    if (active) { active.dialog.focus(); return; }
    const owner = createMappingDialog(root, settings, () => { if (active === owner) active = null; });
    active = owner;
    try { api.mount(owner.dialog, root.body); owner.dialog.showModal(); }
    catch (error) { owner.dispose(); throw error; }
  };
  cleanups.push(api.commands.register({ id: 'input-mapping-settings', title: 'RPEN++：输入映射设置', run: open }));
  cleanups.push(api.on('mod:' + api.id + ':input-mapping:open', open));
  return () => { if (disposed) return; disposed = true; active?.dispose(); for (const off of cleanups.reverse()) off?.(); };
}
