// Ordered sprite painter for the experimental complete preview only.
// Host playback and hit testing are deliberately not implemented here.
const MAX_EDGE = 4096;
const MAX_PIXELS = 8_388_608;
const MAX_TEXTURE_PIXELS = 4_194_304;
const TEXTURE_BUDGET = 64 * 1024 * 1024;
const TARGET_BUDGET = 128 * 1024 * 1024;
const MAX_TEXTURES = 128;
const MAX_OPS = 16_384;
const MAX_STACK = 64;
const STRIDE = 16;
const WHITE = [1, 1, 1];
const identity = () => [1, 0, 0, 1, 0, 0];
const tinted = new WeakMap();

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 origin;
layout(location=1) in vec2 axisX;
layout(location=2) in vec2 axisY;
layout(location=3) in vec4 region;
layout(location=4) in vec4 color;
layout(location=5) in vec2 flags;
uniform vec2 surface;
out vec2 uv;
flat out vec4 rgba;
flat out vec2 mode;
void main(){
  vec2 corner=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));
  vec2 position=(origin+corner.x*axisX+corner.y*axisY)/surface;
  gl_Position=vec4(position*vec2(2.0,-2.0)+vec2(-1.0,1.0),0.0,1.0);
  uv=region.xy+region.zw*corner;
  rgba=color; mode=flags;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
