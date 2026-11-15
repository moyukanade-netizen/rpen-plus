export function createChildScope(api, settings, id, definitions = {}) {
  const cleanups = [], controller = new AbortController();
  let closed = false;
  const add = cleanup => {
    if (typeof cleanup !== 'function') return cleanup;
    let pending = true;
    const once = () => { if (!pending) return; pending = false; cleanup(); };
    if (closed) once(); else cleanups.push(once);
    return once;
  };
  const guard = fn => function (...args) { if (!closed) return fn.apply(this, args); };
  const get = key => {
    const definition = definitions[key];
    if (!definition) return undefined;
    return settings.value(definition.key) ?? definition.default;
  };
  const subscribe = fn => add(settings.onChange(key => {
    if (closed) return;
    for (const [name, definition] of Object.entries(definitions))
      if (key === definition.key) fn({ key: name, value: get(name) });
  }));
  const persist = () => api.storage.write(settings.state);
  const read = (fallback = {}) => structuredClone(settings.state.legacyTools?.[id] ?? fallback);
  const child = {
    ...api, id: `${api.id}:${id}`, signal: controller.signal, dispose: add,
    notify: guard((...args) => api.notify(...args)),
    settings: {
      get,
      set(key, value) {
        if (closed) return;
        const definition = definitions[key];
        if (!definition) throw Error('Unknown legacy setting: ' + key);
        settings.setValue(definition.key, value);
      },
      onChange: subscribe,
    },
    storage: {
      read,
      write(value) {
        if (closed) return;
        settings.state.legacyTools ??= {};
        settings.state.legacyTools[id] = structuredClone(value);
        persist();
      },
      clear() {
        if (closed || !settings.state.legacyTools) return;
        delete settings.state.legacyTools[id]; persist();
      },
    },
    listen(target, type, fn, options) { return add(api.listen(target, type, guard(fn), options)); },
    patch(target, key, wrapper) { return add(api.patch(target, key, wrapper)); },
    hook(name, fn, priority) { return add(api.hook(name, guard(fn), priority)); },
    on(type, fn) { return add(api.on(type, guard(fn))); },
    onFrame(fn) { return add(api.onFrame(guard(fn))); },
    onPreview(fn, options) { return add(api.onPreview(guard(fn), options)); },
    timeout(fn, ms) { return add(api.timeout(guard(fn), ms)); },
    interval(fn, ms) { return add(api.interval(guard(fn), ms)); },
    style(css) {
      if (closed) return { remove() {} };
      const sheet = api.style(css); add(() => sheet.remove()); return sheet;
    },
    mount(node, parent) {
      if (closed) return node;
      api.mount(node, parent); add(() => node.remove()); return node;
    },
    commands: {
      register(definition) {
        const { setting, ...rest } = definition;
        let unregister;
        const register = () => {
          unregister?.();
          unregister = add(api.commands.register({ ...rest, id: `legacy-${id}-${rest.id}`,
            ...(setting ? { shortcut: get(setting) } : {}), run: guard(rest.run) }));
        };
        register();
        const unsubscribe = setting ? subscribe(event => { if (event.key === setting) register(); }) : null;
        return add(() => { unsubscribe?.(); unregister?.(); });
      },
    },
  };
  const dispose = () => {
    if (closed) return; closed = true; controller.abort();
    for (const cleanup of cleanups.splice(0).reverse()) {
      try { cleanup(); } catch (error) { api.log?.('RPEN++ legacy cleanup', id, error); }
    }
  };
  add(api.signal ? (() => {
    const onAbort = () => dispose();
    api.signal.addEventListener('abort', onAbort, { once: true });
    return () => api.signal.removeEventListener('abort', onAbort);
  })() : null);
  return { api: child, add, dispose };
}
