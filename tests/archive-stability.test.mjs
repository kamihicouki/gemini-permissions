import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function createFakeStorage(initial = {}) {
  const store = structuredClone(initial);
  const listeners = new Set();
  return {
    store,
    api: {
      async get(keys) {
        if (keys === null || keys === undefined) return structuredClone(store);
        if (typeof keys === "string") {
          return keys in store ? { [keys]: structuredClone(store[keys]) } : {};
        }
        if (Array.isArray(keys)) {
          const out = {};
          for (const k of keys) {
            if (k in store) out[k] = structuredClone(store[k]);
          }
          return out;
        }
        const out = {};
        for (const [k, def] of Object.entries(keys)) {
          out[k] = k in store ? structuredClone(store[k]) : structuredClone(def);
        }
        return out;
      },
      async set(patch) {
        const changes = {};
        for (const [k, v] of Object.entries(patch || {})) {
          changes[k] = { oldValue: structuredClone(store[k]), newValue: structuredClone(v) };
          store[k] = structuredClone(v);
        }
        for (const fn of listeners) {
          try { fn(changes, "local"); } catch {}
        }
      },
      async remove(keys) {
        const arr = Array.isArray(keys) ? keys : [keys];
        const changes = {};
        for (const k of arr) {
          if (k in store) {
            changes[k] = { oldValue: structuredClone(store[k]), newValue: undefined };
            delete store[k];
          }
        }
        for (const fn of listeners) {
          try { fn(changes, "local"); } catch {}
        }
      },
      onChanged: {
        addListener(fn) { listeners.add(fn); },
        removeListener(fn) { listeners.delete(fn); }
      }
    },
    listeners
  };
}

