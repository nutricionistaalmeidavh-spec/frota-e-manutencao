export function createFieldQueue({ storage = globalThis.localStorage, scope } = {}) {
  if (!scope) throw Error('Identificação do operador necessária.');
  const key = 'artisys-field-outbox-v1:' + encodeURIComponent(scope);
  const list = () => {
    const r = JSON.parse(storage.getItem(key) ?? '[]');
    if (!Array.isArray(r)) throw Error('Fila local inválida.');
    return r;
  };
  const save = (r) => storage.setItem(key, JSON.stringify(r));
  let running = null;
  function enqueue(payload) {
    const r = list();
    if (r.length >= 100) throw Error('Fila cheia. Sincronize antes de continuar.');
    if (r.some((x) => x.payload.id === payload.id)) return;
    save([...r, { payload, queuedAt: new Date().toISOString(), error: null }]);
  }
  function discard(id) {
    if (running) throw Error('Aguarde a sincronização.');
    save(list().filter((x) => x.payload.id !== id));
  }
  function flush(send) {
    if (running) return running;
    running = (async () => {
      const results = [];
      for (const entry of list()) {
        try {
          await send(entry.payload);
          save(list().filter((x) => x.payload.id !== entry.payload.id));
          results.push({ id: entry.payload.id, ok: true });
        } catch (e) {
          const error = String(e.message ?? e).slice(0, 300);
          save(list().map((x) => (x.payload.id === entry.payload.id ? { ...x, error } : x)));
          results.push({ id: entry.payload.id, ok: false, error });
          break;
        }
      }
      return results;
    })().finally(() => {
      running = null;
    });
    return running;
  }
  return { list, enqueue, flush, discard };
}
