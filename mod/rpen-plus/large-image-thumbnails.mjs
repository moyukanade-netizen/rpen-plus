import { AssetLibraryPanel } from '@rpen/ui/asset-library.mjs';
import { LinePanel } from '@rpen/ui/line-panel.mjs';
import { AssetMetadataReader } from '@rpen/platform/asset-metadata.mjs';

const MAX_THUMB = 256, MAX_QUEUE = 24, MAX_CACHE = 24;
const MAX_PACKED = 64 * 1024 * 1024, MAX_INFLATED = 1024 * 1024 * 1025;
const sig = [137, 80, 78, 71, 13, 10, 26, 10];
const headerCache = new WeakMap();

// Header examination does not instantiate Image, ImageBitmap or a full-size canvas.
export function oversizedPng(bytes) {
  if (!ArrayBuffer.isView(bytes) || bytes.byteLength < 33) return null;
  if (headerCache.has(bytes)) return headerCache.get(bytes);
  const result = inspect(bytes);
  headerCache.set(bytes, result);
  return result;
}
function inspect(bytes) {
  const a = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dv = new DataView(a.buffer, a.byteOffset, a.byteLength);
  if (!sig.every((x, i) => a[i] === x) || dv.getUint32(8) !== 13 || dv.getUint32(12) !== 0x49484452) return null;
  const w = dv.getUint32(16), h = dv.getUint32(20);
  if (!w || !h || (Math.max(w, h) <= 4096 && w * h <= 8_388_608)) return null;
  // APNG acTL is required before the first IDAT. Preserve the existing behavior
  // for animation; none of this code converts an animation to a still image.
  for (let p = 33; p + 12 <= a.length;) {
    const length = dv.getUint32(p), type = dv.getUint32(p + 4);
    if (type === 0x6163544c) return null;
    if (type === 0x49444154 || length > a.length - p - 12) break;
    p += length + 12;
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 })[a[25]];
  const supported = !!channels && a[24] === 8 && a[26] === 0 && a[27] === 0 && a[28] === 0 &&
    Math.max(w, h) <= 32768 && (w * channels + 1) * h <= MAX_INFLATED && a.length <= MAX_PACKED;
  return { width: w, height: h, supported };
}

// Runs in one worker, without imports or a document. Inflate sequentially, keeping
// two source rows and one small output buffer. Incoming compressed chunks are
// bounded; no complete decompressed image is materialized.
export async function downsamplePngRows({ compressed, width, height, color, palette, transparency, maxSide }) {
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 })[color];
  const scale = Math.min(maxSide / width, maxSide / height, 1);
  const outW = Math.max(1, Math.round(width * scale)), outH = Math.max(1, Math.round(height * scale));
  const pixels = new Uint8ClampedArray(outW * outH * 4), stride = width * channels;
  let row = new Uint8Array(stride + 1), previous = new Uint8Array(stride + 1);
  const samples = Int32Array.from({ length: outW }, (_, x) => 1 + Math.min(width - 1, Math.floor((x + .5) * width / outW)) * channels);
  if (color === 3 && (!palette?.length || palette.length > 768 || palette.length % 3)) throw Error('Invalid PNG palette');
  const grayKey = transparency?.length === 2 ? transparency[0] * 256 + transparency[1] : -1;
  const rgbKey = transparency?.length === 6 ? [0, 2, 4].map(p => transparency[p] * 256 + transparency[p + 1]) : null;
  let offset = 0, y = 0, outputY = 0;
  const target = i => Math.floor((i + .5) * height / outH);
  // Supply at most 4 KiB per pull so even highly compressible runs cannot
  // inflate an entire giant PNG in a single input write.
  let compressedOffset = 0;
  const input = new ReadableStream({ async pull(controller) {
    if (compressedOffset === compressed.size) { controller.close(); return; }
    const end = Math.min(compressed.size, compressedOffset + 4096);
    const chunk = await compressed.slice(compressedOffset, end).arrayBuffer(); compressedOffset = end;
    controller.enqueue(new Uint8Array(chunk));
  } });
  const reader = input.pipeThrough(new DecompressionStream('deflate')).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (let p = 0; p < value.length;) {
        if (y >= height) throw Error('PNG has excess decoded data');
        const n = Math.min(row.length - offset, value.length - p);
        row.set(value.subarray(p, p + n), offset); offset += n; p += n;
        if (offset !== row.length) continue;
        // PNG filters are applied to bytes (not pixels), wrapping modulo 256.
        const mode = row[0], start = channels + 1;
        switch (mode) {
          case 0: break;
          case 1: for (let i = start; i <= stride; i++) row[i] += row[i - channels]; break;
          case 2: for (let i = 1; i <= stride; i++) row[i] += previous[i]; break;
          case 3:
            for (let i = 1; i < start; i++) row[i] += previous[i] >> 1;
            for (let i = start; i <= stride; i++) row[i] += (row[i - channels] + previous[i]) >> 1;
            break;
          case 4:
            for (let i = 1; i < start; i++) row[i] += previous[i];
            for (let i = start; i <= stride; i++) {
              const l = row[i - channels], u = previous[i], c = previous[i - channels];
              const pl = Math.abs(u-c), pu = Math.abs(l-c), pc = Math.abs(l+u-2*c);
              row[i] += pl <= pu && pl <= pc ? l : pu <= pc ? u : c;
            }
            break;
          default: throw Error('Invalid PNG filter');
        }
        if (outputY < outH && y === target(outputY)) {
          let k = outputY * outW * 4;
          for (const i of samples) {
            const r = row[i];
            if (color === 3) {
              if (r * 3 + 2 >= palette.length) throw Error('Invalid PNG palette index');
              pixels[k++] = palette[r * 3]; pixels[k++] = palette[r * 3 + 1]; pixels[k++] = palette[r * 3 + 2]; pixels[k++] = transparency?.[r] ?? 255;
            } else if (color === 0 || color === 4) {
              pixels[k++] = r; pixels[k++] = r; pixels[k++] = r; pixels[k++] = color === 4 ? row[i + 1] : r === grayKey ? 0 : 255;
            } else {
              const g = row[i + 1], b = row[i + 2];
              pixels[k++] = r; pixels[k++] = g; pixels[k++] = b;
              pixels[k++] = color === 6 ? row[i + 3] : rgbKey && r === rgbKey[0] && g === rgbKey[1] && b === rgbKey[2] ? 0 : 255;
            }
          }
          outputY++;
        }
        const tmp = previous; previous = row; row = tmp; offset = 0; y++;
      }
    }
    if (y !== height || offset || outputY !== outH) throw Error('Truncated PNG data');
    return { pixels, width: outW, height: outH };
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
}