function createBackgroundHarness(initialStorage = {}, options = {}) {
  const storage = createFakeStorage(initialStorage);
  const sessionStore = {};
  const sentTabMessages = [];
  const runtimeListeners = [];
  const geminiTabs = options.tabs ?? [
    { id: 10, url: "https://gemini.google.com/app/aaaaaaaaaaaa", active: true, discarded: false },
    { id: 11, url: "https://gemini.google.com/app/bbbbbbbbbbbb", active: false, discarded: false }
  ];
  const eventStub = { addListener() {}, removeListener() {}, hasListener: () => false };

  const chrome = {
    runtime: {
      id: "ext-test-id",
      lastError: null,
      getManifest: () => ({ version: "4.21.1", permissions: [] }),
      getURL: (p) => `chrome-extension://ext-test-id/${p}`,
      onMessage: { addListener(fn) { runtimeListeners.push(fn); }, removeListener() {} },
      onInstalled: eventStub,
      onStartup: eventStub,
      onConnect: eventStub,
      sendMessage: async () => ({})
    },
    storage: {
      local: storage.api,
      session: {
        get: async (keys) => {
          if (typeof keys === "string") return keys in sessionStore ? { [keys]: sessionStore[keys] } : {};
          return { ...sessionStore };
        },
        set: async (patch) => { Object.assign(sessionStore, patch); },
        remove: async (keys) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) delete sessionStore[k];
        }
      },
      onChanged: {
        addListener(fn) { storage.listeners.add(fn); },
        removeListener(fn) { storage.listeners.delete(fn); }
      }
    },
    tabs: {
      query: async (q) => {
        if (q?.url && String(q.url).includes("gemini.google.com")) {
          return geminiTabs.map((t) => ({ ...t }));
        }
        if (q?.active && Number.isInteger(q?.windowId)) {
          return geminiTabs.filter((t) => t.active).map((t) => ({ ...t }));
        }
        return geminiTabs.map((t) => ({ ...t }));
      },
      sendMessage: async (tabId, msg) => {
        sentTabMessages.push({ tabId, msg });
        return { ok: true };
      },
      get: async (tabId) => geminiTabs.find((t) => t.id === tabId) || null,
      create: async () => ({ id: 99 }),
      update: async () => ({}),
      remove: async () => {},
      group: async () => 1,
      ungroup: async () => {},
      onActivated: eventStub,
      onUpdated: eventStub,
      onRemoved: eventStub,
      onCreated: eventStub
    },
    tabGroups: { query: async () => [], update: async () => ({}), onRemoved: eventStub, onUpdated: eventStub },
    windows: { getAll: async () => [{ id: 1, focused: true }], getCurrent: async () => ({ id: 1 }), onFocusChanged: eventStub },
    alarms: { create() {}, clear: async () => true, get: async () => null, getAll: async () => [], onAlarm: eventStub },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      executeScript: async () => []
    },
    sidePanel: { setPanelBehavior: async () => {}, setOptions: async () => {}, open: async () => {} },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {}, setTitle: async () => {}, onClicked: eventStub },
    contextMenus: { create() {}, removeAll: (cb) => cb?.(), update() {}, onClicked: eventStub },
    notifications: { create() {}, onClicked: eventStub },
    permissions: { contains: async () => false, onAdded: eventStub, onRemoved: eventStub },
    management: { getSelf: async () => ({ installType: "normal" }) },
    commands: { onCommand: eventStub }
  };

  let rawBg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  rawBg = rawBg.replace(/^import\s+[\s\S]*?\s+from\s+["'][^"']+["'];?\s*$/gm, "");
  const helperStubs = `
    const AgyControllerMod = {};
    const IdbStoreMod = {};
    const TextSearchMod = {};
    const ProjectUtilsMod = {
      reconcileTargetsWithProjectDefaultModes: () => ({ changed: false, newlyEnabledIds: [], disabledIds: [], targets: [] }),
      normalizeProjectColor: (c) => c || "blue"
    };
    const UsageMeterMod = {};
    const PatrolThrottleMod = {};
    const SmoothLoopMod = {};
  `;
  const testExports = `
    globalThis.__archiveTest = {
      enqueueTaskTaxonomyMutation,
      getTaskTaxonomy,
      normalizeTaskTaxonomyEntry,
      upsertSidebarCatalog,
      applyConversationLiveStatus,
      markConversationsDeleted,
      broadcastArchivedIdsToTabs,
      patrolRuntime,
      getStoredActiveScheduleConversationIds,
      getHotAutoApprovalConfig: () => hotAutoApprovalConfigCache,
      sendPanelMessage: (msg) => new Promise((resolve, reject) => {
        const sender = { id: "ext-test-id", url: "chrome-extension://ext-test-id/popup.html" };
        let settled = false;
        const respond = (val) => {
          if (settled) return;
          settled = true;
          if (val && val.ok === false && val.error) reject(new Error(val.error));
          else resolve(val);
        };
        for (const fn of __runtimeListeners) {
          const ret = fn({ source: "gemini-auto-approval-panel", ...msg }, sender, respond);
          if (ret === true) return;
        }
        if (!settled) resolve(undefined);
      })
    };
  `;

  const sandbox = {
    chrome,
    __runtimeListeners: runtimeListeners,
    URL,
    URLSearchParams,
    Date,
    Math,
    JSON,
    Array,
    Object,
    Map,
    Set,
    Promise,
    Error,
    RegExp,
    Number,
    String,
    Boolean,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    structuredClone,
    crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
    self: null,
    globalThis: null,
    indexedDB: { open: () => ({}) },
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) })
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(`${helperStubs}\n${rawBg}\n${testExports}`, sandbox, { filename: "background.js" });

  return { storage, sentTabMessages, api: sandbox.__archiveTest };
}

