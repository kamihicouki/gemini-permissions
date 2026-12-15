import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { t as sqlite3InitModule } from "../vendor/sqlite/sqlite3.mjs";
import { GeminiSqliteEngine, SNIPPET_MARK_START } from "../storage/sqlite-engine.mjs";
import {
  extractBatchexecuteData,
  parseSearchQuery,
  tokenizeForSearch
} from "../storage/text-search-utils.mjs";

const wasmBytes = fs.readFileSync(new URL("../vendor/sqlite/sqlite3.wasm", import.meta.url));
const appUrl = (id) => `https://${"gemini.google.com"}/app/${id}`;
const repoUrl = (slug) => `https://${"github.com"}/${slug}`;

let cachedSqlite3 = null;
async function loadSqlite3() {
  if (cachedSqlite3) return cachedSqlite3;
  cachedSqlite3 = await sqlite3InitModule({
    instantiateWasm(imports, cb) {
      WebAssembly.instantiate(wasmBytes, imports).then((res) => cb(res.instance, res.module));
      return {};
    }
  });
  return cachedSqlite3;
}

async function createTestEngine() {
  const sqlite3 = await loadSqlite3();
  const db = new sqlite3.oo1.DB(":memory:");
  return new GeminiSqliteEngine(sqlite3, db, { storageMode: "memory", dbPath: ":memory:" });
}

test("tokenizeForSearch segments Japanese text and splits camelCase / snake_case identifiers", () => {
  const tokens = tokenizeForSearch("公式サイドバーとリアルタイム同期 updateSidebarCatalog worker_v3");
  assert.ok(tokens.includes("公式"), `expected 公式 in: ${tokens}`);
  assert.ok(tokens.includes("サイド") && tokens.includes("バー"), `expected サイド / バー in: ${tokens}`);
  assert.ok(tokens.includes("リアルタイム"), `expected リアルタイム in: ${tokens}`);
  assert.ok(tokens.includes("同期"), `expected 同期 in: ${tokens}`);
  assert.ok(tokens.includes("update"), `expected camelCase part 'update' in: ${tokens}`);
  assert.ok(tokens.includes("sidebar"), `expected camelCase part 'sidebar' in: ${tokens}`);
  assert.ok(tokens.includes("catalog"), `expected camelCase part 'catalog' in: ${tokens}`);
  assert.ok(tokens.includes("worker"), `expected snake_case part 'worker' in: ${tokens}`);
  assert.ok(tokens.includes("v3"), `expected snake_case part 'v3' in: ${tokens}`);
});

test("parseSearchQuery parses structured operators, phrases, tags, and exclusions", () => {
  const parsed = parseSearchQuery('repo:gemini-permissions lang:sql role:user has:code pin:true #hermes "FTS5 trigram" -deprecated sqlite');
  assert.deepEqual(parsed.filters.repos, ["gemini-permissions"]);
  assert.deepEqual(parsed.filters.langs, ["sql"]);
  assert.deepEqual(parsed.filters.roles, ["user"]);
  assert.deepEqual(parsed.filters.has, ["code"]);
  assert.equal(parsed.filters.pinned, true);
  assert.deepEqual(parsed.filters.tags, ["hermes"]);
  assert.deepEqual(parsed.phrases, ["fts5 trigram"]);
  assert.deepEqual(parsed.excludeTerms, ["deprecated"]);
  assert.deepEqual(parsed.terms, ["sqlite"]);
  assert.equal(parsed.hasFilters, true);
  assert.equal(parsed.hasTextQuery, true);
});

