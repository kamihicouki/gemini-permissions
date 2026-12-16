// OSS Full Edition — Gemini Gravity Agent CDP Bridge Controller.
// Active ONLY while Gemini Gravity Side Panel is open and bridge mode !== "off".
// Uses Chrome Native Messaging ("com.kamihicouki.gemini_gravity_bridge") + chrome.debugger ("1.3").

import {
  buildObserveExpression,
  buildResolveTargetExpression
} from "./semantic-dom.mjs";

export const EDITION = "oss";
export const HAS_CDP_BRIDGE = true;
export const NATIVE_HOST_NAME = "com.kamihicouki.gemini_gravity_bridge";
export const BRIDGE_CONFIG_KEY = "gravityAgentBridgeConfig";
export const BRIDGE_TAB_GROUP_TITLE = "Gravity CDP";
export const BRIDGE_TAB_GROUP_COLOR = "cyan";

const VALID_MODES = new Set(["off", "inspect", "confirm", "turbo"]);
const VALID_SCOPES = new Set(["active-tab", "leased-tabs"]);
const VALID_PROVIDERS = new Set(["quick", "relay", "named"]);

const READ_ONLY_ACTIONS = new Set([
  "ping",
  "status",
  "list_tabs",
  "observe",
  "screenshot",
  "detach"
]);

const READ_ONLY_CDP_METHODS = new Set([
  "Page.captureScreenshot",
  "Page.getLayoutMetrics",
  "Page.getNavigationHistory",
  "Page.getFrameTree",
  "DOM.getDocument",
  "DOM.describeNode",
  "DOM.getOuterHTML",
  "DOM.querySelector",
  "DOM.querySelectorAll",
  "DOM.getBoxModel",
  "Accessibility.getFullAXTree",
  "Accessibility.queryAXTree",
  "CSS.getComputedStyleForNode",
  "CSS.getMatchedStylesForNode",
  "Network.enable",
  "Page.enable",
  "Runtime.enable",
  "Log.enable"
]);

const KEY_DEFINITIONS = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  Delete: { key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " }
};

export const DEFAULT_BRIDGE_CONFIG = Object.freeze({
  mode: "inspect",
  scope: "active-tab",
  idleDetachSec: 30,
  leasedTabIds: [],
  tunnelPref: {
    provider: "quick",
    customDomain: "",
    relayUrl: "",
    cfAccessEnabled: false,
    cfAccessClientIdHint: ""
  }
});