test("① 手動アーカイブした赤旗(attention)/runningタスクは30秒経過後のサイドバースキャンでも復活しない", async () => {
  const cidAtt = "1111222233334444";
  const cidRun = "5555666677778888";
  const cidSched = "9999aaaabbbbcccc";
  const t0 = Date.now() - 120_000;

  const h = createBackgroundHarness({
    autoApprovalConfig: {
      masterPaused: false,
      watchStrategy: "patrol",
      targets: [
        { id: cidAtt, url: `https://gemini.google.com/app/${cidAtt}`, title: "赤旗タスク", mode: "turbo", watching: true },
        { id: cidRun, url: `https://gemini.google.com/app/${cidRun}`, title: "実行中タスク", mode: "auto", watching: true }
      ]
    },
    geminiSidebarCatalog: {
      [cidAtt]: { id: cidAtt, url: `https://gemini.google.com/app/${cidAtt}`, title: "赤旗タスク", nativeStatus: "attention", inLatestScan: true, sidebarIndex: 0, seenAt: t0 },
      [cidRun]: { id: cidRun, url: `https://gemini.google.com/app/${cidRun}`, title: "実行中タスク", nativeStatus: "running", inLatestScan: true, sidebarIndex: 1, seenAt: t0 }
    },
    geminiTaskTaxonomy: {
      [cidSched]: {
        pinned: false,
        archived: true,
        archivedAt: t0,
        archivedTitle: "予約タスク",
        archivedUrl: `https://gemini.google.com/app/${cidSched}`,
        archivedNativeStatus: "",
        manualArchive: false,
        autoUnarchiveOnSchedule: true,
        category: "auto",
        tags: [],
        projectId: null
      }
    }
  });

  // 巡回キュー・hotUntil に載せてから手動アーカイブ
  h.api.patrolRuntime.hotUntilByConv[cidAtt] = Date.now() + 60_000;
  h.api.patrolRuntime.priorityQueue = [cidAtt, cidRun];

  await h.api.sendPanelMessage({ type: "set-conversation-archived", id: cidAtt, archived: true });
  await h.api.sendPanelMessage({ type: "set-conversation-archived", id: cidRun, archived: true });

  // 手動アーカイブ直後のメタデータ・watch停止・priorityQueue除外・全タブ通知を検証
  const taxAfterArchive = await h.api.getTaskTaxonomy();
  assert.equal(taxAfterArchive[cidAtt].archived, true);
  assert.equal(taxAfterArchive[cidAtt].manualArchive, true);
  assert.equal(taxAfterArchive[cidAtt].autoUnarchiveOnSchedule, false);
  assert.equal(taxAfterArchive[cidAtt].archivedNativeStatus, "attention");
  assert.equal(taxAfterArchive[cidRun].archivedNativeStatus, "running");
  assert.equal(h.api.patrolRuntime.hotUntilByConv[cidAtt], undefined);
  assert.ok(!h.api.patrolRuntime.priorityQueue.includes(cidAtt));
  assert.ok(!h.api.patrolRuntime.priorityQueue.includes(cidRun));

  const syncMsgs = h.sentTabMessages.filter((m) => m.msg?.type === "sync-archived-ids");
  assert.ok(syncMsgs.length >= 2, "全 Gemini タブへ sync-archived-ids をブロードキャストすること");
  assert.ok(syncMsgs.at(-1).msg.archivedIds.includes(cidAtt));
  assert.ok(syncMsgs.at(-1).msg.archivedIds.includes(cidRun));

  const cfgAfter = h.storage.store.autoApprovalConfig;
  assert.equal(cfgAfter.targets.find((t) => t.id === cidAtt).mode, "review");
  assert.equal(cfgAfter.targets.find((t) => t.id === cidAtt).watching, false);
  assert.equal(cfgAfter.targets.find((t) => t.id === cidRun).mode, "review");
  assert.equal(cfgAfter.targets.find((t) => t.id === cidRun).watching, false);

  // 60秒経過後 (RECENT_MANUAL_ARCHIVE_GRACE_MS=30s 超過) のサイドバースキャン
  const later = Date.now() + 60_000;
  await h.api.upsertSidebarCatalog([
    { id: cidAtt, url: `https://gemini.google.com/app/${cidAtt}`, title: "赤旗タスク", nativeStatus: "attention", inLiveDom: true, sidebarIndex: 0 },
    { id: cidRun, url: `https://gemini.google.com/app/${cidRun}`, title: "実行中タスク", nativeStatus: "running", inLiveDom: true, sidebarIndex: 1 },
    { id: cidSched, url: `https://gemini.google.com/app/${cidSched}`, title: "予約タスク", nativeStatus: "attention", inLiveDom: true, sidebarIndex: 2 }
  ], { observedAt: later, fromActiveTab: true });

  const taxAfterScan = await h.api.getTaskTaxonomy();
  assert.equal(taxAfterScan[cidAtt].archived, true, "手動アーカイブされた attention タスクが復活してはいけない");
  assert.equal(taxAfterScan[cidRun].archived, true, "手動アーカイブされた running タスクが復活してはいけない");
  assert.equal(taxAfterScan[cidSched].archived, false, "autoUnarchiveOnSchedule=true で '' -> 'attention' 遷移した予約タスクは復活すること");

  // applyConversationLiveStatus でもアーカイブ済みタスクは hot 化されない
  await h.api.applyConversationLiveStatus({ id: cidAtt, liveState: "pending", pendingCount: 1 });
  assert.equal(h.api.patrolRuntime.hotUntilByConv[cidAtt], undefined, "アーカイブ済み会話は markConversationHotForPatrol を呼ばないこと");
});