test("GeminiSqliteEngine indexes sidebar + deep turns and serves dual-FTS5 search (trigram + 1-2 char unicode61 + operators)", async () => {
  const engine = await createTestEngine();
  try {
    engine.upsertSidebarSnapshot([
      {
        id: "conv_alpha_001",
        url: appUrl("conv_alpha_001"),
        title: "Gemini Permissions SQLite 移行設計",
        sidebarIndex: 0,
        nativePinned: true,
        nativeStatus: "running",
        isActiveDom: true
      },
      {
        id: "conv_beta_002",
        url: appUrl("conv_beta_002"),
        title: "Field Finder Cloudflare 最適化",
        sidebarIndex: 1,
        nativePinned: false,
        nativeStatus: "",
        isActiveDom: false
      }
    ]);

    engine.upsertConversationSnapshot({
      conversationId: "conv_alpha_001",
      url: appUrl("conv_alpha_001"),
      title: "Gemini Permissions SQLite 移行設計",
      turns: [
        {
          turnIndex: 0,
          role: "user",
          text: "公式サイドバーをリアルタイム同期し、PR レビュー向けに FTS5 全文検索と OPFS 永続化を組み込みたい。",
          codeLangs: [],
          attachments: ["architecture.md"],
          hasCanvas: false
        },
        {
          turnIndex: 1,
          role: "model",
          text: "CREATE VIRTUAL TABLE search_fts_tri USING fts5(body, tokenize='trigram'); を使って高速検索を実現できます。",
          codeLangs: ["sql", "js"],
          attachments: [],
          hasCanvas: true
        }
      ],
      codeLangs: ["sql", "js"],
      attachments: ["architecture.md"],
      hasCanvas: true,
      resources: {
        repos: [{ key: "github:kamihicouki/gemini-permissions", label: "kamihicouki/gemini-permissions", shortName: "gemini-permissions", provider: "github", url: repoUrl("kamihicouki/gemini-permissions") }],
        hosts: [{ key: "ssh:worker-v3", kind: "ssh", label: "worker-v3", detail: "ssh worker-v3" }],
        desktops: [{ key: "desktop:d-mba", label: "d-mba", connected: true }],
        drives: []
      }
    });

    engine.upsertConversationSnapshot({
      conversationId: "conv_beta_002",
      url: appUrl("conv_beta_002"),
      title: "Field Finder Cloudflare 最適化",
      turns: [
        {
          turnIndex: 0,
          role: "user",
          text: "Cloudflare Workers の Durable Objects 課金を削減して deprecated な処理を消して。",
          codeLangs: ["ts"],
          attachments: [],
          hasCanvas: false
        }
      ],
      codeLangs: ["ts"],
      resources: {
        repos: [{ key: "github:kamihicouki/field-finder", label: "kamihicouki/field-finder", shortName: "field-finder", provider: "github", url: repoUrl("kamihicouki/field-finder") }],
        hosts: [],
        desktops: [],
        drives: []
      }
    });

    engine.upsertTaxonomy("conv_alpha_001", { pinned: true, category: "dev", tags: ["sqlite", "sidebar"] });

    // 1. Japanese trigram substring match + native SQLite snippet markers
    const jaRes = engine.search("リアルタイム同期");
    assert.equal(jaRes.results.length, 1);
    assert.equal(jaRes.results[0].convId, "conv_alpha_001");
    assert.equal(jaRes.results[0].sourceLabel, "質問");
    assert.ok(jaRes.results[0].snippet.includes(SNIPPET_MARK_START), "expected highlighted snippet marker");

    // 2. Short 2-char token match ("PR") routed through unicode61 tokenized index
    const shortRes = engine.search("PR");
    assert.equal(shortRes.results.length, 1);
    assert.equal(shortRes.results[0].convId, "conv_alpha_001");

    // 3. Structured operator filters (repo + lang + has:canvas + pin:true + status:running)
    const opRes = engine.search("repo:gemini-permissions lang:sql has:canvas pin:true status:running");
    assert.equal(opRes.results.length, 1);
    assert.equal(opRes.results[0].convId, "conv_alpha_001");

    // 4. Role filter isolates user vs model turns
    const roleUserHit = engine.search("role:user CREATE VIRTUAL TABLE");
    assert.equal(roleUserHit.results.length, 0);
    const roleModelHit = engine.search("role:model CREATE VIRTUAL TABLE");
    assert.equal(roleModelHit.results.length, 1);
    assert.equal(roleModelHit.results[0].convId, "conv_alpha_001");

    // 5. Exclusion filter (-deprecated)
    const exclRes = engine.search("Cloudflare -deprecated");
    assert.equal(exclRes.results.length, 0);

    // 6. Full sidebar scan marks omitted items as out of official list while preserving archived turns
    engine.upsertSidebarSnapshot([
      {
        id: "conv_alpha_001",
        url: appUrl("conv_alpha_001"),
        title: "Gemini Permissions SQLite 移行設計 (更新)",
        sidebarIndex: 0,
        nativePinned: true,
        nativeStatus: "",
        isActiveDom: true
      }
    ], { partialScan: false });
    const officialOnly = engine.search("status:official");
    assert.equal(officialOnly.results.length, 1);
    assert.equal(officialOnly.results[0].convId, "conv_alpha_001");
    // Archived beta conversation turns remain searchable
    const archivedBeta = engine.search("Durable Objects");
    assert.equal(archivedBeta.results.length, 1);
    assert.equal(archivedBeta.results[0].convId, "conv_beta_002");

    // 7. Stats check
    const stats = engine.getStats();
    assert.equal(stats.conversationsCount, 2);
    assert.equal(stats.indexedConversationsCount, 2);
    assert.equal(stats.turnsCount, 3);
    assert.ok(stats.dbSizeBytes > 0);
  } finally {
    engine.close();
  }
});

