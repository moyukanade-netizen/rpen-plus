// Standalone Preview.drawGuides replacement. Inject host functions so the
// renderer uses the installed host's merge and number-formatting semantics.
export function createStoryboardGuideRenderer(mergeGuides, formatLineNumbers) {
  const geometry = new WeakMap();
  const labelsKey = Symbol('storyboard guide labels');

  function merged(preview, guides, scale) {
    let frame = geometry.get(preview);
    if (frame && frame.scale === scale && frame.values.length === guides.length * 4) {
      const { values } = frame;
      let offset = 0;
      for (const guide of guides) {
        if (!Object.is(values[offset], guide.x) || !Object.is(values[offset + 1], guide.y) ||
            !Object.is(values[offset + 2], guide.rotation) || values[offset + 3] !== guide.index) break;
        offset += 4;
      }
      if (offset === values.length) return frame.groups;
    }
    const groups = mergeGuides(guides, scale, true);
    const values = frame?.values.length === guides.length * 4 ? frame.values : new Float64Array(guides.length * 4);
    let offset = 0;
    for (const guide of guides) {
      values[offset++] = guide.x; values[offset++] = guide.y;
      values[offset++] = guide.rotation; values[offset++] = guide.index;
    }
    frame = { scale, groups, values };
    geometry.set(preview, frame);
    return groups;
  }

  function labelCache(preview, context, scale, lines) {
    const hostCache = preview.guideTextCache;
    if (preview.guideChart !== preview.chart || preview.guideScale !== scale) {
      hostCache.clear(); preview.guideChart = preview.chart; preview.guideScale = scale;
    }
    // The host clears this map when document fonts change. Keep a single symbol
    // entry so those invalidations work without adding a second font listener.
    let partition = hostCache.get(labelsKey);
    if (!partition || partition.lines !== lines) {
      partition = { lines, contexts: new WeakMap() };
      hostCache.set(labelsKey, partition);
    }
    const style = [context.font, context.direction, context.lang, context.fontKerning, context.fontStretch,
      context.fontVariantCaps, context.letterSpacing, context.wordSpacing, context.textRendering].join('|');
    let cached = partition.contexts.get(context);
    if (!cached || cached.style !== style) {
      cached = { style, singletons: new Map(), previousGroups: new Map(), currentGroups: new Map(), lineCount: lines.length };
      partition.contexts.set(context, cached);
    } else if (cached.lineCount !== lines.length) {
      cached.singletons.clear(); cached.previousGroups.clear(); cached.currentGroups.clear(); cached.lineCount = lines.length;
    }
    [cached.previousGroups, cached.currentGroups] = [cached.currentGroups, cached.previousGroups];
    cached.currentGroups.clear();
    return cached;
  }

  function labelFor(cache, context, lines, index, indices, bounded, scale, fontSize) {
    const multiple = indices?.length > 1;
    let label = (multiple ? cache.previousGroups : cache.singletons).get(index);
    let parent = -1;
    if (!multiple) {
      parent = Number(lines[index]?.father ?? -1);
      if (label && Object.is(label.parent, parent) && (!bounded || label.measured)) return label;
    } else if (label && indices.length === label.indices.length && (!bounded || label.measured)) {
      let i = 0;
      for (; i < indices.length; i++) {
        if (indices[i] !== label.indices[i] || !Object.is(Number(lines[indices[i]]?.father ?? -1), label.parents[i])) break;
      }
      if (i === indices.length) { cache.currentGroups.set(index, label); return label; }
    }
    const text = formatLineNumbers(indices ?? [index], lines);
    const metrics = bounded ? context.measureText(text) : null;
    label = { text, measured: bounded, parent,
      left: -Math.max(metrics?.width / 2 || 0, metrics?.actualBoundingBoxLeft || 0) - 2,
      right: Math.max(metrics?.width / 2 || 0, metrics?.actualBoundingBoxRight || 0) + 2,
      top: 4 * scale - Math.max(fontSize, metrics?.actualBoundingBoxAscent || 0) - 2,
      bottom: 4 * scale + Math.max(fontSize * 2, metrics?.actualBoundingBoxDescent || 0) + 2 };
    if (multiple) {
      label.indices = indices.slice();
      label.parents = indices.map(i => Number(lines[i]?.father ?? -1));
    }
    // No unbounded accumulation when a merged group changes membership.
    if (multiple) cache.currentGroups.set(index, label);
    else if (Number.isInteger(index) && index >= 0 && index < lines.length) cache.singletons.set(index, label);
    return label;
  }

  function drawGuides(context, scale, selectedLine) {
    const elements = this.spatialForeground ? this.spatialElements : null;
    const lineNumbers = this.lineNumbers && elements?.planeNumbers !== false;
    const lineArrows = this.lineArrows && elements?.planeArrows !== false;
    if (!lineNumbers && !lineArrows) return;
    const matrix = context.getTransform?.();
    const bounded = Boolean(matrix && Number.isFinite(matrix.a) && context.canvas?.width > 0 && context.canvas?.height > 0 &&
      !context.shadowBlur && !context.shadowOffsetX && !context.shadowOffsetY && (!context.filter || context.filter === 'none'));
    const canvasWidth = context.canvas?.width, canvasHeight = context.canvas?.height;
    const fontSize = 30 * scale;
    const lines = this.chart.judgeLineList;
    context.save();
    let cache;
    if (lineNumbers) {
      context.font = `${fontSize}px RPEGame, sans-serif`; context.textAlign = 'center'; context.textBaseline = 'top';
      cache = labelCache(this, context, scale, lines);
    }
    const guides = this.guides;
    // With merging disabled each guide is already its own group. Do not copy
    // every geometry object or allocate singleton member arrays for this case.
    const doMerge = this.mergeLineNumbers === undefined || Boolean(this.mergeLineNumbers);
    const groups = doMerge ? merged(this, guides, scale) : guides;
    let lastRotation, cosine, sine, angle;
    for (const group of groups) {
      const indices = doMerge ? group.indices : undefined;
      // SameValueZero, as used by Array.includes in the host implementation.
      const selected = indices ? indices.includes(selectedLine) : group.index === selectedLine || (Number.isNaN(group.index) && Number.isNaN(selectedLine));
      if (!lineNumbers && !(lineArrows && selected)) continue;
      const label = lineNumbers ? labelFor(cache, context, lines, group.index, indices, bounded, scale, fontSize) : undefined;
      if (!Object.is(group.rotation, lastRotation) || angle === undefined) {
        lastRotation = group.rotation; angle = group.rotation * Math.PI / 180;
        if (bounded) { cosine = Math.cos(angle); sine = Math.sin(angle); }
      }
      if (bounded) {
        const arrow = lineArrows && selected ? 50 * scale : 0;
        const left = Math.min(label?.left ?? 0, -arrow), right = Math.max(label?.right ?? 0, arrow);
        const top = Math.min(label?.top ?? 0, -arrow), bottom = Math.max(label?.bottom ?? 0, arrow);
        const a = matrix.a * cosine + matrix.c * sine, b = matrix.b * cosine + matrix.d * sine;
        const c = matrix.c * cosine - matrix.a * sine, d = matrix.d * cosine - matrix.b * sine;
        const x = matrix.a * group.x + matrix.c * group.y + matrix.e, y = matrix.b * group.x + matrix.d * group.y + matrix.f;
        if (x + Math.max(left * a, right * a) + Math.max(top * c, bottom * c) < -1 || x + Math.min(left * a, right * a) + Math.min(top * c, bottom * c) > canvasWidth + 1 ||
            y + Math.max(left * b, right * b) + Math.max(top * d, bottom * d) < -1 || y + Math.min(left * b, right * b) + Math.min(top * d, bottom * d) > canvasHeight + 1) continue;
      }
      context.save(); context.translate(group.x, group.y); context.rotate(angle);
      context.fillStyle = selected ? '#00c800' : '#fff';
      if (lineNumbers) context.fillText(label.text, 0, 4 * scale);
      if (lineArrows && selected) {
        const arrow = this.skin?.images.get('Arrow2');
        if (arrow) {
          context.save(); context.rotate(Math.PI); context.drawImage(arrow, -25 * scale, -25 * scale, 50 * scale, 50 * scale); context.restore();
        } else {
          context.beginPath(); context.moveTo(0, -24 * scale); context.lineTo(-12 * scale, -8 * scale); context.lineTo(12 * scale, -8 * scale); context.closePath(); context.fill();
        }
      }
      context.restore();
    }
    context.restore();
  }
  drawGuides.clear = preview => {
    geometry.delete(preview);
    preview.guideTextCache?.delete(labelsKey);
  };
  return drawGuides;
}
