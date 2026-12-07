import { captureMarkdown } from './markdown.mjs';
import { isSwitchingAccount, panelPin, rememberPanelPin, sourceEpoch, togglePin } from './pins.mjs';

const requestLock = (name, callback) =>
  globalThis.navigator?.locks?.request
    ? globalThis.navigator.locks.request(name, callback)
    : Promise.resolve().then(callback);

const officialOrigin = 'https://antigravity.google.com';
const rendererOrigin = 'https://antigravity.static.usercontent.goog';
const leaseMs = 60_000;
const stagedMs = 5 * 60_000;
const leases = new Map();

export const officialHosts = [officialOrigin + '/*', rendererOrigin + '/*'];
export const composerPermissions = { origins: officialHosts, permissions: ['tabs'] };
export const attachmentObservationPrefix = 'agy-attachment-observation-';
export const attachmentSetupMenu = 'configure-antigravity-attachments';
export const stageMarkdownMenu = 'stage-antigravity-markdown';
export const stageImageMenu = 'stage-antigravity-image';
export const composerScriptPath = 'agy/composer.js';
export const composerStylePath = 'agy/composer-menu.css';
export const surfaceBarScriptPath = 'agy/surface-bar.js';
export const surfaceBarStylePath = 'agy/surface-bar.css';
export const attachmentSettingsPath = 'agy/attachment-settings.html';

let switchToGravityHandler = null;

export function sourceHost(value) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol) ||
      [officialOrigin, rendererOrigin].includes(url.origin)) return null;
  return url.protocol + '//' + url.hostname + '/*';
}

export async function registerSurfaceBar() {
  return requestLock('agy-surface-bar-registration', async () => {
    if (!chrome.scripting?.registerContentScripts) return false;
    const id = 'agy-surface-bar';
    const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] }).catch(() => []);
    const granted = await chrome.permissions.contains({ origins: [officialOrigin + '/*'] }).catch(() => false);
    if (!granted) {
      if (existing) await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
      return false;
    }
    const js = [surfaceBarScriptPath];
    const css = [surfaceBarStylePath];
    if (!existing) {
      await chrome.scripting.registerContentScripts([{
        id, matches: [officialOrigin + '/*'], js, css, allFrames: false,
        runAt: 'document_idle', persistAcrossSessions: true,
      }]);
    } else if (existing.css?.join() !== css.join() || existing.js?.join() !== js.join()) {
      await chrome.scripting.updateContentScripts([{ id, js, css }]);
    }
    return true;
  });
}

export async function registerComposer() {
  await registerSurfaceBar().catch(console.error);
  return requestLock('agy-composer-registration', async () => {
    const id = 'agy-context-composer';
    const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (!await chrome.permissions.contains(composerPermissions)) {
      if (existing) await chrome.scripting.unregisterContentScripts({ ids: [id] });
      return false;
    }
    const css = [composerStylePath];
    const js = [composerScriptPath];
    if (!existing) {
      await chrome.scripting.registerContentScripts([{
        id, matches: officialHosts, js, css, allFrames: true,
        runAt: 'document_idle', persistAcrossSessions: true,
      }]);
    } else if (existing.css?.join() !== css.join() || existing.js?.join() !== js.join()) {
      await chrome.scripting.updateContentScripts([{ id, js, css }]);
    }
    return true;
  });
}

function isPanelSender(sender) {
  if (sender.id !== chrome.runtime.id || (sender.tab?.id != null && sender.tab.id !== -1)) return false;
  try {
    const origin = new URL(sender.url).origin;
    return origin === sender.origin && [officialOrigin, rendererOrigin].includes(origin);
  } catch {
    return false;
  }
}

export async function focusedSource({ passive = false } = {}) {
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  if (win.id == null) throw new Error('Chrome の対象ウィンドウを選んでください。');
  if (!win.focused && !passive) {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (windows.length !== 1 || windows[0].id !== win.id) {
      throw new Error('Chrome の対象ウィンドウを選んでください。');
    }
  }
  const [tab] = await chrome.tabs.query({ windowId: win.id, active: true });
  return { windowId: win.id, tab };
}

