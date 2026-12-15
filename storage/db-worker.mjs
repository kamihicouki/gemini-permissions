// Dedicated Web Worker hosting SQLite WASM (OPFS SAH Pool VFS) + FTS5 full-text search engine.
// Receives RPC calls from popup.js and drains IndexedDB ingest_queue in real time.

import { t as sqlite3InitModule } from "../vendor/sqlite/sqlite3.mjs";
import {
  pruneIngestQueue,
  readAllIdbBackup,
  readIngestQueueBatch
} from "./idb-store.mjs";
import { GeminiSqliteEngine } from "./sqlite-engine.mjs";

const OPFS_VFS_NAME = "gemini-gravity-opfs";
const OPFS_DIR = ".gemini-gravity-opfs";
const OPFS_DB_PATH = "/gemini-gravity.sqlite3";

let engine = null;
let initPromise = null;
let drainInFlight = null;
let pendingDrain = false;
let syncChannel = null;

async function ensureEngine() {
  if (engine) return engine;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const wasmUrl = new URL("../vendor/sqlite/sqlite3.wasm", import.meta.url).href;
    const sqlite3 = await sqlite3InitModule({
      locateFile: (file) => (file.endsWith(".wasm") ? wasmUrl : file)
    });

    let db = null;
    let storageMode = "memory";

    if (typeof sqlite3.installOpfsSAHPoolVfs === "function") {
      try {
        const poolUtil = await sqlite3.installOpfsSAHPoolVfs({
          name: OPFS_VFS_NAME,
          directory: OPFS_DIR,
          initialCapacity: 6,
          preserveOnInitFailure: true
        });
        db = new poolUtil.OpfsSAHPoolDb(OPFS_DB_PATH);
        storageMode = "opfs-sahpool";
      } catch (err) {
        // Another window's Side Panel may hold the exclusive OPFS SAH lock; fall back safely to :memory:
        console.warn("[Gemini Gravity SQLite] OPFS SAH Pool unavailable, falling back to memory DB:", err?.message || err);
      }
    }

    if (!db) {
      db = new sqlite3.oo1.DB(":memory:");
      storageMode = "memory";
    }

    engine = new GeminiSqliteEngine(sqlite3, db, {
      storageMode,
      dbPath: storageMode === "opfs-sahpool" ? OPFS_DB_PATH : ":memory:"
    });

    // If memory fallback OR fresh OPFS DB, hydrate from durable IDB backup stores
    const stats = engine.getStats();
    if (storageMode === "memory" || stats.conversationsCount === 0) {
      await hydrateFromIdbBackup();
    }

    await drainIngestQueue();
    return engine;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

async function hydrateFromIdbBackup() {
  if (!engine) return;
  try {
    const { conversations, turns } = await readAllIdbBackup();
    if (conversations.length === 0 && turns.length === 0) return;

    const turnsByConv = new Map();
    for (const t of turns) {
      if (!t?.convId) continue;
      const list = turnsByConv.get(t.convId) || [];
      list.push({
        turnIndex: t.turnIndex,
        role: t.role,
        text: t.content,
        codeLangs: t.codeLangs,
        attachments: t.attachments,
        hasCanvas: t.hasCanvas,
        contentHash: t.contentHash
      });
      turnsByConv.set(t.convId, list);
    }

    const sidebarItems = conversations
      .filter((c) => c?.id && c?.title && !c?.deletedAt)
      .map((c, idx) => ({
        id: c.id,
        url: c.url,
        title: c.title,
        sidebarIndex: Number.isInteger(c.sidebarIndex) ? c.sidebarIndex : idx,
        nativePinned: c.nativePinned === true,
        nativeStatus: c.nativeStatus || "",
        isActiveDom: c.isActiveDom === true
      }));
    if (sidebarItems.length > 0) {
      engine.upsertSidebarSnapshot(sidebarItems, { partialScan: true });
    }

    for (const c of conversations) {
      if (!c?.id) continue;
      if (c.deletedAt) {
        engine.markConversationsDeleted([c.id], c.deletedAt);
        continue;
      }
      const convTurns = turnsByConv.get(c.id) || [];
      if (convTurns.length > 0 || c.resources || c.lastUserPreview) {
        engine.upsertConversationSnapshot({
          conversationId: c.id,
          url: c.url,
          title: c.title,
          turns: convTurns,
          turnCount: c.turnCount,
          charCount: c.charCount,
          codeLangs: c.codeLangs,
          attachments: c.attachments,
          hasCanvas: c.hasCanvas,
          lastUserPreview: c.lastUserPreview,
          lastModelPreview: c.lastModelPreview,
          resources: c.resources,
          updatedAt: c.updatedAt
        });
      }
      if (c.taxonomy) {
        engine.upsertTaxonomy(c.id, c.taxonomy);
      }
    }
  } catch (err) {
    console.warn("[Gemini Gravity SQLite] IDB hydration skipped:", err?.message || err);
  }
}

function applyIngestEvent(evt) {
  if (!engine || !evt) return false;
  const { type, payload } = evt;
  if (type === "sidebar_sync" && Array.isArray(payload?.items)) {
    const res = engine.upsertSidebarSnapshot(payload.items, {
      partialScan: payload.partialScan === true,
      observedAt: payload.observedAt || evt.createdAt
    });
    return res.updated > 0;
  }
  if (type === "conversation_snapshot" && payload) {
    const res = engine.upsertConversationSnapshot(payload);
    return res.updatedTurns > 0;
  }
  if (type === "resources_sync" && payload?.conversationId) {
    engine.upsertResources(payload.conversationId, payload.resources);
    return true;
  }
  if (type === "taxonomy_sync" && payload?.conversationId) {
    engine.upsertTaxonomy(payload.conversationId, payload.taxonomy);
    return true;
  }
  if (type === "conversation_deleted" && Array.isArray(payload?.conversationIds)) {
    const res = engine.markConversationsDeleted(payload.conversationIds, payload.deletedAt || evt.createdAt);
    return res.deleted > 0;
  }
  if (type === "conversation_restored" && Array.isArray(payload?.conversationIds)) {
    const res = engine.restoreDeletedConversations(payload.conversationIds);
    return res.restored > 0;
  }
  if (type === "server_timestamps" && payload?.startMap && typeof payload.startMap === "object") {
    const res = engine.tightenConversationStartTimes(payload.startMap);
    return res.updated > 0;
  }
  return false;
}

async function drainIngestQueue() {
  if (!engine) return { drained: 0, changed: false };
  if (drainInFlight) {
    pendingDrain = true;
    return drainInFlight;
  }

  drainInFlight = (async () => {
    let totalDrained = 0;
    let anyChanged = false;
    let lastSeq = Number(engine.getMeta("last_drained_seq") || "0") || 0;

    try {
      for (let round = 0; round < 12; round++) {
        const batch = await readIngestQueueBatch(lastSeq, 100);
        if (!batch.length) break;
        for (const evt of batch) {
          try {
            if (applyIngestEvent(evt)) anyChanged = true;
          } catch (err) {
            console.warn("[Gemini Gravity SQLite] Event apply error:", err?.message || err);
          }
          if (typeof evt.seq === "number" && evt.seq > lastSeq) {
            lastSeq = evt.seq;
          }
          totalDrained += 1;
        }
        engine.setMeta("last_drained_seq", String(lastSeq));
        // Only prune shared IDB queue when backed by persistent OPFS storage
        if (engine.storageMode === "opfs-sahpool") {
          await pruneIngestQueue(lastSeq).catch(() => {});
        }
        if (batch.length < 100) break;
      }
    } finally {
      drainInFlight = null;
    }

    if (pendingDrain) {
      pendingDrain = false;
      const extra = await drainIngestQueue();
      totalDrained += extra.drained;
      anyChanged = anyChanged || extra.changed;
    }

    return { drained: totalDrained, changed: anyChanged };
  })();

  return drainInFlight;
}

function seedLegacyStorageData(payload) {
  if (!engine || !payload) return { seeded: 0 };
  let seeded = 0;
  if (Array.isArray(payload.sidebarCatalog) && payload.sidebarCatalog.length > 0) {
    engine.upsertSidebarSnapshot(payload.sidebarCatalog, { partialScan: true });
    seeded += payload.sidebarCatalog.length;
  }
  const bodies = payload.conversationBodies || {};
  for (const [cid, entry] of Object.entries(bodies)) {
    if (!cid || !entry?.text) continue;
    const res = engine.upsertConversationSnapshot({
      conversationId: cid,
      bodyText: entry.text,
      charCount: entry.charCount || entry.text.length,
      updatedAt: entry.updatedAt || Date.now()
    });
    if (res.updatedTurns > 0) seeded += 1;
  }
  const resources = payload.conversationResources || {};
  for (const [cid, resObj] of Object.entries(resources)) {
    if (!cid || !resObj) continue;
    engine.upsertResources(cid, resObj);
  }
  const taxonomy = payload.taskTaxonomy || {};
  for (const [cid, tax] of Object.entries(taxonomy)) {
    if (!cid || !tax) continue;
    engine.upsertTaxonomy(cid, tax);
  }
  const deletedMap = payload.deletedConversations || {};
  const deletedIds = Object.keys(deletedMap).filter(Boolean);
  if (deletedIds.length > 0) {
    engine.markConversationsDeleted(deletedIds);
  }
  if (payload.serverStartTimes && typeof payload.serverStartTimes === "object") {
    engine.tightenConversationStartTimes(payload.serverStartTimes);
  }
  return { seeded };
}

function setupBroadcastChannel() {
  if (typeof BroadcastChannel !== "function") return;
  try {
    syncChannel = new BroadcastChannel("gemini-gravity-sync");
    syncChannel.onmessage = () => {
      void ensureEngine()
        .then(() => drainIngestQueue())
        .then((res) => {
          if (res.drained > 0) {
            self.postMessage({
              type: "db-updated",
              stats: engine.getStats(),
              summaries: engine.getConversationSummaryMap()
            });
          }
        })
        .catch(() => {});
    };
  } catch {}
}

setupBroadcastChannel();

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object" || msg.id === undefined) return;
  const { id, action, payload } = msg;

  try {
    const dbEngine = await ensureEngine();

    if (action === "init") {
      const drain = await drainIngestQueue();
      self.postMessage({
        id,
        ok: true,
        result: {
          stats: dbEngine.getStats(),
          summaries: dbEngine.getConversationSummaryMap(),
          drained: drain.drained
        }
      });
      return;
    }

    if (action === "drain") {
      const drain = await drainIngestQueue();
      self.postMessage({
        id,
        ok: true,
        result: {
          ...drain,
          stats: dbEngine.getStats(),
          summaries: dbEngine.getConversationSummaryMap()
        }
      });
      return;
    }

    if (action === "seed-legacy") {
      const res = seedLegacyStorageData(payload);
      self.postMessage({
        id,
        ok: true,
        result: {
          ...res,
          stats: dbEngine.getStats(),
          summaries: dbEngine.getConversationSummaryMap()
        }
      });
      return;
    }

    if (action === "search") {
      await drainIngestQueue();
      const res = dbEngine.search(payload?.query || "", { limit: payload?.limit || 200 });
      self.postMessage({ id, ok: true, result: res });
      return;
    }

    if (action === "detail") {
      const detail = dbEngine.getConversationDetail(payload?.convId || "");
      self.postMessage({ id, ok: true, result: detail });
      return;
    }

    if (action === "stats") {
      self.postMessage({
        id,
        ok: true,
        result: {
          stats: dbEngine.getStats(),
          summaries: dbEngine.getConversationSummaryMap()
        }
      });
      return;
    }

    if (action === "rebuild-fts") {
      const stats = dbEngine.rebuildFts();
      self.postMessage({
        id,
        ok: true,
        result: { stats, summaries: dbEngine.getConversationSummaryMap() }
      });
      return;
    }

    if (action === "export") {
      await drainIngestQueue();
      const bytes = dbEngine.exportBytes();
      const copy = new Uint8Array(bytes);
      self.postMessage(
        { id, ok: true, result: { buffer: copy.buffer, byteLength: copy.byteLength } },
        [copy.buffer]
      );
      return;
    }

    if (action === "import") {
      const bytes = payload?.buffer instanceof ArrayBuffer
        ? new Uint8Array(payload.buffer)
        : new Uint8Array(payload?.bytes || []);
      const imported = dbEngine.importBytes(bytes);
      self.postMessage({
        id,
        ok: true,
        result: {
          ...imported,
          summaries: dbEngine.getConversationSummaryMap()
        }
      });
      return;
    }

    throw new Error(`Unknown SQLite worker action: ${action}`);
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: error?.message || String(error)
    });
  }
};
