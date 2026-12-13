// Async RPC bridge from Side Panel (popup.js) to Dedicated SQLite WASM Worker (storage/db-worker.mjs).

export function createSqliteClient({ onUpdated } = {}) {
  let worker = null;
  let seq = 0;
  let ready = false;
  let failed = false;
  let lastError = "";
  const pending = new Map();

  function ensureWorker() {
    if (failed) return null;
    if (worker) return worker;
    try {
      const workerUrl = typeof chrome !== "undefined" && chrome.runtime?.getURL
        ? chrome.runtime.getURL("storage/db-worker.mjs")
        : new URL("./db-worker.mjs", import.meta.url).href;
      worker = new Worker(workerUrl, { type: "module" });
      worker.onmessage = (event) => {
        const msg = event.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "db-updated") {
          onUpdated?.(msg);
          return;
        }
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || "SQLite worker error"));
      };
      worker.onerror = (err) => {
        lastError = err?.message || "SQLite Worker failed to load";
        failed = true;
        ready = false;
        for (const [, entry] of pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error(lastError));
        }
        pending.clear();
      };
      return worker;
    } catch (err) {
      lastError = err?.message || String(err);
      failed = true;
      return null;
    }
  }

  function call(action, payload = {}, transfer = [], timeoutMs = 15_000) {
    const w = ensureWorker();
    if (!w) return Promise.reject(new Error(lastError || "SQLite worker unavailable"));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`SQLite worker timeout (${action})`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        w.postMessage({ id, action, payload }, transfer);
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  return {
    isReady: () => ready && !failed,
    hasFailed: () => failed,
    getLastError: () => lastError,
    async init() {
      const res = await call("init", {}, [], 25_000);
      ready = true;
      return res;
    },
    drain: () => call("drain"),
    seedLegacy: (payload) => call("seed-legacy", payload, [], 25_000),
    search: (query, limit = 200) => call("search", { query, limit }, [], 8_000),
    detail: (convId) => call("detail", { convId }, [], 8_000),
    stats: () => call("stats"),
    rebuildFts: () => call("rebuild-fts", {}, [], 30_000),
    exportDb: () => call("export", {}, [], 25_000),
    importDb: (arrayBuffer) => call("import", { buffer: arrayBuffer }, [arrayBuffer], 30_000),
    terminate() {
      if (worker) {
        try { worker.terminate(); } catch {}
        worker = null;
      }
      ready = false;
    }
  };
}
