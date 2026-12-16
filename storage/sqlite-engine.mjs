// SQLite WASM + Dual FTS5 (trigram + segmented unicode61) local search & sync engine.
// Runs identically in Chrome Dedicated Web Worker (OPFS SAH Pool VFS) and Node.js unit tests (:memory:).

import {
  buildFts5MatchExpressions,
  cleanConversationTitleString,
  normalizeSearchText,
  parseSearchQuery,
  quickHash,
  tokenizeForSearch
} from "./text-search-utils.mjs";

export const SNIPPET_MARK_START = "\u0001";
export const SNIPPET_MARK_END = "\u0002";

const SCHEMA_VERSION = 1;
const SQLITE_HEADER = "SQLite format 3\0";

function safeJsonParse(raw, fallback) {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function cleanString(value, maxLen = 500) {
  return String(value || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").trim().slice(0, maxLen);
}

function normalizeRole(role) {
  return ["user", "model", "thought", "tool"].includes(role) ? role : "model";
}

function uniqueStrings(list, maxItems = 32, maxLen = 64) {
  const out = [];
  const seen = new Set();
  for (const item of list || []) {
    const s = cleanString(item, maxLen).toLowerCase();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

export class GeminiSqliteEngine {
  /**
   * @param {object} sqlite3 - initialized sqlite3 module from @sqlite.org/sqlite-wasm
   * @param {object} db - sqlite3.oo1.DB instance
   * @param {object} meta - { storageMode: 'opfs-sahpool' | 'memory', dbPath: string }
   */
  constructor(sqlite3, db, meta = {}) {
    this.sqlite3 = sqlite3;
    this.db = db;
    this.storageMode = meta.storageMode || "memory";
    this.dbPath = meta.dbPath || ":memory:";
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -16000;

      CREATE TABLE IF NOT EXISTS db_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        sidebar_index INTEGER,
        in_official_list INTEGER NOT NULL DEFAULT 0,
        native_pinned INTEGER NOT NULL DEFAULT 0,
        native_status TEXT NOT NULL DEFAULT '',
        is_active_dom INTEGER NOT NULL DEFAULT 0,
        turn_count INTEGER NOT NULL DEFAULT 0,
        char_count INTEGER NOT NULL DEFAULT 0,
        code_langs TEXT NOT NULL DEFAULT '',
        attachments TEXT NOT NULL DEFAULT '[]',
        has_canvas INTEGER NOT NULL DEFAULT 0,
        last_user_preview TEXT NOT NULL DEFAULT '',
        last_model_preview TEXT NOT NULL DEFAULT '',
        first_seen_at INTEGER NOT NULL DEFAULT 0,
        last_synced_at INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_convs_sidebar ON conversations(in_official_list, sidebar_index);
      CREATE INDEX IF NOT EXISTS idx_convs_synced ON conversations(last_synced_at DESC);

      CREATE TABLE IF NOT EXISTS turns (
        turn_key TEXT PRIMARY KEY,
        conv_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        turn_index INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        code_langs TEXT NOT NULL DEFAULT '',
        attachments TEXT NOT NULL DEFAULT '[]',
        has_canvas INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_turns_conv ON turns(conv_id, turn_index);
      CREATE INDEX IF NOT EXISTS idx_turns_role ON turns(conv_id, role);

      CREATE TABLE IF NOT EXISTS conversation_resources (
        conv_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        res_key TEXT NOT NULL,
        label TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        connected INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (conv_id, kind, res_key)
      );
      CREATE INDEX IF NOT EXISTS idx_res_conv ON conversation_resources(conv_id);
      CREATE INDEX IF NOT EXISTS idx_res_kind ON conversation_resources(kind, label);

      CREATE TABLE IF NOT EXISTS conversation_taxonomy (
        conv_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
        pinned INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        archived_at INTEGER,
        category TEXT NOT NULL DEFAULT 'auto',
        tags TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL DEFAULT 0
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS search_fts_tri USING fts5(
        conv_id UNINDEXED,
        turn_key UNINDEXED,
        role UNINDEXED,
        title,
        meta,
        body,
        tokenize = 'trigram case_sensitive 0'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS search_fts_tok USING fts5(
        conv_id UNINDEXED,
        turn_key UNINDEXED,
        role UNINDEXED,
        title_tok,
        meta_tok,
        body_tok,
        tokenize = 'unicode61 remove_diacritics 2'
      );
    `);

    const taxCols = new Set(
      this.db.selectObjects("PRAGMA table_info(conversation_taxonomy)").map((r) => r.name)
    );
    if (!taxCols.has("archived")) {
      this.db.exec("ALTER TABLE conversation_taxonomy ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;");
    }
    if (!taxCols.has("archived_at")) {
      this.db.exec("ALTER TABLE conversation_taxonomy ADD COLUMN archived_at INTEGER;");
    }

    // Self-heal legacy placeholder titles ("Google Gemini" / "Gemini") without touching turns or metadata
    try {
      const badRows = this.db.selectObjects(
        "SELECT id, title FROM conversations WHERE title != '' AND (LOWER(TRIM(title)) IN ('google gemini', 'gemini', '新しいチャット', 'new chat', '無題のチャット', '無題の会話') OR title LIKE '% - Google Gemini')"
      );
      for (const r of badRows) {
        const cleaned = cleanConversationTitleString(r.title, 200);
        if (cleaned !== r.title) {
          this.db.exec({
            sql: "UPDATE conversations SET title = ? WHERE id = ?",
            bind: [cleaned, r.id]
          });
          this._reindexConversationHeader(r.id);
        }
      }
    } catch {}

    const now = Date.now();
    this.db.exec({
      sql: "INSERT OR REPLACE INTO db_meta(key, value, updated_at) VALUES (?, ?, ?)",
      bind: ["schema_version", String(SCHEMA_VERSION), now]
    });
  }

  getMeta(key) {
    const row = this.db.selectObject("SELECT value FROM db_meta WHERE key = ?", [key]);
    return row ? row.value : null;
  }

  setMeta(key, value) {
    this.db.exec({
      sql: "INSERT OR REPLACE INTO db_meta(key, value, updated_at) VALUES (?, ?, ?)",
      bind: [String(key), String(value), Date.now()]
    });
  }

  /**
   * Builds a searchable metadata blob for a conversation (tags, resources, code langs, attachments).
   */
  _buildConversationMetaText(convId) {
    const conv = this.db.selectObject(
      "SELECT code_langs, attachments FROM conversations WHERE id = ?",
      [convId]
    );
    const tax = this.db.selectObject(
      "SELECT category, tags FROM conversation_taxonomy WHERE conv_id = ?",
      [convId]
    );
    const resRows = this.db.selectObjects(
      "SELECT kind, label, detail, url FROM conversation_resources WHERE conv_id = ?",
      [convId]
    );

    const parts = [];
    if (conv?.code_langs) parts.push(conv.code_langs);
    const attachments = safeJsonParse(conv?.attachments, []);
    for (const a of attachments) {
      if (typeof a === "string") parts.push(a);
      else if (a?.name) parts.push(a.name);
    }
    if (tax?.category && tax.category !== "auto") parts.push(tax.category);
    const tags = safeJsonParse(tax?.tags, []);
    for (const tag of tags) parts.push(`#${tag} ${tag}`);
    for (const r of resRows) {
      parts.push(`${r.kind} ${r.label} ${r.detail}`);
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  /**
   * Re-indexes the header doc (`turn_key = convId + ':header'`) for title + meta matching
   * even before any conversation turns have been opened.
   */
  _reindexConversationHeader(convId) {
    const conv = this.db.selectObject(
      "SELECT id, title, deleted_at FROM conversations WHERE id = ?",
      [convId]
    );
    if (!conv) return;
    const headerKey = `${convId}:header`;

    this.db.exec({ sql: "DELETE FROM search_fts_tri WHERE turn_key = ?", bind: [headerKey] });
    this.db.exec({ sql: "DELETE FROM search_fts_tok WHERE turn_key = ?", bind: [headerKey] });
    if (conv.deleted_at !== null && conv.deleted_at !== undefined) return;

    const title = conv.title || "";
    const meta = this._buildConversationMetaText(convId);

    if (title || meta) {
      this.db.exec({
        sql: "INSERT INTO search_fts_tri(conv_id, turn_key, role, title, meta, body) VALUES (?, ?, 'header', ?, ?, '')",
        bind: [convId, headerKey, title, meta]
      });
      this.db.exec({
        sql: "INSERT INTO search_fts_tok(conv_id, turn_key, role, title_tok, meta_tok, body_tok) VALUES (?, ?, 'header', ?, ?, '')",
        bind: [convId, headerKey, tokenizeForSearch(title, 2000), tokenizeForSearch(meta, 8000)]
      });
    }
  }

  _reindexTurn(convId, title, meta, turn) {
    const turnKey = turn.turn_key || turn.turnKey;
    const role = normalizeRole(turn.role);
    const body = String(turn.content || "");
    this.db.exec({ sql: "DELETE FROM search_fts_tri WHERE turn_key = ?", bind: [turnKey] });
    this.db.exec({ sql: "DELETE FROM search_fts_tok WHERE turn_key = ?", bind: [turnKey] });
    if (!body && !title) return;

    this.db.exec({
      sql: "INSERT INTO search_fts_tri(conv_id, turn_key, role, title, meta, body) VALUES (?, ?, ?, ?, ?, ?)",
      bind: [convId, turnKey, role, title, meta, body]
    });
    this.db.exec({
      sql: "INSERT INTO search_fts_tok(conv_id, turn_key, role, title_tok, meta_tok, body_tok) VALUES (?, ?, ?, ?, ?, ?)",
      bind: [
        convId,
        turnKey,
        role,
        tokenizeForSearch(title, 2000),
        tokenizeForSearch(meta, 4000),
        tokenizeForSearch(body, 200_000)
      ]
    });
  }

  /**
   * Synchronizes official Gemini sidebar entries into SQLite.
   * When `partialScan` is false (full scan from top of sidebar), marks items absent from the scan
   * as `in_official_list = 0` without deleting their archived turns.
   */
  upsertSidebarSnapshot(items, options = {}) {
    if (!Array.isArray(items) || items.length === 0) return { updated: 0 };
    const partialScan = options.partialScan === true;
    const now = Number.isFinite(options.observedAt) ? options.observedAt : Date.now();
    const freshIds = new Set();
    let updated = 0;

    this.db.transaction(() => {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item || typeof item !== "object" || !item.id) continue;
        const id = cleanString(item.id, 128);
        const title = cleanConversationTitleString(item.title, 200);
        if (!id || !title) continue;
        freshIds.add(id);

        const url = cleanString(item.url || `https://gemini.google.com/app/${id}`, 320);
        const sidebarIndex = Number.isInteger(item.sidebarIndex) && item.sidebarIndex >= 0 ? item.sidebarIndex : i;
        const nativePinned = item.nativePinned === true ? 1 : 0;
        const nativeStatus = ["attention", "running", "unread"].includes(item.nativeStatus) ? item.nativeStatus : "";
        const isActiveDom = item.isActiveDom === true ? 1 : 0;

        const tsCandidates = [item.startedAt, item.firstSeenAt, item.serverUpdatedAt]
          .filter((v) => Number.isFinite(v) && v > 0);
        const candidateFirstSeen = tsCandidates.length > 0 ? Math.min(...tsCandidates) : 0;

        const prev = this.db.selectObject(
          "SELECT title, url, sidebar_index, in_official_list, native_pinned, native_status, is_active_dom, first_seen_at, deleted_at FROM conversations WHERE id = ?",
          [id]
        );
        const wasDeleted = Boolean(prev && prev.deleted_at !== null && prev.deleted_at !== undefined);
        if (wasDeleted && item.forceRestore !== true) {
          continue;
        }

        if (!prev) {
          const initialFirstSeen = candidateFirstSeen > 0 ? Math.min(candidateFirstSeen, now) : now;
          this.db.exec({
            sql: `INSERT INTO conversations
              (id, url, title, sidebar_index, in_official_list, native_pinned, native_status, is_active_dom, first_seen_at, last_synced_at, deleted_at)
              VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, NULL)`,
            bind: [id, url, title, sidebarIndex, nativePinned, nativeStatus, isActiveDom, initialFirstSeen, now]
          });
          this._reindexConversationHeader(id);
          updated += 1;
        } else {
          const prevFirstSeen = Number.isFinite(prev.first_seen_at) && prev.first_seen_at > 0 ? prev.first_seen_at : 0;
          const nextFirstSeen = candidateFirstSeen > 0
            ? (prevFirstSeen > 0 ? Math.min(prevFirstSeen, candidateFirstSeen) : candidateFirstSeen)
            : (prevFirstSeen || now);
          const titleChanged = prev.title !== title;
          const changed =
            wasDeleted ||
            titleChanged ||
            prev.url !== url ||
            prev.sidebar_index !== sidebarIndex ||
            prev.in_official_list !== 1 ||
            prev.native_pinned !== nativePinned ||
            prev.native_status !== nativeStatus ||
            prev.is_active_dom !== isActiveDom ||
            prevFirstSeen !== nextFirstSeen;
          if (changed) {
            this.db.exec({
              sql: `UPDATE conversations
                SET url = ?, title = ?, sidebar_index = ?, in_official_list = 1,
                    native_pinned = ?, native_status = ?, is_active_dom = ?,
                    first_seen_at = ?, last_synced_at = ?, deleted_at = NULL
                WHERE id = ?`,
              bind: [url, title, sidebarIndex, nativePinned, nativeStatus, isActiveDom, nextFirstSeen, now, id]
            });
            if (wasDeleted) {
              const meta = this._buildConversationMetaText(id);
              this._reindexConversationHeader(id);
              const existingTurns = this.db.selectObjects(
                "SELECT turn_key, role, content FROM turns WHERE conv_id = ? ORDER BY turn_index ASC",
                [id]
              );
              for (const t of existingTurns) {
                this._reindexTurn(id, title, meta, t);
              }
            } else if (titleChanged) {
              this._reindexConversationHeader(id);
            }
            updated += 1;
          }
        }
      }

      if (!partialScan && freshIds.size > 0) {
        const liveRows = this.db.selectObjects("SELECT id FROM conversations WHERE in_official_list = 1");
        for (const row of liveRows) {
          if (!freshIds.has(row.id)) {
            this.db.exec({
              sql: "UPDATE conversations SET in_official_list = 0, sidebar_index = NULL, native_status = '', is_active_dom = 0 WHERE id = ?",
              bind: [row.id]
            });
            updated += 1;
          }
        }
      }
    });

    return { updated };
  }

  /**
   * Upserts a deep conversation snapshot (all turns, code languages, attachments, Canvas flag, resources).
   * Only re-indexes turns whose content_hash actually changed (fast incremental FTS5 updates).
   */
  upsertConversationSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return { updatedTurns: 0 };
    const convId = cleanString(snapshot.conversationId || snapshot.id, 128);
    if (!convId) return { updatedTurns: 0 };

    const now = Number.isFinite(snapshot.updatedAt) ? snapshot.updatedAt : Date.now();
    const turns = Array.isArray(snapshot.turns) ? snapshot.turns : [];
    const fallbackBody = typeof snapshot.bodyText === "string" ? snapshot.bodyText : "";
    let updatedTurns = 0;

    this.db.transaction(() => {
      const prev = this.db.selectObject(
        "SELECT id, url, title, turn_count, char_count, code_langs, attachments, has_canvas, last_user_preview, last_model_preview, first_seen_at, deleted_at FROM conversations WHERE id = ?",
        [convId]
      );
      const wasDeleted = Boolean(prev && prev.deleted_at !== null && prev.deleted_at !== undefined);
      if (wasDeleted && snapshot.forceRestore !== true) {
        return;
      }

      const url = cleanString(snapshot.url || prev?.url || `https://gemini.google.com/app/${convId}`, 320);
      const cleanedIncomingTitle = cleanConversationTitleString(snapshot.title || "", 200);
      const cleanedPrevTitle = cleanConversationTitleString(prev?.title || "", 200);
      const title = cleanedIncomingTitle || cleanedPrevTitle || "";

      // Guard against overwriting rich indexed content with a tiny hydration fragment
      const incomingChars = Number.isFinite(snapshot.charCount)
        ? snapshot.charCount
        : turns.reduce((acc, t) => acc + (t?.text?.length || 0), 0) || fallbackBody.length;
      if (prev && prev.char_count > 300 && incomingChars > 0 && incomingChars < 40 && turns.length <= 1) {
        return;
      }

      const codeLangs = uniqueStrings(
        [
          ...(prev?.code_langs ? prev.code_langs.split(",") : []),
          ...(Array.isArray(snapshot.codeLangs) ? snapshot.codeLangs : []),
          ...turns.flatMap((t) => (Array.isArray(t?.codeLangs) ? t.codeLangs : []))
        ],
        20,
        32
      );
      const prevAtts = safeJsonParse(prev?.attachments, []);
      const nextAtts = uniqueStrings(
        [
          ...prevAtts,
          ...(Array.isArray(snapshot.attachments) ? snapshot.attachments : []),
          ...turns.flatMap((t) => (Array.isArray(t?.attachments) ? t.attachments : []))
        ],
        24,
        120
      );
      const hasCanvas = Boolean(snapshot.hasCanvas || prev?.has_canvas || turns.some((t) => t?.hasCanvas)) ? 1 : 0;

      const userTurns = turns.filter((t) => t?.role === "user" && t?.text);
      const modelTurns = turns.filter((t) => t?.role === "model" && t?.text);
      const lastUserPreview = cleanString(
        snapshot.lastUserPreview || (userTurns.length ? userTurns[userTurns.length - 1].text : "") || prev?.last_user_preview || "",
        240
      );
      const lastModelPreview = cleanString(
        snapshot.lastModelPreview || (modelTurns.length ? modelTurns[modelTurns.length - 1].text : "") || prev?.last_model_preview || "",
        240
      );

      const effectiveTurnCount = Math.max(
        prev?.turn_count || 0,
        Number.isFinite(snapshot.turnCount) ? snapshot.turnCount : turns.length
      );
      const effectiveCharCount = Math.max(prev?.char_count || 0, incomingChars);

      const turnTsList = turns.map((t) => t?.timestampMs).filter((v) => Number.isFinite(v) && v > 0);
      const snapshotCandidates = [
        snapshot.startedAt,
        snapshot.firstSeenAt,
        ...(turnTsList.length > 0 ? [Math.min(...turnTsList)] : [])
      ].filter((v) => Number.isFinite(v) && v > 0);
      const incomingStartedAt = snapshotCandidates.length > 0 ? Math.min(...snapshotCandidates) : 0;

      if (!prev) {
        const initialFirstSeen = incomingStartedAt > 0 ? Math.min(incomingStartedAt, now) : now;
        this.db.exec({
          sql: `INSERT INTO conversations
            (id, url, title, turn_count, char_count, code_langs, attachments, has_canvas, last_user_preview, last_model_preview, first_seen_at, last_synced_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          bind: [
            convId, url, title, effectiveTurnCount, effectiveCharCount,
            codeLangs.join(","), JSON.stringify(nextAtts), hasCanvas,
            lastUserPreview, lastModelPreview, initialFirstSeen, now
          ]
        });
      } else {
        const prevFirstSeen = Number.isFinite(prev.first_seen_at) && prev.first_seen_at > 0 ? prev.first_seen_at : 0;
        const nextFirstSeen = incomingStartedAt > 0
          ? (prevFirstSeen > 0 ? Math.min(prevFirstSeen, incomingStartedAt) : incomingStartedAt)
          : (prevFirstSeen || now);
        this.db.exec({
          sql: `UPDATE conversations
            SET url = ?, title = CASE WHEN ? != '' THEN ? ELSE title END,
                turn_count = ?, char_count = ?, code_langs = ?, attachments = ?,
                has_canvas = ?, last_user_preview = ?, last_model_preview = ?,
                first_seen_at = ?, last_synced_at = ?, deleted_at = NULL
            WHERE id = ?`,
          bind: [
            url, title, title,
            effectiveTurnCount, effectiveCharCount, codeLangs.join(","), JSON.stringify(nextAtts),
            hasCanvas, lastUserPreview, lastModelPreview, nextFirstSeen, now, convId
          ]
        });
      }

      if (snapshot.resources && typeof snapshot.resources === "object") {
        this._upsertResourcesInternal(convId, snapshot.resources, now);
      }

      const resolvedTitle = title || prev?.title || "";
      const meta = this._buildConversationMetaText(convId);
      this._reindexConversationHeader(convId);

      // Materialize turns (or fallback full-body single turn)
      const normalizedTurns = turns.length > 0
        ? turns
        : (fallbackBody.length >= 4
            ? [{ turnIndex: 0, role: "model", text: fallbackBody, codeLangs, attachments: nextAtts, hasCanvas: Boolean(hasCanvas) }]
            : []);

      const existingHashes = new Map();
      for (const row of this.db.selectObjects("SELECT turn_key, content_hash FROM turns WHERE conv_id = ?", [convId])) {
        existingHashes.set(row.turn_key, row.content_hash);
      }

      for (let i = 0; i < normalizedTurns.length; i++) {
        const t = normalizedTurns[i];
        if (!t || typeof t.text !== "string") continue;
        const content = t.text.trim();
        if (content.length < 2) continue;
        const turnIndex = Number.isInteger(t.turnIndex) && t.turnIndex >= 0 ? t.turnIndex : i;
        const role = normalizeRole(t.role);
        const turnKey = `${convId}:${turnIndex}:${role}`;
        const tLangs = uniqueStrings(t.codeLangs || [], 12, 32).join(",");
        const tAtts = JSON.stringify(uniqueStrings(t.attachments || [], 12, 120));
        const tCanvas = t.hasCanvas ? 1 : 0;
        const hash = t.contentHash || quickHash(`${role}|${tLangs}|${tAtts}|${tCanvas}|${content}`);

        if (!wasDeleted && existingHashes.get(turnKey) === hash) continue;

        this.db.exec({
          sql: `INSERT INTO turns
            (turn_key, conv_id, turn_index, role, content, code_langs, attachments, has_canvas, content_hash, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(turn_key) DO UPDATE SET
              content = excluded.content,
              code_langs = excluded.code_langs,
              attachments = excluded.attachments,
              has_canvas = excluded.has_canvas,
              content_hash = excluded.content_hash,
              updated_at = excluded.updated_at`,
          bind: [turnKey, convId, turnIndex, role, content, tLangs, tAtts, tCanvas, hash, now]
        });

        this._reindexTurn(convId, resolvedTitle, meta, {
          turnKey,
          role,
          content
        });
        updatedTurns += 1;
      }
    });

    return { updatedTurns };
  }

  _upsertResourcesInternal(convId, resources, now) {
    if (!resources || typeof resources !== "object") return;
    // Desktops reflect authoritative live mount state when provided as array
    if (Array.isArray(resources.desktops)) {
      this.db.exec({
        sql: "DELETE FROM conversation_resources WHERE conv_id = ? AND kind = 'desktop'",
        bind: [convId]
      });
      for (const d of resources.desktops) {
        if (!d?.key || !d?.label) continue;
        this.db.exec({
          sql: `INSERT OR REPLACE INTO conversation_resources
            (conv_id, kind, res_key, label, detail, url, connected, updated_at)
            VALUES (?, 'desktop', ?, ?, '', '', ?, ?)`,
          bind: [convId, cleanString(d.key, 80), cleanString(d.label, 80), d.connected !== false ? 1 : 0, now]
        });
      }
    }
    for (const r of resources.repos || []) {
      if (!r?.key || !r?.label) continue;
      this.db.exec({
        sql: `INSERT OR REPLACE INTO conversation_resources
          (conv_id, kind, res_key, label, detail, url, connected, updated_at)
          VALUES (?, 'repo', ?, ?, ?, ?, 1, ?)`,
        bind: [convId, cleanString(r.key, 120), cleanString(r.label, 100), cleanString(r.shortName || r.provider || "", 64), cleanString(r.url || "", 300), now]
      });
    }
    for (const d of resources.drives || []) {
      if (!d?.key || !d?.label) continue;
      this.db.exec({
        sql: `INSERT OR REPLACE INTO conversation_resources
          (conv_id, kind, res_key, label, detail, url, connected, updated_at)
          VALUES (?, 'drive', ?, ?, ?, ?, 1, ?)`,
        bind: [convId, cleanString(d.key, 120), cleanString(d.label, 100), cleanString(d.kind || "", 32), cleanString(d.url || "", 300), now]
      });
    }
    for (const h of resources.hosts || []) {
      if (!h?.key || !h?.label) continue;
      this.db.exec({
        sql: `INSERT OR REPLACE INTO conversation_resources
          (conv_id, kind, res_key, label, detail, url, connected, updated_at)
          VALUES (?, 'host', ?, ?, ?, '', 1, ?)`,
        bind: [convId, cleanString(h.key, 80), cleanString(h.label, 80), cleanString(h.detail || h.kind || "", 100), now]
      });
    }
    for (const u of resources.urls || []) {
      if (!u?.key || !u?.url) continue;
      this.db.exec({
        sql: `INSERT OR REPLACE INTO conversation_resources
          (conv_id, kind, res_key, label, detail, url, connected, updated_at)
          VALUES (?, 'url', ?, ?, ?, ?, 1, ?)`,
        bind: [convId, cleanString(u.key, 120), cleanString(u.label || u.url, 100), cleanString(u.host || "", 80), cleanString(u.url, 300), now]
      });
    }
  }

  upsertResources(convId, resources) {
    const cid = cleanString(convId, 128);
    if (!cid || !resources) return;
    const now = Date.now();
    this.db.transaction(() => {
      const exists = this.db.selectObject("SELECT id FROM conversations WHERE id = ?", [cid]);
      if (!exists) {
        this.db.exec({
          sql: "INSERT INTO conversations(id, url, title, first_seen_at, last_synced_at) VALUES (?, ?, '', ?, ?)",
          bind: [cid, `https://gemini.google.com/app/${cid}`, now, now]
        });
      }
      this._upsertResourcesInternal(cid, resources, now);
      this._reindexConversationHeader(cid);
    });
  }

  upsertTaxonomy(convId, taxonomy) {
    const cid = cleanString(convId, 128);
    if (!cid || !taxonomy) return;
    const now = Date.now();
    const pinned = taxonomy.pinned === true ? 1 : 0;
    const archived = taxonomy.archived === true ? 1 : 0;
    const archivedAt = archived ? (Number.isFinite(taxonomy.archivedAt) ? taxonomy.archivedAt : now) : null;
    const archivedTitle = cleanConversationTitleString(taxonomy.archivedTitle || "", 200);
    const archivedUrl = cleanString(taxonomy.archivedUrl || `https://gemini.google.com/app/${cid}`, 320);
    const category = cleanString(taxonomy.category || "auto", 32);
    const tags = JSON.stringify(uniqueStrings(taxonomy.tags || [], 12, 32));
    this.db.transaction(() => {
      const exists = this.db.selectObject("SELECT id, title FROM conversations WHERE id = ?", [cid]);
      if (!exists) {
        this.db.exec({
          sql: "INSERT INTO conversations(id, url, title, first_seen_at, last_synced_at) VALUES (?, ?, ?, ?, ?)",
          bind: [cid, archivedUrl, archivedTitle, now, now]
        });
      } else if (!exists.title && archivedTitle) {
        this.db.exec({
          sql: "UPDATE conversations SET title = ? WHERE id = ?",
          bind: [archivedTitle, cid]
        });
      }
      this.db.exec({
        sql: `INSERT OR REPLACE INTO conversation_taxonomy(conv_id, pinned, archived, archived_at, category, tags, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        bind: [cid, pinned, archived, archivedAt, category, tags, now]
      });
      this._reindexConversationHeader(cid);
    });
  }

  markConversationsDeleted(convIds, deletedAt = Date.now()) {
    if (!Array.isArray(convIds) || convIds.length === 0) return { deleted: 0 };
    const ts = Number.isFinite(deletedAt) ? deletedAt : Date.now();
    let deleted = 0;
    this.db.transaction(() => {
      for (const rawId of convIds) {
        const cid = cleanString(rawId, 128);
        if (!cid) continue;
        const exists = this.db.selectObject("SELECT id, deleted_at FROM conversations WHERE id = ?", [cid]);
        if (!exists) {
          this.db.exec({
            sql: `INSERT INTO conversations(id, url, title, in_official_list, first_seen_at, last_synced_at, deleted_at)
                  VALUES (?, ?, '', 0, ?, ?, ?)`,
            bind: [cid, `https://gemini.google.com/app/${cid}`, ts, ts, ts]
          });
        } else {
          this.db.exec({
            sql: `UPDATE conversations
                  SET deleted_at = ?, in_official_list = 0, sidebar_index = NULL, native_status = '', is_active_dom = 0
                  WHERE id = ?`,
            bind: [ts, cid]
          });
        }
        this.db.exec({ sql: "DELETE FROM search_fts_tri WHERE conv_id = ?", bind: [cid] });
        this.db.exec({ sql: "DELETE FROM search_fts_tok WHERE conv_id = ?", bind: [cid] });
        deleted += 1;
      }
    });
    return { deleted };
  }

  restoreDeletedConversations(convIds) {
    if (!Array.isArray(convIds) || convIds.length === 0) return { restored: 0 };
    let restored = 0;
    this.db.transaction(() => {
      for (const rawId of convIds) {
        const cid = cleanString(rawId, 128);
        if (!cid) continue;
        const conv = this.db.selectObject("SELECT id, title FROM conversations WHERE id = ?", [cid]);
        if (!conv) continue;
        this.db.exec({
          sql: "UPDATE conversations SET deleted_at = NULL WHERE id = ?",
          bind: [cid]
        });
        const meta = this._buildConversationMetaText(cid);
        this._reindexConversationHeader(cid);
        const turns = this.db.selectObjects(
          "SELECT turn_key, role, content FROM turns WHERE conv_id = ? ORDER BY turn_index ASC",
          [cid]
        );
        for (const t of turns) {
          this._reindexTurn(cid, conv.title || "", meta, t);
        }
        restored += 1;
      }
    });
    return { restored };
  }

  /**
   * Rebuilds both FTS5 virtual tables completely from canonical SQL tables.
   */
  rebuildFts() {
    this.db.transaction(() => {
      this.db.exec("DELETE FROM search_fts_tri;");
      this.db.exec("DELETE FROM search_fts_tok;");
      const convs = this.db.selectObjects("SELECT id, title FROM conversations WHERE deleted_at IS NULL");
      for (const c of convs) {
        const meta = this._buildConversationMetaText(c.id);
        this._reindexConversationHeader(c.id);
        const turns = this.db.selectObjects(
          "SELECT turn_key, role, content FROM turns WHERE conv_id = ? ORDER BY turn_index ASC",
          [c.id]
        );
        for (const t of turns) {
          this._reindexTurn(c.id, c.title || "", meta, t);
        }
      }
    });
    return this.getStats();
  }

  /**
   * Executes a structured + dual-FTS5 search with BM25 weighting and native SQLite snippet extraction.
   */
  search(rawQuery, options = {}) {
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    const limit = Math.min(500, Math.max(1, Number(options.limit) || 200));
    const parsed = parseSearchQuery(rawQuery);
    if (!parsed.hasActiveQuery) {
      return {
        results: [],
        parsed,
        elapsedMs: 0,
        engine: `sqlite-fts5 (${this.storageMode})`
      };
    }

    const whereClauses = ["c.deleted_at IS NULL"];
    const filterBinds = [];
    const f = parsed.filters;

    if (f.pinned === true) {
      whereClauses.push("(c.native_pinned = 1 OR COALESCE(tx.pinned, 0) = 1)");
    } else if (f.pinned === false) {
      whereClauses.push("(c.native_pinned = 0 AND COALESCE(tx.pinned, 0) = 0)");
    }

    if (f.archived === true) {
      whereClauses.push("COALESCE(tx.archived, 0) = 1");
    } else if (f.archived === false) {
      whereClauses.push("COALESCE(tx.archived, 0) = 0");
    }

    for (const status of f.statuses) {
      if (status === "running" || status === "attention" || status === "unread") {
        whereClauses.push("c.native_status = ?");
        filterBinds.push(status);
      } else if (status === "active") {
        whereClauses.push("c.is_active_dom = 1");
      } else if (status === "official") {
        whereClauses.push("c.in_official_list = 1");
      }
    }

    for (const cat of f.categories) {
      whereClauses.push("LOWER(COALESCE(tx.category, 'auto')) = ?");
      filterBinds.push(cat);
    }

    for (const tag of f.tags) {
      whereClauses.push("LOWER(COALESCE(tx.tags, '[]')) LIKE ?");
      filterBinds.push(`%"${tag.replace(/[%_]/g, "")}"%`);
    }

    for (const repo of f.repos) {
      whereClauses.push(
        "EXISTS (SELECT 1 FROM conversation_resources r WHERE r.conv_id = c.id AND r.kind = 'repo' AND (LOWER(r.label) LIKE ? OR LOWER(r.detail) LIKE ?))"
      );
      const pat = `%${repo}%`;
      filterBinds.push(pat, pat);
    }

    for (const host of f.hosts) {
      whereClauses.push(
        "EXISTS (SELECT 1 FROM conversation_resources r WHERE r.conv_id = c.id AND r.kind = 'host' AND (LOWER(r.label) LIKE ? OR LOWER(r.detail) LIKE ?))"
      );
      const pat = `%${host}%`;
      filterBinds.push(pat, pat);
    }

    for (const drive of f.drives) {
      whereClauses.push(
        "EXISTS (SELECT 1 FROM conversation_resources r WHERE r.conv_id = c.id AND r.kind = 'drive' AND LOWER(r.label) LIKE ?)"
      );
      filterBinds.push(`%${drive}%`);
    }

    for (const desktop of f.desktops) {
      whereClauses.push(
        "EXISTS (SELECT 1 FROM conversation_resources r WHERE r.conv_id = c.id AND r.kind = 'desktop' AND r.connected = 1 AND LOWER(r.label) LIKE ?)"
      );
      filterBinds.push(`%${desktop}%`);
    }

    for (const lang of f.langs) {
      whereClauses.push("(',' || LOWER(c.code_langs) || ',') LIKE ?");
      filterBinds.push(`%,${lang},%`);
    }

    for (const hasVal of f.has) {
      if (hasVal === "code") whereClauses.push("c.code_langs != ''");
      else if (hasVal === "canvas") whereClauses.push("c.has_canvas = 1");
      else if (hasVal === "attachment") whereClauses.push("c.attachments != '[]' AND c.attachments != ''");
      else if (hasVal === "body") whereClauses.push("c.turn_count > 0");
      else if (["repo", "drive", "desktop", "host"].includes(hasVal)) {
        whereClauses.push("EXISTS (SELECT 1 FROM conversation_resources r WHERE r.conv_id = c.id AND r.kind = ?)");
        filterBinds.push(hasVal);
      }
    }

    if (f.roles.length > 0 && !parsed.hasTextQuery) {
      const placeholders = f.roles.map(() => "?").join(",");
      whereClauses.push(`EXISTS (SELECT 1 FROM turns t WHERE t.conv_id = c.id AND t.role IN (${placeholders}))`);
      filterBinds.push(...f.roles);
    }

    // Step 1: Collect candidate conversation IDs passing structured SQL filters
    const filterSql = `
      SELECT c.id, c.title, c.turn_count, c.char_count, c.code_langs, c.has_canvas,
             c.last_user_preview, c.last_model_preview, c.last_synced_at
      FROM conversations c
      LEFT JOIN conversation_taxonomy tx ON tx.conv_id = c.id
      WHERE ${whereClauses.join(" AND ")}
    `;
    const eligibleRows = this.db.selectObjects(filterSql, filterBinds);
    const eligibleMap = new Map(eligibleRows.map((r) => [r.id, r]));

    if (eligibleMap.size === 0) {
      const elapsedMs = Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt) * 100) / 100;
      return { results: [], parsed, elapsedMs, engine: `sqlite-fts5 (${this.storageMode})` };
    }

    const byConv = new Map();

    // Helper to record best hit per conversation
    const recordHit = (convId, hit) => {
      if (!eligibleMap.has(convId)) return;
      const prev = byConv.get(convId);
      if (!prev) {
        byConv.set(convId, {
          convId,
          score: hit.score,
          matchedInTitle: hit.matchedInTitle,
          matchedInBody: hit.matchedInBody,
          matchedRole: hit.role,
          turnIndex: hit.turnIndex,
          sourceLabel: hit.sourceLabel,
          snippet: hit.snippet,
          hitCount: 1
        });
      } else {
        prev.hitCount += 1;
        prev.matchedInTitle = prev.matchedInTitle || hit.matchedInTitle;
        prev.matchedInBody = prev.matchedInBody || hit.matchedInBody;
        if (hit.score < prev.score || (!prev.snippet && hit.snippet)) {
          prev.score = Math.min(prev.score, hit.score);
          if (hit.snippet) {
            prev.snippet = hit.snippet;
            prev.sourceLabel = hit.sourceLabel;
            prev.matchedRole = hit.role;
            prev.turnIndex = hit.turnIndex;
          }
        }
      }
    };

    const roleFilterSet = f.roles.length > 0 ? new Set(f.roles) : null;

    if (parsed.hasTextQuery) {
      const { trigramMatch, tokenMatch, hasShortTerm, highlightTokens } = buildFts5MatchExpressions(parsed);
      const roleClause = roleFilterSet
        ? ` AND role IN (${Array.from(roleFilterSet).map(() => "?").join(",")})`
        : "";
      const roleBinds = roleFilterSet ? Array.from(roleFilterSet) : [];

      // Query A: Trigram FTS5 (exact substring / Japanese / error messages / paths)
      if (trigramMatch && !hasShortTerm) {
        try {
          const triRows = this.db.selectObjects(
            `SELECT
               conv_id,
               turn_key,
               role,
               bm25(search_fts_tri, 10.0, 6.0, 2.0) AS rank,
               snippet(search_fts_tri, 5, '${SNIPPET_MARK_START}', '${SNIPPET_MARK_END}', '…', 18) AS body_snip,
               snippet(search_fts_tri, 4, '${SNIPPET_MARK_START}', '${SNIPPET_MARK_END}', '…', 14) AS meta_snip,
               title
             FROM search_fts_tri
             WHERE search_fts_tri MATCH ?${roleClause}
             ORDER BY rank ASC
             LIMIT ?`,
            [trigramMatch, ...roleBinds, limit * 3]
          );
          for (const row of triRows) {
            this._ingestFtsRow(row, highlightTokens, recordHit, 1.0);
          }
        } catch {
          // Safe fallback to token index if trigram expression rejects edge punctuation
        }
      }

      // Query B: Segmented unicode61 FTS5 (1-2 char tokens, Japanese words, identifier prefixes)
      if (tokenMatch) {
        try {
          const tokRows = this.db.selectObjects(
            `SELECT
               conv_id,
               turn_key,
               role,
               bm25(search_fts_tok, 10.0, 6.0, 2.0) AS rank
             FROM search_fts_tok
             WHERE search_fts_tok MATCH ?${roleClause}
             ORDER BY rank ASC
             LIMIT ?`,
            [tokenMatch, ...roleBinds, limit * 3]
          );
          for (const row of tokRows) {
            const conv = eligibleMap.get(row.conv_id);
            if (!conv) continue;
            let bodySnip = "";
            if (row.role !== "header") {
              const turnRow = this.db.selectObject("SELECT content FROM turns WHERE turn_key = ?", [row.turn_key]);
              if (turnRow?.content) {
                bodySnip = extractMarkedSnippet(turnRow.content, highlightTokens, 110);
              }
            }
            this._ingestFtsRow(
              {
                ...row,
                title: conv.title,
                body_snip: bodySnip,
                meta_snip: ""
              },
              highlightTokens,
              recordHit,
              0.92
            );
          }
        } catch {
          // Ignore invalid FTS expression
        }
      }
    } else {
      // Filter-only query (e.g. "repo:gemini-permissions has:code")
      for (const [convId, conv] of eligibleMap.entries()) {
        const preview = conv.last_user_preview || conv.last_model_preview || "";
        recordHit(convId, {
          score: -1,
          matchedInTitle: false,
          matchedInBody: false,
          role: "filter",
          turnIndex: null,
          sourceLabel: conv.code_langs ? `コード (${conv.code_langs.split(",").slice(0, 3).join(", ")})` : "フィルタ一致",
          snippet: preview.slice(0, 100)
        });
      }
    }

    // Apply -excludeTerms filtering cleanly
    let results = Array.from(byConv.values());
    if (parsed.excludeTerms.length > 0) {
      results = results.filter((res) => {
        const conv = eligibleMap.get(res.convId);
        const titleNorm = normalizeSearchText(conv?.title || "");
        const snipNorm = normalizeSearchText(res.snippet || "");
        for (const ex of parsed.excludeTerms) {
          if (titleNorm.includes(ex) || snipNorm.includes(ex)) return false;
          const hitExclude = this.db.selectObject(
            "SELECT 1 AS hit FROM turns WHERE conv_id = ? AND INSTR(LOWER(content), ?) > 0 LIMIT 1",
            [res.convId, ex]
          );
          if (hitExclude) return false;
        }
        return true;
      });
    }

    results.sort((a, b) => a.score - b.score || b.hitCount - a.hitCount);
    const sliced = results.slice(0, limit);
    const elapsedMs = Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt) * 100) / 100;

    return {
      results: sliced,
      parsed,
      elapsedMs,
      totalMatches: results.length,
      engine: `sqlite-fts5 (${this.storageMode})`
    };
  }

  _ingestFtsRow(row, highlightTokens, recordHit, scoreFactor = 1.0) {
    const convId = row.conv_id;
    const role = row.role || "model";
    const titleNorm = normalizeSearchText(row.title || "");
    const matchedInTitle = highlightTokens.some((tok) => titleNorm.includes(tok));

    const hasBodyHit = Boolean(row.body_snip && row.body_snip.includes(SNIPPET_MARK_START));
    const hasMetaHit = Boolean(row.meta_snip && row.meta_snip.includes(SNIPPET_MARK_START));
    const turnParts = String(row.turn_key || "").split(":");
    const turnIndex = turnParts.length >= 2 && /^\d+$/.test(turnParts[1]) ? Number(turnParts[1]) : null;

    let sourceLabel = "本文";
    let snippet = "";
    let matchedInBody = false;

    if (role !== "header" && (hasBodyHit || row.body_snip)) {
      matchedInBody = true;
      sourceLabel = role === "user" ? "質問"
        : (role === "thought" ? "思考" : (role === "tool" ? "ツール" : "応答"));
      snippet = row.body_snip;
    } else if (hasMetaHit) {
      sourceLabel = "メタ/リソース";
      snippet = row.meta_snip;
    } else if (matchedInTitle) {
      sourceLabel = "タイトル";
      snippet = "";
    }

    // In SQLite BM25, more negative is a stronger match. Give user turns and title hits a slight boost.
    const rawRank = Number.isFinite(row.rank) ? row.rank : -0.1;
    const roleBoost = role === "user" ? 1.15 : (matchedInTitle ? 1.25 : 1.0);
    const score = rawRank * roleBoost * scoreFactor;

    recordHit(convId, {
      score,
      matchedInTitle,
      matchedInBody,
      role,
      turnIndex,
      sourceLabel,
      snippet
    });
  }

  getConversationSummaryMap() {
    const rows = this.db.selectObjects(
      `SELECT id, title, turn_count, char_count, code_langs, attachments, has_canvas,
              last_user_preview, last_model_preview, first_seen_at, last_synced_at
       FROM conversations
       WHERE deleted_at IS NULL AND (turn_count > 0 OR char_count > 0 OR last_user_preview != '' OR first_seen_at > 0 OR title != '')`
    );
    const out = {};
    for (const r of rows) {
      out[r.id] = {
        title: cleanConversationTitleString(r.title || "", 200),
        turnCount: r.turn_count || 0,
        charCount: r.char_count || 0,
        codeLangs: r.code_langs ? r.code_langs.split(",").filter(Boolean) : [],
        attachments: safeJsonParse(r.attachments, []),
        hasCanvas: r.has_canvas === 1,
        lastUserPreview: r.last_user_preview || "",
        lastModelPreview: r.last_model_preview || "",
        firstSeenAt: r.first_seen_at || 0,
        updatedAt: r.last_synced_at || 0
      };
    }
    return out;
  }

  tightenConversationStartTimes(startMap) {
    if (!startMap || typeof startMap !== "object") return { updated: 0 };
    let updated = 0;
    this.db.transaction(() => {
      for (const [cid, ts] of Object.entries(startMap)) {
        if (!cid || !Number.isFinite(ts) || ts <= 0) continue;
        const prev = this.db.selectObject("SELECT first_seen_at FROM conversations WHERE id = ?", [cid]);
        if (!prev) continue;
        const cur = Number.isFinite(prev.first_seen_at) && prev.first_seen_at > 0 ? prev.first_seen_at : 0;
        if (cur === 0 || ts < cur) {
          this.db.exec({
            sql: "UPDATE conversations SET first_seen_at = ? WHERE id = ?",
            bind: [ts, cid]
          });
          updated += 1;
        }
      }
    });
    return { updated };
  }

  getConversationDetail(convId) {
    const cid = cleanString(convId, 128);
    if (!cid) return null;
    const conv = this.db.selectObject("SELECT * FROM conversations WHERE id = ?", [cid]);
    if (!conv) return null;
    const turns = this.db.selectObjects(
      "SELECT turn_index, role, substr(content, 1, 320) AS preview, length(content) AS len, code_langs, attachments, has_canvas, updated_at FROM turns WHERE conv_id = ? ORDER BY turn_index ASC LIMIT 40",
      [cid]
    );
    const resources = this.db.selectObjects(
      "SELECT kind, res_key, label, detail, url, connected FROM conversation_resources WHERE conv_id = ?",
      [cid]
    );
    return {
      ...conv,
      codeLangs: conv.code_langs ? conv.code_langs.split(",").filter(Boolean) : [],
      attachments: safeJsonParse(conv.attachments, []),
      hasCanvas: conv.has_canvas === 1,
      turns,
      resources
    };
  }

  getStats() {
    const convs = this.db.selectObject("SELECT COUNT(*) AS n, COALESCE(SUM(char_count), 0) AS chars FROM conversations WHERE deleted_at IS NULL");
    const indexedConvs = this.db.selectObject("SELECT COUNT(DISTINCT conv_id) AS n FROM turns");
    const turns = this.db.selectObject("SELECT COUNT(*) AS n FROM turns");
    const resources = this.db.selectObject("SELECT COUNT(*) AS n FROM conversation_resources");
    const pageCount = this.db.selectValue("PRAGMA page_count") || 0;
    const pageSize = this.db.selectValue("PRAGMA page_size") || 4096;
    const lastSynced = this.db.selectValue("SELECT COALESCE(MAX(last_synced_at), 0) FROM conversations") || 0;
    return {
      sqliteVersion: this.sqlite3?.version?.libVersion || "3.55.0",
      storageMode: this.storageMode,
      conversationsCount: convs?.n || 0,
      indexedConversationsCount: indexedConvs?.n || 0,
      turnsCount: turns?.n || 0,
      resourcesCount: resources?.n || 0,
      totalChars: convs?.chars || 0,
      dbSizeBytes: Number(pageCount) * Number(pageSize),
      lastSyncedAt: Number(lastSynced)
    };
  }

  /**
   * Exports the entire SQLite database as a standard `.sqlite3` binary Uint8Array.
   */
  exportBytes() {
    if (!this.sqlite3?.capi?.sqlite3_js_db_export) {
      throw new Error("sqlite3_js_db_export is unavailable");
    }
    return this.sqlite3.capi.sqlite3_js_db_export(this.db);
  }

  /**
   * Imports conversations, turns, resources, and taxonomy from an exported `.sqlite3` binary buffer,
   * merging cleanly into the current database and updating FTS5 indexes.
   */
  importBytes(rawBytes) {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    if (bytes.byteLength < 100) {
      throw new Error("ファイルサイズが小さすぎます（有効な SQLite ファイルではありません）。");
    }
    const header = String.fromCharCode(...bytes.slice(0, 16));
    if (header !== SQLITE_HEADER) {
      throw new Error("有効な SQLite 3 データベースファイルではありません。");
    }

    const tempDb = new this.sqlite3.oo1.DB(":memory:");
    let importedConvs = 0;
    let importedTurns = 0;

    try {
      const pData = this.sqlite3.wasm.allocFromTypedArray(bytes);
      const flags = this.sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | this.sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
      const rc = this.sqlite3.capi.sqlite3_deserialize(
        tempDb.pointer,
        "main",
        pData,
        bytes.byteLength,
        bytes.byteLength,
        flags
      );
      if (rc !== 0) {
        this.sqlite3.wasm.dealloc(pData);
        throw new Error(`SQLite デシリアライズに失敗しました (rc=${rc})`);
      }

      const tables = new Set(
        tempDb.selectObjects("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name)
      );
      if (!tables.has("conversations")) {
        throw new Error("Gemini Gravity のエクスポートファイルではありません（conversations テーブル不在）。");
      }

      const srcConvs = tempDb.selectObjects("SELECT * FROM conversations");
      const srcTurns = tables.has("turns") ? tempDb.selectObjects("SELECT * FROM turns") : [];
      const srcRes = tables.has("conversation_resources") ? tempDb.selectObjects("SELECT * FROM conversation_resources") : [];
      const srcTax = tables.has("conversation_taxonomy") ? tempDb.selectObjects("SELECT * FROM conversation_taxonomy") : [];

      this.db.transaction(() => {
        for (const c of srcConvs) {
          if (!c?.id) continue;
          this.db.exec({
            sql: `INSERT INTO conversations
              (id, url, title, sidebar_index, in_official_list, native_pinned, native_status, is_active_dom,
               turn_count, char_count, code_langs, attachments, has_canvas, last_user_preview, last_model_preview,
               first_seen_at, last_synced_at, deleted_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                title = CASE WHEN excluded.title != '' AND excluded.last_synced_at >= conversations.last_synced_at THEN excluded.title ELSE conversations.title END,
                turn_count = MAX(conversations.turn_count, excluded.turn_count),
                char_count = MAX(conversations.char_count, excluded.char_count),
                code_langs = CASE WHEN length(excluded.code_langs) > length(conversations.code_langs) THEN excluded.code_langs ELSE conversations.code_langs END,
                attachments = CASE WHEN length(excluded.attachments) > length(conversations.attachments) THEN excluded.attachments ELSE conversations.attachments END,
                has_canvas = MAX(conversations.has_canvas, excluded.has_canvas),
                last_user_preview = CASE WHEN excluded.last_user_preview != '' THEN excluded.last_user_preview ELSE conversations.last_user_preview END,
                last_model_preview = CASE WHEN excluded.last_model_preview != '' THEN excluded.last_model_preview ELSE conversations.last_model_preview END,
                last_synced_at = MAX(conversations.last_synced_at, excluded.last_synced_at)`,
            bind: [
              c.id, c.url || `https://gemini.google.com/app/${c.id}`, cleanConversationTitleString(c.title || "", 200),
              c.sidebar_index ?? null, c.in_official_list ? 1 : 0, c.native_pinned ? 1 : 0,
              c.native_status || "", c.is_active_dom ? 1 : 0, c.turn_count || 0, c.char_count || 0,
              c.code_langs || "", c.attachments || "[]", c.has_canvas ? 1 : 0,
              c.last_user_preview || "", c.last_model_preview || "",
              c.first_seen_at || 0, c.last_synced_at || 0, c.deleted_at ?? null
            ]
          });
          importedConvs += 1;
        }

        for (const t of srcTurns) {
          if (!t?.turn_key || !t?.conv_id) continue;
          this.db.exec({
            sql: `INSERT OR REPLACE INTO turns
              (turn_key, conv_id, turn_index, role, content, code_langs, attachments, has_canvas, content_hash, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            bind: [
              t.turn_key, t.conv_id, t.turn_index || 0, normalizeRole(t.role), t.content || "",
              t.code_langs || "", t.attachments || "[]", t.has_canvas ? 1 : 0,
              t.content_hash || "", t.updated_at || 0
            ]
          });
          importedTurns += 1;
        }

        for (const r of srcRes) {
          if (!r?.conv_id || !r?.kind || !r?.res_key) continue;
          this.db.exec({
            sql: `INSERT OR REPLACE INTO conversation_resources
              (conv_id, kind, res_key, label, detail, url, connected, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            bind: [r.conv_id, r.kind, r.res_key, r.label || "", r.detail || "", r.url || "", r.connected ? 1 : 0, r.updated_at || 0]
          });
        }

        for (const tx of srcTax) {
          if (!tx?.conv_id) continue;
          this.db.exec({
            sql: `INSERT OR REPLACE INTO conversation_taxonomy(conv_id, pinned, archived, archived_at, category, tags, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
            bind: [
              tx.conv_id,
              tx.pinned ? 1 : 0,
              tx.archived ? 1 : 0,
              tx.archived_at ?? null,
              tx.category || "auto",
              tx.tags || "[]",
              tx.updated_at || 0
            ]
          });
        }
      });

      this.rebuildFts();
    } finally {
      try { tempDb.close(); } catch {}
    }

    return { importedConvs, importedTurns, stats: this.getStats() };
  }

  close() {
    try { this.db.close(); } catch {}
  }
}

/**
 * Fallback snippet extractor with sentinel markers for unicode61 token hits.
 */
function extractMarkedSnippet(rawText, tokens, maxLen = 110) {
  const clean = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!clean || !tokens.length) return "";
  const norm = normalizeSearchText(clean);
  let bestIdx = -1;
  let bestTok = "";
  for (const tok of tokens) {
    const idx = norm.indexOf(tok);
    if (idx >= 0 && (bestIdx < 0 || idx < bestIdx)) {
      bestIdx = idx;
      bestTok = tok;
    }
  }
  if (bestIdx < 0) return clean.slice(0, maxLen);
  const start = Math.max(0, bestIdx - 28);
  const end = Math.min(clean.length, start + maxLen);
  const slice = clean.slice(start, end);
  const relStart = bestIdx - start;
  const relEnd = Math.min(slice.length, relStart + bestTok.length);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${slice.slice(0, relStart)}${SNIPPET_MARK_START}${slice.slice(relStart, relEnd)}${SNIPPET_MARK_END}${slice.slice(relEnd)}${suffix}`;
}