const stagedPrefix = 'agy-staged-context-';
export const stagedKey = windowId => stagedPrefix + windowId;

export async function discardAccountAttachments() {
  leases.clear();
  const keys = (await chrome.storage.session.getKeys()).filter(key => key.startsWith(stagedPrefix));
  await Promise.all(keys.map(key => requestLock('agy-stage-' + key.slice(stagedPrefix.length),
    () => chrome.storage.session.remove(key))));
}

export async function discardStagedContext(tabId, windowId) {
  await requestLock('agy-stage-' + windowId, async () => {
    const key = stagedKey(windowId);
    const { [key]: staged } = await chrome.storage.session.get(key);
    if (staged?.tabId === tabId) await chrome.storage.session.remove(key);
  });
}

export async function getStaged(windowId) {
  const key = stagedKey(windowId);
  const { [key]: staged } = await chrome.storage.session.get(key);
  if (!staged || staged.expires > Date.now()) return staged;
  await chrome.storage.session.remove(key);
  return null;
}

const tabReferenceKey = tabId => 'agy-source-tab-' + tabId;

async function identifyCapture(tab, context, format) {
  const key = tabReferenceKey(tab.id);
  const tabReference = await requestLock(key, async () => {
    const { [key]: existing } = await chrome.storage.session.get(key);
    if (existing) return existing;
    const created = crypto.randomUUID().slice(0, 8);
    await chrome.storage.session.set({ [key]: created });
    return created;
  });
  const captureReference = crypto.randomUUID().slice(0, 8);
  const name = `chrome-page-${tabReference}-${captureReference}.${format === 'image' ? 'png' : 'md'}`;
  if (format === 'image') return { ...context, name };
  const [introduction, ...body] = context.text.split('\n\n');
  const metadata = [
    `> 元タブ ID: agy-tab-${tabReference}`,
    `> 参照 ID: agy-page-${captureReference}`,
    `> 取得日時: ${new Date().toISOString()}`,
  ].join('\n');
  return { ...context, name, text: [introduction, [metadata, ...body].join('\n')].join('\n\n') };
}

export async function stageContext(tab, format) {
  if (isSwitchingAccount()) throw new Error('アカウントを切り替えています。');
  if (!sourceHost(tab?.url)) throw new Error('このページは添付できません。');
  const epoch = sourceEpoch(tab.windowId);
  const context = format === 'image' ? await captureImage(tab) : await captureMarkdown(chrome, tab);
  if (!context) throw new Error('ページ資料を取得できませんでした。');
  const identified = await identifyCapture(tab, context, format);
  if (epoch !== sourceEpoch(tab.windowId)) throw new Error('元のページが切り替わりました。');
  const entry = {
    ...identified, id: crypto.randomUUID(), format, tabId: tab.id, sourceUrl: tab.url,
    title: context.title || tab.title || 'ページ資料',
    expires: Date.now() + stagedMs,
  };
  await chrome.storage.session.set({ [stagedKey(tab.windowId)]: entry });
  return entry;
}

async function captureImage(tab) {
  let switched = false;
  const onActivated = ({ windowId, tabId }) => {
    if (windowId === tab.windowId && tabId !== tab.id) switched = true;
  };
  const onUpdated = (tabId, change) => {
    if (tabId === tab.id && (change.url || change.status === 'loading')) switched = true;
  };
  chrome.tabs.onActivated.addListener(onActivated);
  chrome.tabs.onUpdated.addListener(onUpdated);
  let dataUrl;
  try {
    const before = await chrome.tabs.get(tab.id);
    if (!before.active || before.url !== tab.url || before.windowId !== tab.windowId) {
      throw new Error('元のタブが切り替わりました。');
    }
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    const after = await chrome.tabs.get(tab.id);
    if (switched || !after.active || after.url !== tab.url || after.windowId !== tab.windowId) {
      throw new Error('撮影中にタブが切り替わりました。');
    }
  } finally {
    chrome.tabs.onActivated.removeListener(onActivated);
    chrome.tabs.onUpdated.removeListener(onUpdated);
  }
  if (!dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > 4_000_000) {
    throw new Error('画像が大きすぎます。Chrome のウィンドウを小さくして再度お試しください。');
  }
  return { dataUrl, name: 'antigravity-page-context.png' };
}

