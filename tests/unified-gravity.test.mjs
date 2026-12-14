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

  assert.equal(manifest.version, '4.9.0');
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
