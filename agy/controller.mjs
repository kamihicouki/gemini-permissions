import {
  attachmentObservationPrefix,
  attachmentSettingsPath,
  attachmentSetupMenu,
  composerPermissions,
  discardAccountAttachments,
  discardStagedContext,
  getStaged,
  installAttachmentMessaging,
  officialHosts,
  registerComposer,
  registerSurfaceBar,
  stageContext,
  stageImageMenu,
  stageMarkdownMenu
} from './attachment.mjs';
import { captureTabContext, downloadContextFile } from './context.mjs';
import { captureMarkdown } from './markdown.mjs';
import {
  discardAccountPins,
  installPinTracking,
  pinnedPath,
  readPin,
  switchAccountContext,
  syncTabOverridesWithSurface
} from './pins.mjs';
import {
  accountPanelLock,
  accountRouteKey,
  actionClickModeKey,
  dashboard,
  gravityPanelPath,
  normalizeAccountRoute,
  normalizeRemoteLink,
  openRemote,
  panelSurfaceKey,
  preferredRemotePanel,
  remoteLinkKey,
  setSidePanelRemoteOrFallback
} from './remote.mjs';

const requestLock = (name, callback) =>
  globalThis.navigator?.locks?.request
    ? globalThis.navigator.locks.request(name, callback)
    : Promise.resolve().then(callback);

export const agyPanelChannel = 'gemini-gravity-agy';
export const gravityInitialTabKey = 'gravityInitialUiTab';

const openGravityMenuId = 'open-gravity-panel';
const openAgyRemoteMenuId = 'open-agy-remote-panel';
const accountMenuId = 'open-antigravity-account-panel';
const contextMenuId = 'page-context';
const copySelectionId = 'copy-antigravity-selection';
const copyViewportId = 'copy-antigravity-viewport';
const saveFileId = 'save-antigravity-file';
const allSitePermissions = { origins: ['http://*/*', 'https://*/*'] };

async function getSurfacePreference() {
  const data = await chrome.storage.local.get([panelSurfaceKey, actionClickModeKey]);
  const surface = data[panelSurfaceKey] === 'agy' ? 'agy' : 'gravity';
  const actionClickMode = ['last', 'gravity', 'agy'].includes(data[actionClickModeKey])
    ? data[actionClickModeKey]
    : 'last';
  return { surface, actionClickMode };
}

export async function activateGravityPanel({ tabId, initialTab } = {}) {
  await requestLock(accountPanelLock, async () => {
    const writes = { [panelSurfaceKey]: 'gravity' };
    if (initialTab) writes[gravityInitialTabKey] = initialTab;
    await chrome.storage.local.set(writes);
    await chrome.sidePanel.setOptions({ path: gravityPanelPath, enabled: true });
    await syncTabOverridesWithSurface(gravityPanelPath, { surface: 'gravity' });
    if (Number.isInteger(tabId)) {
      const pin = await readPin(tabId);
      if (pin) {
        await chrome.sidePanel.setOptions({ tabId, path: gravityPanelPath, enabled: true }).catch(() => {});
      }
    }
  });
}

export async function activateAgyRemotePanel({ windowId, tabId, chooseAgain = false, screen } = {}) {
  await registerSurfaceBar().catch(() => {});
  return requestLock(accountPanelLock, async () => {
    const saved = await chrome.storage.local.get(remoteLinkKey);
    const savedRemote = normalizeRemoteLink(saved[remoteLinkKey]);
    const preferred = await preferredRemotePanel(chrome);
    const url = chooseAgain && preferred === savedRemote ? dashboard : preferred;
    const outcome = await setSidePanelRemoteOrFallback(chrome, url, windowId, { reset: chooseAgain, screen });
    if (outcome.mode === 'panel') {
      await chrome.storage.local.set({ [panelSurfaceKey]: 'agy' });
      await syncTabOverridesWithSurface(url, { surface: 'agy' });
      if (Number.isInteger(tabId)) {
        const pin = await readPin(tabId);
        if (pin && !chooseAgain) {
          await chrome.sidePanel.setOptions({
            tabId,
            path: pinnedPath(pin.url, pin.token),
            enabled: true
          }).catch(() => {});
        }
      }
    } else {
      await chrome.storage.local.set({ [panelSurfaceKey]: 'gravity' });
    }
    return outcome;
  });
}

