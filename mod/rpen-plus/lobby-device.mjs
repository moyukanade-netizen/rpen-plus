// Outside the exportable chart library. Non-extractable keys do not protect
// against code executing in this same application origin.
const queues = new Map();
function transaction(origin, mode, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('rpen-plus-lobby-device-v1', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('accounts');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('accounts', mode);
        const request = operation(tx.objectStore('accounts'), origin);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) { reject(error); } finally { db.close(); }
    };
  });
}
export function deviceLogin(origin, access = transaction) {
  const additionalData = new TextEncoder().encode(origin);
  function run(action) {
    const job = (queues.get(origin) ?? Promise.resolve()).then(action);
    const done = job.catch(() => {}).finally(() => { if (queues.get(origin) === done) queues.delete(origin); });
    queues.set(origin, done);
    return job;
  }
  const remove = () => access(origin, 'readwrite', (store, id) => store.delete(id));
  return {
    clear: () => run(remove),
    save: value => run(async () => {
      await remove();
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, new TextEncoder().encode(value));
      await access(origin, 'readwrite', (store, id) => store.put({ key, iv, data }, id));
    }),
    load: () => run(async () => {
      const record = await access(origin, 'readonly', (store, id) => store.get(id));
      if (!record) return '';
      const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData }, record.key, record.data);
      return new TextDecoder().decode(bytes);
    }),
  };
}