test("GeminiSqliteEngine exports valid .sqlite3 binary and imports/merges into a fresh database", async () => {
  const src = await createTestEngine();
  const dst = await createTestEngine();
  try {
    src.upsertSidebarSnapshot([
      {
        id: "conv_export_123",
        url: appUrl("conv_export_123"),
        title: "エクスポート検証チャット",
        sidebarIndex: 0,
        nativePinned: false,
        nativeStatus: ""
      }
    ]);
    src.upsertConversationSnapshot({
      conversationId: "conv_export_123",
      title: "エクスポート検証チャット",
      turns: [
        { turnIndex: 0, role: "user", text: "SQLite バイナリのエクスポートとインポートが完全に動くことを確認したい。" },
        { turnIndex: 1, role: "model", text: "sqlite3_js_db_export と sqlite3_deserialize でラウンドトリップ可能です。", codeLangs: ["js"] }
      ],
      codeLangs: ["js"]
    });

    const bytes = src.exportBytes();
    assert.ok(bytes instanceof Uint8Array);
    assert.equal(Buffer.from(bytes.slice(0, 15)).toString("utf8"), "SQLite format 3");

    const imported = dst.importBytes(bytes);
    assert.equal(imported.importedConvs, 1);
    assert.equal(imported.importedTurns, 2);

    const searchAfterImport = dst.search("ラウンドトリップ");
    assert.equal(searchAfterImport.results.length, 1);
    assert.equal(searchAfterImport.results[0].convId, "conv_export_123");
  } finally {
    src.close();
    dst.close();
  }
});

test("extractBatchexecuteData passively extracts sidebar items and conversation turns from Gemini RPC envelope", () => {
  const sidebarPayload = JSON.stringify([
    [
      ["c_abcdef1234567890", "リアルタイム同期の設計議論", null, null, [1765400000, 0], true],
      ["c_1234567890abcdef", "バドミントンコート予約自動化", null, null, [1765300000, 0], false]
    ]
  ]);
  const turnsPayload = JSON.stringify([
    [
      [
        ["c_abcdef1234567890", "r_0011223344556677"],
        null,
        [[["公式サイドバーとのリアルタイム同期について教えて"]]],
        [[["rc_8899aabbccddeeff", ["OPFS と SQLite FTS5 を組み合わせると高速に検索できます。"]]]],
        [1765400123, 456000000]
      ]
    ]
  ]);
  const rawRpc = [
    ")]}'",
    "123",
    JSON.stringify([["wrb.fr", "MaZiqc", sidebarPayload, null, null, null, "generic"]]),
    "456",
    JSON.stringify([["wrb.fr", "hNvQHb", turnsPayload, null, null, null, "generic"]])
  ].join("\n");

  const extracted = extractBatchexecuteData(rawRpc);
  assert.equal(extracted.sidebarItems.length, 2);
  assert.equal(extracted.sidebarItems[0].id, "abcdef1234567890");
  assert.equal(extracted.sidebarItems[0].title, "リアルタイム同期の設計議論");
  assert.equal(extracted.sidebarItems[0].nativePinned, true);
  assert.equal(extracted.conversationTurns.length, 1);
  assert.equal(extracted.conversationTurns[0].conversationId, "abcdef1234567890");
  assert.equal(extracted.conversationTurns[0].turns.length, 2);
  assert.equal(extracted.conversationTurns[0].turns[0].role, "user");
  assert.equal(extracted.conversationTurns[0].turns[1].role, "model");
  assert.equal(extracted.conversationTurns[0].turns[0].timestampMs, 1765400123456);
  assert.equal(extracted.conversationTurns[0].turns[1].timestampMs, 1765400123456);
});

