const reloadAlarm = "gemini-check-local-build";
const scriptChannel = "command-approval-reloader";
const panelChannel = "command-approval-dev-panel";
const geminiOrigin = "https://gemini.google.com";
const geminiTasks = [geminiOrigin + "/app/*", geminiOrigin + "/u/*/app/*"];
const installedVersion = chrome.runtime.getManifest().version;
const runtimeFiles = [
  "manifest.json", "background.js", "content.js", "popup.html", "popup.css", "popup.js"
];
let checkInProgress = false;

function isGeminiTaskUrl(value) {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.origin === geminiOrigin && /^(?:\/u\/\d+)?\/app\/[^/]+\/?$/.test(url.pathname);
}

async function queryGeminiTasks() {
  return (await chrome.tabs.query({})).filter((tab) => isGeminiTaskUrl(tab.url || tab.pendingUrl));
}

function addsChromeAccess(manifest) {
  const current = chrome.runtime.getManifest();
  for (const key of ["permissions", "host_permissions", "optional_permissions", "optional_host_permissions"]) {
    if ((manifest[key] ?? []).some((permission) => !(current[key] ?? []).includes(permission))) return true;
  }
  const knownMatches = current.content_scripts.flatMap((script) => script.matches);
  return (manifest.content_scripts ?? []).some((script) =>
    script.matches.some((match) => !knownMatches.includes(match))
  );
}

function isNewer(candidate) {
  if (typeof candidate !== "string" || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(candidate)) {
    return false;
  }
  const next = candidate.split(".").map(Number);
  const current = installedVersion.split(".").map(Number);
  for (let index = 0; index < next.length; index++) {
    if (next[index] !== current[index]) return next[index] > current[index];
  }
  return false;
}

async function readLocalAsset(path) {
  const response = await fetch(chrome.runtime.getURL(path), { cache: "no-store" });
  if (!response.ok) throw new Error(`ローカルファイルを読めません: ${path}`);
  return response;
}