in vec2 uv;
flat in vec4 rgba;
flat in vec2 mode;
out vec4 outputColor;
vec4 pixel(ivec2 p,ivec2 hi){
  vec4 q=texelFetch(picture,clamp(p,ivec2(0),hi),0);
  // Host tint: multiply an opaque color over the source, then destination-in.
  return vec4((q.rgb+vec3(1.0-q.a))*rgba.rgb*q.a,q.a);
}
void main(){
  if(mode.x<0.5){outputColor=vec4(rgba.rgb*rgba.a,rgba.a);return;}
  if(mode.x<1.5){outputColor=texture(picture,uv)*rgba.a;return;}
  ivec2 dim=textureSize(picture,0), hi=dim-1;
  vec2 texel=uv*vec2(dim)-0.5, f=fract(texel);
  ivec2 i=ivec2(floor(texel));
  if(mode.y<0.5){outputColor=pixel(ivec2(floor(texel+0.5)),hi)*rgba.a;return;}
  outputColor=mix(mix(pixel(i,hi),pixel(i+ivec2(1,0),hi),f.x),
                  mix(pixel(i+ivec2(0,1),hi),pixel(i+ivec2(1),hi),f.x),f.y)*rgba.a;
}`;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = values => values.every(n => typeof n === 'number' && Number.isFinite(n));
const copyMatrix = m => ({ a:m[0], b:m[1], c:m[2], d:m[3], e:m[4], f:m[5] });
const viewport = (w,h) => ({ x:0,y:0,w,h });
function dimensions(source) {
  const w = source?.naturalWidth ?? source?.width, h = source?.naturalHeight ?? source?.height;
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1) throw Error('Invalid sprite dimensions');
  return { w,h };
}

// `force` reproduces RpeSkin.tinted(name,color), which tints even white, while
// ordinary tintedSource() bypasses its white fast path. Source identity stays
// separate from color identity so all colors reuse the same uploaded texture.
export function rpeTintedImage(source,color,force=false) {
  if (!source || !Array.isArray(color) || color.length !== 3 || !finite(color)) throw Error('Invalid sprite tint');
  const rgb = color.map(n=>Math.round(clamp(n,0,255))/255);
  if (!force && rgb.every(n=>n===1)) return source;
  const {w,h} = dimensions(source), reference = Object.freeze({width:w,height:h,naturalWidth:w,naturalHeight:h});
  tinted.set(reference,{source,rgb});
  return reference;
}

const colors = new Map([['white',[1,1,1,1]],['black',[0,0,0,1]],['transparent',[0,0,0,0]]]);
function parseColor(value) {
  if (typeof value !== 'string') throw Error('Unsupported fill style');
  const key=value.trim().toLowerCase();
  if (colors.has(key)) return colors.get(key);
  let rgba;
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(key)) {
    const hex=key.slice(1);const parts=hex.length<=4?[...hex].map(x=>x+x):hex.match(/../g);
    rgba=parts.map(x=>parseInt(x,16)/255);if(rgba.length===3)rgba.push(1);
  } else {
    const match=/^rgba?\(([^)]+)\)$/.exec(key), parts=match?.[1].split(',').map(x=>x.trim());
    if (!parts || (parts.length!==3 && parts.length!==4) || parts.some(x=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/.test(x))) throw Error('Unsupported fill color');
    rgba=parts.map((x,i)=>clamp(x.endsWith('%')?Number(x.slice(0,-1))/100:i===3?Number(x):Number(x)/255,0,1));
    if(rgba.length===3)rgba.push(1);
  }
  if (colors.size<256) colors.set(key,rgba);
  return rgba;
}

function rectangle(m,x,y,w,h) {
  if (!finite([x,y,w,h]) || m[1] || m[2]) throw Error('Only axis-aligned rectangular clips and clears are supported');
  const x0=m[0]*x+m[4], x1=m[0]*(x+w)+m[4], y0=m[3]*y+m[5], y1=m[3]*(y+h)+m[5];
  if(!finite([x0,y0,x1,y1])) throw Error('Invalid clip or clear');
  return {x:Math.min(x0,x1), y:Math.min(y0,y1), w:Math.abs(x1-x0),h:Math.abs(y1-y0)};
}
function intersect(a,b) {
  const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y);
  return {x,y,w:Math.max(0,Math.min(a.x+a.w,b.x+b.w)-x),h:Math.max(0,Math.min(a.y+a.h,b.y+b.h)-y)};
}
function scissor(rect,w,h) {
  // GL scissor can't encode an antialiased mask. Round pixel-grid viewport
  // boundaries; rotated paths and strokes are never accepted as clip input.
  const x=clamp(Math.round(rect.x),0,w),y=clamp(Math.round(rect.y),0,h);
  const right=clamp(Math.round(rect.x+rect.w),x,w),bottom=clamp(Math.round(rect.y+rect.h),y,h);
  return [x,h-bottom,right-x,bottom-y];
}

function program(gl) {
  const compiled=[];let result;
  try {
    for(const [type,source] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,FRAGMENT]]){
      const shader=gl.createShader(type);if(!shader)throw Error('GPU shader allocation failed');compiled.push(shader);
      gl.shaderSource(shader,source);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'GPU shader compilation failed');
    }
    result=gl.createProgram();if(!result)throw Error('GPU program allocation failed');
    for(const shader of compiled)gl.attachShader(result,shader);gl.linkProgram(result);
    if(!gl.getProgramParameter(result,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(result)||'GPU program link failed');
    return result;
  } catch(error) { if(result)gl.deleteProgram(result); throw error; }
  finally { for(const shader of compiled)gl.deleteShader(shader); }
}

export function createRpePreviewPainter(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false,failIfMajorPerformanceCaveat:true});
  if(!gl)throw Error('WebGL 2 unavailable');
  const textures=new Map(), stable=new WeakMap(), types=canvas.ownerDocument?.defaultView ?? globalThis;
  const scratch=canvas.ownerDocument?.createElement('canvas');
  const instances=new Float32Array(MAX_OPS*STRIDE), attrs=[2,2,2,4,4,2];
  const counts={frames:0,sprites:0,batches:0,uploads:0,failed:0};
  let shader,buffer,vao,uniform,targetBuffer,targetColor,targetWidth=0,targetHeight=0;
  let white,linearSampler,nearestSampler,textureBytes=0, frame, failedFrame=false, lost=false, disposed=false;
  const maxTexture=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const maxRenderbuffer=gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  const samples=Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA8,gl.SAMPLES)??[]).filter(x=>x>1 && x<=4).sort((a,b)=>b-a);
  const lostHandler=event=>{event.preventDefault();lost=true;frame=null;};
  canvas.addEventListener('webglcontextlost',lostHandler);
  const drop=(source,entry)=>{textures.delete(source);textureBytes-=entry.cost;gl.deleteTexture(entry.texture);};
  function dispose(){
    if(disposed)return;disposed=true;frame=null;canvas.removeEventListener('webglcontextlost',lostHandler);
    for(const [source,entry] of textures)drop(source,entry);
    if(shader)gl.deleteProgram(shader);if(buffer)gl.deleteBuffer(buffer);if(vao)gl.deleteVertexArray(vao);
    if(targetBuffer)gl.deleteFramebuffer(targetBuffer);if(targetColor)gl.deleteRenderbuffer(targetColor);
    if(white)gl.deleteTexture(white);if(linearSampler)gl.deleteSampler(linearSampler);if(nearestSampler)gl.deleteSampler(nearestSampler);
    if(scratch)scratch.width=scratch.height=1;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  try{
    shader=program(gl);buffer=gl.createBuffer();vao=gl.createVertexArray();white=gl.createTexture();
    linearSampler=gl.createSampler();nearestSampler=gl.createSampler();
    if(![buffer,vao,white,linearSampler,nearestSampler].every(Boolean))throw Error('GPU painter allocation failed');
    gl.useProgram(shader);uniform=gl.getUniformLocation(shader,'surface');gl.uniform1i(gl.getUniformLocation(shader,'picture'),0);
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,instances.byteLength,gl.STREAM_DRAW);
    let offset=0;attrs.forEach((n,i)=>{gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,STRIDE*4,offset*4);gl.vertexAttribDivisor(i,1);offset+=n;});
    for(const [sampler,filter] of [[linearSampler,gl.LINEAR],[nearestSampler,gl.NEAREST]]){
      gl.samplerParameteri(sampler,gl.TEXTURE_MIN_FILTER,filter);gl.samplerParameteri(sampler,gl.TEXTURE_MAG_FILTER,filter);
      gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.samplerParameteri(sampler,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    }
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,white);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.DITHER);
    if(gl.getError()!==gl.NO_ERROR)throw Error('GPU painter initialization failed');
  }catch(error){dispose();throw error;}
  const instance=(source,key)=>typeof types[key]==='function' && source instanceof types[key];
  function signature(source){
    if(instance(source,'HTMLImageElement')){
      if(!source.complete || !source.naturalWidth)throw Error('Image not ready');
      // The adapter must ensure that URL-backed images are not animated.
      return source.currentSrc || source.src;
    }
    if(instance(source,'ImageBitmap'))return source;
    if(stable.has(source)&&(instance(source,'HTMLCanvasElement')||instance(source,'OffscreenCanvas')))return stable.get(source);
    throw Error('Unsupported or mutable sprite source');
  }
  function texturesFor(ops){
    const needed=new Map();let bytes=0;
    for(const cmd of ops){
      const source=cmd.source;if(!source||needed.has(source))continue;
      const {w,h}=dimensions(source), ver=signature(source),cost=w*h*4;
      if(w>maxTexture||h>maxTexture||w*h>MAX_TEXTURE_PIXELS)throw Error('Sprite exceeds GPU texture budget');
      needed.set(source,{w,h,ver,cost});bytes+=cost;
      if(bytes>TEXTURE_BUDGET||needed.size>MAX_TEXTURES)throw Error('Frame exceeds GPU texture budget');
    }
    // Drop superseded revisions up front: stale storage for another source in
    // this very frame must not count against its replacement's budget.
    for(const [source,desc] of needed){
      const old=textures.get(source);
      if(old && (old.w!==desc.w || old.h!==desc.h || !Object.is(old.ver,desc.ver)))drop(source,old);
    }
    for(const [source,desc] of needed){
      const old=textures.get(source);
      if(old){textures.delete(source);textures.set(source,old);continue;}
      for(const [key,entry] of textures){
        if(textureBytes+desc.cost<=TEXTURE_BUDGET && textures.size<MAX_TEXTURES)break;
        if(!needed.has(key))drop(key,entry);
      }
      if(textureBytes+desc.cost>TEXTURE_BUDGET||textures.size>=MAX_TEXTURES)throw Error('Frame texture cache is full');
      const texture=gl.createTexture();if(!texture)throw Error('GPU sprite allocation failed');
      try{
        let input=source;
        // ImageBitmap ignores premultiplied-alpha upload flags. A one-time
        // Canvas conversion gives the host's premultiplied representation.
        if(instance(source,'ImageBitmap')){
          if(!scratch)throw Error('ImageBitmap alpha conversion unavailable');
          scratch.width=desc.w;scratch.height=desc.h;const ctx=scratch.getContext('2d');
          if(!ctx)throw Error('ImageBitmap alpha conversion failed');ctx.drawImage(source,0,0);input=scratch;
        }
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,input);
        if(gl.getError()!==gl.NO_ERROR)throw Error('GPU sprite upload failed');
      }catch(error){gl.deleteTexture(texture);throw error;}
      finally{if(scratch&&scratch.width!==1)scratch.width=scratch.height=1;}
      textures.set(source,{...desc,texture});textureBytes+=desc.cost;counts.uploads++;
    }
  }
  function target(w,h){
    if(w===targetWidth&&h===targetHeight)return;
    if(targetBuffer)gl.deleteFramebuffer(targetBuffer);
    if(targetColor)gl.deleteRenderbuffer(targetColor);
    targetWidth=targetHeight=0;
    targetBuffer=gl.createFramebuffer();targetColor=gl.createRenderbuffer();
    if(!targetBuffer||!targetColor)throw Error('GPU frame allocation failed');
    gl.bindRenderbuffer(gl.RENDERBUFFER,targetColor);
    const msaa=samples.find(n=>n*w*h*4<=TARGET_BUDGET)??0;
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER,msaa,gl.RGBA8,w,h);
    gl.bindFramebuffer(gl.FRAMEBUFFER,targetBuffer);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,targetColor);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE || gl.getError()!==gl.NO_ERROR)throw Error('GPU frame target incomplete');
    targetWidth=w;targetHeight=h;
  }
  const fail=message=>{failedFrame=true;throw Error(message);};
  function begin({width,height,clip}={}){
    frame=null;failedFrame=false;
    if(disposed||lost||gl.isContextLost())throw Error('GPU painter unavailable');
    if(![width,height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=MAX_EDGE&&n<=maxRenderbuffer)||width*height>MAX_PIXELS)throw Error('GPU frame exceeds dimensions budget');
    const bounds=viewport(width,height);
    const initialClip=clip ? intersect(bounds,rectangle(identity(),clip.x??clip.left,clip.y??clip.top,clip.width,clip.height)):bounds;
    const current=frame={width,height,ops:[]};
    let s={m:identity(),alpha:1,fillStyle:'#000000',smoothing:true,clip:initialClip};
    const stack=[];let pathRect=null, pathReady=false;
    function open(){if(frame!==current||failedFrame||disposed||lost)fail('Painter context is not recording');}
    function record(cmd){if(frame.ops.length>=MAX_OPS)fail('GPU frame exceeds draw command budget');frame.ops.push(cmd);}
    function sprite(source,args){
      open();
      const tag=tinted.get(source);if(tag)source=tag.source;
      const {w:sw,h:sh}=dimensions(source);
      if(!finite(args)||![2,4,8].includes(args.length))fail('Unsupported drawImage arguments');
      let sx=0,sy=0,xsw=sw,xsh=sh,dx,dy,dw=sw,dh=sh;
      if(args.length===8)[sx,sy,xsw,xsh,dx,dy,dw,dh]=args;
      else if(args.length===4)[dx,dy,dw,dh]=args;
      else [dx,dy]=args;
      if(xsw<0){sx+=xsw;xsw=-xsw;}if(xsh<0){sy+=xsh;xsh=-xsh;}
      if(dw<0){dx+=dw;dw=-dw;}if(dh<0){dy+=dh;dh=-dh;}
      if(!xsw||!xsh||!dw||!dh)return;
      const l=Math.max(0,sx), t=Math.max(0,sy), r=Math.min(sw,sx+xsw), b=Math.min(sh,sy+xsh);
      if(r<=l||b<=t)return;
      dx+=dw*(l-sx)/xsw;dy+=dh*(t-sy)/xsh;
      dw*= (r-l)/xsw;dh*= (b-t)/xsh;
      quad(source,dx,dy,dw,dh,l/sw,t/sh,(r-l)/sw,(b-t)/sh,tag?.rgb??WHITE,s.alpha,tag?2:1);
    }
    function quad(source,x,y,w,h,us,vs,uw,vh,rgb,alpha,mode){
      const [a,b,c,d,e,f]=s.m;
      if(!w||!h||alpha===0||!s.clip.w||!s.clip.h)return;
      const v=[a*x+c*y+e,b*x+d*y+f,a*w,b*w,c*h,d*h,us,vs,uw,vh,...rgb,alpha,mode,Number(s.smoothing)];
      if(!v.every(n=>Number.isFinite(n)&&Math.abs(n)<1e10))fail('Invalid sprite transform');
      const [px,py,ax,ay,bx,by]=v, cb=s.clip;
      if(px+Math.max(0,ax)+Math.max(0,bx)<cb.x || py+Math.max(0,ay)+Math.max(0,by)<cb.y ||
         px+Math.min(0,ax)+Math.min(0,bx)>cb.x+cb.w || py+Math.min(0,ay)+Math.min(0,by)>cb.y+cb.h)return;
      record({source,v,clip:cb,smoothing:s.smoothing});
    }
    function multiply([a,b,c,d,e,f]){
      const [u,v,w,x,y,z]=s.m;
      s.m=[u*a+w*b,v*a+x*b,u*c+w*d,v*c+x*d,u*e+w*f+y,v*e+x*f+z];
    }
    const methods={
      save(){open();if(stack.length>=MAX_STACK)fail('GPU painter stack overflow');stack.push({...s,m:[...s.m]});},
      restore(){open();if(stack.length)s=stack.pop();},
      translate(x,y){open();if(!finite([x,y]))fail('Invalid translation');multiply([1,0,0,1,x,y]);},
      scale(x,y){open();if(!finite([x,y]))fail('Invalid scale');multiply([x,0,0,y,0,0]);},
      rotate(angle){open();if(!Number.isFinite(angle))fail('Invalid rotation');const c=Math.cos(angle),s=Math.sin(angle);multiply([c,s,-s,c,0,0]);},
      transform(...values){open();if(values.length!==6||!finite(values))fail('Invalid transformation');multiply(values);},
      getTransform(){open();return copyMatrix(s.m);},
      resetTransform(){open();s.m=identity();},
      setTransform(...values){open();if(values.length===1&&values[0])values=['a','b','c','d','e','f'].map(k=>values[0][k]);if(values.length!==6||!finite(values))fail('Invalid transformation');s.m=values;},
      beginPath(){open();pathReady=true;pathRect=null;},
      rect(x,y,w,h){open();if(!pathReady||pathRect)fail('Only a single rectangle clip is supported');pathRect=rectangle(s.m,x,y,w,h);},
      clip(rule){open();if(!pathRect||(rule!==undefined&&rule!=='nonzero'&&rule!=='evenodd'))fail('Only a single rectangle clip is supported');s.clip=intersect(s.clip,pathRect);},
      clearRect(x,y,w,h){open();const clip=intersect(s.clip,rectangle(s.m,x,y,w,h));if(clip.w&&clip.h)record({clear:true,clip});},
      fillRect(x,y,w,h){open();if(!finite([x,y,w,h]))fail('Invalid rectangle');const [r,g,b,a]=parseColor(s.fillStyle);quad(null,x,y,w,h,0,0,0,0,[r,g,b],a*s.alpha,0);},
      drawImage(source,...args){sprite(source,args);},
      drawTintedImage(source,color,...args){sprite(rpeTintedImage(source,color),args);},
    };
    const safe=(fn)=>(...args)=>{try{return fn(...args);}catch(error){failedFrame=true;throw error;}};
    for(const key of Object.keys(methods))methods[key]=safe(methods[key]);
    return new Proxy(methods,{
      get(target,key){
        if(Object.hasOwn(target,key))return target[key];
        if(key==='canvas')return canvas;
        if(key==='globalAlpha')return s.alpha;
        if(key==='fillStyle')return s.fillStyle;
        if(key==='imageSmoothingEnabled')return s.smoothing;
        if(key==='imageSmoothingQuality')return 'low';
        if(key==='globalCompositeOperation')return 'source-over';
        if(key==='filter')return 'none';
        if(['shadowBlur','shadowOffsetX','shadowOffsetY'].includes(key))return 0;
        if(typeof key==='symbol')return undefined;
        return fail(`Unsupported Canvas operation: ${key}`);
      },
      set(_target,key,value){
        open();
        if(key==='globalAlpha'){if(Number.isFinite(value)&&value>=0&&value<=1)s.alpha=value;return true;}
        if(key==='fillStyle'){try{parseColor(value);}catch(error){return fail(error.message);}s.fillStyle=value;return true;}
        if(key==='imageSmoothingEnabled'){s.smoothing=Boolean(value);return true;}
        if((key==='imageSmoothingQuality'&&value==='low')||(key==='filter'&&value==='none')||(key==='globalCompositeOperation'&&value==='source-over')||(['shadowBlur','shadowOffsetX','shadowOffsetY'].includes(key)&&value===0))return true;
        return fail(`Unsupported Canvas state: ${String(key)}`);
      },
    });
  }
  function flush(){
    const current=frame;frame=null;
    if(!current||disposed||lost||gl.isContextLost()||failedFrame){counts.failed++;return false;}
    const {width:w,height:h,ops}=current;
    let batchCount=0,spriteCount=0;
    try{
      texturesFor(ops);target(w,h);
      // All commands and texture uploads were validated before touching a frame.
      // Draw into a private target; expose only a successful full-frame blit.
      gl.bindFramebuffer(gl.FRAMEBUFFER,targetBuffer);gl.disable(gl.SCISSOR_TEST);
      gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);gl.useProgram(shader);gl.uniform2f(uniform,w,h);
      gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      for(let i=0;i<ops.length;){
        const first=ops[i];gl.scissor(...scissor(first.clip,w,h));
        if(first.clear){gl.clear(gl.COLOR_BUFFER_BIT);i++;continue;}
        let j=i;
        while(j<ops.length&&!ops[j].clear&&ops[j].source===first.source&&ops[j].clip===first.clip&&ops[j].smoothing===first.smoothing){instances.set(ops[j].v,(j-i)*STRIDE);j++;}
        gl.bindTexture(gl.TEXTURE_2D,first.source?textures.get(first.source).texture:white);
        gl.bindSampler(0,first.smoothing?linearSampler:nearestSampler);
        gl.bufferSubData(gl.ARRAY_BUFFER,0,instances,0,(j-i)*STRIDE);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,j-i);
        batchCount++;spriteCount+=j-i;i=j;
      }
      gl.disable(gl.SCISSOR_TEST);
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GPU scene submission failed');
      if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,targetBuffer);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GPU frame presentation failed');
      gl.flush();counts.frames++;counts.batches+=batchCount;counts.sprites+=spriteCount;return true;
    }catch{counts.failed++;return false;}
  }
  return {begin,flush,present:flush,abort(){frame=null;},markStable(source,version){stable.set(source,version);},dispose,stats:()=>({...counts,textureBytes,textures:textures.size,lost})};
}