async function recordPanelObservation(message, sender) {
  if (sender.id !== chrome.runtime.id) return { ok: false };
  const origin = new URL(sender.url).origin;
  const frame = origin === officialOrigin ? 'outer' : origin === rendererOrigin ? 'renderer' : null;
  if (!frame) return { ok: false };
  const status = isPanelSender(sender)
    ? message.state
    : (sender.tab?.id != null && sender.tab.id !== -1 ? 'ordinary-tab' : 'rejected-origin');
  if (!['connected', 'unexpected-frame', 'needs-permission', 'no-editor', 'editor-ready',
    'capture-start', 'draft-added', 'failed', 'ordinary-tab', 'rejected-origin'].includes(status)) return { ok: false };
  if (status !== 'ordinary-tab') {
    const observation = { status, at: Date.now() };
    const { visible, matched } = message.editorCounts ?? {};
    if (Number.isSafeInteger(visible) && Number.isSafeInteger(matched) &&
        visible >= matched && matched >= 0 && visible <= 1000) {
      observation.editorCounts = { visible, matched };
    }
    await chrome.storage.session.set({ [attachmentObservationPrefix + frame]: observation });
  }
  return { ok: true };
}

async function handlePanelRequest(message, sender) {
  if (message.action === 'is-sidepanel') return { ok: true, sidePanel: isPanelSender(sender) };
  if (message.action === 'observe') return recordPanelObservation(message, sender);
  if (isSwitchingAccount()) throw new Error('アカウントを切り替えています。');
  if (!isPanelSender(sender)) throw new Error('公式サイドパネルで操作してください。');
  if (message.action === 'switch-to-gravity') {
    if (!switchToGravityHandler) throw new Error('管理パネルへの切り替えが初期化されていません。');
    await switchToGravityHandler(message.targetTab || 'watch');
    return { ok: true };
  }
  if (message.action === 'pin-toggle') return togglePin(message.view, sender);
  if (!await chrome.permissions.contains(composerPermissions)) {
    return { ok: false, denied: true, error: '拡張の設定で公式 Add context の添付を有効にしてください。' };
  }
  if (message.action === 'available') return { ok: true };
  const { windowId, tab } = await focusedSource({ passive: message.action === 'pin-state' });
  if (message.action === 'pin-state') return rememberPanelPin(tab, message.view, sender);
  const epoch = sourceEpoch(windowId);
  const { pin, route } = await panelPin(tab, message.view, sender);
  const stored = await getStaged(windowId);
  const staged = stored?.tabId === tab?.id && stored?.sourceUrl === tab?.url ? stored : null;
  const now = Date.now();

  if (isSwitchingAccount() || epoch !== sourceEpoch(windowId)) {
    throw new Error('表示が切り替わりました。Add Context を開き直してください。');
  }

  if (message.action === 'list') {
    for (const [key, lease] of leases) {
      if (lease.expires <= now || leases.size > 64) leases.delete(key);
    }
    const sourceKey = crypto.randomUUID();
    const host = sourceHost(tab?.url);
    leases.set(sourceKey, {
      windowId, tabId: tab?.id, url: tab?.url, stagedId: staged?.id, epoch,
      conversation: route?.url, pinToken: pin?.token,
      senderUrl: sender.url, senderDocumentId: sender.documentId, documentKey: message.view?.documentKey,
      expires: now + leaseMs,
    });
    return {
      ok: true, sourceKey, active: Boolean(host),
      staged: Boolean(staged), stagedImage: staged?.format === 'image',
    };
  }

  const lease = leases.get(message.sourceKey);
  if (!lease || lease.expires <= now || lease.windowId !== windowId ||
      lease.senderUrl !== sender.url || lease.senderDocumentId !== sender.documentId ||
      lease.documentKey !== message.view?.documentKey ||
      lease.tabId !== tab?.id || lease.url !== tab?.url || lease.epoch !== epoch || epoch !== sourceEpoch(windowId) ||
      lease.conversation !== route?.url || lease.pinToken !== pin?.token) {
    leases.delete(message.sourceKey);
    throw new Error('Add context を開き直して添付先を確認してください。');
  }
  if (message.action === 'verify' && lease.taken) {
    leases.delete(message.sourceKey);
    return { ok: true };
  }
  if (message.action !== 'take' || lease.taken || !['active', 'staged'].includes(message.source) ||
      !['markdown', 'image'].includes(message.format)) throw new Error('添付操作が不明です。');
  lease.taken = true;
  if (message.source === 'staged') {
    if (!staged || staged.id !== lease.stagedId || staged.format !== message.format) {
      throw new Error('用意したページ資料が変わりました。Add context を開き直してください。');
    }
    return { ok: true, text: staged.text, dataUrl: staged.dataUrl, name: staged.name };
  }

  if (message.format !== 'markdown') throw new Error('この操作では本文を取得できます。');
  return captureActiveMarkdown(windowId, tab);
}

