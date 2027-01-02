// IndexedDB persistent event queue & durable backup store for Gemini Gravity in Chrome.
// Works identically in MV3 Service Worker, Side Panel (popup.js), and Dedicated Web Worker.

import { cleanConversationTitleString } from "./text-search-utils.mjs";

const DB_NAME = "gemini_gravity_store_v1";
const DB_VERSION = 1;
const STORE_QUEUE = "ingest_queue";
const STORE_CONVS = "conversations";
const STORE_TURNS = "turns";
const STORE_META = "meta";

const MAX_QUEUE_ENTRIES = 1200;

let dbPromise = null;

function isIndexedDbAvailable() {
  return typeof indexedDB !== "undefined" && typeof indexedDB.open === "function";
}

export function openGravityIdb() {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB is not available in this context"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: "seq", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STORE_CONVS)) {
        const convStore = db.createObjectStore(STORE_CONVS, { keyPath: "id" });
        convStore.createIndex("by_updated", "updatedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_TURNS)) {
        const turnStore = db.createObjectStore(STORE_TURNS, { keyPath: "turnKey" });
        turnStore.createIndex("by_conv", "convId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try { db.close(); } catch {}
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error("Failed to open IndexedDB"));
    };
  });

  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB request error"));
  });
}

/**
 * Enqueues a sync event into `ingest_queue` so the SQLite Worker can drain it transactionally.
 * Also persists deep conversation snapshots & sidebar metadata into durable IDB backup stores.
 */
export async function enqueueIngestEvent(type, payload) {
  if (!isIndexedDbAvailable()) return { ok: false, seq: 0 };
  const db = await openGravityIdb();
  const now = Date.now();

  const stores = [STORE_QUEUE];
  if (
    type === "conversation_snapshot" ||
    type === "sidebar_sync" ||
    type === "resources_sync" ||
    type === "taxonomy_sync" ||
    type === "conversation_deleted" ||
    type === "conversation_restored"
  ) {
    stores.push(STORE_CONVS);
  }
  if (type === "conversation_snapshot" && Array.isArray(payload?.turns)) {
    stores.push(STORE_TURNS);
  }

  const tx = db.transaction(stores, "readwrite");
  const queueStore = tx.objectStore(STORE_QUEUE);
  const seq = await reqPromise(queueStore.add({
    type,
    payload,
    createdAt: now
  }));

  if (type === "conversation_snapshot" && payload?.conversationId) {
    const cid = payload.conversationId;
    const convStore = tx.objectStore(STORE_CONVS);
    const prev = await reqPromise(convStore.get(cid));
    const mergedConv = {
      ...(prev || {}),
      id: cid,
      url: payload.url || prev?.url || `https://gemini.google.com/app/${cid}`,
      title: cleanConversationTitleString(payload.title, 200) || cleanConversationTitleString(prev?.title, 200) || "",
      turnCount: Number.isFinite(payload.turnCount) ? payload.turnCount : (prev?.turnCount || 0),
      charCount: Number.isFinite(payload.charCount) ? payload.charCount : (prev?.charCount || 0),
      codeLangs: Array.isArray(payload.codeLangs) ? payload.codeLangs : (prev?.codeLangs || []),
      attachments: Array.isArray(payload.attachments) ? payload.attachments : (prev?.attachments || []),
      hasCanvas: Boolean(payload.hasCanvas || prev?.hasCanvas),
      lastUserPreview: payload.lastUserPreview || prev?.lastUserPreview || "",
      lastModelPreview: payload.lastModelPreview || prev?.lastModelPreview || "",
      resources: payload.resources || prev?.resources || null,
      updatedAt: now
    };
    convStore.put(mergedConv);

    if (Array.isArray(payload.turns) && payload.turns.length > 0) {
      const turnStore = tx.objectStore(STORE_TURNS);
      for (const turn of payload.turns) {
        if (!turn || typeof turn.text !== "string") continue;
        const idx = Number.isInteger(turn.turnIndex) ? turn.turnIndex : 0;
        const role = turn.role || "model";
        const turnKey = `${cid}:${idx}:${role}`;
        turnStore.put({
          turnKey,
          convId: cid,
          turnIndex: idx,
          role,
          content: turn.text,
          codeLangs: Array.isArray(turn.codeLangs) ? turn.codeLangs : [],
          attachments: Array.isArray(turn.attachments) ? turn.attachments : [],
          hasCanvas: Boolean(turn.hasCanvas),
          contentHash: turn.contentHash || "",
          updatedAt: now
        });
      }
    }
  } else if (type === "sidebar_sync" && Array.isArray(payload?.items)) {
    const convStore = tx.objectStore(STORE_CONVS);
    for (const item of payload.items) {
      if (!item?.id) continue;
      const prev = await reqPromise(convStore.get(item.id));
      convStore.put({
        ...(prev || {}),
        id: item.id,
        url: item.url || prev?.url || `https://gemini.google.com/app/${item.id}`,
        title: cleanConversationTitleString(item.title, 200) || cleanConversationTitleString(prev?.title, 200) || "",
        sidebarIndex: Number.isInteger(item.sidebarIndex) ? item.sidebarIndex : (prev?.sidebarIndex ?? null),
        nativePinned: item.nativePinned === true,
        nativeStatus: item.nativeStatus || "",
        isActiveDom: item.isActiveDom === true,
        inOfficialList: true,
        updatedAt: now
      });
    }
  } else if (type === "resources_sync" && payload?.conversationId) {
    const convStore = tx.objectStore(STORE_CONVS);
    const prev = await reqPromise(convStore.get(payload.conversationId));
    if (prev) {
      convStore.put({ ...prev, resources: payload.resources, updatedAt: now });
    }
  } else if (type === "taxonomy_sync" && payload?.conversationId) {
    const convStore = tx.objectStore(STORE_CONVS);
    const cid = payload.conversationId;
    const prev = await reqPromise(convStore.get(cid));
    const tax = payload.taxonomy || {};
    convStore.put({
      ...(prev || { id: cid, url: tax.archivedUrl || `https://gemini.google.com/app/${cid}` }),
      title: cleanConversationTitleString(prev?.title, 200) || cleanConversationTitleString(tax.archivedTitle, 200) || "",
      taxonomy: tax,
      updatedAt: now
    });
  } else if (type === "conversation_deleted" && Array.isArray(payload?.conversationIds)) {
    const convStore = tx.objectStore(STORE_CONVS);
    const deletedAt = Number.isFinite(payload.deletedAt) ? payload.deletedAt : now;
    for (const cid of payload.conversationIds) {
      if (!cid) continue;
      const prev = await reqPromise(convStore.get(cid));
      convStore.put({
        ...(prev || { id: cid, url: `https://gemini.google.com/app/${cid}`, title: "" }),
        inOfficialList: false,
        sidebarIndex: null,
        nativeStatus: "",
        isActiveDom: false,
        deletedAt,
        updatedAt: now
      });
    }
  } else if (type === "conversation_restored" && Array.isArray(payload?.conversationIds)) {
    const convStore = tx.objectStore(STORE_CONVS);
    for (const cid of payload.conversationIds) {
      if (!cid) continue;
      const prev = await reqPromise(convStore.get(cid));
      if (prev) {
        convStore.put({ ...prev, deletedAt: null, updatedAt: now });
      }
    }
  }

  await txDone(tx);
  // SW が 30 秒休止を繰り返しても ingest_queue が無制限肥大化しないよう、
  // seq ベース + 確率的にトリムを実行する
  if ((Number.isFinite(seq) && seq % 50 === 0) || Math.random() < 0.02) {
    void trimIngestQueueOverflow().catch(() => {});
  }
  return { ok: true, seq };
}

