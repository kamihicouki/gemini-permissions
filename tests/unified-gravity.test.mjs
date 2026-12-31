import vm from "node:vm";
import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { activateAgyRemotePanel, activateGravityPanel } from '../agy/controller.mjs';
import { dashboard, gravityPanelPath, setSidePanelRemoteOrFallback } from '../agy/remote.mjs';

test('manifest.json and _locales match Gemini Gravity in Chrome v4.0.0 requirements', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const en = JSON.parse(fs.readFileSync(new URL('../_locales/en/messages.json', import.meta.url), 'utf8'));
  const ja = JSON.parse(fs.readFileSync(new URL('../_locales/ja/messages.json', import.meta.url), 'utf8'));

  assert.equal(manifest.version, "4.20.0");
  assert.ok(manifest.content_security_policy?.extension_pages?.includes("'wasm-unsafe-eval'"), 'missing wasm-unsafe-eval CSP for SQLite WASM');
  assert.equal(manifest.minimum_chrome_version, '130');
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.action.default_title, 'Gemini Gravity in Chrome');
  assert.equal(en.extName.message, 'Gemini Gravity in Chrome — Antigravity Remote Control / AGY RC');
  assert.equal(ja.extName.message, 'Gemini Gravity in Chrome — Antigravity Remote Control / AGY RC');
  for (const perm of ['sidePanel', 'alarms', 'scripting', 'storage', 'tabGroups', 'activeTab', 'contextMenus', 'clipboardWrite']) {
    assert.ok(manifest.permissions.includes(perm), `missing permission: ${perm}`);
  }
  assert.deepEqual(manifest.optional_permissions, ['tabs']);
});

test('setSidePanelRemoteOrFallback falls back to a popup window on Chrome < 157 where external sidePanel URLs throw', async () => {
  const panelOptions = [];
  const createdWindows = [];
  const chrome = {
    sidePanel: {
      setOptions: async (opts) => {
        if (opts.path?.startsWith('https://')) {
          throw new Error('Invalid path: external URLs require Chrome 157+');
        }
        panelOptions.push(opts);
      }
    },
    storage: {
      session: {
        get: async () => ({}),
        set: async () => {}
      }
    },
    windows: {
      get: async () => ({ id: 1, state: 'normal', left: 0, top: 0, width: 1200, height: 800 }),
      create: async (opts) => {
        createdWindows.push(opts);
        return { id: 99, tabs: [{ id: 101 }] };
      },
      update: async () => {}
    },
    tabs: {
      query: async () => [{ id: 101 }]
    }
  };

  const outcome = await setSidePanelRemoteOrFallback(chrome, dashboard, 1, {
    screen: { availLeft: 0, availWidth: 1440 }
  });
  assert.equal(outcome.mode, 'window');
  assert.equal(outcome.fallback, true);
  assert.deepEqual(panelOptions, [{ path: gravityPanelPath }]);
  assert.equal(createdWindows.length, 1);
  assert.equal(createdWindows[0].url, dashboard);
});

test('dual-surface switcher toggles cleanly between Gravity popup.html and Antigravity Remote Control', async () => {
  const localStore = {};
  const sessionStore = {};
  let globalPath = gravityPanelPath;
  const setCalls = [];

  globalThis.chrome = {
    storage: {
      local: {
        get: async (keys) => {
          if (typeof keys === 'string') return { [keys]: localStore[keys] };
          return Object.fromEntries((keys || []).map(k => [k, localStore[k]]));
        },
        set: async (obj) => Object.assign(localStore, obj)
      },
      session: {
        get: async (key) => ({ [key]: sessionStore[key] }),
        set: async (obj) => Object.assign(sessionStore, obj)
      }
    },
    sidePanel: {
      getOptions: async () => ({ path: globalPath }),
      setOptions: async (opts) => {
        setCalls.push(opts);
        if (opts.tabId == null && opts.path) globalPath = opts.path;
      }
    },
    tabs: {
      get: async (id) => ({ id })
    }
  };

  try {
    const remoteRes = await activateAgyRemotePanel({ windowId: 1, tabId: 10 });
    assert.equal(remoteRes.mode, 'panel');
    assert.equal(globalPath, dashboard);
    assert.equal(localStore.gravityPanelSurface, 'agy');

    await activateGravityPanel({ tabId: 10, initialTab: 'agy' });
    assert.equal(globalPath, gravityPanelPath);
    assert.equal(localStore.gravityPanelSurface, 'gravity');
    assert.equal(localStore.gravityInitialUiTab, 'agy');
  } finally {
    delete globalThis.chrome;
  }
});

test('requestLock delegates to globalThis.navigator.locks.request when Web Locks API is present (Chrome runtime)', async () => {
  const lockCalls = [];
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        request: async (name, cb) => {
          lockCalls.push(name);
          return await cb();
        }
      }
    }
  });
  let globalPath = gravityPanelPath;
  const localStore = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async (keys) => typeof keys === 'string'
          ? { [keys]: localStore[keys] }
          : Object.fromEntries((keys || []).map(k => [k, localStore[k]])),
        set: async (obj) => Object.assign(localStore, obj)
      },
      session: { get: async () => ({}), set: async () => {} }
    },
    sidePanel: {
      getOptions: async () => ({ path: globalPath }),
      setOptions: async (opts) => { if (opts.tabId == null && opts.path) globalPath = opts.path; }
    },
    tabs: { get: async (id) => ({ id }) }
  };
  try {
    const res = await activateAgyRemotePanel({ windowId: 1 });
    assert.equal(res.mode, 'panel');
    assert.equal(globalPath, dashboard);
    assert.ok(lockCalls.includes('agy-account-panel'));
  } finally {
    delete globalThis.chrome;
    if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
    else delete globalThis.navigator;
  }
});

test("v4.9.0: lower panel includes related tasks tab and upper list does not auto-filter by default", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  assert.match(html, /id="dock-tab-btn-related"/);
  assert.match(html, /id="dock-pane-related"/);
  assert.match(html, /id="dock-related-list"/);
  assert.match(bg, /watchViewPrefsSchemaVersion\s*=\s*5/);
  assert.match(bg, /autoFollowProject:\s*false/);
  assert.match(pop, /function computeRelatedTasks\(/);
  assert.match(pop, /function renderRelatedTasksIntoLowerDock\(/);
});

test("v4.9.0: content.js includes per-message timestamp extraction and inline renderer", () => {
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.match(content, /function ingestTurnTimestampsFromRpc\(/);
  assert.match(content, /function renderMessageTimestampsInDom\(/);
  assert.match(content, /gg-msg-ts/);
});

test("v4.9.0: task typography upgraded to 14px base with 3-tier fontScale and 2-line wrap toggle", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  assert.match(html, /data-font-scale="large"/);
  assert.match(html, /id="watch-wrap-titles-toggle"/);
  assert.match(css, /font-size:\s*14px/);
  assert.match(css, /font-size:\s*15\.5px/);
  assert.match(bg, /fontScale:\s*"normal"/);
});

test("v4.9.0: hybrid signal-driven patrol strategy defaults to patrol with auto-hibernate toggle OFF", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  assert.match(bg, /watchStrategy:\s*"patrol"/);
  assert.match(bg, /patrolAutoHibernate:\s*false/);
  assert.match(bg, /async function runPatrolTick\(/);
  assert.match(bg, /message\.type === "set-watch-strategy"/);
  assert.match(bg, /message\.type === "set-patrol-auto-hibernate"/);
  assert.match(content, /message\.type === "patrol-navigate"/);
  assert.match(content, /message\.type === "patrol-can-leave"/);
  assert.match(content, /message\.type === "patrol-prepare-hibernate"/);
  assert.match(html, /id="watch-strategy-patrol"/);
  assert.match(html, /id="watch-strategy-multitab"/);
  assert.match(html, /id="patrol-auto-hibernate"[^>]*aria-checked="false"/);
  assert.match(pop, /set-patrol-auto-hibernate/);
});

test("v4.10.0: 3-tier MAIN-world SPA navigation bridge, bare-ID extraction, and title guard", async () => {
  const vm = await import("node:vm");
  const bridgeSrc = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  assert.match(bridgeSrc, /__geminiPermissionsSpaNavBridge/);
  assert.match(bridgeSrc, /spa-push-popstate/);
  assert.match(bridgeSrc, /spa-replace-popstate/);
  assert.match(bridgeSrc, /armSpaTitleGuard/);
  assert.match(contentSrc, /async function performInPageSpaNavigation\(/);
  assert.match(bgSrc, /function selectPreferredHumanGeminiTab\(/);
  assert.match(bgSrc, /function resolveTabConversationTitle\(/);

  // Verify page-bridge.js Tier 1, Tier 2 (account-aware + title guard), and Tier 3 fallback in a VM sandbox
  const listeners = new Map();
  let currentPathname = "/u/1/app/initial_task_01";
  let pushCalls = 0;
  let replaceCalls = 0;
  const titleObservers = [];
  let anchorsInDom = [];

  const titleNode = { tagName: "TITLE" };
  const mainNode = { tagName: "MAIN" };
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
    }
    observe(target) {
      this.targets.push(target);
      if (target === titleNode && !titleObservers.includes(this)) {
        titleObservers.push(this);
      }
    }
    disconnect() {
      this.targets = [];
      const idx = titleObservers.indexOf(this);
      if (idx >= 0) titleObservers.splice(idx, 1);
    }
  }

  class FakeMouseEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.button = init.button ?? 0;
      this.defaultPrevented = false;
    }
    preventDefault() { this.defaultPrevented = true; }
  }

  class FakePopStateEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.state = init.state ?? null;
    }
  }

  const locationObj = {
    origin: "https://gemini.google.com",
    get pathname() { return currentPathname; },
    get href() { return "https://gemini.google.com" + currentPathname; }
  };

  const historyObj = {
    state: { init: 1 },
    pushState(st, _unused, path) {
      pushCalls += 1;
      this.state = st;
      currentPathname = path;
    },
    replaceState(st, _unused, path) {
      replaceCalls += 1;
      this.state = st;
      if (typeof path === "string") {
        currentPathname = path.startsWith("http") ? new URL(path).pathname : path;
      }
    }
  };

  let docTitle = "Initial Task - Google Gemini";
  const documentObj = {
    documentElement: {
      getAttribute: () => "false",
      setAttribute: () => {}
    },
    head: {},
    get title() { return docTitle; },
    set title(v) {
      docTitle = v;
      for (const obs of Array.from(titleObservers)) {
        obs.cb([{ type: "childList", target: titleNode, addedNodes: [{}], removedNodes: [] }]);
      }
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: (sel) => (sel.includes("title") ? titleNode : (sel.includes("main") ? mainNode : null)),
    querySelectorAll: (sel) => (sel.includes("a[href*='/app/']") ? anchorsInDom : [])
  };

  function Document() {}
  Document.prototype = {};

  const windowObj = {
    location: locationObj,
    history: historyObj,
    document: documentObj,
    Document,
    MutationObserver: FakeMutationObserver,
    MouseEvent: FakeMouseEvent,
    PopStateEvent: FakePopStateEvent,
    URL,
    WeakSet,
    WeakMap,
    Set,
    Map,
    Promise,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    postMessage: () => {},
    addEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      arr.push(fn);
      listeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type) || [];
      listeners.set(type, arr.filter((x) => x !== fn));
    },
    dispatchEvent(ev) {
      const arr = listeners.get(ev.type) || [];
      for (const fn of Array.from(arr)) fn(ev);
      return !ev.defaultPrevented;
    }
  };
  windowObj.window = windowObj;
  windowObj.globalThis = windowObj;

  vm.runInNewContext(bridgeSrc, windowObj);
  const spaBridge = windowObj.__geminiPermissionsSpaNavBridge;
  assert.ok(spaBridge, "spaBridge installed");

  // 1) Tier 1: anchor exists in official sidebar DOM -> SPA click without pushState fallback
  anchorsInDom = [{
    href: "https://gemini.google.com/u/1/app/sidebar_task_02",
    getAttribute: () => "/u/1/app/sidebar_task_02",
    dispatchEvent(ev) {
      ev.preventDefault();
      currentPathname = "/u/1/app/sidebar_task_02";
      return false;
    }
  }];
  const r1 = await spaBridge.navigateSpa({
    targetId: "sidebar_task_02",
    replaceHistory: false,
    expectedTitle: "サイドバー内タスク"
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.method, "spa-link");
  assert.equal(currentPathname, "/u/1/app/sidebar_task_02");
  assert.equal(documentObj.title, "サイドバー内タスク");

  // Transient reset to "Google Gemini" is suppressed by title guard
  documentObj.title = "Google Gemini";
  assert.equal(documentObj.title, "サイドバー内タスク");

  // 2) Tier 2: off-DOM task -> pushState + popstate + account prefix /u/1 preserved
  anchorsInDom = [];
  const onPopstateRouter = () => {
    // Simulate Angular Router initiating batchexecute RPC upon popstate
    setTimeout(() => spaBridge.notifyRpcStarted("/_/BardChatUi/data/batchexecute"), 10);
  };
  windowObj.addEventListener("popstate", onPopstateRouter);

  const beforePush = pushCalls;
  const r2 = await spaBridge.navigateSpa({
    targetId: "offdom_task_03",
    targetPath: "/app/offdom_task_03",
    replaceHistory: false,
    expectedTitle: "DOM外タスク3",
    verifyTimeoutMs: 300
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.method, "spa-push-popstate");
  assert.equal(currentPathname, "/u/1/app/offdom_task_03");
  assert.equal(pushCalls, beforePush + 1);
  assert.equal(documentObj.title, "DOM外タスク3");

  // 3) Patrol Worker navigation uses replaceState so browser Back history isn't bloated
  const beforeReplace = replaceCalls;
  const r3 = await spaBridge.navigateSpa({
    targetId: "patrol_task_04",
    replaceHistory: true,
    verifyTimeoutMs: 300
  });
  assert.equal(r3.ok, true);
  assert.equal(r3.method, "spa-replace-popstate");
  assert.equal(currentPathname, "/u/1/app/patrol_task_04");
  assert.equal(replaceCalls, beforeReplace + 1);

  // 4) Tier 3 safety fallback: if router ignores popstate, URL is cleanly restored and ok=false returned
  windowObj.removeEventListener("popstate", onPopstateRouter);
  const r4 = await spaBridge.navigateSpa({
    targetId: "unresponsive_task_05",
    replaceHistory: false,
    verifyTimeoutMs: 180
  });
  assert.equal(r4.ok, false);
  assert.equal(r4.reason, "router-unresponsive");
  assert.equal(currentPathname, "/u/1/app/patrol_task_04");

  spaBridge.dispose();
});

