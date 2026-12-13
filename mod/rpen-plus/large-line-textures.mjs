// Opt-in diagnostics only. Do not cap resolution again: Preview.drawLine
// already caps raster requests, and Render Studio is intentionally separate.
const LARGE_EDGE = 8192;
const MAX_ENTRIES = 32;

export function previewLineDecodeCap(width, height) {
  const limit = Math.min(2700 / width, 1800 / height);
  return Number.isFinite(limit) && limit > 0 && limit < 1
    ? 2 ** Math.floor(Math.log2(Math.max(1 / 64, limit))) : 1;
}

function largeStaticPng(record) {
  return record?.animated === false && /\.png$/i.test(record.name ?? '') &&
    Number.isSafeInteger(record.naturalWidth) && Number.isSafeInteger(record.naturalHeight) &&
    Math.min(record.naturalWidth, record.naturalHeight) > 0 &&
    Math.max(record.naturalWidth, record.naturalHeight) >= LARGE_EDGE;
}

// Returns a cleanup function with a local stats() snapshot. No output, storage,
// prototype patches, file reads, source edits, or extra decode/render requests.
export function installLargeLineTextures(api, now = () => globalThis.performance.now()) {
  const images = api.editor?.images;
  let disposed = false;
  const entries = new Map();
  const totals = { requests: 0, aboveLineCap: 0, decodes: 0, finished: 0, failed: 0 };
  let generation = images?.generation;
  const stats = () => ({ ...totals, records: images?.generation !== generation ? [] : [...entries.values()].map(entry => {
    const record = images.records.get(entry.name);
    return { ...entry,
      bitmapWidth: record?.image?.source?.naturalWidth ?? record?.image?.source?.width ?? null,
      bitmapHeight: record?.image?.source?.naturalHeight ?? record?.image?.source?.height ?? null,
      retainedBytes: record?.image ? record.cost ?? null : 0,
    };
  }) });
  if (!images || !(images.records instanceof Map) || typeof api.patch !== 'function' ||
      typeof images.texture !== 'function' || typeof images.decode !== 'function') return Object.assign(() => {}, { stats });

  const track = record => {
    if (!largeStaticPng(record)) return null;
    // `load` clears records; never retain a previous generation's assets.
    if (generation !== images.generation) { entries.clear(); generation = images.generation; }
    let entry = entries.get(record.name);
    if (!entry) {
      if (entries.size >= MAX_ENTRIES && !entries.has(record.name)) entries.delete(entries.keys().next().value);
      entry = { name: record.name, sourceWidth: record.naturalWidth, sourceHeight: record.naturalHeight,
        role: record.name === images.backgroundName ? 'background-or-shared' : 'line',
        lineCap: previewLineDecodeCap(record.naturalWidth, record.naturalHeight), maxRequestedScale: 0,
        requests: 0, aboveLineCap: 0, decodes: 0, decodeWallMsMax: 0, lastDecodeScale: null };
      entries.set(record.name, entry);
    }
    return entry;
  };
  const undoTexture = api.patch(images, 'texture', original => function (name, scale = 1) {
    if (!disposed && this === images) {
      const entry = track(images.records.get(name));
      if (entry) {
        const requested = Number.isFinite(scale) ? Math.max(0, Math.min(1, scale)) : 1;
        totals.requests++; entry.requests++;
        entry.maxRequestedScale = Math.max(entry.maxRequestedScale, requested);
        if (entry.role === 'line' && requested > entry.lineCap) { totals.aboveLineCap++; entry.aboveLineCap++; }
      }
    }
    return original.apply(this, arguments);
  });
  const undoDecode = api.patch(images, 'decode', original => function (record) {
    const entry = !disposed && this === images ? track(record) : null;
    if (!entry) return original.apply(this, arguments);
    totals.decodes++; entry.decodes++; entry.lastDecodeScale = record.requestedScale;
    const start = now();
    const promise = original.apply(this, arguments);
    if (promise && typeof promise.then === 'function') {
      const complete = rejected => {
        if (disposed || images.records.get(record.name) !== record || entries.get(record.name) !== entry) return;
        if (rejected || record.failed) totals.failed++; else totals.finished++;
        // Includes async scheduling; not CPU decode time or transient peak memory.
        entry.decodeWallMsMax = Math.max(entry.decodeWallMsMax, now() - start);
      };
      Promise.resolve(promise).then(() => complete(false), () => complete(true));
    }
    return promise;
  });
  return Object.assign(() => {
    if (disposed) return;
    disposed = true; undoDecode?.(); undoTexture?.(); entries.clear();
  }, { stats });
}
