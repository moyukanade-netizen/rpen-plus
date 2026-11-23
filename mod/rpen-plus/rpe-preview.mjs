import { Preview } from '@rpen/ui/preview.mjs';
import { RpeSkin } from '@rpen/ui/skin.mjs';
import { ResourceNoteSkin } from '@rpen/ui/resource-note-skin.mjs';
import { originalEditorContext } from '@rpen/ui/editor-skin-canvas.mjs';
import { noiseRenderingLayers } from '@rpen/core/noise-skin.mjs';
import { previewGpuInteropReason } from './preview-controls.mjs';
import { createRpePreviewPainter, rpeTintedImage } from './rpe-preview-painter.mjs';

// Experimental RPE-style sprite composition, not the RPE renderer. The host
// still samples the chart, selects/culls sprites and calculates picking data.
const methods = ['draw','prepareViewportOverflowFrame','drawScene','drawBackground','drawUi','drawLine','drawHits','drawRenderHits'];
const native = Object.fromEntries(methods.map(key=>[key,Preview.prototype[key]]));
const skinMethods = ['tinted','tintedSource','head','hold'];
const nativeSkin = Object.fromEntries(skinMethods.map(key=>[key,RpeSkin.prototype[key]]));
const packMethods = ['source','head','hold','noteScale'];
const nativePack = Object.fromEntries(packMethods.map(key=>[key,ResourceNoteSkin.prototype[key]]));
const spriteTint = (_name, source, color) => source ? rpeTintedImage(source, color) : null;
function knownSkin(skin){
  if(!skin)return true;
  const pack=skin.resourcePack;
  return !skinMethods.some(key=>skin[key]!==nativeSkin[key]) && (!pack ||
    (Object.getPrototypeOf(pack)===ResourceNoteSkin.prototype && !pack.info?.holdRepeat && !packMethods.some(key=>pack[key]!==nativePack[key])));
}
const providers = new WeakMap();
const MAX_EDGE = 4096, MAX_PIXELS = 8_388_608;

export const peekRpePreview = view => providers.get(view)?.();

// Only scoped to the synchronous scene recording call. The same skin can be
// used by the native foreground/other previews: never return a tagged sprite
// to their Canvas2D drawing code.
function withTints(skin, callback) {
  if (!skin) return callback();
  const restore = [];
  try {
    const tint=(target,key,value)=>{
      const original=Object.getOwnPropertyDescriptor(target,key);
      Object.defineProperty(target,key,{value,configurable:true,writable:true});
      restore.push(()=>original ? Object.defineProperty(target,key,original) : delete target[key]);
    };
    tint(skin,'tinted',function(name,color){const source=this.images.get(name);return source ? rpeTintedImage(source,color,true):null;});
    tint(skin,'tintedSource',spriteTint);
    // Native resource packs capture their tint function at construction.
    // Only adapt the known non-pattern path; CPU hits run after restoration.
    if(skin.resourcePack)tint(skin.resourcePack,'tintSource',spriteTint);
    return callback();
  } finally { for(const off of restore.reverse()) off(); }
}

