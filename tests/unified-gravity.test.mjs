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

  assert.equal(manifest.version, '4.11.0');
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

  assert.equal(manifest.version, "4.11.0");
  assert.equal(pkg.version, "4.11.0");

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
