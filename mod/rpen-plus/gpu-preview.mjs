import { Preview } from '@rpen/ui/preview.mjs';
import { RpeSkin } from '@rpen/ui/skin.mjs';
import { originalEditorContext } from '@rpen/ui/editor-skin-canvas.mjs';
import { previewGpuInteropReason, registerPreviewDrawLayer } from './preview-controls.mjs';

const native = Object.fromEntries(['draw','drawLine','drawScene','drawBackground','drawUi','prepareViewportOverflowFrame'].map(key => [key, Preview.prototype[key]]));
const nativeTint = RpeSkin.prototype.tintedSource;
const MIN_RUN = 8, MAX_RUN = 512, MAX_PIXELS = 4_194_304, MAX_EDGE = 4096;
const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 org;
layout(location=1) in vec2 du;
layout(location=2) in vec2 dv;
layout(location=3) in vec4 tint;
uniform vec2 surface;
out vec2 uv;
flat out vec4 rgba;
void main(){
  uv=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));
  vec2 p=(org+uv.x*du+uv.y*dv)/surface;
  gl_Position=vec4(2.0*p.x-1.0,1.0-2.0*p.y,0.0,1.0); rgba=tint;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
in vec2 uv;
flat in vec4 rgba;
out vec4 outColor;
vec4 tinted(ivec2 at,ivec2 hi){
  vec4 q=texelFetch(picture,clamp(at,ivec2(0),hi),0);
  if(all(equal(rgba.rgb,vec3(1.0))))return q;
  // CPU first draws the premultiplied source, multiplies by an opaque colour,
  // then destination-in restores source alpha. Tint before interpolation.
  return vec4((q.rgb+vec3(1.0-q.a))*rgba.rgb*q.a,q.a);
}
void main(){
  ivec2 dim=textureSize(picture,0);
  vec2 t=uv*vec2(dim)-0.5; ivec2 p=ivec2(floor(t)); vec2 f=fract(t);
  ivec2 hi=dim-1;
  outColor=mix(mix(tinted(p,hi),tinted(p+ivec2(1,0),hi),f.x),
               mix(tinted(p+ivec2(0,1),hi),tinted(p+ivec2(1),hi),f.x),f.y)*rgba.a;
}`;

function makePainter(doc) {
  const canvas = doc.createElement('canvas'); canvas.width = canvas.height = 1;
  const scratch = doc.createElement('canvas'); scratch.width = scratch.height = 1;
  const gl = canvas.getContext('webgl2', { alpha:true, premultipliedAlpha:true, antialias:true, depth:false, stencil:false, preserveDrawingBuffer:true, failIfMajorPerformanceCaveat:true });
  if (!gl) return null;
  let program, buffer, texture, vao, uniform, lastSource, lost = false;
  const data = new Float32Array(MAX_RUN * 10);
  const stop = event => { lost = true; event.preventDefault(); };
  canvas.addEventListener('webglcontextlost',stop);
  function dispose() {
    canvas.removeEventListener('webglcontextlost',stop);
    if (program) gl.deleteProgram(program);
    if (buffer) gl.deleteBuffer(buffer);
    if (texture) gl.deleteTexture(texture);
    if (vao) gl.deleteVertexArray(vao);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.width = canvas.height = scratch.width = scratch.height = 1; lastSource = null;
  }
  try {
    program = gl.createProgram();
    for (const [type,src] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,FRAGMENT]]) {
      const shader=gl.createShader(type);
      try { gl.shaderSource(shader,src);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('GPU line shader failed');gl.attachShader(program,shader); }
      finally { gl.deleteShader(shader); }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('GPU line link failed');
    uniform=gl.getUniformLocation(program,'surface');buffer=gl.createBuffer();vao=gl.createVertexArray();texture=gl.createTexture();
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.STREAM_DRAW);
    for (let loc=0;loc<4;loc++){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,loc===3?4:2,gl.FLOAT,false,40,loc*8);gl.vertexAttribDivisor(loc,1);}
    gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.DITHER);
  } catch { dispose(); return null; }
  return { dispose, render(batch,w,h) {
    if (lost || gl.isContextLost() || !w || !h || w*h>MAX_PIXELS || w>MAX_EDGE || h>MAX_EDGE) return false;
    try {
      const source=batch[0].source;
      if (source!==lastSource) {
        const sw=source.naturalWidth??source.width,sh=source.naturalHeight??source.height;
        if (!sw || !sh || sw*sh>MAX_PIXELS || sw>MAX_EDGE || sh>MAX_EDGE) return false;
        // ImageBitmap ignores UNPACK_PREMULTIPLY_ALPHA_WEBGL. Convert once to
        // a CanvasImageSource whose alpha is unambiguously premultiplied on upload.
        scratch.width=sw;scratch.height=sh;
        const ctx=scratch.getContext('2d');ctx.drawImage(source,0,0);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,scratch);
        if (gl.getError()!==gl.NO_ERROR) {lastSource=null;return false;}
        lastSource=source;
      }
      if (canvas.width!==w)canvas.width=w;if (canvas.height!==h)canvas.height=h;
      for(let i=0;i<batch.length;i++)data.set(batch[i].gpu,i*10);
      gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);gl.uniform2f(uniform,w,h);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,batch.length*10);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,batch.length);
      return !gl.isContextLost() && canvas;
    } catch { return false; }
  } };
}

function item(preview,ctx,line,state,scale){
  if (!line.Texture || line.Texture==='line.png' || line.extended?.textEvents?.length ||
      ctx.canvas!==preview.canvas || originalEditorContext(ctx)!==ctx || ctx.globalCompositeOperation!=='source-over' ||
      ctx.filter!=='none' || ctx.shadowBlur || ctx.shadowOffsetX || ctx.shadowOffsetY || !ctx.imageSmoothingEnabled || ctx.imageSmoothingQuality!=='low') return null;
  if (!Array.isArray(state.color)||state.color.length!==3 || !state.color.every(Number.isFinite) || ![scale,state.scaleX,state.scaleY,state.alpha].every(Number.isFinite)) return null;
  const { images }=preview;
  const descriptor=images?.describe?.(line.Texture);
  if (!descriptor || descriptor.animated!==false || !descriptor.image || typeof images.texture!=='function') return null;
  // Match the host drawLine's decoded mip selection (including its viewport cap).
  const max=descriptor.naturalWidth&&descriptor.naturalHeight ? Math.min(2700/descriptor.naturalWidth,1800/descriptor.naturalHeight) : Infinity;
  const cap=Number.isFinite(max)&&max<1 ? 2**Math.floor(Math.log2(Math.max(1/64,max))) : 1;
  const raw=images.texture(line.Texture,Math.min(cap,scale*Math.max(Math.abs(state.scaleX),Math.abs(state.scaleY))*(globalThis.devicePixelRatio||1)));
  if (!raw) return null;
  const source=raw.source??raw, sw=raw.naturalWidth??raw.width,sh=raw.naturalHeight??raw.height;
  if (!(sw>0&&sh>0)) return null;
  const [ax,ay]=line.anchor??[.5,.5],m=ctx.getTransform();
  const w=sw*scale*state.scaleX,h=sh*scale*state.scaleY;
  const x=-w*ax,y=-h*(1-ay);
  const tint=state.color.map(n=>Math.round(Math.max(0,Math.min(255,n)))/255);
  const gpu=[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f,m.a*w,m.b*w,m.c*h,m.d*h,...tint,Math.max(0,Math.min(1,state.alpha/255))];
  if(!gpu.every(Number.isFinite))return null;
  return {source,gpu,m,line,state,scale,tinted:tint.some(t=>t!==1)};
}

const diagnostics = new WeakMap();
export const peekGpuPreview = preview => diagnostics.get(preview)?.() ?? null;

export function installGpuPreview(api,{createPainter=makePainter}={}){
  const p=api.editor?.preview, counts={frames:0,batches:0,lines:0,failed:0,previewFrames:0,considered:0};
  const reasons = {};
  const noteReason = reason => { reasons[reason] = (reasons[reason] ?? 0) + 1; };
  const stats = () => ({...counts,reasons:{...reasons},canvas:{width:p?.canvas?.width??0,height:p?.canvas?.height??0}});
  if(!p || typeof api.patch!=='function' || !p.canvas?.ownerDocument || Object.keys(native).some(key=>typeof p[key]!=='function'))
    return Object.assign(()=>{}, {stats:()=>({...stats(), unavailable:'unsupported-host'})});
  if(diagnostics.has(p)) return Object.assign(()=>{}, {stats:diagnostics.get(p)});
  diagnostics.set(p,stats);
  let painter, disabled=false, active=null, ownDraw, ownLine, ownPass, lineBase, passBase;
  const flush=scope=>{
    const items=scope.items;
    if(!items.length)return;
    scope.items=[];
    const ctx=scope.ctx;
    if(items.length>=MIN_RUN&&scope.tinted&&!disabled){
      let rendered=false;
      try {
        painter??=createPainter(p.canvas.ownerDocument);
        rendered=painter?.render(items,p.canvas.width,p.canvas.height);
        if(rendered){
          // Reset projection only; the native Canvas clip remains in force.
          ctx.save();try {ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.drawImage(rendered,0,0);}finally{ctx.restore();}
          counts.batches++;counts.lines+=items.length;return;
        }
      } catch { /* Native ordered fallback below. */ }
      counts.failed++;disabled=true;painter?.dispose();painter=null;
    }
    for(const n of items){ctx.save();try{ctx.setTransform(n.m);native.drawLine.call(p,ctx,n.line,n.state,n.scale);}finally{ctx.restore();}}
  };
  const offPass=api.patch(p,'prepareViewportOverflowFrame',original=>{passBase=original;return ownPass=function(...args){
    const result=original.apply(this,args), scope=active, frame=args[4];
    if(!scope || this!==p)return result;
    if(this.overflowRefreshRequired){scope.reason='overflow';return result;}
    if(frame?.shaderEffects?.length){scope.reason='active-shader';return result;}
    const {width,height}=p.canvas;
    if(width*height>MAX_PIXELS || width>MAX_EDGE || height>MAX_EDGE){scope.reason='oversized-canvas';return result;}
    if(!Array.isArray(this.passes)||this.passes[Symbol.iterator]!==Array.prototype[Symbol.iterator]||this.passes.filter!==Array.prototype.filter){scope.reason='unknown-passes';return result;}
    counts.considered++;
    const passes=scope.passes=this.passes;
    function decorate(list){
      const decorated=list.slice();
      Object.defineProperties(decorated,{
        [Symbol.iterator]:{value:function*(){
          for(const pass of list){
            if(pass.kind!=='line')flush(scope);
            scope.line=pass.kind==='line';yield pass;
          }
          scope.line=false;flush(scope);
        }},
        // Preserve the visibility wrapper's filtered passes AND the ordered flushes.
        filter:{value:(...args)=>decorate(Array.prototype.filter.apply(list,args))},
      });
      return decorated;
    }
    this.passes=scope.iterable=decorate(passes);return result;
  };});
  const offLine=api.patch(p,'drawLine',original=>{lineBase=original;return ownLine=function(ctx,line,state,scale){
    const scope=active;
    if(!scope?.line || this!==p)return original.call(this,ctx,line,state,scale);
    const n=disabled?null:item(p,ctx,line,state,scale);
    if(!n){flush(scope);return original.call(this,ctx,line,state,scale);}
    if(scope.items.length && (scope.ctx!==ctx || scope.items[0].source!==n.source || scope.items.length===MAX_RUN))flush(scope);
    if(!scope.items.length){scope.ctx=ctx;scope.tinted=false;}
    scope.items.push(n);scope.tinted||=n.tinted;
  };});
  const offDraw=api.patch(p,'draw',original=>registerPreviewDrawLayer(p,ownDraw=function(...args){
    if(this!==p || active || !p.visible)return original.apply(this,args);
    counts.previewFrames++;
    const interop = previewGpuInteropReason(p,'draw',p.draw,ownDraw) || previewGpuInteropReason(p,'draw',original,native.draw) ||
      ['drawScene','drawBackground','drawUi'].map(key=>previewGpuInteropReason(p,key,p[key],native[key])).find(Boolean);
    const reason = interop || (lineBase!==native.drawLine || passBase!==native.prepareViewportOverflowFrame || p.drawLine!==ownLine ||
      p.prepareViewportOverflowFrame!==ownPass || p.skin?.tintedSource!==nativeTint ? 'unknown-wrapper' :
      disabled ? 'gpu-failure' : p.viewportOverflow!==false ? 'overflow' : p.spatialForeground||p.largeChartView ? 'unsupported-view' : null);
    if(reason){noteReason(reason);return original.apply(this,args);}
    const before=counts.batches, priorFailed=counts.failed, scope=active={items:[],line:false};
    try{return original.apply(this,args);}finally{
      if(scope.iterable&&this.passes===scope.iterable)this.passes=scope.passes;
      active=null;
      if(counts.batches>before)counts.frames++;
      else noteReason(scope.reason ?? (counts.failed>priorFailed ? 'gpu-failure' : 'no-eligible-batch'));
    }
  },original));
  return Object.assign(()=>{offDraw();offLine();offPass();painter?.dispose();painter=null;disabled=true;diagnostics.delete(p);},{stats});
}