test("①b 実ストレージの非デフォルト有効スケジュール + manualArchive=false のみ自動復活対象", async () => {
  const cidDefault = "9da1dfa060ae83e1"; // DASHBOARD_DEFAULT_DATA のデフォルト ID
  const cidCustom = "fedcba9876543210";
  const t0 = Date.now() - 120_000;

  const h = createBackgroundHarness({
    geminiPermissionsDashboardV2: {
      lastSyncSource: "saved",
      data: {
        spark_snapshot: {
          schedules: [
            { id: "d1", status: "STATUS_ACTIVE", channel_conversation_id: `c_${cidDefault}` },
            { id: "u1", status: "STATUS_ACTIVE", channel_conversation_id: `c_${cidCustom}` }
          ]
        }
      }
    },
    geminiTaskTaxonomy: {
      [cidDefault]: { archived: true, archivedAt: t0, archivedNativeStatus: "", manualArchive: false, autoUnarchiveOnSchedule: false },
      [cidCustom]: { archived: true, archivedAt: t0, archivedNativeStatus: "", manualArchive: false, autoUnarchiveOnSchedule: false }
    }
  });

  await h.api.upsertSidebarCatalog([
    { id: cidDefault, url: `https://gemini.google.com/app/${cidDefault}`, title: "デフォルト", nativeStatus: "attention", inLiveDom: true },
    { id: cidCustom, url: `https://gemini.google.com/app/${cidCustom}`, title: "カスタム予約", nativeStatus: "running", inLiveDom: true }
  ], { observedAt: Date.now() + 60_000 });

  const tax = await h.api.getTaskTaxonomy();
  assert.equal(tax[cidDefault].archived, true, "デフォルトシードのスケジュール ID は自動復活しないこと");
  assert.equal(tax[cidCustom].archived, false, "非デフォルト有効スケジュールかつ manualArchive=false は遷移時に復活すること");
});