/**
 * Reads queued events after `afterSeq` in ascending order for the SQLite worker to drain.
 */
export async function readIngestQueueBatch(afterSeq = 0, limit = 100) {
  if (!isIndexedDbAvailable()) return [];
  const db = await openGravityIdb();
  const tx = db.transaction(STORE_QUEUE, "readonly");
  const store = tx.objectStore(STORE_QUEUE);
  const range = afterSeq > 0 ? IDBKeyRange.lowerBound(afterSeq, true) : null;
  const results = [];

  await new Promise((resolve, reject) => {
    const cursorReq = store.openCursor(range, "next");
    cursorReq.onsuccess = (event) => {
      const cursor = event.target.result;
      if (!cursor || results.length >= limit) {
        resolve();
        return;
      }
      results.push(cursor.value);
      cursor.continue();
    };
    cursorReq.onerror = () => reject(cursorReq.error);
  });

  return results;
}

/**
 * Prunes already-processed queue entries up to `upToSeq` (keeping queue compact).
 */
export async function pruneIngestQueue(upToSeq) {
  if (!isIndexedDbAvailable() || !Number.isFinite(upToSeq) || upToSeq <= 0) return;
  const db = await openGravityIdb();
  const tx = db.transaction(STORE_QUEUE, "readwrite");
  const store = tx.objectStore(STORE_QUEUE);
  store.delete(IDBKeyRange.upperBound(upToSeq));
  await txDone(tx);
}

/**
 * Trims oldest queue entries if SW accumulated many while panel was closed for days.
 */
export async function trimIngestQueueOverflow() {
  if (!isIndexedDbAvailable()) return;
  const db = await openGravityIdb();
  const tx = db.transaction(STORE_QUEUE, "readwrite");
  const store = tx.objectStore(STORE_QUEUE);
  const count = await reqPromise(store.count());
  if (count <= MAX_QUEUE_ENTRIES) return;
  const toDrop = count - MAX_QUEUE_ENTRIES;
  let dropped = 0;
  await new Promise((resolve, reject) => {
    const req = store.openCursor(null, "next");
    req.onsuccess = (event) => {
      const cursor = event.target.result;
      if (!cursor || dropped >= toDrop) {
        resolve();
        return;
      }
      cursor.delete();
      dropped += 1;
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
  await txDone(tx);
}

/**
 * Exports all materialized conversations and turns from IDB backup stores.
 * Used for hydrating an in-memory SQLite fallback or rebuilding after fresh OPFS init.
 */
export async function readAllIdbBackup() {
  if (!isIndexedDbAvailable()) return { conversations: [], turns: [] };
  const db = await openGravityIdb();
  const tx = db.transaction([STORE_CONVS, STORE_TURNS], "readonly");
  const [conversations, turns] = await Promise.all([
    reqPromise(tx.objectStore(STORE_CONVS).getAll()),
    reqPromise(tx.objectStore(STORE_TURNS).getAll())
  ]);
  return {
    conversations: Array.isArray(conversations) ? conversations : [],
    turns: Array.isArray(turns) ? turns : []
  };
}

export async function getIdbMeta(key) {
  if (!isIndexedDbAvailable()) return null;
  const db = await openGravityIdb();
  const tx = db.transaction(STORE_META, "readonly");
  const row = await reqPromise(tx.objectStore(STORE_META).get(key));
  return row ? row.value : null;
}

export async function setIdbMeta(key, value) {
  if (!isIndexedDbAvailable()) return;
  const db = await openGravityIdb();
  const tx = db.transaction(STORE_META, "readwrite");
  tx.objectStore(STORE_META).put({ key, value, updatedAt: Date.now() });
  await txDone(tx);
}
