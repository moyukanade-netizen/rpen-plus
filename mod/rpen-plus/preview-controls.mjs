import{hasEventSelection}from'./host-shortcuts.mjs';
import{freecamBounds}from'./freecam-bounds.mjs';
import{rotateScreenPoint,angularDelta,inverseRotatedBounds,withScreenRotation}from'./freecam-rotation.mjs';
import{withFreecamViewportClip,freecamViewport,freecamRenderBounds}from'./freecam-clip.mjs';
const noop = () => {};
function lifetime() {
  const disposers = []; let disposed = false;
  return { add(fn) { if (typeof fn === 'function') disposers.push(fn); return fn; },
    dispose() { if (disposed) return; disposed = true; for (const fn of disposers.reverse()) { try { fn(); } catch (error) { console.warn('[RPEN++] preview cleanup', error); } } } };
}
function listen(life, target, type, fn, options) {
  target?.addEventListener?.(type, fn, options);
  life.add(() => target?.removeEventListener?.(type, fn, options));
}
function patch(api, life, target, key, wrapper) {
  if (typeof target?.[key] === 'function') life.add(api.patch(target, key, wrapper));
}
// Only cooperating RPEN++ renderers register trusted rendering layers.
// The host recreates wrappers when any entry in its patch stack is removed.
const gpuInterop = new WeakMap();
function previewLayer(api, life, view, key, kind, blocks, wrapper) {
  patch(api, life, view, key, original => {
    const wrapped = wrapper(original);
    gpuInterop.set(wrapped, { view, key, kind, blocks, original, wrapper });
    return wrapped;
  });
}
export function previewGpuInteropReason(view, key, current, expected) {
  let moving = false;
  for (let layers = 0; current !== expected; layers++) {
    const entry = gpuInterop.get(current);
    if (layers >= 16 || entry?.view !== view || entry.key !== key) return 'unknown-wrapper';
    moving ||= entry.kind === 'freecam' && entry.blocks();
    current = entry.original;
  }
  return moving ? 'freecam-moving' : null;
}
export function registerPreviewDrawLayer(view, wrapped, original, wrapper) {
  gpuInterop.set(wrapped, { view, key:'draw', original, wrapper });
  return wrapped;
}
export function rebasePreviewLayer(view, key, current, native, replacement) {
  const layers=[];
  while(current!==native){
    const layer=gpuInterop.get(current);
    if(layers.length>=16||layer?.view!==view||layer.key!==key||!layer.wrapper||layer.kind==='freecam'&&layer.blocks())return null;
    layers.push(layer.wrapper);current=layer.original;
  }
  for(let i=layers.length-1;i>=0;i--)replacement=layers[i](replacement);
  return replacement;
}
function temporary(target, values, run) {
  const previous = Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(target, key)]);
  try { Object.assign(target, values); return run(); }
  finally { for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(target, key, descriptor); else delete target[key]; } }
}
function redraw(editor) {
  for (const view of [editor.preview, editor.realtimePreview]) view?.invalidateOverflow?.();
  editor.invalidate?.();
}
function visibleNode(node) {
  if (!node?.isConnected || node.hidden || !node.getClientRects().length) return false;
  for (let parent = node; parent; parent = parent.parentElement) {
    const style = globalThis.getComputedStyle(parent);
    if (parent.hidden || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') return false;
  }
  return true;
}
function controlsRow() {
  const doc = globalThis.document, grid = doc?.querySelector('#grid-count');
  if (!grid) return null;
  const classic = grid.closest('#rpe-classic-toolbar');
  if (doc.documentElement.dataset.editorSkin === 'rpe-classic') return visibleNode(classic) ? classic : null;
  const toolbar = grid.closest('.editor-toolbar');
  return visibleNode(toolbar) ? toolbar : null;
}
function mountControls(api,life,root,enabled){const doc=document;let disposed=false,queued=false;const sync=()=>{if(disposed)return;const classic=doc.documentElement.dataset.editorSkin==='rpe-classic',toolbar=doc.querySelector('#rpe-classic-toolbar'),parent=classic?toolbar?.children[1]:controlsRow();const show=enabled()&&api.editor.hasDocument&&!api.editor.home&&!!parent;if(show&&root.parentNode!==parent)parent.append(root);root.hidden=!show;root.dataset.classic=String(classic);root.style.setProperty('display',show?'inline-flex':'none','important');if(classic){root.style.position='absolute';root.style.left='calc(175px * var(--rc-s))';root.style.top='calc(26px * var(--rc-s))';root.style.gap='calc(12px * var(--rc-s))';}else{root.style.position='static';root.style.left=root.style.top='';root.style.gap='6px';}};const schedule=()=>{if(disposed||queued)return;queued=true;queueMicrotask(()=>{queued=false;sync();});};listen(life,doc,'rpen-editor-skin-changed',schedule);listen(life,window,'resize',schedule);for(const name of ['editor:state','editor:chart','mod:loaded','mod:unloaded'])life.add(api.on(name,schedule));const rebuild=new MutationObserver(changes=>{if(changes.some(m=>[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.id==='rpe-classic-toolbar'||n.querySelector?.('#rpe-classic-toolbar'))))||!root.isConnected)schedule();});rebuild.observe(document.querySelector('.transport')??document.body,{childList:true,subtree:true});life.add(()=>{disposed=true;rebuild.disconnect();root.remove();});sync();return sync;}
function textTarget(target) {
  return Boolean(target?.isContentEditable || target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],#shader-code-window'));
}
function blocked(editor, event) {
  const doc = globalThis.document;
  if (!editor.hasDocument || editor.home || event.defaultPrevented || event.isComposing || textTarget(event.target) || textTarget(doc?.activeElement)) return true;
  if (doc?.documentElement?.dataset.modEditingLocked === 'true' || doc?.querySelector('dialog[open],[aria-modal="true"]')) return true;
  if (editor.activePane && editor.activePane !== 'chart') return true;
  for (const key of ['directPlacement', 'batchControls', 'noiseEditor', 'globalEvents', 'speedCurve', 'trajectoryPanel', 'textLinesPanel', 'noiseFitPanel', 'noiseTrackingPanel', 'noteTrackingPanel', 'quickCurve', 'multiEdit']) {
    const tool = editor[key];
    if (tool && (tool.active || tool.sampleMode || tool.sampling || tool.drag || tool.pending)) return true;
  }
  if (editor.spatialTool?.enabled || editor.session?.liveEventEdit) return true;
  const timeline = editor.timeline;
  if (timeline?.eventInteraction?.pending || timeline?.eventInteraction?.drag || timeline?.interaction?.drag || timeline?.drag || timeline?.selectionDrag) return true;
  const picker = doc?.querySelector('.preview-line-picker');
  if (picker && !picker.hidden && picker.getClientRects().length) return true;
  return false;
}
export function installVisibility(api, settings) {
  const life = lifetime(), editor = api.editor;
  const flags = { line: false, selected: false, notes: false };
  const root = globalThis.document?.createElement('span');
  if (root) {
    root.className = 'rpen-plus-visibility';
    root.setAttribute('role', 'group'); root.setAttribute('aria-label', '预览显示控制');
    root.style.cssText = 'display:inline-flex;align-items:center;gap:4px;flex-wrap:nowrap;flex:0 0 auto;height:28px';
    const style = document.createElement('style');
    style.textContent = `
      .rpen-plus-visibility button[data-visibility-button]{display:grid;place-items:center;box-sizing:border-box;width:28px;height:28px;min-width:28px;min-height:28px;margin:0;padding:3px;border:1px solid var(--line,#555);border-radius:3px;background:var(--panel,#292929);color:var(--text,#eee);box-shadow:none;cursor:pointer}
      .rpen-plus-visibility button[data-visibility-button]:hover{background:var(--hover,#424242);border-color:var(--muted,#888)}
      .rpen-plus-visibility button[data-visibility-button][aria-pressed="true"]{background:color-mix(in srgb,var(--accent,#59b9ad) 24%,var(--panel,#292929));border-color:var(--accent,#59b9ad);box-shadow:inset 0 -2px var(--accent,#59b9ad)}
      .rpen-plus-visibility button[data-visibility-button]:focus-visible{outline:2px solid var(--accent,#59b9ad);outline-offset:2px}
      .rpen-plus-visibility[data-classic="true"]{--accent:#ffd700;--panel:#262626;--line:#606060;--hover:#3c3c3c}
      .rpen-plus-visibility button[data-visibility-button] img{display:block;width:20px;height:20px;object-fit:contain;pointer-events:none}
    `;
    root.append(style);
    for (const [key, title, hint] of [
      ['line', 'Line Visible', "仅在预览时强制判定线不透明（alpha=255），不修改谱面透明度事件"],
      ['selected', 'Hide Unselected', "预览时仅显示当前选中判定线及其音符（不含多线编辑集合，噪域不受影响）"],
      ['notes', 'Hide Note', "预览时隐藏普通音符与 Hold，同时关闭打击特效与音符点选"]
    ]) {
      const label = document.createElement('span'), input = document.createElement('input');
      label.style.cssText = 'display:inline-flex!important;position:static!important;visibility:visible!important;opacity:1!important;flex:0 0 auto';
      input.type = 'checkbox'; input.dataset.visibility = key; input.hidden = true; input.style.display = 'none'; label.title = hint;
      const button = document.createElement('button'); button.type = 'button'; button.dataset.visibilityButton = key;button.dataset.rppButton='icon';
      button.title = title + '：' + hint; button.setAttribute('aria-label', title); button.setAttribute('aria-pressed', 'false');
      const icon = document.createElement('img');
      icon.src = api.package.url('assets/' + ({ line: 'line-visible', selected: 'hide-unselected', notes: 'hide-note' }[key]) + '.png', 'image/png'); icon.alt = ''; icon.draggable = false;
      button.append(icon);
      listen(life, button, 'click', () => { input.checked = !input.checked; input.dispatchEvent(new Event('change')); });
      label.append(input, button); root.append(label);
      listen(life, input, 'change', () => {
        flags[key] = input.checked;
        if(input.checked&&(key==='line'||key==='selected')){const other=key==='line'?'selected':'line';flags[other]=false;root.querySelector(`[data-visibility="${other}"]`).checked=false;}
        if (key === 'notes' && input.checked) for (const view of [editor.preview, editor.realtimePreview]) {
          if (view) { view.noteHitAreas = []; view.noteCenters?.clear?.(); }
        }
        for (const button of root.querySelectorAll('[data-visibility-button]')) button.setAttribute('aria-pressed', String(flags[button.dataset.visibilityButton]));
        redraw(editor);
      });
    }
    root.dataset.modInteractive = 'true';
    const sync = mountControls(api, life, root, () => settings.get('visibility'));
    life.add(settings.onChange?.(() => { sync(); redraw(editor); }));
  }
  for (const view of new Set([editor.preview, editor.realtimePreview].filter(Boolean))) {
    previewLayer(api, life, view, 'drawScene', 'visibility', null, original => function(context, chart, tempo, seconds, selectedLine, frame) {
      if (!settings.get('visibility')) return original.call(this, context, chart, tempo, seconds, selectedLine, frame);
      const active = editor.session?.lineIndex;
      const onlyCurrent = flags.selected && Number.isInteger(active) && active >= 0 && active < (chart.judgeLineList?.length ?? 0);
      const values = {};
      if (flags.line) values.forceLineOpacity = true;
      if (onlyCurrent) values.allLines = false;
      if (flags.notes) { values.passes = (this.passes ?? []).filter(pass => pass.kind === 'line'); values.showHitEffects = false; }
      return temporary(this, values, () => {
        try { return original.call(this, context, chart, tempo, seconds, onlyCurrent ? active : selectedLine, frame); }
        finally { if (flags.notes) { this.noteHitAreas = []; this.noteCenters?.clear?.(); } }
      });
    });
    patch(api, life, view, 'drawRenderHits', original => function(...args) {
      if (settings.get('visibility') && flags.notes) return;
      return original.apply(this, args);
    });
    patch(api, life, view, 'pickNoteTarget', original => function(...args) {
      if (settings.get('visibility') && flags.notes) { this.noteHitAreas = []; return null; }
      return original.apply(this, args);
    });
  }
  life.add(() => redraw(editor));
  return life.dispose;
}
export function installFreecam(api, settings) {
  const life = lifetime(), editor = api.editor, view = editor.preview, canvas = view?.canvas;
  if (!canvas) return noop;
  const center = { x: 0, y: 0 }; let drag = null, swallowUntil = 0, warnedChart = null, rotation=0;
  const hasNoise = chart => Boolean(chart?.blockAreaList?.length);
  const noise = view.noisePreview;
  const noiseCameraSupported = typeof noise?.draw === 'function' && /\btransformGeometry\b/.test(Function.prototype.toString.call(noise.draw));
  const unsupportedNoise = chart => hasNoise(chart) && !noiseCameraSupported;
  const warnNoise = chart => {
    if (warnedChart === chart) return; warnedChart = chart;
    api.notify?.("Freecam：当前噪域视图暂不支持同步自由镜头绘制与点选，已自动停用 Freecam", 'warning');
  };
  const sampleActive = () => ['eventSampler','noiseEditor','globalEvents','noiseFitPanel','noiseTrackingPanel','noteTrackingPanel','trajectoryPanel','textLinesPanel'].some(key => { const tool=editor[key]; return tool && (tool.sampleMode || tool.sampling || (key==='eventSampler' && tool.active)); });
  const eligible = chart => settings.get('freecam') && editor.hasDocument && !editor.home && view.visible && !view.spatialForeground && !editor.directPlacement?.active && !editor.spatialTool?.enabled && !sampleActive() && !unsupportedNoise(chart);
  let layoutRect=null,layoutDirty=true;
  const baseRect=()=>{if(!layoutRect||layoutDirty){layoutRect=canvas.getBoundingClientRect();layoutDirty=false;}return layoutRect;};
  const cameraOrigin=(width,height,scale=view.viewScale??1)=>({x:width/2-center.x*scale,y:height/2+center.y*scale});
  const renderBounds=(width,height,scale)=>inverseRotatedBounds(width,height,cameraOrigin(width,height,scale),rotation);
  const rotateDraw=(context,width,height,scale,run)=>withScreenRotation(context,cameraOrigin(width,height,scale),rotation,run);
  const moved = () => center.x !== 0 || center.y !== 0 || rotation!==0;
  const traceCamera=event=>{if(eligible(editor.chart))Object.assign(event.detail,{cx:center.x,cy:center.y,rotation});};
  listen(life,canvas,'rpp-trace-camera',traceCamera);
  const gpuBlocked = () => settings.get('freecam') && (Boolean(drag) || moved());
  const reset = () => { finish(); center.x = center.y = rotation = 0;layoutRect=null;syncCameraUi(editor.chart); redraw(editor); };
  const cameraUi=document.createElement('div');cameraUi.className='rpp-freecam-ui';cameraUi.dataset.modInteractive='true';cameraUi.style.cssText='position:fixed;z-index:120;display:none;gap:6px;background:#111d;padding:5px;border-radius:5px';
  let resetCommand=()=>{};const bindReset=()=>{resetCommand();resetCommand=api.commands.register({id:'freecam-reset',title:'Freecam复位',shortcut:settings.value('freecamResetShortcut'),run:reset});};bindReset();life.add(settings.onChange(key=>{if(key==='freecamResetShortcut')bindReset();}));life.add(()=>resetCommand());
  const resetButton=document.createElement('button');resetButton.type='button';resetButton.className='rpen-plus-freecam-reset';resetButton.textContent='Freecam 复位';
  listen(life,resetButton,'click',reset);cameraUi.append(resetButton);document.body.append(cameraUi);
  const border=document.createElement('div');border.className='rpp-freecam-bounds';border.style.cssText='position:fixed;pointer-events:none;z-index:99;border:2px solid #00FF00;box-sizing:border-box;display:none';document.body.append(border);
  life.add(()=>{cameraUi.remove();border.remove();});
  const syncCameraUi=chart=>{const show=eligible(chart)&&moved()&&visibleNode(canvas),r=canvas.getBoundingClientRect();cameraUi.hidden=!show;resetButton.hidden=!show;border.hidden=!show;cameraUi.style.display=show?'flex':'none';border.style.display='none';if(!show)return;cameraUi.style.left=Math.max(4,r.left+12)+'px';cameraUi.style.top=Math.max(4,r.top+12)+'px';const vp=view.viewport,scale=view.viewScale;if(!vp||!(scale>0))return;const bounds=freecamBounds(r,vp,view.viewDivisor??1,center,scale);Object.assign(border.style,{display:'block',left:bounds.left+'px',top:bounds.top+'px',width:bounds.width+'px',height:bounds.height+'px',transform:'rotate('+rotation+'rad)',transformOrigin:'50% 50%'});};
  let session=editor.session;
  const syncState=()=>{
    if(session!==editor.session||!eligible(editor.chart)){session=editor.session;if(moved()||drag)reset();else syncCameraUi(editor.chart);}
    else syncCameraUi(editor.chart);
  };
  life.add(settings.onChange?.(syncState));
  for(const event of ['editor:state','editor:chart'])life.add(api.on?.(event,syncState));
  let layoutQueued=false,disposed=false;
  const refreshLayout=()=>{layoutDirty=true;if(layoutQueued||disposed)return;layoutQueued=true;queueMicrotask(()=>{layoutQueued=false;if(disposed)return;baseRect();syncState();redraw(editor);});};
  for(const event of ['resize','scroll'])listen(life,globalThis.window,event,refreshLayout,true);
  listen(life,document,'rpen-editor-skin-changed',refreshLayout);
  if(typeof ResizeObserver==='function'){const observer=new ResizeObserver(refreshLayout);for(const node of new Set([canvas,canvas.parentElement].filter(Boolean)))observer.observe(node);life.add(()=>observer.disconnect());}
  life.add(()=>{disposed=true;});
  life.add(api.onFrame?.(()=>{if((drag||moved())&&(!eligible(editor.chart)||session!==editor.session))syncState();}));
  syncCameraUi(editor.chart);
  patch(api, life, noise, 'draw', original => function(context, chart, tempo, seconds, width, height, scale, selected, viewport, options = {}) {
    if (!eligible(chart) || !moved()) return original.call(this, context, chart, tempo, seconds, width, height, scale, selected, viewport, options);
    const camera = { ...center }, transform = this.transformGeometry;
    const project=point=>{const p=rotateScreenPoint({x:width/2+(point.x-camera.x)*scale,y:height/2-(point.y-camera.y)*scale},cameraOrigin(width,height,scale),rotation);return{...point,x:(p.x-width/2)/scale,y:(height/2-p.y)/scale};};
    const shift = entry => entry && ({ ...entry, rotation:(entry.rotation??0)+rotation,
      points: entry.points.map(project), center: project(entry.center) });
    const frame = options.sourceGuides ? { ...options, sourceGuides: options.sourceGuides.map(shift) } : options;
    return temporary(this, { transformGeometry(entry, frame) {
      return shift(typeof transform === 'function' ? transform.call(this, entry, frame) : entry);
    } }, () => original.call(this, context, chart, tempo, seconds, width, height, scale, selected, { ...viewport, ...freecamRenderBounds(width,height) }, frame));
  });
  previewLayer(api, life, view, 'draw', 'freecam', gpuBlocked, original => function(chart, ...args) {
    if (unsupportedNoise(chart) && moved()) { reset(); warnNoise(chart); }
    if(session!==editor.session||!eligible(chart)){session=editor.session;if(moved()||drag)reset();}
    let result;if (!eligible(chart) || !moved()) result=original.call(this, chart, ...args);
    else { const r=baseRect(),bounds=freecamRenderBounds(r.width,r.height),viewport=freecamViewport(r.width,r.height,this.aspectRatio??1.5);
      result=temporary(this, { viewportOverflow: false }, () => withFreecamViewportClip(canvas,viewport,bounds,()=>original.call(this, chart, ...args)));
    }
    syncCameraUi(chart);return result;
  });
  for (const method of ['drawScene', 'drawBackground']) {
    previewLayer(api, life, view, method, 'freecam', gpuBlocked, original => function(context, chart, tempo, seconds, selectedLine, frame) {
      if (!eligible(chart) || !moved()) return original.call(this, context, chart, tempo, seconds, selectedLine, frame);
      const bounds=renderBounds(frame.width,frame.height,frame.scale),run=()=>rotateDraw(context,frame.width,frame.height,frame.scale,()=>original.call(this,context,chart,tempo,seconds,selectedLine,{...frame,center:frame?.center??{...center},renderViewport:bounds,divisor:Math.max(frame.divisor??1,bounds.height/frame.scale/900),cullNotes:false}));
      return rotation&&method==='drawScene'?temporary(this.noteBatch??{}, {failed:true},()=>temporary(this.hitBatch??{}, {failed:true},run)):run();
    });
  }
  patch(api,life,view.shaderPipeline,'render',original=>function(source,target,passes,seconds,sourceFor,viewport,displaySize,...args){if(!eligible(editor.chart)||!moved()||source!==canvas)return original.call(this,source,target,passes,seconds,sourceFor,viewport,displaySize,...args);const r=baseRect();return original.call(this,source,target,passes,seconds,sourceFor,{...viewport,...freecamRenderBounds(r.width,r.height)},displaySize,...args);});
  for(const name of ['pick','pickLines','pickNoiseArea','pickNoteTarget'])patch(api,life,view,name,original=>function(x,y,...args){if(session!==editor.session||!eligible(editor.chart))syncState();if(!eligible(editor.chart)||!moved())return original.call(this,x,y,...args);const r=baseRect(),s=view.viewScale??1,p=rotation&&name!=='pickNoiseArea'?rotateScreenPoint({x,y},{x:r.left+r.width/2-center.x*s,y:r.top+r.height/2+center.y*s},-rotation):{x,y},bounds=name==='pickNoiseArea'?freecamRenderBounds(r.width,r.height):renderBounds(r.width,r.height,s);return temporary(this,{viewport:{...this.viewport,...bounds}},()=>original.call(this,p.x,p.y,...args));});
  patch(api,life,view,'drawDefaultFrame',original=>function(...args){if(eligible(editor.chart)&&moved())return;return original.apply(this,args);});
  previewLayer(api,life,view,'drawUi','freecam',gpuBlocked,original=>function(context,chart,tempo,seconds,selectedLine,frame){if(!eligible(chart)||!moved())return original.call(this,context,chart,tempo,seconds,selectedLine,frame);return rotateDraw(context,frame.width,frame.height,frame.scale,()=>{context.save();try{context.translate(-center.x*frame.scale,center.y*frame.scale);return original.call(this,context,chart,tempo,seconds,selectedLine,frame);}finally{context.restore();}});});
  previewLayer(api,life,view,'drawGuides','freecam',gpuBlocked,original=>function(context,...args){if(!eligible(editor.chart)||!moved())return original.call(this,context,...args);const r=baseRect();return rotateDraw(context,r.width,r.height,view.viewScale,()=>original.call(this,context,...args));});
  patch(api,life,view,'drawRenderHits',original=>function(context,chart,tempo,seconds,selectedLine,frame){if(!eligible(chart)||!moved())return original.call(this,context,chart,tempo,seconds,selectedLine,frame);return rotateDraw(context,frame.width,frame.height,frame.scale,()=>original.call(this,context,chart,tempo,seconds,selectedLine,{...frame,center:{...center},renderViewport:renderBounds(frame.width,frame.height,frame.scale)}));});
  function stop(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  function finish(event) {
    if (!drag || event?.pointerId != null && event.pointerId !== drag.id) return;
    const current = drag; drag = null; swallowUntil = Date.now() + 500;
    if (canvas.hasPointerCapture?.(current.id)) { try { canvas.releasePointerCapture(current.id); } catch {} }
    if (canvas.style) canvas.style.cursor = current.cursor;
    if (event?.cancelable) stop(event);
  }
  const down = event => {
    if (event.target !== canvas || event.button !== 0 || !(event.ctrlKey!==event.shiftKey) || event.altKey || event.metaKey || blocked(editor, event) || !settings.get('freecam') || !view.visible) return;
    if (unsupportedNoise(editor.chart)) { warnNoise(editor.chart); stop(event); return; }
    if (!eligible(editor.chart)) return;
    const scale = view.viewScale;
    if (!(scale > 0 && Number.isFinite(scale))) return;
    const r=baseRect(),origin={x:r.left+r.width/2-center.x*scale,y:r.top+r.height/2+center.y*scale};
    drag = { id: event.pointerId,kind:event.shiftKey?'rotate':'pan',origin,lastAngle:Math.atan2(event.clientY-origin.y,event.clientX-origin.x),x: event.clientX, y: event.clientY, scale, cx: center.x, cy: center.y, cursor: canvas.style?.cursor ?? '' };
    try { canvas.setPointerCapture?.(event.pointerId); } catch {                                                   }
    if (canvas.style) canvas.style.cursor = 'grabbing';
    stop(event);
  };
  const move = event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!eligible(editor.chart)) { syncState(); return; }
    if (event.buttons != null && !(event.buttons & 1)) { finish(event); return; }
    if(drag.kind==='rotate'){const angle=Math.atan2(event.clientY-drag.origin.y,event.clientX-drag.origin.x);if(Math.hypot(event.clientX-drag.origin.x,event.clientY-drag.origin.y)>4){rotation+=angularDelta(drag.lastAngle,angle);drag.lastAngle=angle;}}else{center.x=drag.cx-(event.clientX-drag.x)/drag.scale;center.y=drag.cy+(event.clientY-drag.y)/drag.scale;}
    stop(event); redraw(editor);
  };
  life.add(api.hook('input:before', input => {
    const event = input.event;
    if((drag||moved())&&(session!==editor.session||!eligible(editor.chart)))syncState();
    if (event.type === 'pointerdown') { down(event); if (drag) input.handled = true; }
    else if ((event.type === 'click' || event.type === 'dblclick') && event.target === canvas && (drag || Date.now() < swallowUntil)) input.handled = true;
    else if (event.type === 'mousedown' && event.target === canvas && drag) input.handled = true;
  }, 80));
  listen(life, globalThis.window, 'pointermove', move, { capture: true, passive: false });
  for (const type of ['pointerup', 'pointercancel']) listen(life, globalThis.window, type, finish, true);
  listen(life, canvas, 'lostpointercapture', finish);
  listen(life, globalThis.window, 'blur', () => finish());
  life.add(() => { finish(); reset(); });
  return life.dispose;
}
export function installPreviewZoom(api, settings) {
  const life = lifetime(), editor = api.editor;
  const zoom = event => {
    if (event.type !== 'wheel' || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || !settings.get('preview-zoom') || editor.home || !editor.hasDocument || textTarget(event.target) || document.querySelector('dialog[open]') || editor.eventSampler?.active || editor.noiseEditor?.sampleMode) return false;
    const view = [editor.preview,editor.realtimePreview].find(view => {if(!view?.canvas||view.visible===false)return false;const r=view.canvas.getBoundingClientRect();return r.width>0&&r.height>0&&event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom&&(view===editor.preview&&editor.preview.visible||view.canvas===event.target||event.target?.closest?.('.preview-wrap,.preview-overlay'));});
    if (!view || view.spatialForeground || !Number.isFinite(event.deltaY) || event.deltaY === 0) return false;
    const field = globalThis.document?.querySelector('#view-divisor');
    const value = Number(view.viewDivisor ?? 1);
    if (!(value > 0)) return false;
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.canvas.clientHeight || 800 : 1);
    const direction=Math.sign(pixels),step=Math.max(.1,Math.round(value*.1*10)/10);
    const next=Math.max(.1,Math.min(100,Math.round((value+direction*step)*10)/10));
    if (field && typeof field.onchange === 'function') {
      field.value = String(next);
      field.dispatchEvent(new Event('change',{bubbles:true}));
    } else {
      for (const target of [editor.preview,editor.realtimePreview]) if(target) target.viewDivisor=next;
      if(field)field.value=String(next);
    }
    event.preventDefault(); event.stopImmediatePropagation(); redraw(editor); return true;
  };
  life.add(api.hook('input:before', input => { if(!input.handled && zoom(input.event))input.handled=true; },80));
  for(const view of new Set([editor.preview,editor.realtimePreview].filter(Boolean)))listen(life,view.canvas,'wheel',zoom,{capture:true,passive:false});
  return life.dispose;
}
export function installEscPreview(api, settings) {
  const life = lifetime(), editor = api.editor;
  life.add(api.hook('input:before', input => {
    const event = input.event;
    if (input.handled || event.type !== 'keydown' || event.key !== 'Escape' || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !settings.get('esc-preview') || editor.preview?.visible || blocked(editor, event)) return;
    if (hasEventSelection(editor.session) || (editor.timeline?.tool ?? 0) !== 0) return;
    editor.setPreview(true, { stay: true, autoplay: false });
    input.handled = true;
  }, 70));
  return life.dispose;
}
function bindingMatches(event, binding) {
  const parts = String(binding ?? 'LEFTCTRL').toUpperCase().split(/[&+]/).filter(Boolean).map(part => part.replace(/^(LEFT|RIGHT)/, ''));
  if (!parts.length || parts.some(part => !['CTRL', 'SHIFT', 'ALT'].includes(part))) return false;
  const keys = new Set(parts);
  return Boolean(event.ctrlKey) === keys.has('CTRL') && Boolean(event.shiftKey) === keys.has('SHIFT') && Boolean(event.altKey) === keys.has('ALT') && !event.metaKey;
}
export function installLineShortcut(api, settings) {
  const life = lifetime(), editor = api.editor;let disposed=false;
  life.add(()=>{disposed=true;});
  life.add(api.hook('input:before', input => {
    const event = input.event;
    if (input.handled || event.type !== 'keydown' || !/^\d$/.test(event.key) || !event.ctrlKey || !settings.get('line-shortcut-edit') || !editor.preview?.visible || blocked(editor, event)) return;
    const hotkeys = editor.preferences?.hotkeys ?? {};
    if (!bindingMatches(event, hotkeys.SwitchLine)) return;
    const fullBindingMatches = binding => {
      if (!binding) return false;
      const parts = String(binding).toUpperCase().split(/[&+]/).filter(Boolean);
      const key = parts.pop();
      return [event.key.toUpperCase(), String(event.code).toUpperCase()].includes(key) && bindingMatches(event, parts.join('&'));
    };
    if (fullBindingMatches(hotkeys.Paste) || fullBindingMatches(hotkeys.PasteMirror)) return;
    const session=editor.session,chart=session.chart;
    queueMicrotask(()=>{if(!disposed&&settings.get('line-shortcut-edit')&&editor.session===session&&session.chart===chart&&editor.preview.visible)editor.setPreview(false,{stay:true,autoplay:false});});
  }, 60));
  return life.dispose;
}