async function copyPageContext(tab, includeViewport) {
  let copied = false;
  try {
    const context = await captureTabContext(chrome, tab, includeViewport);
    if (context) {
      await navigator.clipboard.writeText(context.text);
      copied = true;
    }
  } catch {
    // The source may have navigated, closed, or disallowed script injection.
  }
  const tabId = tab.id;
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: copied ? '✓' : '!' }),
    chrome.action.setTitle({
      tabId,
      title: copied
        ? '資料をコピーしました。公式 Antigravity の入力欄に貼り付けてください。'
        : '資料をコピーできませんでした。'
    }),
  ]);
}

async function savePageContext(tab) {
  try {
    const context = await captureTabContext(chrome, tab, true);
    if (!context?.documentId) return;
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [context.documentId] },
      func: downloadContextFile,
      args: [context.text],
    });
  } catch {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' }).catch(() => {});
  }
}

export async function openAccountPanel(tab, pageUrl) {
  const path = normalizeAccountRoute(tab.url);
  if (!path || (pageUrl && pageUrl !== path) || !tab.active ||
      tab.pendingUrl || !Number.isInteger(tab.windowId)) return;

  const opened = chrome.sidePanel.open({ windowId: tab.windowId });
  try {
    await opened;
    await requestLock(accountPanelLock, () => switchAccountContext(async () => {
      const current = await chrome.tabs.get(tab.id);
      if (!current.active || current.url !== path || current.pendingUrl || current.windowId !== tab.windowId) {
        throw new Error('切り替え元の公式タブが変わりました。');
      }
      const { [accountRouteKey]: previous } = await chrome.storage.session.get(accountRouteKey);
      const { path: previousPath } = await chrome.sidePanel.getOptions({});
      await discardAccountAttachments();
      await discardAccountPins(path);
      await chrome.storage.session.set({ [accountRouteKey]: path });
      try {
        if (previousPath === path) await chrome.sidePanel.setOptions({ path: gravityPanelPath });
        await chrome.sidePanel.setOptions({ path });
        if (chrome.storage?.local?.set) {
          await chrome.storage.local.set({ [panelSurfaceKey]: 'agy' });
        }
        await syncTabOverridesWithSurface(path, { surface: 'agy' });
      } catch (error) {
        if (previous) await chrome.storage.session.set({ [accountRouteKey]: previous });
        else await chrome.storage.session.remove(accountRouteKey);
        if (previousPath) await chrome.sidePanel.setOptions({ path: previousPath });
        throw error;
      }
    }));
    await Promise.allSettled([
      chrome.action.setBadgeText({ tabId: tab.id, text: '' }),
      chrome.action.setTitle({ tabId: tab.id, title: 'Gemini Gravity in Chrome' }),
    ]);
  } catch {
    await Promise.allSettled([
      chrome.action.setBadgeText({ tabId: tab.id, text: '!' }),
      chrome.action.setTitle({ tabId: tab.id, title: 'アカウントを切り替えられませんでした。公式タブを開き直してお試しください。' }),
    ]);
  }
}