test("② enqueueTaskTaxonomyMutation により upsertSidebarCatalog / bulk-assign-projects / set-conversation-archived 競合でも archived:true が消えない", async () => {
  const cid = "aaaabbbbccccdddd";
  const h = createBackgroundHarness({
    geminiProjects: [{ id: "proj-1", name: "Project 1", color: "blue", order: 0 }],
    geminiTaskTaxonomy: {
      [cid]: { pinned: false, archived: false, archivedTitle: "会話", category: "auto", tags: [], projectId: null }
    },
    geminiSidebarCatalog: {
      [cid]: { id: cid, url: `https://gemini.google.com/app/${cid}`, title: "会話 aaaabbbb", nativeStatus: "", inLatestScan: true, sidebarIndex: 0, seenAt: Date.now() }
    }
  });

  // 同時に set-conversation-archived / upsertSidebarCatalog / bulk-assign-projects / update-task-taxonomy を発火
  await Promise.all([
    h.api.sendPanelMessage({ type: "set-conversation-archived", id: cid, archived: true, title: "正式タイトル" }),
    h.api.upsertSidebarCatalog([
      { id: cid, url: `https://gemini.google.com/app/${cid}`, title: "正式タイトル更新", nativeStatus: "attention", inLiveDom: true, sidebarIndex: 0 }
    ], { observedAt: Date.now() + 60_000 }),
    h.api.sendPanelMessage({ type: "bulk-assign-projects", assignments: [{ id: cid, projectId: "proj-1" }] }),
    h.api.sendPanelMessage({ type: "update-task-taxonomy", id: cid, patch: { tags: ["important"] } })
  ]);

  const tax = await h.api.getTaskTaxonomy();
  assert.equal(tax[cid].archived, true, "競合更新後も archived: true が保持されること");
  assert.equal(tax[cid].manualArchive, true, "競合更新後も manualArchive: true が保持されること");
  assert.equal(tax[cid].projectId, "proj-1", "bulk-assign-projects の変更も失われないこと");
  assert.deepEqual(tax[cid].tags, ["important"], "update-task-taxonomy の変更も失われないこと");

  // 外部（テスト等）による chrome.storage.local 直接更新とも 100% 互換
  await h.storage.api.set({
    geminiTaskTaxonomy: {
      ...h.storage.store.geminiTaskTaxonomy,
      extcid1234567890: { pinned: true, archived: true, archivedAt: 1000, manualArchive: true, autoUnarchiveOnSchedule: false, category: "auto", tags: [], projectId: null }
    }
  });
  await h.api.sendPanelMessage({ type: "update-task-taxonomy", id: cid, patch: { pinned: true } });
  const taxAfterExt = await h.api.getTaskTaxonomy();
  assert.equal(taxAfterExt.extcid1234567890.archived, true, "storage 直接更新の値が次回キュー実行で消されないこと");
  assert.equal(taxAfterExt[cid].pinned, true);
  assert.equal(taxAfterExt[cid].archived, true);
});