async function digestAsset(path) {
  const response = await readLocalAsset(path);
  const digest = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function developerState() {
  const [installation, data] = await Promise.all([
    chrome.management.getSelf(),
    chrome.storage.local.get(["devReloadEnabled", "lastReload", "lastActivated"])
  ]);
  const available = installation.installType === "development";
  return {
    available,
    enabled: available && data.devReloadEnabled === true,
    version: installedVersion,
    lastReload: data.lastReload ?? null,
    lastActivated: data.lastActivated ?? null
  };
}

async function reconcileAlarm() {
  const { enabled } = await developerState();
  if (enabled) {
    if (!await chrome.alarms.get(reloadAlarm)) {
      await chrome.alarms.create(reloadAlarm, { periodInMinutes: 1 });
    }
  } else {
    await chrome.alarms.clear(reloadAlarm);
  }
}

async function checkLocalBuild() {
  if (checkInProgress) return { message: "更新チェック中です。" };
  checkInProgress = true;
  try {
    const state = await developerState();
    if (!state.available) return { message: "開発版でのみ更新できます。" };

    const marker = await (await readLocalAsset("build-info.json")).json();
    if (!isNewer(marker.version)) return { message: "新しいビルドはありません。" };
    if (state.lastReload?.version === marker.version) {
      return { message: "同じ版は再試行しません。次の版を発行してください。" };
    }

    const filesMatch = await Promise.all(runtimeFiles.map(async (file) =>
      marker.files?.[file] === await digestAsset(file)
    ));
    const diskManifest = await (await readLocalAsset("manifest.json")).json();
    if (!filesMatch.every(Boolean) || diskManifest.version !== marker.version) {
      return { message: "ビルドが揃うまで更新を保留しています。" };
    }
    if (addsChromeAccess(diskManifest)) {
      return { message: "Chromeの権限が増えるため、手動で更新内容を確認してください。" };
    }

    await chrome.storage.local.set({
      lastReload: { version: marker.version, at: Date.now() }
    });
    // 呼び出し元に結果を返した後で旧サービスワーカーを終了する。
    setTimeout(() => {
      try {
        chrome.runtime.reload();
      } catch (error) {
        console.error("拡張機能を再読み込みできません。", error);
      }
    }, 100);
    return { message: `${marker.version} に再読み込みします。` };
  } catch (error) {
    return { message: `再読み込みを保留しました。 ${error.message}` };
  } finally {
    checkInProgress = false;
  }
}

async function activateOpenTabs() {
  await chrome.storage.local.remove("reloadHandoff");
  const tabs = await queryGeminiTasks();
  const outcomes = await Promise.allSettled(tabs.map(async (tab) => {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    if (!frame?.documentId) throw new Error("読み込み先のドキュメントを確認できません。");
    const result = await chrome.tabs.sendMessage(tab.id, {
      source: scriptChannel,
      type: "status"
    }, { documentId: frame.documentId });
    if (result?.version !== installedVersion || result.url !== tab.url) {
      throw new Error("Geminiタブの稼働バージョンを確認できません。");
    }
  }));
  await chrome.storage.local.set({
    lastActivated: {
      version: installedVersion,
      at: Date.now(),
      verifiedTabs: outcomes.filter((result) => result.status === "fulfilled").length
    }
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const result = await Promise.allSettled([
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }),
    chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
    activateOpenTabs()
  ]);
  for (const item of result) {
    if (item.status === "rejected") console.error(item.reason);
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== reloadAlarm) return;
  void developerState().then(({ enabled }) => enabled && checkLocalBuild()).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html") ||
      message?.source !== panelChannel) return;
  const run = async () => {
    if (message.type === "status") return await developerState();
    if (message.type === "toggle") {
      if (!(await developerState()).available) return { error: "開発版でのみ設定できます。" };
      await chrome.storage.local.set({ devReloadEnabled: message.enabled === true });
      await reconcileAlarm();
      return await developerState();
    }
    if (message.type === "check-now") return await checkLocalBuild();
    return { error: "未対応の操作です。" };
  };
  void run().then(respond, (error) => respond({ error: error.message }));
  return true;
});

void reconcileAlarm().catch(console.error);

const dashboardKey = (tabId, kind) => "gemini-dashboard:" + tabId + ":" + kind;

async function dashboardEnabled() {
  return (await chrome.storage.local.get("dashboardEnabled")).dashboardEnabled === true;
}

