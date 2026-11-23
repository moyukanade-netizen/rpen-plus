import { decodeAvatarSource, exportAvatarCrop } from './lobby-avatar-crop.mjs';
export { decodeAvatarSource, createAvatarCrop } from './lobby-avatar-crop.mjs';
export const AVATAR_PRESETS = ['note', 'wave', 'leaf', 'star', 'moon', 'grid'];
export const AVATAR_FILE_LIMIT = 4 * 1024 * 1024;
export function avatarRemoteURL(avatar, endpoint) {
  if (avatar?.kind !== 'custom' || !/^[a-f0-9]{64}$/.test(avatar.version ?? '') || typeof avatar.url !== 'string') return null;
  try {
    const url = new URL(avatar.url, endpoint.origin);
    return url.origin === endpoint.origin && !url.username && !url.password && !url.hash && /^\/api\/v1\/avatars\/[A-Za-z0-9_-]{1,128}$/.test(url.pathname) && url.search === '?version=' + avatar.version ? url.href : null;
  } catch { return null; }
}
// Only locally defined geometry; never interpolate user strings into SVG/HTML.
export function drawAvatar(canvas, preset = 'note') {
  const c = canvas.getContext?.('2d'); if (!c) return;
  canvas.width = canvas.height = 128;
  c.fillStyle = '#254e49'; c.fillRect(0, 0, 128, 128); c.strokeStyle = c.fillStyle = '#a6f1cd'; c.lineWidth = 7; c.lineCap = 'round';
  c.beginPath();
  if (preset === 'wave') { for (let x = 20; x <= 108; x++) { const y = 64 + Math.sin((x - 20) / 14) * 23; x === 20 ? c.moveTo(x, y) : c.lineTo(x, y); } c.stroke(); }
  else if (preset === 'leaf') { c.ellipse(64, 64, 23, 38, .65, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#254e49'; c.beginPath(); c.moveTo(42, 94); c.lineTo(83, 35); c.stroke(); }
  else if (preset === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 17 : 39; const x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); c.fill(); }
  else if (preset === 'moon') { c.arc(64, 64, 35, 0, Math.PI * 2); c.fill(); c.fillStyle = '#254e49'; c.beginPath(); c.arc(81, 49, 32, 0, Math.PI * 2); c.fill(); }
  else if (preset === 'grid') { for (const x of [32, 64, 96]) for (const y of [32, 64, 96]) c.fillRect(x - 8, y - 8, 16, 16); }
  else { c.moveTo(73, 84); c.lineTo(73, 29); c.lineTo(96, 36); c.stroke(); c.beginPath(); c.ellipse(57, 88, 19, 13, -.4, 0, Math.PI * 2); c.fill(); }
}
const avatarBlobs = new Map(), avatarDocuments = new WeakMap();
function trackAvatar(doc, wrap) {
  if (typeof MutationObserver !== 'function') return;
  let tracker = avatarDocuments.get(doc);
  if (!tracker) {
    tracker = { nodes: new Map() };
    tracker.observer = new MutationObserver(() => { for (const [node, seen] of tracker.nodes) { if (node.isConnected) tracker.nodes.set(node, true); else if (seen) { node.dispose(); tracker.nodes.delete(node); } } });
    tracker.observer.observe(doc.body, { childList: true, subtree: true }); avatarDocuments.set(doc, tracker);
  }
  tracker.nodes.set(wrap, wrap.isConnected);
  return () => { tracker.nodes.delete(wrap); if (!tracker.nodes.size) { tracker.observer.disconnect(); avatarDocuments.delete(doc); } };
}
async function fetchAvatarBlob(src, signal) {
  if (avatarBlobs.has(src)) { const blob = avatarBlobs.get(src); avatarBlobs.delete(src); avatarBlobs.set(src, blob); return blob; }
  const response = await fetch(src, { signal, credentials: 'omit', redirect: 'error', cache: 'no-store' });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0].trim() !== 'image/png') throw Error('头像图片响应无效');
  if (Number(response.headers.get('content-length')) > 65536) throw Error('头像图片过大');
  const reader = response.body?.getReader(); if (!reader) throw Error('头像图片响应无效');
  const chunks = []; let length = 0;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength; if (length > 65536) throw Error('头像图片过大'); chunks.push(value); } } finally { await reader.cancel().catch(() => {}); }
  const blob = new Blob(chunks, { type: 'image/png' }), bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  if (length < 33 || ![137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n) || view.getUint32(12) !== 0x49484452 || view.getUint32(16) !== 128 || view.getUint32(20) !== 128) throw Error('头像 PNG 尺寸或格式无效');
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
  if (digest !== new URL(src).searchParams.get('version')) throw Error('头像版本与图片不一致');
  avatarBlobs.set(src, blob); while (avatarBlobs.size > 64) avatarBlobs.delete(avatarBlobs.keys().next().value);
  return blob;
}
export function createAvatarNode(doc, avatar, endpoint) {
  const wrap = doc.createElement('span'); wrap.className = 'lobby-avatar'; wrap.setAttribute('aria-hidden', 'true');
  const canvas = doc.createElement('canvas'); drawAvatar(canvas, AVATAR_PRESETS.includes(avatar?.presetId) ? avatar.presetId : 'note'); wrap.append(canvas);
  const src = avatarRemoteURL(avatar, endpoint), controller = new AbortController(); let objectURL, closed = false, untrack;
  wrap.dispose = () => { if (closed) return; closed = true; controller.abort(); if (objectURL) URL.revokeObjectURL(objectURL); untrack?.(); };
  if (src) {
    const image = doc.createElement('img'); image.alt = ''; image.referrerPolicy = 'no-referrer'; image.hidden = true; wrap.append(image);
    wrap.ready = (async () => {
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const blob = await fetchAvatarBlob(src, controller.signal); if (closed) throw Error('操作已取消');
        objectURL = URL.createObjectURL(blob);
        await new Promise((resolve, reject) => { const abort = () => reject(Error('操作已取消')); controller.signal.addEventListener('abort', abort, { once: true }); image.onload = () => { controller.signal.removeEventListener('abort', abort); resolve(); }; image.onerror = () => { controller.signal.removeEventListener('abort', abort); reject(Error('头像图片解码失败')); }; image.src = objectURL; });
        if (closed || image.naturalWidth !== 128 || image.naturalHeight !== 128) throw Error('头像图片尺寸无效');
        canvas.hidden = true; image.hidden = false;
      } catch (error) { image.hidden = true; canvas.hidden = false; if (objectURL) { URL.revokeObjectURL(objectURL); objectURL = null; } throw Error('头像图片加载失败，尚不能确认可见；请重试或升级服务：' + error.message); }
      finally { clearTimeout(timer); image.onload = image.onerror = null; }
    })(); wrap.ready.catch(() => {}); untrack = trackAvatar(doc, wrap);
  } else { wrap.ready = avatar?.kind === 'custom' ? Promise.reject(Error('服务器头像地址无效，请升级服务后重试')) : Promise.resolve(); wrap.ready.catch(() => {}); }
  return wrap;
}
export async function prepareAvatar(file, doc = document) {
  const source = await decodeAvatarSource(file, doc);
  try { return await exportAvatarCrop(source, {}, doc); } finally { source.close(); }
}
export function waitForAvatarImage(wrap, { signal } = {}) {
  if (!signal) return wrap.ready;
  return new Promise((resolve, reject) => {
    const abort = () => { wrap.dispose?.(); reject(Error('操作已取消')); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    wrap.ready.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