function createContentArchiveHarness(initialStorage = {}) {
  const storage = createFakeStorage(initialStorage);
  const styleMap = new Map();
  let runtimeMessageHandler = null;
  let storageChangedHandler = null;
  let mutationCallback = null;

  class FakeElement {
    constructor(tag, attrs = {}, parent = null) {
      this.tagName = tag.toUpperCase();
      this.attrs = new Map(Object.entries(attrs));
      this.children = [];
      this.parentElement = parent;
      this.isConnected = true;
      this.textContent = "";
      this.href = attrs.href || "";
      this.id = attrs.id || "";
    }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === "id") this.id = String(v); if (k === "href") this.href = String(v); }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(child) { child.parentElement = this; this.children.push(child); if (child.id) styleMap.set(child.id, child); return child; }
    matches(sel) {
      const parts = sel.split(",").map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p === "nav") return this.tagName === "NAV";
        if (p === "a[href*='/app/']") return this.tagName === "A" && (this.getAttribute("href") || "").includes("/app/");
        if (p === "a[href*='/gem/']") return this.tagName === "A" && (this.getAttribute("href") || "").includes("/gem/");
        if (p === "[data-test-id='conversation']") return this.getAttribute("data-test-id") === "conversation";
        if (p === "[data-conversation-id]") return this.hasAttribute("data-conversation-id");
        if (p === "[data-conv-id]") return this.hasAttribute("data-conv-id");
        if (p === "[data-gemini-gravity-archived=\"true\"]") return this.getAttribute("data-gemini-gravity-archived") === "true";
        if (p === "side-navigation-v2") return this.tagName === "SIDE-NAVIGATION-V2";
        if (p === "conversations-list") return this.tagName === "CONVERSATIONS-LIST";
        return this.tagName.toLowerCase() === p.toLowerCase();
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const nav = new FakeElement("nav", {});
  const rowAnchor = new FakeElement("div", { "data-gemini-gravity-archived": "true", "data-gemini-gravity-archived-id": "aaaa1111bbbb2222" });
  const linkAnchor = new FakeElement("a", { href: "https://gemini.google.com/app/aaaa1111bbbb2222" });
  rowAnchor.appendChild(linkAnchor);
  nav.appendChild(rowAnchor);

  const rowNonAnchor = new FakeElement("div", { class: "conv-row" });
  const nonAnchorItem = new FakeElement("div", { "data-test-id": "conversation", jslog: "12345;c_cccc3333dddd4444;foo" });
  rowNonAnchor.appendChild(nonAnchorItem);
  nav.appendChild(rowNonAnchor);

  const head = new FakeElement("head", {});
  const doc = {
    head,
    body: nav,
    documentElement: nav,
    visibilityState: "visible",
    getElementById: (id) => styleMap.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    querySelector: () => nav,
    querySelectorAll: () => [nav],
    addEventListener() {},
    removeEventListener() {}
  };

  let rawContent = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const startIdx = rawContent.indexOf("// v4.18.0: Official Sidebar Archive Hiding");
  const endIdx = rawContent.indexOf("function detectSidebarNativePin(", startIdx);
  const archiveBlock = rawContent.slice(startIdx, endIdx);

  const sandbox = {
    document: doc,
    location: { origin: "https://gemini.google.com", pathname: "/app/aaaa1111bbbb2222", href: "https://gemini.google.com/app/aaaa1111bbbb2222" },
    Element: FakeElement,
    URL,
    Set,
    Map,
    Array,
    Object,
    String,
    RegExp,
    Promise,
    console,
    sidebarNavSelector: "nav",
    sidebarConvLinkSelector: "a[href*='/app/'], a[href*='/gem/']",
    sidebarConvItemSelector: "a[href*='/app/'], a[href*='/gem/'], [data-test-id='conversation'], [data-conversation-id], [data-conv-id]",
    extractConversationId: (val) => {
      const m = String(val || "").match(/\/(?:app|gem\/[^/]+)\/([A-Za-z0-9_-]+)/);
      return m ? m[1] : (/^[A-Za-z0-9_-]{4,128}$/.test(String(val || "")) ? String(val) : "");
    },
    resolveSidebarNavRoot: () => nav,
    scanAndReportSidebarConversations: () => {},
    chrome: {
      storage: {
        local: storage.api,
        onChanged: {
          addListener(fn) { storageChangedHandler = fn; storage.listeners.add(fn); },
          removeListener(fn) { storage.listeners.delete(fn); }
        }
      },
      runtime: {
        id: "ext-test-id",
        onMessage: { addListener(fn) { runtimeMessageHandler = fn; } }
      }
    },
    MutationObserver: class {
      constructor(cb) { mutationCallback = cb; }
      observe() {}
      disconnect() {}
    }
  };
  // extractConversationIdFromSidebarNode / getSidebarRowContainer を本体から切り出して使用
  const helperStart = rawContent.indexOf("function extractConversationIdFromSidebarNode(");
  const helperEnd = rawContent.indexOf("// v4.18.0: Official Sidebar Archive Hiding", helperStart);
  const helperBlock = rawContent.slice(helperStart, helperEnd);

  vm.runInNewContext(
    `${helperBlock}\n${archiveBlock}\nglobalThis.__ct = { archivedConvIds, applyOfficialSidebarArchiveVisibility, rebuildArchivedConvIds, loadArchivedConvIdsFromStorage, onStorageChangedForArchive, normalizeArchiveConvId, getArchivedIdsLoaded: () => archivedIdsLoaded };`,
    sandbox
  );

  return { nav, rowAnchor, linkAnchor, rowNonAnchor, nonAnchorItem, styleMap, storage, ct: sandbox.__ct, getMut: () => mutationCallback };
}

