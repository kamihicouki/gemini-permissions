import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installAgyController } from '../agy/controller.mjs';
import { accountRouteKey, dashboard, gravityPanelPath } from '../agy/remote.mjs';

test('the account menu switches the global panel only from the active official account tab and preserves enabled:true on unpinned tabs', async () => {
  const menuId = 'open-antigravity-account-panel';
  const { contextMenus, action, runtime, windows, tabs, permissions, sidePanel } =
    Object.fromEntries(['contextMenus', 'action', 'runtime', 'windows', 'tabs', 'permissions', 'sidePanel']
      .map(name => [name, {}]));
  const event = { addListener() {} };
  let menuClick;
  contextMenus.onClicked = { addListener: listener => { menuClick = listener; } };
  windows.onRemoved = windows.onFocusChanged = event;
  tabs.onActivated = tabs.onUpdated = tabs.onDetached = tabs.onAttached = tabs.onRemoved = event;
  permissions.onRemoved = permissions.onAdded = runtime.onInstalled = runtime.onStartup = runtime.onMessage = event;
  sidePanel.onClosed = action.onClicked = event;
  action.setBadgeText = action.setTitle = async () => {};

  const routeA = dashboard + 'u/0/';
  const routeB = dashboard + 'u/3/remote';
  let active = { id: 3, windowId: 4, url: routeB, active: true };
  let path = routeA;
  const calls = [];
  tabs.get = async id => id === active.id ? active : { id };
  sidePanel.open = async options => { calls.push(options); };
  sidePanel.getOptions = async () => ({ path });
  sidePanel.setOptions = async options => {
    calls.push(options);
    if (options.tabId == null) path = options.path ?? path;
  };
  const localState = {};
  const state = {
    [accountRouteKey]: routeA,
    'agy-conversation-pin-12': { url: dashboard + 'r/fixture', token: 'previous' },
    'agy-staged-context-4': { text: 'previous account only' },
    other: 'preserved',
  };
  const storage = {
    local: {
      get: async key => ({ [key]: localState[key] }),
      set: async entries => { Object.assign(localState, entries); },
    },
    session: {
      getKeys: async () => Object.keys(state),
      get: async key => ({ [key]: state[key] }),
      set: async entries => { Object.assign(state, entries); },
      remove: async key => {
        if (Array.isArray(key)) key.forEach(k => delete state[k]);
        else delete state[key];
      },
    }
  };
  globalThis.chrome = { contextMenus, action, runtime, windows, tabs, permissions, sidePanel, storage };
  try {
    installAgyController();
    const select = (tab, pageUrl = tab.url) => menuClick({ menuItemId: menuId, pageUrl }, tab);

    await select({ ...active, url: 'https://accounts.google.com/AccountChooser' });
    await select(active, routeA);
    await select({ ...active, active: false });
    assert.deepEqual(calls, []);

    await select(active);
    assert.deepEqual(calls[0], { windowId: 4 });
    assert.deepEqual(calls[1], { tabId: 12, path: routeB, enabled: true });
    assert.equal(path, routeB);
    assert.equal(state[accountRouteKey], routeB);
    assert.equal(state['agy-conversation-pin-12'], undefined);
    assert.equal(state['agy-staged-context-4'], undefined);
    assert.equal(state.other, 'preserved');

    active = { ...active, url: routeA };
    await select(active);
    assert.equal(path, routeA);
    assert.equal(state[accountRouteKey], routeA);

    calls.length = 0;
    await select(active);
    assert.ok(calls.some(c => c.path === gravityPanelPath));
    assert.equal(path, routeA);

    const changedTab = { ...active, url: routeB };
    await select(changedTab);
    assert.equal(path, routeA);
    assert.equal(state[accountRouteKey], routeA);
  } finally {
    delete globalThis.chrome;
  }
});