async function readAgyDiagnosticsState(windowId) {
  const [
    localData,
    sessionAccount,
    tabsPerm,
    outerPerm,
    rendererPerm,
    allSitesPerm,
    registered,
    observations,
    staged
  ] = await Promise.all([
    chrome.storage.local.get([remoteLinkKey, panelSurfaceKey, actionClickModeKey]),
    chrome.storage.session.get(accountRouteKey),
    chrome.permissions.contains({ permissions: composerPermissions.permissions }),
    ...officialHosts.map(origin => chrome.permissions.contains({ origins: [origin] })),
    chrome.permissions.contains(allSitePermissions),
    chrome.scripting.getRegisteredContentScripts({ ids: ['agy-context-composer'] }).catch(() => []),
    chrome.storage.session.get(['outer', 'renderer'].map(id => attachmentObservationPrefix + id)),
    Number.isInteger(windowId) ? getStaged(windowId) : Promise.resolve(null)
  ]);

  const savedRemoteLink = normalizeRemoteLink(localData[remoteLinkKey]);
  const accountRoute = normalizeAccountRoute(sessionAccount[accountRouteKey]);
  const preferredUrl = accountRoute ?? savedRemoteLink ?? dashboard;
  const surface = localData[panelSurfaceKey] === 'agy' ? 'agy' : 'gravity';
  const actionClickMode = ['last', 'gravity', 'agy'].includes(localData[actionClickModeKey])
    ? localData[actionClickModeKey]
    : 'last';

  return {
    savedRemoteLink,
    accountRoute,
    preferredUrl,
    surface,
    actionClickMode,
    staged: staged ? {
      format: staged.format,
      title: staged.title,
      sourceUrl: staged.sourceUrl,
      name: staged.name,
      expires: staged.expires
    } : null,
    permissions: {
      tabs: Boolean(tabsPerm),
      outer: Boolean(outerPerm),
      renderer: Boolean(rendererPerm),
      allSites: Boolean(allSitesPerm),
      registered: registered.length > 0,
      composerReady: Boolean(tabsPerm && outerPerm && rendererPerm && registered.length > 0)
    },
    observations: {
      outer: observations[attachmentObservationPrefix + 'outer'] ?? null,
      renderer: observations[attachmentObservationPrefix + 'renderer'] ?? null
    }
  };
}

export async function createAgyContextMenus() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: openGravityMenuId,
    title: '← Gemini Gravity 管理パネルへ戻る',
    contexts: ['action']
  });
  chrome.contextMenus.create({
    id: openAgyRemoteMenuId,
    title: 'Antigravity 公式サイドパネルを開く',
    contexts: ['action']
  });
  chrome.contextMenus.create({
    id: accountMenuId,
    title: 'このアカウントでサイドパネルを開く',
    contexts: ['page', 'action'],
    documentUrlPatterns: ['https://antigravity.google.com/u/*/remote', 'https://antigravity.google.com/u/*/'],
  });
  chrome.contextMenus.create({
    id: contextMenuId,
    title: '接続先・資料プレビュー (AGY タブ)',
    contexts: ['action']
  });
  chrome.contextMenus.create({
    id: attachmentSetupMenu,
    title: 'ワンタッチ連携の設定・診断',
    contexts: ['action']
  });

  const documentUrlPatterns = ['http://*/*', 'https://*/*'];
  chrome.contextMenus.create({
    id: stageMarkdownMenu,
    title: 'Antigravity にページ本文を渡す',
    contexts: ['page', 'selection'],
    documentUrlPatterns,
  });
  chrome.contextMenus.create({
    id: stageImageMenu,
    title: 'Antigravity に表示範囲の画像を渡す',
    contexts: ['page', 'selection'],
    documentUrlPatterns,
  });
  chrome.contextMenus.create({
    id: copySelectionId,
    title: '選択範囲とページ情報を Antigravity 用にコピー',
    contexts: ['selection'],
    documentUrlPatterns,
  });
  chrome.contextMenus.create({
    id: copyViewportId,
    title: '表示中のページ資料を Antigravity 用にコピー',
    contexts: ['page', 'selection'],
    documentUrlPatterns,
  });
  chrome.contextMenus.create({
    id: saveFileId,
    title: 'ページ資料を Antigravity 添付用ファイルに保存',
    contexts: ['page', 'selection'],
    documentUrlPatterns,
  });
}

export async function configurePanelOnStartup() {
  await registerComposer().catch(console.error);
  const { surface, actionClickMode } = await getSurfacePreference();
  const targetSurface = actionClickMode === 'last' ? surface : actionClickMode;
  if (targetSurface === 'agy') {
    await activateAgyRemotePanel({}).catch(() => activateGravityPanel());
  } else {
    await activateGravityPanel();
  }
}

export async function initializeAgyOnInstalled() {
  await chrome.storage.session.remove(['outer', 'renderer'].map(frame => attachmentObservationPrefix + frame)).catch(console.error);
  await createAgyContextMenus().catch(console.error);
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);
  await configurePanelOnStartup().catch(console.error);
}

export async function initializeAgyOnStartup() {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);
  await configurePanelOnStartup().catch(console.error);
}