test("③ content.js: 初回ロード前は既存属性を剥がさず、非<a>行・動的CSS厳密セレクタ・アンアーカイブ解除が機能する", async () => {
  const h = createContentArchiveHarness({
    geminiTaskTaxonomy: {
      "c_AAAA1111BBBB2222": { archived: true },
      "cccc3333dddd4444": { archived: true },
      "bad]id{display:block}/*": { archived: true }
    }
  });

  // 1) 初回ロード完了前に applyOfficialSidebarArchiveVisibility を呼んでも既存の data-gemini-gravity-archived="true" は剥がされない
  assert.equal(h.ct.getArchivedIdsLoaded(), false);
  h.ct.applyOfficialSidebarArchiveVisibility();
  assert.equal(h.rowAnchor.getAttribute("data-gemini-gravity-archived"), "true", "ロード完了前に既存非表示属性を剥がしてはならない");

  // 2) ロード完了後、c_ プレフィックス・大文字混在 ID も正規化され、非<a>行([data-test-id='conversation'][jslog*='c_'])も非表示
  await h.ct.loadArchivedConvIdsFromStorage();
  assert.equal(h.ct.getArchivedIdsLoaded(), true);
  assert.equal(h.rowAnchor.getAttribute("data-gemini-gravity-archived"), "true");
  assert.equal(h.rowNonAnchor.getAttribute("data-gemini-gravity-archived"), "true", "非<a>行も非表示化されること");

  // 3) 動的 <style id="gemini-gravity-archived-id-rules"> は厳密セレクタのみで CSS インジェクションを除外
  const dynStyle = h.styleMap.get("gemini-gravity-archived-id-rules");
  assert.ok(dynStyle, "動的 style 要素が生成されること");
  assert.ok(dynStyle.textContent.includes('a[href$="/app/aaaa1111bbbb2222"]'));
  assert.ok(dynStyle.textContent.includes('a[href*="/app/aaaa1111bbbb2222?"]'));
  assert.ok(dynStyle.textContent.includes('a[href$="/gem/cccc3333dddd4444"]'));
  assert.ok(dynStyle.textContent.includes('[data-conversation-id="c_cccc3333dddd4444"]'));
  assert.ok(!dynStyle.textContent.includes("bad]id"), "危険なID文字は動的CSSに含めないこと");

  // 4) アンアーカイブ時に動的CSS・属性の両方が解除される
  h.ct.rebuildArchivedConvIds({ "aaaa1111bbbb2222": { archived: false }, "cccc3333dddd4444": { archived: false } }, {});
  assert.equal(h.rowAnchor.hasAttribute("data-gemini-gravity-archived"), false, "アンアーカイブで属性解除されること");
  assert.equal(h.rowNonAnchor.hasAttribute("data-gemini-gravity-archived"), false, "非<a>行もアンアーカイブで属性解除されること");
  assert.equal(dynStyle.textContent, "", "アンアーカイブで動的CSSルールが空に解除されること");
});