async function dashboardState() {
  const [enabled, tabs] = await Promise.all([dashboardEnabled(), queryGeminiTasks()]);
  const records = await chrome.storage.session.get(tabs.flatMap(({ id }) =>
    [dashboardKey(id, "status"), dashboardKey(id, "approval")]
  ));
  const byUrl = new Map();
  for (const { id, title, url, discarded, active, lastAccessed } of tabs) {
    const snapshot = records[dashboardKey(id, "status")];
    const status = !discarded && snapshot?.url === url ? snapshot.status : null;
    const recordedApproval = records[dashboardKey(id, "approval")];
    const previous = byUrl.get(url);
    const approval = recordedApproval?.url === url && recordedApproval.at > (previous?.approval?.at ?? 0)
      ? recordedApproval : previous?.approval ?? null;
    // 待ちのあるタブを優先し、同じ状態なら表示中または直近に開いたタブを使う。
    const priority = status === "pending" || status === "multiple" ? 2 : Number(status === "idle");
    const better = !previous || priority > previous.priority ||
      (priority === previous.priority && (
        Number(active) > Number(previous.active) ||
        (active === previous.active && (lastAccessed ?? 0) > (previous.lastAccessed ?? 0))
      ));
    if (better) byUrl.set(url, { id, url, title: title || "Gemini", status, approval, priority, active, lastAccessed });
    else previous.approval = approval;
  }
  return { enabled, tasks: Array.from(byUrl.values(), ({ id, url, title, status, approval }) =>
    ({ id, url, title, status, approval })) };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const run = async () => {
    if (message.source === "gemini-dashboard-content" && sender.frameId === 0 &&
        isGeminiTaskUrl(sender.url) && sender.tab?.id !== undefined) {
      const enabled = await dashboardEnabled();
      if (message.type === "settings") return enabled;
      if (!enabled || !isGeminiTaskUrl(message.url)) return;
      if (["pending", "multiple", "idle"].includes(message.status)) {
        await chrome.storage.session.set({ [dashboardKey(sender.tab.id, "status")]: {
          url: message.url, status: message.status
        } });
      } else if (typeof message.command === "string" && Number.isFinite(message.at)) {
        await chrome.storage.session.set({ [dashboardKey(sender.tab.id, "approval")]: {
          url: message.url, at: message.at, command: message.command.slice(0, 1000)
        } });
      }
    }
    if (message.source === "gemini-dashboard-panel" && sender.url === chrome.runtime.getURL("popup.html")) {
      if (message.type === "toggle") {
        const enabled = message.enabled === true;
        await chrome.storage.local.set({ dashboardEnabled: enabled });
        const tabs = await queryGeminiTasks();
        await Promise.allSettled(tabs.map(({ id }) => chrome.tabs.sendMessage(id, {
          source: "gemini-dashboard", type: "monitor", enabled
        })));
      }
      if (message.type === "toggle" || message.type === "status") return dashboardState();
    }
  };
  if (message?.source !== "gemini-dashboard-content" && message?.source !== "gemini-dashboard-panel") return;
  void run().then(respond, () => respond(null));
  return true;
});

chrome.tabs.onRemoved.addListener((id) => {
  void chrome.storage.session.remove([
    dashboardKey(id, "status"),
    dashboardKey(id, "approval"),
    autoReloadCooldownKey(id)
  ]);
});

const autoApprovalConfigKey = "autoApprovalConfig";
const autoApprovalProcessedKey = "autoApprovalProcessed";
const autoApprovalLastDecisionKey = "autoApprovalLastDecision";
const autoApprovalHistoryKey = "autoApprovalHistory";
const autoReloadCooldownKey = (tabId) => "gemini-auto-approval-reload:" + tabId;
const maxProcessedRecords = 500;
const maxHistoryRecords = 200;
const crashReloadCooldownMs = 60_000;
let claimQueue = Promise.resolve();
let tabEnsureQueue = Promise.resolve();

function defaultAutoApprovalConfig() {
  return {
    masterPaused: false,
    autoOpenBackgroundTab: true,
    targets: []
  };
}

function cleanGeminiTitle(title) {
  return typeof title === "string" ? title.replace(/ - Google Gemini$/, "").trim() : "";
}

