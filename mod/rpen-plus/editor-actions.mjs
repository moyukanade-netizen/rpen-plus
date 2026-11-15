import { captureSelection, editCapturedSelection, commitSelectionEdit } from '@rpen/application/batch-edit.mjs';
import { parseLineExpression } from '@rpen/application/multi-line-edit.mjs';
import { parseShortcut } from '@rpen/core/shortcut-spec.mjs';
import { shortcutFromEvent } from '@rpen/ui/mod-runtime.mjs';
import { assertChart, noteIsAbove } from '@rpen/core/chart.mjs';
import { convertSelectedToHold, removeSelectedChords, bindParents } from './edit-core.mjs';
function lifetime(api) {
  const cleanups = []; let closed = false;
  return {
    add(fn) { if (typeof fn === 'function') cleanups.push(fn); return fn; },
    mount(node, parent) { api.mount(node, parent); cleanups.push(() => node.remove()); return node; },
    listen(target, type, fn, options) { const off = api.listen(target, type, fn, options); cleanups.push(off); return off; },
    dispose() { if (closed) return; closed = true; for (const fn of cleanups.splice(0).reverse()) { try { fn?.(); } catch (error) { api.log?.('RPEN++ cleanup', error); } } },
  };
}
function button(text, title = text) {
  const node = document.createElement('button'); node.type = 'button'; node.textContent = text; node.title = title; return node;
}
function report(api, run) { try { return run(); } catch (error) { api.notify('RPEN++：' + error.message, 'error'); return false; } }
function sessionFor(api) {
  const session = api.editor.session;
  if (!session || api.editor.home || api.editor.hasDocument === false) throw Error('请先打开谱面');
  return session;
}
function notesSnapshot(session) {
  if (session.largeDocument?.logicalSelection) throw Error('请先将超大谱逻辑选区转换为普通音符选区');
  if (session.multiLineActive && session.multiLineMode !== 'notes') throw Error("请先切换到音符选区");
  if (session.focus !== 'notes') throw Error('请先选择音符');
  const snapshot = captureSelection(session); snapshot.events = [];
  if (!snapshot.notes.length) throw Error('请先选择音符');
  return snapshot;
}
function assertSnapshot(api, session, snapshot) {
  if (api.editor.session !== session || session.chart !== snapshot.chart) throw Error('谱面已变化，请重新打开工具');
}
function commitNotes(api, session, snapshot, transformed, label, hold = false) {
  assertSnapshot(api, session, snapshot);
  if (transformed.chart === snapshot.chart) return false;
  const replacements = new Map(snapshot.notes.map(entry => {
    let next = transformed.chart.judgeLineList[entry.lineIndex].notes[entry.index];
    if (hold) next = { ...next, above: noteIsAbove(entry.note) ? 1 : 0 };
    return [entry.lineIndex + ':' + entry.index, next];
  }));
  const result = editCapturedSelection(snapshot, { note: (note, entry) => replacements.get(entry.lineIndex + ':' + entry.index) ?? note });
  assertSnapshot(api, session, snapshot);
  return commitSelectionEdit(session, result, label);
}
export function installToHold(api, settings) {
  const life = lifetime(api);
  const run = document.querySelector('#batch-run'), action=document.querySelector('#batch-action');
  if (!run || !action) throw Error("未找到批量操作面板");
  const duration=document.createElement('label');duration.dataset.rpenPlus='tohold-duration';duration.style.cssText='display:inline-flex;align-items:center;gap:6px;margin-left:8px';duration.append(document.createTextNode('拍长'));const length=document.createElement('input');length.type='text';length.inputMode='text';length.placeholder='1/8';length.setAttribute('aria-label','ToHold拍长');length.style.cssText='width:100px;min-width:70px';duration.append(length);life.mount(duration,run.parentElement);const syncLength=()=>{duration.hidden=action.value!=='ToHold';duration.style.display=duration.hidden?'none':'inline-flex';if(document.activeElement!==length)length.value=String(settings.value('holdLength'));};life.listen(action,'change',syncLength);life.listen(length,'change',()=>{try{settings.setValue('holdLength',length.value.trim());length.setCustomValidity('');}catch(error){length.setCustomValidity(error.message);api.notify(error.message,'error');}});life.add(settings.onChange(key=>{if(key==='holdLength')syncLength();}));syncLength();
  life.listen(run, 'click', event => {if(action.value!=='ToHold')return;event.preventDefault();event.stopImmediatePropagation();report(api, () => {
    settings.setValue('holdLength',length.value.trim());
    const session = sessionFor(api), snapshot = notesSnapshot(session);
    const result = convertSelectedToHold(snapshot.chart, snapshot.notes, settings.value('holdLength'));
    commitNotes(api, session, snapshot, result, 'RPEN++ ToHold', true);
  });},true);
  return () => life.dispose();
}
export function installDechord(api, settings) {
  const life = lifetime(api), timeline = api.editor.timeline;
  const menu = document.querySelector('#timeline-context-menu');
  if (!menu || typeof timeline?.onContextMenu !== 'function') throw Error("未找到时间轴右键菜单");
  const run = life.mount(button('RPEN++ 去双押', "仅对所选音符生效：保留同拍最左侧音符，其余按设置步长依次后移"), menu);
  run.dataset.rpenPlus = 'dechord'; run.hidden = true;
  let pending = null;
  life.listen(document, 'contextmenu', () => { pending = null; run.hidden = true; }, true);
  life.add(api.patch(timeline, 'onContextMenu', original => function (event, canvas, ...args) {
    pending = null; run.hidden = canvas !== timeline.notesCanvas;
    if (!run.hidden) {
      try { const session = sessionFor(api); pending = { session, snapshot: notesSnapshot(session) }; } catch {                                         }
      run.disabled = !pending;
    }
    return original.call(this, event, canvas, ...args);
  }));
  life.listen(run, 'click', () => report(api, () => {
    if (!pending) throw Error("选区已变化，请重新右键打开时间轴菜单");
    const { session, snapshot } = pending;
    assertSnapshot(api, session, snapshot);
    const result = removeSelectedChords(snapshot.chart, snapshot.notes, settings.value('dechordStep'));
    commitNotes(api, session, snapshot, result, 'RPEN++ 去双押');
    menu.hidden = true; pending = null;
    api.notify(result.moved ? `已将 ${result.moved} 个同拍音符按步长后移` : '所选音符中没有同拍双押');
  }));
  let command=()=>{};const bind=()=>{command();command=api.commands.register({id:'dechord',title:'去双押',shortcut:settings.value('dechordShortcut'),run:()=>report(api,()=>{const session=sessionFor(api),snapshot=notesSnapshot(session),result=removeSelectedChords(snapshot.chart,snapshot.notes,settings.value('dechordStep'));commitNotes(api,session,snapshot,result,'RPEN++ 去双押');api.notify(result.moved?`已后移 ${result.moved} 个同拍音符`:'所选音符中没有同拍双押');})});};bind();life.add(settings.onChange(key=>{if(key==='dechordShortcut')bind();}));life.add(()=>command());
  life.add(() => { pending = null; });
  return () => life.dispose();
}
export function installParents(api, settings) {
  void settings;
  const life = lifetime(api), parent = document.querySelector('[data-panel="chart"] .action-grid');
  if (!parent) throw Error("未找到谱面工具侧栏");
  const open = life.mount(button('批量绑定父线', "RPEN++：为多条子线统一指定父线或解除绑定，支持表达式筛选与循环检查"), parent);
  open.dataset.rpenPlus = 'parents';
  let active = null;
  const closeActive = () => { active?.dispose(); };
  life.add(closeActive);
  life.listen(open, 'click', () => report(api, () => {
    const session = sessionFor(api);
    if (session.largeDocument) throw Error('超大谱工程暂不支持批量父线绑定');
    if (active) { active.dialog.focus(); return; }
    const chart = session.chart, lines = chart.judgeLineList, view = lifetime(api);
    const dialog = document.createElement('dialog');
    dialog.dataset.modInteractive = ''; dialog.setAttribute('aria-label', '批量绑定父线');
    dialog.style.cssText = 'max-width:760px;width:calc(100vw - 48px);max-height:85vh;overflow:auto;padding:20px;';
    const heading = document.createElement('h3'); heading.textContent = 'RPEN++ 批量绑定父线';
    const hint = document.createElement('p'); hint.textContent = "选择一条父线（-1 表示解除绑定）与多条子线；线号从 0 开始，与判定线列表一致。";
    const columns = document.createElement('div'); columns.style.cssText = 'display:flex;flex-wrap:wrap;gap:16px;';
    const parentField = document.createElement('fieldset'), childField = document.createElement('fieldset');
    parentField.style.cssText = childField.style.cssText = 'flex:1 1 240px;min-width:0;';
    const parentTitle = document.createElement('legend'); parentTitle.textContent = '父线（单选）';
    const childTitle = document.createElement('legend'); childTitle.textContent = '子线（多选）';
    const parentSelect = document.createElement('select'); parentSelect.setAttribute('aria-label', '父线列表'); parentSelect.style.width = '100%';
    const lineLabel = index => index === -1 ? '-1 · 解除父线绑定' : '线号 ' + index + ' · ' + (lines[index].Name || '未命名判定线');
    for (let index = -1; index < lines.length; index++) {
      const option = document.createElement('option'); option.value = String(index); option.textContent = lineLabel(index); parentSelect.append(option);
    }
    const parentInput = document.createElement('input'); parentInput.type = 'number'; parentInput.step = '1'; parentInput.min = '-1'; parentInput.max = String(lines.length - 1); parentInput.value = '-1'; parentInput.setAttribute('aria-label', "父线线号");
    const parentLabel = document.createElement('label'); parentLabel.textContent = '直接输入父线号 '; parentLabel.append(parentInput);
    parentField.append(parentTitle, parentSelect, parentLabel);
    const expression = document.createElement('input'); expression.type = 'text'; expression.placeholder = '例如 0 2:5、all、线组名'; expression.setAttribute('aria-label', '子线表达式'); expression.style.width = '100%';
    const expressionLabel = document.createElement('label'); expressionLabel.textContent = '子线表达式 '; expressionLabel.append(expression);
    const all = button('全选（排除父线）'), clear = button('清空');
    const targets = document.createElement('div'); targets.setAttribute('role', 'group'); targets.setAttribute('aria-label', '子线列表'); targets.style.cssText = 'max-height:260px;overflow:auto;display:grid;gap:6px;margin-top:8px;';
    const choices = lines.map((line, index) => {
      const row = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span');
      input.type = 'checkbox'; input.value = String(index); text.textContent = lineLabel(index); row.append(input, text); targets.append(row);
      return { row, input };
    });
    childField.append(childTitle, expressionLabel, all, clear, targets); columns.append(parentField, childField);
    const notice = document.createElement('p'); notice.setAttribute('role', 'status');
    const summary = document.createElement('p'); summary.setAttribute('aria-live', 'polite');
    const error = document.createElement('p'); error.setAttribute('role', 'alert');
    const apply = button('确认应用'), cancel = button('取消');
    dialog.append(heading, hint, columns, notice, summary, error, apply, cancel);
    const state = { dialog, dispose: () => view.dispose() }; active = state;
    view.add(() => { if (active === state) active = null; if (dialog.open) dialog.close(); });
    view.mount(dialog, document.body);
    let parentIndex = -1, selected = new Set(Number.isInteger(session.lineIndex) && lines[session.lineIndex] ? [session.lineIndex] : []), expressionError = '', parentError = '';
    const indices = () => [...selected].sort((a, b) => a - b);
    const fresh = () => {
      if (api.editor.session !== session || session.chart !== chart || api.editor.home || api.editor.hasDocument === false) throw Error('谱面已变化，请关闭并重新打开工具');
    };
    const render = (writeExpression = true) => {
      parentSelect.value = String(parentIndex);
      if (writeExpression && !expressionError) expression.value = indices().join(' ');
      for (const [index, choice] of choices.entries()) {
        choice.row.hidden = index === parentIndex; choice.input.disabled = index === parentIndex; choice.input.checked = selected.has(index);
      }
      const replaced = indices().filter(index => (lines[index].father ?? -1) !== parentIndex).length;
      summary.textContent = "绑定预览：" + selected.size + ' 条子线 → ' + lineLabel(parentIndex) + "；实际变更 " + replaced + " 条。子线号：" + (indices().join('、') || '无');
      error.textContent = parentError || expressionError;
      apply.disabled = Boolean(parentError || expressionError || !selected.size);
    };
    const changeParent = value => {
      if (!/^-?\d+$/.test(value.trim()) || !Number.isSafeInteger(Number(value)) || Number(value) < -1 || Number(value) >= lines.length) {
        parentError = "父线线号须为 -1 到 " + (lines.length - 1) + " 之间的整数"; render(false); return;
      }
      parentError = ''; parentIndex = Number(value); parentInput.value = String(parentIndex);
      const removed = selected.delete(parentIndex) ? 1 : 0;
      notice.textContent = "父线已变更，自动排除与父线相同的 " + removed + " 条子线，其余 " + selected.size + " 条保持选中。";
      render();
    };
    view.listen(parentSelect, 'change', () => changeParent(parentSelect.value));
    view.listen(parentInput, 'input', () => changeParent(parentInput.value));
    view.listen(expression, 'input', () => {
      try {
        const parsed = parseLineExpression(expression.value, lines.length, chart);
        selected = new Set(parsed); const removed = selected.delete(parentIndex) ? 1 : 0;
        expressionError = ''; notice.textContent = removed ? "已自动排除父线自身，其余 " + selected.size + " 条子线已选中。" : '';
        render(false);
        if (removed) expression.value = indices().join(' ');
      } catch (cause) { expressionError = cause.message; render(false); }
    });
    view.listen(targets, 'change', event => {
      const input = event.target;
      if (!choices.some(choice => choice.input === input) || input.disabled) return;
      if (input.checked) selected.add(Number(input.value)); else selected.delete(Number(input.value));
      expressionError = ''; notice.textContent = ''; render();
    });
    view.listen(all, 'click', () => { selected = new Set(lines.map((line, index) => index).filter(index => index !== parentIndex)); expressionError = ''; notice.textContent = '已全选 ' + selected.size + " 条子线（已排除父线）。"; render(); });
    view.listen(clear, 'click', () => { selected.clear(); expressionError = ''; notice.textContent = '已清空子线选择。'; render(); });
    view.listen(cancel, 'click', () => view.dispose());
    view.listen(dialog, 'close', () => { view.dispose(); });
    view.listen(apply, 'click', () => {
      try {
        fresh();
        if (parentError || expressionError) throw Error(parentError || expressionError);
        const children = indices(); if (!children.length) throw Error('请至少选择一条子线');
        const next = bindParents(chart, children, parentIndex);
        assertChart(next); fresh();
        session.commit('RPEN++ 批量绑定父线', next);
        view.dispose(); api.notify("已更新 " + children.length + " 条判定线的父线设置");
      } catch (cause) { error.textContent = cause.message; }
    });
    render(); dialog.showModal(); parentSelect.focus();
  }));
  return () => life.dispose();
}
export function installMergeShortcut(api, settings) {
  const life = lifetime(api);
  let shortcut = '', lastInvalid = null;
  const read = () => {
    const raw = settings.value('mergeShortcut') ?? 'CTRL&ALT&M', parsed = parseShortcut(raw);
    shortcut = parsed.error ? '' : parsed.value;
    if (parsed.error && lastInvalid !== raw) { api.notify("RPEN++ 多线合并快捷键无效：" + parsed.error, 'error'); lastInvalid = raw; }
    if (!parsed.error) lastInvalid = null;
  };
  read(); life.add(settings.onChange(key => { if (key === 'mergeShortcut') read(); }));
  life.add(api.hook('input:before', payload => {
    const event = payload.event, session = api.editor.session;
    if (payload.handled || !shortcut || event?.type !== 'keydown' || event.repeat || event.isComposing) return;
    if (event.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]') || document.querySelector('dialog[open]')) return;
    if (!session || api.editor.home || api.editor.hasDocument === false || !session.multiLineActive || session.multiLineMode !== 'notes') return;
    if (shortcutFromEvent(event) !== shortcut || typeof session.setMultiLineMerge !== 'function') return;
    session.setMultiLineMerge(!session.multiLineMerge);
    api.editor.render?.(); payload.handled = true;
  }));
  return () => life.dispose();
}