test("v4.11.0: parseSearchQuery supports is:archived, -is:archived, archived:true, archived:false", () => {
  assert.equal(parseSearchQuery("is:archived hermes").filters.archived, true);
  assert.equal(parseSearchQuery("archived:true").filters.archived, true);
  assert.equal(parseSearchQuery("-is:archived").filters.archived, false);
  assert.equal(parseSearchQuery("archived:false").filters.archived, false);
});

test("v4.11.0: GeminiSqliteEngine handles markConversationsDeleted, restoreDeletedConversations, and archived taxonomy filter", async () => {
  const engine = await createTestEngine();
  try {
    engine.upsertSidebarSnapshot([
      { id: "c_live_01", url: appUrl("c_live_01"), title: "現役タスク Alpha", sidebarIndex: 0, nativePinned: false, nativeStatus: "" },
      { id: "c_arch_02", url: appUrl("c_arch_02"), title: "完了アーカイブ Beta", sidebarIndex: 1, nativePinned: false, nativeStatus: "" },
      { id: "c_del_03", url: appUrl("c_del_03"), title: "削除対象タスク Gamma", sidebarIndex: 2, nativePinned: false, nativeStatus: "" }
    ]);
    engine.upsertConversationSnapshot({
      conversationId: "c_del_03",
      title: "削除対象タスク Gamma",
      turns: [{ turnIndex: 0, role: "user", text: "この会話は削除後に検索から消えるべきユニーク文字列 ZZZDEL999" }]
    });
    engine.upsertTaxonomy("c_arch_02", {
      pinned: false,
      archived: true,
      archivedAt: 1765500000000,
      archivedTitle: "完了アーカイブ Beta",
      archivedUrl: appUrl("c_arch_02"),
      category: "dev",
      tags: ["done"]
    });

    // Archive operator filters work
    const onlyArch = engine.search("is:archived");
    assert.equal(onlyArch.results.length, 1);
    assert.equal(onlyArch.results[0].convId, "c_arch_02");

    const nonArch = engine.search("-is:archived");
    assert.equal(nonArch.results.some((r) => r.convId === "c_arch_02"), false);
    assert.equal(nonArch.results.some((r) => r.convId === "c_live_01"), true);

    // Before delete, Gamma is searchable via FTS5
    assert.equal(engine.search("ZZZDEL999").results.length, 1);

    // Mark deleted: FTS5 purged, excluded from stats & summaries, and blocked from passive sidebar resurrection
    const delRes = engine.markConversationsDeleted(["c_del_03"], 1765500100000);
    assert.equal(delRes.deleted, 1);
    assert.equal(engine.search("ZZZDEL999").results.length, 0);
    assert.equal(engine.search("Gamma").results.length, 0);
    assert.equal(engine.getStats().conversationsCount, 2);

    // Passive partial scan must not resurrect a deleted tombstone
    engine.upsertSidebarSnapshot([
      { id: "c_del_03", url: appUrl("c_del_03"), title: "削除対象タスク Gamma", sidebarIndex: 0 }
    ], { partialScan: true });
    assert.equal(engine.search("Gamma").results.length, 0);

    // Explicit Undo / restore brings conversation & FTS5 hits back
    const restRes = engine.restoreDeletedConversations(["c_del_03"]);
    assert.equal(restRes.restored, 1);
    assert.equal(engine.search("ZZZDEL999").results.length, 1);
  } finally {
    engine.close();
  }
});