function pngPayload(bytes, info) {
  const a = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dv = new DataView(a.buffer, a.byteOffset, a.byteLength);
  const parts = []; let palette, transparency, end = false;
  for (let p = 33; p + 12 <= a.length;) {
    const length = dv.getUint32(p), type = dv.getUint32(p + 4);
    if (length > a.length - p - 12) break;
    const chunk = a.subarray(p + 8, p + 8 + length);
    if (type === 0x49444154) { if (parts.length >= 16384) throw Error('PNG has too many chunks'); parts.push(chunk); }
    else if (type === 0x504c5445 && length <= 768) palette = chunk.slice();
    else if (type === 0x74524e53 && length <= 256) transparency = chunk.slice();
    else if (type === 0x49454e44) { end = length === 0; break; }
    p += length + 12;
  }
  if (!parts.length || !end) throw Error('Truncated PNG');
  return { compressed: new Blob(parts), width: info.width, height: info.height, color: a[25], palette, transparency, maxSide: MAX_THUMB };
}

const workerSource = `${downsamplePngRows.toString()}
self.onmessage=async ({data})=>{
 try{
  const {width,height,pixels}=await downsamplePngRows(data);
  const canvas=new OffscreenCanvas(width,height);
  canvas.getContext('2d').putImageData(new ImageData(pixels,width,height),0,0);
  self.postMessage(await canvas.convertToBlob({type:'image/png'}));
 }catch{self.postMessage(null);}
};`;

