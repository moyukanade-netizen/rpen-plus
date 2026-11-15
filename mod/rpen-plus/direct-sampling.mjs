import { snapSamplePoint, snapConstrainedPoint, sampleInBasis, sampleFromBasis } from './sampling-grid.mjs';
import { samplingPreferences, samplingContext, samplingState, beginSampling, applySamplingRotation } from './sampling-compat.mjs';
import { previewPositionScale } from '@rpen/core/editor-display.mjs';
import { eventListAt } from '@rpen/application/event-commands.mjs';
import {isSamplingEventSelected} from './sampling-selection.mjs';
import { prepareCanvas } from '@rpen/ui/timeline.mjs';
import { samplingViewGrid, snapSamplingViewPoint, drawSamplingViewGrid } from './sampling-view-grid.mjs';
const sampledTypes = new Set(['moveXEvents', 'moveYEvents', 'rotateEvents']);
export function installDirectSampling(api, settings) {
  const editor = api.editor, sampler = editor.eventSampler, timeline = editor.timeline;
  if (!sampler?.begin || !sampler.view || !timeline?.eventInteraction || !api.hook || !api.patch)
    throw Error("当前编辑器版本不支持双击事件直接取样");
  const disposers = [];
  let owned = null, disposed = false, press = null, limitedReported = false;
  const rememberPress=payload=>{const event=payload.event;if(event.type!=='pointerdown'||event.button!==0||event.target!==timeline.eventsCanvas)return;const hit=timeline.eventInteraction.hit(timeline.point(event,timeline.eventsCanvas));if(event.detail>=2&&press&&press.session===editor.session&&press.chart===editor.chart&&press.hit?.type===hit?.type&&press.hit?.index===hit?.index&&(press.hit?.lineIndex??editor.session.lineIndex)===(hit?.lineIndex??editor.session.lineIndex))return;press={session:editor.session,chart:editor.chart,hit,selected:isSamplingEventSelected(editor.session,hit),at:Date.now()};};
  const active = () => {
    if (disposed || !owned) return false;
    if (sampler.mode !== owned.mode) { owned = null; removeGridButton(); return false; }
    return true;
  };
  let gridButton = null;
  const gridMode = () => settings.value?.('rotationSamplingGrid') === 'polar' ? 'polar' : 'cartesian';
  const removeGridButton = () => { gridButton?.remove(); gridButton = null; };
  const syncGridButton = () => {
    if (!owned || sampler.mode !== owned.mode || owned.mode.type !== 'rotateEvents' || !globalThis.document?.createElement) { removeGridButton(); return; }
    if (!gridButton) {
      gridButton = document.createElement('button'); gridButton.type = 'button';
      gridButton.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:10000;padding:8px 14px;pointer-events:auto';
      gridButton.onclick = event => {
        event.preventDefault(); event.stopPropagation();
        settings.setValue('rotationSamplingGrid', gridMode() === 'polar' ? 'cartesian' : 'polar');
        owned.left = null; owned.localSnap = null; owned.snap = null; owned.hover = null; sampler.snapResult = null;
        syncGridButton(); sampler.invalidate();
      };
      document.body.append(gridButton);
    }
    gridButton.textContent = `旋转网格：${gridMode() === 'polar' ? '圆形' : '直角'}（切换）`;
    gridButton.setAttribute('aria-label', gridButton.textContent);
  };
  const invalidate = () => { syncGridButton(); sampler.invalidate(); };
  const warn = error => api.notify(error?.message ?? String(error), 'warning');
  const context = () => samplingContext(sampler);
  const renderer = () => context().previewVisible ? context().preview : context().realtimePreview;
  const reportLimited = () => {
    if (limitedReported) return;
    limitedReported = true;
    api.notify('当前宿主取样能力有限：缺少对象吸附或局部网格时使用世界网格吸附；原生取样仍可用', 'warning');
  };
  const positionScale = () => previewPositionScale(renderer().aspectRatio ?? 1.5);
  function visibleGridPreferences(preferences, view, basis) {
    const screen = typeof view.screen === 'function' ? point => view.screen(point) : point => ({ x: point.x * view.scale, y: point.y * view.scale });
    const origin = screen({ x: basis.origin.x, y: -basis.origin.y });
    const result = { ...preferences };
    for (const axis of ['x', 'y']) {
      const vector = basis[axis], point = screen({ x: basis.origin.x + vector.x, y: -basis.origin.y - vector.y });
      const unit = preferences[axis === 'x' ? 'stepX' : 'stepY'];
      const stride = Math.max(1, Math.ceil(14 / Math.max(1e-8, unit * Math.hypot(point.x - origin.x, point.y - origin.y))));
      result[axis === 'x' ? 'stepX' : 'stepY'] = unit * stride;
    }
    return result;
  }
  const eventValue = () => {
    const mode = sampler.mode;
    return eventListAt({ chart: sampler.draftChart, eventLayer: mode.layer }, mode.lineIndex, mode.type)?.[mode.index]?.[mode.field];
  };
  function target(event) {
    const view = sampler.view(), mode = sampler.mode, scale = positionScale();
    let preferences = samplingPreferences();
    const pointer = view.world({ x: event.clientX - view.rectangle.left, y: event.clientY - view.rectangle.top });
    const point = { x: pointer.x, y: -pointer.y };
    const hasTargets = typeof sampler.snapTargets?.get === 'function';
    const rotation = mode.type === 'rotateEvents';
    let basis = !rotation && preferences.coordinates === 'local' ? sampler.localGrid?.() : undefined;
    const missingBasis = !rotation && preferences.coordinates === 'local' && !basis;
    if (!hasTargets || missingBasis) reportLimited();
    const targets = hasTargets ? sampler.snapTargets.get(mode.base, context().tempo, sampler.seconds, scale, { lineIndex: mode.lineIndex, renderer: renderer() }) : [];
    if (missingBasis) preferences = { ...preferences, coordinates: 'world' };
    let result;
    if (rotation) {
      preferences = { ...preferences, coordinates: preferences.coordinates === 'delta' ? 'delta' : 'world' };
      sampler.handle(sampler.draftChart);
      const geometry = samplingViewGrid(view, preferences, { mode: gridMode(), positionScale: scale, origin: owned.origin, center: samplingState(sampler, scale) });
      result = snapSamplingViewPoint(point, { view, geometry, settings: preferences, targets, previous: owned.snap, free: event.altKey });
    } else if (preferences.coordinates === 'local') {
      const local = basis && sampleInBasis(point, basis);
      if (!local) throw Error("当前父线变换不可逆，无法换算取样坐标");
      const options = { settings: visibleGridPreferences(preferences, view, basis), targets: targets.map(t => ({ ...t, ...sampleInBasis(t, basis) })),
        scale: { x: view.scale * Math.hypot(basis.x.x, basis.x.y), y: view.scale * Math.hypot(basis.y.x, basis.y.y) },
        previous: owned.localSnap, free: event.altKey };
      if (mode.paired) result = snapSamplePoint(local, options);
      else {
        const current = sampler.handle(sampler.draftChart);
        result = snapConstrainedPoint(local, sampleInBasis({ x: current.x, y: -current.y }, basis),
          mode.type === 'moveXEvents' ? { x: 1, y: 0 } : { x: 0, y: 1 }, options);
      }
      owned.localSnap = result;
      result = { ...sampleFromBasis(result, basis), guides: result.guides, basis };
    } else {
      const visible = visibleGridPreferences(preferences, view, { origin: preferences.coordinates === 'delta' ? owned.origin : { x: 0, y: 0 },
        x: { x: scale.x, y: 0 }, y: { x: 0, y: scale.y } });
      const options = { settings: { ...visible, stepX: visible.stepX * scale.x, stepY: visible.stepY * scale.y },
        targets, scale: view.scale, previous: owned.snap, origin: owned.origin, free: event.altKey };
      if (rotation || mode.paired) result = snapSamplePoint(point, options);
      else {
        const base = sampler.handle(sampler.draftChart), probe = sampler.handle(sampler.eventChart(eventValue() + 1));
        result = snapConstrainedPoint(point, { x: base.x, y: -base.y }, { x: probe.x - base.x, y: base.y - probe.y }, options);
      }
    }
    if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) throw Error("取样目标位置无效，请重新点选");
    owned.snap = result; owned.hover = { x: result.x, y: -result.y }; owned.pointer = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
    sampler.snapResult = result;
    return owned.hover;
  }
  function down(event) {
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault(); event.stopPropagation();
    try {
      const field=event.button===2?'start':'end';
      if(sampler.mode.field!==field){const mode={...sampler.mode},left=owned.left;sampler.finish(false);if(!beginSampling(sampler,{type:mode.type,index:mode.index,lineIndex:mode.lineIndex,field},editor.session))return;const handle=sampler.handle(sampler.draftChart),state=samplingState(sampler,positionScale());owned={mode:sampler.mode,origin:{x:handle.x,y:-handle.y},angle:state.rotation,hover:null,left,snap:null,localSnap:null};}
      const point = target(event);
      if (!owned.snap?.guides?.length) { invalidate(); return; }
      if (sampler.mode.type !== 'rotateEvents') {
        sampler.applyPoint(point, false, event.altKey);
        sampler.finish(true);
        return;
      }
      if (!owned.left) { owned.left = { ...point }; invalidate(); return; }
      const dx = point.x - owned.left.x, dy = point.y - owned.left.y;
      if (Math.hypot(dx, dy) < 1e-8) {
        api.notify("旋转取样的两个参考点不能重合，请重新点选第二个参考点", 'warning');
        return;
      }
      sampler.handle(sampler.draftChart);                                       
      const state = samplingState(sampler, positionScale());
      const length = Math.hypot(dx, dy);
      const previousDrag = sampler.drag;
      try {
        sampler.drag = { origin: owned.origin, angle: owned.angle };
        applySamplingRotation(sampler, { x: state.x - dy / length * 300, y: -state.y + dx / length * 300 }, positionScale(), { free: event.altKey, origin: owned.angle });
      } finally { sampler.drag = previousDrag; }
      sampler.finish(true);
    } catch (error) { warn(error); }
  }
  function begin(payload) {
    const event = payload.event;
    if (disposed || payload.handled || event.type !== 'dblclick' || event.button !== 0 || event.defaultPrevented
      || event.target !== timeline.eventsCanvas || sampler.active || timeline.eventInteraction.pending
      || editor.home || editor.activePane && !['chart','events'].includes(editor.activePane)
      || globalThis.document?.querySelector('dialog[open],[aria-modal="true"]')) return;
    const hit = timeline.eventInteraction.hit(timeline.point(event, timeline.eventsCanvas));
    if (!hit || !sampledTypes.has(hit.type)) return;
    const samePress=press&&Date.now()-press.at<2000&&press.session===editor.session&&press.chart===editor.chart&&press.hit?.type===hit.type&&press.hit?.index===hit.index&&(press.hit?.lineIndex??editor.session.lineIndex)===(hit.lineIndex??editor.session.lineIndex);
    if(!(samePress?press.selected:isSamplingEventSelected(editor.session,hit)))return;
    try {
      const preferences = samplingPreferences();
      if (!preferences.gridSnap && !(preferences.objectSnap && typeof sampler.snapTargets?.get === 'function')) {
        api.notify('直接取样需要吸附：请先开启网格吸附或可用的对象吸附', 'warning');
        return;
      }
      const started = beginSampling(sampler, { type: hit.type, index: hit.index,
        lineIndex: hit.lineIndex ?? editor.session.lineIndex, field: event.ctrlKey ? 'start' : 'end' }, editor.session);
      if (!started || !sampler.mode) return;
      const handle = sampler.handle(sampler.draftChart);
      const state = samplingState(sampler, positionScale());
      owned = { mode: sampler.mode, origin: { x: handle.x, y: -handle.y }, angle: state.rotation,
        hover: null, left: null, snap: null, localSnap: null };
      sampler.snapResult = sampler.localSnap = sampler.angleSnap = null;
      payload.handled = true;
      api.notify(hit.type === 'rotateEvents' ? "先点选第一个参考点，再在第二个参考点左键写 end、右键写 start（均按网格吸附）；Esc 取消" : "在预览中点选目标位置：左键写 end，右键写 start（均按网格吸附）；Esc 取消", 'info');
      invalidate();
    } catch (error) { warn(error); }
  }
  try {
    disposers.push(api.hook('input:before', rememberPress, 110));
    disposers.push(api.hook('input:before', begin, 100));
    disposers.push(api.patch(sampler, 'down', original => function(event) {
      if (!active()) return original.call(this, event);
      return down(event);
    }));
    disposers.push(api.patch(sampler, 'move', original => function(event) {
      if (!active()) return original.call(this, event);
      event.preventDefault();
      try { target(event); invalidate(); } catch (error) { warn(error); }
    }));
    disposers.push(api.patch(sampler, 'draw', original => function(...args) {
      if (!active()) { removeGridButton(); return original.apply(this, args); }
      syncGridButton();
      if (owned.mode.type === 'rotateEvents') {
        const { context: ctx } = prepareCanvas(sampler.canvas), view = sampler.view(), preferences = samplingPreferences();
        const handle = sampler.handle(sampler.draftChart), state = samplingState(sampler, positionScale());
        const geometry = samplingViewGrid(view, preferences, { mode: gridMode(), positionScale: positionScale(), origin: owned.origin, center: state });
        drawSamplingViewGrid(ctx, geometry, preferences);
        sampler.controls?.updateValues({ value: eventValue(), paired: NaN });
        sampler.controls?.sync(true, `第 ${owned.mode.lineIndex + 1} 条判定线 · ${owned.mode.field}\n${gridMode() === 'polar' ? '圆形' : '直角'}网格 · ${state.rotation}°`);
        const point = view.screen(owned.hover ?? handle);
        ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = owned.snap?.guides?.length ? '#00FF00' : '#70efaa'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(point.x - 16, point.y); ctx.lineTo(point.x + 16, point.y); ctx.moveTo(point.x, point.y - 16); ctx.lineTo(point.x, point.y + 16); ctx.stroke();
        if (owned.left) {
          const left = view.screen(owned.left);
          ctx.beginPath(); ctx.arc(left.x, left.y, 5, 0, Math.PI * 2); ctx.stroke();
          if (owned.hover) { ctx.beginPath(); ctx.moveTo(left.x, left.y); ctx.lineTo(point.x, point.y); ctx.stroke(); }
        }
        ctx.restore();
        return;
      }
      const previousDrag = sampler.drag;
      let result;
      try {
        sampler.drag = { origin: owned.origin, angle: owned.angle };
        result = original.apply(this, args);
      } finally { sampler.drag = previousDrag; }
      if (!active() || !owned.hover || !owned.snap?.guides?.length) return result;
      const context = sampler.canvas.getContext('2d'), view = sampler.view(), point = view.screen(owned.hover);
      context.save();
      context.setLineDash([]); context.strokeStyle = '#00FF00'; context.lineWidth = 2;
      context.beginPath(); context.moveTo(0, point.y); context.lineTo(view.rectangle.width, point.y);
      context.moveTo(point.x, 0); context.lineTo(point.x, view.rectangle.height); context.stroke();
      if (owned.left) {
        const left = view.screen(owned.left);
        context.beginPath(); context.moveTo(left.x, left.y); context.lineTo(point.x, point.y); context.stroke();
        context.beginPath(); context.arc(left.x, left.y, 5, 0, Math.PI * 2); context.stroke();
      }
      context.restore();
      return result;
    }));
    disposers.push(api.patch(sampler, 'finish', original => function(...args) {
      const wasOwned = active();
      try {
        if (wasOwned && (owned.mode.owner !== editor.session || owned.mode.base !== editor.session.chart || owned.mode.layer !== editor.session.eventLayer)) args[0] = false;
        return original.apply(this, args);
      }
      finally { if (wasOwned) { owned = null; removeGridButton(); } }
    }));
    const leave = () => { if (active()) { owned.hover = null; invalidate(); } };
    const contextMenu=event=>{if(active()){event.preventDefault();event.stopImmediatePropagation();}};sampler.canvas.addEventListener('contextmenu',contextMenu,true);disposers.push(()=>sampler.canvas.removeEventListener('contextmenu',contextMenu,true));
    sampler.canvas.addEventListener('pointerleave', leave);
    disposers.push(() => sampler.canvas.removeEventListener('pointerleave', leave));
  } catch (error) {
    for (const dispose of disposers.reverse()) dispose();
    throw error;
  }
  return () => {
    if (disposed) return;
    try { if (active()) sampler.finish(false); }
    finally {
      disposed = true; owned = null; removeGridButton();
      for (const dispose of disposers.reverse()) dispose();
      editor.invalidate?.();
    }
  };
}
