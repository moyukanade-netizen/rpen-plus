export function withFreecamViewportClip(canvas, viewport, bounds, run) {
  const descriptor = Object.getOwnPropertyDescriptor(canvas, 'getContext');
  const getContext = canvas.getContext, contexts = new WeakMap();
  let firstClip = true;
  canvas.getContext = function(type, ...options) {
    const context = getContext.call(this, type, ...options);
    if (type !== '2d' || !context) return context;
    if (contexts.has(context)) return contexts.get(context);
    let path = null;
    const methods = new Map();
    const pathMethods = new Set(['moveTo', 'lineTo', 'arc', 'arcTo', 'ellipse', 'bezierCurveTo', 'quadraticCurveTo', 'roundRect', 'closePath']);
    const proxy = new Proxy(context, {
      get(target, key) {
        if (key === 'beginPath') return () => { path = []; return target.beginPath(); };
        if (key === 'rect') return (...args) => { if (path) path.push(args); return target.rect(...args); };
        if (key === 'clip') return (...args) => {
          const rect = path?.length === 1 ? path[0] : null;
          const expected = [viewport.left, viewport.top, viewport.width, viewport.height];
          if (firstClip && args.length === 0 && rect?.length === 4 && rect.every((value, i) => Math.abs(value - expected[i]) < 0.01)) {
            target.beginPath(); target.rect(bounds.left, bounds.top, bounds.width, bounds.height);
          }
          firstClip = false;
          return target.clip(...args);
        };
        const value = Reflect.get(target, key, target);
        if (typeof value !== 'function') return value;
        if (pathMethods.has(key)) return (...args) => { path = null; return value.apply(target, args); };
        if (methods.get(key)?.original !== value) methods.set(key, { original: value, bound: value.bind(target) });
        return methods.get(key).bound;
      },
      set: (target, key, value) => Reflect.set(target, key, value, target),
    });
    contexts.set(context, proxy);
    return proxy;
  };
  try { return run(); }
  finally {
    if (descriptor) Object.defineProperty(canvas, 'getContext', descriptor);
    else delete canvas.getContext;
  }
}
export function freecamRenderBounds(width, height) {
  return { left: 0, top: 0, width, height };
}
export function freecamViewport(width, height, ratio = 1.5) {
  const logicalWidth = Math.min(1350, 900 * ratio), logicalHeight = Math.min(900, 1350 / ratio);
  const scale = Math.min(width / logicalWidth, height / logicalHeight);
  return { scale, width: logicalWidth * scale, height: logicalHeight * scale,
    left: (width - logicalWidth * scale) / 2, top: (height - logicalHeight * scale) / 2 };
}