test("v4.16.0: GeminiSqliteEngine rejects 'Google Gemini' placeholder titles and self-heals existing rows without deleting turns", async () => {
  const engine = await createTestEngine();

  // Seed a real conversation with a turn
  engine.upsertSidebarSnapshot([
    { id: "conv_heal_1", url: "https://gemini.google.com/app/conv_heal_1", title: "本来の会話タイトル", sidebarIndex: 0 }
  ]);
  engine.upsertConversationSnapshot({
    conversationId: "conv_heal_1",
    url: "https://gemini.google.com/app/conv_heal_1",
    title: "Google Gemini",
    turns: [{ turnIndex: 0, role: "user", text: "重要な既存会話ログ" }],
    turnCount: 1,
    charCount: 9
  });

  // Placeholder snapshot title must NOT overwrite the real title
  let summary = engine.getConversationSummaryMap();
  assert.equal(summary.conv_heal_1.title, "本来の会話タイトル");
  assert.equal(summary.conv_heal_1.turnCount, 1);

  // Simulate legacy corrupted row in SQLite ("Google Gemini") with existing turns
  engine.db.exec({
    sql: "INSERT INTO conversations(id, url, title, turn_count, char_count, first_seen_at, last_synced_at) VALUES (?, ?, ?, 2, 120, 1700000000000, 1700000000000)",
    bind: ["conv_legacy_gg", "https://gemini.google.com/app/conv_legacy_gg", "Google Gemini"]
  });
  engine.initSchema();
  summary = engine.getConversationSummaryMap();
  assert.equal(summary.conv_legacy_gg.title, "");
  assert.equal(summary.conv_legacy_gg.turnCount, 2);

  // Subsequent sidebar sync restores the real title while preserving turn_count
  engine.upsertSidebarSnapshot([
    { id: "conv_legacy_gg", url: "https://gemini.google.com/app/conv_legacy_gg", title: "復元された実タイトル", sidebarIndex: 1 }
  ], { partialScan: true });
  summary = engine.getConversationSummaryMap();
  assert.equal(summary.conv_legacy_gg.title, "復元された実タイトル");
  assert.equal(summary.conv_legacy_gg.turnCount, 2);
});

test("v4.17.0: GeminiSqliteEngine tightens first_seen_at when earlier server start timestamps arrive", async () => {
  const engine = await createTestEngine();
  const crawlNow = 1765800000000;
  const trueServerStart = 1715000000000;

  engine.upsertSidebarSnapshot([
    { id: "conv_ts_1", url: "https://gemini.google.com/app/conv_ts_1", title: "過去の作成会話", sidebarIndex: 0 }
  ], { observedAt: crawlNow });

  assert.equal(engine.getConversationSummaryMap().conv_ts_1.firstSeenAt, crawlNow);

  // Deep snapshot or RPC arrives with true earlier server creation timestamp
  engine.upsertConversationSnapshot({
    conversationId: "conv_ts_1",
    startedAt: trueServerStart,
    turns: [{ turnIndex: 0, role: "user", text: "過去の質問内容" }],
    turnCount: 1,
    charCount: 7,
    updatedAt: crawlNow + 5000
  });

  assert.equal(engine.getConversationSummaryMap().conv_ts_1.firstSeenAt, trueServerStart);

  // Batch tighten helper never moves first_seen_at forward, only earlier
  engine.tightenConversationStartTimes({ conv_ts_1: crawlNow + 99999 });
  assert.equal(engine.getConversationSummaryMap().conv_ts_1.firstSeenAt, trueServerStart);

  engine.tightenConversationStartTimes({ conv_ts_1: trueServerStart - 86400000 });
  assert.equal(engine.getConversationSummaryMap().conv_ts_1.firstSeenAt, trueServerStart - 86400000);
});