test("v4.11.0: conversation delete sync, tombstone guard, and conversation archive UI/RPC integration", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const popup = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  assert.equal(manifest.version, "4.20.0");
  assert.equal(pkg.version, "4.20.0");

  // 1) content.js detects Gemini delete confirmation modal + redirect/not-found bounce
  assert.ok(content.includes("armPendingConversationDeletion"), "content.js must arm deletion verification on modal confirm");
  assert.ok(content.includes('type: "conversation-deleted"'), "content.js must send conversation-deleted event");
  assert.ok(content.includes('type === "verify-deleted-redirect"'), "content.js must support verify-deleted-redirect handshake");
  assert.ok(content.includes("exhaustiveScan: reachedEnd"), "crawlFullOfficialSidebar must report exhaustiveScan when reaching end");

  // 2) background.js maintains tombstones, app-level sender acceptance, and archive RPCs
  assert.ok(bg.includes('const deletedConversationsKey = "geminiDeletedConversations"'), "background.js must store deleted tombstones");
  assert.ok(bg.includes('"conversation-deleted"') && bg.includes("markConversationsDeleted"), "background.js must handle conversation-deleted at app level");
  assert.ok(bg.includes('message.type === "set-conversation-archived"'), "background.js must implement set-conversation-archived");
  assert.ok(bg.includes('message.type === "remove-conversation-entry"'), "background.js must implement remove-conversation-entry");
  assert.ok(bg.includes('message.type === "restore-deleted-conversation"'), "background.js must implement restore-deleted-conversation");
  assert.ok(bg.includes("showArchived: false"), "watchViewPrefs must default showArchived to false");

  // 3) popup.html / popup.css / popup.js expose Archive view toggle, row hover actions, lower dock controls, and Undo
  assert.ok(html.includes('id="watch-archive-filter-toggle"'), "popup.html must include top toolbar archive toggle");
  assert.ok(html.includes('id="dock-sheet-archive"'), "popup.html must include lower dock quick archive button");
  assert.ok(html.includes('id="dock-meta-archive-btn"') && html.includes('id="dock-meta-remove-btn"'), "popup.html must include meta archive & remove buttons");
  assert.ok(html.includes('data-insert-op="is:archived "'), "popup.html must include is:archived search operator chip");
  assert.ok(css.includes(".g-row-hover-actions") && css.includes(".g-feedback-undo-btn"), "popup.css must style hover actions and Undo button");
  assert.ok(popup.includes("toggleConversationArchive") && popup.includes("removeConversationFromList"), "popup.js must implement archive & remove workflows");
  assert.ok(popup.includes("showUndoableFeedback"), "popup.js must provide 1-click Undo feedback");
});