export function installRpePreview(api, {createPainter=createRpePreviewPainter}={}) {
  const p = api.editor?.preview;
  const counts = {frames:0,previewFrames:0,considered:0,failed:0};
  const reasons = {};
  let active, canvas, painter, disabled = false, unavailable, background, backgroundVersion=0;
  const noteReason = reason => { reasons[reason] = (reasons[reason] ?? 0)+1; };
  const stats = () => ({...counts,reasons:{...reasons},unavailable,canvas:{width:p?.canvas?.width??0,height:p?.canvas?.height??0},...(()=>{const s=painter?.stats?.();return s?{batches:s.batches??0,sprites:s.sprites??0}:{};})()});
  const noop = Object.assign(()=>{}, {stats});
  if (!p || typeof api.patch !== 'function' || !p.canvas?.ownerDocument || methods.some(key=>key!=='drawRenderHits' && typeof p[key]!=='function')) { unavailable='unsupported-host';return noop; }
  if (providers.has(p)) return Object.assign(()=>{}, {stats:providers.get(p)});
  providers.set(p,stats);
  const offs = [], phases = new Map();
  let installedDraw;
  const own = (key, fn) => phases.set(key, fn);
  const installDraw = fn => offs.push(api.patch(p,'draw',original=>{
    const value = fn(original); installedDraw={value,original}; return value;
  }));
  function frameMethods(){
    const restore=[];
    const undo=()=>{for(const off of restore.reverse())off();};
    try{
      for(const [key,wrap] of phases){
        const desc=Object.getOwnPropertyDescriptor(p,key), previous=p[key], value=wrap(previous);
        Object.defineProperty(p,key,{configurable:true,writable:true,value});
        restore.push(()=>{if(p[key]===value){if(desc)Object.defineProperty(p,key,desc);else delete p[key];}});
      }
      return undo;
    }catch{undo();return null;}
  }
  let foregroundStyle;
  const hide = () => {
    if(canvas)canvas.hidden=true;
    if(foregroundStyle){
      const {style,old,priority}=foregroundStyle;
      if(style.getPropertyValue('position')==='relative' && style.getPropertyPriority('position')==='important'){
        if(old)style.setProperty('position',old,priority);else style.removeProperty('position');
      }
      foregroundStyle=undefined;
    }
  };
  function show() {
    // The absolute world surface and the flow canvas must be painted in DOM
    // order. Position the foreground without removing it from flow.
    if(!foregroundStyle){const style=p.canvas.style;foregroundStyle={style,old:style.getPropertyValue('position'),priority:style.getPropertyPriority('position')};style.setProperty('position','relative','important');}
    canvas.hidden=false;
  }
  const disposeSurface = () => { hide(); painter?.dispose(); painter=undefined; canvas?.remove(); canvas=undefined; background=undefined; };
  const methodReason = () => {
    for(const key of methods){
      const w = key==='draw' ? installedDraw : undefined;
      const reason = w ? previewGpuInteropReason(p,key,p[key],w.value) || previewGpuInteropReason(p,key,w.original,native[key]) : previewGpuInteropReason(p,key,p[key],native[key]);
      if(reason)return reason;
    }
    if(!knownSkin(p.skin))return 'unsupported-skin';
    return null;
  };
  const surface = () => {
    const parent=p.canvas.parentElement;
    if(!parent)return null;
    if(!canvas){
      canvas=p.canvas.ownerDocument.createElement('canvas');
      canvas.setAttribute('aria-hidden','true');
      canvas.className='rpp-preview-world';
      Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
      canvas.hidden=true;
      parent.insertBefore(canvas,p.canvas);
      painter=createPainter(canvas);
    } else if(canvas.parentElement!==parent || canvas.nextSibling!==p.canvas) parent.insertBefore(canvas,p.canvas);
    return painter;
  };
  const drop = (scope, reason) => { scope.reason=reason;scope.ctx=null;painter?.abort?.();hide(); };
  const fail = scope => { drop(scope,'gpu-failure');counts.failed++;disabled=true;disposeSurface(); };
  try {
    // Native draw samples current effects immediately before this hook. No scan
    // or approximation using state from the previous frame.
    own('prepareViewportOverflowFrame', original=>function(...args){
      const value=original.apply(this,args), scope=active, f=args[4];
      if(this!==p || !scope || scope.reason)return value;
      const {width,height}=p.canvas;
      const reason = f?.shaderEffects?.length ? 'active-shader' : this.overflowRefreshRequired ? 'overflow' :
        !f?.viewport ? 'unsupported-view' : width<1 || height<1 || width>MAX_EDGE || height>MAX_EDGE || width*height>MAX_PIXELS ? 'oversized-canvas' : null;
      if(reason)drop(scope,reason); else scope.frame=f;
      return value;
    });
    own('drawBackground',original=>function(ctx,chart,tempo,seconds,line,info){
      const scope=active;
      if(this!==p || !scope?.frame || scope.reason)return original.call(this,ctx,chart,tempo,seconds,line,info);
      if(originalEditorContext(ctx)!==ctx || !ctx.getTransform || ctx.globalCompositeOperation!=='source-over' || ctx.filter && ctx.filter!=='none' || ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY){
        drop(scope,'unsupported-context');return original.call(this,ctx,chart,tempo,seconds,line,info);
      }
      const m=ctx.getTransform(), v=scope.frame.viewport;
      if(![m.a,m.b,m.c,m.d,m.e,m.f].every(Number.isFinite) || m.b || m.c || m.a<=0 || m.d<=0){drop(scope,'unsupported-context');return original.call(this,ctx,chart,tempo,seconds,line,info);}
      try {
        const gpu=surface();
        if(!gpu)throw Error('No GPU surface');
        const facade=gpu.begin({width:p.canvas.width,height:p.canvas.height,clip:{x:v.left*m.a+m.e,y:v.top*m.d+m.f,width:v.width*m.a,height:v.height*m.d}});
        if(!facade)throw Error('Cannot begin GPU frame');
        scope.ctx=facade;
        facade.setTransform(m);
        facade.imageSmoothingEnabled=ctx.imageSmoothingEnabled;
        facade.imageSmoothingQuality=ctx.imageSmoothingQuality;
        // Native paints this opaque bed when shaders are enabled even if no
        // effect is active. It must move with the background when CPU clears.
        if(this.applyShaders){facade.fillStyle='#111';facade.fillRect(v.left,v.top,v.width,v.height);}
        original.call(this,facade,chart,tempo,seconds,line,info);
        const bg=p.backgroundFrame;
        if(bg?.canvas){
          if(background?.canvas!==bg.canvas || background?.image!==bg.image || background?.key!==bg.key){
            background={canvas:bg.canvas,image:bg.image,key:bg.key};backgroundVersion++;
          }
          painter.markStable?.(bg.canvas,backgroundVersion);
        } else background=undefined;
        scope.background=[original,ctx,chart,tempo,seconds,line,info];
        counts.considered++;
      } catch { fail(scope);return original.call(this,ctx,chart,tempo,seconds,line,info); }
    });
    own('drawHits',original=>function(ctx,...args){
      if(this===p && active?.ctx===ctx){active.hits=[original,args];return;}
      return original.call(this,ctx,...args);
    });
    own('drawScene',original=>function(ctx,...args){
      const scope=active;
      if(this!==p || !scope?.ctx || scope.reason)return original.call(this,ctx,...args);
      try {
        withTints(p.skin,()=>original.call(this,scope.ctx,...args));
        if(!painter.flush())throw Error('Cannot present GPU frame');
      } catch {
        // CPU still contains its original opaque bed. Background and world
        // can be drawn normally without redrawing the host application frame.
        fail(scope);
        const [bg,...bgArgs]=scope.background;bg.apply(this,bgArgs);
        return original.call(this,ctx,...args);
      }
      const v=scope.frame.viewport;
      ctx.clearRect(v.left,v.top,v.width,v.height);
      scope.ctx=null;scope.rendered=true;
      if(scope.hits){const [hits,hitArgs]=scope.hits;hits.call(this,ctx,...hitArgs);}
    });
    installDraw(original=>function(chart,...args){
      if(this!==p || active)return original.call(this,chart,...args);
      if(!p.visible){hide();return original.call(this,chart,...args);}
      counts.previewFrames++;
      let reason=disabled?'gpu-failure':p.viewportOverflow!==false?'overflow':p.spatialForeground||p.largeChartView||p.opacity!==1?'unsupported-view':methodReason();
      if(!reason && noiseRenderingLayers(chart).length)reason='noise';
      if(!reason && p.images?.backgroundAnimated)reason='animated-texture';
      if(!reason){
        for(const line of chart.judgeLineList??[]){
          if(line.extended?.textEvents?.length){reason='text-line';break;}
          if(line.isGif || p.images?.describe?.(line.Texture)?.animated){reason='animated-texture';break;}
        }
      }
      if(reason){hide();noteReason(reason);return original.call(this,chart,...args);}
      // Incompatible frames must retain native method identity: host overflow
      // capture/memoization uses equality with the Preview prototype.
      const undo=frameMethods();
      if(!undo){hide();noteReason('unsupported-host');return original.call(this,chart,...args);}
      const scope=active={}; let success=false;
      try { const value=original.call(this,chart,...args);success=true;return value; }
      finally {
        active=null;undo();
        if(success&&scope.rendered){show();counts.frames++;}
        else {hide();noteReason(scope.reason??'unsupported-view');}
      }
    });
  } catch (error) { for(const off of offs.reverse())off();providers.delete(p);disposeSurface();throw error; }
  p.invalidate?.();
  return Object.assign(()=>{
    for(const off of offs.splice(0).reverse())off();
    disposeSurface();providers.delete(p);disabled=true;p.invalidate?.();
  },{stats});
}
