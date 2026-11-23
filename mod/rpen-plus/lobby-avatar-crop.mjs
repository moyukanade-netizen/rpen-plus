// The viewport and PNG export share this source rectangle (minimum cover at zoom 1).
export function avatarCropRect(width, height, zoom = 1, x = .5, y = .5) {
  if (!(width > 0 && height > 0) || width > 4096 || height > 4096) throw Error('头像解码尺寸不能超过 4096 × 4096');
  zoom = Math.max(1, Math.min(4, Number(zoom) || 1));
  const side = Math.min(width, height) / zoom;
  const clamp = (n, max) => Math.max(0, Math.min(max, n));
  return { x: clamp((Number(x) || 0) * width - side / 2, width - side), y: clamp((Number(y) || 0) * height - side / 2, height - side), side, zoom };
}
export async function decodeAvatarSource(file, doc = document) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('请选择 PNG、JPEG 或 WebP 图片');
  if (!file.size || file.size > 4 * 1024 * 1024) throw Error('头像原始文件不能超过 4 MiB');
  let image, objectURL;
  const close = () => { image?.close?.(); image = null; if (objectURL) { URL.revokeObjectURL(objectURL); objectURL = null; } };
  try {
    if (typeof globalThis.createImageBitmap === 'function') image = await createImageBitmap(file);
    else { objectURL = URL.createObjectURL(file); image = await new Promise((resolve, reject) => { const img = doc.createElement('img'); img.onload = () => resolve(img); img.onerror = () => reject(Error('图片解码失败')); img.src = objectURL; }); }
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    avatarCropRect(width, height);
    return { image, width, height, close };
  } catch (error) { close(); throw error; }
}
export async function exportAvatarCrop(source, state = {}, doc = document) {
  const { x, y, side } = avatarCropRect(source.width, source.height, state.zoom, state.x ?? .5, state.y ?? .5);
  const canvas = doc.createElement('canvas'); canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d'); if (!context) throw Error('此环境不支持头像处理');
  context.drawImage(source.image, x, y, side, side, 0, 0, 128, 128);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob || blob.size > 64 * 1024) throw Error('处理后的 PNG 超过 64 KiB，请选择更简单的图片');
  let binary = ''; for (const byte of new Uint8Array(await blob.arrayBuffer())) binary += String.fromCharCode(byte);
  return { pngBase64: btoa(binary), preview: canvas };
}
export function createAvatarCrop(doc, source, { confirm, cancel, fail }) {
  const root = doc.createElement('div'); root.className = 'lobby-avatar-crop';
  const canvas = doc.createElement('canvas'); canvas.width = canvas.height = 256; canvas.setAttribute('aria-label', '拖动图片调整头像裁剪');
  const zoom = doc.createElement('input'); zoom.type = 'range'; zoom.min = '1'; zoom.max = '4'; zoom.step = '.01'; zoom.value = '1'; zoom.setAttribute('aria-label', '头像缩放');
  let state = { zoom: 1, x: .5, y: .5 }, pointer = null, closed = false;
  const paint = () => { const rect = avatarCropRect(source.width, source.height, state.zoom, state.x, state.y); state = { zoom: rect.zoom, x: (rect.x + rect.side / 2) / source.width, y: (rect.y + rect.side / 2) / source.height }; const context = canvas.getContext('2d'); context.clearRect(0, 0, 256, 256); context.drawImage(source.image, rect.x, rect.y, rect.side, rect.side, 0, 0, 256, 256); };
  const release = () => { const previous = pointer; pointer = null; try { if (previous && canvas.hasPointerCapture?.(previous.id)) canvas.releasePointerCapture(previous.id); } catch {} };
  canvas.onpointerdown = event => { if (closed || event.button !== 0) return; event.preventDefault(); canvas.setPointerCapture(event.pointerId); pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }; };
  canvas.onpointermove = event => { if (!pointer || pointer.id !== event.pointerId || closed) return; const rect = avatarCropRect(source.width, source.height, state.zoom, state.x, state.y), size = canvas.getBoundingClientRect().width; if (!size) return; state.x -= (event.clientX - pointer.x) / size * rect.side / source.width; state.y -= (event.clientY - pointer.y) / size * rect.side / source.height; pointer.x = event.clientX; pointer.y = event.clientY; paint(); };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = release;
  zoom.oninput = () => { if (!closed) { state.zoom = Number(zoom.value); paint(); } };
  const action = (text, run) => { const b = doc.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = run; return b; };
  const done = action('确认裁剪并预览', async () => { if (closed) return; done.disabled = true; try { const result = await exportAvatarCrop(source, state, doc); if (!closed) confirm(result); } catch (error) { if (!closed) fail(error); } finally { if (!closed) done.disabled = false; } });
  root.append(canvas, zoom, action('重置裁剪', () => { if (!closed) { state = { zoom: 1, x: .5, y: .5 }; zoom.value = '1'; paint(); } }), done, action('取消裁剪', () => { if (!closed) cancel(); })); paint();
  return { root, close() { if (closed) return; release(); closed = true; canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = zoom.oninput = null; source.close(); root.remove(); } };
}