test("④ popup.js: pendingArchiveOps で連続アーカイブ・Undo反転時に巻き戻らず seq 一致時のみ削除される", async () => {
  const popupSrc = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const startMerged = popupSrc.indexOf("const PENDING_ARCHIVE_TTL_MS =");
  const endMerged = popupSrc.indexOf("function getScopedConversationsForPayload(", startMerged);
  const mergedBlock = popupSrc.slice(startMerged, endMerged);

  const startCommit = popupSrc.indexOf("async function commitConversationArchive(");
  const endCommit = popupSrc.indexOf("async function removeConversationFromList(", startCommit);
  const commitBlock = popupSrc.slice(startCommit, endCommit);

  const resolvers = [];
  const rendered = [];
  const sandbox = {
    Map, Set, Array, Object, Date, Number, String, Boolean, Promise,
    uiState: { lastPayload: { config: { targets: [] }, sidebarCatalog: [{ id: "conv1234", title: "テスト会話", url: "https://gemini.google.com/app/conv1234", inLatestScan: true }], taskTaxonomy: {} } },
    projectUiState: { selectedDetailConvId: "" },
    sqliteUiState: { summaries: {} },
    hideRichTooltip: () => {},
    pickBestConversationTitle: (_id, ...c) => c.find(Boolean) || "会話",
    inferAutoCategory: () => "general",
    inferAutoTags: () => [],
    extractResourcesFromHistoryAndTitle: () => ({ repos: [], drives: [], hosts: [] }),
    mergeConversationResourcesForUi: (a) => a || { repos: [], drives: [], hosts: [] },
    truncateForFeedback: (s) => s,
    showUndoableFeedback: () => {},
    renderAutoApproval: (payload) => {
      const merged = sandbox.__pop.buildMergedConversations(payload);
      rendered.push(merged.find((c) => c.id === "conv1234")?.archived);
    },
    autoApprovalAction: (_type, body) => new Promise((resolve) => {
      resolvers.push({ archived: body.archived, resolve });
    })
  };

  vm.runInNewContext(
    `${mergedBlock}\n${commitBlock}\nglobalThis.__pop = { pendingArchiveOps, buildMergedConversations, commitConversationArchive, toggleConversationArchive };`,
    sandbox
  );

  const conv = { id: "conv1234", title: "テスト会話", url: "https://gemini.google.com/app/conv1234" };
  // 1) アーカイブ開始 -> 即座に archived: true で楽観描画
  const p1 = sandbox.__pop.commitConversationArchive(conv, true);
  assert.equal(rendered.at(-1), true, "開始直後に楽観 archived: true 描画");

  // 2) p1 完了前に Undo（archived: false）を発火 -> seq が進み archived: false に反転
  const p2 = sandbox.__pop.commitConversationArchive(conv, false);
  assert.equal(rendered.at(-1), false, "Undo 発火直後に archived: false へ反転");

  // 3) 古い p1 の RPC レスポンス（まだ archived: true）が先に返っても pendingArchiveOps を消さず false を維持
  resolvers[0].resolve({
    config: { targets: [] },
    sidebarCatalog: [{ id: "conv1234", title: "テスト会話", url: "https://gemini.google.com/app/conv1234", inLatestScan: true }],
    taskTaxonomy: { conv1234: { archived: true, archivedAt: Date.now() } }
  });
  await p1;
  assert.equal(sandbox.__pop.pendingArchiveOps.has("conv1234"), true, "seq 不一致の古い完了で後続 pending を削除してはならない");
  assert.equal(rendered.at(-1), false, "古いレスポンスで archived: true に巻き戻らないこと");

  // 4) 新しい p2 が完了したら pendingArchiveOps が解放され、最終状態 false になる
  resolvers[1].resolve({
    config: { targets: [] },
    sidebarCatalog: [{ id: "conv1234", title: "テスト会話", url: "https://gemini.google.com/app/conv1234", inLatestScan: true }],
    taskTaxonomy: { conv1234: { archived: false, archivedAt: null } }
  });
  await p2;
  assert.equal(sandbox.__pop.pendingArchiveOps.has("conv1234"), false, "最新 seq 完了後に pendingArchiveOps が削除されること");
  assert.equal(rendered.at(-1), false);
});