export function isBlockedBridgeUrl(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return false;
  const lower = url.toLowerCase();
  if (
    lower.startsWith("chrome://") ||
    lower.startsWith("chrome-extension://") ||
    lower.startsWith("devtools://") ||
    lower.startsWith("edge://") ||
    lower.startsWith("brave://") ||
    lower.startsWith("vivaldi://") ||
    lower.startsWith("file://") ||
    lower.startsWith("view-source:")
  ) {
    return true;
  }
  if (lower.startsWith("about:") && lower !== "about:blank") {
    return true;
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.hostname === "chromewebstore.google.com" ||
      (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore"))
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

export function normalizeBridgeConfig(raw = {}) {
  const mode = VALID_MODES.has(raw?.mode) ? raw.mode : DEFAULT_BRIDGE_CONFIG.mode;
  const scope = VALID_SCOPES.has(raw?.scope) ? raw.scope : DEFAULT_BRIDGE_CONFIG.scope;
  const idleRaw = Number(raw?.idleDetachSec);
  const idleDetachSec = Number.isFinite(idleRaw)
    ? Math.max(5, Math.min(600, Math.round(idleRaw)))
    : DEFAULT_BRIDGE_CONFIG.idleDetachSec;
  const leasedTabIds = Array.isArray(raw?.leasedTabIds)
    ? Array.from(new Set(raw.leasedTabIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)))
    : [];
  const tp = raw?.tunnelPref || {};
  const provider = VALID_PROVIDERS.has(tp.provider) ? tp.provider : "quick";
  const customDomain = String(tp.customDomain || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .slice(0, 180);
  const relayUrl = String(tp.relayUrl || "").trim().replace(/\/+$/, "").slice(0, 260);
  return {
    mode,
    scope,
    idleDetachSec,
    leasedTabIds,
    tunnelPref: {
      provider,
      customDomain,
      relayUrl,
      cfAccessEnabled: Boolean(tp.cfAccessEnabled),
      cfAccessClientIdHint: String(tp.cfAccessClientIdHint || "").trim().slice(0, 120)
    }
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createBridgeController({
  chrome: chromeApi = globalThis.chrome,
  onStateChange = () => {},
  confirmTimeoutMs = 60_000
} = {}) {
  let config = normalizeBridgeConfig();
  let configLoaded = false;
  let panelOpen = false;
  let panelWindowIds = [];
  let nativePort = null;
  let nativeConnected = false;
  let nativeLastError = "";
  let reconnectTimer = null;
  let hostStatus = {
    daemonRunning: false,
    localUrl: "http://127.0.0.1:9229",
    publicUrl: "",
    provider: "quick",
    tunnelState: "idle",
    tunnelError: "",
    authToken: "",
    deviceSlug: "",
    updatedAt: 0
  };

  // tabId -> { tabId, title, url, attachedAt, lastUsedAt, timer }
  const attachedTabs = new Map();
  // approvalId -> { id, summary, action, tabId, tabTitle, tabUrl, createdAt, expiresAt, resolve, timer }
  const pendingApprovals = new Map();
  const recentActivity = [];
  let approvalSeq = 0;
  let bridgeGroupIdsByWindow = new Map();

  function pushActivity(entry) {
    recentActivity.unshift({
      at: Date.now(),
      ...entry
    });
    if (recentActivity.length > 25) recentActivity.length = 25;
  }

  async function ensureConfigLoaded() {
    if (configLoaded) return config;
    try {
      const stored = await chromeApi.storage.local.get(BRIDGE_CONFIG_KEY);
      config = normalizeBridgeConfig(stored?.[BRIDGE_CONFIG_KEY]);
    } catch {
      config = normalizeBridgeConfig();
    }
    configLoaded = true;
    return config;
  }

  async function saveConfig(nextPartial) {
    await ensureConfigLoaded();
    const merged = normalizeBridgeConfig({
      ...config,
      ...nextPartial,
      tunnelPref: {
        ...config.tunnelPref,
        ...(nextPartial?.tunnelPref || {})
      }
    });
    config = merged;
    await chromeApi.storage.local.set({ [BRIDGE_CONFIG_KEY]: config });
    await reconcileConnection();
    sendNativeMessage({
      type: "config_sync",
      config: publicConfigSnapshot()
    });
    notifyStateChange();
    return getState();
  }

  function publicConfigSnapshot() {
    return {
      mode: config.mode,
      scope: config.scope,
      idleDetachSec: config.idleDetachSec,
      leasedTabIds: [...config.leasedTabIds],
      tunnelPref: { ...config.tunnelPref }
    };
  }

  function getState() {
    return {
      edition: EDITION,
      supported: Boolean(chromeApi?.debugger && chromeApi?.runtime?.connectNative),
      extensionId: chromeApi?.runtime?.id || "",
      nativeHostName: NATIVE_HOST_NAME,
      panelOpen,
      panelWindowIds: [...panelWindowIds],
      nativeConnected,
      nativeLastError,
      config: publicConfigSnapshot(),
      host: { ...hostStatus },
      attachedTabs: Array.from(attachedTabs.values()).map((item) => ({
        tabId: item.tabId,
        title: item.title || "",
        url: item.url || "",
        attachedAt: item.attachedAt,
        lastUsedAt: item.lastUsedAt
      })),
      pendingApprovals: Array.from(pendingApprovals.values()).map((item) => ({
        id: item.id,
        summary: item.summary,
        action: item.action,
        tabId: item.tabId,
        tabTitle: item.tabTitle,
        tabUrl: item.tabUrl,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt
      })),
      recentActivity: [...recentActivity]
    };
  }

  function notifyStateChange() {
    try {
      onStateChange(getState());
    } catch {}
  }

  function sendNativeMessage(msg) {
    if (!nativePort || !nativeConnected) return false;
    try {
      nativePort.postMessage(msg);
      return true;
    } catch (error) {
      nativeLastError = error?.message || "Native message send failed";
      return false;
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function rejectAllPendingApprovals(reason = "パネルが閉じられたためキャンセルしました") {
    for (const item of pendingApprovals.values()) {
      clearTimeout(item.timer);
      item.resolve({ approved: false, reason });
    }
    pendingApprovals.clear();
  }

  async function detachTab(tabId, reason = "manual") {
    const entry = attachedTabs.get(tabId);
    if (entry?.timer) clearTimeout(entry.timer);
    attachedTabs.delete(tabId);
    if (chromeApi?.debugger) {
      try {
        await chromeApi.debugger.detach({ tabId });
      } catch {
        // Already detached
      }
    }
    if (entry) {
      pushActivity({ type: "detach", tabId, reason });
      notifyStateChange();
    }
  }

  async function detachAllTabs(reason = "shutdown") {
    const ids = Array.from(attachedTabs.keys());
    await Promise.all(ids.map((id) => detachTab(id, reason)));
  }

  function resetIdleDetachTimer(tabId) {
    const entry = attachedTabs.get(tabId);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.lastUsedAt = Date.now();
    const timeoutMs = Math.max(5, config.idleDetachSec) * 1000;
    entry.timer = setTimeout(() => {
      void detachTab(tabId, "idle-timeout");
    }, timeoutMs);
    entry.timer?.unref?.();
  }

  async function ensureAttached(tab) {
    const tabId = tab.id;
    if (isBlockedBridgeUrl(tab.url)) {
      throw new Error(`PROTECTED_URL: ${tab.url || "restricted tab"} は保護対象のため操作できません`);
    }
    if (attachedTabs.has(tabId)) {
      const existing = attachedTabs.get(tabId);
      existing.title = tab.title || existing.title;
      existing.url = tab.url || existing.url;
      resetIdleDetachTimer(tabId);
      return;
    }
    await chromeApi.debugger.attach({ tabId }, "1.3");
    attachedTabs.set(tabId, {
      tabId,
      title: tab.title || "",
      url: tab.url || "",
      attachedAt: Date.now(),
      lastUsedAt: Date.now(),
      timer: null
    });
    resetIdleDetachTimer(tabId);
    // Enable lightweight event domains in background without blocking if unsupported
    for (const domainMethod of ["Page.enable", "Runtime.enable", "Network.enable", "Log.enable"]) {
      await chromeApi.debugger.sendCommand({ tabId }, domainMethod, {}).catch(() => {});
    }
    pushActivity({ type: "attach", tabId, title: tab.title || "", url: tab.url || "" });
    notifyStateChange();
  }

  async function sendCdp(tab, method, params = {}) {
    await ensureAttached(tab);
    resetIdleDetachTimer(tab.id);
    return await chromeApi.debugger.sendCommand({ tabId: tab.id }, method, params);
  }

  function disconnectNative(reason = "panel-closed") {
    clearReconnectTimer();
    const port = nativePort;
    nativePort = null;
    nativeConnected = false;
    if (port) {
      try {
        port.postMessage({ type: "panel_closing", reason });
      } catch {}
      try {
        port.disconnect();
      } catch {}
    }
  }

  async function reconcileConnection() {
    await ensureConfigLoaded();
    const shouldConnect =
      panelOpen &&
      config.mode !== "off" &&
      Boolean(chromeApi?.debugger && chromeApi?.runtime?.connectNative);

    if (!shouldConnect) {
      rejectAllPendingApprovals();
      await detachAllTabs(panelOpen ? "mode-off" : "panel-closed");
      disconnectNative(panelOpen ? "mode-off" : "panel-closed");
      notifyStateChange();
      return;
    }

    if (nativeConnected && nativePort) return;
    clearReconnectTimer();

    try {
      const port = chromeApi.runtime.connectNative(NATIVE_HOST_NAME);
      nativePort = port;
      nativeConnected = true;
      nativeLastError = "";

      port.onMessage.addListener((msg) => {
        void handleNativeMessage(msg);
      });

      port.onDisconnect.addListener(() => {
        const errMsg = chromeApi.runtime?.lastError?.message || "";
        if (nativePort === port) {
          nativePort = null;
          nativeConnected = false;
        }
        if (errMsg) {
          nativeLastError = errMsg;
        }
        notifyStateChange();
        if (panelOpen && config.mode !== "off") {
          clearReconnectTimer();
          reconnectTimer = setTimeout(() => {
            void reconcileConnection();
          }, 3500);
          reconnectTimer?.unref?.();
        }
      });

      sendNativeMessage({
        type: "hello",
        extensionId: chromeApi.runtime?.id || "",
        version: chromeApi.runtime?.getManifest?.()?.version || "4.19.0",
        panelOpen: true,
        config: publicConfigSnapshot()
      });
      notifyStateChange();
    } catch (error) {
      nativeConnected = false;
      nativePort = null;
      nativeLastError = error?.message || "Native Messaging Host に接続できません";
      notifyStateChange();
    }
  }

  async function listAllowedTabs() {
    await ensureConfigLoaded();
    const allTabs = await chromeApi.tabs.query({});
    const targetWindowId = panelWindowIds[0] ?? null;

    if (config.scope === "active-tab") {
      let candidates = allTabs.filter((t) => t.active && !isBlockedBridgeUrl(t.url));
      if (targetWindowId != null) {
        const scoped = candidates.filter((t) => t.windowId === targetWindowId);
        if (scoped.length > 0) candidates = scoped;
      }
      return candidates.slice(0, 1);
    }

    // leased-tabs mode: tabs in leasedTabIds OR inside "Gravity CDP" tabGroups
    let cdpGroupIds = new Set();
    if (chromeApi.tabGroups?.query) {
      try {
        const groups = await chromeApi.tabGroups.query({ title: BRIDGE_TAB_GROUP_TITLE });
        cdpGroupIds = new Set(groups.map((g) => g.id));
      } catch {}
    }
    const leasedSet = new Set(config.leasedTabIds);
    const allowed = allTabs.filter(
      (t) =>
        !isBlockedBridgeUrl(t.url) &&
        (leasedSet.has(t.id) || (t.groupId != null && t.groupId >= 0 && cdpGroupIds.has(t.groupId)))
    );
    return allowed;
  }

  async function resolveTargetTab(requestedTabId) {
    const allowed = await listAllowedTabs();
    if (requestedTabId != null) {
      const wanted = Number(requestedTabId);
      const match = allowed.find((t) => t.id === wanted);
      if (!match) {
        throw new Error(
          `TAB_OUT_OF_SCOPE: tabId=${wanted} は現在の許可スコープ (${config.scope}) 外、または保護ページです`
        );
      }
      return match;
    }
    const activeMatch = allowed.find((t) => t.active) || allowed[0];
    if (!activeMatch) {
      throw new Error(
        config.scope === "leased-tabs"
          ? "NO_LEASED_TAB: 許可されたタブがありません。Gravity パネルで「現在のタブを許可」するか open_tab を実行してください"
          : "NO_ACTIVE_ALLOWED_TAB: 操作可能なアクティブタブが見つかりません（chrome:// 等の保護タブは操作不可）"
      );
    }
    return activeMatch;
  }

  function isWriteOperation(action, params = {}) {
    if (!READ_ONLY_ACTIONS.has(action)) {
      if (action === "cdp") {
        return !READ_ONLY_CDP_METHODS.has(String(params?.method || ""));
      }
      return true;
    }
    return false;
  }

  function requestUserApproval({ action, summary, tab }) {
    approvalSeq += 1;
    const id = `apr_${Date.now()}_${approvalSeq}`;
    const createdAt = Date.now();
    const expiresAt = createdAt + confirmTimeoutMs;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingApprovals.delete(id);
        notifyStateChange();
        resolve({ approved: false, reason: "承認タイムアウト (60秒)" });
      }, confirmTimeoutMs);

      pendingApprovals.set(id, {
        id,
        action,
        summary,
        tabId: tab?.id ?? null,
        tabTitle: tab?.title || "",
        tabUrl: tab?.url || "",
        createdAt,
        expiresAt,
        timer,
        resolve
      });
      notifyStateChange();
    });
  }

  function resolveApproval(approvalId, approved) {
    const entry = pendingApprovals.get(approvalId);
    if (!entry) return { ok: false, error: "APPROVAL_NOT_FOUND" };
    clearTimeout(entry.timer);
    pendingApprovals.delete(approvalId);
    entry.resolve({
      approved: Boolean(approved),
      reason: approved ? "user-approved" : "ユーザーが拒否しました"
    });
    pushActivity({
      type: approved ? "approved" : "denied",
      summary: entry.summary,
      tabId: entry.tabId
    });
    notifyStateChange();
    return { ok: true, approved: Boolean(approved) };
  }

  async function enforcePermissionGate(action, params, tabHint = null) {
    await ensureConfigLoaded();
    if (!panelOpen) {
      throw new Error("GEMINI_GRAVITY_PANEL_CLOSED: Gemini Gravity サイドパネルが閉じているため遮断されています");
    }
    if (config.mode === "off") {
      throw new Error("BRIDGE_MODE_OFF: Gemini Gravity の Agent Bridge が OFF になっています");
    }
    if (!isWriteOperation(action, params)) {
      return;
    }
    if (config.mode === "inspect") {
      throw new Error(
        `BRIDGE_READ_ONLY_MODE: 現在は Inspect（読み取り専用）モードのため書き込み操作 (${action}) はブロックされました`
      );
    }
    if (config.mode === "confirm") {
      const summary = summarizeWriteAction(action, params);
      const decision = await requestUserApproval({ action, summary, tab: tabHint });
      if (!decision.approved) {
        throw new Error(`BRIDGE_CONFIRM_DENIED: ${decision.reason || "操作が拒否されました"}`);
      }
    }
  }

  function summarizeWriteAction(action, params = {}) {
    if (action === "act") {
      const kind = params.action || "act";
      const target = params.ref || params.selector || params.url || "";
      const extra = params.text ? ` "${String(params.text).slice(0, 32)}"` : params.key ? ` [${params.key}]` : "";
      return `${kind} ${target}${extra}`.trim();
    }
    if (action === "batch") {
      const count = Array.isArray(params.steps) ? params.steps.length : 0;
      return `バッチ操作 (${count} ステップ)`;
    }
    if (action === "open_tab") {
      return `新規タブを開く: ${String(params.url || "about:blank").slice(0, 80)}`;
    }
    if (action === "cdp") {
      return `CDP ${params.method || "command"}`;
    }
    return action;
  }

  async function executeObserve(tab, params = {}) {
    const expression = buildObserveExpression(params);
    const evalRes = await sendCdp(tab, "Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (evalRes?.exceptionDetails) {
      throw new Error(
        `OBSERVE_EVAL_ERROR: ${evalRes.exceptionDetails.text || "DOM 解析スクリプトで例外が発生しました"}`
      );
    }
    return {
      tabId: tab.id,
      ...(evalRes?.result?.value || { url: tab.url, title: tab.title, elements: [] })
    };
  }

  async function dispatchMouseClick(tab, x, y, { button = "left", clickCount = 1 } = {}) {
    await sendCdp(tab, "Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      button: "none"
    });
    await sendCdp(tab, "Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button,
      clickCount
    });
    await sendCdp(tab, "Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button,
      clickCount
    });
  }

  async function dispatchKeyPress(tab, keyName) {
    const def = KEY_DEFINITIONS[keyName] || {
      key: keyName,
      code: keyName.length === 1 ? `Key${keyName.toUpperCase()}` : keyName,
      windowsVirtualKeyCode: keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 0,
      text: keyName.length === 1 ? keyName : undefined
    };
    await sendCdp(tab, "Input.dispatchKeyEvent", {
      type: def.text ? "keyDown" : "rawKeyDown",
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.windowsVirtualKeyCode,
      nativeVirtualKeyCode: def.windowsVirtualKeyCode,
      ...(def.text ? { text: def.text, unmodifiedText: def.text } : {})
    });
    await sendCdp(tab, "Input.dispatchKeyEvent", {
      type: "keyUp",
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.windowsVirtualKeyCode,
      nativeVirtualKeyCode: def.windowsVirtualKeyCode
    });
  }

  async function executeSingleStep(tab, step = {}) {
    const kind = String(step.action || "").trim();
    const target = step.ref || step.selector || "";

    if (kind === "navigate") {
      const nextUrl = String(step.url || "").trim();
      if (!nextUrl || isBlockedBridgeUrl(nextUrl)) {
        throw new Error(`INVALID_NAVIGATE_URL: ${nextUrl || "(empty)"} への遷移は許可されていません`);
      }
      const navRes = await sendCdp(tab, "Page.navigate", { url: nextUrl });
      if (step.waitMs) await sleep(Math.min(10_000, Number(step.waitMs)));
      return { action: "navigate", url: nextUrl, frameId: navRes?.frameId || null };
    }

    if (kind === "wait") {
      const ms = Math.max(10, Math.min(15_000, Number(step.waitMs ?? step.ms) || 500));
      await sleep(ms);
      return { action: "wait", waitedMs: ms };
    }

    if (kind === "scroll") {
      const deltaX = Number(step.deltaX) || 0;
      const deltaY = Number(step.deltaY) || 480;
      let x = Number(step.x) || 400;
      let y = Number(step.y) || 360;
      if (target) {
        const resolved = await resolveTargetInTab(tab, target, { scrollIntoView: false });
        x = resolved.x;
        y = resolved.y;
      }
      await sendCdp(tab, "Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX,
        deltaY
      });
      return { action: "scroll", x, y, deltaX, deltaY };
    }

    if (kind === "press") {
      if (target) {
        const resolved = await resolveTargetInTab(tab, target, { focus: true });
        await dispatchMouseClick(tab, resolved.x, resolved.y);
      }
      const key = String(step.key || "Enter");
      await dispatchKeyPress(tab, key);
      return { action: "press", key, target: target || null };
    }

    if (kind === "click" || kind === "dblclick" || kind === "hover" || kind === "focus") {
      let x = Number(step.x);
      let y = Number(step.y);
      let resolvedMeta = null;
      if (target) {
        resolvedMeta = await resolveTargetInTab(tab, target, {
          scrollIntoView: true,
          focus: kind === "focus"
        });
        x = resolvedMeta.x;
        y = resolvedMeta.y;
      } else if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error(`${kind} には ref (例: "@e1")、selector、または x/y 座標が必要です`);
      }

      if (kind === "hover") {
        await sendCdp(tab, "Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x,
          y,
          button: "none"
        });
      } else if (kind === "focus") {
        // already focused in resolveTargetInTab
      } else {
        await dispatchMouseClick(tab, x, y, {
          clickCount: kind === "dblclick" ? 2 : 1
        });
      }
      if (step.waitMs) await sleep(Math.min(10_000, Number(step.waitMs)));
      return { action: kind, target: target || null, x, y, tag: resolvedMeta?.tag || null };
    }

    if (kind === "type") {
      const text = String(step.text ?? "");
      let resolvedMeta = null;
      if (target) {
        resolvedMeta = await resolveTargetInTab(tab, target, {
          scrollIntoView: true,
          focus: true,
          clear: Boolean(step.clear)
        });
        await dispatchMouseClick(tab, resolvedMeta.x, resolvedMeta.y);
        if (step.clear) {
          // Ensure clean clear after click focus as well
          await resolveTargetInTab(tab, target, { scrollIntoView: false, focus: true, clear: true });
        }
      }
      if (text.length > 0) {
        await sendCdp(tab, "Input.insertText", { text });
      }
      if (step.submit || step.pressEnter) {
        await dispatchKeyPress(tab, "Enter");
      }
      if (step.waitMs) await sleep(Math.min(10_000, Number(step.waitMs)));
      return {
        action: "type",
        target: target || null,
        length: text.length,
        submitted: Boolean(step.submit || step.pressEnter)
      };
    }

    if (kind === "select") {
      if (!target) throw new Error("select 操作には ref または selector が必要です");
      const value = String(step.value ?? step.text ?? "");
      const resolvedMeta = await resolveTargetInTab(tab, target, {
        scrollIntoView: true,
        focus: true,
        selectValue: value
      });
      return { action: "select", target, value, tag: resolvedMeta.tag };
    }

    throw new Error(`UNSUPPORTED_ACTION: "${kind}" は未対応のアクションです`);
  }

  async function resolveTargetInTab(tab, targetSpec, options = {}) {
    const expression = buildResolveTargetExpression(targetSpec, options);
    const res = await sendCdp(tab, "Runtime.evaluate", {
      expression,
      returnByValue: true
    });
    const val = res?.result?.value;
    if (!val?.found) {
      throw new Error(`TARGET_NOT_FOUND: "${targetSpec}" がページ内に見つかりません。再度 observe を実行してください`);
    }
    return val;
  }

  async function openTabInCdpGroup(params = {}) {
    const url = String(params.url || "about:blank").trim();
    if (isBlockedBridgeUrl(url)) {
      throw new Error(`PROTECTED_URL: ${url} は開けません`);
    }
    const windowId = panelWindowIds[0] ?? undefined;
    const created = await chromeApi.tabs.create({
      url,
      active: Boolean(params.active),
      ...(windowId != null ? { windowId } : {})
    });
    if (created?.id != null) {
      if (!config.leasedTabIds.includes(created.id)) {
        config.leasedTabIds.push(created.id);
        await chromeApi.storage.local.set({ [BRIDGE_CONFIG_KEY]: config }).catch(() => {});
      }
      if (chromeApi.tabs.group && chromeApi.tabGroups?.update) {
        try {
          const existingGroupId = bridgeGroupIdsByWindow.get(created.windowId);
          const groupId = await chromeApi.tabs.group({
            tabIds: [created.id],
            ...(existingGroupId != null ? { groupId: existingGroupId } : {})
          });
          bridgeGroupIdsByWindow.set(created.windowId, groupId);
          await chromeApi.tabGroups.update(groupId, {
            title: BRIDGE_TAB_GROUP_TITLE,
            color: BRIDGE_TAB_GROUP_COLOR
          });
        } catch {}
      }
    }
    notifyStateChange();
    return {
      tabId: created.id,
      url: created.url || url,
      title: created.title || "",
      active: Boolean(created.active)
    };
  }

  async function handleRpc(action, params = {}) {
    await ensureConfigLoaded();

    if (action === "ping" || action === "status") {
      return getState();
    }

    if (action === "detach") {
      if (params?.tabId != null) {
        await detachTab(Number(params.tabId), "remote-request");
      } else {
        await detachAllTabs("remote-request");
      }
      return { detached: true, attachedTabs: getState().attachedTabs };
    }

    if (action === "list_tabs") {
      await enforcePermissionGate("list_tabs", params);
      const allowed = await listAllowedTabs();
      return {
        scope: config.scope,
        mode: config.mode,
        tabs: allowed.map((t) => ({
          tabId: t.id,
          windowId: t.windowId,
          title: t.title || "",
          url: t.url || "",
          active: Boolean(t.active),
          attached: attachedTabs.has(t.id)
        }))
      };
    }

    if (action === "open_tab") {
      await enforcePermissionGate("open_tab", params);
      const opened = await openTabInCdpGroup(params);
      pushActivity({ type: "open_tab", tabId: opened.tabId, url: opened.url });
      return opened;
    }

    const tab = await resolveTargetTab(params?.tabId);
    await enforcePermissionGate(action, params, tab);

    if (action === "observe") {
      const obs = await executeObserve(tab, params);
      pushActivity({ type: "observe", tabId: tab.id, elements: obs.elementCount });
      return obs;
    }

    if (action === "screenshot") {
      const format = params?.format === "jpeg" ? "jpeg" : "png";
      const quality = format === "jpeg" ? Math.max(20, Math.min(100, Number(params?.quality) || 80)) : undefined;
      const shot = await sendCdp(tab, "Page.captureScreenshot", {
        format,
        ...(quality != null ? { quality } : {})
      });
      pushActivity({ type: "screenshot", tabId: tab.id, format });
      return {
        tabId: tab.id,
        format,
        mimeType: format === "jpeg" ? "image/jpeg" : "image/png",
        data: shot?.data || ""
      };
    }

    if (action === "act") {
      const out = await executeSingleStep(tab, params);
      pushActivity({ type: "act", tabId: tab.id, summary: summarizeWriteAction("act", params) });
      if (params.observeAfter) {
        out.observation = await executeObserve(tab, params.observeOptions || {});
      }
      return { tabId: tab.id, ...out };
    }

    if (action === "batch") {
      const steps = Array.isArray(params?.steps) ? params.steps : [];
      if (steps.length === 0 || steps.length > 50) {
        throw new Error("BATCH_INVALID_STEPS: steps は 1〜50 件の配列で指定してください");
      }
      const stopOnError = params?.stopOnError !== false;
      const results = [];
      for (let i = 0; i < steps.length; i += 1) {
        try {
          const r = await executeSingleStep(tab, steps[i]);
          results.push({ index: i, ok: true, result: r });
        } catch (err) {
          results.push({ index: i, ok: false, error: err?.message || String(err) });
          if (stopOnError) break;
        }
      }
      pushActivity({ type: "batch", tabId: tab.id, steps: results.length });
      const response = { tabId: tab.id, results };
      if (params?.observeAfter !== false) {
        response.observation = await executeObserve(tab, params?.observeOptions || {}).catch(() => null);
      }
      return response;
    }

    if (action === "cdp") {
      const method = String(params?.method || "").trim();
      if (!method) throw new Error("CDP_MISSING_METHOD: method を指定してください");
      const result = await sendCdp(tab, method, params?.params || {});
      pushActivity({ type: "cdp", tabId: tab.id, method });
      return { tabId: tab.id, method, result };
    }

    throw new Error(`UNKNOWN_RPC_ACTION: "${action}"`);
  }

  async function handleNativeMessage(msg) {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "host_status") {
      hostStatus = {
        ...hostStatus,
        ...(msg.status || {}),
        updatedAt: Date.now()
      };
      notifyStateChange();
      return;
    }

    if (msg.type === "rpc_request" && msg.id != null) {
      try {
        const result = await handleRpc(msg.action, msg.params || {});
        sendNativeMessage({
          type: "rpc_response",
          id: msg.id,
          ok: true,
          result
        });
      } catch (error) {
        sendNativeMessage({
          type: "rpc_response",
          id: msg.id,
          ok: false,
          error: error?.message || String(error)
        });
      }
    }
  }

  async function leaseActiveTab(windowId) {
    await ensureConfigLoaded();
    const query = windowId != null ? { active: true, windowId } : { active: true, currentWindow: true };
    const [tab] = await chromeApi.tabs.query(query);
    if (!tab || tab.id == null) {
      throw new Error("アクティブタブが見つかりません");
    }
    if (isBlockedBridgeUrl(tab.url)) {
      throw new Error("このページは保護対象のため許可リストに追加できません");
    }
    const nextIds = Array.from(new Set([...config.leasedTabIds, tab.id]));
    await saveConfig({ leasedTabIds: nextIds, scope: "leased-tabs" });
    return getState();
  }

  async function handlePanelAction(action, payload = {}) {
    await ensureConfigLoaded();

    if (action === "get-state") {
      sendNativeMessage({ type: "request_status" });
      return getState();
    }

    if (action === "set-mode") {
      return await saveConfig({ mode: payload.mode });
    }

    if (action === "set-scope") {
      return await saveConfig({ scope: payload.scope });
    }

    if (action === "set-idle-detach") {
      return await saveConfig({ idleDetachSec: payload.idleDetachSec });
    }

    if (action === "lease-active-tab") {
      return await leaseActiveTab(payload.windowId ?? panelWindowIds[0] ?? null);
    }

    if (action === "clear-leased-tabs") {
      return await saveConfig({ leasedTabIds: [] });
    }

    if (action === "detach-all") {
      await detachAllTabs("user-button");
      return getState();
    }

    if (action === "resolve-approval") {
      const res = resolveApproval(payload.approvalId, Boolean(payload.approved));
      return { ...res, state: getState() };
    }

    if (action === "configure-tunnel") {
      const nextState = await saveConfig({
        tunnelPref: {
          provider: payload.provider,
          customDomain: payload.customDomain,
          relayUrl: payload.relayUrl,
          cfAccessEnabled: payload.cfAccessEnabled,
          cfAccessClientIdHint: payload.cfAccessClientIdHint
        }
      });
      sendNativeMessage({
        type: "configure_tunnel",
        tunnel: {
          provider: config.tunnelPref.provider,
          customDomain: config.tunnelPref.customDomain,
          relayUrl: config.tunnelPref.relayUrl,
          namedTunnelToken: typeof payload.namedTunnelToken === "string" ? payload.namedTunnelToken.trim() : undefined
        }
      });
      return nextState;
    }

    if (action === "rotate-token") {
      sendNativeMessage({ type: "rotate_token" });
      return getState();
    }

    if (action === "reconnect-host") {
      disconnectNative("manual-reconnect");
      await reconcileConnection();
      return getState();
    }

    throw new Error(`Unknown bridge panel action: ${action}`);
  }

  function onPanelLifecycleChange({ open, windowIds = [] } = {}) {
    panelOpen = Boolean(open);
    panelWindowIds = Array.isArray(windowIds)
      ? windowIds.filter((w) => Number.isInteger(w))
      : [];
    void reconcileConnection();
  }

  function installEventListeners() {
    if (chromeApi?.debugger?.onEvent) {
      chromeApi.debugger.onEvent.addListener((source, method, params) => {
        if (!source?.tabId || !attachedTabs.has(source.tabId)) return;
        if (
          method === "Runtime.consoleAPICalled" ||
          method === "Runtime.exceptionThrown" ||
          method === "Log.entryAdded" ||
          method === "Network.responseReceived" ||
          method === "Network.loadingFailed" ||
          method === "Page.loadEventFired" ||
          method === "Page.frameNavigated"
        ) {
          const compact = compactDebuggerEvent(method, params);
          sendNativeMessage({
            type: "cdp_event",
            tabId: source.tabId,
            method,
            params: compact,
            at: Date.now()
          });
        }
      });
    }

    if (chromeApi?.debugger?.onDetach) {
      chromeApi.debugger.onDetach.addListener((source, reason) => {
        if (!source?.tabId) return;
        const entry = attachedTabs.get(source.tabId);
        if (entry?.timer) clearTimeout(entry.timer);
        if (attachedTabs.delete(source.tabId)) {
          pushActivity({ type: "detached-by-browser", tabId: source.tabId, reason });
          notifyStateChange();
        }
      });
    }

    if (chromeApi?.tabs?.onRemoved) {
      chromeApi.tabs.onRemoved.addListener((tabId) => {
        const entry = attachedTabs.get(tabId);
        if (entry?.timer) clearTimeout(entry.timer);
        attachedTabs.delete(tabId);
        if (config.leasedTabIds.includes(tabId)) {
          config.leasedTabIds = config.leasedTabIds.filter((id) => id !== tabId);
        }
      });
    }
  }

  installEventListeners();

  return {
    edition: EDITION,
    getState,
    handleRpc,
    handlePanelAction,
    onPanelLifecycleChange,
    detachAllTabs
  };
}