function extractConversationId(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
  if (!URL.canParse(trimmed)) return "";
  const url = new URL(trimmed);
  if (url.origin !== geminiOrigin) return "";
  const match = url.pathname.match(/^(?:\/u\/\d+)?\/app\/([^/?#]+)\/?$/);
  return match ? match[1] : "";
}

function normalizeTargetUrl(value, id) {
  if (typeof value === "string" && URL.canParse(value.trim())) {
    const url = new URL(value.trim());
    if (url.origin === geminiOrigin && extractConversationId(url.href) === id) {
      return url.origin + url.pathname;
    }
  }
  return `${geminiOrigin}/app/${id}`;
}

function normalizeAutoApprovalConfig(raw) {
  const base = defaultAutoApprovalConfig();
  if (!raw || typeof raw !== "object") return base;

  // 旧 1.9.x 形式からの自動マイグレーション
  if (!Array.isArray(raw.targets) && typeof raw.targetConversationId === "string") {
    const legacyId = extractConversationId(raw.targetConversationId);
    if (!legacyId) return base;
    return {
      masterPaused: false,
      targets: [{
        id: legacyId,
        url: normalizeTargetUrl(raw.targetUrlInput, legacyId),
        title: `会話 ${legacyId.slice(0, 8)}`,
        watching: raw.enabled === true,
        addedAt: Date.now()
      }]
    };
  }

  const seen = new Set();
  const targets = [];
  for (const item of Array.isArray(raw.targets) ? raw.targets : []) {
    if (!item || typeof item !== "object") continue;
    const id = extractConversationId(item.id || item.url);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    targets.push({
      id,
      url: normalizeTargetUrl(item.url, id),
      title: cleanGeminiTitle(item.title) || `会話 ${id.slice(0, 8)}`,
      watching: item.watching === true,
      addedAt: Number.isFinite(item.addedAt) ? item.addedAt : Date.now()
    });
  }
  return {
    masterPaused: raw.masterPaused === true,
    autoOpenBackgroundTab: raw.autoOpenBackgroundTab !== false,
    targets
  };
}

function enqueueTabEnsure(fn) {
  const next = tabEnsureQueue.then(fn, fn);
  tabEnsureQueue = next.catch(() => {});
  return next;
}

async function ensureBackgroundTabForConversation(target) {
  if (!target?.id || !target?.url) return null;
  return enqueueTabEnsure(async () => {
    const tabs = await queryGeminiTasks();
    const existing = tabs.find((tab) => extractConversationId(tab.url || tab.pendingUrl) === target.id);
    if (existing) {
      if (existing.discarded) {
        await chrome.tabs.reload(existing.id).catch(() => {});
      }
      return existing;
    }
    try {
      return await chrome.tabs.create({ url: target.url, active: false, pinned: true });
    } catch {
      return null;
    }
  });
}

async function recordRecoveryReload(tabUrl, reason, detail) {
  const at = Date.now();
  const conversationId = extractConversationId(tabUrl);
  const config = await getAutoApprovalConfig();
  const targetEntry = config.targets.find((t) => t.id === conversationId);
  const decision = {
    id: crypto.randomUUID(),
    at,
    conversationId,
    title: targetEntry?.title || (conversationId ? `会話 ${conversationId.slice(0, 8)}` : "Gemini"),
    outcome: "recovery-reload",
    reason,
    detail,
    url: tabUrl,
    command: "",
    cardKey: null
  };
  const history = await getAutoApprovalHistory();
  await chrome.storage.local.set({
    [autoApprovalLastDecisionKey]: decision,
    [autoApprovalHistoryKey]: [decision, ...history].slice(0, maxHistoryRecords)
  });
}

function isTargetWatching(config, conversationId) {
  if (!config || config.masterPaused || !conversationId) return false;
  return config.targets.some((target) => target.id === conversationId && target.watching === true);
}

async function getAutoApprovalConfig() {
  const data = await chrome.storage.local.get(autoApprovalConfigKey);
  return normalizeAutoApprovalConfig(data[autoApprovalConfigKey]);
}

async function getAutoApprovalHistory() {
  const data = await chrome.storage.local.get(autoApprovalHistoryKey);
  return Array.isArray(data[autoApprovalHistoryKey]) ? data[autoApprovalHistoryKey] : [];
}

function trimProcessedRecords(records) {
  const entries = Object.entries(records);
  if (entries.length <= maxProcessedRecords) return records;
  entries.sort((a, b) => (a[1]?.at ?? 0) - (b[1]?.at ?? 0));
  return Object.fromEntries(entries.slice(entries.length - maxProcessedRecords));
}

async function broadcastAutoApprovalConfig(config) {
  const tabs = await queryGeminiTasks();
  await Promise.allSettled(tabs.map(({ id }) => chrome.tabs.sendMessage(id, {
    source: "gemini-auto-approval",
    type: "config",
    config
  })));
}

function enqueueClaim(fn) {
  const next = claimQueue.then(fn, fn);
  claimQueue = next.catch(() => {});
  return next;
}

async function handleClaim(message) {
  return enqueueClaim(async () => {
    let data;
    try {
      data = await chrome.storage.local.get([autoApprovalConfigKey, autoApprovalProcessedKey]);
    } catch {
      return { granted: false, reason: "state-unavailable" };
    }
    const config = normalizeAutoApprovalConfig(data[autoApprovalConfigKey]);
    if (!isTargetWatching(config, message.conversationId)) {
      return { granted: false, reason: "not-target" };
    }
    const cardKey = typeof message.cardKey === "string" ? message.cardKey : "";
    if (!cardKey) return { granted: false, reason: "invalid-card-key" };

    const processed = data[autoApprovalProcessedKey] && typeof data[autoApprovalProcessedKey] === "object"
      ? { ...data[autoApprovalProcessedKey] }
      : {};
    if (Object.hasOwn(processed, cardKey)) {
      return { granted: false, reason: "already-processed" };
    }

    processed[cardKey] = {
      at: Date.now(),
      conversationId: message.conversationId,
      status: "claimed",
      command: typeof message.command === "string" ? message.command.slice(0, 1000) : ""
    };
    const trimmed = trimProcessedRecords(processed);
    await chrome.storage.local.set({ [autoApprovalProcessedKey]: trimmed });
    return { granted: true };
  });
}

async function handleReportDecision(message, senderTab) {
  const at = Number.isFinite(message.at) ? message.at : Date.now();
  const url = typeof message.url === "string" ? message.url : "";
  const conversationId = extractConversationId(url);
  const tabTitle = cleanGeminiTitle(senderTab?.title);

  const [config, history, processedData] = await Promise.all([
    getAutoApprovalConfig(),
    getAutoApprovalHistory(),
    chrome.storage.local.get(autoApprovalProcessedKey)
  ]);

  const targetEntry = config.targets.find((t) => t.id === conversationId);
  const title = tabTitle || targetEntry?.title || (conversationId ? `会話 ${conversationId.slice(0, 8)}` : "Gemini");

  const decision = {
    id: crypto.randomUUID(),
    at,
    conversationId,
    title,
    outcome: typeof message.outcome === "string" ? message.outcome : "held",
    reason: typeof message.reason === "string" ? message.reason : "",
    detail: typeof message.detail === "string" ? message.detail : "",
    url,
    command: typeof message.command === "string" ? message.command.slice(0, 1000) : "",
    cardKey: typeof message.cardKey === "string" ? message.cardKey : null
  };

  const nextHistory = [decision, ...history].slice(0, maxHistoryRecords);
  const updates = {
    [autoApprovalLastDecisionKey]: decision,
    [autoApprovalHistoryKey]: nextHistory
  };

  if (targetEntry && tabTitle && targetEntry.title !== tabTitle) {
    targetEntry.title = tabTitle;
    updates[autoApprovalConfigKey] = config;
  }

  if (decision.cardKey && (decision.outcome === "click-accepted" || decision.outcome === "click-unconfirmed")) {
    const processed = processedData[autoApprovalProcessedKey] && typeof processedData[autoApprovalProcessedKey] === "object"
      ? { ...processedData[autoApprovalProcessedKey] }
      : {};
    if (Object.hasOwn(processed, decision.cardKey)) {
      processed[decision.cardKey] = { ...processed[decision.cardKey], status: decision.outcome, updatedAt: at };
      updates[autoApprovalProcessedKey] = processed;
    }
  }
  await chrome.storage.local.set(updates);

  if ((decision.outcome === "click-accepted" || decision.outcome === "click-unconfirmed") &&
      senderTab?.id !== undefined && decision.url && decision.command) {
    await chrome.storage.session.set({
      [dashboardKey(senderTab.id, "approval")]: {
        url: decision.url,
        at,
        command: decision.command
      }
    });
  }
  return decision;
}

async function autoApprovalPanelState() {
  const [config, history, tabs, activeTabs] = await Promise.all([
    getAutoApprovalConfig(),
    getAutoApprovalHistory(),
    queryGeminiTasks(),
    chrome.tabs.query({ active: true, lastFocusedWindow: true })
  ]);

  const openByConv = new Map();
  for (const tab of tabs) {
    const id = extractConversationId(tab.url);
    if (!id) continue;
    const title = cleanGeminiTitle(tab.title) || `会話 ${id.slice(0, 8)}`;
    const prev = openByConv.get(id);
    if (!prev || tab.active) {
      openByConv.set(id, { id, tabId: tab.id, url: normalizeTargetUrl(tab.url, id), title, active: Boolean(tab.active) });
    }
  }

  // 開いているタブの最新タイトルを保存済みターゲットへ反映
  let configChanged = false;
  for (const target of config.targets) {
    const open = openByConv.get(target.id);
    if (open && open.title && target.title !== open.title) {
      target.title = open.title;
      configChanged = true;
    }
  }
  if (configChanged) {
    await chrome.storage.local.set({ [autoApprovalConfigKey]: config });
  }

  const focused = activeTabs[0];
  const focusedId = focused && isGeminiTaskUrl(focused.url) ? extractConversationId(focused.url) : "";
  const activeTab = focusedId
    ? {
        id: focusedId,
        tabId: focused.id,
        url: normalizeTargetUrl(focused.url, focusedId),
        title: cleanGeminiTitle(focused.title) || `会話 ${focusedId.slice(0, 8)}`
      }
    : null;

  return {
    config,
    history,
    openTabs: Array.from(openByConv.values()),
    activeTab
  };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;

  if (message?.source === "gemini-auto-approval-content") {
    if (sender.frameId !== 0 || !isGeminiTaskUrl(sender.url) || sender.tab?.id === undefined) return;
    const run = async () => {
      if (message.type === "get-config") return await getAutoApprovalConfig();
      if (message.type === "claim") return await handleClaim(message);
      if (message.type === "report-decision") return await handleReportDecision(message, sender.tab);
      return null;
    };
    void run().then(respond, (error) => respond({ error: error.message }));
    return true;
  }

  if (message?.source === "gemini-auto-approval-panel" && sender.url === chrome.runtime.getURL("popup.html")) {
    const run = async () => {
      if (message.type === "status") return await autoApprovalPanelState();
      if (message.type === "toggle-conversation") {
        const config = await getAutoApprovalConfig();
        const id = extractConversationId(message.id || message.url);
        if (!id) throw new Error("対象の会話 ID を確認できません。");
        const watching = message.watching === true;
        const idx = config.targets.findIndex((t) => t.id === id);
        if (idx >= 0) {
          config.targets[idx] = {
            ...config.targets[idx],
            watching,
            url: normalizeTargetUrl(message.url || config.targets[idx].url, id),
            title: cleanGeminiTitle(message.title) || config.targets[idx].title
          };
        } else {
          config.targets.unshift({
            id,
            url: normalizeTargetUrl(message.url, id),
            title: cleanGeminiTitle(message.title) || `会話 ${id.slice(0, 8)}`,
            watching,
            addedAt: Date.now()
          });
        }
        await chrome.storage.local.set({ [autoApprovalConfigKey]: config });
        if (watching && !config.masterPaused && config.autoOpenBackgroundTab) {
          const target = config.targets.find((t) => t.id === id);
          await ensureBackgroundTabForConversation(target);
        }
        await broadcastAutoApprovalConfig(config);
        return await autoApprovalPanelState();
      }
      if (message.type === "add-manual") {
        const config = await getAutoApprovalConfig();
        const rawInput = typeof message.urlInput === "string" ? message.urlInput.trim() : "";
        const id = extractConversationId(rawInput);
        if (!id) throw new Error("有効な Gemini 会話 URL または会話 ID を入力してください。");
        const titleInput = cleanGeminiTitle(message.title);
        const idx = config.targets.findIndex((t) => t.id === id);
        let addedTarget;
        if (idx >= 0) {
          config.targets[idx] = {
            ...config.targets[idx],
            watching: true,
            url: normalizeTargetUrl(rawInput, id),
            title: titleInput || config.targets[idx].title
          };
          addedTarget = config.targets[idx];
        } else {
          addedTarget = {
            id,
            url: normalizeTargetUrl(rawInput, id),
            title: titleInput || `会話 ${id.slice(0, 8)}`,
            watching: true,
            addedAt: Date.now()
          };
          config.targets.unshift(addedTarget);
        }
        await chrome.storage.local.set({ [autoApprovalConfigKey]: config });
        if (!config.masterPaused && config.autoOpenBackgroundTab) {
          await ensureBackgroundTabForConversation(addedTarget);
        }
        await broadcastAutoApprovalConfig(config);
        return await autoApprovalPanelState();
      }
      if (message.type === "open-background-tab") {
        const config = await getAutoApprovalConfig();
        const targetId = typeof message.id === "string" ? extractConversationId(message.id) : "";
        const targets = targetId
          ? config.targets.filter((t) => t.id === targetId)
          : config.targets.filter((t) => t.watching === true);
        for (const target of targets) {
          await ensureBackgroundTabForConversation(target);
        }
        await broadcastAutoApprovalConfig(config);
        return await autoApprovalPanelState();
      }
      if (message.type === "set-auto-open") {
        const config = await getAutoApprovalConfig();
        config.autoOpenBackgroundTab = message.enabled === true;
        await chrome.storage.local.set({ [autoApprovalConfigKey]: config });
        return await autoApprovalPanelState();
      }
      if (message.type === "set-master-paused") {
        const config = await getAutoApprovalConfig();
        config.masterPaused = message.paused === true;
        await chrome.storage.local.set({ [autoApprovalConfigKey]: config });
        await broadcastAutoApprovalConfig(config);
        return await autoApprovalPanelState();
      }
      if (message.type === "clear-history") {
        await chrome.storage.local.set({ [autoApprovalHistoryKey]: [] });
        return await autoApprovalPanelState();
      }
      throw new Error("未対応の操作です。");
    };
    void run().then(respond, (error) => respond({ error: error.message }));
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const becameDiscarded = changeInfo.discarded === true;
  if (!changeInfo.url && changeInfo.status !== "complete" && !becameDiscarded) return;
  if (!isGeminiTaskUrl(tab.url)) return;
  void (async () => {
    const config = await getAutoApprovalConfig();
    if (!isTargetWatching(config, extractConversationId(tab.url))) return;

    if (becameDiscarded) {
      const key = autoReloadCooldownKey(tabId);
      const lastAttempt = (await chrome.storage.session.get(key))[key] ?? 0;
      if (Date.now() - lastAttempt < crashReloadCooldownMs) return;
      await chrome.storage.session.set({ [key]: Date.now() });
      await chrome.tabs.reload(tabId);
      await recordRecoveryReload(tab.url, "tab-discarded", "休止した監視対象タブを再読み込みして監視を復帰しました。");
      return;
    }

    try {
      await chrome.tabs.sendMessage(tabId, {
        source: "gemini-auto-approval",
        type: "config",
        config
      });
    } catch {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
        await chrome.tabs.sendMessage(tabId, {
          source: "gemini-auto-approval",
          type: "config",
          config
        });
      } catch {
        const key = autoReloadCooldownKey(tabId);
        const lastAttempt = (await chrome.storage.session.get(key))[key] ?? 0;
        if (Date.now() - lastAttempt < crashReloadCooldownMs) return;
        await chrome.storage.session.set({ [key]: Date.now() });
        await chrome.tabs.reload(tabId);
        await recordRecoveryReload(tab.url, "tab-unresponsive", "対象会話タブへ接続できないため再読み込みを試行しました。");
      }
    }
  })().catch(() => {});
});