export function installLargeImageThumbnails(api) {
  if (typeof document === 'undefined' || typeof api?.patch !== 'function') return () => {};
  const doc = document, view = doc.defaultView ?? globalThis;
  const src = Object.getOwnPropertyDescriptor(view.HTMLImageElement?.prototype ?? {}, 'src');
  if (!src?.set || !src?.get) return () => {};
  const queue = [], cache = new WeakMap(), cacheKeys = [], undos = [];
  let disposed = false, worker, active, unavailable = false;
  // Data URLs are only for the small worker output. They need no revocation when
  // an entry is evicted while a displayed thumbnail is still mounted.
  const formatAlt = img => { if (!img.alt) img.alt = '超大图片'; };
  const status = (img, state) => { img.decoding = 'async'; img.loading = 'lazy'; img.dataset.rppLargeThumbnail = state; };
  const inUse = job => job.images.some(img => img.isConnected);
  const store = (bytes, url) => {
    cache.set(bytes, url);
    const index = cacheKeys.findIndex(ref => ref.deref() === bytes);
    if (index >= 0) cacheKeys.splice(index, 1);
    cacheKeys.push(new WeakRef(bytes));
    if (cacheKeys.length > MAX_CACHE) { const key = cacheKeys.shift().deref(); if (key) cache.delete(key); }
  };
  function render(img, url) {
    if (!img.isConnected || img.dataset.rppLargeThumbnail !== 'pending') return;
    if (url) { status(img, 'ready'); src.set.call(img, url); }
    else { status(img, 'unavailable'); formatAlt(img); }
  }
  function finish(job, url) {
    if (disposed || active !== job) return;
    active = undefined; store(job.bytes, url);
    for (const img of job.images) render(img, url);
    pump();
  }
  function startWorker() {
    if (worker) return true;
    if (unavailable || typeof view.Worker !== 'function' || typeof view.OffscreenCanvas !== 'function' || typeof view.DecompressionStream !== 'function') return false;
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    try {
      worker = new view.Worker(url);
      worker.onmessage = ({ data }) => {
        const job = active;
        if (!job || disposed) return;
        if (!data || data.size > 300000 || data.type !== 'image/png') { finish(job, null); return; }
        const reader = new view.FileReader();
        reader.onload = () => finish(job, String(reader.result)); reader.onerror = () => finish(job, null);
        reader.readAsDataURL(data);
      };
      worker.onerror = () => {
        unavailable = true; worker?.terminate(); worker = undefined;
        if (active) finish(active, null);
      };
      return true;
    } catch { unavailable = true; return false; }
    finally { URL.revokeObjectURL(url); }
  }
  function pump() {
    if (active || disposed) return;
    while (queue.length && !active) {
      const job = queue.shift();
      if (!inUse(job)) continue;
      if (startWorker()) {
        active = job;
        try { worker.postMessage(pngPayload(job.bytes, job.info)); }
        catch { finish(job, null); }
      } else { for (const img of job.images) render(img, null); }
    }
  }
  function enqueue(img, bytes, info) {
    status(img, 'pending'); formatAlt(img);
    if (!info.supported) { render(img, null); return; }
    if (cache.has(bytes)) { const url = cache.get(bytes); store(bytes, url); render(img, url); return; }
    const job = active?.bytes === bytes ? active : queue.find(job => job.bytes === bytes);
    if (job) { job.images = job.images.filter(img => img.isConnected); job.images.push(img); return; }
    for (let i = queue.length - 1; i >= 0; i--) if (!inUse(queue[i])) queue.splice(i, 1);
    if (queue.length >= MAX_QUEUE) { render(img, null); return; }
    queue.push({ bytes, info, images: [img] });
    pump();
  }
  function wrapRender(original, getAssets, target) {
    return function (...args) {
      if (disposed) return original.apply(this, args);
      const assets = getAssets(this), host = this.host;
      if (!(assets instanceof Map) || !host || ![...assets.values()].some(oversizedPng)) return original.apply(this, args);
      const create = doc.createElement, descriptor = Object.getOwnPropertyDescriptor(doc, 'createElement'), delayed = [];
      let rendering = true;
      const wrapped = function (tag, ...rest) {
        const img = create.call(this, tag, ...rest);
        if (String(tag).toLowerCase() !== 'img' || Object.hasOwn(img, 'src')) return img;
        let held = null;
        // Scope flag rather than factory equality: another feature can stack a
        // temporary factory on top (e.g. the existing LinePanel lazy loading).
        Object.defineProperty(img, 'src', { configurable: true, get() { return held ?? src.get.call(img); }, set(value) {
          if (rendering && typeof value === 'string' && value.startsWith('blob:')) { held = value; return; }
          held = null; src.set.call(img, value);
        } });
        delayed.push([img, () => held]);
        return img;
      };
      doc.createElement = wrapped;
      try { return original.apply(this, args); }
      finally {
        rendering = false;
        if (doc.createElement === wrapped) {
          if (descriptor) Object.defineProperty(doc, 'createElement', descriptor); else delete doc.createElement;
        }
        for (const [img, value] of delayed) {
          const url = value(); delete img.src;
          if (!url || !host.contains(img)) continue;
          const name = target === 'line' ? img.closest('[data-texture]')?.dataset.texture :
            img.closest('.asset-row')?.dataset.assetPath ?? (img.closest('.asset-details') ? img.alt : undefined);
          const bytes = assets.get(name), info = oversizedPng(bytes);
          if (info) enqueue(img, bytes, info);
          else src.set.call(img, url);
        }
      }
    };
  }
  // Do not separately wrap renderDetails: it is called inside render(), so its
  // image assignment is already held by the single synchronous scope.
  try {
    undos.push(api.patch(AssetLibraryPanel.prototype, 'render', original => wrapRender(original, panel => panel.getContext()?.assets, 'library')));
    undos.push(api.patch(LinePanel.prototype, 'render', original => wrapRender(original, panel => panel.getAssets(), 'line')));
    undos.push(api.patch(AssetMetadataReader.prototype, 'read', original => function (bytes, ...args) {
      const info = oversizedPng(bytes);
      return info ? Promise.resolve({ kind: 'image', width: info.width, height: info.height }) : original.call(this, bytes, ...args);
    }));
  } catch (error) { for (const undo of undos.reverse()) undo?.(); throw error; }
  return () => {
    if (disposed) return;
    disposed = true;
    worker?.terminate(); worker = undefined;
    for (const job of [active, ...queue]) for (const img of job?.images ?? []) render(img, null);
    active = undefined; queue.length = 0;
    for (const ref of cacheKeys.splice(0)) { const key = ref.deref(); if (key) cache.delete(key); }
    for (const undo of undos.reverse()) undo?.();
  };
}