export function installAgyController() {
  installAttachmentMessaging({
    onSwitchToGravity: async (targetTab) => {
      await activateGravityPanel({ initialTab: targetTab || 'watch' });
    }
  });
  installPinTracking(discardStagedContext, {
    getActiveSurface: async () => (await getSurfacePreference()).surface
  });

  chrome.action.onClicked.addListener((tab) => {
    const tabId = tab?.id;
    const windowId = tab?.windowId;
    void Promise.any([
      chrome.sidePanel.open({ windowId }),
      ...(Number.isInteger(tabId) ? [chrome.sidePanel.open({ tabId })] : [])
    ]).catch(console.error);
    void (async () => {
      const { surface, actionClickMode } = await getSurfacePreference();
      const target = actionClickMode === 'last' ? surface : actionClickMode;
      if (target === 'agy') {
        await activateAgyRemotePanel({ windowId, tabId });
      } else {
        await activateGravityPanel({ tabId });
      }
    })().catch(console.error);
  });

  chrome.contextMenus.onClicked.addListener(async ({ menuItemId, pageUrl }, tab) => {
    if (menuItemId === openGravityMenuId) {
      if (tab?.windowId != null) {
        void chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
      }
      await activateGravityPanel({ tabId: tab?.id });
      return;
    }
    if (menuItemId === openAgyRemoteMenuId) {
      if (tab?.windowId != null) {
        void chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
      }
      await activateAgyRemotePanel({ windowId: tab?.windowId, tabId: tab?.id });
      return;
    }
    if (tab?.id == null) return;
    if (menuItemId === accountMenuId) return openAccountPanel(tab, pageUrl);
    if (menuItemId === attachmentSetupMenu) {
      await chrome.tabs.create({ windowId: tab.windowId, url: chrome.runtime.getURL(attachmentSettingsPath) });
      return;
    }
    if (menuItemId === stageMarkdownMenu || menuItemId === stageImageMenu) {
      try {
        await requestLock('agy-stage-' + tab.windowId, () =>
          stageContext(tab, menuItemId === stageImageMenu ? 'image' : 'markdown'));
        await chrome.action.setBadgeText({ tabId: tab.id, text: '＋' });
        await chrome.action.setTitle({ tabId: tab.id, title: '資料を用意しました。下書きへの追加はまだ行われていません。' });
      } catch (error) {
        await Promise.allSettled([
          chrome.action.setBadgeText({ tabId: tab.id, text: '!' }),
          chrome.action.setTitle({ tabId: tab.id, title: error.message }),
        ]);
      }
      return;
    }
    if (menuItemId === copySelectionId || menuItemId === copyViewportId) {
      await requestLock('agy-page-context-copy', () => copyPageContext(tab, menuItemId === copyViewportId));
      return;
    }
    if (menuItemId === saveFileId) {
      await savePageContext(tab);
      return;
    }
    if (menuItemId === contextMenuId && tab.windowId != null) {
      try {
        const opened = chrome.sidePanel.open({ windowId: tab.windowId });
        await activateGravityPanel({ tabId: tab.id, initialTab: 'agy' });
        await opened;
      } catch (error) {
        console.error('Could not open AGY tab in the side panel', error);
      }
    }
  });


  if (chrome.commands?.onCommand) {
    chrome.commands.onCommand.addListener((command, tab) => {
      if (command !== 'toggle-gravity-surface') return;
      void (async () => {
        const { surface } = await getSurfacePreference();
        const windowId = tab?.windowId;
        const tabId = tab?.id;
        if (surface === 'agy') {
          await activateGravityPanel({ tabId });
        } else {
          await activateAgyRemotePanel({ windowId, tabId });
        }
      })().catch(console.error);
    });
  }

  chrome.permissions.onRemoved.addListener(() => { registerComposer().catch(console.error); });
  if (chrome.permissions.onAdded) {
    chrome.permissions.onAdded.addListener(() => { registerComposer().catch(console.error); });
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.source !== agyPanelChannel) return false;
    (async () => {
      const windowId = Number.isInteger(message.windowId) ? message.windowId : undefined;
      if (message.type === 'get-state') {
        return await readAgyDiagnosticsState(windowId);
      }
      if (message.type === 'consume-initial-tab') {
        const data = await chrome.storage.local.get(gravityInitialTabKey);
        const tab = data[gravityInitialTabKey] || null;
        if (tab) await chrome.storage.local.remove(gravityInitialTabKey);
        return { tab };
      }
      if (message.type === 'save-remote-link') {
        const raw = typeof message.value === 'string' ? message.value.trim() : '';
        if (!raw) {
          await chrome.storage.local.remove(remoteLinkKey);
          return await readAgyDiagnosticsState(windowId);
        }
        const normalized = normalizeRemoteLink(raw);
        if (!normalized) {
          throw new Error('公式 Remote Control の端末または会話の URL (https://antigravity.google.com/r/...) を入力してください。');
        }
        await chrome.storage.local.set({ [remoteLinkKey]: normalized });
        return await readAgyDiagnosticsState(windowId);
      }
      if (message.type === 'clear-account-route') {
        await chrome.storage.session.remove(accountRouteKey);
        return await readAgyDiagnosticsState(windowId);
      }
      if (message.type === 'set-action-click-mode') {
        const mode = ['last', 'gravity', 'agy'].includes(message.mode) ? message.mode : 'last';
        await chrome.storage.local.set({ [actionClickModeKey]: mode });
        return await readAgyDiagnosticsState(windowId);
      }
      if (message.type === 'open-remote') {
        const mode = ['panel', 'split', 'tab', 'window'].includes(message.mode) ? message.mode : 'panel';
        const chooseAgain = message.chooseAgain === true;
        if (mode === 'panel') {
          let activeTabId;
          if (Number.isInteger(windowId)) {
            const [activeTab] = await chrome.tabs.query({ active: true, windowId }).catch(() => []);
            activeTabId = activeTab?.id;
          }
          const outcome = await activateAgyRemotePanel({
            windowId,
            tabId: activeTabId,
            chooseAgain,
            screen: message.screen
          });
          return { ok: true, outcome, state: await readAgyDiagnosticsState(windowId) };
        }
        const saved = await chrome.storage.local.get(remoteLinkKey);
        const savedRemote = normalizeRemoteLink(saved[remoteLinkKey]);
        const url = chooseAgain ? dashboard : (savedRemote ?? dashboard);
        await requestLock('agy-remote-view', () =>
          openRemote(chrome, url, mode, windowId, { reset: chooseAgain, screen: message.screen }));
        return { ok: true, outcome: { mode, fallback: false, url }, state: await readAgyDiagnosticsState(windowId) };
      }
      if (message.type === 'open-attachment-settings') {
        await chrome.tabs.create({
          ...(Number.isInteger(windowId) ? { windowId } : {}),
          url: chrome.runtime.getURL(attachmentSettingsPath)
        });
        return { ok: true };
      }
      if (message.type === 'sync-composer') {
        const registered = await registerComposer();
        return { ok: true, registered, state: await readAgyDiagnosticsState(windowId) };
      }
      if (message.type === 'capture-active-context') {
        if (!Number.isInteger(windowId)) throw new Error('対象ウィンドウを特定できませんでした。');
        const [tab] = await chrome.tabs.query({ active: true, windowId });
        if (!tab) throw new Error('表示中のタブが見つかりません。');
        const format = message.format === 'markdown' ? 'markdown' : 'text';
        const result = format === 'markdown'
          ? await captureMarkdown(chrome, tab)
          : await captureTabContext(chrome, tab, message.includeViewport === true);
        if (!result) {
          throw new Error('このページからは資料を取得できません（通常の HTTP/HTTPS ページを開いてください）。');
        }
        return { ok: true, text: result.text, title: tab.title || '' };
      }
      if (message.type === 'stage-active-context') {
        if (!Number.isInteger(windowId)) throw new Error('対象ウィンドウを特定できませんでした。');
        const [tab] = await chrome.tabs.query({ active: true, windowId });
        if (!tab) throw new Error('表示中のタブが見つかりません。');
        const format = message.format === 'image' ? 'image' : 'markdown';
        const entry = await requestLock('agy-stage-' + windowId, () => stageContext(tab, format));
        await chrome.action.setBadgeText({ tabId: tab.id, text: '＋' }).catch(() => {});
        return {
          ok: true,
          staged: { format: entry.format, title: entry.title, name: entry.name },
          state: await readAgyDiagnosticsState(windowId)
        };
      }
      throw new Error('未対応の AGY 操作です。');
    })().then(respond, (error) => respond({ ok: false, error: error?.message || String(error) }));
    return true;
  });
}