async function captureActiveMarkdown(windowId, tab) {
  const host = sourceHost(tab?.url);
  if (!host) throw new Error('このタブの本文は取得できません。閲覧中の Web ページを選んでください。');
  const hasSiteGrant = await chrome.permissions.contains({ origins: [host] });
  const assertSameSource = async () => {
    const source = await focusedSource();
    if (source.windowId !== windowId || source.tab?.id !== tab.id ||
        source.tab.url !== tab.url) throw new Error('元のページが切り替わりました。');
  };
  await assertSameSource();
  let context;
  try {
    context = await captureMarkdown(chrome, tab);
  } catch (error) {
    await assertSameSource();
    if (hasSiteGrant || /chrome-error|chromewebdata/i.test(error.message) ||
        !/cannot access contents of (the page|url)|host permission|must request permission/i.test(error.message)) throw error;
    await openSiteGrant(windowId, host);
    throw new Error('初回だけ、設定タブでサイトを許可してください。元のページに戻って Add context から選んでください。');
  }
  await assertSameSource();
  if (!context || !await chrome.permissions.contains(composerPermissions) ||
      (hasSiteGrant && !await chrome.permissions.contains({ origins: [host] }))) {
    throw new Error('読み取りの許可が取り消されました。');
  }
  const identified = await identifyCapture(tab, context, 'markdown');
  await assertSameSource();
  return { ok: true, text: identified.text, name: identified.name };
}

async function openSiteGrant(windowId, host) {
  const key = 'agy-site-grant-' + windowId;
  const base = chrome.runtime.getURL(attachmentSettingsPath) + '?window=' + windowId + '&grant=';
  const { [key]: existing } = await chrome.storage.session.get(key);
  if (existing?.tabId != null && existing.host === host && existing.expires > Date.now()) {
    const tab = await chrome.tabs.get(existing.tabId).catch(() => null);
    if (tab?.windowId === windowId && tab.url === base + existing.grant) {
      await chrome.tabs.update(existing.tabId, { active: true });
      return;
    }
  }
  const grant = { grant: crypto.randomUUID(), host, expires: Date.now() + leaseMs };
  await chrome.storage.session.set({ [key]: grant });
  const tab = await chrome.tabs.create({ windowId, url: base + grant.grant });
  await chrome.storage.session.set({ [key]: { ...grant, tabId: tab?.id } });
}

export function installAttachmentMessaging({ onSwitchToGravity } = {}) {
  if (typeof onSwitchToGravity === 'function') {
    switchToGravityHandler = onSwitchToGravity;
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'agy-context') return false;
    handlePanelRequest(message, sender).then(respond, error => respond({ ok: false, error: error.message }));
    return true;
  });
  chrome.tabs.onRemoved.addListener(tabId => {
    const key = tabReferenceKey(tabId);
    requestLock(key, () => chrome.storage.session.remove(key)).catch(console.error);
  });
  chrome.windows.onRemoved.addListener(windowId => {
    chrome.storage.session.remove([stagedKey(windowId), 'agy-site-grant-' + windowId]).catch(console.error);
  });
}