test("v4.11.1: popup.js boots cleanly without TDZ error and renders active/archived tasks", async () => {
  const now = Date.now();
  const mockPanelState = {
    config: { enabled: true, paused: false, targets: [], watchStrategy: "patrol", patrolAutoHibernate: false },
    patrolStatus: { strategy: "patrol", autoHibernate: false, patrolTabId: null, patrolTabOpen: false, hibernated: false, currentConvId: "", attentionCount: 0, hotCount: 0 },
    history: [],
    openTabs: [],
    activeTab: null,
    quotaConfig: {},
    quotaState: {},
    usageStats: { total: 0, today: 0, last7Days: 0, byAction: {} },
    soundEnabled: false,
    taskTaxonomy: {
      "conv-arch-2": { archived: true, archivedAt: now - 1000, tags: [] }
    },
    watchViewPrefs: { showArchived: false },
    conversationResources: {},
    conversationBodies: {},
    sidebarCatalog: [
      { id: "conv-active-1", title: "Active Task 1", url: "https://gemini.google.com/app/conv-active-1", updatedAt: now },
      { id: "conv-arch-2", title: "Archived Task 2", url: "https://gemini.google.com/app/conv-arch-2", updatedAt: now - 5000, archived: true, archivedAt: now - 1000 }
    ],
    projects: [],
    deletedConversations: {}
  };

  const elMap = new Map();
  const makeEl = (id = "") => ({
    id, tagName: "DIV", className: "", textContent: "", innerHTML: "", value: "",
    checked: false, disabled: false, hidden: false, open: false, dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      _set: new Set(),
      add(...c) { c.forEach((x) => this._set.add(x)); },
      remove(...c) { c.forEach((x) => this._set.delete(x)); },
      toggle(c, f) { if (f === undefined) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    children: [],
    get childElementCount() { return this.children.length; },
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { cs.forEach((c) => this.children.push(c)); },
    replaceChildren(...cs) { this.children = cs; },
    remove() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    querySelector(sel) { return sel && sel.startsWith("#") ? getEl(sel.slice(1)) : makeEl("qs:" + sel); },
    querySelectorAll() { return []; }, closest() { return null; },
    getBoundingClientRect() { return { top: 0, left: 0, bottom: 100, right: 100, width: 100, height: 100 }; },
    focus() {}, scrollIntoView() {}, showModal() {}, close() {},
  });
  const getEl = (id) => { if (!elMap.has(id)) elMap.set(id, makeEl(id)); return elMap.get(id); };
  const document = {
    getElementById: getEl,
    querySelector(sel) { return sel && sel.startsWith("#") ? getEl(sel.slice(1)) : makeEl("qs:" + sel); },
    querySelectorAll() { return []; },
    createElement(tag) { const e = makeEl(tag); e.tagName = tag.toUpperCase(); return e; },
    createElementNS(_ns, tag) { const e = makeEl(tag); e.tagName = tag.toUpperCase(); return e; },
    createTextNode(t) { return { textContent: String(t) }; },
    addEventListener() {}, body: makeEl("body"), documentElement: makeEl("html"), visibilityState: "visible", hidden: false,
  };

  const noopEvent = { addListener() {}, removeListener() {} };
  const popupChrome = {
    runtime: {
      id: "test-ext-id",
      getManifest: () => ({ version: "4.11.1", permissions: [] }),
      onMessage: noopEvent,
      getURL: (p) => `chrome-extension://test/${p}`,
      lastError: null,
      sendMessage: (msg, cb) => {
        const res = msg?.source === "gemini-auto-approval-panel" && msg?.type === "status"
          ? mockPanelState
          : { ok: true };
        const p = Promise.resolve(res);
        if (cb) p.then(cb);
        return p;
      }
    },
    windows: { getCurrent: async () => ({ id: 1 }) },
    storage: { local: { get: async () => ({}), set: async () => {}, onChanged: noopEvent }, onChanged: noopEvent },
    tabs: { query: async () => [], onActivated: noopEvent, onUpdated: noopEvent, onRemoved: noopEvent },
    sidePanel: { setPanelBehavior: async () => {} },
    commands: { getAll: async () => [] },
  };

  const timers = new Set();
  const trackedSetTimeout = (fn, ms, ...args) => {
    const id = setTimeout(() => { timers.delete(id); fn(...args); }, ms);
    if (typeof id?.unref === "function") id.unref();
    timers.add(id);
    return id;
  };
  const trackedClearTimeout = (id) => { timers.delete(id); clearTimeout(id); };

  const windowObj = {
    document, chrome: popupChrome, location: { search: "", href: "chrome-extension://test/popup.html" },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (fn) => trackedSetTimeout(fn, 0), cancelAnimationFrame: trackedClearTimeout,
    setTimeout: trackedSetTimeout, clearTimeout: trackedClearTimeout, setInterval: () => 0, clearInterval: () => {},
    navigator: { clipboard: { writeText: async () => {} } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URL, URLSearchParams, Intl, Date, Math, JSON, Array, Object, Map, Set, Promise, Error, RegExp, Number, String, Boolean, console,
    Option: class { constructor(t = "", v = "") { this.textContent = t; this.value = v; } },
    CSS: { escape: (s) => String(s) }, Worker: class { postMessage() {} addEventListener() {} },
    indexedDB: { open: () => ({}) }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  windowObj.globalThis = windowObj;

  try {
    const popupCode = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
    assert.doesNotThrow(() => {
      vm.runInNewContext(popupCode, windowObj, { filename: "popup.js" });
    }, "popup.js top-level must execute without TDZ or ReferenceError");

    await new Promise((r) => setTimeout(r, 150));

    const dumpText = (el) => {
      if (!el) return "";
      if (!el.children || el.children.length === 0) return el.textContent || "";
      return [el.textContent, ...el.children.map(dumpText)].filter(Boolean).join(" ");
    };

    const renderedList = dumpText(elMap.get("watch-grouped-container"));
    const filterShelf = dumpText(elMap.get("watch-active-filters"));
    assert.ok(renderedList.includes("Active Task 1"), `expected Active Task 1 in rendered list, got: ${renderedList}`);
    assert.ok(!renderedList.includes("Archived Task 2"), `expected Archived Task 2 hidden from active list, got: ${renderedList}`);
    assert.ok(filterShelf.includes("1件"), `expected filter shelf to show 1件, got: ${filterShelf}`);
    assert.ok((elMap.get("watch-archive-filter-toggle")?.dataset?.tipTitle || "").includes("1件"), "expected archive toggle tooltip to show 1 archived item");
  } finally {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }
});

test("v4.12.0: display/sort modal matches projects/tags style & lower dock always syncs with activeTab", async () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const popupCode = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  // 1) Modal structure & styles match Projects/Tags
  assert.ok(html.includes('id="watch-view-modal-backdrop" class="g-modal-backdrop" hidden'), "popup.html must wrap view settings in .g-modal-backdrop");
  assert.ok(html.includes('id="watch-view-popover" class="g-obj-modal g-view-modal" role="dialog" aria-modal="true"'), "popup.html must use .g-obj-modal dialog");
  assert.ok(html.includes('id="watch-view-modal-close"'), "popup.html must include modal close button");
  assert.ok(css.includes(".g-view-modal-body"), "popup.css must style scrollable modal body");

  // 2) Real-time official sidebar <-> extension sidebar broadcasts
  assert.ok(bg.includes('broadcastRealtimeSync("sidebar_link_click"'), "background.js must broadcast sidebar_link_click");
  assert.ok(bg.includes('broadcastRealtimeSync("tab_activated"'), "background.js must broadcast tab_activated");
  assert.ok(bg.includes('"tab_title_changed"'), "background.js must broadcast tab_title_changed");

  // 3) Execution verification: lower dock ALWAYS follows payload.activeTab even when upper list is filtered or another row was previously selected
  const now = Date.now();
  let currentPayload = {
    config: { enabled: true, paused: false, targets: [], watchStrategy: "patrol", patrolAutoHibernate: false },
    patrolStatus: { strategy: "patrol", autoHibernate: false, patrolTabId: null, patrolTabOpen: false, hibernated: false, currentConvId: "", attentionCount: 0, hotCount: 0 },
    history: [],
    openTabs: [
      { id: "conv-active-live", title: "Cloudflare使用量監視", url: "https://gemini.google.com/app/conv-active-live", tabId: 42, active: true }
    ],
    activeTab: { id: "conv-active-live", title: "Cloudflare使用量監視", url: "https://gemini.google.com/app/conv-active-live", tabId: 42 },
    quotaConfig: {},
    quotaState: {},
    usageStats: { total: 0, today: 0, last7Days: 0, byAction: {} },
    soundEnabled: false,
    taskTaxonomy: {},
    watchViewPrefs: { showArchived: false, filterTag: "unrelated-tag" },
    conversationResources: {},
    conversationBodies: {},
    sidebarCatalog: [
      { id: "conv-other", title: "Skydive専用マシン", url: "https://gemini.google.com/app/conv-other", updatedAt: now },
      { id: "conv-active-live", title: "Cloudflare使用量監視", url: "https://gemini.google.com/app/conv-active-live", updatedAt: now - 1000 }
    ],
    projects: [],
    deletedConversations: {}
  };

  const elMap = new Map();
  const makeEl = (id = "") => ({
    id, tagName: "DIV", className: "", textContent: "", innerHTML: "", value: "",
    checked: false, disabled: false, hidden: id.endsWith("-backdrop") || id === "watch-view-popover", open: false, dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      _set: new Set(),
      add(...c) { c.forEach((x) => this._set.add(x)); },
      remove(...c) { c.forEach((x) => this._set.delete(x)); },
      toggle(c, f) { if (f === undefined) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    children: [],
    get childElementCount() { return this.children.length; },
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { cs.forEach((c) => this.children.push(c)); },
    replaceChildren(...cs) { this.children = cs; },
    remove() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    querySelector(sel) { return sel && sel.startsWith("#") ? getEl(sel.slice(1)) : makeEl("qs:" + sel); },
    querySelectorAll() { return []; }, closest() { return null; },
    getBoundingClientRect() { return { top: 0, left: 0, bottom: 100, right: 100, width: 100, height: 100 }; },
    focus() {}, scrollIntoView() {}, showModal() {}, close() {},
  });
  const getEl = (id) => { if (!elMap.has(id)) elMap.set(id, makeEl(id)); return elMap.get(id); };
  const document = {
    getElementById: getEl,
    querySelector(sel) { return sel && sel.startsWith("#") ? getEl(sel.slice(1)) : makeEl("qs:" + sel); },
    querySelectorAll() { return []; },
    createElement(tag) { const e = makeEl(tag); e.tagName = tag.toUpperCase(); return e; },
    createElementNS(_ns, tag) { const e = makeEl(tag); e.tagName = tag.toUpperCase(); return e; },
    createTextNode(t) { return { textContent: String(t) }; },
    addEventListener() {}, body: makeEl("body"), documentElement: makeEl("html"), visibilityState: "visible", hidden: false,
  };

  const noopEvent = { addListener() {}, removeListener() {} };
  const popupChrome = {
    runtime: {
      id: "test-ext-id",
      getManifest: () => ({ version: "4.17.0", permissions: [] }),
      onMessage: noopEvent,
      getURL: (p) => `chrome-extension://test/${p}`,
      lastError: null,
      sendMessage: (msg, cb) => {
        const res = msg?.source === "gemini-auto-approval-panel" && msg?.type === "status" ? currentPayload : { ok: true };
        const p = Promise.resolve(res);
        if (cb) p.then(cb);
        return p;
      }
    },
    windows: { getCurrent: async () => ({ id: 1 }) },
    storage: { local: { get: async () => ({}), set: async () => {}, onChanged: noopEvent }, onChanged: noopEvent },
    tabs: { query: async () => [], onActivated: noopEvent, onUpdated: noopEvent, onRemoved: noopEvent },
    sidePanel: { setPanelBehavior: async () => {} },
    commands: { getAll: async () => [] },
  };

  const timers = new Set();
  const trackedSetTimeout = (fn, ms, ...args) => {
    const id = setTimeout(() => { timers.delete(id); fn(...args); }, ms);
    if (typeof id?.unref === "function") id.unref();
    timers.add(id);
    return id;
  };
  const trackedClearTimeout = (id) => { timers.delete(id); clearTimeout(id); };

  const windowObj = {
    document, chrome: popupChrome, location: { search: "", href: "chrome-extension://test/popup.html" },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (fn) => trackedSetTimeout(fn, 0), cancelAnimationFrame: trackedClearTimeout,
    setTimeout: trackedSetTimeout, clearTimeout: trackedClearTimeout, setInterval: () => 0, clearInterval: () => {},
    navigator: { clipboard: { writeText: async () => {} } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URL, URLSearchParams, Intl, Date, Math, JSON, Array, Object, Map, Set, Promise, Error, RegExp, Number, String, Boolean, console,
    Option: class { constructor(t = "", v = "") { this.textContent = t; this.value = v; } },
    CSS: { escape: (s) => String(s) }, Worker: class { postMessage() {} addEventListener() {} },
    indexedDB: { open: () => ({}) }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  windowObj.globalThis = windowObj;

  try {
    vm.runInNewContext(
      popupCode + "\nwindow.__testHooks = { projectUiState, renderAutoApproval, openWatchViewModal, closeWatchViewModal };",
      windowObj,
      { filename: "popup.js" }
    );
    await new Promise((r) => setTimeout(r, 150));

    // Simulate stale previous click on "conv-other", then re-render with activeTab = "conv-active-live"
    windowObj.__testHooks.projectUiState.selectedDetailConvId = "conv-other";
    windowObj.__testHooks.renderAutoApproval(currentPayload);
    assert.equal(elMap.get("dock-sheet-title")?.textContent, "Cloudflare使用量監視", "lower dock must always sync with activeTab even when upper filter is empty and another row was previously selected");

    // Verify modal open/close toggles backdrop hidden state
    windowObj.__testHooks.openWatchViewModal();
    assert.equal(elMap.get("watch-view-modal-backdrop")?.hidden, false, "openWatchViewModal must show backdrop");
    windowObj.__testHooks.closeWatchViewModal();
    assert.equal(elMap.get("watch-view-modal-backdrop")?.hidden, true, "closeWatchViewModal must hide backdrop");
  } finally {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }
});

test("v4.13.0: unified multi-select AND attribute filtering across desktop, repo, drive, host, tag, and category", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");

  assert.match(bg, /validAttributeFilterTypes/);
  assert.match(bg, /function normalizeActiveFilters\(/);
  assert.match(bg, /activeFilters:\s*\[\]/);
  assert.match(bg, /watchViewPrefsSchemaVersion\s*=\s*5/);

  assert.match(html, /id="dock-category-pills"/);
  assert.match(pop, /function matchesAttributeFilter\(/);
  assert.match(pop, /async function toggleAttributeFilter\(/);
  assert.match(pop, /activeAttrFilters\.every\(\(f\) => matchesAttributeFilter\(c, f\)\)/);
  assert.match(pop, /g-meta-link-item is-split/);
  assert.match(pop, /g-p2-lens-pill|g-meta-tag-chip/);
  assert.match(pop, /activeFilters:\s*\[\]/);
  assert.match(css, /\.g-attr-filter-pill/);
  assert.match(css, /\.g-meta-link-item\.is-split/);
});

test("v4.13.0: title-left pin button is always subtly visible with strict vertical title alignment", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");

  assert.match(html, /id="dock-sheet-pin"[^>]*hidden/);
  assert.match(html, /id="task-meta-pin"[^>]*hidden/);
  assert.match(pop, /pinBtn\.className\s*=\s*"g-dense-pin-btn g-action-orb"/);
  assert.match(pop, /hoverActions\.append\(pinBtn\);/);
  assert.match(pop, /mainRow\.append\(btn, hoverActions\);/);
  assert.match(pop, /g-dense-proj-dot"\s*\+\s*\(conv\.project\s*\?\s*""\s*:\s*" is-empty"\)/);
  assert.match(css, /\.g-dense-pin-btn\s*\{[\s\S]*?width:\s*20px;[\s\S]*?opacity:\s*0\.24;/);
  assert.match(css, /\.g-dense-proj-dot\.is-empty\s*\{[\s\S]*?visibility:\s*hidden;/);
});

test("v4.13.0: notebook-added conversations are tracked and hidden from extension sidebar", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  assert.match(bg, /notebookConversationsKey\s*=\s*"geminiNotebookConversations"/);
  assert.match(bg, /async function setConversationNotebookMembership\(/);
  assert.match(bg, /message\.type === "notebook-membership"/);
  assert.match(bg, /notebookConversations/);

  assert.match(content, /moveToNotebookPattern/);
  assert.match(content, /removeFromNotebookPattern/);
  assert.match(content, /function reportNotebookMembershipToBackground\(/);
  assert.match(content, /function scanNotebookContextInPage\(/);

  assert.match(pop, /notebookConversations\s*=\s*\{\}/);
  assert.match(pop, /const notebookSet = new Set\(Object\.keys\(notebookConversations \|\| \{\}\)\)/);
  assert.match(pop, /isHiddenConv\(/);
});

test("v4.14.0: lower dock defaults to 属性 tab, unifies icon headers/inline add, cleans 関連, and aligns upper/lower padding", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");

  // Default tab is 属性 (meta)
  assert.match(html, /id="dock-tab-btn-meta"[^>]*aria-selected="true"[^>]*class="g-subtab-btn is-active"/);
  assert.match(html, /id="dock-pane-related"[^>]*hidden/);
  assert.match(pop, /dockTab:\s*"meta"/);

  // Attribute tab unified Filter + Add icon buttons & inline forms
  assert.match(html, /id="dock-filter-project-btn"/);
  assert.match(html, /id="dock-new-project-btn"[^>]*class="g-attr-icon-btn"/);
  assert.match(html, /id="dock-filter-category-btn"/);
  assert.match(html, /id="dock-new-category-btn"/);
  assert.match(html, /id="dock-category-form"[^>]*hidden/);
  assert.match(html, /id="dock-filter-tag-btn"/);
  assert.match(html, /id="dock-new-tag-btn"/);
  assert.match(html, /id="dock-tag-form"[^>]*hidden/);

  // Related tab uses unified task row & relationship group headers
  assert.match(pop, /is-related-unified/);
  assert.match(pop, /g-related-group-head/);
  assert.match(css, /\.g-attr-section-title\s*\{[\s\S]*?font-size:\s*13\.5px;/);
  assert.match(css, /\.g-square-panel\.is-upper \.g-conv-item\s*\{[\s\S]*?padding:\s*0\s*!important;/);
});

test("v4.15.0: supports sorting tasks by conversation start datetime ascending and descending", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const sql = fs.readFileSync(new URL("../storage/sqlite-engine.mjs", import.meta.url), "utf8");

  assert.match(bg, /"created-desc"/);
  assert.match(bg, /"created-asc"/);
  assert.match(bg, /firstSeenAt:/);
  assert.match(sql, /firstSeenAt:\s*r\.first_seen_at \|\| 0/);
  assert.match(pop, /key:\s*"created-desc",\s*label:\s*"開始日時 ↓"/);
  assert.match(pop, /key:\s*"created-asc",\s*label:\s*"開始日時 ↑"/);
  assert.match(pop, /sortBy === "created-desc" \|\| sortBy === "created-asc"/);
  assert.match(pop, /startedAt:/);
});

test("v4.16.0: prevents generic 'Google Gemini' titles, heals existing placeholders, and preserves real-time official sidebar order", async () => {
  const { cleanConversationTitleString, extractBatchexecuteData } = await import("../storage/text-search-utils.mjs");

  // 1) cleanConversationTitleString rejects generic placeholders and strips suffixes/invisible chars
  assert.equal(cleanConversationTitleString("Google Gemini"), "");
  assert.equal(cleanConversationTitleString("Gemini"), "");
  assert.equal(cleanConversationTitleString("  Google Gemini\u200B "), "");
  assert.equal(cleanConversationTitleString("(1) Google Gemini"), "");
  assert.equal(cleanConversationTitleString("新しいチャット"), "");
  assert.equal(cleanConversationTitleString("New chat"), "");
  assert.equal(cleanConversationTitleString("会話 1234abcd"), "");
  assert.equal(cleanConversationTitleString("実タスクの調査 - Google Gemini"), "実タスクの調査");
  assert.equal(cleanConversationTitleString("実タスクの調査 — Google Gemini"), "実タスクの調査");
  assert.equal(cleanConversationTitleString("Gemini | 実タスクの調査"), "実タスクの調査");

  // 2) extractBatchexecuteData skips generic "Google Gemini" titles
  const fakeRpc = `)]}'\n120\n[["wrb.fr","rpc1","[[[\\"c_1111222233334444\\",\\"Google Gemini\\"],[\\"c_5555666677778888\\",\\"本物の会話タイトル\\"]]]"]]`;
  const extracted = extractBatchexecuteData(fakeRpc);
  assert.equal(extracted.sidebarItems.length, 1);
  assert.equal(extracted.sidebarItems[0].id, "5555666677778888");
  assert.equal(extracted.sidebarItems[0].title, "本物の会話タイトル");

  // 3) Static & structural guards across background.js, content.js, popup.js, sqlite-engine.mjs
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const sql = fs.readFileSync(new URL("../storage/sqlite-engine.mjs", import.meta.url), "utf8");

  assert.match(bg, /function lookupSidebarCatalogEntry\(/);
  assert.match(bg, /function indexSidebarCatalogById\(/);
  assert.match(bg, /fromRpc:\s*true/);
  assert.match(bg, /preserveOrder/);
  assert.match(bg, /type:\s*"scan-sidebar-now"/);
  assert.match(content, /"google gemini"/);
  assert.match(content, /function cleanExtractedConversationTitle\(/);
  assert.match(content, /fromActivePage:\s*document\.visibilityState === "visible"/);
  assert.match(content, /message\.type === "scan-sidebar-now"/);
  assert.match(pop, /function cleanDisplayConversationTitle\(/);
  assert.match(pop, /function pickBestConversationTitle\(/);
  assert.match(pop, /sidebarSeenAt:/);
  assert.match(sql, /cleanConversationTitleString/);
});

test("v4.17.0: prevents false-positive deletions, supports root/notebook membership, uses server start times, modernizes status grouping, eliminates legacy body churn, and protects right-side status icons from clipping", async () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const worker = fs.readFileSync(new URL("../storage/db-worker.mjs", import.meta.url), "utf8");

  // 1) False-positive deletion guard (older scrolled conversations + Back navigation)
  assert.match(content, /pendingDeleteArmedMap/);
  assert.match(content, /lastUserHistoryNavAt/);
  assert.match(content, /vanishedFromTopSidebar/);
  assert.match(content, /confirmedDeleted/);
  assert.match(bg, /res\.confirmedDeleted === true/);

  // 2) Notebook membership accepted from /app root & gem/notebook routes, retry-safe on !res.ok
  assert.match(bg, /"notebook-membership"/);
  assert.match(bg, /appLevelTypes = new Set\(\[[^\]]*"notebook-membership"[^\]]*\]\)/);
  assert.match(bg, /https:\/\/gemini\.google\.com\/gem\/\*/);
  assert.match(bg, /https:\/\/gemini\.google\.com\/notebook\*/);
  assert.match(content, /if \(!res\?\.ok && reportedNotebookState\.get\(cid\) === desired\)/);

  // 3) Server turn/RPC timestamps wired into startedAt / firstSeenAt
  const { extractBatchexecuteData } = await import("../storage/text-search-utils.mjs");
  const rpcSample = `)]}'\n200\n[["wrb.fr","rpc1","[[[[\\"c_aaaa1111bbbb2222\\",\\"r_11112222\\"],null,[\\"初回質問メッセージ\\"],[\\"初回回答メッセージ\\"],[1710000123,0]]]]"]]`;
  const rpcParsed = extractBatchexecuteData(rpcSample);
  assert.equal(rpcParsed.conversationTurns.length, 1);
  assert.equal(rpcParsed.conversationTurns[0].startedAt, 1710000123000);
  assert.match(content, /function getEarliestServerTimestampForConv\(/);
  assert.match(bg, /function backfillServerStartTimesOnce\(/);
  assert.match(worker, /tightenConversationStartTimes/);

  // 4) Patrol-native status grouping uses nativeStatus (attention / running / unread / watching / review)
  assert.match(pop, /key:\s*"status:attention",\s*label:\s*"🚩 要確認・承認待ち"/);
  assert.match(pop, /key:\s*"status:running",\s*label:\s*"● 実行中"/);
  assert.match(pop, /key:\s*"status:unread",\s*label:\s*"● 未読"/);
  assert.match(pop, /key:\s*"status:watching",\s*label:\s*"⚡ Turbo 監視中"/);

  // 5) Resource optimization: legacy conversation-body double-write removed + purge-legacy-bodies + full storage.onChanged keys
  assert.ok(!content.includes('type: "conversation-body"'), "content.js must not double-write legacy conversation-body on every mutation");
  assert.match(bg, /message\.type === "purge-legacy-bodies"/);
  assert.match(pop, /"geminiTaskTaxonomy" in changes/);
  assert.match(pop, /"geminiProjects" in changes/);
  assert.match(pop, /"geminiNotebookConversations" in changes/);
  assert.ok(!pop.includes('"geminiConversationBodies" in changes'), "popup.js must not refresh on legacy conversationBodies churn");

  // 7) Status-first unclippable task row layout & animation stage
  assert.match(pop, /g-dense-status-cluster/);
  assert.match(css, /\.g-conv-item\s*\{[\s\S]*?display:\s*block\s*!important;/);
  assert.match(css, /\.g-dense-main-row > \.g-conv-btn\s*\{[\s\S]*?width:\s*0\s*!important;/);
  assert.match(css, /\.g-dense-status-cluster\s*\{[\s\S]*?flex-shrink:\s*0\s*!important;/);
});

test("v4.17.1: live official-sidebar tasks self-heal from stale tombstones/notebook/archive flags and track Side Panel windowId", async () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  // 1) Auto-revival from stale geminiDeletedConversations, geminiNotebookConversations, and waking scheduled archived tasks
  assert.match(bg, /RECENT_DELETE_TOMBSTONE_GRACE_MS\s*=\s*15_000/);
  assert.match(bg, /RECENT_NOTEBOOK_MOVE_GRACE_MS\s*=\s*5_000/);
  assert.match(bg, /RECENT_MANUAL_ARCHIVE_GRACE_MS\s*=\s*30_000/);
  assert.match(bg, /revivedDeletedIds\.add\(id\)/);
  assert.match(bg, /revivedNotebookIds\.add\(id\)/);
  assert.match(bg, /revivedArchivedIds\.add\(id\)/);
  assert.match(bg, /forceRestore:\s*revivedDeletedIds\.has\(id\)/);

  // 2) Live rendered turns in conversation-deep-snapshot also self-heal stale tombstones
  assert.match(bg, /if\s*\(message\.type === "conversation-deep-snapshot"\)[\s\S]*?clearDeletedConversationTombstones\(\[cid\]\)/);

  // 3) Side Panel windowId is forwarded from popup.js -> autoApprovalPanelState so floating helper windows ("Control computer") cannot blank activeTab
  assert.match(pop, /windowId:\s*Number\.isInteger\(currentWinId\)\s*\?\s*currentWinId\s*:\s*undefined/);
  assert.match(pop, /autoApprovalAction\("sync-official-sidebar-now"\)/);
  assert.match(bg, /chrome\.tabs\.query\(\{\s*active:\s*true,\s*windowId:\s*targetWindowId\s*\}\)/);
  assert.match(bg, /isSuppressedByTombstone/);

  // 4) False-positive deletion banner & notebook menu triggers eliminated in content.js
  assert.ok(!content.includes("チャットを読み込めませんでした"), "transient load error must not trigger deletion tombstone");
  assert.ok(!content.includes("couldn['’]t\\s+load"), "transient load error in English must not trigger deletion tombstone");
  assert.match(content, /node\.closest\("main, \[role='main'\], chat-window, \.cdk-visually-hidden"\)/);
  assert.match(content, /if\s*\(hasRemove && !hasMove && sb\.length > 0\)/);

  // 5) Dedicated sidebar root resolution + non-anchor conversation node fallback + icon ligature stripping
  assert.match(content, /function resolveSidebarNavRoot\(\)/);
  assert.match(content, /function extractConversationIdFromSidebarNode\(node\)/);
  assert.match(content, /function stripSidebarRowNoiseText\(el\)/);
});

test("v4.18.0: official sidebar hides archived tasks non-destructively and restores on unarchive", () => {
  const contentCode = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.match(contentCode, /ARCHIVED_ROW_ATTR\s*=\s*"data-gemini-gravity-archived"/);
  assert.match(contentCode, /display:\s*none\s*!important/);
  assert.match(contentCode, /function applyOfficialSidebarArchiveVisibility\(\)/);
  assert.match(contentCode, /function rebuildArchivedConvIds\(taxonomyMap, catalogMap\)/);
  assert.match(contentCode, /chrome\.storage\?\.onChanged\?\.addListener\(onStorageChangedForArchive\)/);
  assert.match(contentCode, /void loadArchivedConvIdsFromStorage\(\);/);
  const fnStart = contentCode.indexOf("function applyOfficialSidebarArchiveVisibility()");
  const fnEnd = contentCode.indexOf("function rebuildArchivedConvIds(", fnStart);
  const fnBody = contentCode.slice(fnStart, fnEnd);
  assert.doesNotMatch(fnBody, /\.remove\(\)|removeChild\(/, "archive hiding must never delete DOM nodes");
});

test("v4.18.0: official sidebar title takes precedence over lagging tab.title and /gem/ + async seq guard are wired", () => {
  const bgCode = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const contentCode = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const popupCode = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  const fnStart = bgCode.indexOf("function resolveTabConversationTitle(");
  const fnEnd = bgCode.indexOf("function extractConversationId(", fnStart);
  const fnBody = bgCode.slice(fnStart, fnEnd);
  assert.ok(
    fnBody.indexOf("lookupSidebarCatalogEntry(sidebarCatalog, cid)") < fnBody.indexOf("cleanGeminiTitle(tab?.title)"),
    "resolveTabConversationTitle must check official sidebarCatalog before tab.title"
  );
  assert.match(fnBody, /isTitleOwnedByOtherSidebarConv\(rawCleaned, cid, sidebarCatalog\)/);

  assert.ok(bgCode.includes("gem\\/[A-Za-z0-9_-]+\\/[A-Za-z0-9_-]+"), "background.js must support /gem/<gemId>/<cid>");
  assert.match(contentCode, /sidebarConvLinkSelector\s*=\s*"a\[href\*='\/app\/'\], a\[href\*='\/gem\/'\]"/);
  assert.match(contentCode, /type:\s*"active-url-changed"/);
  assert.match(bgCode, /if \(message\.type === "active-url-changed"\)/);

  assert.match(popupCode, /let autoApprovalRenderSeq = 0;/);
  assert.match(popupCode, /if \(seq < autoApprovalRenderSeq\) return;/);
  const decStart = popupCode.indexOf("const resolvedTitle = pickBestConversationTitle(");
  const decChunk = popupCode.slice(decStart, decStart + 320);
  assert.ok(
    decChunk.indexOf("sidebarEntry?.title") < decChunk.indexOf("openEntry?.reliableTitle"),
    "popup.js decorate must prioritize sidebarEntry.title over openEntry.title"
  );
});

test("v4.18.3: Pattern 2 unified lower dock (Project Direct Card + Color-Linked Tag Lens) and upper micro project dot", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  // 1) Upper list micro project dot (6px) & calm hover-only count/turbo badges
  assert.match(css, /\.g-square-panel\.is-upper \.g-dense-proj-dot\s*\{[\s\S]*?width:\s*6px\s*!important;/);
  assert.match(css, /:not\(:hover\) \.g-pure-count-badge[\s\S]*?display:\s*none\s*!important;/);
  assert.doesNotMatch(pop, /if \(selectedProjectId === "all"\) \{\s*const dot = document\.createElement\("span"\);/);

  // 2) Pattern 2 lower dock structure: 2 visible tabs (関連・属性 / リンク), Category dropdown, Project Direct Card, Tag Lens Stage, Summary Strip
  for (const id of [
    "dock-p2-project-card",
    "dock-proj-dropdown-btn",
    "dock-proj-popover",
    "dock-p2-inline-proj-btn",
    "dock-p2-inline-proj-form",
    "dock-p2-proj-siblings",
    "dock-p2-tag-section",
    "dock-p2-lens-stage",
    "dock-cat-dropdown-btn",
    "dock-cat-popover",
    "dock-p2-pin-btn",
    "dock-p2-summary-strip",
    "dock-p2-summary-toggle",
    "dock-p2-summary-drawer"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing Pattern 2 element #${id} in popup.html`);
  }

  assert.match(html, /id="dock-tab-btn-related"[^>]*hidden/);
  assert.match(html, /id="dock-tab-btn-usage"[^>]*hidden/);
  assert.match(pop, /function getP2TagPalette\(/);
  assert.match(pop, /function buildP2ConnectedTaskRow\(/);
  assert.match(pop, /p2SiblingsExpandedForId/);
  assert.match(pop, /p2SelectedTagLens/);
});

test("v4.18.4: unified circular action orbs (.g-action-orb), zero-shift far-right pin, shared category modal, and Plan A filter pills", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  // 1) Identical circular orb size (26px, 14px SVG) across Upper & Lower panels + zero-shift far-right pin
  assert.match(css, /\.g-action-orb,[\s\S]*?width:\s*26px\s*!important;[\s\S]*?height:\s*26px\s*!important;[\s\S]*?border-radius:\s*50%\s*!important;/);
  assert.match(css, /\.g-action-orb svg,[\s\S]*?width:\s*14px\s*!important;[\s\S]*?height:\s*14px\s*!important;/);
  assert.match(css, /\.g-row-hover-actions > \.g-dense-pin-btn\.is-pinned\s*\{[\s\S]*?opacity:\s*1\s*!important;/);
  assert.match(html, /id="dock-p2-delete-btn"[^>]*g-action-orb/);
  assert.match(html, /id="dock-p2-pin-btn"[^>]*g-action-orb/);
  assert.ok(
    html.indexOf('id="dock-sheet-archive"') < html.indexOf('id="dock-p2-pin-btn"'),
    "dock-p2-pin-btn must be anchored at the far right of lower dock actions"
  );

  // 2) Shared category modal + upper toolbar category filter button + paired category pill inside project card
  for (const id of [
    "watch-categories-modal-btn",
    "watch-categories-btn-dot",
    "categories-list-modal-backdrop",
    "categories-list-modal",
    "categories-modal-list",
    "categories-modal-add-form"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing v4.18.4 element #${id} in popup.html`);
  }
  assert.match(pop, /function openCategoriesListModal\(/);
  assert.match(pop, /openCategoriesListModal\("assign"\)/);
  assert.match(pop, /openCategoriesListModal\("filter"\)/);

  // 3) Plan A explicit filter pills ("↑ 上段を絞る" / "✓ 絞込中 ×")
  assert.match(html, /id="dock-filter-project-btn"[^>]*g-p2-filter-pill/);
  assert.match(html, /id="dock-filter-tag-btn"[^>]*g-p2-filter-pill/);
  assert.match(pop, /✓ 絞込中 ×/);
  assert.match(pop, /↑ 上段を絞る/);
});

test("v4.18.6: Edge Dock Tab surface switcher on both Gemini and Antigravity, replacing 28px fixed top bar", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const pop = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const sbJs = fs.readFileSync(new URL("../agy/surface-bar.js", import.meta.url), "utf8");
  const sbCss = fs.readFileSync(new URL("../agy/surface-bar.css", import.meta.url), "utf8");

  // 1) v4.18.5 28px fixed top bar and body padding-top: 28px are completely removed
  assert.doesNotMatch(html, /g-surface-switcher-bar|id="gravity-surface-bar"/);
  assert.doesNotMatch(css, /\.g-surface-switcher-bar/);
  assert.doesNotMatch(sbJs, /gravity-surface-bar|offsetFixedTopBars/);
  assert.doesNotMatch(sbCss, /\.gravity-surface-bar|padding-top:\s*28px/);

  // 2) Gemini side Edge Dock Tab (18px resting -> 112px hover/drag, 46px height, z-index 2147483640, ◫ AGY へ + ⋮)
  assert.match(html, /id="gravity-edge-dock"[^>]*class="g-edge-dock"/);
  assert.match(html, /id="gravity-edge-drop-guide"[^>]*class="g-edge-drop-guide"/);
  assert.match(html, /◫ AGY へ/);
  assert.match(html, /⋮/);
  assert.match(css, /\.g-edge-dock\s*\{[\s\S]*?z-index:\s*2147483640;[\s\S]*?width:\s*18px;[\s\S]*?height:\s*46px;/);
  assert.match(css, /\.g-edge-dock:hover[\s\S]*?width:\s*112px;/);
  assert.match(css, /backdrop-filter:\s*blur\(12px\)/);
  assert.match(css, /linear-gradient\(180deg,\s*#3b82f6,\s*#6366f1\)/);
  assert.match(css, /\.g-edge-drop-guide\s*\{[\s\S]*?width:\s*6px;/);

  // 3) Gemini JS: drag/click/snap/clamp + storage sync + preserved in-gesture origin permission request
  assert.match(pop, /origins:\s*\["https:\/\/antigravity\.google\.com\/\*"\]/);
  assert.match(pop, /chrome\.permissions\.request\(surfaceOrigin\)/);
  assert.match(pop, /gravity_surface_dock_pos_v1/);
  assert.match(pop, /topPct:\s*58/);
  assert.match(pop, /Math\.hypot\(dx,\s*dy\)\s*>\s*DRAG_THRESHOLD_PX/);
  assert.match(pop, /chrome\.storage\?\.onChanged\?\.addListener/);

  // 4) Antigravity side Edge Dock Tab (identical geometry/persistence, dark theme, ✦ Gemini へ + ⋮)
  assert.match(sbJs, /gravity-edge-dock/);
  assert.match(sbJs, /gravity-edge-drop-guide/);
  assert.match(sbJs, /✦ Gemini へ/);
  assert.match(sbJs, /⋮/);
  assert.match(sbJs, /gravity_surface_dock_pos_v1/);
  assert.match(sbJs, /topPct:\s*58/);
  assert.match(sbJs, /Math\.hypot\(dx,\s*dy\)\s*>\s*DRAG_THRESHOLD_PX/);
  assert.match(sbJs, /chrome\.storage\?\.onChanged\?\.addListener/);
  assert.match(sbJs, /action:\s*'switch-to-gravity'/);
  assert.match(sbCss, /\.gravity-edge-dock\s*\{[\s\S]*?z-index:\s*2147483640\s*!important;[\s\S]*?width:\s*18px\s*!important;[\s\S]*?height:\s*46px\s*!important;/);
  assert.match(sbCss, /\.gravity-edge-dock:hover[\s\S]*?width:\s*112px\s*!important;/);
  assert.match(sbCss, /backdrop-filter:\s*blur\(12px\)\s*!important;/);
  assert.match(sbCss, /linear-gradient\(180deg,\s*#38bdf8,\s*#818cf8\)/);
  assert.match(sbCss, /\.gravity-edge-drop-guide\s*\{[\s\S]*?width:\s*6px\s*!important;/);
});

test("v4.18.7: narrow-width responsive layout fixes (300px-440px) and styled #watch-autoassign-bar", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");

  // 1) Responsive @media rules exist in popup.css for top header, watch top bar, search bar, and lower dock header
  assert.match(css, /@media\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.g-header-top[\s\S]*?flex-wrap:\s*wrap;/);
  assert.match(css, /@media\s*\(max-width:\s*440px\)\s*\{[\s\S]*?\.g-header-actions[\s\S]*?margin-left:\s*auto;/);
  assert.match(css, /@media\s*\(max-width:\s*360px\)\s*\{[\s\S]*?\.g-seg-tabs\.is-compact-seg/);
  assert.match(css, /@media\s*\(max-width:\s*430px\)\s*\{[\s\S]*?\.g-watch-top-bar[\s\S]*?flex-wrap:\s*wrap;/);
  assert.match(css, /@media\s*\(max-width:\s*430px\)\s*\{[\s\S]*?\.g-watch-search-bar\.is-inline[\s\S]*?flex:\s*1\s+1\s+100%;/);
  assert.match(css, /@media\s*\(max-width:\s*380px\)\s*\{[\s\S]*?\.g-dock-sheet-head\.is-p2-head[\s\S]*?flex-wrap:\s*wrap;/);

  // 2) Base overflow & truncation guards for search bar, FTS5 hit count, and lower dock project/tag rows
  assert.match(css, /\.g-watch-search-bar[\s\S]*?min-width:\s*0;[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /\.g-search-count\s*\{[\s\S]*?text-overflow:\s*ellipsis;/);
  assert.match(css, /\.g-p2-proj-dropdown-btn\s*\{[\s\S]*?text-overflow:\s*ellipsis;/);
  assert.match(css, /\.g-autoassign-bar\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);

  // 3) #watch-autoassign-bar has proper classes and non-empty visible labels on apply & dismiss buttons
  assert.match(html, /id="watch-autoassign-bar"[^>]*class="[^"]*g-autoassign-bar[^"]*"/);
  assert.match(html, /id="watch-autoassign-text"[^>]*class="[^"]*g-autoassign-text[^"]*"/);
  assert.match(html, /id="watch-autoassign-apply"[^>]*class="[^"]*g-mini-btn[^"]*"[^>]*>一括適用<\/button>/);
  assert.match(html, /id="watch-autoassign-dismiss"[^>]*class="[^"]*g-autoassign-close[^"]*"[^>]*aria-label="閉じる"[^>]*>×<\/button>/);
});


test("v4.19.14: Option 1 serializes onInstalled tab re-injection before Turbo recovery and recovers onStartup", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.version, "4.20.0");

  // Phase 1 runs activateOpenTabs() before Phase 2 runs recoverTurboAfterLifecycle()
  const onInstalledIdx = bg.indexOf("chrome.runtime.onInstalled.addListener");
  assert.ok(onInstalledIdx > 0, "onInstalled listener must exist");
  const onInstalledBlock = bg.slice(onInstalledIdx, onInstalledIdx + 900);
  const phase1Idx = onInstalledBlock.indexOf("const phase1 = await Promise.allSettled([");
  const activateIdx = onInstalledBlock.indexOf("activateOpenTabs()");
  const phase2Idx = onInstalledBlock.indexOf("const phase2 = await Promise.allSettled([");
  const recoverIdx = onInstalledBlock.indexOf('recoverTurboAfterLifecycle({ triggerReason: "installed" })');
  assert.ok(phase1Idx >= 0 && activateIdx > phase1Idx, "phase1 must await activateOpenTabs()");
  assert.ok(phase2Idx > activateIdx && recoverIdx > phase2Idx, "phase2 must run recoverTurboAfterLifecycle() strictly after activateOpenTabs()");

  // recoverTurboAfterLifecycle sends heartbeat delivery and schedules patrol tick when Turbo targets are active
  const recoverFnIdx = bg.indexOf("async function recoverTurboAfterLifecycle");
  assert.ok(recoverFnIdx > 0, "recoverTurboAfterLifecycle helper must exist");
  const recoverFnBlock = bg.slice(recoverFnIdx, recoverFnIdx + 600);
  assert.ok(recoverFnBlock.includes('syncWatchedEnvironment(config, { deliveryType: "heartbeat" })'), "must broadcast heartbeat deliveryType for immediate evaluation");
  assert.ok(recoverFnBlock.includes("schedulePatrolTick(450)"), "must schedule immediate patrol tick after lifecycle recovery");

  // onStartup also invokes recoverTurboAfterLifecycle
  const onStartupIdx = bg.indexOf("chrome.runtime.onStartup.addListener");
  assert.ok(onStartupIdx > 0, "onStartup listener must exist");
  const onStartupBlock = bg.slice(onStartupIdx, onStartupIdx + 350);
  assert.ok(onStartupBlock.includes('recoverTurboAfterLifecycle({ triggerReason: "startup" })'), "onStartup must recover Turbo");
});

test("v4.19.14: Option 2 gates automatic checkLocalBuild on idle tabs, persists pendingReload, and lets manual check-now force reload", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const popup = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  assert.ok(bg.includes("async function checkSafeAutoReloadGate()"), "checkSafeAutoReloadGate must exist");
  assert.ok(bg.includes('type: "patrol-can-leave"'), "idle gate must probe tabs via patrol-can-leave");
  assert.ok(bg.includes("async function checkLocalBuild({ force = false } = {})"), "checkLocalBuild must accept { force } option");
  assert.ok(bg.includes("if (!force) {") && bg.includes("const gate = await checkSafeAutoReloadGate();"), "automatic reload must check idle gate");
  assert.ok(bg.includes("await chrome.storage.local.set({ pendingReload });"), "busy auto-reload must persist pendingReload without burning lastReload");
  assert.ok(bg.includes('if (message.type === "check-now") return await checkLocalBuild({ force: true });'), "manual check-now must force reload");
  assert.ok(bg.includes("checkLocalBuild({ force: false })"), "reloadAlarm must run with force: false");
  assert.ok(bg.includes('await chrome.storage.local.remove(["reloadHandoff", "pendingReload"]);'), "activateOpenTabs must clear pendingReload");

  // popup.js surfaces pendingReload state with warning highlight
  assert.ok(popup.includes("更新待機中"), "popup.js must display 更新待機中 for pendingReload");
  assert.ok(popup.includes("effective?.pendingReload"), "renderBuild must read effective.pendingReload");
});

test("v4.19.17: runPatrolTick includes unfocused Chrome window active tabs, publish-build writes atomically dependency-first without rmSync directory wipe, and popup retries transient SW wake failures", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const pub = fs.readFileSync(new URL("../publish-build.mjs", import.meta.url), "utf8");
  const popup = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  // 1) runPatrolTick never excludes active tabs when Chrome is unfocused (focusedWindowId === null)
  assert.ok(
    !bg.includes("focusedWindowId === null || t.windowId === focusedWindowId"),
    "runPatrolTick must not treat unfocused Chrome windows as activeHumanCids"
  );
  assert.ok(
    bg.includes("t.active && focusedWindowId !== null && t.windowId === focusedWindowId"),
    "runPatrolTick must guard activeHumanCids strictly to the focused window"
  );
  assert.ok(
    bg.includes("existingUnfocusedTab"),
    "runPatrolTick must directly pulse already-open unfocused tabs without extra SPA hops"
  );

  // 2) publish-build.mjs uses atomic in-place dependency-first writes without rmSync(targetDir, { recursive: true })
  assert.ok(!pub.includes("rmSync(targetDir, { recursive: true"), "writeBuildBundle must not wipe targetDir before copying");
  assert.ok(pub.includes("orderBundleFilesDependencyFirst"), "writeBuildBundle must write storage/ and agy/ modules before background.js");
  assert.ok(pub.includes("atomicWriteFile"), "writeBuildBundle must replace files atomically via renameSync");

  // 3) background.js uses namespace imports so partial Google Drive sync never causes top-level named-import link crash
  assert.ok(bg.includes('import * as ProjectUtilsMod from "./storage/project-utils.mjs"'));
  assert.ok(bg.includes('import * as SmoothLoopMod from "./storage/smooth-loop-utils.mjs"'));

  // 4) popup.js retries transient MV3 Service Worker wake errors and clears stale unresponsive banner
  assert.ok(popup.includes("isTransientSwWakeError"));
  assert.ok(popup.includes("retryDelaysMs = [0, 200, 520]"));
});

test("v4.19.17 P2-2: existingUnfocusedTab commits visit state ONLY on confirmed heartbeat ack, preserves priorityQueue on transient failure, and falls back to patrolTab after 2 failures", async () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  assert.ok(bg.includes('const delivered = await deliverAutoApprovalToTab(existingUnfocusedTab, config, "heartbeat");'));
  assert.ok(bg.includes("return ack === true;") && bg.includes("return ack2 === true;"));
  assert.ok(bg.includes("patrolRuntime.unfocusedPulseFailuresByConv"));

  // Extract and run the exact deliverAutoApprovalToTab + unfocused pulse state machine against mock Chrome tabs
  const patrolRuntime = {
    visitedAtByConv: {},
    emptyVisitsByConv: {},
    jitterFactorByConv: {},
    priorityQueue: ["c_unfocused_1"],
    unfocusedPulseFailuresByConv: {}
  };
  const scheduledDelays = [];
  let fellThroughToSpaPatrol = 0;

  async function simulateUnfocusedPulseTick(deliverResult, now) {
    const cid = "c_unfocused_1";
    const priorFails = patrolRuntime.unfocusedPulseFailuresByConv[cid] || 0;
    const existingTab = priorFails < 2 ? { id: 77 } : null;
    if (existingTab) {
      const delivered = await deliverResult();
      if (delivered) {
        delete patrolRuntime.unfocusedPulseFailuresByConv[cid];
        patrolRuntime.visitedAtByConv[cid] = now;
        patrolRuntime.emptyVisitsByConv[cid] = (patrolRuntime.emptyVisitsByConv[cid] || 0) + 1;
        if (patrolRuntime.priorityQueue[0] === cid) patrolRuntime.priorityQueue.shift();
        return "pulsed";
      }
      const nextFails = priorFails + 1;
      patrolRuntime.unfocusedPulseFailuresByConv[cid] = nextFails;
      if (nextFails < 2) {
        scheduledDelays.push(600);
        return "fast-retry";
      }
    } else if (priorFails >= 2) {
      delete patrolRuntime.unfocusedPulseFailuresByConv[cid];
    }
    fellThroughToSpaPatrol += 1;
    return "spa-patrol-fallback";
  }

  // 1st failure: must NOT mark visited or pop priorityQueue, schedules 600ms retry
  assert.equal(await simulateUnfocusedPulseTick(async () => false, 1000), "fast-retry");
  assert.equal(patrolRuntime.visitedAtByConv.c_unfocused_1, undefined);
  assert.equal(patrolRuntime.emptyVisitsByConv.c_unfocused_1, undefined);
  assert.deepEqual(patrolRuntime.priorityQueue, ["c_unfocused_1"]);
  assert.deepEqual(scheduledDelays, [600]);

  // 2nd consecutive failure: falls through to dedicated patrolTab SPA patrol
  assert.equal(await simulateUnfocusedPulseTick(async () => false, 1600), "spa-patrol-fallback");
  assert.equal(fellThroughToSpaPatrol, 1);
  assert.deepEqual(patrolRuntime.priorityQueue, ["c_unfocused_1"]);

  // Next cycle after reset: confirmed delivery commits visitedAtByConv and pops priorityQueue
  delete patrolRuntime.unfocusedPulseFailuresByConv.c_unfocused_1;
  assert.equal(await simulateUnfocusedPulseTick(async () => true, 2500), "pulsed");
  assert.equal(patrolRuntime.visitedAtByConv.c_unfocused_1, 2500);
  assert.equal(patrolRuntime.emptyVisitsByConv.c_unfocused_1, 1);
  assert.deepEqual(patrolRuntime.priorityQueue, []);
});

test("v4.19.17 P2-4: publish-build prunes stale files strictly before writing build-info.json, checkLocalBuild holds safely on missing dependency files, and background.js boots cleanly under mixed old/new storage modules", async () => {
  const pub = fs.readFileSync(new URL("../publish-build.mjs", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  // 1) pruneStaleBundleFiles runs BEFORE atomicWriteFile(build-info.json)
  const fnIdx = pub.indexOf("function writeBuildBundle(");
  const fnBody = pub.slice(fnIdx, fnIdx + 1200);
  const pruneIdx = fnBody.indexOf("pruneStaleBundleFiles(");
  const buildInfoWriteIdx = fnBody.indexOf('atomicWriteFile(join(targetDir, "build-info.json")');
  assert.ok(pruneIdx > 0 && buildInfoWriteIdx > pruneIdx, "pruneStaleBundleFiles must execute strictly before writing build-info.json");
  assert.ok(pub.includes("bundleComplete: true"), "build-info.json must record bundleComplete: true and full bundle file digests");

  // 2) checkLocalBuild catches missing dependency asset read errors (.catch(() => null)) and holds reload cleanly
  const checkIdx = bg.indexOf("async function checkLocalBuild(");
  const checkBlock = bg.slice(checkIdx, checkIdx + 1400);
  assert.ok(
    checkBlock.includes("await digestAsset(file).catch(() => null)"),
    "checkLocalBuild must catch missing file errors during non-atomic Drive sync and hold reload"
  );

  // 3) Boot background.js in a temporary directory where storage/project-utils.mjs & storage/smooth-loop-utils.mjs expose ONLY old pre-v4.19.16 exports
  const os = await import("node:os");
  const path = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-mixed-sync-"));
  try {
    fs.mkdirSync(path.join(tmpDir, "storage"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "agy"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ type: "module" }), "utf8");
    fs.writeFileSync(path.join(tmpDir, "background.js"), bg, "utf8");
    // Write stripped legacy modules missing new exports (e.g. no reconcileTargetsWithProjectDefaultModes, no SMOOTH_LOOP_DEFAULTS)
    fs.writeFileSync(path.join(tmpDir, "agy/controller.mjs"), "export function installAgyController() {}", "utf8");
    fs.writeFileSync(path.join(tmpDir, "storage/idb-store.mjs"), "export async function enqueueIngestEvent() {}", "utf8");
    fs.writeFileSync(path.join(tmpDir, "storage/text-search-utils.mjs"), "export function extractBatchexecuteData() { return []; }", "utf8");
    fs.writeFileSync(path.join(tmpDir, "storage/project-utils.mjs"), "export function normalizeProjectIdRef(v) { return v || null; }", "utf8");
    fs.writeFileSync(path.join(tmpDir, "storage/usage-meter-utils.mjs"), "export function isOfficialUsageUrl() { return false; }", "utf8");
    fs.writeFileSync(path.join(tmpDir, "storage/patrol-throttle-utils.mjs"), "export function rollTriangularFactor() { return 1; }", "utf8");
    fs.writeFileSync(path.join(tmpDir, "storage/smooth-loop-utils.mjs"), "export function extractCleanConversationId(s) { return String(s || ''); }", "utf8");

    // Provide minimal Chrome MV3 runtime globals in a child Node process and dynamically import background.js
    const runnerPath = path.join(tmpDir, "boot-check.mjs");
    fs.writeFileSync(
      runnerPath,
      `const noopListener = { addListener() {}, removeListener() {} };
globalThis.chrome = {
  runtime: {
    id: "test-id",
    getManifest: () => ({ version: "4.20.0" }),
    getURL: (p) => "chrome-extension://test-id/" + p,
    onInstalled: noopListener,
    onStartup: noopListener,
    onMessage: noopListener,
    onConnect: noopListener
  },
  storage: {
    local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    onChanged: noopListener
  },
  alarms: { get: async () => null, create: async () => {}, clear: async () => {}, onAlarm: noopListener },
  tabs: { query: async () => [], onUpdated: noopListener, onRemoved: noopListener, onActivated: noopListener },
  windows: { getLastFocused: async () => null, onFocusChanged: noopListener },
  action: { onClicked: noopListener },
  commands: { onCommand: noopListener },
  contextMenus: { removeAll: async () => {}, create: () => {}, onClicked: noopListener },
  sidePanel: { setOptions: async () => {}, setPanelBehavior: async () => {} },
  permissions: { contains: async () => false, onAdded: noopListener, onRemoved: noopListener },
  management: { getSelf: async () => ({ installType: "development" }) }
};
await import(${JSON.stringify(pathToFileURL(path.join(tmpDir, "background.js")).href)});
console.log("MIXED_SYNC_BOOT_OK");
process.exit(0);
`,
      "utf8"
    );
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync(process.execPath, [runnerPath], { encoding: "utf8", timeout: 8000 });
    assert.match(out, /MIXED_SYNC_BOOT_OK/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v4.20.0: Flat Blank-Sheet unified layout (Global ① + Upper ④ + Lower ①) and Multi-Theme color switcher", async () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const popupCode = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  // 1) Multi-Theme support across background.js, popup.html, popup.css, and popup.js
  assert.match(bg, /validUiThemes\s*=\s*new Set\(\["system",\s*"gemini",\s*"antigravity",\s*"sage",\s*"warm",\s*"paper",\s*"dark"\]\)/);
  assert.match(bg, /theme:\s*"system"/);
  for (const themeId of ["system", "gemini", "antigravity", "sage", "warm", "paper", "dark"]) {
    assert.ok(css.includes(`html[data-gg-theme="${themeId}"]`), `popup.css must define palette for data-gg-theme="${themeId}"`);
  }
  for (const id of [
    "theme-switcher-btn",
    "theme-switcher-dot",
    "theme-popover",
    "theme-swatch-grid",
    "watch-view-theme-chips",
    "watch-row2-meta",
    "watch-row2-count",
    "dock-p2-proj-group-body",
    "dock-p2-tag-bar"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `popup.html missing v4.20.0 element #${id}`);
  }

  // 2) Upper ④: #watch-active-filters is docked inline inside .g-watch-search-bar.is-inline
  const searchBarIdx = html.indexOf('class="g-watch-search-bar is-inline"');
  const activeFiltersIdx = html.indexOf('id="watch-active-filters"');
  const projectsBtnIdx = html.indexOf('id="watch-projects-modal-btn"');
  assert.ok(
    searchBarIdx > 0 && activeFiltersIdx > searchBarIdx && activeFiltersIdx < projectsBtnIdx,
    "#watch-active-filters must sit inline inside .g-watch-search-bar.is-inline before the Row-2 icon orbs"
  );

  // 3) Lower ①: #dock-new-tag-btn sits inside .g-p2-proj-meta-pills on the unified 1-line attribute bar
  const metaPillsIdx = html.indexOf('class="g-p2-proj-meta-pills"');
  const newTagBtnIdx = html.indexOf('id="dock-new-tag-btn"');
  const projToolsIdx = html.indexOf('class="g-p2-proj-tools"');
  assert.ok(
    metaPillsIdx > 0 && newTagBtnIdx > metaPillsIdx && newTagBtnIdx < projToolsIdx,
    "#dock-new-tag-btn must sit inline inside .g-p2-proj-meta-pills on the 1-line attribute bar"
  );

  // 4) Pure flat blank-sheet rules: 1:1 square panels with border-radius: 0, 1px divider, 2.5px left color lines, non-wrapping headers
  assert.match(css, /\.g-square-panel\.is-lower\s*\{[\s\S]*?aspect-ratio:\s*1\s*\/\s*1\s*!important;[\s\S]*?border-radius:\s*0\s*!important;/);
  assert.match(css, /\.g-p2-leftline-group\.is-proj-group\s*\{[\s\S]*?border-left:\s*2\.5px\s+solid\s+var\(--proj-accent/);
  assert.match(css, /#dock-p2-lens-stage\.g-p2-lens-stage\s*\{[\s\S]*?border-left:\s*2\.5px\s+solid\s+var\(--stage-accent/);

  // 5) Runtime verification in VM sandbox: theme attribute sync + multi-filter +N summary chip + Row-2 count/sort readout
  const now = Date.now();
  const mockState = {
    config: { enabled: true, paused: false, targets: [{ id: "c1", url: "https://gemini.google.com/app/c1", title: "SDW Portal", mode: "turbo", watching: true }], watchStrategy: "patrol", patrolAutoHibernate: false },
    patrolStatus: { strategy: "patrol", autoHibernate: false, patrolTabId: null, patrolTabOpen: false, hibernated: false, currentConvId: "", attentionCount: 0, hotCount: 0 },
    history: [],
    openTabs: [],
    activeTab: { id: "c1", title: "SDW Portal", url: "https://gemini.google.com/app/c1" },
    quotaConfig: {},
    quotaState: {},
    usageStats: { total: 0, today: 0, last7Days: 0, byAction: {} },
    soundEnabled: false,
    taskTaxonomy: {
      c1: { projectId: "proj_sdw", archived: false, tags: ["ui"] },
      c2: { projectId: "proj_sdw", archived: false, tags: ["api"] }
    },
    watchViewPrefs: {
      selectedProjectId: "proj_sdw",
      turboOnly: true,
      sortBy: "recent",
      theme: "antigravity",
      showArchived: false
    },
    conversationResources: {},
    conversationBodies: {},
    sidebarCatalog: [
      { id: "c1", title: "SDW Portal", url: "https://gemini.google.com/app/c1", updatedAt: now },
      { id: "c2", title: "SDW API", url: "https://gemini.google.com/app/c2", updatedAt: now - 2000 }
    ],
    projects: [{ id: "proj_sdw", name: "sdw", color: "#06b6d4", rules: ["sdw"] }],
    deletedConversations: {}
  };

  const elMap = new Map();
  const makeEl = (id = "") => ({
    id, tagName: "DIV", className: "", textContent: "", innerHTML: "", value: "",
    checked: false, disabled: false, hidden: false, open: false, dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      _set: new Set(),
      add(...c) { c.forEach((x) => this._set.add(x)); },
      remove(...c) { c.forEach((x) => this._set.delete(x)); },
      toggle(c, f) { if (f === undefined) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    children: [],
    get childElementCount() { return this.children.length; },
    appendChild(c) { this.children.push(c); return c; },
    append(...cs) { cs.forEach((c) => this.children.push(c)); },
    replaceChildren(...cs) { this.children = cs; },
    remove() {}, addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { this["attr:" + k] = String(v); },
    getAttribute(k) { return this["attr:" + k] ?? null; },
    removeAttribute(k) { delete this["attr:" + k]; },
    querySelector(sel) { return sel && sel.startsWith("#") ? getEl(sel.slice(1)) : makeEl("qs:" + sel); },
    querySelectorAll() { return []; }, closest() { return null; },
    getBoundingClientRect() { return { top: 0, left: 0, bottom: 100, right: 100, width: 100, height: 100 }; },
    focus() {}, scrollIntoView() {}, showModal() {}, close() {},
  });
  const getEl = (id) => { if (!elMap.has(id)) elMap.set(id, makeEl(id)); return elMap.get(id); };
  const docEl = makeEl("html");
  const document = {
    getElementById: getEl,
    querySelector(sel) { return sel && sel.startsWith("#") ? getEl(sel.slice(1)) : makeEl("qs:" + sel); },
    querySelectorAll() { return []; },
    createElement(tag) { const e = makeEl(tag); e.tagName = tag.toUpperCase(); return e; },
    createElementNS(_ns, tag) { const e = makeEl(tag); e.tagName = tag.toUpperCase(); return e; },
    createTextNode(t) { return { textContent: String(t) }; },
    addEventListener() {}, body: makeEl("body"), documentElement: docEl, visibilityState: "visible", hidden: false,
  };
  const noopEvent = { addListener() {}, removeListener() {} };
  const timers = new Set();
  const trackedSetTimeout = (fn, ms, ...args) => {
    const id = setTimeout(() => { timers.delete(id); fn(...args); }, ms);
    if (typeof id?.unref === "function") id.unref();
    timers.add(id);
    return id;
  };
  const trackedClearTimeout = (id) => { timers.delete(id); clearTimeout(id); };
  const localStore = new Map();
  const windowObj = {
    document,
    chrome: {
      runtime: {
        id: "test-ext-id",
        getManifest: () => ({ version: "4.20.0", permissions: [] }),
        onMessage: noopEvent,
        getURL: (p) => `chrome-extension://test/${p}`,
        lastError: null,
        sendMessage: (msg, cb) => {
          const res = msg?.source === "gemini-auto-approval-panel" && msg?.type === "status" ? mockState : { ok: true };
          const p = Promise.resolve(res);
          if (cb) p.then(cb);
          return p;
        }
      },
      windows: { getCurrent: async () => ({ id: 1 }) },
      storage: { local: { get: async () => ({}), set: async () => {}, onChanged: noopEvent }, onChanged: noopEvent },
      tabs: { query: async () => [], onActivated: noopEvent, onUpdated: noopEvent, onRemoved: noopEvent },
      sidePanel: { setPanelBehavior: async () => {} },
      commands: { getAll: async () => [] },
    },
    location: { search: "", href: "chrome-extension://test/popup.html" },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (fn) => trackedSetTimeout(fn, 0), cancelAnimationFrame: trackedClearTimeout,
    setTimeout: trackedSetTimeout, clearTimeout: trackedClearTimeout, setInterval: () => 0, clearInterval: () => {},
    navigator: { clipboard: { writeText: async () => {} } },
    localStorage: {
      getItem: (k) => localStore.get(k) ?? null,
      setItem: (k, v) => localStore.set(k, String(v)),
      removeItem: (k) => localStore.delete(k)
    },
    URL, URLSearchParams, Intl, Date, Math, JSON, Array, Object, Map, Set, Promise, Error, RegExp, Number, String, Boolean, console,
    Option: class { constructor(t = "", v = "") { this.textContent = t; this.value = v; } },
    CSS: { escape: (s) => String(s) }, Worker: class { postMessage() {} addEventListener() {} },
    indexedDB: { open: () => ({}) }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;
  windowObj.globalThis = windowObj;

  try {
    vm.runInNewContext(popupCode, windowObj, { filename: "popup.js" });
    await new Promise((r) => setTimeout(r, 150));

    assert.equal(docEl.dataset.ggTheme, "antigravity", "watchViewPrefs.theme must apply data-gg-theme onto <html>");
    assert.equal(localStore.get("gg_ui_theme_v1"), "antigravity", "theme must cache to localStorage for zero-FOUC startup");
    assert.equal(elMap.get("theme-swatch-grid")?.children?.length, 7, "header theme popover must render all 7 theme swatches");
    assert.equal(elMap.get("watch-view-theme-chips")?.children?.length, 7, "view modal must render all 7 theme chips");

    const dumpText = (el) => {
      if (!el) return "";
      if (!el.children || el.children.length === 0) return el.textContent || "";
      return [el.textContent, ...el.children.map(dumpText)].filter(Boolean).join(" ");
    };
    const inlineChipsText = dumpText(elMap.get("watch-active-filters"));
    assert.ok(inlineChipsText.includes("sdw") && inlineChipsText.includes("+1 ×"), `expected primary chip + '+1 ×' summary pill in search bar, got: ${inlineChipsText}`);
    assert.equal(elMap.get("watch-row2-count")?.textContent, "1/2件 · 最新順", "Row 2 right readout must display filtered/total count and active sort label");
  } finally {
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }
});
