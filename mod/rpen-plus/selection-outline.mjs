export function installSelectionOutline(api, settings) {
  const timeline = api.editor.timeline;
  if (!timeline?.draw) return () => {};
  const off = api.patch(timeline, 'draw', original => function (...args) {
    if (settings.value('selectionOutline') === true) return original.apply(this, args);
    const canvas = this.notesCanvas;
    if (!canvas?.getContext) return original.apply(this, args);
    const descriptor = Object.getOwnPropertyDescriptor(canvas, 'getContext');
    const getContext = canvas.getContext;
    const contexts = new WeakMap();
    const renderScale = this.renderNoteScale;
    canvas.getContext = function (type, ...options) {
      const context = getContext.call(this, type, ...options);
      if (type !== '2d' || !context) return context;
      if (contexts.has(context)) return contexts.get(context);
      const originalStrokeRect = context.strokeRect.bind(context);
      let previousLineWidth = context.lineWidth;
      const methods = new Map();
      const proxy = new Proxy(context, {
        get(target, key) {
          if (key === 'strokeRect') return strokeRect;
          const value = Reflect.get(target, key, target);
          if (typeof value !== 'function') return value;
          if (!methods.has(key)) methods.set(key, value.bind(target));
          return methods.get(key);
        },
        set(target, key, value) {
          if (key === 'lineWidth') previousLineWidth = target.lineWidth;
          return Reflect.set(target, key, value, target);
        },
      });
      function strokeRect(x, y, width, height) {
        if ((context.lineWidth === 2 || previousLineWidth === 2)
          && Number.isFinite(renderScale) && Number.isFinite(width) && width > 6
          && Math.abs(height - (8 * renderScale + 6)) < 0.01) return;
        return originalStrokeRect(x, y, width, height);
      }
      contexts.set(context, proxy);
      return proxy;
    };
    try { return original.apply(this, args); }
    finally {
      if (descriptor) Object.defineProperty(canvas, 'getContext', descriptor);
      else delete canvas.getContext;
    }
  });
  api.editor.invalidate();
  const changed = settings.onChange(key => {
    if (key === 'selectionOutline') api.editor.invalidate();
  });
  return () => { changed(); off(); api.editor.invalidate(); };
}