function compactDebuggerEvent(method, params = {}) {
  if (method === "Runtime.consoleAPICalled") {
    return {
      type: params.type,
      text: (params.args || [])
        .map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type || ""))
        .join(" ")
        .slice(0, 500)
    };
  }
  if (method === "Runtime.exceptionThrown") {
    return {
      text: String(params.exceptionDetails?.text || params.exceptionDetails?.exception?.description || "").slice(0, 500)
    };
  }
  if (method === "Log.entryAdded") {
    return {
      level: params.entry?.level,
      source: params.entry?.source,
      text: String(params.entry?.text || "").slice(0, 500),
      url: String(params.entry?.url || "").slice(0, 200)
    };
  }
  if (method === "Network.responseReceived") {
    return {
      requestId: params.requestId,
      status: params.response?.status,
      mimeType: params.response?.mimeType,
      url: String(params.response?.url || "").slice(0, 260)
    };
  }
  if (method === "Network.loadingFailed") {
    return {
      requestId: params.requestId,
      errorText: params.errorText,
      canceled: Boolean(params.canceled)
    };
  }
  if (method === "Page.frameNavigated") {
    return {
      frameId: params.frame?.id,
      parentId: params.frame?.parentId || null,
      url: String(params.frame?.url || "").slice(0, 260)
    };
  }
  return { timestamp: params.timestamp || Date.now() };
}
