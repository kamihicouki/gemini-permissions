import * as AgyControllerMod from "./agy/controller.mjs";
import * as IdbStoreMod from "./storage/idb-store.mjs";
import * as TextSearchMod from "./storage/text-search-utils.mjs";
import * as ProjectUtilsMod from "./storage/project-utils.mjs";
import * as UsageMeterMod from "./storage/usage-meter-utils.mjs";
import * as PatrolThrottleMod from "./storage/patrol-throttle-utils.mjs";
import * as SmoothLoopMod from "./storage/smooth-loop-utils.mjs";

const initializeAgyOnInstalled = typeof AgyControllerMod.initializeAgyOnInstalled === "function"
  ? AgyControllerMod.initializeAgyOnInstalled : async () => {};
const initializeAgyOnStartup = typeof AgyControllerMod.initializeAgyOnStartup === "function"
  ? AgyControllerMod.initializeAgyOnStartup : async () => {};
const installAgyController = typeof AgyControllerMod.installAgyController === "function"
  ? AgyControllerMod.installAgyController : () => {};

const enqueueIngestEvent = typeof IdbStoreMod.enqueueIngestEvent === "function"
  ? IdbStoreMod.enqueueIngestEvent : async () => {};
const trimIngestQueueOverflow = typeof IdbStoreMod.trimIngestQueueOverflow === "function"
  ? IdbStoreMod.trimIngestQueueOverflow : async () => {};

const extractBatchexecuteData = typeof TextSearchMod.extractBatchexecuteData === "function"
  ? TextSearchMod.extractBatchexecuteData : () => [];

const normalizeProjectEntry = typeof ProjectUtilsMod.normalizeProjectEntry === "function"
  ? ProjectUtilsMod.normalizeProjectEntry
  : (raw, index = 0) => {
      if (!raw || typeof raw !== "object") return null;
      const name = String(raw.name || "").trim();
      if (!name) return null;
      const clientRequestId = typeof raw.clientRequestId === "string" && raw.clientRequestId.trim()
        ? raw.clientRequestId.trim().slice(0, 80)
        : undefined;
      return {
        id: String(raw.id || `proj_${index}`),
        name,
        color: String(raw.color || "#059669"),
        rules: Array.isArray(raw.rules) ? raw.rules : [],
        defaultMode: raw.defaultMode === "turbo" || raw.defaultMode === "review" ? raw.defaultMode : "",
        ...(clientRequestId ? { clientRequestId } : {})
      };
    };
const normalizeProjectIdRef = typeof ProjectUtilsMod.normalizeProjectIdRef === "function"
  ? ProjectUtilsMod.normalizeProjectIdRef
  : (val) => (typeof val === "string" && val.trim() ? val.trim() : null);
const normalizeProjectsList = typeof ProjectUtilsMod.normalizeProjectsList === "function"
  ? ProjectUtilsMod.normalizeProjectsList
  : (list) => (Array.isArray(list) ? list.map((p, i) => normalizeProjectEntry(p, i)).filter(Boolean) : []);

const isOfficialUsageUrl = typeof UsageMeterMod.isOfficialUsageUrl === "function"
  ? UsageMeterMod.isOfficialUsageUrl : (u) => /gemini\.google\.com\/(?:u\/\d+\/)?usage/i.test(String(u || ""));
const parseOfficialUsageText = typeof UsageMeterMod.parseOfficialUsageText === "function"
  ? UsageMeterMod.parseOfficialUsageText : () => null;
const normalizeUsageSnapshot = typeof UsageMeterMod.normalizeUsageSnapshot === "function"
  ? UsageMeterMod.normalizeUsageSnapshot : (s) => s || null;
const computeUsagePaceMetrics = typeof UsageMeterMod.computeUsagePaceMetrics === "function"
  ? UsageMeterMod.computeUsagePaceMetrics : () => null;

const PATROL_BASE_TIMINGS = PatrolThrottleMod.PATROL_BASE_TIMINGS ?? Object.freeze({
  hotTtlMs: 10 * 60_000,
  attentionCooldownMs: 7_000,
  hotCooldownMs: 50_000,
  manualSweepCooldownMs: 5_000,
  sweepCooldownMs: 120_000,
  minDwellMs: 4_000,
  postApprovalDwellMs: 6_000,
  nextCandidateDelayMs: 3_500,
  hibernateIdleMs: 3 * 60_000,
  slowStartDurationMs: 10 * 60_000,
  slowStartMultiplier: 1.75,
  maxHotAdaptiveCooldownMs: 300_000,
  maxSweepAdaptiveCooldownMs: 900_000
});
const applyTriangularJitter = typeof PatrolThrottleMod.applyTriangularJitter === "function"
  ? PatrolThrottleMod.applyTriangularJitter : (ms) => ms;
const rollTriangularFactor = typeof PatrolThrottleMod.rollTriangularFactor === "function"
  ? PatrolThrottleMod.rollTriangularFactor : () => 1;
const computeRequiredPatrolCooldownMs = typeof PatrolThrottleMod.computeRequiredPatrolCooldownMs === "function"
  ? PatrolThrottleMod.computeRequiredPatrolCooldownMs : () => 4000;
const evaluatePatrolRateBudget = typeof PatrolThrottleMod.evaluatePatrolRateBudget === "function"
  ? PatrolThrottleMod.evaluatePatrolRateBudget : () => ({ allowed: true, waitMs: 0 });
const recordPatrolRateConsumption = typeof PatrolThrottleMod.recordPatrolRateConsumption === "function"
  ? PatrolThrottleMod.recordPatrolRateConsumption : () => [];
const resolveGeminiProbeUrl = typeof PatrolThrottleMod.resolveGeminiProbeUrl === "function"
  ? PatrolThrottleMod.resolveGeminiProbeUrl : (u) => u || "https://gemini.google.com/app";
const classifyGeminiProbeOutcome = typeof PatrolThrottleMod.classifyGeminiProbeOutcome === "function"
  ? PatrolThrottleMod.classifyGeminiProbeOutcome : () => ({ blocked: false });

const SMOOTH_LOOP_DEFAULTS = SmoothLoopMod.SMOOTH_LOOP_DEFAULTS ?? Object.freeze({
  minSamplesForAuto: 3,
  cooldownMs: 30 * 60 * 1000,
  maxSessionAutoDispatches: 3,
  maxStoredSamples: 160,
  targetTier1Rate: 0.8,
  targetP50SwitchMs: 120,
  targetP95SwitchMs: 420
});
const SMOOTH_LOOP_MODES = SmoothLoopMod.SMOOTH_LOOP_MODES instanceof Set
  ? SmoothLoopMod.SMOOTH_LOOP_MODES
  : new Set(["off", "observe", "manual-approve", "guarded-auto"]);
const extractCleanConversationId = typeof SmoothLoopMod.extractCleanConversationId === "function"
  ? SmoothLoopMod.extractCleanConversationId
  : (raw) => {
      const m = String(raw || "").match(/\/app\/([a-zA-Z0-9_-]{8,64})/);
      return m ? m[1] : "";
    };
const normalizeSmoothTargetUrl = typeof SmoothLoopMod.normalizeSmoothTargetUrl === "function"
  ? SmoothLoopMod.normalizeSmoothTargetUrl
  : (u, id) => (id ? `https://gemini.google.com/app/${id}` : String(u || ""));
const normalizeSmoothLoopConfig = typeof SmoothLoopMod.normalizeSmoothLoopConfig === "function"
  ? SmoothLoopMod.normalizeSmoothLoopConfig
  : (raw) => ({ mode: "observe", ...(raw && typeof raw === "object" ? raw : {}) });
const appendTransitionSample = typeof SmoothLoopMod.appendTransitionSample === "function"
  ? SmoothLoopMod.appendTransitionSample
  : (samples, sample) => [...(Array.isArray(samples) ? samples : []), sample].slice(-160);
const attachHydrationToSample = typeof SmoothLoopMod.attachHydrationToSample === "function"
  ? SmoothLoopMod.attachHydrationToSample
  : (existingSamples) => (Array.isArray(existingSamples) ? existingSamples : []);
const summarizeSmoothTelemetry = typeof SmoothLoopMod.summarizeSmoothTelemetry === "function"
  ? SmoothLoopMod.summarizeSmoothTelemetry
  : () => ({ sampleCount: 0, tier1Rate: 1, p50SwitchMs: null, p95SwitchMs: null, regressionDetected: false, reasons: [] });
const getLocalDayKey = typeof SmoothLoopMod.getLocalDayKey === "function"
  ? SmoothLoopMod.getLocalDayKey
  : (ts = Date.now()) => new Date(ts).toISOString().slice(0, 10);
const evaluateGuardedAutoGate = typeof SmoothLoopMod.evaluateGuardedAutoGate === "function"
  ? SmoothLoopMod.evaluateGuardedAutoGate
  : () => ({ allowed: false, reason: "module-sync-pending" });
const buildSmoothLoopReportPrompt = typeof SmoothLoopMod.buildSmoothLoopReportPrompt === "function"
  ? SmoothLoopMod.buildSmoothLoopReportPrompt
  : () => "";

installAgyController();

const panelKeepalivePorts = new Set();
const syncBroadcastChannel = typeof BroadcastChannel === "function"
  ? (() => { try { return new BroadcastChannel("gemini-gravity-sync"); } catch { return null; } })()
  : null;

function broadcastRealtimeSync(eventType, detail = {}) {
  const payload = {
    source: "gemini-gravity-sync",
    type: eventType,
    at: Date.now(),
    ...detail
  };
  try {
    syncBroadcastChannel?.postMessage(payload);
  } catch {}
  for (const port of Array.from(panelKeepalivePorts)) {
    try {
      port.postMessage(payload);
    } catch {
      panelKeepalivePorts.delete(port);
    }
  }
}

let queueTrimCounter = 0;
async function recordIngestAndNotify(type, payload, notifyDetail = {}) {
  try {
    await enqueueIngestEvent(type, payload);
    queueTrimCounter += 1;
    if (queueTrimCounter % 25 === 0) {
      void trimIngestQueueOverflow().catch(() => {});
    }
  } catch {
    // IndexedDB unavailable in restricted environments; continue gracefully
  }
  broadcastRealtimeSync(type, notifyDetail);
}

function isPopupSenderUrl(url) {
  return typeof url === "string" && url.split(/[?#]/)[0] === chrome.runtime.getURL("popup.html");
}

const reloadAlarm = "gemini-check-local-build";
const watchHeartbeatAlarm = "gemini-watch-heartbeat";
const quotaResumeAlarm = "gemini-quota-resume";
const quotaConfigKey = "geminiQuotaConfig";
const quotaStateKey = "geminiQuotaState";
const officialUsageSnapshotKey = "geminiOfficialUsageSnapshot";
const soundEnabledKey = "geminiSoundEnabled";
const taskTaxonomyKey = "geminiTaskTaxonomy";
const projectsKey = "geminiProjects";
const watchViewPrefsKey = "geminiWatchViewPrefs";
const conversationResourcesKey = "geminiConversationResources";
const conversationBodiesKey = "geminiConversationBodies";
const maxConversationBodyChars = 16_000;
const maxConversationBodies = 100;
const sidebarCatalogKey = "geminiSidebarCatalog";
const maxSidebarCatalogEntries = 500;
const deletedConversationsKey = "geminiDeletedConversations";
const notebookConversationsKey = "geminiNotebookConversations";
const maxDeletedConversations = 500;
const recentTabConversationIntents = new Map();
const verifiedSpaBridgeTabs = new Map();
const injectedPageBridgeTabs = new Set();
const smoothLoopConfigKey = "geminiSmoothLoopConfigV1";
const smoothTelemetryKey = "geminiSmoothTelemetryV1";
const smoothLoopRuntimeLocalKey = "geminiSmoothLoopRuntimeV1";
const smoothLoopSessionKey = "gemini-smooth-loop-session-v1";
const smoothLoopPeriodicAlarm = "gemini-smooth-loop-periodic";
const mainBridgeScriptId = "gemini-main-page-bridge";
const appRootContentScriptId = "gemini-app-root-content-sync";
const scriptChannel = "command-approval-reloader";
const panelChannel = "command-approval-dev-panel";
const geminiOrigin = "https://gemini.google.com";
const installedVersion = chrome.runtime.getManifest().version;
const runtimeFiles = [
  "manifest.json",
  "background.js",
  "page-bridge.js",
  "content.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "storage/text-search-utils.mjs",
  "storage/project-utils.mjs",
  "storage/usage-meter-utils.mjs",
  "storage/patrol-throttle-utils.mjs",
  "storage/smooth-loop-utils.mjs",
  "storage/idb-store.mjs",
  "storage/sqlite-engine.mjs",
  "storage/db-worker.mjs",
  "storage/db-client.mjs",
  "agy/controller.mjs",
  "agy/remote.mjs",
  "agy/pins.mjs",
  "agy/attachment.mjs",
  "agy/context.mjs",
  "agy/markdown.mjs",
  "agy/composer.js",
  "agy/composer-menu.css",
  "agy/surface-bar.js",
  "agy/surface-bar.css",
  "agy/attachment-settings.html",
  "agy/attachment-settings.mjs",
  "agy/panel.css",
  "vendor/readability.js",
  "vendor/turndown.js",
  "vendor/sqlite/sqlite3.mjs",
  "vendor/sqlite/sqlite3.wasm"
];
const allPermissionModes = ["review", "default", "auto", "turbo"];
const selectablePermissionModes = new Set(["review", "turbo"]);
const watchedGroupTitle =
  (typeof chrome !== "undefined" && chrome.i18n?.getMessage("watchedGroupTitle")) ||
  "Gemini Watching";
const watchedGroupColor = "blue";
const watchedGroupsSessionKey = "gemini-watched-tab-groups";
const protectedTabsSessionKey = "gemini-protected-tabs";
const extensionCreatedTabsSessionKey = "gemini-extension-created-tabs";

const inFlightLeaseMs = 10_000;
const unconfirmedRetryCooldownMs = 800;
const acceptedDedupWindowMs = 15_000;
const fastPulseIntervalMs = 4_000;

let checkInProgress = false;
let fastPulseTimerId = null;
let fastPulseInFlight = false;
let lastWakePulseAt = 0;
const creatingConvIds = new Set();

function isGeminiOriginUrl(value) {
  return typeof value === "string" && URL.canParse(value) && new URL(value).origin === geminiOrigin;
}

function isGeminiTaskUrl(value) {
  if (!isGeminiOriginUrl(value)) return false;
  const url = new URL(value);
  return /^(?:\/u\/\d+)?\/(?:app\/[A-Za-z0-9_-]+|gem\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)(?:\/|$)/.test(url.pathname);
}

function isGeminiAppUrl(value) {
  if (!isGeminiOriginUrl(value)) return false;
  const url = new URL(value);
  return /^(?:\/u\/\d+)?\/(?:app|gem|notebook|notebooks)(?:\/|$)/.test(url.pathname);
}

function isTrustedGeminiTaskSender(sender, messageUrl) {
  if (sender?.frameId !== 0 || sender.tab?.id === undefined) return false;
  if (!isGeminiOriginUrl(sender.url)) return false;
  return isGeminiTaskUrl(sender.url) ||
    isGeminiTaskUrl(sender.tab.url) ||
    isGeminiTaskUrl(messageUrl);
}

function isTrustedGeminiAppSender(sender, messageUrl) {
  if (sender?.frameId !== 0 || sender.tab?.id === undefined) return false;
  if (!isGeminiOriginUrl(sender.url)) return false;
  return isGeminiAppUrl(sender.url) ||
    isGeminiAppUrl(sender.tab.url) ||
    isGeminiAppUrl(messageUrl);
}

async function queryGeminiOriginTabs() {
  const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" }).catch(() => []);
  return Array.isArray(tabs) ? tabs.filter((tab) => isGeminiOriginUrl(tab.url || tab.pendingUrl)) : [];
}

async function queryGeminiTasks() {
  return (await queryGeminiOriginTabs()).filter((tab) => isGeminiTaskUrl(tab.url || tab.pendingUrl));
}

async function queryGeminiAppTabs() {
  return (await queryGeminiOriginTabs()).filter((tab) => isGeminiAppUrl(tab.url || tab.pendingUrl));
}

async function ensureMainWorldPageBridgeRegistered() {
  if (!chrome.scripting?.registerContentScripts) return;
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: [mainBridgeScriptId, appRootContentScriptId]
    });
    const existingIds = new Set(existing.map((s) => s.id));
    const definitions = [
      {
        id: mainBridgeScriptId,
        matches: ["https://gemini.google.com/*"],
        js: ["page-bridge.js"],
        runAt: "document_start",
        world: "MAIN",
        persistAcrossSessions: true
      },
      {
        id: appRootContentScriptId,
        matches: [
          "https://gemini.google.com/app",
          "https://gemini.google.com/u/*/app",
          "https://gemini.google.com/gem/*",
          "https://gemini.google.com/u/*/gem/*",
          "https://gemini.google.com/notebook*",
          "https://gemini.google.com/u/*/notebook*"
        ],
        js: ["content.js"],
        runAt: "document_idle",
        persistAcrossSessions: true
      }
    ];
    const toUpdate = definitions.filter((d) => existingIds.has(d.id));
    const toRegister = definitions.filter((d) => !existingIds.has(d.id));
    if (toUpdate.length > 0) await chrome.scripting.updateContentScripts(toUpdate);
    if (toRegister.length > 0) await chrome.scripting.registerContentScripts(toRegister);
  } catch {
    // 並列呼び出し時の競合は無視
  }
}

async function injectPageBridgeIntoTab(tabId, timeoutMs = 1200, { force = false } = {}) {
  if (!force && (injectedPageBridgeTabs.has(tabId) || verifiedSpaBridgeTabs.get(tabId) === 3)) {
    return;
  }
  let timerId = null;
  let injected = false;
  try {
    await Promise.race([
      chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        files: ["page-bridge.js"]
      }).then(() => { injected = true; }),
      new Promise((resolve) => {
        timerId = setTimeout(resolve, Math.max(250, timeoutMs));
      })
    ]);
    if (injected) injectedPageBridgeTabs.add(tabId);
  } catch {
    // 読み込み途中・破棄済みタブでは次回イベントで適用
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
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
    chrome.storage.local.get(["devReloadEnabled", "lastReload", "lastActivated", "pendingReload"])
  ]);
  const available = installation.installType === "development";
  const rawPending = data.pendingReload && typeof data.pendingReload === "object" ? data.pendingReload : null;
  const pendingReload = rawPending && isNewer(rawPending.version) ? rawPending : null;
  return {
    available,
    enabled: available && data.devReloadEnabled === true,
    version: installedVersion,
    lastReload: data.lastReload ?? null,
    lastActivated: data.lastActivated ?? null,
    pendingReload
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

async function probeTabBusyForReload(tabId, timeoutMs = 1200) {
  return await new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, timeoutMs);
    chrome.tabs.sendMessage(tabId, {
      source: "gemini-auto-approval",
      type: "patrol-can-leave"
    }).then((res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res || null);
    }).catch(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function checkSafeAutoReloadGate() {
  await ensurePatrolRuntimeHydrated();
  if (patrolRuntime.tickInFlight) {
    return {
      safe: false,
      reason: "patrol-in-flight",
      reasonLabel: "パトロール巡回中",
      busyTabCount: 1
    };
  }
  if (Array.isArray(patrolRuntime.priorityQueue) && patrolRuntime.priorityQueue.length > 0) {
    return {
      safe: false,
      reason: "priority-queue-active",
      reasonLabel: "緊急巡回キュー待機中",
      busyTabCount: patrolRuntime.priorityQueue.length
    };
  }
  const [config, sidebarCatalog, tabs] = await Promise.all([
    getFastAutoApprovalConfig().catch(() => defaultAutoApprovalConfig()),
    getSidebarCatalog().catch(() => ({})),
    queryGeminiTasks().catch(() => [])
  ]);
  const watchedIds = new Set(
    (config.targets || []).filter((t) => t.mode === "turbo" || t.watching === true).map((t) => t.id)
  );
  const catalogMap = indexSidebarCatalogById(sidebarCatalog);
  let attentionPendingCount = 0;
  for (const wid of watchedIds) {
    if (
      catalogMap.get(wid)?.nativeStatus === "attention" ||
      getFreshLiveStatus(wid) === "pending"
    ) {
      attentionPendingCount += 1;
    }
  }
  if (attentionPendingCount > 0) {
    return {
      safe: false,
      reason: "attention-pending",
      reasonLabel: "承認待ちタスクあり",
      busyTabCount: attentionPendingCount
    };
  }
  const liveTabs = tabs.filter((tab) => tab?.id !== undefined && !tab.discarded);
  if (liveTabs.length === 0) {
    return { safe: true, reason: "", reasonLabel: "", busyTabCount: 0 };
  }
  const probes = await Promise.all(
    liveTabs.map(async (tab) => ({ tab, res: await probeTabBusyForReload(tab.id) }))
  );
  let approvalBusyCount = 0;
  let streamingCount = 0;
  let probeTimeoutCount = 0;
  for (const { tab, res } of probes) {
    if (!res) {
      const cid = extractConversationId(tab.url || tab.pendingUrl || "");
      if (cid && watchedIds.has(cid)) {
        probeTimeoutCount += 1;
      }
      continue;
    }
    if (res.busy) approvalBusyCount += 1;
    else if (res.streaming) streamingCount += 1;
  }
  if (approvalBusyCount > 0) {
    return {
      safe: false,
      reason: "approval-active",
      reasonLabel: "自動承認・処理中",
      busyTabCount: approvalBusyCount + streamingCount + probeTimeoutCount
    };
  }
  if (probeTimeoutCount > 0) {
    return {
      safe: false,
      reason: "probe-timeout",
      reasonLabel: "監視タブ応答確認中",
      busyTabCount: probeTimeoutCount + streamingCount
    };
  }
  if (streamingCount > 0) {
    return {
      safe: false,
      reason: "streaming",
      reasonLabel: "応答生成中",
      busyTabCount: streamingCount
    };
  }
  return { safe: true, reason: "", reasonLabel: "", busyTabCount: 0 };
}

async function checkLocalBuild({ force = false } = {}) {
  if (checkInProgress) return { message: "更新チェック中です。" };
  checkInProgress = true;
  try {
    const state = await developerState();
    if (!state.available) return { message: "開発版でのみ更新できます。" };

    const marker = await (await readLocalAsset("build-info.json")).json();
    if (!isNewer(marker.version)) {
      if (state.pendingReload) {
        await chrome.storage.local.remove("pendingReload");
      }
      return { message: "新しいビルドはありません。" };
    }
    if (state.lastReload?.version === marker.version) {
      return { message: "同じ版は再試行しません。次の版を発行してください。" };
    }

    const filesToVerify = Object.keys(marker.files ?? {});
    if (filesToVerify.length === 0 || marker.bundleComplete === false) {
      return { message: "ビルド情報が空のため更新を保留しています。" };
    }
    const filesMatch = await Promise.all(filesToVerify.map(async (file) => {
      const actual = await digestAsset(file).catch(() => null);
      return Boolean(actual) && marker.files[file] === actual;
    }));
    const diskManifest = await readLocalAsset("manifest.json").then((r) => r.json()).catch(() => null);
    if (!filesMatch.every(Boolean) || !diskManifest || diskManifest.version !== marker.version) {
      return { message: "ビルドが揃うまで更新を保留しています。" };
    }
    if (addsChromeAccess(diskManifest)) {
      return { message: "Chromeの権限が増えるため、手動で更新内容を確認してください。" };
    }

    if (!force) {
      const gate = await checkSafeAutoReloadGate();
      if (!gate.safe) {
        const now = Date.now();
        const prevPending = state.pendingReload;
        const pendingReload = {
          version: marker.version,
          detectedAt: prevPending?.version === marker.version ? prevPending.detectedAt : now,
          deferredAt: now,
          reason: gate.reason,
          reasonLabel: gate.reasonLabel,
          busyTabCount: gate.busyTabCount
        };
        const isSamePending = Boolean(
          prevPending &&
          prevPending.version === pendingReload.version &&
          prevPending.reason === pendingReload.reason &&
          prevPending.busyTabCount === pendingReload.busyTabCount
        );
        if (!isSamePending) {
          await chrome.storage.local.set({ pendingReload });
        }
        return {
          message: `v${marker.version} の更新待機中（${gate.reasonLabel}・アイドル時に自動適用）`,
          deferred: true,
          pendingReload
        };
      }
    }

    await saveReloadHandoffSnapshot().catch(() => {});
    await chrome.storage.local.remove("pendingReload");
    await chrome.storage.local.set({
      lastReload: { version: marker.version, at: Date.now() }
    });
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
  await chrome.storage.local.remove(["reloadHandoff", "pendingReload"]);
  const tabs = await queryGeminiAppTabs();
  const outcomes = await Promise.allSettled(tabs.map(async (tab) => {
    await injectPageBridgeIntoTab(tab.id);
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    if (!frame?.documentId) throw new Error("読み込み先のドキュメントを確認できません。");
    const result = await chrome.tabs.sendMessage(tab.id, {
      source: scriptChannel,
      type: "status"
    }, { documentId: frame.documentId });
    const urlMatches = isGeminiTaskUrl(tab.url) ? result?.url === tab.url : true;
    if (result?.version !== installedVersion || !urlMatches) {
      throw new Error("Geminiタブの稼働バージョンを確認できません。");
    }
    await chrome.tabs.sendMessage(tab.id, {
      source: "gemini-auto-approval",
      type: "force-sync-now"
    }, { documentId: frame.documentId }).catch(() => {});
  }));
  await chrome.storage.local.set({
    lastActivated: {
      version: installedVersion,
      at: Date.now(),
      verifiedTabs: outcomes.filter((result) => result.status === "fulfilled").length
    }
  });
}

async function recoverTurboAfterLifecycle({ triggerReason = "installed" } = {}) {
  await ensurePatrolRuntimeHydrated();
  await syncProjectDefaultModesInStorage({ notifyEnvironment: false }).catch(() => {});
  const config = await getAutoApprovalConfig();
  await syncWatchedEnvironment(config, { deliveryType: "heartbeat" });
  if (config.masterPaused) return;
  if (patrolRuntime.circuitBreaker.blocked) { void scheduleCircuitBreakerProbeAlarm(); return; }
  if (config.targets.some((t) => t.mode === "turbo" || t.watching) && config.watchStrategy !== "multi-tab") {
    schedulePatrolTick(450);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const phase1 = await Promise.allSettled([
    ensureMainWorldPageBridgeRegistered(),
    initializeAgyOnInstalled(),
    chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
    activateOpenTabs()
  ]);
  for (const item of phase1) {
    if (item.status === "rejected") console.error(item.reason);
  }
  const phase2 = await Promise.allSettled([
    recoverTurboAfterLifecycle({ triggerReason: "installed" }),
    handlePostReloadSmoothLoopAutoBoot()
  ]);
  for (const item of phase2) {
    if (item.status === "rejected") console.error(item.reason);
  }
});

chrome.runtime.onStartup.addListener(() => {
  void initializeAgyOnStartup();
  void recoverTurboAfterLifecycle({ triggerReason: "startup" }).catch(console.error);
  void ensureSmoothLoopHydrated().then(() => syncSmoothLoopPeriodicAlarm()).catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === reloadAlarm) {
    void developerState().then(({ enabled }) => enabled && checkLocalBuild({ force: false })).catch(console.error);
    return;
  }
  if (alarm.name === watchHeartbeatAlarm) {
    void runWatchHeartbeat().catch(console.error);
    return;
  }
  if (alarm.name === quotaResumeAlarm) {
    void runQuotaResumeCycle().catch(console.error);
    return;
  }
  if (alarm.name === smoothLoopPeriodicAlarm) {
    void maybeRunGuardedAutoSmoothDispatch({ triggerSource: "periodic" }).catch(console.error);
    return;
  }
  if (alarm.name === circuitBreakerProbeAlarm) {
    void runCircuitBreakerAutoProbe().catch(console.error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !isPopupSenderUrl(sender.url) ||
      message?.source !== panelChannel) return;
  const run = async () => {
    if (message.type === "status") return await developerState();
    if (message.type === "toggle") {
      if (!(await developerState()).available) return { error: "開発版でのみ設定できます。" };
      await chrome.storage.local.set({ devReloadEnabled: message.enabled === true });
      await reconcileAlarm();
      return await developerState();
    }
    if (message.type === "check-now") return await checkLocalBuild({ force: true });
    return { error: "未対応の操作です。" };
  };
  void run().then(respond, (error) => respond({ error: error.message }));
  return true;
});

void reconcileAlarm().catch(console.error);
void ensureMainWorldPageBridgeRegistered().catch(console.error);

const dashboardKey = (tabId, kind) => "gemini-dashboard:" + tabId + ":" + kind;

async function dashboardEnabled() {
  return (await chrome.storage.local.get("dashboardEnabled")).dashboardEnabled === true;
}

async function dashboardState() {
  const [enabled, tabs, config, sidebarCatalog] = await Promise.all([
    dashboardEnabled(),
    queryGeminiTasks(),
    getAutoApprovalConfig(),
    getSidebarCatalog()
  ]);
  const records = await chrome.storage.session.get(tabs.flatMap(({ id }) =>
    [dashboardKey(id, "status"), dashboardKey(id, "approval")]
  ));
  const byUrl = new Map();
  for (const tab of tabs) {
    const { id, url, discarded, active, lastAccessed } = tab;
    const cid = extractConversationId(url);
    const resolvedTitle = cid
      ? resolveTabConversationTitle(tab, cid, config, sidebarCatalog).title
      : (cleanGeminiTitle(tab.title) || "Gemini");
    const snapshot = records[dashboardKey(id, "status")];
    const status = !discarded && snapshot?.url === url ? snapshot.status : null;
    const recordedApproval = records[dashboardKey(id, "approval")];
    const previous = byUrl.get(url);
    const approval = recordedApproval?.url === url && recordedApproval.at > (previous?.approval?.at ?? 0)
      ? recordedApproval : previous?.approval ?? null;
    const priority = status === "pending" || status === "multiple" ? 2 : Number(status === "idle");
    const better = !previous || priority > previous.priority ||
      (priority === previous.priority && (
        Number(active) > Number(previous.active) ||
        (active === previous.active && (lastAccessed ?? 0) > (previous.lastAccessed ?? 0))
      ));
    if (better) byUrl.set(url, { id, url, title: resolvedTitle, status, approval, priority, active, lastAccessed });
    else previous.approval = approval;
  }
  return { enabled, tasks: Array.from(byUrl.values(), ({ id, url, title, status, approval }) =>
    ({ id, url, title, status, approval })) };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const run = async () => {
    if (message.source === "gemini-dashboard-content" &&
        isTrustedGeminiTaskSender(sender, message.url)) {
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
    if (message.source === "gemini-dashboard-panel" && isPopupSenderUrl(sender.url)) {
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
  verifiedSpaBridgeTabs.delete(id);
  injectedPageBridgeTabs.delete(id);
  const removedIntentCid = recentTabConversationIntents.get(id)?.cid || "";
  recentTabConversationIntents.delete(id);
  void (async () => {
    await ensurePatrolRuntimeHydrated();
    const isPatrolRemoved = id === patrolRuntime.patrolTabId;
    const prevPatrolCid = isPatrolRemoved ? patrolRuntime.currentConvId : "";
    if (isPatrolRemoved) {
      patrolRuntime.patrolTabId = null;
      patrolRuntime.hibernated = false;
      schedulePersistPatrolRuntime();
      schedulePatrolTick(700);
    }
    const candidateCids = [removedIntentCid, prevPatrolCid].filter(Boolean);
    if (candidateCids.length > 0) {
      const remainingTabs = await queryGeminiOriginTabs().catch(() => []);
      const openCids = new Set(
        remainingTabs
          .filter((t) => t?.id !== id)
          .map((t) => extractConversationId(t.url || t.pendingUrl || ""))
          .filter(Boolean)
      );
      for (const oldCid of candidateCids) {
        if (!openCids.has(oldCid)) clearLiveStatus(oldCid);
      }
    }
    await chrome.storage.session.remove([
      dashboardKey(id, "status"),
      dashboardKey(id, "approval"),
      autoReloadCooldownKey(id)
    ]);
    const data = await chrome.storage.session.get(extensionCreatedTabsSessionKey);
    const created = data[extensionCreatedTabsSessionKey];
    if (created && typeof created === "object" && Object.hasOwn(created, String(id))) {
      const next = { ...created };
      delete next[String(id)];
      await chrome.storage.session.set({ [extensionCreatedTabsSessionKey]: next });
    }
  })().catch(() => {});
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

function defaultDeleteAssistConfig() {
  return {
    autoConfirmEnabled: false,
    countdownSeconds: 3,
    shortcutsEnabled: true
  };
}

function normalizeDeleteAssistConfig(raw) {
  const base = defaultDeleteAssistConfig();
  if (!raw || typeof raw !== "object") return base;
  const secs = Number(raw.countdownSeconds);
  return {
    autoConfirmEnabled: raw.autoConfirmEnabled === true,
    countdownSeconds: Number.isFinite(secs) ? Math.min(10, Math.max(1, Math.round(secs))) : base.countdownSeconds,
    shortcutsEnabled: raw.shortcutsEnabled !== false
  };
}

function normalizeDesktopAppUrl(raw) {
  if (typeof raw !== "string") return "gemini://";
  const trimmed = raw.trim().slice(0, 300);
  if (!trimmed) return "gemini://";
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!schemeMatch) return "gemini://";
  const scheme = schemeMatch[1].toLowerCase();
  if (scheme === "javascript" || scheme === "data" || scheme === "vbscript") return "gemini://";
  return trimmed;
}

const validWatchStrategies = new Set(["patrol", "multi-tab"]);

function defaultAutoApprovalConfig() {
  return {
    masterPaused: false,
    autoOpenBackgroundTab: true,
    singleTabFocusMode: true,
    watchStrategy: "patrol",
    patrolAutoHibernate: false,
    desktopAppUrl: "gemini://",
    deleteAssist: defaultDeleteAssistConfig(),
    targets: []
  };
}

const recentSpaTransitions = new Map();
const SPA_TRANSITION_TITLE_GUARD_MS = 3200;

function isGenericGeminiPlaceholderTitle(raw) {
  const t = typeof raw === "string"
    ? raw.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim()
    : "";
  return !t || /^(?:Google\s+Gemini|Gemini|新しいチャット|new\s+chat|チャットを新規作成|無題のチャット|無題の会話|untitled(?:\s+chat)?)$/i.test(t);
}

function isPlaceholderConversationTitle(raw) {
  const t = typeof raw === "string"
    ? raw.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim()
    : "";
  return !t || isGenericGeminiPlaceholderTitle(t) || /^会話\s+[A-Za-z0-9_-]{4,16}$/.test(t);
}

function cleanGeminiTitle(title) {
  if (typeof title !== "string") return "";
  const normalized = title
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return "";
  const cleaned = normalized
    .replace(/^(?:\(\d+\)|[•●])\s*/, "")
    .replace(/\s*[-–—|·:]\s*(?:Google\s+Gemini|Gemini)\s*$/i, "")
    .replace(/^(?:Google\s+Gemini|Gemini)\s*[-–—|·:]\s*/i, "")
    .trim();
  return isGenericGeminiPlaceholderTitle(cleaned) ? "" : cleaned;
}

function lookupSidebarCatalogEntry(sidebarCatalog, cid) {
  if (!cid || !sidebarCatalog) return null;
  if (sidebarCatalog instanceof Map) return sidebarCatalog.get(cid) || null;
  if (Array.isArray(sidebarCatalog)) {
    return sidebarCatalog.find((entry) => entry && entry.id === cid) || null;
  }
  if (typeof sidebarCatalog === "object") {
    return sidebarCatalog[cid] || null;
  }
  return null;
}

function indexSidebarCatalogById(sidebarCatalog) {
  const map = new Map();
  if (!sidebarCatalog) return map;
  if (sidebarCatalog instanceof Map) {
    for (const [k, v] of sidebarCatalog.entries()) {
      if (k && v) map.set(k, v);
    }
    return map;
  }
  if (Array.isArray(sidebarCatalog)) {
    for (const entry of sidebarCatalog) {
      if (entry?.id && !map.has(entry.id)) map.set(entry.id, entry);
    }
    return map;
  }
  if (typeof sidebarCatalog === "object") {
    for (const [k, v] of Object.entries(sidebarCatalog)) {
      if (k && v) map.set(k, v);
    }
  }
  return map;
}

function resolveKnownConversationTitle(cid, config, sidebarCatalog) {
  if (!cid) return "";
  const catEntry = lookupSidebarCatalogEntry(sidebarCatalog, cid);
  const catTitle = cleanGeminiTitle(catEntry?.title || "");
  if (catTitle && !isPlaceholderConversationTitle(catTitle)) return catTitle;
  const target = Array.isArray(config?.targets) ? config.targets.find((t) => t?.id === cid) : null;
  const targetTitle = cleanGeminiTitle(target?.title || "");
  if (targetTitle && !isPlaceholderConversationTitle(targetTitle)) return targetTitle;
  return "";
}

function recordRecentSpaTransition(tabId, { targetCid = "", prevTitle = "", expectedTitle = "" } = {}) {
  if (typeof tabId !== "number" || !targetCid) return;
  const now = Date.now();
  for (const [k, v] of recentSpaTransitions) {
    if (now - (v?.at || 0) > SPA_TRANSITION_TITLE_GUARD_MS * 2) recentSpaTransitions.delete(k);
  }
  recentSpaTransitions.set(tabId, {
    targetCid,
    prevTitle: cleanGeminiTitle(prevTitle),
    expectedTitle: cleanGeminiTitle(expectedTitle),
    at: now
  });
}

function isTitleOwnedByOtherSidebarConv(title, cid, sidebarCatalog) {
  if (!title || !sidebarCatalog) return false;
  const entries = sidebarCatalog instanceof Map
    ? sidebarCatalog.values()
    : (Array.isArray(sidebarCatalog) ? sidebarCatalog : Object.values(sidebarCatalog));
  for (const entry of entries) {
    if (!entry || !entry.id || entry.id === cid) continue;
    const otherTitle = cleanGeminiTitle(entry.title || "");
    if (otherTitle && otherTitle === title) return true;
  }
  return false;
}

function resolveTabConversationTitle(tab, cid, config, sidebarCatalog) {
  // v4.18.0: Official sidebar title is the canonical source of truth.
  // Checking it before tab.title prevents momentary title mismatches when Gemini SPA
  // updates location.href before document.title catches up.
  const catEntry = lookupSidebarCatalogEntry(sidebarCatalog, cid);
  const catTitle = cleanGeminiTitle(catEntry?.title || "");
  if (catTitle && !isPlaceholderConversationTitle(catTitle)) {
    return { title: catTitle, reliableForPersist: true };
  }

  const rawCleaned = cleanGeminiTitle(tab?.title);
  const tr = typeof tab?.id === "number" ? recentSpaTransitions.get(tab.id) : null;
  const isFreshTransition = Boolean(
    tr &&
    tr.targetCid === cid &&
    (Date.now() - tr.at) < SPA_TRANSITION_TITLE_GUARD_MS
  );
  if (isFreshTransition) {
    const isStalePrev = Boolean(rawCleaned && tr.prevTitle && rawCleaned === tr.prevTitle && rawCleaned !== tr.expectedTitle);
    if (!rawCleaned || isStalePrev) {
      const known = tr.expectedTitle || resolveKnownConversationTitle(cid, config, sidebarCatalog);
      return { title: known || `会話 ${cid.slice(0, 8)}`, reliableForPersist: false };
    }
  }
  if (rawCleaned && !isPlaceholderConversationTitle(rawCleaned)) {
    if (isTitleOwnedByOtherSidebarConv(rawCleaned, cid, sidebarCatalog)) {
      const known = resolveKnownConversationTitle(cid, config, sidebarCatalog);
      return { title: known || `会話 ${cid.slice(0, 8)}`, reliableForPersist: false };
    }
    return { title: rawCleaned, reliableForPersist: true };
  }
  const known = resolveKnownConversationTitle(cid, config, sidebarCatalog);
  return { title: known || rawCleaned || `会話 ${cid.slice(0, 8)}`, reliableForPersist: false };
}

function extractConversationId(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
  if (!URL.canParse(trimmed)) return "";
  const url = new URL(trimmed);
  if (url.origin !== geminiOrigin) return "";
  const match = url.pathname.match(/^(?:\/u\/\d+)?\/(?:app\/([A-Za-z0-9_-]+)|gem\/[A-Za-z0-9_-]+\/([A-Za-z0-9_-]+))(?:\/|$)/);
  return match ? (match[1] || match[2] || "") : "";
}

function extractAccountPrefix(value) {
  if (typeof value !== "string" || !URL.canParse(value.trim())) return "";
  const url = new URL(value.trim());
  if (url.origin !== geminiOrigin) return "";
  const m = url.pathname.match(/^(\/u\/\d+)(?:\/|$)/);
  return m ? m[1] : "";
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

function preserveAccountPrefixUrl(incomingUrl, fallbackUrl, id) {
  const incomingNormalized = typeof incomingUrl === "string" && incomingUrl ? normalizeTargetUrl(incomingUrl, id) : "";
  if (incomingNormalized && extractAccountPrefix(incomingNormalized)) {
    return incomingNormalized;
  }
  const fallbackPrefix = extractAccountPrefix(fallbackUrl);
  if (fallbackPrefix) {
    if (typeof fallbackUrl === "string" && URL.canParse(fallbackUrl.trim())) {
      const fb = new URL(fallbackUrl.trim());
      if (fb.origin === geminiOrigin && extractConversationId(fb.href) === id) {
        return fb.origin + fb.pathname;
      }
    }
    return `${geminiOrigin}${fallbackPrefix}/app/${id}`;
  }
  return incomingNormalized || normalizeTargetUrl(fallbackUrl, id);
}

function normalizePermissionMode(rawMode, fallbackWatching = false) {
  if (typeof rawMode === "string" && selectablePermissionModes.has(rawMode)) {
    return rawMode;
  }
  return fallbackWatching === true ? "turbo" : "review";
}

function normalizeAutoApprovalConfig(raw) {
  const base = defaultAutoApprovalConfig();
  if (!raw || typeof raw !== "object") return base;

  if (!Array.isArray(raw.targets) && typeof raw.targetConversationId === "string") {
    const legacyId = extractConversationId(raw.targetConversationId);
    if (!legacyId) return base;
    const mode = raw.enabled === true ? "turbo" : "review";
    return {
      masterPaused: false,
      autoOpenBackgroundTab: true,
      targets: [{
        id: legacyId,
        url: normalizeTargetUrl(raw.targetUrlInput, legacyId),
        title: `会話 ${legacyId.slice(0, 8)}`,
        mode,
        watching: mode !== "review",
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
    const mode = normalizePermissionMode(item.mode, item.watching === true);
    targets.push({
      id,
      url: normalizeTargetUrl(item.url, id),
      title: cleanGeminiTitle(item.title) || `会話 ${id.slice(0, 8)}`,
      mode,
      watching: mode !== "review",
      modeSource: item.modeSource === "project-default" ? "project-default" : "manual",
      addedAt: Number.isFinite(item.addedAt) ? item.addedAt : Date.now()
    });
  }
  return {
    masterPaused: raw.masterPaused === true,
    autoOpenBackgroundTab: raw.autoOpenBackgroundTab !== false,
    singleTabFocusMode: raw.singleTabFocusMode !== false,
    watchStrategy: validWatchStrategies.has(raw.watchStrategy) ? raw.watchStrategy : "patrol",
    patrolAutoHibernate: raw.patrolAutoHibernate === true,
    desktopAppUrl: normalizeDesktopAppUrl(raw.desktopAppUrl),
    deleteAssist: normalizeDeleteAssistConfig(raw.deleteAssist),
    targets
  };
}

function enqueueTabEnsure(fn) {
  const next = tabEnsureQueue.then(fn, fn);
  tabEnsureQueue = next.catch(() => {});
  return next;
}

async function resolveWatchedGroupForTab(windowId, tabId, currentTabGroupId, groupMap) {
  const noGroup = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
  let groupId = Number.isInteger(groupMap[windowId]) ? groupMap[windowId] : null;

  if (groupId !== null && groupId >= 0) {
    try {
      const existing = await chrome.tabGroups.get(groupId);
      if (!existing || existing.windowId !== windowId) groupId = null;
    } catch {
      groupId = null;
    }
  }

  if (groupId === null && chrome.tabGroups?.query) {
    try {
      const matches = await chrome.tabGroups.query({ windowId, title: watchedGroupTitle });
      if (matches.length > 0) {
        groupId = matches[0].id;
      }
    } catch {
      groupId = null;
    }
  }

  if (groupId !== null && groupId >= 0) {
    if (currentTabGroupId !== groupId) {
      groupId = await chrome.tabs.group({ groupId, tabIds: [tabId] });
    }
    await chrome.tabGroups.update(groupId, {
      title: watchedGroupTitle,
      color: watchedGroupColor
    }).catch(() => {});
    groupMap[windowId] = groupId;
    return groupId;
  }

  if (currentTabGroupId !== undefined && currentTabGroupId !== noGroup) {
    // 別グループ所属時も監視専用グループへ移動
  }
  const createdGroupId = await chrome.tabs.group({
    createProperties: { windowId },
    tabIds: [tabId]
  });
  await chrome.tabGroups.update(createdGroupId, {
    title: watchedGroupTitle,
    color: watchedGroupColor
  }).catch(() => {});
  groupMap[windowId] = createdGroupId;
  return createdGroupId;
}


// =====================================================================
// v4.9.0 / v4.19.0: Hybrid Signal-Driven Patrol Worker Coordinator
//                   + Jitter, Adaptive Backoff, Soft Rate Limit & 429 Circuit Breaker
// =====================================================================
const PATROL_HOT_TTL_MS = PATROL_BASE_TIMINGS.hotTtlMs;
const PATROL_ATTENTION_COOLDOWN_MS = PATROL_BASE_TIMINGS.attentionCooldownMs;
const PATROL_HOT_COOLDOWN_MS = PATROL_BASE_TIMINGS.hotCooldownMs;
const PATROL_SWEEP_COOLDOWN_MS = PATROL_BASE_TIMINGS.sweepCooldownMs;
const PATROL_MIN_DWELL_MS = PATROL_BASE_TIMINGS.minDwellMs;
const PATROL_POST_APPROVAL_DWELL_MS = PATROL_BASE_TIMINGS.postApprovalDwellMs;
const PATROL_HIBERNATE_IDLE_MS = PATROL_BASE_TIMINGS.hibernateIdleMs;
const patrolRuntimeSessionKey = "gemini-patrol-runtime-v1";
const reloadHandoffStorageKey = "geminiReloadHandoffV1";
const RELOAD_HANDOFF_TTL_MS = 120_000;
const circuitBreakerProbeAlarm = "gemini-circuit-breaker-probe";
const LIVE_STATUS_PENDING_TTL_MS = 3 * 60_000;
const LIVE_STATUS_STREAMING_TTL_MS = 10 * 60_000;

const patrolRuntime = {
  patrolTabId: null,
  currentConvId: "",
  lastNavigatedAt: 0,
  lastApprovalAt: 0,
  lastActiveSignalAt: Date.now(),
  hibernated: false,
  tickTimer: null,
  nextTickDueAt: 0,
  tickInFlight: false,
  hydrated: false,
  persistTimer: null,
  visitedAtByConv: {},
  hotUntilByConv: {},
  emptyVisitsByConv: {},
  jitterFactorByConv: {},
  spaFailuresByConv: {},
  unfocusedPulseFailuresByConv: {},
  liveStatusByConv: {},
  liveStatusAtByConv: {},
  rateHistory: [],
  slowStartUntil: 0,
  circuitBreaker: {
    blocked: false,
    reason: "",
    detail: "",
    blockedAt: 0,
    lastProbeAt: 0,
    lastClearedAt: 0,
    probeUrl: "https://gemini.google.com/app",
    anomalyCount: 0,
    consecutiveRedirectFailures: 0,
    probeAttempts: 0
  },
  priorityQueue: []
};

let patrolHydratePromise = null;
let reloadHandoffRestored = false;

async function saveReloadHandoffSnapshot() {
  if (!chrome.storage?.local?.set) return;
  await ensurePatrolRuntimeHydrated();
  let sessionData = {};
  try {
    if (chrome.storage?.session?.get) {
      sessionData = await chrome.storage.session.get([
        extensionCreatedTabsSessionKey,
        protectedTabsSessionKey,
        watchedGroupsSessionKey
      ]);
    }
  } catch {}
  const snapshot = {
    savedAt: Date.now(),
    patrolRuntime: {
      patrolTabId: patrolRuntime.patrolTabId,
      currentConvId: patrolRuntime.currentConvId,
      lastNavigatedAt: patrolRuntime.lastNavigatedAt,
      lastApprovalAt: patrolRuntime.lastApprovalAt,
      lastActiveSignalAt: patrolRuntime.lastActiveSignalAt,
      hibernated: patrolRuntime.hibernated,
      visitedAtByConv: patrolRuntime.visitedAtByConv,
      hotUntilByConv: patrolRuntime.hotUntilByConv,
      emptyVisitsByConv: patrolRuntime.emptyVisitsByConv,
      spaFailuresByConv: patrolRuntime.spaFailuresByConv,
      rateHistory: patrolRuntime.rateHistory,
      slowStartUntil: patrolRuntime.slowStartUntil,
      circuitBreaker: patrolRuntime.circuitBreaker,
      priorityQueue: patrolRuntime.priorityQueue
    },
    extensionCreatedTabs: sessionData?.[extensionCreatedTabsSessionKey] ?? {},
    protectedTabs: Array.isArray(sessionData?.[protectedTabsSessionKey]) ? sessionData[protectedTabsSessionKey] : [],
    watchedGroups: sessionData?.[watchedGroupsSessionKey] ?? {}
  };
  await chrome.storage.local.set({ [reloadHandoffStorageKey]: snapshot });
}

async function restoreReloadHandoffIfPresent() {
  if (reloadHandoffRestored) return;
  reloadHandoffRestored = true;
  if (!chrome.storage?.local?.get) return;
  try {
    const data = await chrome.storage.local.get(reloadHandoffStorageKey);
    const handoff = data?.[reloadHandoffStorageKey];
    if (!handoff || typeof handoff !== "object") return;
    await chrome.storage.local.remove(reloadHandoffStorageKey).catch(() => {});
    const savedAt = Number(handoff.savedAt) || 0;
    if (savedAt <= 0 || (Date.now() - savedAt) > RELOAD_HANDOFF_TTL_MS) return;

    const liveTabs = chrome.tabs?.query ? await chrome.tabs.query({}).catch(() => []) : [];
    const liveTabIds = new Set(
      (Array.isArray(liveTabs) ? liveTabs : [])
        .map((t) => t?.id)
        .filter((id) => Number.isInteger(id))
    );

    const saved = handoff.patrolRuntime;
    if (saved && typeof saved === "object") {
      if (patrolRuntime.patrolTabId === null && Number.isInteger(saved.patrolTabId) && liveTabIds.has(saved.patrolTabId)) {
        patrolRuntime.patrolTabId = saved.patrolTabId;
      }
      if (!patrolRuntime.currentConvId && typeof saved.currentConvId === "string") {
        patrolRuntime.currentConvId = saved.currentConvId;
      }
      if (Number.isFinite(saved.lastNavigatedAt) && saved.lastNavigatedAt > patrolRuntime.lastNavigatedAt) {
        patrolRuntime.lastNavigatedAt = saved.lastNavigatedAt;
      }
      if (Number.isFinite(saved.lastApprovalAt) && saved.lastApprovalAt > patrolRuntime.lastApprovalAt) {
        patrolRuntime.lastApprovalAt = saved.lastApprovalAt;
      }
      if (Number.isFinite(saved.lastActiveSignalAt) && saved.lastActiveSignalAt > patrolRuntime.lastActiveSignalAt) {
        patrolRuntime.lastActiveSignalAt = saved.lastActiveSignalAt;
      }
      if (typeof saved.hibernated === "boolean" && patrolRuntime.patrolTabId !== null) {
        patrolRuntime.hibernated = saved.hibernated;
      }
      if (saved.visitedAtByConv && typeof saved.visitedAtByConv === "object") {
        patrolRuntime.visitedAtByConv = { ...saved.visitedAtByConv, ...patrolRuntime.visitedAtByConv };
      }
      if (saved.hotUntilByConv && typeof saved.hotUntilByConv === "object") {
        patrolRuntime.hotUntilByConv = { ...saved.hotUntilByConv, ...patrolRuntime.hotUntilByConv };
      }
      if (saved.emptyVisitsByConv && typeof saved.emptyVisitsByConv === "object") {
        patrolRuntime.emptyVisitsByConv = { ...saved.emptyVisitsByConv, ...patrolRuntime.emptyVisitsByConv };
      }
      if (saved.spaFailuresByConv && typeof saved.spaFailuresByConv === "object") {
        patrolRuntime.spaFailuresByConv = { ...saved.spaFailuresByConv, ...patrolRuntime.spaFailuresByConv };
      }
      if (Array.isArray(saved.rateHistory) && patrolRuntime.rateHistory.length === 0) {
        patrolRuntime.rateHistory = saved.rateHistory;
      }
      if (Number.isFinite(saved.slowStartUntil) && saved.slowStartUntil > patrolRuntime.slowStartUntil) {
        patrolRuntime.slowStartUntil = saved.slowStartUntil;
      }
      if (saved.circuitBreaker && typeof saved.circuitBreaker === "object" && !patrolRuntime.circuitBreaker.blocked) {
        patrolRuntime.circuitBreaker = {
          ...patrolRuntime.circuitBreaker,
          ...saved.circuitBreaker,
          blocked: saved.circuitBreaker.blocked === true
        };
      }
      if (Array.isArray(saved.priorityQueue) && saved.priorityQueue.length > 0) {
        const mergedQueue = [...patrolRuntime.priorityQueue];
        for (const cid of saved.priorityQueue) {
          if (typeof cid === "string" && cid && !mergedQueue.includes(cid)) mergedQueue.push(cid);
        }
        patrolRuntime.priorityQueue = mergedQueue.slice(0, 40);
      }
    }

    if (chrome.storage?.session?.set) {
      const sessionUpdates = {};
      if (handoff.extensionCreatedTabs && typeof handoff.extensionCreatedTabs === "object") {
        const filteredCreated = {};
        for (const [tidStr, meta] of Object.entries(handoff.extensionCreatedTabs)) {
          if (liveTabIds.has(Number(tidStr))) filteredCreated[tidStr] = meta;
        }
        if (Object.keys(filteredCreated).length > 0) {
          sessionUpdates[extensionCreatedTabsSessionKey] = filteredCreated;
        }
      }
      if (Array.isArray(handoff.protectedTabs)) {
        const filteredProtected = handoff.protectedTabs.filter((id) => Number.isInteger(id) && liveTabIds.has(id));
        if (filteredProtected.length > 0) {
          sessionUpdates[protectedTabsSessionKey] = filteredProtected;
        }
      }
      if (handoff.watchedGroups && typeof handoff.watchedGroups === "object" && Object.keys(handoff.watchedGroups).length > 0) {
        sessionUpdates[watchedGroupsSessionKey] = handoff.watchedGroups;
      }
      if (Object.keys(sessionUpdates).length > 0) {
        await chrome.storage.session.set(sessionUpdates).catch(() => {});
      }
    }
    schedulePersistPatrolRuntime();
  } catch {
    // ハンドオフ復元失敗時は通常の session 復元へフォールバック
  }
}

async function ensurePatrolRuntimeHydrated() {
  if (patrolRuntime.hydrated) return;
  if (patrolHydratePromise) return patrolHydratePromise;
  patrolHydratePromise = (async () => {
    try {
      if (chrome.storage?.session?.get) {
        const data = await chrome.storage.session.get(patrolRuntimeSessionKey);
        const saved = data?.[patrolRuntimeSessionKey];
        if (saved && typeof saved === "object") {
          if (patrolRuntime.patrolTabId === null && Number.isInteger(saved.patrolTabId)) {
            patrolRuntime.patrolTabId = saved.patrolTabId;
          }
          if (!patrolRuntime.currentConvId && typeof saved.currentConvId === "string") {
            patrolRuntime.currentConvId = saved.currentConvId;
          }
          if (Number.isFinite(saved.lastNavigatedAt) && saved.lastNavigatedAt > patrolRuntime.lastNavigatedAt) {
            patrolRuntime.lastNavigatedAt = saved.lastNavigatedAt;
          }
          if (Number.isFinite(saved.lastApprovalAt) && saved.lastApprovalAt > patrolRuntime.lastApprovalAt) {
            patrolRuntime.lastApprovalAt = saved.lastApprovalAt;
          }
          if (Number.isFinite(saved.lastActiveSignalAt) && saved.lastActiveSignalAt > patrolRuntime.lastActiveSignalAt) {
            patrolRuntime.lastActiveSignalAt = saved.lastActiveSignalAt;
          }
          if (typeof saved.hibernated === "boolean") {
            patrolRuntime.hibernated = saved.hibernated;
          }
          if (saved.visitedAtByConv && typeof saved.visitedAtByConv === "object") {
            patrolRuntime.visitedAtByConv = { ...saved.visitedAtByConv, ...patrolRuntime.visitedAtByConv };
          }
          if (saved.hotUntilByConv && typeof saved.hotUntilByConv === "object") {
            patrolRuntime.hotUntilByConv = { ...saved.hotUntilByConv, ...patrolRuntime.hotUntilByConv };
          }
          if (saved.emptyVisitsByConv && typeof saved.emptyVisitsByConv === "object") {
            patrolRuntime.emptyVisitsByConv = { ...saved.emptyVisitsByConv, ...patrolRuntime.emptyVisitsByConv };
          }
          if (saved.spaFailuresByConv && typeof saved.spaFailuresByConv === "object") {
            patrolRuntime.spaFailuresByConv = { ...saved.spaFailuresByConv, ...patrolRuntime.spaFailuresByConv };
          }
          if (Array.isArray(saved.rateHistory) && patrolRuntime.rateHistory.length === 0) {
            patrolRuntime.rateHistory = saved.rateHistory;
          }
          if (Number.isFinite(saved.slowStartUntil) && saved.slowStartUntil > patrolRuntime.slowStartUntil) {
            patrolRuntime.slowStartUntil = saved.slowStartUntil;
          }
          if (saved.circuitBreaker && typeof saved.circuitBreaker === "object" && !patrolRuntime.circuitBreaker.blocked) {
            patrolRuntime.circuitBreaker = {
              ...patrolRuntime.circuitBreaker,
              ...saved.circuitBreaker,
              blocked: saved.circuitBreaker.blocked === true
            };
          }
          if (Array.isArray(saved.priorityQueue) && saved.priorityQueue.length > 0) {
            const mergedQueue = [...patrolRuntime.priorityQueue];
            for (const cid of saved.priorityQueue) {
              if (typeof cid === "string" && cid && !mergedQueue.includes(cid)) mergedQueue.push(cid);
            }
            patrolRuntime.priorityQueue = mergedQueue.slice(0, 40);
          }
        }
      }
      await restoreReloadHandoffIfPresent();
    } catch {
      // session storage unavailable in test or restricted context
    } finally {
      patrolRuntime.hydrated = true;
    }
  })();
  return patrolHydratePromise;
}

function schedulePersistPatrolRuntime() {
  if (!chrome.storage?.session?.set) return;
  if (patrolRuntime.persistTimer !== null) return;
  patrolRuntime.persistTimer = setTimeout(() => {
    patrolRuntime.persistTimer = null;
    void (async () => {
      try {
        if (!patrolRuntime.hydrated) {
          await ensurePatrolRuntimeHydrated();
        }
        pruneExpiredLiveStatuses();
        await chrome.storage.session.set({
          [patrolRuntimeSessionKey]: {
            patrolTabId: patrolRuntime.patrolTabId,
            currentConvId: patrolRuntime.currentConvId,
            lastNavigatedAt: patrolRuntime.lastNavigatedAt,
            lastApprovalAt: patrolRuntime.lastApprovalAt,
            lastActiveSignalAt: patrolRuntime.lastActiveSignalAt,
            hibernated: patrolRuntime.hibernated,
            visitedAtByConv: patrolRuntime.visitedAtByConv,
            hotUntilByConv: patrolRuntime.hotUntilByConv,
            emptyVisitsByConv: patrolRuntime.emptyVisitsByConv,
            spaFailuresByConv: patrolRuntime.spaFailuresByConv,
            rateHistory: patrolRuntime.rateHistory,
            slowStartUntil: patrolRuntime.slowStartUntil,
            circuitBreaker: patrolRuntime.circuitBreaker,
            priorityQueue: patrolRuntime.priorityQueue
          }
        });
      } catch {}
    })();
  }, 250);
}

function getFreshLiveStatus(cid, now = Date.now()) {
  if (!cid) return "";
  const state = patrolRuntime.liveStatusByConv?.[cid] || "";
  if (!state) return "";
  const updatedAt = Number(patrolRuntime.liveStatusAtByConv?.[cid]) || 0;
  const ttl = state === "pending"
    ? LIVE_STATUS_PENDING_TTL_MS
    : (state === "streaming" ? LIVE_STATUS_STREAMING_TTL_MS : 0);
  if (ttl <= 0 || updatedAt <= 0 || (now - updatedAt) >= ttl) {
    delete patrolRuntime.liveStatusByConv[cid];
    if (patrolRuntime.liveStatusAtByConv) delete patrolRuntime.liveStatusAtByConv[cid];
    return "";
  }
  return state;
}

function setLiveStatus(cid, state, now = Date.now()) {
  if (!cid) return "";
  if (!patrolRuntime.liveStatusByConv) patrolRuntime.liveStatusByConv = {};
  if (!patrolRuntime.liveStatusAtByConv) patrolRuntime.liveStatusAtByConv = {};
  const prev = getFreshLiveStatus(cid, now);
  if (state === "pending" || state === "streaming") {
    patrolRuntime.liveStatusByConv[cid] = state;
    patrolRuntime.liveStatusAtByConv[cid] = now;
  } else {
    delete patrolRuntime.liveStatusByConv[cid];
    delete patrolRuntime.liveStatusAtByConv[cid];
  }
  return prev;
}

function clearLiveStatus(cid) {
  if (!cid) return;
  if (patrolRuntime.liveStatusByConv) delete patrolRuntime.liveStatusByConv[cid];
  if (patrolRuntime.liveStatusAtByConv) delete patrolRuntime.liveStatusAtByConv[cid];
}

function pruneExpiredLiveStatuses(now = Date.now()) {
  if (!patrolRuntime.liveStatusByConv) return;
  for (const cid of Object.keys(patrolRuntime.liveStatusByConv)) {
    getFreshLiveStatus(cid, now);
  }
}

function resetConversationPatrolBackoff(cid) {
  if (!cid) return;
  patrolRuntime.emptyVisitsByConv[cid] = 0;
  schedulePersistPatrolRuntime();
}

function recordPatrolVisitOutcome(cid, cost = 1, now = Date.now(), { preserveBackoff = false } = {}) {
  if (cid) {
    patrolRuntime.visitedAtByConv[cid] = now;
    const isLiveStreaming = getFreshLiveStatus(cid, now) === "streaming";
    if (!preserveBackoff && !isLiveStreaming) {
      patrolRuntime.emptyVisitsByConv[cid] = (patrolRuntime.emptyVisitsByConv[cid] || 0) + 1;
    }
    patrolRuntime.jitterFactorByConv[cid] = rollTriangularFactor(0.25);
  }
  patrolRuntime.rateHistory = recordPatrolRateConsumption(patrolRuntime.rateHistory, { now, cost });
  schedulePersistPatrolRuntime();
}

function isPatrolSlowStartActive(now = Date.now()) {
  return patrolRuntime.slowStartUntil > now;
}

async function scheduleCircuitBreakerProbeAlarm({ force = false } = {}) {
  if (!chrome.alarms?.create) return;
  if (!force) {
    const existing = await Promise.resolve(chrome.alarms.get?.(circuitBreakerProbeAlarm)).catch(() => null);
    if (existing) return;
  }
  const attempts = Math.max(0, Number(patrolRuntime.circuitBreaker.probeAttempts) || 0);
  const delayInMinutes = Math.min(5, Math.max(2, 2 + attempts));
  try {
    await chrome.alarms.create(circuitBreakerProbeAlarm, { delayInMinutes });
  } catch {}
}

async function runCircuitBreakerAutoProbe() {
  await ensurePatrolRuntimeHydrated();
  if (!patrolRuntime.circuitBreaker.blocked) {
    await Promise.resolve(chrome.alarms?.clear?.(circuitBreakerProbeAlarm)).catch(() => {});
    return { skipped: true, blocked: false };
  }
  const probe = await probeGeminiBackendHealth(patrolRuntime.circuitBreaker.probeUrl, true);
  if (probe.healthy) {
    clearPatrolCircuitBreaker("auto-probe-recovered");
    return { ok: true, blocked: false, recovered: true };
  }
  patrolRuntime.circuitBreaker.probeAttempts = (patrolRuntime.circuitBreaker.probeAttempts || 0) + 1;
  schedulePersistPatrolRuntime();
  await scheduleCircuitBreakerProbeAlarm({ force: true });
  return { ok: true, blocked: true, recovered: false, reason: probe.reason };
}

function tripPatrolCircuitBreaker(reason, detail = "", hintUrl = "") {
  const now = Date.now();
  const prevBlocked = patrolRuntime.circuitBreaker.blocked;
  patrolRuntime.circuitBreaker.blocked = true;
  patrolRuntime.circuitBreaker.reason = String(reason || "rate-limited");
  patrolRuntime.circuitBreaker.detail = String(detail || "バックエンド通信制限を検知したため自動巡回を一時停止しました。");
  if (!prevBlocked) {
    patrolRuntime.circuitBreaker.blockedAt = now;
    patrolRuntime.circuitBreaker.probeAttempts = 0;
  }
  if (hintUrl) {
    patrolRuntime.circuitBreaker.probeUrl = resolveGeminiProbeUrl(hintUrl);
  }
  if (patrolRuntime.tickTimer !== null) {
    clearTimeout(patrolRuntime.tickTimer);
    patrolRuntime.tickTimer = null;
  }
  patrolRuntime.nextTickDueAt = 0;
  schedulePersistPatrolRuntime();
  void scheduleCircuitBreakerProbeAlarm().catch(() => {});
  broadcastRealtimeSync("patrol_circuit_breaker", {
    blocked: true,
    reason: patrolRuntime.circuitBreaker.reason,
    detail: patrolRuntime.circuitBreaker.detail,
    blockedAt: patrolRuntime.circuitBreaker.blockedAt
  });
}

function clearPatrolCircuitBreaker(source = "manual") {
  const now = Date.now();
  const wasBlocked = patrolRuntime.circuitBreaker.blocked;
  patrolRuntime.circuitBreaker.blocked = false;
  patrolRuntime.circuitBreaker.reason = "";
  patrolRuntime.circuitBreaker.detail = "";
  patrolRuntime.circuitBreaker.anomalyCount = 0;
  patrolRuntime.circuitBreaker.consecutiveRedirectFailures = 0;
  patrolRuntime.circuitBreaker.probeAttempts = 0;
  patrolRuntime.circuitBreaker.lastClearedAt = now;
  void Promise.resolve(chrome.alarms?.clear?.(circuitBreakerProbeAlarm)).catch(() => {});
  schedulePersistPatrolRuntime();
  if (wasBlocked) {
    patrolRuntime.slowStartUntil = now + PATROL_BASE_TIMINGS.slowStartDurationMs;
    broadcastRealtimeSync("patrol_circuit_breaker", {
      blocked: false,
      source,
      slowStartUntil: patrolRuntime.slowStartUntil
    });
    schedulePatrolTick(applyTriangularJitter(2_500, 0.25));
  }
}

async function probeGeminiBackendHealth(hintUrl = "", force = false) {
  await ensurePatrolRuntimeHydrated();
  const now = Date.now();
  const targetUrl = resolveGeminiProbeUrl(hintUrl || patrolRuntime.circuitBreaker.probeUrl);
  patrolRuntime.circuitBreaker.probeUrl = targetUrl;
  if (!force && now - patrolRuntime.circuitBreaker.lastProbeAt < 25_000) {
    return { skipped: true, blocked: patrolRuntime.circuitBreaker.blocked, healthy: false, reason: "throttled" };
  }
  patrolRuntime.circuitBreaker.lastProbeAt = now;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 6_000);
  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      redirect: "follow",
      credentials: "include",
      cache: "no-store",
      signal: ac.signal
    });
    const outcome = classifyGeminiProbeOutcome({
      ok: res.ok,
      status: res.status,
      url: res.url || "",
      online: globalThis.navigator?.onLine !== false
    });
    if (outcome.healthy) {
      patrolRuntime.circuitBreaker.consecutiveRedirectFailures = 0;
      schedulePersistPatrolRuntime();
    }
    return outcome;
  } catch (err) {
    const isAbort = err && (err.name === "AbortError" || /\babort/i.test(String(err.message || "")));
    if (isAbort) {
      return { blocked: false, healthy: false, reason: "timeout" };
    }
    const outcome = classifyGeminiProbeOutcome({
      error: true,
      online: globalThis.navigator?.onLine !== false
    });
    if (outcome.reason === "cross-origin-redirect") {
      const nextCount = (patrolRuntime.circuitBreaker.consecutiveRedirectFailures || 0) + 1;
      patrolRuntime.circuitBreaker.consecutiveRedirectFailures = nextCount;
      schedulePersistPatrolRuntime();
      if (nextCount < 2) {
        // 単発の cross-origin-redirect はネットワーク瞬断でも起きるため即トリップしない
        return { blocked: false, healthy: false, reason: "cross-origin-redirect", transientRedirect: true, count: nextCount };
      }
    }
    return outcome;
  } finally {
    clearTimeout(timer);
  }
}

async function handleObservedRpcAnomaly(message) {
  await ensurePatrolRuntimeHydrated();
  const kind = String(message?.kind || "");
  const senderUrl = String(message?.url || "");
  if (senderUrl) {
    patrolRuntime.circuitBreaker.probeUrl = resolveGeminiProbeUrl(senderUrl);
  }
  if (kind === "http-429-or-block") {
    const reason = message?.status === 429 ? "http-429" : "sorry-redirect";
    tripPatrolCircuitBreaker(
      reason,
      "Gemini バックエンド通信で制限応答（429 / 確認画面リダイレクト）を検知したため、自動巡回を一時停止しました。",
      senderUrl
    );
    return { ok: true, blocked: true, reason };
  }

  patrolRuntime.circuitBreaker.anomalyCount = (patrolRuntime.circuitBreaker.anomalyCount || 0) + 1;
  const probe = await probeGeminiBackendHealth(senderUrl, false);
  if (probe.transientRedirect && !probe.blocked) {
    // 短い間隔をおいて確認再プローブを行い、2回連続失敗したときのみサーキットブレーカーを発動する
    setTimeout(() => {
      void (async () => {
        try {
          if (patrolRuntime.circuitBreaker.blocked) return;
          const retryProbe = await probeGeminiBackendHealth(senderUrl, true);
          if (retryProbe.blocked) {
            tripPatrolCircuitBreaker(
              retryProbe.reason || "cross-origin-redirect",
              "バックエンド通信エラーを検知し、連続した確認プローブで制限リダイレクトを確認したため自動巡回を一時停止しました。",
              senderUrl
            );
          }
        } catch {}
      })();
    }, 3_000);
    return { ok: true, blocked: false, reason: "cross-origin-redirect-recheck" };
  }
  if (probe.blocked) {
    tripPatrolCircuitBreaker(
      probe.reason || "cross-origin-redirect",
      "バックエンド通信エラーを検知し、確認プローブで制限リダイレクトを確認したため自動巡回を一時停止しました。",
      senderUrl
    );
    return { ok: true, blocked: true, reason: probe.reason };
  }
  if (!probe.healthy && (Number(message?.count) >= 3 || patrolRuntime.circuitBreaker.anomalyCount >= 3)) {
    tripPatrolCircuitBreaker(
      "rpc-network-block",
      "バックエンド RPC の連続失敗を検知したため、安全のため自動巡回を一時停止しました。",
      senderUrl
    );
    return { ok: true, blocked: true, reason: "rpc-network-block" };
  }
  return { ok: true, blocked: patrolRuntime.circuitBreaker.blocked, reason: probe.reason };
}

function markConversationHotForPatrol(cid, urgent = false) {
  if (!cid) return;
  const now = Date.now();
  patrolRuntime.hotUntilByConv[cid] = now + PATROL_HOT_TTL_MS;
  patrolRuntime.lastActiveSignalAt = now;
  if (urgent) {
    resetConversationPatrolBackoff(cid);
    patrolRuntime.priorityQueue = [cid, ...patrolRuntime.priorityQueue.filter((x) => x !== cid)].slice(0, 40);
  }
  schedulePersistPatrolRuntime();
}

function schedulePatrolTick(delayMs = 500, opts = {}) {
  if (opts.forceOpen) patrolRuntime.forceNextOpen = true;
  if (patrolRuntime.circuitBreaker.blocked && !opts.ignoreCircuitBreaker) return;
  const jitteredDelay = opts.noJitter ? Math.max(80, delayMs) : applyTriangularJitter(Math.max(80, delayMs), 0.18);
  const now = Date.now();
  const targetDueAt = now + jitteredDelay;
  // 既にそれより早い時刻の Tick が予約済みなら遅い遅延で上書きしない
  if (
    !opts.forceOpen &&
    patrolRuntime.tickTimer !== null &&
    patrolRuntime.nextTickDueAt > now &&
    targetDueAt >= patrolRuntime.nextTickDueAt
  ) {
    return;
  }
  if (patrolRuntime.tickTimer !== null) {
    clearTimeout(patrolRuntime.tickTimer);
  }
  patrolRuntime.nextTickDueAt = targetDueAt;
  patrolRuntime.tickTimer = setTimeout(() => {
    patrolRuntime.tickTimer = null;
    patrolRuntime.nextTickDueAt = 0;
    void runPatrolTick().catch(() => {});
  }, jitteredDelay);
}

async function reconcileWatchedTabsAndGroupsInternal(configArg) {
  const config = configArg ?? await getAutoApprovalConfig();
  const watchedIds = new Set(
    config.targets.filter((t) => t.watching === true).map((t) => t.id)
  );

  const [allTabs, sessionData, namedGroups] = await Promise.all([
    chrome.tabs.query({}),
    chrome.storage.session.get([watchedGroupsSessionKey, protectedTabsSessionKey, extensionCreatedTabsSessionKey]),
    chrome.tabGroups?.query ? chrome.tabGroups.query({ title: watchedGroupTitle }).catch(() => []) : Promise.resolve([])
  ]);

  const rawGroupMap = sessionData[watchedGroupsSessionKey];
  const groupMap = rawGroupMap && typeof rawGroupMap === "object" ? { ...rawGroupMap } : {};
  const prevProtected = new Set(
    Array.isArray(sessionData[protectedTabsSessionKey]) ? sessionData[protectedTabsSessionKey] : []
  );
  const rawCreated = sessionData[extensionCreatedTabsSessionKey];
  const createdMap = rawCreated && typeof rawCreated === "object" ? { ...rawCreated } : {};
  const managedGroupIds = new Set([
    ...Object.values(groupMap).filter((id) => Number.isInteger(id) && id >= 0),
    ...namedGroups.map((g) => g.id)
  ]);

  // 同一会話IDの監視対象タブが重複している場合、拡張が自動作成した非アクティブ重複タブを自動整理し、
  // グループ保護は代表タブ1つのみへ適用する（重複タブを監視グループに並ばせない）
  const watchedTabsByConv = new Map();
  for (const tab of allTabs) {
    if (tab.id === undefined) continue;
    const rawUrl = tab.url || tab.pendingUrl || "";
    if (!isGeminiTaskUrl(rawUrl)) continue;
    const cid = extractConversationId(rawUrl);
    if (!cid || !watchedIds.has(cid)) continue;
    const list = watchedTabsByConv.get(cid) ?? [];
    list.push(tab);
    watchedTabsByConv.set(cid, list);
  }

  const closedDuplicateTabIds = new Set();
  const canonicalWatchedTabByConv = new Map();
  for (const [cid, list] of watchedTabsByConv.entries()) {
    list.sort((a, b) => {
      const aActive = a.active ? 1 : 0;
      const bActive = b.active ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      const aExt = Object.hasOwn(createdMap, String(a.id)) ? 1 : 0;
      const bExt = Object.hasOwn(createdMap, String(b.id)) ? 1 : 0;
      if (aExt !== bExt) return aExt - bExt;
      return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
    });
    const primary = list[0];
    canonicalWatchedTabByConv.set(cid, primary.id);
    for (const dup of list.slice(1)) {
      if (!dup.active && Object.hasOwn(createdMap, String(dup.id))) {
        await chrome.tabs.remove(dup.id).catch(() => {});
        delete createdMap[String(dup.id)];
        closedDuplicateTabIds.add(dup.id);
      }
    }
  }

  const nextProtected = new Set();
  const noGroup = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
  const singleTabFocus = config.singleTabFocusMode !== false;
  const isPatrolMode = config.watchStrategy !== "multi-tab";
  const groupsToCollapse = new Set();

  if (isPatrolMode) {
    await ensurePatrolRuntimeHydrated();
    // If the user focused/activated the patrol worker tab, promote it to the human tab and detach patrolTabId
    const activeTabIds = new Set(allTabs.filter((t) => t.active && t.id !== undefined).map((t) => t.id));
    let detachedFocusedPatrolTab = false;
    if (patrolRuntime.patrolTabId !== null && activeTabIds.has(patrolRuntime.patrolTabId)) {
      patrolRuntime.patrolTabId = null;
      patrolRuntime.hibernated = false;
      detachedFocusedPatrolTab = true;
    }

    // Pick at most ONE background Gemini tab as the Patrol Worker tab; close excess extension-created/grouped background tabs
    const bgCandidates = allTabs.filter((tab) => {
      if (closedDuplicateTabIds.has(tab.id) || tab.id === undefined || tab.active || tab.pinned) return false;
      const rawUrl = tab.url || tab.pendingUrl || "";
      if (!isGeminiOriginUrl(rawUrl)) return false;
      const cid = extractConversationId(rawUrl);
      const inManaged = typeof tab.groupId === "number" && tab.groupId !== noGroup && managedGroupIds.has(tab.groupId);
      const isExtCreated = Object.hasOwn(createdMap, String(tab.id));
      const isWatchedCid = Boolean(cid) && watchedIds.has(cid);
      return tab.id === patrolRuntime.patrolTabId || inManaged || isExtCreated || isWatchedCid;
    });

    bgCandidates.sort((a, b) => {
      const aIsPatrol = a.id === patrolRuntime.patrolTabId ? 1 : 0;
      const bIsPatrol = b.id === patrolRuntime.patrolTabId ? 1 : 0;
      if (aIsPatrol !== bIsPatrol) return bIsPatrol - aIsPatrol;
      const aLive = !a.discarded ? 1 : 0;
      const bLive = !b.discarded ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
    });

    const chosenPatrolTab = (watchedIds.size > 0 && !config.masterPaused) ? (bgCandidates[0] || null) : null;
    patrolRuntime.patrolTabId = chosenPatrolTab?.id ?? null;
    if (chosenPatrolTab) {
      patrolRuntime.currentConvId = extractConversationId(chosenPatrolTab.url || chosenPatrolTab.pendingUrl || "") || patrolRuntime.currentConvId;
    } else {
      patrolRuntime.hibernated = false;
      if (detachedFocusedPatrolTab && watchedIds.size > 0 && !config.masterPaused) {
        schedulePatrolTick(650);
      }
    }
    schedulePersistPatrolRuntime();

    // Cleanly close surplus extension-managed background tabs so 40 tabs collapse to 1 patrol worker tab
    for (const extra of bgCandidates) {
      if (chosenPatrolTab && extra.id === chosenPatrolTab.id) continue;
      const inManaged = typeof extra.groupId === "number" && extra.groupId !== noGroup && managedGroupIds.has(extra.groupId);
      const isExtCreated = Object.hasOwn(createdMap, String(extra.id));
      if (inManaged || isExtCreated) {
        await chrome.tabs.remove(extra.id).catch(() => {});
        delete createdMap[String(extra.id)];
        closedDuplicateTabIds.add(extra.id);
      }
    }

    for (const tab of allTabs) {
      if (closedDuplicateTabIds.has(tab.id)) continue;
      if (tab.id === undefined || tab.windowId === undefined) continue;
      const inManagedGroup = typeof tab.groupId === "number" && tab.groupId !== noGroup && managedGroupIds.has(tab.groupId);
      const isChosenPatrol = chosenPatrolTab && tab.id === chosenPatrolTab.id;

      if (isChosenPatrol) {
        try {
          const assignedGroupId = await resolveWatchedGroupForTab(tab.windowId, tab.id, tab.groupId, groupMap);
          if (Number.isInteger(assignedGroupId) && assignedGroupId >= 0) {
            managedGroupIds.add(assignedGroupId);
            if (singleTabFocus) groupsToCollapse.add(assignedGroupId);
          }
          const isHibernating = patrolRuntime.hibernated === true && config.patrolAutoHibernate === true;
          const desiredAutoDiscardable = isHibernating;
          if (tab.autoDiscardable !== desiredAutoDiscardable) {
            await chrome.tabs.update(tab.id, { autoDiscardable: desiredAutoDiscardable }).catch(() => {});
          }
          if (!isHibernating) {
            nextProtected.add(tab.id);
            if (!tab.discarded && verifiedSpaBridgeTabs.get(tab.id) !== 3) {
              await injectPageBridgeIntoTab(tab.id);
            }
          }
        } catch {}
      } else {
        if (inManagedGroup) {
          await chrome.tabs.ungroup(tab.id).catch(() => {});
        }
        if ((inManagedGroup || prevProtected.has(tab.id)) && tab.autoDiscardable === false) {
          await chrome.tabs.update(tab.id, { autoDiscardable: true }).catch(() => {});
        }
      }
    }

    if (singleTabFocus && chrome.tabGroups?.update) {
      for (const gid of groupsToCollapse) {
        await chrome.tabGroups.update(gid, { collapsed: true }).catch(() => {});
      }
    }

    await chrome.storage.session.set({
      [watchedGroupsSessionKey]: groupMap,
      [protectedTabsSessionKey]: Array.from(nextProtected),
      [extensionCreatedTabsSessionKey]: createdMap
    });
    return;
  }

  for (const tab of allTabs) {
    if (closedDuplicateTabIds.has(tab.id)) continue;
    if (tab.id === undefined || tab.windowId === undefined) continue;
    const rawUrl = tab.url || tab.pendingUrl || "";
    const isGemini = isGeminiTaskUrl(rawUrl);
    const cid = isGemini ? extractConversationId(rawUrl) : "";
    const shouldManage = Boolean(cid) && watchedIds.has(cid) && canonicalWatchedTabByConv.get(cid) === tab.id;
    const inManagedGroup = typeof tab.groupId === "number" &&
      tab.groupId !== noGroup &&
      managedGroupIds.has(tab.groupId);

    if (shouldManage) {
      try {
        if (tab.pinned) {
          await chrome.tabs.update(tab.id, { pinned: false });
        }
        if (singleTabFocus && tab.active) {
          // 案A: アクティブな1タブだけは監視グループ外（表示スロット）に出し、他の監視タブは折りたたんで隠す
          if (inManagedGroup) {
            await chrome.tabs.ungroup(tab.id).catch(() => {});
          }
        } else {
          const assignedGroupId = await resolveWatchedGroupForTab(
            tab.windowId,
            tab.id,
            tab.groupId,
            groupMap
          );
          if (Number.isInteger(assignedGroupId) && assignedGroupId >= 0) {
            managedGroupIds.add(assignedGroupId);
            if (singleTabFocus) groupsToCollapse.add(assignedGroupId);
          }
        }
        if (tab.autoDiscardable !== false) {
          await chrome.tabs.update(tab.id, { autoDiscardable: false });
        }
        nextProtected.add(tab.id);
        if (!tab.discarded && verifiedSpaBridgeTabs.get(tab.id) !== 3) {
          await injectPageBridgeIntoTab(tab.id);
        }
      } catch {
        // 閉じられたタブ等は無視
      }
    } else {
      const wasProtected = prevProtected.has(tab.id);

      if (inManagedGroup) {
        await chrome.tabs.ungroup(tab.id).catch(() => {});
      }
      if ((inManagedGroup || wasProtected) && tab.autoDiscardable === false) {
        await chrome.tabs.update(tab.id, { autoDiscardable: true }).catch(() => {});
      }
    }
  }

  if (singleTabFocus && chrome.tabGroups?.update) {
    for (const gid of groupsToCollapse) {
      await chrome.tabGroups.update(gid, { collapsed: true }).catch(() => {});
    }
  }

  await chrome.storage.session.set({
    [watchedGroupsSessionKey]: groupMap,
    [protectedTabsSessionKey]: Array.from(nextProtected),
    [extensionCreatedTabsSessionKey]: createdMap
  });
}

function reconcileWatchedTabsAndGroups(configArg) {
  return enqueueTabEnsure(() => reconcileWatchedTabsAndGroupsInternal(configArg));
}

let debouncedReconcileTimer = null;
function scheduleDebouncedReconcileWatchedTabs(delayMs = 300) {
  if (debouncedReconcileTimer !== null) clearTimeout(debouncedReconcileTimer);
  const waitMs = Math.max(delayMs, suppressActivatedReconcileUntil - Date.now() + 60);
  debouncedReconcileTimer = setTimeout(() => {
    debouncedReconcileTimer = null;
    if (Date.now() < suppressActivatedReconcileUntil) {
      scheduleDebouncedReconcileWatchedTabs(180);
      return;
    }
    void getAutoApprovalConfig().then((cfg) => reconcileWatchedTabsAndGroups(cfg)).catch(() => {});
  }, Math.max(80, waitMs));
}

function schedulePostOpenHeartbeats(tabId) {
  for (const delayMs of [400, 1200, 2600, 4500, 6800]) {
    setTimeout(() => {
      void (async () => {
        try {
          const [tab, config] = await Promise.all([
            chrome.tabs.get(tabId),
            getAutoApprovalConfig()
          ]);
          if (!tab || tab.discarded || config.masterPaused) return;
          if (!isTargetWatching(config, extractConversationId(tab.url || tab.pendingUrl))) return;
          await injectPageBridgeIntoTab(tab.id);
          await deliverAutoApprovalToTab(tab, config, "heartbeat");
        } catch {
          // タブが閉じられていた場合等は無視
        }
      })();
    }, delayMs);
  }
}


async function runPatrolTick() {
  if (patrolRuntime.tickInFlight) return;
  patrolRuntime.tickInFlight = true;
  const forceOpen = patrolRuntime.forceNextOpen === true;
  patrolRuntime.forceNextOpen = false;
  try {
    await ensurePatrolRuntimeHydrated();
    if (patrolRuntime.circuitBreaker.blocked) return;
    const config = await getAutoApprovalConfig();
    if (config.masterPaused || config.watchStrategy === "multi-tab") return;
    const watchedTargets = config.targets.filter((t) => t.watching === true);
    if (watchedTargets.length === 0) return;

    const [allTabs, sidebarCatalog, sessionData] = await Promise.all([
      queryGeminiOriginTabs(),
      getSidebarCatalog(),
      chrome.storage.session.get(extensionCreatedTabsSessionKey)
    ]);

    const now = Date.now();
    const slowStartActive = isPatrolSlowStartActive(now);
    const isGloballyIdle =
      now - patrolRuntime.lastActiveSignalAt >= PATROL_HIBERNATE_IDLE_MS &&
      now - patrolRuntime.lastApprovalAt >= PATROL_HIBERNATE_IDLE_MS;

    // Human tabs (active Gemini tabs ONLY in a currently focused Chrome window) handle their own conversation directly.
    // v4.19.17: When Chrome is unfocused (focusedWindowId === null), do NOT exclude active tabs in backgrounded windows from patrol.
    const focusedWin = await chrome.windows.getLastFocused().catch(() => null);
    const focusedWindowId = focusedWin?.focused ? focusedWin.id : null;
    const activeHumanCids = new Set();
    for (const t of allTabs) {
      if (t.active && focusedWindowId !== null && t.windowId === focusedWindowId && isGeminiTaskUrl(t.url || t.pendingUrl || "")) {
        const cid = extractConversationId(t.url || t.pendingUrl || "");
        if (cid) activeHumanCids.add(cid);
      }
    }

    let patrolTab = patrolRuntime.patrolTabId !== null
      ? allTabs.find((t) => t.id === patrolRuntime.patrolTabId && !t.active) || null
      : null;

    if (!patrolTab) {
      await reconcileWatchedTabsAndGroupsInternal(config);
      if (patrolRuntime.patrolTabId !== null) {
        patrolTab = await chrome.tabs.get(patrolRuntime.patrolTabId).catch(() => null);
        if (patrolTab?.active) {
          patrolRuntime.patrolTabId = null;
          patrolTab = null;
        }
      }
    }

    // Build prioritized candidate queue
    const candidates = [];
    const targetMap = new Map(watchedTargets.map((t) => [t.id, t]));

    // 0. Urgent priorityQueue items (newly toggled Turbo, manual open, or newly flagged)
    while (patrolRuntime.priorityQueue.length > 0) {
      const qid = patrolRuntime.priorityQueue[0];
      if (!targetMap.has(qid) || activeHumanCids.has(qid)) {
        patrolRuntime.priorityQueue.shift();
        continue;
      }
      candidates.push({ target: targetMap.get(qid), tier: 0, reason: "urgent" });
      break;
    }

    const sidebarCatalogMap = indexSidebarCatalogById(sidebarCatalog);
    let nearestCooldownWaitMs = Infinity;
    for (const target of watchedTargets) {
      if (activeHumanCids.has(target.id)) continue;
      if (candidates.some((c) => c.target.id === target.id)) continue;
      const cat = sidebarCatalogMap.get(target.id);
      const nativeStatus = cat?.nativeStatus || "";
      const lastVisit = patrolRuntime.visitedAtByConv[target.id] || 0;
      const elapsed = now - lastVisit;
      const isHot = (patrolRuntime.hotUntilByConv[target.id] || 0) > now;
      const emptyVisits = patrolRuntime.emptyVisitsByConv[target.id] || 0;
      const jitterFactor = patrolRuntime.jitterFactorByConv[target.id] || 1;
      const isTopRecentSidebarTask = Boolean(
        cat?.inLatestScan &&
        Number.isInteger(cat.sidebarIndex) &&
        cat.sidebarIndex >= 0 &&
        cat.sidebarIndex < 20
      );

      const reqAttentionMs = computeRequiredPatrolCooldownMs({ tier: 1, emptyVisits: 0, slowStartActive, jitterFactor });
      const reqHotMs = computeRequiredPatrolCooldownMs({ tier: 2, emptyVisits, slowStartActive, jitterFactor });
      const reqManualMs = computeRequiredPatrolCooldownMs({ tier: 3, emptyVisits: 0, slowStartActive, jitterFactor });
      const reqSweepMs = computeRequiredPatrolCooldownMs({ tier: 4, emptyVisits, slowStartActive, jitterFactor });

      if (nativeStatus === "attention") {
        if (elapsed >= reqAttentionMs) {
          candidates.push({ target, tier: 1, reason: "attention", elapsed });
        } else {
          nearestCooldownWaitMs = Math.min(nearestCooldownWaitMs, reqAttentionMs - elapsed);
        }
      } else if (nativeStatus === "running" || nativeStatus === "unread" || isHot) {
        if (elapsed >= reqHotMs) {
          candidates.push({
            target,
            tier: 2,
            reason: nativeStatus === "running" ? "running" : (nativeStatus === "unread" ? "unread" : "hot"),
            elapsed
          });
        } else {
          nearestCooldownWaitMs = Math.min(nearestCooldownWaitMs, reqHotMs - elapsed);
        }
      } else if (forceOpen) {
        if (elapsed >= reqManualMs) {
          candidates.push({ target, tier: 3, reason: "manual-sweep", elapsed });
        } else {
          nearestCooldownWaitMs = Math.min(nearestCooldownWaitMs, reqManualMs - elapsed);
        }
      } else if (!config.patrolAutoHibernate) {
        // v4.20.2: When auto-hibernate is OFF (default), sweep ALL watched background tasks round-robin
        // without starving tasks at sidebarIndex >= 20 or after 3 minutes of global idle.
        if (elapsed >= reqSweepMs) {
          candidates.push({
            target,
            tier: 4,
            reason: isTopRecentSidebarTask
              ? "recent-watched-sweep"
              : (cat?.inLatestScan ? "sidebar-watched-sweep" : "off-sidebar-sweep"),
            elapsed,
            sidebarIndex: Number.isInteger(cat?.sidebarIndex) ? cat.sidebarIndex : 9999
          });
        } else {
          nearestCooldownWaitMs = Math.min(nearestCooldownWaitMs, reqSweepMs - elapsed);
        }
      }
    }

    candidates.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier === 4 && (a.sidebarIndex ?? 9999) !== (b.sidebarIndex ?? 9999)) {
        return (a.sidebarIndex ?? 9999) - (b.sidebarIndex ?? 9999);
      }
      return (b.elapsed || 0) - (a.elapsed || 0);
    });

    if (candidates.length === 0) {
      if (Number.isFinite(nearestCooldownWaitMs) && nearestCooldownWaitMs > 0) {
        schedulePatrolTick(Math.min(60_000, Math.max(400, nearestCooldownWaitMs + 250)));
        return;
      }
      // Idle: check optional auto-hibernate (default OFF)
      if (
        config.patrolAutoHibernate === true &&
        patrolTab?.id !== undefined &&
        !patrolTab.discarded &&
        isGloballyIdle
      ) {
        patrolRuntime.hibernated = true;
        await chrome.tabs.sendMessage(patrolTab.id, {
          source: "gemini-auto-approval",
          type: "patrol-prepare-hibernate"
        }).catch(() => {});
        await chrome.tabs.update(patrolTab.id, { autoDiscardable: true }).catch(() => {});
        await chrome.tabs.discard(patrolTab.id).catch(() => {});
      }
      return;
    }

    const chosen = candidates[0];
    const nextTarget = chosen.target;
    const chosenCat = sidebarCatalogMap.get(nextTarget.id);
    const chosenIsRunningOrStreaming =
      chosen.reason === "running" ||
      chosenCat?.nativeStatus === "running" ||
      getFreshLiveStatus(nextTarget.id, now) === "streaming";
    const scheduleNextPatrolAfterVisit = (visitedAt = now) => {
      if (candidates.length > 1) {
        const nextDelayBase = Math.round(
          PATROL_BASE_TIMINGS.nextCandidateDelayMs * (slowStartActive ? PATROL_BASE_TIMINGS.slowStartMultiplier : 1)
        );
        schedulePatrolTick(applyTriangularJitter(nextDelayBase, 0.28), { noJitter: true });
        return;
      }
      if (Number.isFinite(nearestCooldownWaitMs) && nearestCooldownWaitMs > 0) {
        schedulePatrolTick(Math.min(60_000, Math.max(400, nearestCooldownWaitMs + 250)));
        return;
      }
      if (!config.patrolAutoHibernate || chosen.tier <= 2) {
        const nextCooldown = computeRequiredPatrolCooldownMs({
          tier: chosen.tier === 0 ? 2 : chosen.tier,
          emptyVisits: patrolRuntime.emptyVisitsByConv[nextTarget.id] || 0,
          slowStartActive,
          jitterFactor: patrolRuntime.jitterFactorByConv[nextTarget.id] || 1
        });
        const elapsedSinceVisit = Math.max(0, Date.now() - visitedAt);
        schedulePatrolTick(Math.min(60_000, Math.max(2_000, nextCooldown - elapsedSinceVisit)));
      }
    };
    if (chosen.tier <= 2) {
      patrolRuntime.lastActiveSignalAt = now;
    }

    // v4.19.17: If nextTarget is already loaded in an unfocused/background Gemini tab, pulse it directly without extra SPA navigation.
    // Only commit visit state on confirmed heartbeat delivery; retry quickly on transient miss and fall back to normal patrolTab after consecutive failures.
    if (!patrolRuntime.unfocusedPulseFailuresByConv) {
      patrolRuntime.unfocusedPulseFailuresByConv = {};
    }
    const priorUnfocusedFails = patrolRuntime.unfocusedPulseFailuresByConv[nextTarget.id] || 0;
    const existingUnfocusedTab = priorUnfocusedFails < 2
      ? allTabs.find((t) =>
          t.id !== undefined &&
          !t.discarded &&
          t.id !== patrolTab?.id &&
          !(t.active && focusedWindowId !== null && t.windowId === focusedWindowId) &&
          extractConversationId(t.url || t.pendingUrl || "") === nextTarget.id
        )
      : null;
    if (existingUnfocusedTab) {
      await injectPageBridgeIntoTab(existingUnfocusedTab.id).catch(() => {});
      const delivered = await deliverAutoApprovalToTab(existingUnfocusedTab, config, "heartbeat");
      if (delivered) {
        delete patrolRuntime.unfocusedPulseFailuresByConv[nextTarget.id];
        patrolRuntime.visitedAtByConv[nextTarget.id] = now;
        if (!chosenIsRunningOrStreaming) {
          patrolRuntime.emptyVisitsByConv[nextTarget.id] = (patrolRuntime.emptyVisitsByConv[nextTarget.id] || 0) + 1;
        }
        patrolRuntime.jitterFactorByConv[nextTarget.id] = rollTriangularFactor(0.25);
        if (patrolRuntime.priorityQueue[0] === nextTarget.id) patrolRuntime.priorityQueue.shift();
        schedulePersistPatrolRuntime();
        scheduleNextPatrolAfterVisit(now);
        return;
      }
      const nextFails = priorUnfocusedFails + 1;
      patrolRuntime.unfocusedPulseFailuresByConv[nextTarget.id] = nextFails;
      if (nextFails < 2) {
        // Preserve priorityQueue & unvisited status and retry shortly
        schedulePatrolTick(600);
        return;
      }
      // 2+ consecutive delivery failures on existing tab -> fall through to dedicated patrolTab SPA patrol
    } else if (priorUnfocusedFails >= 2) {
      delete patrolRuntime.unfocusedPulseFailuresByConv[nextTarget.id];
    }

    // Create the single patrol tab if none exists yet
    if (!patrolTab) {
      if (!config.autoOpenBackgroundTab && !forceOpen) return;
      const openBudget = evaluatePatrolRateBudget(patrolRuntime.rateHistory, { now, tier: chosen.tier, cost: 2 });
      if (!openBudget.allowed) {
        schedulePatrolTick(openBudget.retryAfterMs);
        return;
      }
      patrolRuntime.hibernated = false;
      const rawCreated = sessionData[extensionCreatedTabsSessionKey];
      const createdMap = rawCreated && typeof rawCreated === "object" ? { ...rawCreated } : {};
      const created = await chrome.tabs.create({
        url: nextTarget.url,
        active: false,
        pinned: false
      }).catch(() => null);
      if (created?.id !== undefined) {
        patrolRuntime.patrolTabId = created.id;
        patrolRuntime.currentConvId = nextTarget.id;
        patrolRuntime.lastNavigatedAt = now;
        recordPatrolVisitOutcome(nextTarget.id, 2, now, { preserveBackoff: chosenIsRunningOrStreaming });
        if (patrolRuntime.priorityQueue[0] === nextTarget.id) patrolRuntime.priorityQueue.shift();
        createdMap[String(created.id)] = { conversationId: nextTarget.id, createdAt: now };
        await chrome.storage.session.set({ [extensionCreatedTabsSessionKey]: createdMap });
        await reconcileWatchedTabsAndGroupsInternal(config);
        schedulePostOpenHeartbeats(created.id);
        scheduleNextPatrolAfterVisit(now);
      }
      return;
    }

    // Wake hibernated / discarded patrol tab directly onto nextTarget
    if (patrolTab.discarded) {
      const wakeBudget = evaluatePatrolRateBudget(patrolRuntime.rateHistory, { now, tier: chosen.tier, cost: 2 });
      if (!wakeBudget.allowed) {
        schedulePatrolTick(wakeBudget.retryAfterMs);
        return;
      }
      patrolRuntime.hibernated = false;
      await chrome.tabs.update(patrolTab.id, { autoDiscardable: false, url: nextTarget.url, active: false }).catch(async () => {
        await chrome.tabs.reload(patrolTab.id).catch(() => {});
      });
      patrolRuntime.currentConvId = nextTarget.id;
      patrolRuntime.lastNavigatedAt = now;
      recordPatrolVisitOutcome(nextTarget.id, 2, now, { preserveBackoff: chosenIsRunningOrStreaming });
      if (patrolRuntime.priorityQueue[0] === nextTarget.id) patrolRuntime.priorityQueue.shift();
      schedulePostOpenHeartbeats(patrolTab.id);
      scheduleNextPatrolAfterVisit(now);
      return;
    }

    const currentCid = extractConversationId(patrolTab.url || patrolTab.pendingUrl || "");
    if (currentCid === nextTarget.id) {
      patrolRuntime.currentConvId = nextTarget.id;
      patrolRuntime.visitedAtByConv[nextTarget.id] = now;
      if (!chosenIsRunningOrStreaming) {
        patrolRuntime.emptyVisitsByConv[nextTarget.id] = (patrolRuntime.emptyVisitsByConv[nextTarget.id] || 0) + 1;
      }
      patrolRuntime.jitterFactorByConv[nextTarget.id] = rollTriangularFactor(0.25);
      if (patrolRuntime.priorityQueue[0] === nextTarget.id) patrolRuntime.priorityQueue.shift();
      schedulePersistPatrolRuntime();
      await deliverAutoApprovalToTab(patrolTab, config, "heartbeat");
      scheduleNextPatrolAfterVisit(now);
      return;
    }

    // Dwell guard: protect chained approvals & active streaming before moving patrol tab
    const baseMinDwell = Math.max(
      PATROL_MIN_DWELL_MS,
      now - patrolRuntime.lastApprovalAt < PATROL_POST_APPROVAL_DWELL_MS ? PATROL_POST_APPROVAL_DWELL_MS : 0
    );
    const minDwell = Math.round(baseMinDwell * (slowStartActive ? PATROL_BASE_TIMINGS.slowStartMultiplier : 1));
    const sinceNav = now - patrolRuntime.lastNavigatedAt;
    if (sinceNav < minDwell) {
      schedulePatrolTick(minDwell - sinceNav + 200);
      return;
    }

    // Soft transition rate budget check (same-origin lightweight SPA navigation uses cost 0.5)
    const navBudget = evaluatePatrolRateBudget(patrolRuntime.rateHistory, { now, tier: chosen.tier, cost: 0.5 });
    if (!navBudget.allowed) {
      schedulePatrolTick(navBudget.retryAfterMs);
      return;
    }

    const canLeaveRes = await chrome.tabs.sendMessage(patrolTab.id, {
      source: "gemini-auto-approval",
      type: "patrol-can-leave"
    }).catch(() => null);

    if (canLeaveRes?.busy) {
      schedulePatrolTick(2800);
      return;
    }
    await ensureSmoothLoopHydrated();
    // ストリーミング待機にも上限（20秒超または Tier <= 1 はブロックしない）を入れてライブロックを防ぐ
    if (
      canLeaveRes?.streaming &&
      smoothLoopConfig.targetConvId &&
      currentCid === smoothLoopConfig.targetConvId &&
      chosen.tier > 1 &&
      sinceNav < 20_000
    ) {
      schedulePatrolTick(4500);
      return;
    }
    if (canLeaveRes?.streaming && chosen.tier > 1 && sinceNav < 16_000) {
      schedulePatrolTick(4000);
      return;
    }

    // v4.19.10: パトロールタブが読み込み中のまま遷移すると content.js 未接続でフルリロード落ちするため、完了まで待機リスケジュール
    if (patrolTab.status === "loading") {
      schedulePatrolTick(1800);
      return;
    }

    // Navigate via lightweight SPA router click first; fallback to tabs.update only if not in sidebar DOM
    const patrolNavStartedAt = Date.now();
    let patrolBridgeReinjected = false;
    if (verifiedSpaBridgeTabs.get(patrolTab.id) !== 3) {
      await injectPageBridgeIntoTab(patrolTab.id);
      patrolBridgeReinjected = true;
    }
    const patrolPrepMs = Math.max(0, Date.now() - patrolNavStartedAt);
    recordRecentSpaTransition(patrolTab.id, {
      targetCid: nextTarget.id,
      prevTitle: patrolTab.title || "",
      expectedTitle: nextTarget.title || ""
    });
    const patrolNavPayload = {
      source: "gemini-auto-approval",
      type: "patrol-navigate",
      id: nextTarget.id,
      url: nextTarget.url,
      config,
      isPatrolWorker: true
    };
    let spaRes = await chrome.tabs.sendMessage(patrolTab.id, patrolNavPayload).catch(() => null);
    // v4.19.9: 拡張リロード直後は content.js 未接続で spaRes === null になるため、patrolBridgeReinjected に関わらず content.js を再注入して SPA 遷移を再試行
    if (!spaRes) {
      await chrome.scripting.executeScript({ target: { tabId: patrolTab.id }, files: ["content.js"] }).catch(() => {});
      if (!patrolBridgeReinjected) {
        await injectPageBridgeIntoTab(patrolTab.id, 1200, { force: true });
        patrolBridgeReinjected = true;
      }
      await new Promise((r) => setTimeout(r, 80));
      spaRes = await chrome.tabs.sendMessage(patrolTab.id, patrolNavPayload).catch(() => null);
    } else if (spaRes.reason === "bridge-timeout" && !patrolBridgeReinjected) {
      await injectPageBridgeIntoTab(patrolTab.id, 1200, { force: true });
      patrolBridgeReinjected = true;
      spaRes = await chrome.tabs.sendMessage(patrolTab.id, patrolNavPayload).catch(() => null);
    }

    let navCost = 0.5;
    if (spaRes?.ok) {
      if (patrolRuntime.spaFailuresByConv) {
        delete patrolRuntime.spaFailuresByConv[nextTarget.id];
      }
      if (spaRes.spaBridgeVersionAttr === "3" || typeof spaRes.routerSwitchMs === "number") {
        verifiedSpaBridgeTabs.set(patrolTab.id, 3);
      }
      const rMs = typeof spaRes.routerSwitchMs === "number" ? spaRes.routerSwitchMs : Math.max(0, Date.now() - patrolNavStartedAt - patrolPrepMs);
      recordSmoothTransitionSample({
        navId: crypto.randomUUID(),
        at: Date.now(),
        source: "patrol",
        method: spaRes.method || "spa-link",
        surface: spaRes.surface || "app",
        inSidebarDom: Boolean(spaRes.inSidebarDom),
        bridgeReinjected: patrolBridgeReinjected,
        reconcileAsync: true,
        fullReload: false,
        ipcPrepMs: patrolPrepMs,
        routerSwitchMs: rMs,
        totalSwitchMs: patrolPrepMs + rMs,
        domSchema: spaRes.domSchema || "",
        matchedSchema: spaRes.matchedSchema || "",
        routerCaps: spaRes.routerCaps
      });
    } else {
      if (!patrolRuntime.spaFailuresByConv) patrolRuntime.spaFailuresByConv = {};
      // v4.19.11: router-unresponsive on a non-urgent background sweep tick -> 1st failure retries SPA, 2nd consecutive falls back to tabs.update
      if (spaRes?.reason === "router-unresponsive" && chosen.tier > 1) {
        const spaFails = (patrolRuntime.spaFailuresByConv[nextTarget.id] || 0) + 1;
        patrolRuntime.spaFailuresByConv[nextTarget.id] = spaFails;
        schedulePersistPatrolRuntime();
        if (spaFails < 2) {
          schedulePatrolTick(4500);
          return;
        }
        delete patrolRuntime.spaFailuresByConv[nextTarget.id];
      } else {
        delete patrolRuntime.spaFailuresByConv[nextTarget.id];
      }
      verifiedSpaBridgeTabs.delete(patrolTab.id);
      const fullNavBudget = evaluatePatrolRateBudget(patrolRuntime.rateHistory, { now, tier: chosen.tier, cost: 2 });
      if (!fullNavBudget.allowed && chosen.tier > 1) {
        schedulePatrolTick(fullNavBudget.retryAfterMs);
        return;
      }
      navCost = 2;
      const rStart = Date.now();
      await chrome.tabs.update(patrolTab.id, { url: nextTarget.url, active: false }).catch(() => {});
      recordSmoothTransitionSample({
        navId: crypto.randomUUID(),
        at: Date.now(),
        source: "patrol",
        method: "tabs-update-reload",
        surface: spaRes?.surface || "app",
        inSidebarDom: Boolean(spaRes?.inSidebarDom),
        bridgeReinjected: patrolBridgeReinjected,
        reconcileAsync: true,
        fullReload: true,
        ipcPrepMs: patrolPrepMs,
        routerSwitchMs: (Number(spaRes?.routerSwitchMs) || 0) + Math.max(0, Date.now() - rStart),
        domSchema: spaRes?.domSchema || "",
        matchedSchema: spaRes?.matchedSchema || "",
        failureReason: spaRes ? (spaRes.reason || "spa-failed") : "content-unreachable",
        routerCaps: spaRes?.routerCaps
      });
    }

    const finishedAt = Date.now();
    const prevPatrolConvId = patrolRuntime.currentConvId;
    patrolRuntime.hibernated = false;
    patrolRuntime.currentConvId = nextTarget.id;
    patrolRuntime.lastNavigatedAt = finishedAt;
    if (prevPatrolConvId && prevPatrolConvId !== nextTarget.id) {
      const stillOpenElsewhere = allTabs.some(
        (t) => t?.id !== patrolTab.id && extractConversationId(t.url || t.pendingUrl || "") === prevPatrolConvId
      );
      if (!stillOpenElsewhere) clearLiveStatus(prevPatrolConvId);
    }
    recordPatrolVisitOutcome(nextTarget.id, navCost, finishedAt, { preserveBackoff: chosenIsRunningOrStreaming });
    if (patrolRuntime.priorityQueue[0] === nextTarget.id) patrolRuntime.priorityQueue.shift();
    schedulePostOpenHeartbeats(patrolTab.id);

    scheduleNextPatrolAfterVisit(finishedAt);
  } finally {
    patrolRuntime.tickInFlight = false;
  }
}

async function triggerPatrolForConversation(target, configArg, forceOpen = false) {
  const config = configArg ?? await getAutoApprovalConfig();
  if (config.watchStrategy === "multi-tab") {
    return await ensureBackgroundTabForConversation(target, config);
  }
  if (target?.id) {
    markConversationHotForPatrol(target.id, true);
  }
  await reconcileWatchedTabsAndGroups(config);
  schedulePatrolTick(120, { forceOpen });
  return null;
}

async function ensureBackgroundTabForConversation(target, configArg) {
  if (!target?.id || !target?.url) return null;
  return enqueueTabEnsure(async () => {
    const config = configArg ?? await getAutoApprovalConfig();
    const [allTabs, sessionData] = await Promise.all([
      chrome.tabs.query({}),
      chrome.storage.session.get(extensionCreatedTabsSessionKey)
    ]);
    const rawCreated = sessionData[extensionCreatedTabsSessionKey];
    const createdMap = rawCreated && typeof rawCreated === "object" ? { ...rawCreated } : {};

    const matchingTabs = allTabs.filter((tab) => {
      const cidFromUrl = extractConversationId(tab.url);
      const cidFromPending = extractConversationId(tab.pendingUrl);
      const cidFromCreated = createdMap[String(tab.id)]?.conversationId || "";
      return cidFromUrl === target.id || cidFromPending === target.id || cidFromCreated === target.id;
    });

    const existing = matchingTabs.find((t) => t.active) || matchingTabs[0] || null;
    let targetTab = existing;

    if (existing) {
      if (existing.pinned) {
        await chrome.tabs.update(existing.id, { pinned: false }).catch(() => {});
      }
      if (existing.discarded) {
        await chrome.tabs.reload(existing.id).catch(() => {});
      }
    } else if (!creatingConvIds.has(target.id)) {
      creatingConvIds.add(target.id);
      try {
        targetTab = await chrome.tabs.create({
          url: target.url,
          active: false,
          pinned: false
        });
        if (targetTab?.id !== undefined) {
          createdMap[String(targetTab.id)] = {
            conversationId: target.id,
            createdAt: Date.now()
          };
          await chrome.storage.session.set({ [extensionCreatedTabsSessionKey]: createdMap });
        }
      } catch {
        targetTab = null;
      } finally {
        creatingConvIds.delete(target.id);
      }
    }

    await reconcileWatchedTabsAndGroupsInternal(config);
    if (targetTab?.id !== undefined) {
      schedulePostOpenHeartbeats(targetTab.id);
    }
    return targetTab;
  });
}

let suppressActivatedReconcileUntil = 0;

function selectPreferredHumanGeminiTab(allTabs, preferredWindowId, excludeTabId, noGroup) {
  const candidates = allTabs.filter((t) =>
    !t.discarded &&
    t.id !== undefined &&
    t.id !== excludeTabId &&
    isGeminiAppUrl(t.url || t.pendingUrl || "")
  );
  if (candidates.length === 0) return null;
  const isUngrouped = (t) => typeof t.groupId !== "number" || t.groupId === noGroup;
  if (preferredWindowId != null) {
    const activeInFocused = candidates.find((t) => t.windowId === preferredWindowId && t.active);
    if (activeInFocused) return activeInFocused;
    const ungroupedInFocused = candidates.find((t) => t.windowId === preferredWindowId && isUngrouped(t));
    if (ungroupedInFocused) return ungroupedInFocused;
  }
  return candidates.find((t) => t.active)
    || candidates.find((t) => isUngrouped(t))
    || candidates[0];
}

function scheduleScrollToLatestForTab(tabId, cid = "", url = "", delays = [0]) {
  if (typeof tabId !== "number") return;
  for (const delay of delays) {
    const run = async () => {
      try {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab || !tab.active) return;
        const tabCid = extractConversationId(tab.url || tab.pendingUrl || "");
        if (cid && tabCid && tabCid !== cid) return;
        await chrome.tabs.sendMessage(tabId, {
          source: "gemini-auto-approval",
          type: "scroll-to-latest",
          id: cid,
          url
        });
      } catch {
        // タブ読み込み途中や遷移直後は次の遅延リトライに任せる
      }
    };
    if (delay <= 0) {
      void run();
    } else {
      setTimeout(() => { void run(); }, delay);
    }
  }
}

let smoothLoopHydrated = false;
let smoothLoopHydratePromise = null;
let smoothLoopConfig = normalizeSmoothLoopConfig({});
let smoothTelemetrySamples = [];
let smoothLoopRuntime = {
  lastDispatchAt: 0,
  lastDispatchMode: "",
  lastSubmitStrategy: "",
  lastAutoDispatchAt: 0,
  lastAutoBootAt: 0,
  lastAutoBootVersion: "",
  dailyAutoDispatchDate: "",
  dailyAutoDispatchCount: 0,
  sessionAutoDispatchCount: 0,
  dispatchedFingerprints: []
};
let smoothTelemetryPersistTimer = null;
let guardedAutoCheckTimer = null;
let guardedAutoDispatchInFlight = false;

async function ensureSmoothLoopHydrated() {
  if (smoothLoopHydrated) return;
  if (smoothLoopHydratePromise) {
    await smoothLoopHydratePromise;
    return;
  }
  smoothLoopHydratePromise = (async () => {
    try {
      const [localData, sessionData] = await Promise.all([
        chrome.storage.local.get([smoothLoopConfigKey, smoothTelemetryKey, smoothLoopRuntimeLocalKey]).catch(() => ({})),
        chrome.storage.session?.get ? chrome.storage.session.get(smoothLoopSessionKey).catch(() => ({})) : Promise.resolve({})
      ]);
      smoothLoopConfig = normalizeSmoothLoopConfig(localData?.[smoothLoopConfigKey] || {});
      if (Array.isArray(localData?.[smoothTelemetryKey])) {
        smoothTelemetrySamples = localData[smoothTelemetryKey].slice(-SMOOTH_LOOP_DEFAULTS.maxStoredSamples);
      }
      const rtLocal = localData?.[smoothLoopRuntimeLocalKey] && typeof localData[smoothLoopRuntimeLocalKey] === "object"
        ? localData[smoothLoopRuntimeLocalKey]
        : {};
      const rtSession = sessionData?.[smoothLoopSessionKey] && typeof sessionData[smoothLoopSessionKey] === "object"
        ? sessionData[smoothLoopSessionKey]
        : {};
      smoothLoopRuntime = {
        lastDispatchAt: Number(rtLocal.lastDispatchAt) || 0,
        lastDispatchMode: typeof rtLocal.lastDispatchMode === "string" ? rtLocal.lastDispatchMode : "",
        lastSubmitStrategy: typeof rtLocal.lastSubmitStrategy === "string" ? rtLocal.lastSubmitStrategy : "",
        lastAutoDispatchAt: Number(rtLocal.lastAutoDispatchAt) || 0,
        lastAutoBootAt: Number(rtLocal.lastAutoBootAt) || 0,
        lastAutoBootVersion: typeof rtLocal.lastAutoBootVersion === "string" ? rtLocal.lastAutoBootVersion : "",
        dailyAutoDispatchDate: typeof rtLocal.dailyAutoDispatchDate === "string" ? rtLocal.dailyAutoDispatchDate : "",
        dailyAutoDispatchCount: Number(rtLocal.dailyAutoDispatchCount) || 0,
        sessionAutoDispatchCount: Number(rtSession.sessionAutoDispatchCount) || 0,
        dispatchedFingerprints: Array.isArray(rtLocal.dispatchedFingerprints)
          ? rtLocal.dispatchedFingerprints.filter((x) => typeof x === "string").slice(-30)
          : []
      };
    } catch {}
    smoothLoopHydrated = true;
  })();
  try {
    await smoothLoopHydratePromise;
  } finally {
    smoothLoopHydratePromise = null;
  }
}

async function syncSmoothLoopPeriodicAlarm() {
  if (!chrome.alarms?.create || !chrome.alarms?.clear) return;
  // v4.19.8: mode === "auto" なら intervalMinutes === 0 でも 3 分間隔のバックグラウンド自律チェックを維持
  const shouldSchedule = (
    smoothLoopConfig.mode === "auto" &&
    Boolean(smoothLoopConfig.targetConvId)
  );
  if (shouldSchedule) {
    const rawInterval = Number(smoothLoopConfig.intervalMinutes);
    const period = rawInterval > 0
      ? Math.max(5, Math.min(1440, Math.round(rawInterval)))
      : 3;
    await chrome.alarms.create(smoothLoopPeriodicAlarm, { periodInMinutes: period }).catch(() => {});
  } else {
    await chrome.alarms.clear(smoothLoopPeriodicAlarm).catch(() => {});
  }
}

async function handlePostReloadSmoothLoopAutoBoot() {
  await ensureSmoothLoopHydrated();
  await syncSmoothLoopPeriodicAlarm();
  if (
    smoothLoopConfig.mode !== "auto" ||
    smoothLoopConfig.autoResumeAfterReload === false ||
    !smoothLoopConfig.targetConvId
  ) {
    return;
  }
  const now = Date.now();
  // Retain only fingerprints for the newly installed version so a fresh build automatically re-evaluates
  const currentPrefix = `${installedVersion}:`;
  smoothLoopRuntime.dispatchedFingerprints = smoothLoopRuntime.dispatchedFingerprints
    .filter((fp) => typeof fp === "string" && fp.startsWith(currentPrefix));
  smoothLoopRuntime.lastAutoBootAt = now;
  smoothLoopRuntime.lastAutoBootVersion = installedVersion;
  await persistSmoothLoopRuntime();
  scheduleGuardedAutoLoopCheck(8000, "post-reload");
}

function schedulePersistSmoothTelemetry() {
  if (smoothTelemetryPersistTimer !== null) return;
  smoothTelemetryPersistTimer = setTimeout(() => {
    smoothTelemetryPersistTimer = null;
    void chrome.storage.local.set({ [smoothTelemetryKey]: smoothTelemetrySamples }).catch(() => {});
  }, 350);
}

async function persistSmoothLoopRuntime() {
  await Promise.all([
    chrome.storage.local.set({
      [smoothLoopRuntimeLocalKey]: {
        lastDispatchAt: smoothLoopRuntime.lastDispatchAt,
        lastDispatchMode: smoothLoopRuntime.lastDispatchMode,
        lastSubmitStrategy: smoothLoopRuntime.lastSubmitStrategy,
        lastAutoDispatchAt: smoothLoopRuntime.lastAutoDispatchAt,
        lastAutoBootAt: smoothLoopRuntime.lastAutoBootAt,
        lastAutoBootVersion: smoothLoopRuntime.lastAutoBootVersion,
        dailyAutoDispatchDate: smoothLoopRuntime.dailyAutoDispatchDate,
        dailyAutoDispatchCount: smoothLoopRuntime.dailyAutoDispatchCount,
        dispatchedFingerprints: smoothLoopRuntime.dispatchedFingerprints.slice(-30)
      }
    }).catch(() => {}),
    chrome.storage.session?.set
      ? chrome.storage.session.set({
          [smoothLoopSessionKey]: {
            sessionAutoDispatchCount: smoothLoopRuntime.sessionAutoDispatchCount
          }
        }).catch(() => {})
      : Promise.resolve()
  ]);
}

function getSmoothLoopStateSnapshot() {
  const summary = summarizeSmoothTelemetry(smoothTelemetrySamples, installedVersion, smoothLoopConfig);
  const todayKey = getLocalDayKey(Date.now());
  const todayCount = smoothLoopRuntime.dailyAutoDispatchDate === todayKey
    ? smoothLoopRuntime.dailyAutoDispatchCount
    : 0;
  return {
    config: smoothLoopConfig,
    summary,
    reportPreview: buildSmoothLoopReportPrompt(summary, smoothLoopConfig),
    runtime: {
      lastDispatchAt: smoothLoopRuntime.lastDispatchAt,
      lastDispatchMode: smoothLoopRuntime.lastDispatchMode,
      lastSubmitStrategy: smoothLoopRuntime.lastSubmitStrategy,
      lastAutoDispatchAt: smoothLoopRuntime.lastAutoDispatchAt,
      lastAutoBootAt: smoothLoopRuntime.lastAutoBootAt,
      lastAutoBootVersion: smoothLoopRuntime.lastAutoBootVersion,
      dailyAutoDispatchDate: todayKey,
      dailyAutoDispatchCount: todayCount,
      sessionAutoDispatchCount: smoothLoopRuntime.sessionAutoDispatchCount,
      dispatchedFingerprints: smoothLoopRuntime.dispatchedFingerprints.slice(-10)
    }
  };
}

const pendingHydrationByNavId = new Map();
let smoothDispatchMutex = Promise.resolve();

function enqueueSmoothDispatch(taskFn) {
  const next = smoothDispatchMutex.then(taskFn, taskFn);
  smoothDispatchMutex = next.catch(() => {});
  return next;
}

function recordSmoothTransitionSample(rawSample) {
  smoothTelemetrySamples = appendTransitionSample(smoothTelemetrySamples, rawSample, installedVersion);
  const navId = typeof rawSample?.navId === "string" ? rawSample.navId : "";
  if (navId && pendingHydrationByNavId.has(navId)) {
    const earlyHydrationMs = pendingHydrationByNavId.get(navId);
    pendingHydrationByNavId.delete(navId);
    smoothTelemetrySamples = attachHydrationToSample(smoothTelemetrySamples, navId, earlyHydrationMs);
  }
  schedulePersistSmoothTelemetry();
  if (smoothLoopConfig.mode === "auto" && smoothLoopConfig.targetConvId) {
    if (rawSample?.source === "human") {
      scheduleGuardedAutoLoopCheck(2400, "auto");
    } else if (rawSample?.source === "patrol" && guardedAutoCheckTimer === null) {
      scheduleGuardedAutoLoopCheck(3200, "background");
    }
  }
}

function recordSmoothHydrationSample(navId, hydrationMs) {
  if (!navId) return;
  const updated = attachHydrationToSample(smoothTelemetrySamples, navId, hydrationMs);
  if (updated !== smoothTelemetrySamples) {
    smoothTelemetrySamples = updated;
    schedulePersistSmoothTelemetry();
    return;
  }
  // Buffer early hydration events arriving a few ms before recordSmoothTransitionSample completes
  if (!smoothTelemetrySamples.some((s) => s && s.navId === navId)) {
    pendingHydrationByNavId.set(navId, hydrationMs);
    if (pendingHydrationByNavId.size > 24) {
      const oldestKey = pendingHydrationByNavId.keys().next().value;
      if (oldestKey) pendingHydrationByNavId.delete(oldestKey);
    }
  }
}

function scheduleGuardedAutoLoopCheck(delayMs = 2400, triggerSource = "auto") {
  if (guardedAutoCheckTimer !== null) clearTimeout(guardedAutoCheckTimer);
  guardedAutoCheckTimer = setTimeout(() => {
    guardedAutoCheckTimer = null;
    void maybeRunGuardedAutoSmoothDispatch({ triggerSource }).catch(() => {});
  }, Math.max(400, delayMs));
}

let guardedAutoPreCheckInFlight = false;

async function maybeRunGuardedAutoSmoothDispatch({ triggerSource = "auto" } = {}) {
  if (guardedAutoDispatchInFlight || guardedAutoPreCheckInFlight) return;
  guardedAutoPreCheckInFlight = true;
  try {
    await ensureSmoothLoopHydrated();
    if (guardedAutoDispatchInFlight) return;
    if (smoothLoopConfig.mode !== "auto" || !smoothLoopConfig.targetConvId) return;
    const summary = summarizeSmoothTelemetry(smoothTelemetrySamples, installedVersion, smoothLoopConfig);
    const preGate = evaluateGuardedAutoGate({
      config: smoothLoopConfig,
      summary,
      runtimeState: smoothLoopRuntime,
      activeStreamingOnTarget: false,
      now: Date.now()
    });
    if (!preGate.allowed) return;
    await dispatchSmoothLoopReport({
      autoSend: smoothLoopConfig.autoSendEnabled !== false,
      triggerSource
    });
  } finally {
    guardedAutoPreCheckInFlight = false;
  }
}

async function waitForTabLoadComplete(tabId, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return null;
    if (tab.status === "complete" && !tab.discarded) return tab;
    await new Promise((r) => setTimeout(r, 150));
  }
  return await chrome.tabs.get(tabId).catch(() => null);
}

function isAutonomousTriggerSource(triggerSource) {
  return triggerSource === "auto" || triggerSource === "periodic" || triggerSource === "post-reload" || triggerSource === "background";
}

function dispatchSmoothLoopReport(options = {}) {
  if (isAutonomousTriggerSource(options.triggerSource) && guardedAutoDispatchInFlight) {
    return Promise.resolve({ ok: false, skipped: true, reason: "in-flight" });
  }
  return enqueueSmoothDispatch(() => dispatchSmoothLoopReportInternal(options));
}

async function dispatchSmoothLoopReportInternal({ autoSend = false, triggerSource = "manual" } = {}) {
  await ensureSmoothLoopHydrated();
  const cfg = { ...smoothLoopConfig };
  const isAutoTrigger = isAutonomousTriggerSource(triggerSource);
  const capturedTargetCid = cfg.targetConvId;
  if (!capturedTargetCid) {
    if (!isAutoTrigger) {
      throw new Error("改善先タスクの会話 ID または URL を設定してください。");
    }
    return { ok: false, reason: "missing-target-task" };
  }

  const summary = summarizeSmoothTelemetry(smoothTelemetrySamples, installedVersion, cfg);
  const promptText = buildSmoothLoopReportPrompt(summary, cfg);

  if (isAutoTrigger) {
    if (guardedAutoDispatchInFlight) return { ok: false, skipped: true, reason: "in-flight" };
    guardedAutoDispatchInFlight = true;
  }

  const isAutoStillAuthorized = () => (
    !isAutoTrigger ||
    (smoothLoopConfig.mode === "auto" && smoothLoopConfig.targetConvId === capturedTargetCid)
  );

  try {
    let targetTab = null;
    if (triggerSource === "manual") {
      targetTab = await focusConversationInSingleTabSlot({
        id: capturedTargetCid,
        url: cfg.targetUrl
      });
    } else {
      const allTabs = await queryGeminiOriginTabs();
      targetTab = allTabs.find((t) =>
        !t.discarded &&
        t.id !== patrolRuntime.patrolTabId &&
        extractConversationId(t.url || t.pendingUrl || "") === capturedTargetCid
      ) || allTabs.find((t) =>
        !t.discarded &&
        extractConversationId(t.url || t.pendingUrl || "") === capturedTargetCid
      ) || null;

      if (targetTab?.id !== undefined) {
        const busyCheck = await chrome.tabs.sendMessage(targetTab.id, {
          source: "gemini-auto-approval",
          type: "check-self-improve-busy"
        }).catch(() => null);
        if (busyCheck?.hasUserDraft) {
          return { ok: false, skipped: true, reason: "composer-has-draft" };
        }
        const gate = evaluateGuardedAutoGate({
          config: smoothLoopConfig,
          summary,
          runtimeState: smoothLoopRuntime,
          activeStreamingOnTarget: Boolean(busyCheck?.busy),
          now: Date.now()
        });
        if (!gate.allowed) {
          return { ok: false, skipped: true, reason: gate.reason };
        }
      } else {
        const gate = evaluateGuardedAutoGate({
          config: smoothLoopConfig,
          summary,
          runtimeState: smoothLoopRuntime,
          activeStreamingOnTarget: false,
          now: Date.now()
        });
        if (!gate.allowed) {
          return { ok: false, skipped: true, reason: gate.reason };
        }
        // v4.19.8: メモリ節約で破棄(discarded)された対象タブがあれば重複生成せずリロード復帰させる
        const discardedTarget = allTabs.find((t) =>
          t.discarded &&
          t.id !== patrolRuntime.patrolTabId &&
          extractConversationId(t.url || t.pendingUrl || "") === capturedTargetCid
        ) || null;
        if (discardedTarget?.id !== undefined) {
          await chrome.tabs.reload(discardedTarget.id).catch(() => {});
          targetTab = discardedTarget;
        } else {
          targetTab = await chrome.tabs.create({
            url: cfg.targetUrl,
            active: false,
            pinned: false
          }).catch(() => null);
        }
      }
    }

    if (!targetTab?.id) {
      return { ok: false, reason: "target-tab-unavailable", reportText: promptText };
    }

    await waitForTabLoadComplete(targetTab.id, 6500);
    if (!isAutoStillAuthorized()) {
      return { ok: false, skipped: true, reason: "auto-disabled-during-wait" };
    }
    const isBackgroundTarget = targetTab.active === false;
    if (isBackgroundTarget || verifiedSpaBridgeTabs.get(targetTab.id) !== 3) {
      await injectPageBridgeIntoTab(targetTab.id, 1200, { force: isBackgroundTarget });
    }
    if (!isAutoStillAuthorized()) {
      return { ok: false, skipped: true, reason: "auto-disabled-during-wait" };
    }

    const injectPayload = {
      source: "gemini-auto-approval",
      type: "inject-self-improve-report",
      id: capturedTargetCid,
      promptText,
      autoSend: autoSend === true,
      triggerSource: isAutoTrigger ? "auto" : triggerSource,
      preserveExistingDraft: isAutoTrigger,
      preferredModel: cfg.preferredModel || ""
    };

    let injectRes = await chrome.tabs.sendMessage(targetTab.id, injectPayload).catch(() => null);

    if (!injectRes) {
      await chrome.scripting.executeScript({ target: { tabId: targetTab.id }, files: ["content.js"] }).catch(() => {});
      if (!isAutoStillAuthorized()) {
        return { ok: false, skipped: true, reason: "auto-disabled-during-wait" };
      }
      injectRes = await chrome.tabs.sendMessage(targetTab.id, injectPayload).catch(() => null);
    }
    // v4.19.8: 新規/復帰バックグラウンドタブで Angular Quill の初期化が遅れた場合は 1 回だけ再試行
    if (isAutoTrigger && injectRes && !injectRes.ok && (injectRes.reason === "editor-not-found" || injectRes.reason === "route-mismatch")) {
      await new Promise((r) => setTimeout(r, 1500));
      if (!isAutoStillAuthorized()) {
        return { ok: false, skipped: true, reason: "auto-disabled-during-wait" };
      }
      injectRes = await chrome.tabs.sendMessage(targetTab.id, injectPayload).catch(() => injectRes);
    }

    if (injectRes?.ok) {
      const now = Date.now();
      const resultMode = injectRes.mode || (autoSend ? "sent" : "drafted");
      const wasDelivered = autoSend === true ? resultMode === "sent" : resultMode === "drafted";
      smoothLoopRuntime.lastDispatchAt = now;
      smoothLoopRuntime.lastDispatchMode = `${triggerSource}:${resultMode}`;
      smoothLoopRuntime.lastSubmitStrategy = typeof injectRes.submitStrategy === "string" ? injectRes.submitStrategy : "";
      if (isAutoTrigger && wasDelivered && summary.issueFingerprint) {
        const todayKey = getLocalDayKey(now);
        if (smoothLoopRuntime.dailyAutoDispatchDate !== todayKey) {
          smoothLoopRuntime.dailyAutoDispatchDate = todayKey;
          smoothLoopRuntime.dailyAutoDispatchCount = 0;
        }
        smoothLoopRuntime.lastAutoDispatchAt = now;
        smoothLoopRuntime.dailyAutoDispatchCount += 1;
        smoothLoopRuntime.sessionAutoDispatchCount += 1;
        if (!smoothLoopRuntime.dispatchedFingerprints.includes(summary.issueFingerprint)) {
          smoothLoopRuntime.dispatchedFingerprints.push(summary.issueFingerprint);
        }
      }
      await persistSmoothLoopRuntime();
      broadcastRealtimeSync("smooth_loop_dispatched", {
        mode: resultMode,
        submitStrategy: smoothLoopRuntime.lastSubmitStrategy,
        triggerSource,
        targetConvId: capturedTargetCid
      });
    }

    return {
      ...(injectRes || { ok: false, reason: "content-unreachable" }),
      targetConvId: capturedTargetCid,
      reportText: promptText
    };
  } finally {
    if (isAutoTrigger) {
      guardedAutoDispatchInFlight = false;
    }
  }
}

async function focusConversationInSingleTabSlot({ id = "", tabId = null, url = "", title = "", windowId = null } = {}) {
  const clickQueuedAt = Date.now();
  // v4.19.4: Human clicks NEVER enter enqueueTabEnsure (eliminates 2.6s-24.6s head-of-line blocking behind background tab-group reconciles)
  suppressActivatedReconcileUntil = Date.now() + 1400;
  void ensureSmoothLoopHydrated().catch(() => {});

  const explicitWinId = Number.isInteger(windowId) && windowId >= 0 ? windowId : null;
  const [config, allTabs, lastFocusedWin] = await Promise.all([
    getFastAutoApprovalConfig(),
    queryGeminiOriginTabs(),
    explicitWinId !== null
      ? Promise.resolve({ id: explicitWinId, focused: true })
      : (chrome.windows?.getLastFocused ? chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null) : Promise.resolve(null))
  ]);
  const preferredWindowId = explicitWinId ?? lastFocusedWin?.id ?? null;
  const cid = extractConversationId(id || url);
  const targetUrl = cid ? normalizeTargetUrl(url, cid) : (typeof url === "string" && isGeminiOriginUrl(url) ? url : `${geminiOrigin}/app`);
  const cleanPassedTitle = typeof title === "string" ? cleanGeminiTitle(title) : "";

  let targetTab = null;
  if (cid) {
    const matchingTabs = allTabs.filter((t) => extractConversationId(t.url || t.pendingUrl) === cid);
    if (typeof tabId === "number") {
      targetTab = matchingTabs.find((t) => t.id === tabId) || null;
    }
    if (!targetTab && matchingTabs.length > 0) {
      targetTab = (preferredWindowId != null ? matchingTabs.find((t) => !t.discarded && t.active && t.windowId === preferredWindowId) : null)
        || matchingTabs.find((t) => !t.discarded && t.active)
        || matchingTabs.find((t) => !t.discarded && t.id !== patrolRuntime.patrolTabId)
        || matchingTabs.find((t) => !t.discarded)
        || matchingTabs[0];
    }
  } else if (typeof tabId === "number") {
    targetTab = allTabs.find((t) => t.id === tabId) || await chrome.tabs.get(tabId).catch(() => null);
  }

  const noGroup = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
  const singleTabFocus = config.singleTabFocusMode !== false;
  const isPatrolMode = config.watchStrategy !== "multi-tab";

  const candidateHumanTab = singleTabFocus
    ? selectPreferredHumanGeminiTab(allTabs, preferredWindowId, isPatrolMode ? patrolRuntime.patrolTabId : null, noGroup)
    : null;
  const candidatePrevCid = candidateHumanTab
    ? extractConversationId(candidateHumanTab.url || candidateHumanTab.pendingUrl || "")
    : "";
  const canReuseHumanTabViaSpa = Boolean(
    candidateHumanTab &&
    (
      (isPatrolMode && (!targetTab || targetTab.id === patrolRuntime.patrolTabId || targetTab.id === candidateHumanTab.id)) ||
      (!isPatrolMode && !targetTab && (!candidatePrevCid || !isTargetWatching(config, candidatePrevCid)))
    )
  );

  if (canReuseHumanTabViaSpa && candidateHumanTab) {
    if (isPatrolMode && candidatePrevCid && candidatePrevCid !== cid && isTargetWatching(config, candidatePrevCid)) {
      markConversationHotForPatrol(candidatePrevCid, false);
      schedulePatrolTick(600);
    }
    // v4.19.13: Run tab activation concurrently with human-spa-navigate IPC so tab focus doesn't serialize before SPA click
    const tabActivatePromise = !candidateHumanTab.active
      ? chrome.tabs.update(candidateHumanTab.id, { active: true }).catch(() => {})
      : null;
    let needsDelayedScroll = false;
    if (candidatePrevCid !== cid) {
      const targetFromCfg = config.targets.find((t) => t.id === cid);
      const expectedTitle = (cleanPassedTitle && !isPlaceholderConversationTitle(cleanPassedTitle))
        ? cleanPassedTitle
        : ((targetFromCfg?.title && !isPlaceholderConversationTitle(targetFromCfg.title)) ? targetFromCfg.title : "");
      const navId = crypto.randomUUID();
      let bridgeReinjected = false;
      const ipcPrepMs = Math.max(0, Date.now() - clickQueuedAt);
      recordRecentSpaTransition(candidateHumanTab.id, {
        targetCid: cid,
        prevTitle: candidateHumanTab.title || "",
        expectedTitle
      });

      // v4.19.4 Fast Lane: Send human-spa-navigate IMMEDIATELY without pre-emptive executeScript (content.js handles Tier 1 & 1.5 directly in <5ms)
      let spaRes = cid
        ? await chrome.tabs.sendMessage(candidateHumanTab.id, {
            source: "gemini-auto-approval",
            type: "human-spa-navigate",
            navId,
            id: cid,
            url: targetUrl,
            expectedTitle,
            scrollToBottom: true
          }).catch(() => null)
        : null;

      if ((!spaRes || spaRes.reason === "bridge-timeout") && cid) {
        if (!spaRes) {
          await chrome.scripting.executeScript({ target: { tabId: candidateHumanTab.id }, files: ["content.js"] }).catch(() => {});
        }
        await injectPageBridgeIntoTab(candidateHumanTab.id, 1200, { force: !spaRes });
        bridgeReinjected = true;
        spaRes = await chrome.tabs.sendMessage(candidateHumanTab.id, {
          source: "gemini-auto-approval",
          type: "human-spa-navigate",
          navId,
          id: cid,
          url: targetUrl,
          expectedTitle,
          scrollToBottom: true
        }).catch(() => null);
      }

      if (tabActivatePromise) await tabActivatePromise;
      if (spaRes?.ok) {
        if (spaRes.spaBridgeVersionAttr === "3" || typeof spaRes.routerSwitchMs === "number") {
          verifiedSpaBridgeTabs.set(candidateHumanTab.id, 3);
        }
        if (cid) {
          const routerSwitchMs = typeof spaRes.routerSwitchMs === "number"
            ? spaRes.routerSwitchMs
            : Math.max(0, Date.now() - clickQueuedAt - ipcPrepMs);
          void ensureSmoothLoopHydrated().then(() => {
            recordSmoothTransitionSample({
              navId,
              at: Date.now(),
              source: "human",
              method: spaRes.method || "spa-link",
              surface: spaRes.surface || "app",
              inSidebarDom: Boolean(spaRes.inSidebarDom),
              bridgeReinjected,
              reconcileAsync: true,
              fullReload: false,
              ipcPrepMs,
              routerSwitchMs,
              totalSwitchMs: ipcPrepMs + routerSwitchMs,
              domSchema: spaRes.domSchema || "",
              matchedSchema: spaRes.matchedSchema || "",
              routerCaps: spaRes.routerCaps
            });
          }).catch(() => {});
        }
      } else {
        verifiedSpaBridgeTabs.delete(candidateHumanTab.id);
        const reloadStart = Date.now();
        await chrome.tabs.update(candidateHumanTab.id, { url: targetUrl, active: true }).catch(() => {});
        needsDelayedScroll = true;
        if (cid) {
          const routerSwitchMs = (Number(spaRes?.routerSwitchMs) || 0) + Math.max(0, Date.now() - reloadStart);
          void ensureSmoothLoopHydrated().then(() => {
            recordSmoothTransitionSample({
              navId,
              at: Date.now(),
              source: "human",
              method: "tabs-update-reload",
              surface: spaRes?.surface || "app",
              inSidebarDom: Boolean(spaRes?.inSidebarDom),
              bridgeReinjected,
              reconcileAsync: true,
              fullReload: true,
              ipcPrepMs,
              routerSwitchMs,
              totalSwitchMs: ipcPrepMs + routerSwitchMs,
              domSchema: spaRes?.domSchema || "",
              matchedSchema: spaRes?.matchedSchema || "",
              failureReason: spaRes ? (spaRes.reason || "spa-failed") : "content-unreachable",
              routerCaps: spaRes?.routerCaps
            });
          }).catch(() => {});
        }
      }
    } else if (cid) {
      if (tabActivatePromise) await tabActivatePromise;
      scheduleScrollToLatestForTab(candidateHumanTab.id, cid, targetUrl, [0]);
    }
    if (candidateHumanTab.windowId != null && explicitWinId === null) {
      void chrome.windows.update(candidateHumanTab.windowId, { focused: true }).catch(() => {});
    }
    if (needsDelayedScroll && cid) {
      scheduleScrollToLatestForTab(candidateHumanTab.id, cid, targetUrl, [650, 1500, 2600]);
    }
    targetTab = candidateHumanTab;
  } else {
    if (targetTab?.id !== undefined && targetTab.id === patrolRuntime.patrolTabId && isPatrolMode) {
      patrolRuntime.patrolTabId = null;
      patrolRuntime.hibernated = false;
      schedulePersistPatrolRuntime();
      schedulePatrolTick(650);
    }

    if (targetTab?.id !== undefined) {
      if (typeof targetTab.groupId === "number" && targetTab.groupId !== noGroup) {
        if (singleTabFocus) {
          await chrome.tabs.ungroup(targetTab.id).catch(() => {});
        } else if (chrome.tabGroups?.update) {
          await chrome.tabGroups.update(targetTab.groupId, { collapsed: false }).catch(() => {});
        }
      }
      const ipcPrepMs = Math.max(0, Date.now() - clickQueuedAt);
      const actStart = Date.now();
      const activated = await chrome.tabs.update(targetTab.id, { active: true }).catch(() => null);
      const reloaded = Boolean(activated?.discarded || targetTab.discarded);
      if (reloaded) {
        verifiedSpaBridgeTabs.delete(targetTab.id);
        await chrome.tabs.reload(targetTab.id).catch(() => {});
      }
      if (targetTab.windowId != null && explicitWinId === null) {
        void chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
      }
      if (cid) {
        const routerSwitchMs = Math.max(0, Date.now() - actStart);
        void ensureSmoothLoopHydrated().then(() => {
          recordSmoothTransitionSample({
            navId: crypto.randomUUID(),
            at: Date.now(),
            source: "human",
            method: reloaded ? "tabs-update-reload" : "tab-activate",
            fullReload: reloaded,
            bridgeReinjected: false,
            reconcileAsync: true,
            ipcPrepMs,
            routerSwitchMs,
            totalSwitchMs: ipcPrepMs + routerSwitchMs
          });
        }).catch(() => {});
        scheduleScrollToLatestForTab(targetTab.id, cid, targetUrl, reloaded ? [700, 1600, 2800] : [0, 350]);
      }
    } else {
      const targetWindowId = preferredWindowId;
      const ipcPrepMs = Math.max(0, Date.now() - clickQueuedAt);
      const createStart = Date.now();
      const createOpts = { url: targetUrl, active: true };
      if (targetWindowId != null) createOpts.windowId = targetWindowId;
      targetTab = await chrome.tabs.create(createOpts).catch(() => null);
      if (targetTab?.windowId != null && explicitWinId === null) {
        void chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
      }
      if (targetTab?.id !== undefined && cid) {
        const routerSwitchMs = Math.max(0, Date.now() - createStart);
        void ensureSmoothLoopHydrated().then(() => {
          recordSmoothTransitionSample({
            navId: crypto.randomUUID(),
            at: Date.now(),
            source: "human",
            method: "tab-create",
            fullReload: false,
            bridgeReinjected: false,
            reconcileAsync: true,
            ipcPrepMs,
            routerSwitchMs,
            totalSwitchMs: ipcPrepMs + routerSwitchMs
          });
        }).catch(() => {});
        scheduleScrollToLatestForTab(targetTab.id, cid, targetUrl, [700, 1600, 2800]);
      }
    }
  }

  if (targetTab?.id !== undefined && cid) {
    recentTabConversationIntents.set(targetTab.id, { cid, at: Date.now() });
  }
  scheduleDebouncedReconcileWatchedTabs(320);
  if (targetTab?.id !== undefined && cid && isTargetWatching(config, cid)) {
    schedulePostOpenHeartbeats(targetTab.id);
  }
  return targetTab;
}

async function handleSidebarLinkClick({ id = "", url = "" } = {}, senderTab = null) {
  suppressActivatedReconcileUntil = Date.now() + 1400;
  const [config, allTabs] = await Promise.all([
    getFastAutoApprovalConfig(),
    queryGeminiOriginTabs()
  ]);
  const cid = extractConversationId(id || url);
  const targetUrl = cid
    ? normalizeTargetUrl(url, cid)
    : (typeof url === "string" && isGeminiOriginUrl(url) ? url : `${geminiOrigin}/app`);
    const existingTab = cid
      ? allTabs.find((t) => extractConversationId(t.url || t.pendingUrl) === cid) || null
      : null;

    const noGroup = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
    const singleTabFocus = config.singleTabFocusMode !== false;
    let targetTab = null;

    if (existingTab?.id !== undefined) {
      if (existingTab.id === patrolRuntime.patrolTabId && config.watchStrategy !== "multi-tab") {
        patrolRuntime.patrolTabId = null;
        patrolRuntime.hibernated = false;
        schedulePersistPatrolRuntime();
        schedulePatrolTick(650);
      }
      if (singleTabFocus && typeof existingTab.groupId === "number" && existingTab.groupId !== noGroup) {
        await chrome.tabs.ungroup(existingTab.id).catch(() => {});
      }
      if (existingTab.discarded) {
        await chrome.tabs.reload(existingTab.id).catch(() => {});
      }
      await chrome.tabs.update(existingTab.id, { active: true }).catch(() => {});
      if (existingTab.windowId != null) {
        await chrome.windows.update(existingTab.windowId, { focused: true }).catch(() => {});
      }
      targetTab = existingTab;
    } else {
      const senderCid = senderTab ? extractConversationId(senderTab.url || senderTab.pendingUrl || "") : "";
      const senderIsWatched = Boolean(senderCid) && isTargetWatching(config, senderCid);
      if (senderTab?.id !== undefined && !senderIsWatched) {
        const sidebarCatalog = await getSidebarCatalog().catch(() => ({}));
        const expectedTitle = resolveKnownConversationTitle(cid, config, sidebarCatalog);
        await injectPageBridgeIntoTab(senderTab.id);
        recordRecentSpaTransition(senderTab.id, {
          targetCid: cid,
          prevTitle: senderTab.title || "",
          expectedTitle
        });
        const spaRes = cid
          ? await chrome.tabs.sendMessage(senderTab.id, {
              source: "gemini-auto-approval",
              type: "human-spa-navigate",
              id: cid,
              url: targetUrl,
              expectedTitle
            }).catch(() => null)
          : null;
        if (spaRes?.ok) {
          targetTab = senderTab;
        } else {
          targetTab = await chrome.tabs.update(senderTab.id, { url: targetUrl, active: true }).catch(() => null);
        }
      } else {
        targetTab = await chrome.tabs.create({ url: targetUrl, active: true }).catch(() => null);
        if (targetTab?.windowId != null) {
          await chrome.windows.update(targetTab.windowId, { focused: true }).catch(() => {});
        }
      }
    }

  scheduleDebouncedReconcileWatchedTabs(320);
  if (targetTab?.id !== undefined && cid && isTargetWatching(config, cid)) {
    schedulePostOpenHeartbeats(targetTab.id);
  }
  return { ok: true, tabId: targetTab?.id ?? null };
}

async function pulseWatchedBackgroundTabs(configArg, onlyInactive = true) {
  if (fastPulseInFlight) return;
  fastPulseInFlight = true;
  try {
    const config = configArg ?? await getAutoApprovalConfig();
    if (config.masterPaused) return;
    const [tabs, focusedWin] = await Promise.all([
      queryGeminiTasks(),
      onlyInactive ? chrome.windows.getLastFocused().catch(() => null) : Promise.resolve(null)
    ]);
    const focusedWindowId = focusedWin?.focused ? focusedWin.id : null;
    const targets = tabs.filter((tab) => {
      if (tab.id === undefined || tab.discarded) return false;
      if (config.watchStrategy !== "multi-tab" && patrolRuntime.hibernated && tab.id === patrolRuntime.patrolTabId) return false;
      if (onlyInactive && tab.active && focusedWindowId !== null && tab.windowId === focusedWindowId) return false;
      return isTargetWatching(config, extractConversationId(tab.url || tab.pendingUrl));
    });
    if (targets.length === 0) return;
    await Promise.allSettled(targets.map((tab) => deliverAutoApprovalToTab(tab, config, "heartbeat")));
  } finally {
    fastPulseInFlight = false;
  }
}

function syncFastPulseLoop(hasActiveWatch) {
  if (hasActiveWatch) {
    if (fastPulseTimerId === null) {
      fastPulseTimerId = setInterval(() => {
        void pulseWatchedBackgroundTabs(null, true).catch(() => {});
      }, fastPulseIntervalMs);
    }
  } else if (fastPulseTimerId !== null) {
    clearInterval(fastPulseTimerId);
    fastPulseTimerId = null;
  }
}

async function reconcileWatchHeartbeatAlarm(configArg) {
  const config = configArg ?? await getAutoApprovalConfig();
  const hasActiveWatch = !config.masterPaused && config.targets.some((t) => t.watching === true);
  syncFastPulseLoop(hasActiveWatch);
  if (hasActiveWatch) {
    if (!await chrome.alarms.get(watchHeartbeatAlarm)) {
      await chrome.alarms.create(watchHeartbeatAlarm, { periodInMinutes: 0.5 });
    }
  } else {
    await chrome.alarms.clear(watchHeartbeatAlarm);
  }
}

async function deliverAutoApprovalToTab(tab, config, type = "config") {
  if (tab?.id === undefined || tab.discarded) return false;
  const isWatched = isTargetWatching(config, extractConversationId(tab.url || tab.pendingUrl));
  if (isWatched) {
    await injectPageBridgeIntoTab(tab.id);
  }
  const isPatrolWorker = patrolRuntime.patrolTabId !== null && tab.id === patrolRuntime.patrolTabId;
  try {
    const ack = await chrome.tabs.sendMessage(tab.id, {
      source: "gemini-auto-approval",
      type,
      config,
      isPatrolWorker
    });
    return ack === true;
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
      const ack2 = await chrome.tabs.sendMessage(tab.id, {
        source: "gemini-auto-approval",
        type,
        config,
        isPatrolWorker
      });
      return ack2 === true;
    } catch {
      // 読み込み途中や遷移直後のタブは tabs.onUpdated / heartbeat で再試行
      return false;
    }
  }
}

async function runWatchHeartbeat() {
  await ensurePatrolRuntimeHydrated();
  const config = await getAutoApprovalConfig();
  await reconcileWatchHeartbeatAlarm(config);
  await reconcileWatchedTabsAndGroups(config);
  if (config.masterPaused) return;

  if (patrolRuntime.circuitBreaker.blocked) {
    // サーキットブレーカー発動中は新規ナビゲーションを伴う巡回のみ停止し、
    // 既に開いているタブへのローカル承認 heartbeat 配信と自動復旧アラーム確認は継続する
    void scheduleCircuitBreakerProbeAlarm().catch(() => {});
  } else if (config.watchStrategy !== "multi-tab") {
    schedulePatrolTick(180);
  }

  const tabs = await queryGeminiTasks();
  await Promise.allSettled(tabs.map(async (tab) => {
    if (config.watchStrategy !== "multi-tab" && patrolRuntime.hibernated && tab.id === patrolRuntime.patrolTabId) {
      return;
    }
    const cid = extractConversationId(tab.url || tab.pendingUrl);
    if (!isTargetWatching(config, cid)) return;
    if (tab.discarded) {
      if (config.watchStrategy === "multi-tab") {
        await chrome.tabs.reload(tab.id).catch(() => {});
      }
      return;
    }
    await deliverAutoApprovalToTab(tab, config, "heartbeat");
  }));

  // v4.19.8: バックグラウンド常駐ハートビートでも自律ループの条件・リトライを自動評価
  await ensureSmoothLoopHydrated().catch(() => {});
  if (smoothLoopConfig.mode === "auto" && smoothLoopConfig.targetConvId) {
    void maybeRunGuardedAutoSmoothDispatch({ triggerSource: "background" }).catch(() => {});
  }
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
  return config.targets.some((target) => target.id === conversationId && target.mode === "turbo");
}

let hotAutoApprovalConfigCache = null;
let hotAutoApprovalConfigAt = 0;

if (chrome.storage?.onChanged?.addListener) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes && Object.hasOwn(changes, autoApprovalConfigKey)) {
      hotAutoApprovalConfigCache = normalizeAutoApprovalConfig(changes[autoApprovalConfigKey]?.newValue);
      hotAutoApprovalConfigAt = Date.now();
    }
  });
}

let autoApprovalConfigMutationQueue = Promise.resolve();

function enqueueAutoApprovalConfigMutation(fn) {
  const next = autoApprovalConfigMutationQueue.then(fn, fn);
  autoApprovalConfigMutationQueue = next.catch(() => {});
  return next;
}

async function getAutoApprovalConfig() {
  const data = await chrome.storage.local.get(autoApprovalConfigKey);
  const normalized = normalizeAutoApprovalConfig(data[autoApprovalConfigKey]);
  hotAutoApprovalConfigCache = normalized;
  hotAutoApprovalConfigAt = Date.now();
  return normalized;
}

async function mutateAutoApprovalConfig(mutator) {
  return enqueueAutoApprovalConfigMutation(async () => {
    const config = await getAutoApprovalConfig();
    const outcome = await mutator(config);
    if (outcome && outcome.persist === false) {
      return { ...outcome, config, persisted: false };
    }
    hotAutoApprovalConfigCache = config;
    hotAutoApprovalConfigAt = Date.now();
    await chrome.storage.local.set({ [autoApprovalConfigKey]: config });
    return { ...(outcome && typeof outcome === "object" ? outcome : {}), config, persisted: true };
  });
}

async function getFastAutoApprovalConfig() {
  if (hotAutoApprovalConfigCache && (Date.now() - hotAutoApprovalConfigAt) < 30_000) {
    return hotAutoApprovalConfigCache;
  }
  return await getAutoApprovalConfig();
}

async function getAutoApprovalHistory() {
  const data = await chrome.storage.local.get(autoApprovalHistoryKey);
  return Array.isArray(data[autoApprovalHistoryKey]) ? data[autoApprovalHistoryKey] : [];
}

function trimProcessedRecords(records) {
  const now = Date.now();
  const entries = Object.entries(records).filter(([, value]) => {
    const ts = value?.updatedAt ?? value?.at ?? 0;
    return now - ts < 600_000;
  });
  if (entries.length <= maxProcessedRecords) return Object.fromEntries(entries);
  entries.sort((a, b) => (a[1]?.at ?? 0) - (b[1]?.at ?? 0));
  return Object.fromEntries(entries.slice(entries.length - maxProcessedRecords));
}

async function syncWatchedEnvironment(config, { deliveryType = "config" } = {}) {
  await Promise.allSettled([
    reconcileWatchHeartbeatAlarm(config),
    reconcileWatchedTabsAndGroups(config),
    broadcastAutoApprovalConfig(config, deliveryType)
  ]);
}

async function broadcastAutoApprovalConfig(config, type = "config") {
  const tabs = await queryGeminiTasks();
  await Promise.allSettled(tabs.map((tab) => deliverAutoApprovalToTab(tab, config, type)));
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

    const now = Date.now();
    const processed = data[autoApprovalProcessedKey] && typeof data[autoApprovalProcessedKey] === "object"
      ? { ...data[autoApprovalProcessedKey] }
      : {};
    const existing = Object.hasOwn(processed, cardKey) ? processed[cardKey] : null;

    if (existing && typeof existing === "object") {
      const refTime = existing.updatedAt ?? existing.at ?? 0;
      const elapsed = now - refTime;

      if (existing.status === "claimed" && elapsed < inFlightLeaseMs) {
        return { granted: false, reason: "in-flight", retryAfterMs: inFlightLeaseMs - elapsed + 100 };
      }
      if (existing.status === "click-unconfirmed" && elapsed < unconfirmedRetryCooldownMs) {
        return { granted: false, reason: "retry-cooldown", retryAfterMs: unconfirmedRetryCooldownMs - elapsed + 100 };
      }
      if (existing.status === "click-accepted" && elapsed < acceptedDedupWindowMs) {
        return { granted: false, reason: "already-processed" };
      }
    }

    processed[cardKey] = {
      at: now,
      updatedAt: now,
      conversationId: message.conversationId,
      status: "claimed",
      attempts: (existing?.attempts ?? 0) + 1,
      command: typeof message.command === "string" ? message.command.slice(0, 1000) : ""
    };
    const trimmed = trimProcessedRecords(processed);
    await chrome.storage.local.set({ [autoApprovalProcessedKey]: trimmed });
    return { granted: true };
  });
}

async function handleReportDecision(message, senderTab) {
  return enqueueClaim(async () => {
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

    const shouldHealTargetTitle = Boolean(targetEntry && tabTitle && targetEntry.title !== tabTitle && conversationId);

    if (decision.cardKey) {
      const processed = processedData[autoApprovalProcessedKey] && typeof processedData[autoApprovalProcessedKey] === "object"
        ? { ...processedData[autoApprovalProcessedKey] }
        : {};
      if (Object.hasOwn(processed, decision.cardKey)) {
        if (decision.outcome === "held") {
          delete processed[decision.cardKey];
        } else if (decision.outcome === "click-accepted" || decision.outcome === "click-unconfirmed") {
          processed[decision.cardKey] = {
            ...processed[decision.cardKey],
            status: decision.outcome,
            updatedAt: at
          };
        }
        updates[autoApprovalProcessedKey] = processed;
      }
    }
    await chrome.storage.local.set(updates);
    if (shouldHealTargetTitle) {
      void mutateAutoApprovalConfig((cfg) => {
        const entry = cfg.targets.find((t) => t.id === conversationId);
        if (!entry || entry.title === tabTitle) return { persist: false };
        entry.title = tabTitle;
        return { persist: true };
      }).catch(() => {});
    }
    if (decision.outcome === "click-accepted" || decision.outcome === "click-unconfirmed") {
      await ensurePatrolRuntimeHydrated();
      patrolRuntime.lastApprovalAt = at;
      if (conversationId) {
        resetConversationPatrolBackoff(conversationId);
        markConversationHotForPatrol(conversationId, false);
        const rawRemaining = message.remainingPending ?? message.pendingCount;
        const remainingCount = rawRemaining === "" || rawRemaining === null || rawRemaining === undefined || typeof rawRemaining === "boolean"
          ? NaN
          : Number(rawRemaining);
        if (Number.isFinite(remainingCount) && remainingCount > 0) {
          // 残件がある場合は承認待ち (Tier1/attention) を維持し、streaming へ降格させない
          void applyConversationLiveStatus({ id: conversationId, liveState: "pending", pendingCount: remainingCount, url, title }).catch(() => {});
        } else if (Number.isFinite(remainingCount) && remainingCount === 0) {
          void applyConversationLiveStatus({ id: conversationId, liveState: "idle", url, title }).catch(() => {});
        } else if (decision.outcome === "click-accepted" && message.remainingPending !== true) {
          void applyConversationLiveStatus({ id: conversationId, liveState: "streaming", url, title }).catch(() => {});
        }
      }
    } else if (decision.outcome === "held" && conversationId) {
      await ensurePatrolRuntimeHydrated();
      void applyConversationLiveStatus({ id: conversationId, liveState: "pending", url, title }).catch(() => {});
    }
    if (decision.outcome === "click-accepted") {
      broadcastSoundCue("approved");
    }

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
  });
}

async function applyConversationModeChange(message, stateOpts = {}) {
  const id = extractConversationId(message.id || message.url);
  if (!id) throw new Error("対象の会話 ID を確認できません。");

  let nextMode;
  if (typeof message.mode === "string") {
    if (!allPermissionModes.includes(message.mode)) {
      throw new Error("不正な権限モードです。");
    }
    if (!selectablePermissionModes.has(message.mode)) {
      throw new Error(`${message.mode} モードは現在準備中です。`);
    }
    nextMode = message.mode;
  } else {
    nextMode = message.watching === true ? "turbo" : "review";
  }

  const watching = nextMode !== "review";
  const { config } = await mutateAutoApprovalConfig((cfg) => {
    const idx = cfg.targets.findIndex((t) => t.id === id);
    if (idx >= 0) {
      cfg.targets[idx] = {
        ...cfg.targets[idx],
        mode: nextMode,
        watching,
        modeSource: "manual",
        url: normalizeTargetUrl(message.url || cfg.targets[idx].url, id),
        title: cleanGeminiTitle(message.title) || cfg.targets[idx].title
      };
    } else {
      cfg.targets.unshift({
        id,
        url: normalizeTargetUrl(message.url, id),
        title: cleanGeminiTitle(message.title) || `会話 ${id.slice(0, 8)}`,
        mode: nextMode,
        watching,
        modeSource: "manual",
        addedAt: Date.now()
      });
    }
    return { persist: true };
  });
  await clearDeletedConversationTombstones([id]);
  if (watching) {
    markConversationHotForPatrol(id, true);
  }
  if (watching && !config.masterPaused && config.autoOpenBackgroundTab) {
    const target = config.targets.find((t) => t.id === id);
    await triggerPatrolForConversation(target, config, false);
  }
  await syncWatchedEnvironment(config);
  return await autoApprovalPanelState(stateOpts);
}


// ==================== 上限検知・自動再開・使用状況集計 ====================
function defaultQuotaConfig() {
  return {
    autoResumeEnabled: true,
    resumeMode: "safe", // "safe" = ①承認カード再押下＋下書き送信（既定） | "continue-prompt" = ②継続プロンプトも自動送信
    resumePrompt: "続けてください"
  };
}

function normalizeQuotaConfig(raw) {
  const base = defaultQuotaConfig();
  if (!raw || typeof raw !== "object") return base;
  return {
    autoResumeEnabled: raw.autoResumeEnabled !== false,
    resumeMode: raw.resumeMode === "continue-prompt" ? "continue-prompt" : "safe",
    resumePrompt: typeof raw.resumePrompt === "string" && raw.resumePrompt.trim()
      ? raw.resumePrompt.trim().slice(0, 200)
      : base.resumePrompt
  };
}

function defaultQuotaState() {
  return {
    limited: false,
    resetAt: null,
    resetLabel: "",
    detectedAt: null,
    rawText: "",
    modelLabel: "",
    hasUsageButton: false,
    lastClearedAt: null,
    retryCount: 0,
    resumedForResetAt: {},
    draftConversations: {},
    lastResumedAt: null,
    lastResumeOutcome: ""
  };
}



const validTaskCategories = new Set(["auto", "dev", "ops", "research", "other"]);
const validGroupByModes = new Set(["category", "repo", "desktop", "resource", "mode", "tag", "status", "none"]);
const validSortByModes = new Set(["sidebar", "recent", "created-desc", "created-asc", "count", "title"]);
const watchViewPrefsSchemaVersion = 5;
const validFontScales = new Set(["compact", "normal", "large"]);
const validUiThemes = new Set(["system", "gemini", "antigravity", "sage", "warm", "paper", "dark"]);

const validAttributeFilterTypes = new Set(["desktop", "repo", "drive", "host", "tag", "category"]);

function normalizeActiveFilters(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const type = typeof item.type === "string" ? item.type.trim().toLowerCase() : "";
    const value = typeof item.value === "string" ? item.value.trim().slice(0, 120) : "";
    if (!validAttributeFilterTypes.has(type) || !value) continue;
    const key = `${type}:${value.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = typeof item.label === "string" && item.label.trim() ? item.label.trim().slice(0, 120) : value;
    out.push({ type, value, label });
    if (out.length >= 12) break;
  }
  return out;
}

function defaultWatchViewPrefs() {
  return {
    prefsVersion: watchViewPrefsSchemaVersion,
    groupBy: "none",
    sortBy: "sidebar",
    filterTag: "all",
    selectedProjectId: "all",
    autoFollowProject: false,
    compactDensity: false,
    fontScale: "normal",
    wrapTitles: false,
    theme: "system",
    turboOnly: false,
    showArchived: false,
    activeFilters: [],
    collapsedGroups: []
  };
}

function normalizeWatchViewPrefs(raw) {
  const base = defaultWatchViewPrefs();
  if (!raw || typeof raw !== "object") return base;
  const ver = Number.isInteger(raw.prefsVersion) ? raw.prefsVersion : 1;
  const migratedSortBy = ver < 2
    ? "sidebar"
    : (validSortByModes.has(raw.sortBy) ? raw.sortBy : base.sortBy);
  const migratedGroupBy = ver < 3 && raw.groupBy === "category"
    ? "none"
    : (validGroupByModes.has(raw.groupBy) ? raw.groupBy : base.groupBy);
  const rawProj = typeof raw.selectedProjectId === "string" ? raw.selectedProjectId.trim().slice(0, 48) : "all";
  const migratedAutoFollow = ver < 4 ? false : raw.autoFollowProject === true;
  const migratedSelectedProjectId = ver < 4 ? "all" : (rawProj || "all");
  const migratedFontScale = ver < 5
    ? "normal"
    : (validFontScales.has(raw.fontScale) ? raw.fontScale : (raw.compactDensity === true ? "compact" : "normal"));
  const migratedCompact = migratedFontScale === "compact";
  const rawTheme = typeof raw.theme === "string" ? raw.theme.trim().toLowerCase() : "";
  const migratedTheme = validUiThemes.has(rawTheme) ? rawTheme : base.theme;
  return {
    prefsVersion: watchViewPrefsSchemaVersion,
    groupBy: migratedGroupBy,
    sortBy: migratedSortBy,
    filterTag: typeof raw.filterTag === "string" && raw.filterTag.trim() ? raw.filterTag.trim() : "all",
    selectedProjectId: migratedSelectedProjectId,
    autoFollowProject: migratedAutoFollow,
    compactDensity: migratedCompact,
    fontScale: migratedFontScale,
    wrapTitles: ver < 5 ? false : raw.wrapTitles === true,
    theme: migratedTheme,
    turboOnly: raw.turboOnly === true,
    showArchived: raw.showArchived === true,
    activeFilters: normalizeActiveFilters(raw.activeFilters),
    collapsedGroups: Array.isArray(raw.collapsedGroups)
      ? Array.from(new Set(raw.collapsedGroups.filter((k) => typeof k === "string" && k.length <= 80))).slice(0, 60)
      : []
  };
}

function normalizeTagName(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, "-").toLowerCase().slice(0, 24);
}

function normalizeCanonicalConvId(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const extracted = extractConversationId(trimmed) || trimmed;
  const stripped = extracted.replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
  return /^[0-9a-f]{12,32}$/i.test(stripped) ? stripped.toLowerCase() : stripped;
}

function normalizeTaskTaxonomyEntry(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      pinned: false,
      archived: false,
      archivedAt: null,
      archivedTitle: "",
      archivedUrl: "",
      archivedNativeStatus: "",
      manualArchive: false,
      autoUnarchiveOnSchedule: false,
      category: "auto",
      tags: [],
      projectId: null
    };
  }
  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.map(normalizeTagName).filter(Boolean))).slice(0, 8)
    : [];
  const archived = raw.archived === true;
  const archivedAt = archived
    ? (Number.isFinite(raw.archivedAt) && raw.archivedAt > 0 ? Math.floor(raw.archivedAt) : Date.now())
    : null;
  const archivedTitle = typeof raw.archivedTitle === "string"
    ? cleanGeminiTitle(raw.archivedTitle).slice(0, 160)
    : "";
  const archivedUrl = typeof raw.archivedUrl === "string" && isGeminiOriginUrl(raw.archivedUrl)
    ? raw.archivedUrl.slice(0, 320)
    : "";
  const archivedNativeStatus = archived ? normalizeNativeStatus(raw.archivedNativeStatus) : "";
  const manualArchive = archived ? raw.manualArchive !== false : false;
  const autoUnarchiveOnSchedule = archived ? raw.autoUnarchiveOnSchedule === true : false;
  return {
    pinned: raw.pinned === true,
    archived,
    archivedAt,
    archivedTitle,
    archivedUrl,
    archivedNativeStatus,
    manualArchive,
    autoUnarchiveOnSchedule,
    category: (typeof raw.category === "string" && raw.category.trim()) ? (validTaskCategories.has(raw.category.trim()) ? raw.category.trim() : raw.category.trim().slice(0, 24)) : "auto",
    tags,
    projectId: normalizeProjectIdRef(raw.projectId)
  };
}

async function getProjects() {
  const data = await chrome.storage.local.get(projectsKey);
  return normalizeProjectsList(data[projectsKey]);
}

let projectMutationQueue = Promise.resolve();

function enqueueProjectMutation(fn) {
  const next = projectMutationQueue.then(fn, fn);
  projectMutationQueue = next.catch(() => {});
  return next;
}

async function saveProjects(projects) {
  const normalized = normalizeProjectsList(projects);
  await chrome.storage.local.set({ [projectsKey]: normalized });
  return normalized;
}

async function syncProjectDefaultModesInStorage({ notifyEnvironment = true } = {}) {
  if (typeof ProjectUtilsMod.reconcileTargetsWithProjectDefaultModes !== "function") {
    return { changed: false, newlyEnabledIds: [], disabledIds: [] };
  }
  const { reconciled, config } = await enqueueAutoApprovalConfigMutation(async () => {
    const [freshConfig, projects, taxonomy, resources, deletedConversations, catalogData] = await Promise.all([
      getAutoApprovalConfig(),
      getProjects(),
      getTaskTaxonomy(),
      getConversationResources(),
      getDeletedConversations(),
      chrome.storage.local.get(sidebarCatalogKey)
    ]);
    const sidebarCatalog = catalogData?.[sidebarCatalogKey] && typeof catalogData[sidebarCatalogKey] === "object"
      ? catalogData[sidebarCatalogKey]
      : {};
    const res = ProjectUtilsMod.reconcileTargetsWithProjectDefaultModes({
      targets: freshConfig.targets,
      projects,
      taxonomy,
      sidebarCatalog,
      conversationResources: resources,
      deletedConversations,
      now: Date.now(),
      normalizeUrl: (url, id) => normalizeTargetUrl(url, id)
    });
    if (res.changed) {
      freshConfig.targets = res.targets;
      hotAutoApprovalConfigCache = freshConfig;
      hotAutoApprovalConfigAt = Date.now();
      await chrome.storage.local.set({ [autoApprovalConfigKey]: freshConfig });
    }
    return { reconciled: res, config: freshConfig };
  });
  if (!reconciled.changed) return reconciled;
  for (const cid of reconciled.newlyEnabledIds) {
    markConversationHotForPatrol(cid, true);
  }
  for (const cid of reconciled.disabledIds) {
    delete patrolRuntime.hotUntilByConv[cid];
  }
  if (notifyEnvironment) {
    if (!config.masterPaused && reconciled.newlyEnabledIds.length > 0 && config.watchStrategy !== "multi-tab") {
      schedulePatrolTick(300);
    }
    await syncWatchedEnvironment(config).catch(() => {});
  }
  return reconciled;
}

let taskTaxonomyMutationQueue = Promise.resolve();

// 全 taskTaxonomyKey 更新を直列化するキュー（ロック階層最下位：内部から他キューを絶対に呼ばない）
function enqueueTaskTaxonomyMutation(mutator) {
  const run = async () => {
    const taxonomy = await getTaskTaxonomy();
    const outcome = await mutator(taxonomy);
    if (outcome && outcome.persist === false) {
      return { ...outcome, taxonomy, persisted: false };
    }
    const normalized = {};
    for (const [cid, entry] of Object.entries(taxonomy)) {
      if (typeof cid !== "string" || !cid) continue;
      normalized[cid] = normalizeTaskTaxonomyEntry(entry);
    }
    await chrome.storage.local.set({ [taskTaxonomyKey]: normalized });
    return { ...(outcome && typeof outcome === "object" ? outcome : {}), taxonomy: normalized, persisted: true };
  };
  const next = taskTaxonomyMutationQueue.then(run, run);
  taskTaxonomyMutationQueue = next.catch(() => {});
  return next;
}

function collectArchivedIdsFromTaxonomy(taxonomyMap) {
  const out = [];
  if (!taxonomyMap || typeof taxonomyMap !== "object") return out;
  for (const [cid, entry] of Object.entries(taxonomyMap)) {
    if (entry?.archived === true) out.push(cid);
  }
  return out;
}

async function applyConversationsArchivedState(cids, desiredArchived, { singleTitle = "", singleUrl = "" } = {}) {
  const now = Date.now();
  return enqueueAutoApprovalConfigMutation(async () => {
    const [freshConfig, catalogData] = await Promise.all([
      getAutoApprovalConfig(),
      chrome.storage.local.get(sidebarCatalogKey)
    ]);
    const catalogRaw = catalogData[sidebarCatalogKey] && typeof catalogData[sidebarCatalogKey] === "object"
      ? catalogData[sidebarCatalogKey]
      : {};
    let cfgChanged = false;
    let wChanged = false;

    const { taxonomy: updatedTax } = await enqueueTaskTaxonomyMutation((taxMap) => {
      for (const cid of cids) {
        const current = taxMap[cid] ?? {};
        const catEntry = catalogRaw[cid];
        const targetIdx = freshConfig.targets.findIndex((t) => t.id === cid);
        const targetEntry = targetIdx >= 0 ? freshConfig.targets[targetIdx] : null;
        const resolvedTitle = cleanGeminiTitle(
          singleTitle ||
          catEntry?.title ||
          targetEntry?.title ||
          current.archivedTitle ||
          ""
        );
        const resolvedUrl = normalizeTargetUrl(
          singleUrl ||
          catEntry?.url ||
          targetEntry?.url ||
          current.archivedUrl ||
          "",
          cid
        );

        taxMap[cid] = normalizeTaskTaxonomyEntry({
          ...current,
          archived: desiredArchived,
          archivedAt: desiredArchived ? now : null,
          archivedTitle: resolvedTitle || current.archivedTitle || "",
          archivedUrl: resolvedUrl,
          archivedNativeStatus: desiredArchived ? normalizeNativeStatus(catEntry?.nativeStatus) : "",
          manualArchive: desiredArchived,
          autoUnarchiveOnSchedule: false
        });

        if (desiredArchived) {
          if (targetIdx >= 0 && (freshConfig.targets[targetIdx].mode !== "review" || freshConfig.targets[targetIdx].watching === true)) {
            const wasWatching = freshConfig.targets[targetIdx].watching === true;
            freshConfig.targets[targetIdx] = {
              ...freshConfig.targets[targetIdx],
              mode: "review",
              watching: false
            };
            cfgChanged = true;
            if (wasWatching) wChanged = true;
          }
          delete patrolRuntime.hotUntilByConv[cid];
          if (Array.isArray(patrolRuntime.priorityQueue)) {
            patrolRuntime.priorityQueue = patrolRuntime.priorityQueue.filter((x) => x !== cid);
          }
          clearLiveStatus(cid);
        }
      }
      return { persist: true };
    });

    if (cfgChanged) {
      hotAutoApprovalConfigCache = freshConfig;
      hotAutoApprovalConfigAt = Date.now();
      await chrome.storage.local.set({ [autoApprovalConfigKey]: freshConfig });
    }
    return { taxonomy: updatedTax, config: freshConfig, watchedChanged: wChanged };
  });
}

async function broadcastArchivedIdsToTabs(taxonomyMap) {
  const archivedIds = collectArchivedIdsFromTaxonomy(taxonomyMap);
  const tabs = await queryGeminiOriginTabs().catch(() => []);
  await Promise.all(
    tabs
      .filter((t) => t?.id !== undefined)
      .map((t) => chrome.tabs.sendMessage(t.id, {
        source: "gemini-auto-approval",
        type: "sync-archived-ids",
        archivedIds
      }).catch(() => {}))
  );
  return archivedIds;
}

async function getStoredActiveScheduleConversationIds() {
  try {
    const data = await chrome.storage.local.get(DASHBOARD_SYNC_STORAGE_KEY);
    const stored = data?.[DASHBOARD_SYNC_STORAGE_KEY];
    if (!stored || typeof stored !== "object" || !stored.data || stored.lastSyncSource === "initial_seed") {
      return new Set();
    }
    const spark = stored.data.spark_snapshot;
    const rawSchedules = Array.isArray(spark?.schedules)
      ? spark.schedules
      : (Array.isArray(stored.data.schedules) ? stored.data.schedules : []);
    const defaultScheduleIds = new Set(
      (DASHBOARD_DEFAULT_DATA?.spark_snapshot?.schedules || [])
        .map((s) => normalizeCanonicalConvId(s?.channel_conversation_id || ""))
        .filter(Boolean)
    );
    const inactiveStatuses = new Set(["STATUS_PAUSED", "STATUS_DISABLED", "STATUS_INACTIVE", "STATUS_COMPLETED", "STATUS_DELETED"]);
    const out = new Set();
    for (const s of rawSchedules) {
      if (!s || typeof s !== "object") continue;
      const st = typeof s.status === "string" ? s.status.trim().toUpperCase() : "";
      if (st && inactiveStatuses.has(st)) continue;
      const cid = normalizeCanonicalConvId(s.channel_conversation_id || "");
      if (!cid) continue;
      if (stored.lastSyncSource === "saved" && defaultScheduleIds.has(cid)) continue;
      out.add(cid);
    }
    return out;
  } catch {
    return new Set();
  }
}

async function getTaskTaxonomy() {
  const data = await chrome.storage.local.get(taskTaxonomyKey);
  const raw = data[taskTaxonomyKey];
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [cid, entry] of Object.entries(raw)) {
    if (typeof cid !== "string" || !cid) continue;
    out[cid] = normalizeTaskTaxonomyEntry(entry);
  }
  return out;
}

async function getWatchViewPrefs() {
  const data = await chrome.storage.local.get(watchViewPrefsKey);
  const raw = data[watchViewPrefsKey];
  const normalized = normalizeWatchViewPrefs(raw);
  if (raw && typeof raw === "object" && raw.prefsVersion !== watchViewPrefsSchemaVersion) {
    void chrome.storage.local.set({ [watchViewPrefsKey]: normalized }).catch(() => {});
  }
  return normalized;
}

function sanitizeResourceUrl(raw) {
  if (typeof raw !== "string" || !raw.startsWith("https://")) return "";
  try {
    const u = new URL(raw);
    const allowed = new Set(["github.com", "gitlab.com", "drive.google.com", "docs.google.com"]);
    return allowed.has(u.hostname.toLowerCase()) ? u.href.slice(0, 300) : "";
  } catch {
    return "";
  }
}

function normalizeConversationResourcesEntry(raw) {
  if (!raw || typeof raw !== "object") {
    return { repos: [], drives: [], hosts: [], desktops: [], updatedAt: 0 };
  }
  const repos = Array.isArray(raw.repos)
    ? raw.repos
        .filter((r) => r && typeof r.key === "string" && typeof r.label === "string")
        .map((r) => ({
          key: r.key.slice(0, 120),
          label: r.label.slice(0, 100),
          shortName: String(r.shortName || r.label.split("/").pop() || r.label).slice(0, 64),
          provider: ["github", "gitlab", "local"].includes(r.provider) ? r.provider : "local",
          url: sanitizeResourceUrl(r.url)
        }))
        .slice(0, 8)
    : [];
  const drives = Array.isArray(raw.drives)
    ? raw.drives
        .filter((d) => d && typeof d.key === "string" && typeof d.label === "string")
        .map((d) => ({
          key: d.key.slice(0, 120),
          kind: ["folder", "file", "doc", "sheet", "slide", "local-drive"].includes(d.kind) ? d.kind : "file",
          label: d.label.slice(0, 80),
          url: sanitizeResourceUrl(d.url)
        }))
        .slice(0, 8)
    : [];
  const hosts = Array.isArray(raw.hosts)
    ? raw.hosts
        .filter((h) => h && typeof h.key === "string" && typeof h.label === "string")
        .map((h) => ({
          key: h.key.slice(0, 80),
          kind: ["ssh", "adb", "remote"].includes(h.kind) ? h.kind : "ssh",
          label: h.label.slice(0, 64),
          detail: typeof h.detail === "string" ? h.detail.slice(0, 80) : ""
        }))
        .slice(0, 6)
    : [];
  const desktops = Array.isArray(raw.desktops)
    ? raw.desktops
        .filter((d) => d && typeof d.key === "string" && typeof d.label === "string")
        .map((d) => ({
          key: d.key.slice(0, 80),
          label: d.label.slice(0, 48),
          connected: d.connected !== false
        }))
        .slice(0, 4)
    : [];
  return {
    repos,
    drives,
    hosts,
    desktops,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now()
  };
}

function mergeConversationResourcesEntry(existingRaw, incomingRaw) {
  const existing = normalizeConversationResourcesEntry(existingRaw);
  const incoming = normalizeConversationResourcesEntry(incomingRaw);

  const repoMap = new Map();
  for (const r of [...existing.repos, ...incoming.repos]) {
    const prev = repoMap.get(r.key);
    if (!prev || (!prev.url && r.url)) repoMap.set(r.key, r);
  }
  // Drop local:<name> if github/gitlab has same shortName
  const remoteShortNames = new Set(
    Array.from(repoMap.values())
      .filter((r) => r.provider !== "local")
      .map((r) => r.shortName.toLowerCase())
  );
  for (const [k, r] of Array.from(repoMap.entries())) {
    if (r.provider === "local" && remoteShortNames.has(r.shortName.toLowerCase())) {
      repoMap.delete(k);
    }
  }

  const driveMap = new Map();
  for (const d of [...existing.drives, ...incoming.drives]) {
    const prev = driveMap.get(d.key);
    const prevGeneric = !prev || /\(.+…\)$/.test(prev.label);
    const nextGeneric = /\(.+…\)$/.test(d.label);
    if (!prev) {
      driveMap.set(d.key, d);
    } else {
      driveMap.set(d.key, {
        ...prev,
        ...d,
        label: !nextGeneric ? d.label : (prevGeneric ? d.label : prev.label),
        url: d.url || prev.url
      });
    }
  }

  const hostMap = new Map();
  for (const h of [...existing.hosts, ...incoming.hosts]) {
    if (!hostMap.has(h.key)) hostMap.set(h.key, h);
  }

  // Desktop mount state is authoritative from the latest live DOM scan when incomingRaw.desktops is provided
  const desktops = Array.isArray(incomingRaw?.desktops)
    ? incoming.desktops
    : existing.desktops;
  return {
    repos: Array.from(repoMap.values()).slice(0, 8),
    drives: Array.from(driveMap.values()).slice(0, 8),
    hosts: Array.from(hostMap.values()).slice(0, 6),
    desktops,
    updatedAt: Date.now()
  };
}

async function getConversationResources() {
  const data = await chrome.storage.local.get(conversationResourcesKey);
  const raw = data[conversationResourcesKey];
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [cid, entry] of Object.entries(raw)) {
    if (typeof cid !== "string" || !cid) continue;
    out[cid] = normalizeConversationResourcesEntry(entry);
  }
  return out;
}

async function upsertConversationResources(conversationId, incomingResources) {
  const cid = extractConversationId(conversationId) || (typeof conversationId === "string" ? conversationId.trim() : "");
  if (!cid || !incomingResources || typeof incomingResources !== "object") return { ok: false };
  const deletedMap = await getDeletedConversations();
  if (cid in deletedMap) return { ok: false, deleted: true };
  const all = await getConversationResources();
  all[cid] = mergeConversationResourcesEntry(all[cid], incomingResources);
  // Keep latest 250 conversations
  const entries = Object.entries(all).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0)).slice(0, 250);
  await chrome.storage.local.set({ [conversationResourcesKey]: Object.fromEntries(entries) });
  void syncProjectDefaultModesInStorage().catch(() => {});
  void recordIngestAndNotify("resources_sync", {
    conversationId: cid,
    resources: { ...all[cid], urls: Array.isArray(incomingResources.urls) ? incomingResources.urls : [] }
  }, { conversationId: cid });
  return { ok: true, count: all[cid].repos.length + all[cid].drives.length + all[cid].hosts.length };
}

let sidebarCatalogQueue = Promise.resolve();
function enqueueSidebarCatalogOp(fn) {
  const next = sidebarCatalogQueue.then(fn, fn);
  sidebarCatalogQueue = next.catch(() => {});
  return next;
}

const validNativeStatuses = new Set(["attention", "running", "unread", ""]);

function normalizeNativeStatus(raw) {
  return typeof raw === "string" && validNativeStatuses.has(raw) ? raw : "";
}

async function getDeletedConversations() {
  const data = await chrome.storage.local.get(deletedConversationsKey);
  const raw = data[deletedConversationsKey];
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [cid, ts] of Object.entries(raw)) {
    const id = extractConversationId(cid);
    if (!id) continue;
    const at = Number(ts);
    if (Number.isFinite(at) && at > 0) out[id] = at;
  }
  return out;
}

async function getNotebookConversations() {
  const data = await chrome.storage.local.get(notebookConversationsKey);
  const raw = data[notebookConversationsKey];
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [cid, ts] of Object.entries(raw)) {
    const id = extractConversationId(cid);
    if (!id) continue;
    const at = Number(ts);
    if (Number.isFinite(at) && at > 0) out[id] = at;
  }
  return out;
}

async function setConversationNotebookMembership(cidRaw, inNotebook, reason = "notebook-menu") {
  const cid = extractConversationId(cidRaw);
  if (!cid) return { ok: false };
  return enqueueSidebarCatalogOp(async () => {
    const data = await chrome.storage.local.get(notebookConversationsKey);
    const raw = data[notebookConversationsKey];
    const next = raw && typeof raw === "object" ? { ...raw } : {};
    let changed = false;
    if (inNotebook) {
      if (!(cid in next)) {
        next[cid] = Date.now();
        changed = true;
      }
    } else if (cid in next) {
      delete next[cid];
      changed = true;
    }
    if (changed) {
      const trimmed = Object.entries(next)
        .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
        .slice(0, 500);
      await chrome.storage.local.set({ [notebookConversationsKey]: Object.fromEntries(trimmed) });
      broadcastRealtimeSync(inNotebook ? "notebook_added" : "notebook_removed", { conversationId: cid, reason });
    }
    return { ok: true, id: cid, inNotebook: Boolean(inNotebook), changed };
  });
}

async function clearDeletedConversationTombstones(cids) {
  const validIds = Array.from(new Set((Array.isArray(cids) ? cids : []).map((x) => extractConversationId(x)).filter(Boolean)));
  if (validIds.length === 0) return { cleared: 0 };
  return enqueueSidebarCatalogOp(async () => {
    const data = await chrome.storage.local.get(deletedConversationsKey);
    const raw = data[deletedConversationsKey];
    if (!raw || typeof raw !== "object") return { cleared: 0 };
    const next = { ...raw };
    const restored = [];
    for (const id of validIds) {
      if (id in next) {
        delete next[id];
        restored.push(id);
      }
    }
    if (restored.length > 0) {
      await chrome.storage.local.set({ [deletedConversationsKey]: next });
      await recordIngestAndNotify("conversation_restored", { conversationIds: restored }, { count: restored.length });
    }
    return { cleared: restored.length };
  });
}

async function markConversationsDeleted(cids, options = {}) {
  const validIds = Array.from(new Set((Array.isArray(cids) ? cids : []).map((x) => extractConversationId(x)).filter(Boolean)));
  if (validIds.length === 0) return { ok: false, deletedCount: 0 };
  const observedAt = Number.isFinite(options.observedAt) ? options.observedAt : Date.now();
  const reason = typeof options.reason === "string" ? options.reason : "deleted";

  const result = await enqueueSidebarCatalogOp(async () => {
    const keys = [
      deletedConversationsKey,
      sidebarCatalogKey,
      conversationBodiesKey,
      conversationResourcesKey
    ];
    const data = await chrome.storage.local.get(keys);
    const deletedMap = data[deletedConversationsKey] && typeof data[deletedConversationsKey] === "object"
      ? { ...data[deletedConversationsKey] }
      : {};
    const catalogMap = data[sidebarCatalogKey] && typeof data[sidebarCatalogKey] === "object"
      ? { ...data[sidebarCatalogKey] }
      : {};
    const bodiesMap = data[conversationBodiesKey] && typeof data[conversationBodiesKey] === "object"
      ? { ...data[conversationBodiesKey] }
      : {};
    const resourcesMap = data[conversationResourcesKey] && typeof data[conversationResourcesKey] === "object"
      ? { ...data[conversationResourcesKey] }
      : {};

    let catalogChanged = false;
    let bodiesChanged = false;
    let resourcesChanged = false;
    let configChanged = false;
    let watchedChanged = false;

    for (const id of validIds) {
      deletedMap[id] = observedAt;
      if (id in catalogMap) {
        delete catalogMap[id];
        catalogChanged = true;
      }
      if (id in bodiesMap) {
        delete bodiesMap[id];
        bodiesChanged = true;
      }
      if (id in resourcesMap) {
        delete resourcesMap[id];
        resourcesChanged = true;
      }
      delete patrolRuntime.hotUntilByConv[id];
      delete patrolRuntime.visitedAtByConv[id];
      if (Array.isArray(patrolRuntime.priorityQueue)) {
        patrolRuntime.priorityQueue = patrolRuntime.priorityQueue.filter((x) => x !== id);
      }
      clearLiveStatus(id);
    }

    const trimmedDeleted = Object.entries(deletedMap)
      .sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))
      .slice(0, maxDeletedConversations);

    const updates = {
      [deletedConversationsKey]: Object.fromEntries(trimmedDeleted)
    };
    if (catalogChanged) updates[sidebarCatalogKey] = catalogMap;
    if (bodiesChanged) updates[conversationBodiesKey] = bodiesMap;
    if (resourcesChanged) updates[conversationResourcesKey] = resourcesMap;

    await chrome.storage.local.set(updates);
    const taxResult = await enqueueTaskTaxonomyMutation((taxMap) => {
      let changed = false;
      for (const id of validIds) {
        if (taxMap[id]?.archived) {
          taxMap[id] = {
            ...taxMap[id],
            archived: false,
            archivedAt: null,
            archivedNativeStatus: "",
            manualArchive: false,
            autoUnarchiveOnSchedule: false
          };
          changed = true;
        }
      }
      return { persist: changed };
    });
    const mutated = await mutateAutoApprovalConfig((freshCfg) => {
      const beforeLen = freshCfg.targets.length;
      const removedWatched = freshCfg.targets.some((t) => validIds.includes(t.id) && t.watching === true);
      freshCfg.targets = freshCfg.targets.filter((t) => !validIds.includes(t.id));
      if (freshCfg.targets.length === beforeLen) {
        return { persist: false, configChanged: false, watchedChanged: false };
      }
      return { persist: true, configChanged: true, watchedChanged: removedWatched };
    });
    configChanged = Boolean(mutated.configChanged);
    watchedChanged = Boolean(mutated.watchedChanged);
    return {
      config: mutated.config,
      configChanged,
      watchedChanged,
      taxonomyChanged: taxResult.persisted,
      taxonomy: taxResult.taxonomy
    };
  });

  try {
    const [allTabs, sessionData] = await Promise.all([
      chrome.tabs.query({}),
      chrome.storage.session.get(extensionCreatedTabsSessionKey).catch(() => ({}))
    ]);
    const createdMap = sessionData?.[extensionCreatedTabsSessionKey] || {};
    for (const tab of allTabs) {
      if (tab.id === undefined || tab.active) continue;
      if (tab.id === patrolRuntime.patrolTabId) continue;
      const tabCid = extractConversationId(tab.url || tab.pendingUrl || "");
      if (tabCid && validIds.includes(tabCid) && createdMap[String(tab.id)]) {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
    }
  } catch {}

  if (result.configChanged || result.watchedChanged) {
    await syncWatchedEnvironment(result.config).catch(() => {});
  }
  if (result.taxonomyChanged) {
    void broadcastArchivedIdsToTabs(result.taxonomy);
  }

  await recordIngestAndNotify("conversation_deleted", {
    conversationIds: validIds,
    deletedAt: observedAt
  }, { conversationIds: validIds, count: validIds.length, reason });

  return { ok: true, deletedCount: validIds.length, deletedIds: validIds };
}

async function getSidebarCatalog() {
  const data = await chrome.storage.local.get([sidebarCatalogKey, deletedConversationsKey]);
  const raw = data[sidebarCatalogKey];
  const deletedRaw = data[deletedConversationsKey];
  const deletedMap = deletedRaw && typeof deletedRaw === "object" ? deletedRaw : {};
  if (!raw || typeof raw !== "object") return [];
  const list = [];
  for (const [cid, entry] of Object.entries(raw)) {
    const id = extractConversationId(cid);
    if (!id || id in deletedMap || !entry || typeof entry !== "object") continue;
    const title = cleanGeminiTitle(entry.title);
    if (!title) continue;
    list.push({
      id,
      url: normalizeTargetUrl(entry.url, id),
      title,
      sidebarIndex: Number.isInteger(entry.sidebarIndex) && entry.sidebarIndex >= 0 ? entry.sidebarIndex : null,
      nativePinned: entry.nativePinned === true,
      nativeStatus: normalizeNativeStatus(entry.nativeStatus),
      isActiveDom: entry.isActiveDom === true,
      inLatestScan: entry.inLatestScan === true,
      firstSeenAt: Number.isFinite(entry.firstSeenAt) && entry.firstSeenAt > 0
        ? entry.firstSeenAt
        : (Number.isFinite(entry.seenAt) ? entry.seenAt : 0),
      seenAt: Number.isFinite(entry.seenAt) ? entry.seenAt : 0
    });
  }
  list.sort((a, b) => {
    const aLive = a.inLatestScan && a.sidebarIndex !== null;
    const bLive = b.inLatestScan && b.sidebarIndex !== null;
    if (aLive !== bLive) return aLive ? -1 : 1;
    if (aLive && bLive && a.sidebarIndex !== b.sidebarIndex) return a.sidebarIndex - b.sidebarIndex;
    return (b.seenAt || 0) - (a.seenAt || 0);
  });
  return list.slice(0, maxSidebarCatalogEntries);
}

const RECENT_DELETE_TOMBSTONE_GRACE_MS = 15_000;
const RECENT_NOTEBOOK_MOVE_GRACE_MS = 5_000;
const RECENT_MANUAL_ARCHIVE_GRACE_MS = 30_000;
let lastActiveTabSidebarSyncAt = 0;

function upsertSidebarCatalog(items, options = {}) {
  if (!Array.isArray(items) || items.length === 0) return Promise.resolve({ ok: false, count: 0 });
  const fromRpc = options.fromRpc === true;
  const preserveOrder = options.preserveOrder === true || fromRpc;
  // preserveOrder と partialScan を分離し、先頭からのフルスキャン時は preserveOrder: true でも残留ステータスの掃除を有効化
  const partialScan = options.partialScan === true || fromRpc;
  const exhaustiveScan = options.exhaustiveScan === true && !partialScan && !preserveOrder;
  const observedAt = Number.isFinite(options.observedAt) ? options.observedAt : Date.now();
  if (options.fromActiveTab === true && !preserveOrder) {
    lastActiveTabSidebarSyncAt = Math.max(lastActiveTabSidebarSyncAt, observedAt);
  }
  return enqueueSidebarCatalogOp(async () => {
    const [data, taxonomyMap, activeScheduleConvIds] = await Promise.all([
      chrome.storage.local.get([
        sidebarCatalogKey,
        deletedConversationsKey,
        notebookConversationsKey,
        autoApprovalConfigKey
      ]),
      getTaskTaxonomy(),
      getStoredActiveScheduleConversationIds()
    ]);
    const raw = data[sidebarCatalogKey];
    const deletedMap = data[deletedConversationsKey] && typeof data[deletedConversationsKey] === "object"
      ? { ...data[deletedConversationsKey] }
      : {};
    const notebookMap = data[notebookConversationsKey] && typeof data[notebookConversationsKey] === "object"
      ? { ...data[notebookConversationsKey] }
      : {};
    const map = raw && typeof raw === "object" ? { ...raw } : {};
    const now = observedAt;
    const freshIds = new Set();
    const revivedDeletedIds = new Set();
    const revivedNotebookIds = new Set();
    const revivedArchivedIds = new Set();
    const revivedArchivedMeta = new Map();
    const normalizedForIdb = [];
    let updated = 0;

    // v4.17.1: Conversations visibly present in the live official sidebar DOM ("すべて" list)
    // cannot be deleted or inside a notebook. Auto-heal stale tombstones and false notebook flags.
    if (!fromRpc) {
      for (let i = 0; i < items.length && i < maxSidebarCatalogEntries; i++) {
        const item = items[i];
        if (!item || typeof item !== "object" || item.inLiveDom === false) continue;
        const id = extractConversationId(item.id || item.url);
        const title = cleanGeminiTitle(item.title);
        if (!id || !title) continue;
        if (id in deletedMap) {
          const delAt = Number(deletedMap[id]) || 0;
          if (delAt <= 0 || (now - delAt) >= RECENT_DELETE_TOMBSTONE_GRACE_MS) {
            delete deletedMap[id];
            revivedDeletedIds.add(id);
          }
        }
        if (id in notebookMap) {
          const nbAt = Number(notebookMap[id]) || 0;
          if (nbAt <= 0 || (now - nbAt) >= RECENT_NOTEBOOK_MOVE_GRACE_MS) {
            delete notebookMap[id];
            revivedNotebookIds.add(id);
          }
        }
      }
    }

    for (const delId of Object.keys(deletedMap)) {
      if (delId in map) {
        delete map[delId];
        updated += 1;
      }
    }

    for (let i = 0; i < items.length && i < maxSidebarCatalogEntries; i++) {
      const item = items[i];
      if (!item || typeof item !== "object") continue;
      const id = extractConversationId(item.id || item.url);
      if (!id || id in deletedMap) continue;
      const title = cleanGeminiTitle(item.title);
      if (!title) continue;
      freshIds.add(id);
      const prev = map[id];
      const nextUrl = preserveAccountPrefixUrl(item.url, prev?.url, id);
      const liveDomItem = !fromRpc && item.inLiveDom !== false;
      const nextIndex = preserveOrder
        ? (Number.isInteger(prev?.sidebarIndex)
          ? prev.sidebarIndex
          : (liveDomItem
            ? (Number.isInteger(item.sidebarIndex) && item.sidebarIndex >= 0 ? item.sidebarIndex : i)
            : null))
        : (Number.isInteger(item.sidebarIndex) && item.sidebarIndex >= 0
          ? item.sidebarIndex
          : (partialScan && Number.isInteger(prev?.sidebarIndex) ? prev.sidebarIndex : i));
      const nextPinned = fromRpc
        ? (prev ? prev.nativePinned === true : item.nativePinned === true)
        : (preserveOrder && prev ? prev.nativePinned === true : item.nativePinned === true);
      // v4.20.2: Always apply live non-RPC DOM nativeStatus & inLatestScan so cleared attention badges never stay frozen
      // when scanning from patrolTab while the user is on another tab/app.
      const nextStatus = fromRpc
        ? normalizeNativeStatus(prev?.nativeStatus)
        : (liveDomItem
          ? normalizeNativeStatus(item.nativeStatus)
          : (preserveOrder && prev && !item.nativeStatus ? normalizeNativeStatus(prev.nativeStatus) : normalizeNativeStatus(item.nativeStatus)));
      const nextActiveDom = preserveOrder && prev
        ? prev.isActiveDom === true
        : item.isActiveDom === true;
      const nextInLatestScan = liveDomItem
        ? true
        : (preserveOrder && prev ? prev.inLatestScan === true : !fromRpc);
      const nextSeenAt = preserveOrder && Number.isFinite(prev?.seenAt) && prev.seenAt > 0
        ? prev.seenAt
        : (Number.isInteger(nextIndex) ? now - nextIndex : now - (10000 + i));
      const serverTsCandidates = [item.startedAt, item.serverUpdatedAt]
        .filter((v) => Number.isFinite(v) && v > 0);
      const serverCandidateTs = serverTsCandidates.length > 0 ? Math.min(...serverTsCandidates) : 0;
      const prevFirstSeen = (Number.isFinite(prev?.firstSeenAt) && prev.firstSeenAt > 0)
        ? prev.firstSeenAt
        : ((Number.isFinite(prev?.seenAt) && prev.seenAt > 0) ? prev.seenAt : 0);
      const nextFirstSeenAt = serverCandidateTs > 0
        ? (prevFirstSeen > 0 ? Math.min(prevFirstSeen, serverCandidateTs) : serverCandidateTs)
        : (prevFirstSeen > 0 ? prevFirstSeen : nextSeenAt);

      if (!fromRpc && item.inLiveDom !== false && (nextStatus === "attention" || nextStatus === "running")) {
        const tax = taxonomyMap[id];
        if (tax?.archived === true) {
          const archAt = Number(tax.archivedAt) || 0;
          const prevArchivedStatus = normalizeNativeStatus(tax.archivedNativeStatus);
          const normalizedId = normalizeCanonicalConvId(id);
          const isEligibleScheduled = tax.autoUnarchiveOnSchedule === true ||
            (tax.manualArchive === false && activeScheduleConvIds.has(normalizedId));
          const transitionedToActive = prevArchivedStatus === "" && (nextStatus === "attention" || nextStatus === "running");
          if (isEligibleScheduled && archAt > 0 && (now - archAt) >= RECENT_MANUAL_ARCHIVE_GRACE_MS && transitionedToActive) {
            revivedArchivedIds.add(id);
            revivedArchivedMeta.set(id, {
              expectedArchivedAt: archAt,
              title: title || tax.archivedTitle || ""
            });
          }
        }
      }

      normalizedForIdb.push({
        id,
        url: nextUrl,
        title,
        sidebarIndex: nextIndex,
        nativePinned: nextPinned,
        nativeStatus: nextStatus,
        isActiveDom: nextActiveDom,
        firstSeenAt: nextFirstSeenAt,
        forceRestore: revivedDeletedIds.has(id)
      });

      const changed = !prev ||
        prev.title !== title ||
        prev.url !== nextUrl ||
        prev.sidebarIndex !== nextIndex ||
        (prev.nativePinned === true) !== nextPinned ||
        normalizeNativeStatus(prev.nativeStatus) !== nextStatus ||
        (prev.isActiveDom === true) !== nextActiveDom ||
        (prev.inLatestScan === true) !== nextInLatestScan ||
        prev.firstSeenAt !== nextFirstSeenAt ||
        (!preserveOrder && Math.abs((prev.seenAt || 0) - nextSeenAt) > 60_000);
      if (changed) {
        map[id] = {
          id,
          url: nextUrl,
          title,
          sidebarIndex: nextIndex,
          nativePinned: nextPinned,
          nativeStatus: nextStatus,
          isActiveDom: nextActiveDom,
          inLatestScan: nextInLatestScan,
          firstSeenAt: nextFirstSeenAt,
          seenAt: nextSeenAt
        };
        updated += 1;
      }
    }

    if (!partialScan) {
      let openLiveCids = null;
      if (exhaustiveScan && freshIds.size > 0) {
        const openTabs = await queryGeminiTasks().catch(() => []);
        openLiveCids = new Set(openTabs.map((t) => extractConversationId(t.url || t.pendingUrl)).filter(Boolean));
      }
      for (const [cid, prev] of Object.entries(map)) {
        if (freshIds.has(cid) || !prev || typeof prev !== "object") continue;
        if (exhaustiveScan && freshIds.size > 0 && !taxonomyMap[cid]?.archived && !openLiveCids?.has(cid)) {
          delete map[cid];
          updated += 1;
          continue;
        }
        const live = getFreshLiveStatus(cid, now);
        const hasLiveSignal = live === "pending" || live === "streaming";
        if (preserveOrder) {
          // ライブ検知済みの pending/streaming は消去せず保護し、それ以外の残留ステータスだけ解除する
          if (hasLiveSignal) continue;
          if (prev.nativeStatus || prev.isActiveDom) {
            map[cid] = {
              ...prev,
              nativeStatus: "",
              isActiveDom: false
            };
            updated += 1;
          }
        } else {
          const nextClearedStatus = hasLiveSignal ? prev.nativeStatus : "";
          if (prev.inLatestScan !== false || prev.sidebarIndex !== null || prev.nativeStatus !== nextClearedStatus || prev.isActiveDom) {
            map[cid] = {
              ...prev,
              inLatestScan: false,
              sidebarIndex: null,
              nativeStatus: nextClearedStatus,
              isActiveDom: false
            };
            updated += 1;
          }
        }
      }
    }

    // Self-heal config.targets (prune + fresh titles) serialized via mutateAutoApprovalConfig
    if (freshIds.size > 0) {
      await mutateAutoApprovalConfig((cfg) => {
        let changed = false;
        if (!preserveOrder && exhaustiveScan) {
          const beforeTargets = cfg.targets.length;
          cfg.targets = cfg.targets.filter((t) =>
            freshIds.has(t.id) ||
            t.watching === true ||
            taxonomyMap[t.id]?.archived === true ||
            openLiveCids?.has(t.id)
          );
          if (cfg.targets.length !== beforeTargets) changed = true;
        }
        for (const target of cfg.targets) {
          const entry = map[target.id];
          if (!entry?.title) continue;
          if (isPlaceholderConversationTitle(target.title) || (!preserveOrder && entry.inLatestScan && target.title !== entry.title)) {
            target.title = entry.title;
            changed = true;
          }
        }
        return { persist: changed };
      });
      const titlePatchMap = new Map();
      for (const cid of freshIds) {
        const tax = taxonomyMap[cid];
        const entry = map[cid];
        if (tax && entry?.title && isPlaceholderConversationTitle(tax.archivedTitle)) {
          titlePatchMap.set(cid, entry.title);
        }
      }
      if (revivedArchivedIds.size > 0 || titlePatchMap.size > 0) {
        const taxOutcome = await enqueueTaskTaxonomyMutation((latestTax) => {
          const actuallyRevived = [];
          let changed = false;
          for (const cid of revivedArchivedIds) {
            const cur = latestTax[cid];
            const meta = revivedArchivedMeta.get(cid);
            if (!cur || cur.archived !== true || !meta) continue;
            if ((Number(cur.archivedAt) || 0) !== meta.expectedArchivedAt) continue;
            const prevArchivedStatus = normalizeNativeStatus(cur.archivedNativeStatus);
            const isEligibleScheduled = cur.autoUnarchiveOnSchedule === true ||
              (cur.manualArchive === false && activeScheduleConvIds.has(normalizeCanonicalConvId(cid)));
            if (!isEligibleScheduled || prevArchivedStatus !== "") continue;
            latestTax[cid] = {
              ...cur,
              archived: false,
              archivedAt: null,
              archivedNativeStatus: "",
              manualArchive: false,
              autoUnarchiveOnSchedule: false,
              archivedTitle: meta.title || cur.archivedTitle || ""
            };
            actuallyRevived.push(cid);
            changed = true;
          }
          for (const [cid, freshTitle] of titlePatchMap.entries()) {
            const cur = latestTax[cid];
            if (!cur || !isPlaceholderConversationTitle(cur.archivedTitle)) continue;
            latestTax[cid] = { ...cur, archivedTitle: freshTitle };
            changed = true;
          }
          return { persist: changed, actuallyRevived };
        });
        if (Array.isArray(taxOutcome.actuallyRevived) && taxOutcome.actuallyRevived.length > 0) {
          for (const cid of taxOutcome.actuallyRevived) {
            void recordIngestAndNotify("taxonomy_sync", { conversationId: cid, taxonomy: taxOutcome.taxonomy[cid] }, { conversationId: cid });
          }
          void broadcastArchivedIdsToTabs(taxOutcome.taxonomy);
        }
      }
    }

    if (revivedDeletedIds.size > 0) {
      await chrome.storage.local.set({ [deletedConversationsKey]: deletedMap });
      await recordIngestAndNotify(
        "conversation_restored",
        { conversationIds: Array.from(revivedDeletedIds) },
        { count: revivedDeletedIds.size, reason: "visible-in-official-sidebar" }
      );
    }
    if (updated > 0 || freshIds.size > 0 || revivedDeletedIds.size > 0) {
      void syncProjectDefaultModesInStorage().catch(() => {});
    }
    if (revivedNotebookIds.size > 0) {
      await chrome.storage.local.set({ [notebookConversationsKey]: notebookMap });
      broadcastRealtimeSync("notebook_removed", {
        conversationIds: Array.from(revivedNotebookIds),
        reason: "visible-in-official-sidebar"
      });
    }

    if (updated > 0) {
      const trimmed = Object.entries(map)
        .sort((a, b) => {
          const av = a[1] || {};
          const bv = b[1] || {};
          const aLive = av.inLatestScan === true && Number.isInteger(av.sidebarIndex);
          const bLive = bv.inLatestScan === true && Number.isInteger(bv.sidebarIndex);
          if (aLive !== bLive) return aLive ? -1 : 1;
          if (aLive && bLive && av.sidebarIndex !== bv.sidebarIndex) return av.sidebarIndex - bv.sidebarIndex;
          return (bv.seenAt || 0) - (av.seenAt || 0);
        })
        .slice(0, maxSidebarCatalogEntries);
      await chrome.storage.local.set({ [sidebarCatalogKey]: Object.fromEntries(trimmed) });
    }
    if (normalizedForIdb.length > 0 && (updated > 0 || revivedDeletedIds.size > 0 || !partialScan)) {
      await recordIngestAndNotify("sidebar_sync", {
        items: normalizedForIdb,
        partialScan,
        observedAt: now
      }, { count: normalizedForIdb.length, updated });
    }
    // v4.9.0: Signal-driven patrol wakeup when any watched task shows 🚩 attention or running in official sidebar
    void (async () => {
      try {
        const cfg = await getAutoApprovalConfig();
        if (cfg.masterPaused || cfg.watchStrategy === "multi-tab") return;
        const watchedSet = new Set(cfg.targets.filter((t) => t.watching === true).map((t) => t.id));
        let hasUrgent = false;
        let hasRunning = false;
        for (const entry of normalizedForIdb) {
          if (!watchedSet.has(entry.id) || taxonomyMap[entry.id]?.archived === true) continue;
          if (entry.nativeStatus === "attention") {
            resetConversationPatrolBackoff(entry.id);
            const elapsed = Date.now() - (patrolRuntime.visitedAtByConv[entry.id] || 0);
            markConversationHotForPatrol(entry.id, elapsed >= PATROL_ATTENTION_COOLDOWN_MS);
            if (elapsed >= PATROL_ATTENTION_COOLDOWN_MS) hasUrgent = true;
          } else if (entry.nativeStatus === "running" || entry.nativeStatus === "unread") {
            markConversationHotForPatrol(entry.id, false);
            hasRunning = true;
          }
        }
        if (hasUrgent) {
          schedulePatrolTick(200);
        } else if (hasRunning) {
          schedulePatrolTick(1200);
        }
      } catch {}
    })();
    return { ok: true, updated, total: Object.keys(map).length };
  });
}

const msgTimestampsStorageKey = "geminiGravityMsgTimestampsV1";
let msgTimestampsBackfilledOnce = false;

function extractServerStartTimesFromMsgStore(rawStore) {
  const out = {};
  if (!rawStore || typeof rawStore !== "object") return out;
  for (const [cidRaw, rec] of Object.entries(rawStore)) {
    const cid = extractConversationId(cidRaw);
    if (!cid || !rec || typeof rec !== "object") continue;
    let minTs = 0;
    for (const bucket of [rec.byTurnId, rec.byTextKey]) {
      if (!bucket || typeof bucket !== "object") continue;
      for (const v of Object.values(bucket)) {
        if (Number.isFinite(v) && v > 0 && (minTs === 0 || v < minTs)) {
          minTs = v;
        }
      }
    }
    if (minTs > 0) out[cid] = minTs;
  }
  return out;
}

function tightenCatalogStartTimesInBackground(startMap) {
  if (!startMap || typeof startMap !== "object") return Promise.resolve(0);
  const entries = Object.entries(startMap).filter(([cid, ts]) => cid && Number.isFinite(ts) && ts > 0);
  if (entries.length === 0) return Promise.resolve(0);
  return enqueueSidebarCatalogOp(async () => {
    const data = await chrome.storage.local.get(sidebarCatalogKey);
    const raw = data[sidebarCatalogKey];
    if (!raw || typeof raw !== "object") return 0;
    const map = { ...raw };
    let changedCount = 0;
    for (const [cid, ts] of entries) {
      const prev = map[cid];
      if (!prev || typeof prev !== "object") continue;
      const cur = Number.isFinite(prev.firstSeenAt) && prev.firstSeenAt > 0 ? prev.firstSeenAt : 0;
      if (cur === 0 || ts < cur) {
        map[cid] = { ...prev, firstSeenAt: ts };
        changedCount += 1;
      }
    }
    if (changedCount > 0) {
      await chrome.storage.local.set({ [sidebarCatalogKey]: map });
    }
    return changedCount;
  });
}

async function backfillServerStartTimesOnce() {
  if (msgTimestampsBackfilledOnce) return;
  msgTimestampsBackfilledOnce = true;
  try {
    const data = await chrome.storage.local.get(msgTimestampsStorageKey);
    const startMap = extractServerStartTimesFromMsgStore(data[msgTimestampsStorageKey]);
    if (Object.keys(startMap).length > 0) {
      await tightenCatalogStartTimesInBackground(startMap);
      await recordIngestAndNotify("server_timestamps", { startMap }, { count: Object.keys(startMap).length });
    }
  } catch {}
}

async function applyConversationLiveStatus({ id, liveState, pendingCount = 0, url = "", title = "" } = {}) {
  const cid = extractConversationId(id || url);
  if (!cid) return { ok: false };
  const normalizedLive = liveState === "pending"
    ? "pending"
    : (liveState === "streaming" ? "streaming" : "idle");
  const nextNativeStatus = normalizedLive === "pending"
    ? "attention"
    : (normalizedLive === "streaming" ? "running" : "");

  await ensurePatrolRuntimeHydrated();
  const prevLive = setLiveStatus(cid, normalizedLive);

  const catalogChanged = await enqueueSidebarCatalogOp(async () => {
    const data = await chrome.storage.local.get(sidebarCatalogKey);
    const raw = data[sidebarCatalogKey];
    const map = raw && typeof raw === "object" ? { ...raw } : {};
    const prev = map[cid];
    const cleanTitle = cleanGeminiTitle(title);
    const nextUrl = preserveAccountPrefixUrl(url, prev?.url, cid);
    if (!prev) {
      if (!nextNativeStatus && !cleanTitle) return false;
      map[cid] = {
        id: cid,
        url: nextUrl,
        title: cleanTitle || `会話 ${cid.slice(0, 8)}`,
        sidebarIndex: null,
        nativePinned: false,
        nativeStatus: nextNativeStatus,
        isActiveDom: false,
        inLatestScan: false,
        firstSeenAt: Date.now(),
        seenAt: Date.now()
      };
      await chrome.storage.local.set({ [sidebarCatalogKey]: map });
      return true;
    }
    const prevStatus = normalizeNativeStatus(prev.nativeStatus);
    const nextTitle = (cleanTitle && isPlaceholderConversationTitle(prev.title)) ? cleanTitle : prev.title;
    if (prevStatus === nextNativeStatus && prev.url === nextUrl && prev.title === nextTitle) {
      return false;
    }
    map[cid] = {
      ...prev,
      url: nextUrl,
      title: nextTitle,
      nativeStatus: nextNativeStatus
    };
    await chrome.storage.local.set({ [sidebarCatalogKey]: map });
    return true;
  });

  if (normalizedLive === "pending") {
    const cfg = await getFastAutoApprovalConfig().catch(() => null);
    if (cfg && isTargetWatching(cfg, cid)) {
      const tax = await getTaskTaxonomy().catch(() => ({}));
      if (tax[cid]?.archived !== true) {
        resetConversationPatrolBackoff(cid);
        markConversationHotForPatrol(cid, true);
        if (!cfg.masterPaused && cfg.watchStrategy !== "multi-tab" && !patrolRuntime.circuitBreaker.blocked) {
          schedulePatrolTick(200);
        }
      }
    }
  } else if (normalizedLive === "streaming") {
    const cfg = await getFastAutoApprovalConfig().catch(() => null);
    if (cfg && isTargetWatching(cfg, cid)) {
      const tax = await getTaskTaxonomy().catch(() => ({}));
      if (tax[cid]?.archived !== true) {
        markConversationHotForPatrol(cid, false);
      }
    }
  }

  if (catalogChanged || prevLive !== normalizedLive || normalizedLive === "pending") {
    broadcastRealtimeSync("live_status_changed", {
      id: cid,
      liveState: normalizedLive,
      pendingCount: Number.isFinite(Number(pendingCount)) ? Math.max(0, Number(pendingCount)) : 0
    });
  }
  return { ok: true, id: cid, liveState: normalizedLive, nativeStatus: nextNativeStatus, changed: catalogChanged };
}

async function handleObservedRpcResponse(rawText, observedAt = Date.now(), sourceTabUrl = "") {
  if (typeof rawText !== "string" || rawText.length < 32) return { ok: false };
  await ensurePatrolRuntimeHydrated();
  if (patrolRuntime.circuitBreaker.blocked && Date.now() - patrolRuntime.circuitBreaker.blockedAt >= 5_000) {
    clearPatrolCircuitBreaker("rpc-recovered");
  }
  const accountPrefix = extractAccountPrefix(sourceTabUrl);
  const buildRpcConvUrl = (convId) => accountPrefix
    ? `${geminiOrigin}${accountPrefix}/app/${convId}`
    : normalizeTargetUrl("", convId);
  const extracted = extractBatchexecuteData(rawText);
  let sidebarUpdated = 0;
  let convsIngested = 0;

  if (extracted.sidebarItems.length > 0) {
    const res = await upsertSidebarCatalog(
      extracted.sidebarItems.map((item) => ({
        id: item.id,
        url: buildRpcConvUrl(item.id),
        title: item.title,
        nativePinned: item.nativePinned === true,
        nativeStatus: "",
        serverUpdatedAt: Number.isFinite(item.updatedAt) && item.updatedAt > 0 ? item.updatedAt : 0
      })),
      { partialScan: true, fromRpc: true, observedAt }
    );
    sidebarUpdated = res?.updated || 0;
  }

  const rpcStartMap = {};
  for (const conv of extracted.conversationTurns) {
    if (!conv?.conversationId || !Array.isArray(conv.turns) || conv.turns.length === 0) continue;
    const startedAt = Number.isFinite(conv.startedAt) && conv.startedAt > 0 ? conv.startedAt : 0;
    if (startedAt > 0) rpcStartMap[conv.conversationId] = startedAt;
    const normalizedTurns = conv.turns.map((t, idx) => ({
      turnIndex: idx,
      role: t.role === "user" ? "user" : "model",
      text: String(t.text || "").slice(0, 40_000),
      timestampMs: Number.isFinite(t.timestampMs) && t.timestampMs > 0 ? t.timestampMs : 0,
      codeLangs: [],
      attachments: [],
      hasCanvas: false
    }));
    const charCount = normalizedTurns.reduce((sum, t) => sum + t.text.length, 0);
    await recordIngestAndNotify("conversation_snapshot", {
      conversationId: conv.conversationId,
      url: buildRpcConvUrl(conv.conversationId),
      startedAt,
      turns: normalizedTurns,
      turnCount: normalizedTurns.length,
      charCount,
      updatedAt: observedAt
    }, { conversationId: conv.conversationId, fromRpc: true });
    convsIngested += 1;
  }

  if (Object.keys(rpcStartMap).length > 0) {
    await tightenCatalogStartTimesInBackground(rpcStartMap);
  }

  return { ok: true, sidebarUpdated, convsIngested };
}

function normalizeConversationBodyEntry(raw) {
  if (!raw || typeof raw !== "object") {
    return { text: "", charCount: 0, updatedAt: 0 };
  }
  const text = typeof raw.text === "string"
    ? raw.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").trim().slice(0, maxConversationBodyChars + 8)
    : "";
  const charCount = Number.isFinite(raw.charCount) && raw.charCount >= text.length
    ? Math.floor(raw.charCount)
    : text.length;
  return {
    text,
    charCount,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now()
  };
}

async function getConversationBodies() {
  const data = await chrome.storage.local.get(conversationBodiesKey);
  const raw = data[conversationBodiesKey];
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [cid, entry] of Object.entries(raw)) {
    if (typeof cid !== "string" || !cid) continue;
    const norm = normalizeConversationBodyEntry(entry);
    if (norm.text) out[cid] = norm;
  }
  return out;
}

let conversationBodyUpsertQueue = Promise.resolve();

function enqueueConversationBodyUpsert(fn) {
  const next = conversationBodyUpsertQueue.then(fn, fn);
  conversationBodyUpsertQueue = next.then(() => undefined, () => undefined);
  return next;
}

function upsertConversationBody(conversationId, incomingText, incomingCharCount = 0) {
  return enqueueConversationBodyUpsert(async () => {
    const cid = extractConversationId(conversationId) || (typeof conversationId === "string" ? conversationId.trim() : "");
    if (!cid || typeof incomingText !== "string") return { ok: false };
    const deletedMap = await getDeletedConversations();
    if (cid in deletedMap) return { ok: false, deleted: true };
    const nextEntry = normalizeConversationBodyEntry({
      text: incomingText,
      charCount: incomingCharCount,
      updatedAt: Date.now()
    });
    if (nextEntry.text.length < 4) return { ok: false };

    const all = await getConversationBodies();
    const prev = all[cid];
    // ページハイドレーション途中などの極端に短い断片で既存キャッシュを上書きしない
    if (prev && prev.text.length > 200 && nextEntry.text.length < 40) {
      return { ok: true, skipped: true };
    }
    if (prev && prev.text === nextEntry.text) {
      return { ok: true, unchanged: true };
    }
    all[cid] = nextEntry;
    const entries = Object.entries(all)
      .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
      .slice(0, maxConversationBodies);
    await chrome.storage.local.set({ [conversationBodiesKey]: Object.fromEntries(entries) });
    return { ok: true, length: nextEntry.text.length };
  });
}

async function getSoundEnabled() {
  const data = await chrome.storage.local.get(soundEnabledKey);
  return data[soundEnabledKey] !== false;
}

function broadcastSoundCue(kind) {
  void getSoundEnabled().then((enabled) => {
    if (!enabled) return;
    chrome.runtime.sendMessage({
      source: "gemini-sound-cue",
      kind,
      at: Date.now()
    }).catch(() => {});
  }).catch(() => {});
}

async function getQuotaConfig() {
  const data = await chrome.storage.local.get(quotaConfigKey);
  return normalizeQuotaConfig(data[quotaConfigKey]);
}

async function getQuotaState() {
  const data = await chrome.storage.local.get(quotaStateKey);
  const raw = data[quotaStateKey];
  return raw && typeof raw === "object" ? { ...defaultQuotaState(), ...raw } : defaultQuotaState();
}

async function getOfficialUsageSnapshot() {
  const data = await chrome.storage.local.get(officialUsageSnapshotKey);
  return normalizeUsageSnapshot(data[officialUsageSnapshotKey]);
}

async function saveOfficialUsageSnapshot(snapshot) {
  const norm = normalizeUsageSnapshot(snapshot);
  if (!norm) return null;
  await chrome.storage.local.set({ [officialUsageSnapshotKey]: norm });
  broadcastRealtimeSync("official_usage_updated", {
    fiveHourPct: norm.fiveHourPct,
    weeklyPct: norm.weeklyPct
  });
  return norm;
}

async function scrapeOfficialUsageFromTab(tabId, maxWaitMs = 5500) {
  if (typeof tabId !== "number" || tabId < 0) return null;
  const deadline = Date.now() + Math.max(1000, maxWaitMs);
  let lastPartial = null;
  while (Date.now() <= deadline) {
    try {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab || tab.discarded || !isOfficialUsageUrl(tab.url || tab.pendingUrl || "")) {
        return lastPartial ? await saveOfficialUsageSnapshot(lastPartial) : null;
      }
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => (document.body ? document.body.innerText || "" : "")
      });
      const text = results?.[0]?.result || "";
      const parsed = parseOfficialUsageText(text, Date.now());
      if (parsed) {
        parsed.sourceUrl = tab.url || "";
        if (parsed.fiveHourPct !== null && parsed.weeklyPct !== null) {
          return await saveOfficialUsageSnapshot(parsed);
        }
        lastPartial = parsed;
      }
    } catch {
      return lastPartial ? await saveOfficialUsageSnapshot(lastPartial) : null;
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  return lastPartial ? await saveOfficialUsageSnapshot(lastPartial) : null;
}

async function syncOfficialUsageSnapshot({ openTempTabIfMissing = true } = {}) {
  const existing = await chrome.tabs.query({
    url: ["https://gemini.google.com/usage*", "https://gemini.google.com/u/*/usage*"]
  }).catch(() => []);
  const liveTab = existing.find((t) => typeof t.id === "number" && !t.discarded);
  if (liveTab) {
    const snap = await scrapeOfficialUsageFromTab(liveTab.id, 4500);
    if (snap) return snap;
  }
  if (!openTempTabIfMissing) return await getOfficialUsageSnapshot();

  let tempTab = null;
  try {
    tempTab = await chrome.tabs.create({
      url: "https://gemini.google.com/usage",
      active: false
    });
    if (typeof tempTab?.id === "number") {
      const snap = await scrapeOfficialUsageFromTab(tempTab.id, 8500);
      if (snap) return snap;
    }
  } catch {
    // ignore background tab errors
  } finally {
    if (typeof tempTab?.id === "number") {
      await chrome.tabs.remove(tempTab.id).catch(() => {});
    }
  }
  return await getOfficialUsageSnapshot();
}

async function reconcileQuotaResumeAlarm(quotaStateArg, quotaConfigArg) {
  const [state, qcfg] = await Promise.all([
    quotaStateArg ? Promise.resolve(quotaStateArg) : getQuotaState(),
    quotaConfigArg ? Promise.resolve(quotaConfigArg) : getQuotaConfig()
  ]);
  if (state.limited && qcfg.autoResumeEnabled && Number.isFinite(state.resetAt)) {
    const targetWhen = Math.max(Date.now() + 5_000, state.resetAt + 15_000);
    await chrome.alarms.create(quotaResumeAlarm, { when: targetWhen });
  } else {
    await chrome.alarms.clear(quotaResumeAlarm);
  }
}

async function recordQuotaResumeHistory(tab, outcomeText, detail) {
  const at = Date.now();
  const url = tab?.url || "";
  const conversationId = extractConversationId(url);
  const [config, history] = await Promise.all([
    getAutoApprovalConfig(),
    getAutoApprovalHistory()
  ]);
  const targetEntry = config.targets.find((t) => t.id === conversationId);
  const decision = {
    id: crypto.randomUUID(),
    at,
    conversationId,
    title: cleanGeminiTitle(tab?.title) || targetEntry?.title || (conversationId ? `会話 ${conversationId.slice(0, 8)}` : "Gemini"),
    outcome: "quota-resumed",
    reason: outcomeText,
    detail,
    url,
    command: detail,
    cardKey: null
  };
  await chrome.storage.local.set({
    [autoApprovalLastDecisionKey]: decision,
    [autoApprovalHistoryKey]: [decision, ...history].slice(0, maxHistoryRecords)
  });
}

async function handleQuotaStatusUpdate(message) {
  const [state, qcfg] = await Promise.all([getQuotaState(), getQuotaConfig()]);
  const now = Date.now();
  const cid = extractConversationId(message.conversationId || message.url);

  const prevDrafts = state.draftConversations && typeof state.draftConversations === "object"
    ? state.draftConversations
    : {};
  const nextDrafts = { ...prevDrafts };
  let draftChanged = false;
  if (cid) {
    if (message.hasDraft && message.draftPreview) {
      const nextPreview = String(message.draftPreview).slice(0, 60);
      const prevEntry = prevDrafts[cid];
      if (!prevEntry || prevEntry.hasDraft !== true || prevEntry.draftPreview !== nextPreview) {
        nextDrafts[cid] = { hasDraft: true, draftPreview: nextPreview, at: now };
        draftChanged = true;
      }
    } else if (Object.hasOwn(prevDrafts, cid)) {
      delete nextDrafts[cid];
      draftChanged = true;
    }
  }

  let nextState = {
    ...state,
    draftConversations: nextDrafts,
    hasUsageButton: Boolean(message.hasUsageButton) || state.hasUsageButton,
    modelLabel: message.modelLabel || state.modelLabel
  };

  if (message.limited === true) {
    const newResetAt = Number.isFinite(message.resetAt) ? message.resetAt : state.resetAt;
    const isNewCycle = !state.limited || (newResetAt && state.resetAt && Math.abs(newResetAt - state.resetAt) > 120_000);
    nextState = {
      ...nextState,
      limited: true,
      resetAt: newResetAt,
      resetLabel: message.resetLabel || state.resetLabel,
      detectedAt: isNewCycle ? now : (state.detectedAt || now),
      rawText: message.rawText || state.rawText,
      retryCount: isNewCycle ? 0 : state.retryCount
    };
  } else if (state.limited) {
    // リセット時刻を過ぎてバナーが消えた場合、上限解除へ遷移
    const pastReset = !Number.isFinite(state.resetAt) || now >= state.resetAt - 60_000;
    if (pastReset) {
      nextState = {
        ...nextState,
        limited: false,
        lastClearedAt: now,
        retryCount: 0
      };
    }
  }

  const stateChanged = draftChanged ||
    nextState.hasUsageButton !== state.hasUsageButton ||
    nextState.modelLabel !== state.modelLabel ||
    nextState.limited !== state.limited ||
    nextState.resetAt !== state.resetAt ||
    nextState.resetLabel !== state.resetLabel ||
    nextState.detectedAt !== state.detectedAt ||
    nextState.rawText !== state.rawText ||
    nextState.retryCount !== state.retryCount ||
    nextState.lastClearedAt !== state.lastClearedAt;

  if (!stateChanged) {
    return state;
  }

  await chrome.storage.local.set({ [quotaStateKey]: nextState });
  await reconcileQuotaResumeAlarm(nextState, qcfg);
  return nextState;
}

async function runQuotaResumeCycle(forceManual = false) {
  const [config, qcfg, state, history] = await Promise.all([
    getAutoApprovalConfig(),
    getQuotaConfig(),
    getQuotaState(),
    getAutoApprovalHistory()
  ]);
  if (config.masterPaused) return state;
  if (!forceManual && !qcfg.autoResumeEnabled) return state;

  const tabs = await queryGeminiTasks();
  const watchedTabs = tabs.filter((tab) => {
    if (tab.id === undefined || tab.discarded) return false;
    return isTargetWatching(config, extractConversationId(tab.url || tab.pendingUrl));
  });

  if (watchedTabs.length === 0) {
    const cleared = { ...state, limited: false, lastClearedAt: Date.now(), retryCount: 0 };
    await chrome.storage.local.set({ [quotaStateKey]: cleared });
    await chrome.alarms.clear(quotaResumeAlarm);
    return cleared;
  }

  const cycleKey = String(state.resetAt || state.detectedAt || "manual");
  const resumedMap = { ...(state.resumedForResetAt || {}) };
  const now = Date.now();
  let anyStillLimited = false;
  let anyResumed = false;
  let lastOutcome = state.lastResumeOutcome || "";

  // ② continue-prompt モード時の安全条件: 直近 15 分以内に承認活動があった会話、または下書きがある会話のみ対象
  const recentlyActiveConvs = new Set(
    history
      .filter((item) => item.conversationId && (now - (item.at || 0)) <= 15 * 60_000)
      .map((item) => item.conversationId)
  );

  for (const tab of watchedTabs) {
    const cid = extractConversationId(tab.url || tab.pendingUrl);
    if (!cid) continue;
    if (!forceManual && resumedMap[cid] === cycleKey) continue;

    const allowPromptMode = qcfg.resumeMode === "continue-prompt" &&
      (recentlyActiveConvs.has(cid) || Boolean(state.draftConversations?.[cid]?.hasDraft));

    try {
      await injectPageBridgeIntoTab(tab.id);
      const res = await chrome.tabs.sendMessage(tab.id, {
        source: "gemini-auto-approval",
        type: "quota-resume",
        mode: allowPromptMode ? "continue-prompt" : "safe",
        resumePrompt: qcfg.resumePrompt
      });

      if (res?.status === "still-limited") {
        anyStillLimited = true;
      } else if (res?.status === "resumed-approval" || res?.status === "resumed-draft" || res?.status === "resumed-prompt") {
        resumedMap[cid] = cycleKey;
        anyResumed = true;
        lastOutcome = res.status;
        const detail = res.status === "resumed-approval"
          ? "上限リセット後に承認カードを再開しました"
          : (res.status === "resumed-draft"
            ? `下書きを自動送信して再開: ${res.text || ""}`
            : `継続プロンプトを自動送信して再開: ${res.text || ""}`);
        await recordQuotaResumeHistory(tab, res.status, detail);
      }
    } catch {
      // タブ通信エラー時はスキップ
    }
  }

  let nextState = {
    ...state,
    resumedForResetAt: resumedMap,
    lastResumeOutcome: lastOutcome,
    lastResumedAt: anyResumed ? now : state.lastResumedAt
  };

  if (anyStillLimited) {
    const nextRetry = (state.retryCount || 0) + 1;
    nextState.retryCount = nextRetry;
    await chrome.storage.local.set({ [quotaStateKey]: nextState });
    if (nextRetry <= 3 && qcfg.autoResumeEnabled) {
      await chrome.alarms.create(quotaResumeAlarm, { when: Date.now() + 30_000 });
    }
  } else {
    nextState.limited = false;
    nextState.lastClearedAt = now;
    nextState.retryCount = 0;
    await chrome.storage.local.set({ [quotaStateKey]: nextState });
    await chrome.alarms.clear(quotaResumeAlarm);
  }
  return nextState;
}

function computeUsageStats(history, config) {
  const now = Date.now();
  const oneHourAgo = now - 3_600_000;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();

  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  let lastHourCount = 0;
  let todayCount = 0;
  let weekTotalCount = 0;
  let totalCount = 0;
  let earliestTodayAt = now;
  const todayByConv = new Map();
  const titleMap = new Map((config?.targets ?? []).map((t) => [t.id, t.title]));

  for (const item of history ?? []) {
    if (item.outcome !== "click-accepted" && item.outcome !== "click-unconfirmed") continue;
    const ts = item.at || 0;
    totalCount += 1;
    if (ts >= sevenDaysAgo) weekTotalCount += 1;
    if (ts >= oneHourAgo) lastHourCount += 1;
    if (ts >= todayMs) {
      todayCount += 1;
      if (ts < earliestTodayAt) earliestTodayAt = ts;
      if (item.conversationId) {
        const prev = todayByConv.get(item.conversationId) ?? {
          id: item.conversationId,
          title: titleMap.get(item.conversationId) || item.title || item.conversationId.slice(0, 8),
          count: 0
        };
        prev.count += 1;
        todayByConv.set(item.conversationId, prev);
      }
    }
  }

  const elapsedHours = Math.max(1, (now - earliestTodayAt) / 3_600_000);
  const pacePerHour = todayCount === 0 ? 0 : Math.max(lastHourCount, Math.round(todayCount / elapsedHours));

  const byConversation = Array.from(todayByConv.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map((entry) => ({
      ...entry,
      ratio: todayCount > 0 ? Math.round((entry.count / todayCount) * 100) : 0
    }));

  return {
    lastHourCount,
    todayCount,
    weekTotalCount,
    totalCount,
    pacePerHour,
    byConversation
  };
}

async function autoApprovalPanelState(options = {}) {
  await Promise.all([ensurePatrolRuntimeHydrated(), ensureSmoothLoopHydrated()]);
  void backfillServerStartTimesOnce();
  const includeLegacyBodies = options.includeLegacyBodies === true;
  const targetWindowId = Number.isInteger(options.windowId) && options.windowId >= 0 ? options.windowId : null;
  const [config, history, tabs, windowActiveTabs, activeTabs, quotaConfig, quotaState, officialUsageSnapshot, soundEnabled, taskTaxonomy, watchViewPrefs, conversationResources, conversationBodies, sidebarCatalog, projects, deletedConversations, notebookConversations] = await Promise.all([
    getAutoApprovalConfig(),
    getAutoApprovalHistory(),
    queryGeminiTasks(),
    targetWindowId !== null ? chrome.tabs.query({ active: true, windowId: targetWindowId }).catch(() => []) : Promise.resolve([]),
    chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []),
    getQuotaConfig(),
    getQuotaState(),
    getOfficialUsageSnapshot(),
    getSoundEnabled(),
    getTaskTaxonomy(),
    getWatchViewPrefs(),
    getConversationResources(),
    includeLegacyBodies ? getConversationBodies() : Promise.resolve({}),
    getSidebarCatalog(),
    getProjects(),
    getDeletedConversations(),
    getNotebookConversations()
  ]);

  const nowCheck = Date.now();
  const sidebarCatalogMap = indexSidebarCatalogById(sidebarCatalog);
  const autoReviveFromOpenIds = new Set();
  const isSuppressedByTombstone = (id, tab) => {
    if (!id || !(id in deletedConversations)) return false;
    const delAt = Number(deletedConversations[id]) || 0;
    if (delAt > 0 && (nowCheck - delAt) < RECENT_DELETE_TOMBSTONE_GRACE_MS) return true;
    if (sidebarCatalogMap.get(id)?.inLatestScan === true) {
      autoReviveFromOpenIds.add(id);
      return false;
    }
    if (tab && tab.status === "complete" && !tab.discarded && tab.id !== patrolRuntime.patrolTabId) {
      const intent = typeof tab.id === "number" ? recentTabConversationIntents.get(tab.id) : null;
      if (!intent || (nowCheck - intent.at) >= 3500) {
        autoReviveFromOpenIds.add(id);
        return false;
      }
    }
    return true;
  };

  const openByConv = new Map();
  for (const tab of tabs) {
    const tabUrl = tab.url || tab.pendingUrl || "";
    const id = extractConversationId(tabUrl);
    if (!id || isSuppressedByTombstone(id, tab)) continue;
    const resolvedTitle = resolveTabConversationTitle(tab, id, config, sidebarCatalog);
    const prev = openByConv.get(id);
    if (!prev || tab.active) {
      openByConv.set(id, {
        id,
        tabId: tab.id,
        url: normalizeTargetUrl(tabUrl, id),
        title: resolvedTitle.title,
        reliableTitle: resolvedTitle.reliableForPersist,
        active: Boolean(tab.active),
        grouped: typeof tab.groupId === "number" && tab.groupId >= 0,
        autoDiscardable: tab.autoDiscardable !== false
      });
    }
  }

  // 読み取り専用 status 内での storage.local.set による自己再描画ループを防ぐため、インメモリ補正のみ行う
  for (const target of config.targets) {
    const cat = sidebarCatalogMap.get(target.id);
    const open = openByConv.get(target.id);
    const bestTitle =
      (cat?.inLatestScan && cat.title && !isPlaceholderConversationTitle(cat.title) ? cat.title : "") ||
      (cat?.title && !isPlaceholderConversationTitle(cat.title) ? cat.title : "") ||
      (open && open.reliableTitle && open.title && !isPlaceholderConversationTitle(open.title) ? open.title : "");
    if (bestTitle && (isPlaceholderConversationTitle(target.title) || target.title !== bestTitle)) {
      target.title = bestTitle;
    }
  }

  const focused =
    windowActiveTabs[0] ||
    activeTabs.find((t) => isGeminiOriginUrl(t.url || t.pendingUrl || "")) ||
    tabs.find((t) => t.active && t.id !== patrolRuntime.patrolTabId) ||
    activeTabs[0] ||
    null;
  const focusedUrl = focused?.url || focused?.pendingUrl || "";
  const focusedTransition = typeof focused?.id === "number" ? recentSpaTransitions.get(focused.id) : null;
  const freshFocusedTargetId = (focusedTransition && (nowCheck - focusedTransition.at) < 1200)
    ? focusedTransition.targetCid
    : "";
  const rawFocusedId = freshFocusedTargetId || (focused && isGeminiTaskUrl(focusedUrl) ? extractConversationId(focusedUrl) : "");
  const focusedId = rawFocusedId && !isSuppressedByTombstone(rawFocusedId, focused) ? rawFocusedId : "";
  if (autoReviveFromOpenIds.size > 0) {
    for (const id of autoReviveFromOpenIds) {
      delete deletedConversations[id];
    }
    void clearDeletedConversationTombstones(Array.from(autoReviveFromOpenIds)).catch(() => {});
  }
  const activeTab = focusedId && focused
    ? {
        id: focusedId,
        tabId: focused.id,
        url: normalizeTargetUrl(focusedUrl, focusedId),
        title: resolveTabConversationTitle(focused, focusedId, config, sidebarCatalog).title
      }
    : null;

  const patrolTabObj = patrolRuntime.patrolTabId !== null
    ? tabs.find((t) => t.id === patrolRuntime.patrolTabId && !t.active) || null
    : null;
  const watchedSet = new Set(config.targets.filter((t) => t.watching === true).map((t) => t.id));
  let attentionWatchedCount = 0;
  let hotWatchedCount = 0;
  const nowTs = Date.now();
  for (const wid of watchedSet) {
    if (wid === focusedId) continue;
    const st = sidebarCatalogMap.get(wid)?.nativeStatus || "";
    if (st === "attention") attentionWatchedCount += 1;
    if (st === "running" || (patrolRuntime.hotUntilByConv[wid] || 0) > nowTs) hotWatchedCount += 1;
  }
  const budgetSnap = evaluatePatrolRateBudget(patrolRuntime.rateHistory, { now: nowTs, tier: 2, cost: 1 });
  const patrolStatus = {
    strategy: config.watchStrategy || "patrol",
    autoHibernate: config.patrolAutoHibernate === true,
    patrolTabId: patrolTabObj?.id ?? null,
    patrolTabOpen: Boolean(patrolTabObj && !patrolTabObj.discarded),
    hibernated: Boolean(patrolTabObj && patrolTabObj.discarded && patrolRuntime.hibernated),
    currentConvId: patrolTabObj ? extractConversationId(patrolTabObj.url || patrolTabObj.pendingUrl || "") : "",
    attentionCount: attentionWatchedCount,
    hotCount: hotWatchedCount,
    slowStartActive: isPatrolSlowStartActive(nowTs),
    slowStartUntil: patrolRuntime.slowStartUntil,
    rateBudget: {
      cost1m: budgetSnap.cost1m,
      cost10m: budgetSnap.cost10m
    },
    circuitBreaker: {
      blocked: patrolRuntime.circuitBreaker.blocked,
      reason: patrolRuntime.circuitBreaker.reason,
      detail: patrolRuntime.circuitBreaker.detail,
      blockedAt: patrolRuntime.circuitBreaker.blockedAt,
      probeUrl: patrolRuntime.circuitBreaker.probeUrl
    }
  };

  return {
    config,
    patrolStatus,
    history,
    openTabs: Array.from(openByConv.values()),
    activeTab,
    quotaConfig,
    quotaState,
    officialUsage: computeUsagePaceMetrics(officialUsageSnapshot, nowCheck),
    usageStats: computeUsageStats(history, config),
    soundEnabled,
    taskTaxonomy,
    watchViewPrefs,
    conversationResources,
    conversationBodies,
    sidebarCatalog,
    projects,
    deletedConversations,
    notebookConversations,
    smoothLoop: getSmoothLoopStateSnapshot()
  };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;

  if (message?.source === "gemini-auto-approval-content") {
    const appLevelTypes = new Set(["get-config", "sidebar-conversations", "sidebar-link-click", "human-left-conversation", "conversation-live-status", "rpc-observed", "rpc-anomaly", "wake-watched-tabs", "conversation-deleted", "notebook-membership", "smooth-hydration-metric"]);
    const trusted = appLevelTypes.has(message.type)
      ? isTrustedGeminiAppSender(sender, message.url)
      : isTrustedGeminiTaskSender(sender, message.url);
    if (!trusted) return;
    const run = async () => {
      if (message.type === "get-config") {
        await ensurePatrolRuntimeHydrated();
        const cfg = await getAutoApprovalConfig();
        const senderTabId = typeof sender.tab?.id === "number" ? sender.tab.id : null;
        return {
          ...cfg,
          isPatrolWorker: senderTabId !== null && senderTabId === patrolRuntime.patrolTabId
        };
      }
      if (message.type === "claim") return await handleClaim(message);
      if (message.type === "report-decision") return await handleReportDecision(message, sender.tab);
      if (message.type === "quota-status") {
        return await handleQuotaStatusUpdate(message);
      }
      if (message.type === "conversation-links") {
        const cid = extractConversationId(message.conversationId || message.url || sender.tab?.url || "");
        return await upsertConversationResources(cid, message.resources);
      }
      if (message.type === "conversation-body") {
        const cid = extractConversationId(message.conversationId || message.url || sender.tab?.url || "");
        return await upsertConversationBody(cid, message.text, message.charCount);
      }
      if (message.type === "conversation-deep-snapshot") {
        const snap = message.snapshot && typeof message.snapshot === "object" ? message.snapshot : null;
        const cid = extractConversationId(snap?.conversationId || message.conversationId || message.url || sender.tab?.url || "");
        if (!cid || !snap) return { ok: false };
        const deletedMap = await getDeletedConversations();
        let forceRestore = false;
        if (cid in deletedMap) {
          const delAt = Number(deletedMap[cid]) || 0;
          const hasLiveTurns = (Number(snap.turnCount) > 0 || (Array.isArray(snap.turns) && snap.turns.length > 0)) &&
            (Number(snap.charCount) || 0) >= 12;
          if (hasLiveTurns && (delAt <= 0 || (Date.now() - delAt) >= RECENT_DELETE_TOMBSTONE_GRACE_MS)) {
            await clearDeletedConversationTombstones([cid]);
            forceRestore = true;
          } else {
            return { ok: false, deleted: true };
          }
        }
        if (Number.isFinite(snap.startedAt) && snap.startedAt > 0) {
          void tightenCatalogStartTimesInBackground({ [cid]: snap.startedAt });
        }
        await recordIngestAndNotify("conversation_snapshot", {
          ...snap,
          forceRestore,
          title: cleanGeminiTitle(snap.title || ""),
          conversationId: cid,
          url: normalizeTargetUrl(snap.url || message.url || sender.tab?.url || "", cid)
        }, { conversationId: cid, turnCount: snap.turnCount || 0 });
        return { ok: true, conversationId: cid };
      }
      if (message.type === "rpc-observed") {
        return await handleObservedRpcResponse(message.text, message.observedAt, sender.tab?.url || message.url || "");
      }
      if (message.type === "rpc-anomaly") {
        return await handleObservedRpcAnomaly(message);
      }
      if (message.type === "conversation-live-status") {
        return await applyConversationLiveStatus({
          id: message.id,
          liveState: message.liveState,
          pendingCount: message.pendingCount,
          url: message.url || sender.tab?.url || "",
          title: message.title || sender.tab?.title || ""
        });
      }
      if (message.type === "sidebar-conversations") {
        await ensurePatrolRuntimeHydrated();
        const isPatrolSender = typeof sender.tab?.id === "number" && sender.tab.id === patrolRuntime.patrolTabId;
        const fromActiveTab = Boolean(sender.tab?.active) || message.fromActivePage === true;
        const recentActiveSync = (Date.now() - lastActiveTabSidebarSyncAt) < 90_000;
        const preserveOrder = !fromActiveTab && message.exhaustiveScan !== true && (isPatrolSender || recentActiveSync);
        return await upsertSidebarCatalog(message.items, {
          partialScan: message.partialScan === true,
          exhaustiveScan: message.exhaustiveScan === true,
          fromActiveTab,
          preserveOrder,
          observedAt: message.observedAt
        });
      }
      if (message.type === "notebook-membership") {
        const cid = extractConversationId(message.id || message.url || sender.tab?.url || "");
        return await setConversationNotebookMembership(cid, message.inNotebook === true, message.reason || "content");
      }
      if (message.type === "conversation-deleted") {
        const cid = extractConversationId(message.id || "");
        if (!cid) return { ok: false };
        return await markConversationsDeleted([cid], {
          reason: message.reason || "content-detected"
        });
      }
      if (message.type === "sidebar-link-click") {
        const res = await handleSidebarLinkClick({
          id: message.id || "",
          url: message.url || ""
        }, sender.tab || null);
        broadcastRealtimeSync("sidebar_link_click", {
          conversationId: extractConversationId(message.id || message.url || "")
        });
        return res;
      }
      if (message.type === "human-left-conversation") {
        const leftCid = extractConversationId(message.id || "");
        const targetCid = extractConversationId(message.targetId || message.targetUrl || "");
        if (targetCid && typeof sender.tab?.id === "number") {
          recordRecentSpaTransition(sender.tab.id, {
            targetCid,
            prevTitle: sender.tab?.title || "",
            expectedTitle: message.targetTitle || ""
          });
          broadcastRealtimeSync("sidebar_link_click", {
            tabId: sender.tab.id,
            conversationId: targetCid
          });
        }
        if (leftCid) {
          const cfg = await getAutoApprovalConfig();
          if (!cfg.masterPaused && cfg.watchStrategy !== "multi-tab" && isTargetWatching(cfg, leftCid)) {
            markConversationHotForPatrol(leftCid, false);
            schedulePatrolTick(650);
          }
        }
        return { ok: true };
      }
      if (message.type === "active-url-changed") {
        const cid = extractConversationId(message.id || message.url || "");
        if (cid && typeof sender.tab?.id === "number") {
          recordRecentSpaTransition(sender.tab.id, {
            targetCid: cid,
            prevTitle: sender.tab?.title || "",
            expectedTitle: message.title || ""
          });
          broadcastRealtimeSync("tab_url_changed", {
            tabId: sender.tab.id,
            conversationId: cid
          });
          // 新規会話 /app → /app/<id> でプロジェクト既定 Turbo 等を即時評価し、対象なら設定を配信
          await syncProjectDefaultModesInStorage({ notifyEnvironment: false }).catch(() => {});
          const cfg = await getAutoApprovalConfig();
          if (isTargetWatching(cfg, cid) && sender.tab) {
            await deliverAutoApprovalToTab(sender.tab, cfg, "config");
            if (!cfg.masterPaused && cfg.watchStrategy !== "multi-tab") {
              markConversationHotForPatrol(cid, true);
              schedulePatrolTick(350);
            }
          }
        }
        return { ok: true };
      }
      if (message.type === "pending-detected") {
        if (!message.isTurbo) {
          broadcastSoundCue("pending");
        }
        const cid = extractConversationId(message.id || message.url || sender.tab?.url || "");
        if (cid) {
          await applyConversationLiveStatus({
            id: cid,
            liveState: "pending",
            pendingCount: message.pendingCount || 1,
            url: message.url || sender.tab?.url || "",
            title: message.title || sender.tab?.title || ""
          });
        }
        return { ok: true };
      }
      if (message.type === "smooth-hydration-metric") {
        await ensureSmoothLoopHydrated();
        recordSmoothHydrationSample(String(message.navId || ""), message.hydrationMs);
        return { ok: true };
      }
      if (message.type === "wake-watched-tabs") {
        const now = Date.now();
        if (now - lastWakePulseAt >= 250) {
          lastWakePulseAt = now;
          void pulseWatchedBackgroundTabs(null, true).catch(() => {});
          schedulePatrolTick(350);
        }
        return { ok: true };
      }
      return null;
    };
    void run().then(respond, (error) => respond({ error: error.message }));
    return true;
  }

  if (message?.source === "gemini-auto-approval-panel" && isPopupSenderUrl(sender.url)) {
    const run = async () => {
      const stateOpts = {
        includeLegacyBodies: message.includeLegacyBodies === true,
        windowId: Number.isInteger(message.windowId) ? message.windowId : undefined
      };
      if (message.type === "status") return await autoApprovalPanelState(stateOpts);
      if (message.type === "poll-watched") {
        await runWatchHeartbeat();
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "get-legacy-seed-data") {
        const [sidebarCatalog, conversationBodies, conversationResources, taskTaxonomy, deletedConversations, tsData] = await Promise.all([
          getSidebarCatalog(),
          getConversationBodies(),
          getConversationResources(),
          getTaskTaxonomy(),
          getDeletedConversations(),
          chrome.storage.local.get(msgTimestampsStorageKey)
        ]);
        const serverStartTimes = extractServerStartTimesFromMsgStore(tsData?.[msgTimestampsStorageKey]);
        if (Object.keys(serverStartTimes).length > 0) {
          await tightenCatalogStartTimesInBackground(serverStartTimes);
        }
        return { sidebarCatalog, conversationBodies, conversationResources, taskTaxonomy, deletedConversations, serverStartTimes };
      }
      if (message.type === "purge-legacy-bodies") {
        await chrome.storage.local.remove(conversationBodiesKey);
        return { ok: true };
      }
      if (message.type === "sync-official-sidebar-now") {
        const tabs = await queryGeminiAppTabs();
        let syncedTabs = 0;
        for (const tab of tabs) {
          if (tab.id === undefined || tab.discarded) continue;
          try {
            await chrome.tabs.sendMessage(tab.id, {
              source: "gemini-auto-approval",
              type: "force-sync-now"
            });
            syncedTabs += 1;
          } catch {
            try {
              await injectPageBridgeIntoTab(tab.id);
              await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
              await chrome.tabs.sendMessage(tab.id, {
                source: "gemini-auto-approval",
                type: "force-sync-now"
              });
              syncedTabs += 1;
            } catch {}
          }
        }
        return { ...(await autoApprovalPanelState(stateOpts)), syncedTabs };
      }
      if (message.type === "crawl-official-sidebar") {
        const tabs = await queryGeminiAppTabs();
        tabs.sort((a, b) => Number(b.active) - Number(a.active));
        let crawlResult = { ok: false, reason: "no-gemini-tab", count: 0 };
        for (const tab of tabs) {
          if (tab.id === undefined || tab.discarded) continue;
          try {
            const res = await chrome.tabs.sendMessage(tab.id, {
              source: "gemini-auto-approval",
              type: "crawl-full-sidebar"
            });
            if (res?.ok) {
              crawlResult = res;
              break;
            }
          } catch {
            try {
              await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
              const res = await chrome.tabs.sendMessage(tab.id, {
                source: "gemini-auto-approval",
                type: "crawl-full-sidebar"
              });
              if (res?.ok) {
                crawlResult = res;
                break;
              }
            } catch {}
          }
        }
        return { ...(await autoApprovalPanelState(stateOpts)), crawlResult };
      }
      if (message.type === "set-conversation-mode" || message.type === "toggle-conversation") {
        return await applyConversationModeChange(message, stateOpts);
      }
      if (message.type === "add-manual") {
        const rawInput = typeof message.urlInput === "string" ? message.urlInput.trim() : "";
        const id = extractConversationId(rawInput);
        if (!id) throw new Error("有効な Gemini 会話 URL または会話 ID を入力してください。");
        const titleInput = cleanGeminiTitle(message.title);
        const { config, addedTarget } = await mutateAutoApprovalConfig((cfg) => {
          const idx = cfg.targets.findIndex((t) => t.id === id);
          let target;
          if (idx >= 0) {
            cfg.targets[idx] = {
              ...cfg.targets[idx],
              mode: "turbo",
              watching: true,
              modeSource: "manual",
              url: normalizeTargetUrl(rawInput, id),
              title: titleInput || cfg.targets[idx].title
            };
            target = cfg.targets[idx];
          } else {
            target = {
              id,
              url: normalizeTargetUrl(rawInput, id),
              title: titleInput || `会話 ${id.slice(0, 8)}`,
              mode: "turbo",
              watching: true,
              modeSource: "manual",
              addedAt: Date.now()
            };
            cfg.targets.unshift(target);
          }
          return { persist: true, addedTarget: target };
        });
        await clearDeletedConversationTombstones([addedTarget.id]);
        markConversationHotForPatrol(addedTarget.id, true);
        if (!config.masterPaused && config.autoOpenBackgroundTab) {
          await triggerPatrolForConversation(addedTarget, config, false);
        }
        await syncWatchedEnvironment(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "open-background-tab") {
        const config = await getAutoApprovalConfig();
        const targetId = typeof message.id === "string" ? extractConversationId(message.id) : "";
        const targets = targetId
          ? config.targets.filter((t) => t.id === targetId)
          : config.targets.filter((t) => t.watching === true);
        if (config.watchStrategy === "multi-tab") {
          for (const target of targets) {
            await ensureBackgroundTabForConversation(target, config);
          }
        } else if (targets.length > 0) {
          for (const t of targets.slice(0, 8)) markConversationHotForPatrol(t.id, true);
          await triggerPatrolForConversation(targets[0], config, true);
        }
        await syncWatchedEnvironment(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "open-gemini-verify-tab") {
        const targetUrl = resolveGeminiProbeUrl(patrolRuntime.circuitBreaker.probeUrl);
        const winId = stateOpts.windowId;
        await chrome.tabs.create({
          url: targetUrl,
          active: true,
          ...(winId !== undefined ? { windowId: winId } : {})
        }).catch(() => {});
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "resume-patrol-after-block") {
        const probe = await probeGeminiBackendHealth(patrolRuntime.circuitBreaker.probeUrl, true);
        if (probe.blocked) {
          tripPatrolCircuitBreaker(
            probe.reason || "rate-limited",
            "まだバックエンド通信が制限されています。開いている Gemini タブで画面を確認してから再度お試しください。",
            patrolRuntime.circuitBreaker.probeUrl
          );
          return {
            ...(await autoApprovalPanelState(stateOpts)),
            resumeCheck: { ok: false, blocked: true, reason: probe.reason }
          };
        }
        clearPatrolCircuitBreaker("manual-check");
        return {
          ...(await autoApprovalPanelState(stateOpts)),
          resumeCheck: { ok: true, blocked: false, slowStartUntil: patrolRuntime.slowStartUntil }
        };
      }
      if (message.type === "set-watch-strategy") {
        const { config } = await mutateAutoApprovalConfig((cfg) => {
          cfg.watchStrategy = validWatchStrategies.has(message.strategy) ? message.strategy : "patrol";
          return { persist: true };
        });
        patrolRuntime.hibernated = false;
        await reconcileWatchedTabsAndGroups(config);
        if (!config.masterPaused && config.watchStrategy === "patrol") {
          schedulePatrolTick(200);
        }
        await syncWatchedEnvironment(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "set-patrol-auto-hibernate") {
        const { config } = await mutateAutoApprovalConfig((cfg) => {
          cfg.patrolAutoHibernate = message.enabled === true;
          return { persist: true };
        });
        if (!config.patrolAutoHibernate) {
          patrolRuntime.hibernated = false;
        }
        patrolRuntime.lastActiveSignalAt = Date.now();
        await reconcileWatchedTabsAndGroups(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "set-auto-open") {
        await mutateAutoApprovalConfig((cfg) => {
          cfg.autoOpenBackgroundTab = message.enabled === true;
          return { persist: true };
        });
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "set-single-tab-focus") {
        const { config } = await mutateAutoApprovalConfig((cfg) => {
          cfg.singleTabFocusMode = message.enabled === true;
          return { persist: true };
        });
        await reconcileWatchedTabsAndGroups(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "set-desktop-app-url") {
        await mutateAutoApprovalConfig((cfg) => {
          cfg.desktopAppUrl = normalizeDesktopAppUrl(message.url);
          return { persist: true };
        });
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "focus-conversation") {
        const focusedCid = extractConversationId(message.id || message.url || "");
        const focusedTab = await focusConversationInSingleTabSlot({
          id: message.id || "",
          tabId: typeof message.tabId === "number" ? message.tabId : null,
          url: message.url || "",
          title: message.title || "",
          windowId: stateOpts.windowId
        });
        const cleanUrl = focusedCid
          ? normalizeTargetUrl(message.url || focusedTab?.url || "", focusedCid)
          : (focusedTab?.url || message.url || "");
        const cleanTitle = (typeof message.title === "string" && cleanGeminiTitle(message.title))
          || (focusedTab?.title ? cleanGeminiTitle(focusedTab.title) : "")
          || "Gemini";
        return {
          ok: true,
          fastFocus: true,
          activeTab: focusedCid && focusedTab?.id !== undefined
            ? { id: focusedCid, tabId: focusedTab.id, url: cleanUrl, title: cleanTitle }
            : null,
          smoothLoop: getSmoothLoopStateSnapshot()
        };
      }
      if (message.type === "set-master-paused") {
        const { config } = await mutateAutoApprovalConfig((cfg) => {
          cfg.masterPaused = message.paused === true;
          return { persist: true };
        });
        if (!config.masterPaused && config.autoOpenBackgroundTab) {
          const watchedList = config.targets.filter((t) => t.watching === true);
          if (config.watchStrategy === "multi-tab") {
            for (const target of watchedList) {
              await ensureBackgroundTabForConversation(target, config);
            }
          } else if (watchedList.length > 0) {
            schedulePatrolTick(150);
          }
        }
        await syncWatchedEnvironment(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "clear-history") {
        await chrome.storage.local.set({ [autoApprovalHistoryKey]: [] });
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "set-sound-enabled") {
        await chrome.storage.local.set({ [soundEnabledKey]: message.enabled === true });
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "update-task-taxonomy") {
        const cid = extractConversationId(message.id || "");
        if (!cid) throw new Error("会話 ID が不正です。");
        const patch = message.patch && typeof message.patch === "object" ? message.patch : {};
        const hasExplicitArchived = Object.prototype.hasOwnProperty.call(patch, "archived");
        const { taxonomy } = await enqueueTaskTaxonomyMutation((taxMap) => {
          const current = taxMap[cid] ?? { pinned: false, category: "auto", tags: [] };
          const nextEntry = hasExplicitArchived
            ? { ...current, ...patch }
            : {
              ...current,
              ...patch,
              archived: current.archived === true,
              archivedAt: current.archivedAt ?? null,
              archivedTitle: current.archivedTitle || "",
              archivedUrl: current.archivedUrl || "",
              archivedNativeStatus: current.archivedNativeStatus || "",
              manualArchive: current.manualArchive === true,
              autoUnarchiveOnSchedule: current.autoUnarchiveOnSchedule === true
            };
          taxMap[cid] = normalizeTaskTaxonomyEntry(nextEntry);
          return { persist: true };
        });
        await syncProjectDefaultModesInStorage().catch(() => {});
        void recordIngestAndNotify("taxonomy_sync", { conversationId: cid, taxonomy: taxonomy[cid] }, { conversationId: cid });
        if (hasExplicitArchived) {
          void broadcastArchivedIdsToTabs(taxonomy);
        }
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "set-conversation-archived") {
        const rawIds = Array.isArray(message.ids) ? message.ids : [message.id || ""];
        const cids = Array.from(new Set(rawIds.map((x) => extractConversationId(x)).filter(Boolean)));
        if (cids.length === 0) throw new Error("会話 ID が不正です。");
        const desiredArchived = message.archived === true;
        const { taxonomy, config, watchedChanged } = await applyConversationsArchivedState(cids, desiredArchived, {
          singleTitle: cids.length === 1 ? message.title : "",
          singleUrl: cids.length === 1 ? message.url : ""
        });

        await clearDeletedConversationTombstones(cids);
        // Re-evaluate project defaultMode immediately (both when unarchiving -> restore Turbo and archiving -> Review)
        const reconciled = await syncProjectDefaultModesInStorage().catch(() => ({ changed: false }));
        if (watchedChanged && !reconciled?.changed) {
          await syncWatchedEnvironment(config).catch(() => {});
        }
        await broadcastArchivedIdsToTabs(taxonomy);
        for (const cid of cids) {
          void recordIngestAndNotify("taxonomy_sync", { conversationId: cid, taxonomy: taxonomy[cid] }, { conversationId: cid });
        }
        return { ...(await autoApprovalPanelState(stateOpts)), archivedIds: cids, archived: desiredArchived };
      }
      if (message.type === "remove-conversation-entry") {
        const rawIds = Array.isArray(message.ids) ? message.ids : [message.id || ""];
        const cids = Array.from(new Set(rawIds.map((x) => extractConversationId(x)).filter(Boolean)));
        if (cids.length === 0) throw new Error("会話 ID が不正です。");
        await markConversationsDeleted(cids, { reason: "panel-manual-remove" });
        return { ...(await autoApprovalPanelState(stateOpts)), removedIds: cids };
      }
      if (message.type === "restore-deleted-conversation") {
        const cid = extractConversationId(message.id || "");
        if (!cid) throw new Error("会話 ID が不正です。");
        await clearDeletedConversationTombstones([cid]);
        const title = cleanGeminiTitle(message.title) || `会話 ${cid.slice(0, 8)}`;
        const url = normalizeTargetUrl(message.url || "", cid);
        await enqueueSidebarCatalogOp(async () => {
          const data = await chrome.storage.local.get(sidebarCatalogKey);
          const raw = data[sidebarCatalogKey] && typeof data[sidebarCatalogKey] === "object"
            ? { ...data[sidebarCatalogKey] }
            : {};
          if (!raw[cid]) {
            raw[cid] = {
              id: cid,
              url,
              title,
              sidebarIndex: null,
              nativePinned: false,
              nativeStatus: "",
              isActiveDom: false,
              inLatestScan: false,
              seenAt: Date.now()
            };
            await chrome.storage.local.set({ [sidebarCatalogKey]: raw });
          }
        });
        if (message.wasArchived === true) {
          const { taxonomy } = await enqueueTaskTaxonomyMutation((taxMap) => {
            taxMap[cid] = normalizeTaskTaxonomyEntry({
              ...(taxMap[cid] || {}),
              archived: true, archivedAt: Date.now(), archivedTitle: title, archivedUrl: url,
              archivedNativeStatus: "", manualArchive: true, autoUnarchiveOnSchedule: false
            });
            return { persist: true };
          });
          void recordIngestAndNotify("taxonomy_sync", { conversationId: cid, taxonomy: taxonomy[cid] }, { conversationId: cid });
          void broadcastArchivedIdsToTabs(taxonomy);
        }
        await syncProjectDefaultModesInStorage().catch(() => {});
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "toggle-conversation-pin") {
        const cid = extractConversationId(message.id || "");
        if (!cid) throw new Error("会話 ID が不正です。");
        const desiredPinned = message.pinned === true;

        const allTabs = await chrome.tabs.query({});
        const geminiTabs = allTabs.filter((t) => t.id !== undefined && !t.discarded && isGeminiOriginUrl(t.url || t.pendingUrl || ""));
        geminiTabs.sort((a, b) => {
          const aScore = (a.active ? 4 : 0) + (extractConversationId(a.url || "") === cid ? 2 : 0);
          const bScore = (b.active ? 4 : 0) + (extractConversationId(b.url || "") === cid ? 2 : 0);
          return bScore - aScore;
        });

        let officialRes = { ok: false, syncedOfficial: false, reason: "no-gemini-tab" };
        for (const tab of geminiTabs) {
          try {
            const res = await chrome.tabs.sendMessage(tab.id, {
              source: "gemini-auto-approval",
              type: "toggle-sidebar-pin",
              id: cid,
              pinned: desiredPinned
            });
            if (res?.syncedOfficial) {
              officialRes = res;
              break;
            }
            if (res && officialRes.reason === "no-gemini-tab") {
              officialRes = res;
            } else if (res && res.reason && res.reason !== "not-found-in-sidebar") {
              officialRes = res;
            }
          } catch {}
        }

        if (Array.isArray(officialRes?.items) && officialRes.items.length > 0) {
          await upsertSidebarCatalog(officialRes.items);
        }

        const catalogData = await chrome.storage.local.get(sidebarCatalogKey);
        const catalogEntry = catalogData[sidebarCatalogKey]?.[cid];
        const existsInOfficialSidebar = catalogEntry?.inLatestScan === true;

        // 本家サイドバー上に存在する会話は、本家同期が成功したときのみピン状態を更新して乖離を防ぐ
        const canApplyLocalFallback = !existsInOfficialSidebar &&
          (officialRes.reason === "not-found-in-sidebar" || officialRes.reason === "no-gemini-tab");

        if (officialRes.syncedOfficial || canApplyLocalFallback) {
          const { taxonomy } = await enqueueTaskTaxonomyMutation((taxMap) => {
            const current = taxMap[cid] ?? { pinned: false, category: "auto", tags: [] };
            taxMap[cid] = normalizeTaskTaxonomyEntry({ ...current, pinned: desiredPinned });
            return { persist: true };
          });
          void recordIngestAndNotify("taxonomy_sync", { conversationId: cid, taxonomy: taxonomy[cid] }, { conversationId: cid });
        }

        if (officialRes.syncedOfficial) {
          await enqueueSidebarCatalogOp(async () => {
            const data = await chrome.storage.local.get(sidebarCatalogKey);
            const raw = data[sidebarCatalogKey];
            if (raw && typeof raw === "object" && raw[cid] && typeof raw[cid] === "object") {
              raw[cid] = { ...raw[cid], nativePinned: desiredPinned };
              await chrome.storage.local.set({ [sidebarCatalogKey]: raw });
            }
          });
        }

        const state = await autoApprovalPanelState(stateOpts);
        return {
          ...state,
          pinSync: {
            ...officialRes,
            appliedLocalFallback: canApplyLocalFallback
          }
        };
      }
      if (message.type === "update-watch-view-prefs") {
        const current = await getWatchViewPrefs();
        const next = normalizeWatchViewPrefs({ ...current, ...(message.prefs || {}) });
        await chrome.storage.local.set({ [watchViewPrefsKey]: next });
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "create-project") {
        const reqId = typeof message.clientRequestId === "string" ? message.clientRequestId.trim().slice(0, 80) : "";
        const { created, deduplicated } = await enqueueProjectMutation(async () => {
          const projects = await getProjects();
          if (reqId) {
            const existing = projects.find((p) => p.clientRequestId === reqId);
            if (existing) {
              return { created: existing, deduplicated: true };
            }
          }
          const entry = normalizeProjectEntry(
            { ...(message.project || {}), ...(reqId ? { clientRequestId: reqId } : {}) },
            projects.length
          );
          if (!entry) throw new Error("プロジェクト名を入力してください。");
          if (projects.some((p) => p.id === entry.id)) {
            entry.id = `${entry.id}_${Date.now().toString(36).slice(-4)}`;
          }
          await saveProjects([...projects, entry]);
          return { created: entry, deduplicated: false };
        });
        if (!deduplicated) {
          await syncProjectDefaultModesInStorage().catch(() => {});
        }
        return { ...(await autoApprovalPanelState(stateOpts)), createdProject: created, ...(deduplicated ? { deduplicated: true } : {}) };
      }
      if (message.type === "update-project") {
        const targetId = typeof message.id === "string" ? message.id.trim() : "";
        if (!targetId) throw new Error("プロジェクト ID が不正です。");
        await enqueueProjectMutation(async () => {
          const projects = await getProjects();
          const idx = projects.findIndex((p) => p.id === targetId);
          if (idx < 0) throw new Error("対象のプロジェクトが見つかりません。");
          const updated = normalizeProjectEntry({
            ...projects[idx],
            ...(message.patch || {}),
            id: projects[idx].id,
            createdAt: projects[idx].createdAt,
            updatedAt: Date.now()
          }, idx);
          if (!updated) throw new Error("プロジェクト名を入力してください。");
          projects[idx] = updated;
          await saveProjects(projects);
        });
        await syncProjectDefaultModesInStorage().catch(() => {});
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "delete-project") {
        const targetId = typeof message.id === "string" ? message.id.trim() : "";
        if (!targetId) throw new Error("プロジェクト ID が不正です。");
        await enqueueProjectMutation(async () => {
          const projects = await getProjects();
          const nextProjects = projects.filter((p) => p.id !== targetId);
          await saveProjects(nextProjects);
        });
        await enqueueTaskTaxonomyMutation((taxMap) => {
          let taxChanged = false;
          for (const [cid, entry] of Object.entries(taxMap)) {
            if (entry.projectId === targetId) {
              taxMap[cid] = { ...entry, projectId: null };
              taxChanged = true;
            }
          }
          return { persist: taxChanged };
        });
        await syncProjectDefaultModesInStorage().catch(() => {});
        const prefs = await getWatchViewPrefs();
        if (prefs.selectedProjectId === targetId) {
          await chrome.storage.local.set({ [watchViewPrefsKey]: { ...prefs, selectedProjectId: "all" } });
        }
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "bulk-assign-projects") {
        const assignments = Array.isArray(message.assignments) ? message.assignments : [];
        if (assignments.length === 0) return await autoApprovalPanelState(stateOpts);
        const projects = await getProjects();
        const validProjectIds = new Set(projects.map((p) => p.id));
        const { updatedCount } = await enqueueTaskTaxonomyMutation((taxMap) => {
          let count = 0;
          for (const item of assignments) {
            const cid = extractConversationId(item?.id || "");
            const pid = normalizeProjectIdRef(item?.projectId);
            if (!cid || (pid && !validProjectIds.has(pid))) continue;
            const current = taxMap[cid] ?? { pinned: false, category: "auto", tags: [], projectId: null };
            taxMap[cid] = normalizeTaskTaxonomyEntry({ ...current, projectId: pid });
            count += 1;
          }
          return { persist: count > 0, updatedCount: count };
        });
        if (updatedCount > 0) {
          await syncProjectDefaultModesInStorage().catch(() => {});
          broadcastRealtimeSync("taxonomy_sync", { bulkCount: updatedCount });
        }
        return { ...(await autoApprovalPanelState(stateOpts)), assignedCount: updatedCount };
      }
      if (message.type === "update-delete-assist") {
        const { config } = await mutateAutoApprovalConfig((cfg) => {
          cfg.deleteAssist = normalizeDeleteAssistConfig({
            ...cfg.deleteAssist,
            ...(message.deleteAssist || {})
          });
          return { persist: true };
        });
        await broadcastAutoApprovalConfig(config);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "update-quota-config") {
        const current = await getQuotaConfig();
        const next = normalizeQuotaConfig({ ...current, ...(message.quotaConfig || {}) });
        await chrome.storage.local.set({ [quotaConfigKey]: next });
        await reconcileQuotaResumeAlarm(null, next);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "check-quota-now") {
        await runQuotaResumeCycle(true);
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "sync-official-usage") {
        await syncOfficialUsageSnapshot({ openTempTabIfMissing: message.openTempTabIfMissing !== false });
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "open-official-usage-tab") {
        const existing = await chrome.tabs.query({
          url: ["https://gemini.google.com/usage*", "https://gemini.google.com/u/*/usage*"]
        }).catch(() => []);
        const found = existing.find((t) => typeof t.id === "number");
        if (found) {
          await chrome.tabs.update(found.id, { active: true });
          if (typeof found.windowId === "number") {
            await chrome.windows.update(found.windowId, { focused: true }).catch(() => {});
          }
          void scrapeOfficialUsageFromTab(found.id, 4000);
        } else {
          const created = await chrome.tabs.create({ url: "https://gemini.google.com/usage", active: true });
          if (typeof created?.id === "number") {
            void scrapeOfficialUsageFromTab(created.id, 7000);
          }
        }
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "open-gemini-usage") {
        const tabs = await queryGeminiTasks();
        const target = tabs.find((t) => t.active && !t.discarded) || tabs.find((t) => !t.discarded);
        if (!target) throw new Error("開いている Gemini タブがありません。");
        await chrome.tabs.update(target.id, { active: true });
        await chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
        const res = await chrome.tabs.sendMessage(target.id, {
          source: "gemini-auto-approval",
          type: "open-usage-modal"
        }).catch(() => ({ opened: false }));
        return { ...(await autoApprovalPanelState(stateOpts)), usageModalOpened: Boolean(res?.opened) };
      }
      if (message.type === "set-smooth-loop-config") {
        await ensureSmoothLoopHydrated();
        const nextPatch = {};
        if (typeof message.mode === "string" && SMOOTH_LOOP_MODES.has(message.mode)) {
          nextPatch.mode = message.mode;
        }
        if (typeof message.autoSendEnabled === "boolean") {
          nextPatch.autoSendEnabled = message.autoSendEnabled;
        }
        if (typeof message.preferredModel === "string") {
          nextPatch.preferredModel = message.preferredModel;
        }
        if (message.intervalMinutes !== undefined && Number.isFinite(Number(message.intervalMinutes))) {
          nextPatch.intervalMinutes = Number(message.intervalMinutes);
        }
        if (typeof message.autoResumeAfterReload === "boolean") {
          nextPatch.autoResumeAfterReload = message.autoResumeAfterReload;
        }
        if (message.stopTargetP50Ms !== undefined && Number.isFinite(Number(message.stopTargetP50Ms))) {
          nextPatch.stopTargetP50Ms = Number(message.stopTargetP50Ms);
        }
        if (message.maxCyclesPerDay !== undefined && Number.isFinite(Number(message.maxCyclesPerDay))) {
          nextPatch.maxCyclesPerDay = Number(message.maxCyclesPerDay);
        }
        if (message.cooldownMs !== undefined && Number.isFinite(Number(message.cooldownMs))) {
          nextPatch.cooldownMs = Number(message.cooldownMs);
        }
        if (message.minSamplesForAuto !== undefined && Number.isFinite(Number(message.minSamplesForAuto))) {
          nextPatch.minSamplesForAuto = Number(message.minSamplesForAuto);
        }
        if ("targetInput" in message) {
          const raw = String(message.targetInput || "").trim();
          if (!raw) {
            nextPatch.targetConvId = "";
            nextPatch.targetUrl = "";
          } else {
            const parsedCid = extractCleanConversationId(raw);
            if (!parsedCid) {
              throw new Error("有効な Gemini タスクの会話 ID または URL を入力してください。");
            }
            nextPatch.targetConvId = parsedCid;
            nextPatch.targetUrl = normalizeSmoothTargetUrl(raw, parsedCid);
          }
        }
        smoothLoopConfig = normalizeSmoothLoopConfig({ ...smoothLoopConfig, ...nextPatch });
        await chrome.storage.local.set({ [smoothLoopConfigKey]: smoothLoopConfig });
        await syncSmoothLoopPeriodicAlarm();
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "bind-current-self-improve-task") {
        await ensureSmoothLoopHydrated();
        let rawIdOrUrl = String(message.url || message.id || "").trim();
        if (!rawIdOrUrl) {
          const currentPanel = await autoApprovalPanelState(stateOpts);
          rawIdOrUrl = currentPanel.activeTab?.url || currentPanel.activeTab?.id || "";
        }
        const parsedCid = extractCleanConversationId(rawIdOrUrl);
        if (!parsedCid) {
          throw new Error("現在開いている Gemini 会話タブが見つかりません。対象の Gemini タスクを開いた状態で押してください。");
        }
        smoothLoopConfig = normalizeSmoothLoopConfig({
          ...smoothLoopConfig,
          targetConvId: parsedCid,
          targetUrl: normalizeSmoothTargetUrl(rawIdOrUrl, parsedCid)
        });
        await chrome.storage.local.set({ [smoothLoopConfigKey]: smoothLoopConfig });
        await syncSmoothLoopPeriodicAlarm();
        return await autoApprovalPanelState(stateOpts);
      }
      if (message.type === "dispatch-smooth-loop-report") {
        const dispatchResult = await dispatchSmoothLoopReport({
          autoSend: message.autoSend === true,
          triggerSource: "manual"
        });
        return {
          ...(await autoApprovalPanelState(stateOpts)),
          smoothDispatchResult: dispatchResult
        };
      }
      if (message.type === "reset-smooth-telemetry") {
        await ensureSmoothLoopHydrated();
        smoothTelemetrySamples = [];
        smoothLoopRuntime.dispatchedFingerprints = [];
        smoothLoopRuntime.sessionAutoDispatchCount = 0;
        smoothLoopRuntime.lastAutoDispatchAt = 0;
        await Promise.all([
          chrome.storage.local.set({ [smoothTelemetryKey]: [] }).catch(() => {}),
          persistSmoothLoopRuntime()
        ]);
        return await autoApprovalPanelState(stateOpts);
      }
      throw new Error("未対応の操作です。");
    };
    void run().then(respond, (error) => respond({ error: error.message }));
    return true;
  }
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  broadcastRealtimeSync("tab_activated", { tabId: activeInfo?.tabId ?? null });
  if (typeof activeInfo?.tabId === "number") {
    void (async () => {
      await ensurePatrolRuntimeHydrated();
      if (activeInfo.tabId === patrolRuntime.patrolTabId) {
        patrolRuntime.patrolTabId = null;
        patrolRuntime.hibernated = false;
        schedulePersistPatrolRuntime();
        schedulePatrolTick(650);
      }
      const tab = await chrome.tabs.get(activeInfo.tabId).catch(() => null);
      if (tab && isGeminiOriginUrl(tab.url || "")) {
        await chrome.tabs.sendMessage(tab.id, {
          source: "gemini-auto-approval",
          type: "scan-sidebar-now"
        }).catch(() => {});
      }
    })().catch(() => {});
  }
  if (Date.now() < suppressActivatedReconcileUntil) return;
  void getFastAutoApprovalConfig().then((config) => {
    if (config.singleTabFocusMode !== false) {
      scheduleDebouncedReconcileWatchedTabs(240);
    }
  }).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const becameDiscarded = changeInfo.discarded === true;
  const tabUrlNow = tab?.url || tab?.pendingUrl || "";
  const isGeminiTab = isGeminiOriginUrl(tabUrlNow);
  if (becameDiscarded || changeInfo.status === "loading") {
    injectedPageBridgeTabs.delete(tabId);
  }
  if (becameDiscarded || (changeInfo.status === "loading" && !isGeminiTab)) {
    verifiedSpaBridgeTabs.delete(tabId);
  }
  const inAnyGroup = typeof tab?.groupId === "number" && tab.groupId >= 0;
  // Ignore unrelated non-Gemini tabs across large (200+ tab) browser sessions
  if (!isGeminiTab && !inAnyGroup) return;

  const geminiTitleChanged = Boolean(changeInfo.title) && isGeminiTaskUrl(tabUrlNow);
  const relevantChange = Boolean(changeInfo.url) ||
    geminiTitleChanged ||
    changeInfo.status === "complete" ||
    becameDiscarded ||
    "pinned" in changeInfo;
  if (!relevantChange) return;

  void (async () => {
    if (changeInfo.url || changeInfo.status === "complete" || becameDiscarded || "pinned" in changeInfo) {
      scheduleDebouncedReconcileWatchedTabs(280);
    }

    const tabUrl = tab.url || tab.pendingUrl || "";
    if ((changeInfo.url || geminiTitleChanged) && isGeminiOriginUrl(tabUrl)) {
      broadcastRealtimeSync(changeInfo.url ? "tab_url_changed" : "tab_title_changed", { tabId });
    }
    if (changeInfo.status === "complete" && isOfficialUsageUrl(tabUrl)) {
      void scrapeOfficialUsageFromTab(tabId, 4500);
    }
    if (isGeminiAppUrl(tabUrl) && !isGeminiTaskUrl(tabUrl) && tabId !== patrolRuntime.patrolTabId) {
      const intent = recentTabConversationIntents.get(tabId);
      if (intent?.cid && (Date.now() - intent.at) < 8500 && changeInfo.status === "complete") {
        recentTabConversationIntents.delete(tabId);
        const bouncedCid = intent.cid;
        setTimeout(() => {
          void (async () => {
            try {
              const currentTab = await chrome.tabs.get(tabId).catch(() => null);
              const curUrl = currentTab?.url || "";
              if (!isGeminiAppUrl(curUrl) || isGeminiTaskUrl(curUrl)) return;
              let res = await chrome.tabs.sendMessage(tabId, {
                source: "gemini-auto-approval",
                type: "verify-deleted-redirect",
                id: bouncedCid
              }).catch(() => null);
              if (!res) {
                await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }).catch(() => {});
                res = await chrome.tabs.sendMessage(tabId, {
                  source: "gemini-auto-approval",
                  type: "verify-deleted-redirect",
                  id: bouncedCid
                }).catch(() => null);
              }
              if (res?.ok && res.isRootApp && !res.userClickedNewChat && (res.confirmedDeleted === true || res.hasNotFoundBanner)) {
                await markConversationsDeleted([bouncedCid], { reason: "tab-redirected-not-found" });
              }
            } catch {}
          })();
        }, 420);
      }
      return;
    }
    if (!isGeminiTaskUrl(tabUrl)) return;
    await ensurePatrolRuntimeHydrated();
    const config = await getFastAutoApprovalConfig();
    const cid = extractConversationId(tabUrl);
    if (changeInfo.url) {
      const prevIntentCid = recentTabConversationIntents.get(tabId)?.cid || "";
      if (prevIntentCid && prevIntentCid !== cid) {
        const remainingTabs = await queryGeminiOriginTabs().catch(() => []);
        const stillOpenElsewhere = remainingTabs.some(
          (t) => t?.id !== tabId && extractConversationId(t.url || t.pendingUrl || "") === prevIntentCid
        );
        if (!stillOpenElsewhere) clearLiveStatus(prevIntentCid);
      }
    }
    if (cid && tabId !== patrolRuntime.patrolTabId) {
      recentTabConversationIntents.set(tabId, { cid, at: Date.now() });
    }
    const isWatched = config.targets.some((t) => t.id === cid && (t.mode === "turbo" || t.watching === true));
    if (!isWatched) return;

    if (becameDiscarded && !config.masterPaused) {
      if (config.watchStrategy !== "multi-tab" && patrolRuntime.hibernated && tabId === patrolRuntime.patrolTabId) {
        return;
      }
      const key = autoReloadCooldownKey(tabId);
      const lastAttempt = (await chrome.storage.session.get(key))[key] ?? 0;
      if (Date.now() - lastAttempt < crashReloadCooldownMs) return;
      await chrome.storage.session.set({ [key]: Date.now() });
      await chrome.tabs.reload(tabId);
      await recordRecoveryReload(tabUrl, "tab-discarded", "休止した監視対象タブを再読み込みして監視を復帰しました。");
      return;
    }

    if (config.masterPaused) return;

    await injectPageBridgeIntoTab(tabId);
    if (changeInfo.status === "loading") return;

    const delivered = await deliverAutoApprovalToTab(tab, config, "config");
    if (!delivered) {
      const key = autoReloadCooldownKey(tabId);
      const lastAttempt = (await chrome.storage.session.get(key))[key] ?? 0;
      if (Date.now() - lastAttempt < crashReloadCooldownMs) return;
      await chrome.storage.session.set({ [key]: Date.now() });
      await chrome.tabs.reload(tabId);
      await recordRecoveryReload(tabUrl, "tab-unresponsive", "対象会話タブへ接続できないため再読み込みを試行しました。");
    }
  })().catch(() => {});
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "gemini-panel-keepalive") return;
  panelKeepalivePorts.add(port);
  port.onDisconnect.addListener(() => {
    panelKeepalivePorts.delete(port);
  });
  void getAutoApprovalConfig().then((config) => reconcileWatchHeartbeatAlarm(config)).catch(() => {});
});

void getAutoApprovalConfig().then((config) => syncWatchedEnvironment(config)).catch(console.error);


// ==================== v2.8.2: Pattern A Dashboard Sync Engine ====================
const DASHBOARD_SYNC_STORAGE_KEY = "geminiPermissionsDashboardV2";
const DASHBOARD_POLL_ALARM = "gemini-dashboard-poll";
let dashboardPollEpoch = 0;

const DASHBOARD_DEFAULT_DATA = {
  schema_version: "1.0.0",
  updated_at: "2026-12-01T08:15:04+09:00",
  collector: "gemini-drive-bridge/1.0",
  spark_snapshot: {
    captured_at: "2026-12-01T08:15:04+09:00",
    schedules: [
      {
        id: "4168c70b-4ebc-4c59-abe2-a3eba329f835",
        title: "ディーター・ラムスの人となりを報告",
        trigger_description: "毎日 9:00 頃",
        cron_hint: "0 9 * * *",
        status: "STATUS_ACTIVE",
        channel: "CHANNEL_GEMINI_APP",
        channel_conversation_id: "c_9da1dfa060ae83e1"
      }
    ],
    session_summary: {
      total: 36,
      active: 3,
      blocked: 1,
      completed: 32,
      blocked_items: [
        {
          id: "c_cab6edf2fa15aa54",
          title: "Gemini Permissionsの開発引き継ぎと機能拡張",
          description: "監視タブの重複制御および処理遅延の改善"
        }
      ]
    }
  },
  cloud_nodes: [
    {
      id: "hermes-worker-v3",
      name: "Hermes (worker-v3)",
      category: "SSH / ADB c2",
      status: "unpolled",
      conversation_id: "c_e33aeda581aac639",
      jobs: [
        { name: "paypay-c2 (15m)", schedule: "*/15 * * * *", conversation_id: "c_e33aeda581aac639" },
        { name: "povo-c2 (00:05)", schedule: "5 0 * * *", conversation_id: "c_86c192eaeb44dd40" }
      ]
    },
    {
      id: "dokploy-migrated",
      name: "Dokploy (migrated)",
      category: "PPB Sheets 5m",
      status: "unpolled",
      conversation_id: "c_608016cbe0386265",
      jobs: [{ name: "ppb-reconcile (5m)", schedule: "*/5 * * * *", conversation_id: "c_608016cbe0386265" }]
    },
    {
      id: "cloudflare-field-finder",
      name: "CF Workers (field-finder)",
      category: "Gru / Minion / F3",
      status: "unpolled",
      conversation_id: "c_233d41d424ff8a01",
      jobs: [{ name: "ajisai-net", schedule: "event/cron", conversation_id: "c_233d41d424ff8a01" }]
    },
    {
      id: "local-canban-queue",
      name: "Local Canban",
      category: "Gmail [SiteMon]",
      status: "unpolled",
      conversation_id: "c_bbffd021ef7709f3",
      jobs: [{ name: "sitemon-sync", schedule: "polling", conversation_id: "c_bbffd021ef7709f3" }]
    }
  ]
};

const DASHBOARD_DEFAULT_SETTINGS = {
  pollMinutes: 5,
  endpointUrl: ""
};

function normalizeScheduleItem(item, idx) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  return {
    id: String(item.id || `sched-${idx + 1}`),
    title: String(item.title || "無題のスケジュール"),
    trigger_description: String(item.trigger_description || item.schedule || "未設定"),
    cron_hint: item.cron_hint ? String(item.cron_hint) : null,
    status: String(item.status || "STATUS_ACTIVE"),
    channel: String(item.channel || "CHANNEL_GEMINI_APP"),
    channel_conversation_id: item.channel_conversation_id ? String(item.channel_conversation_id) : null
  };
}

function normalizeJobItem(item, idx) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  return {
    name: String(item.name || `job-${idx + 1}`),
    schedule: String(item.schedule || ""),
    status: item.status ? String(item.status) : "unpolled",
    conversation_id: item.conversation_id ? String(item.conversation_id) : null
  };
}

function normalizeCloudNodeItem(item, idx) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const fallback = DASHBOARD_DEFAULT_DATA.cloud_nodes.find((d) => d.id === item.id);
  return {
    id: String(item.id || `node-${idx + 1}`),
    name: String(item.name || item.id || `Node ${idx + 1}`),
    category: String(item.category || "Cloud / Agent"),
    status: String(item.status || "unpolled"),
    error: item.error ? String(item.error) : null,
    conversation_id: item.conversation_id ? String(item.conversation_id) : (fallback?.conversation_id || null),
    url: typeof item.url === "string" && /^https?:\/\//i.test(item.url) ? item.url : null,
    jobs: Array.isArray(item.jobs) ? item.jobs.map(normalizeJobItem).filter(Boolean) : []
  };
}

function sanitizeDashboardPayload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("cloud-status JSON はオブジェクトである必要があります。");
  }
  if (JSON.stringify(raw).length > 512 * 1024) {
    throw new Error("JSON サイズが上限（512KB）を超えています。");
  }
  const spark = raw.spark_snapshot && typeof raw.spark_snapshot === "object" && !Array.isArray(raw.spark_snapshot) ? raw.spark_snapshot : {};
  const rawSchedules = Array.isArray(spark.schedules) ? spark.schedules : (Array.isArray(raw.schedules) ? raw.schedules : []);
  const schedules = rawSchedules.map(normalizeScheduleItem).filter(Boolean);
  const cloudNodes = (Array.isArray(raw.cloud_nodes) ? raw.cloud_nodes : []).map(normalizeCloudNodeItem).filter(Boolean);

  let sessionSummary = null;
  if (spark.session_summary && typeof spark.session_summary === "object" && !Array.isArray(spark.session_summary)) {
    const rawBlocked = Array.isArray(spark.session_summary.blocked_items) ? spark.session_summary.blocked_items : [];
    sessionSummary = {
      total: Number(spark.session_summary.total || 0),
      active: Number(spark.session_summary.active || 0),
      blocked: Number(spark.session_summary.blocked || 0),
      completed: Number(spark.session_summary.completed || 0),
      blocked_items: rawBlocked
        .filter((b) => b && typeof b === "object" && !Array.isArray(b))
        .map((b) => ({
          id: String(b.id || ""),
          title: String(b.title || b.id || "要確認タスク"),
          description: b.description ? String(b.description) : ""
        }))
    };
  }

  const normalized = {
    schema_version: String(raw.schema_version || "1.0.0"),
    updated_at: String(raw.updated_at || new Date().toISOString()),
    collector: String(raw.collector || "gemini-permissions-sync"),
    spark_snapshot: {
      captured_at: String(spark.captured_at || raw.updated_at || new Date().toISOString()),
      schedules,
      session_summary: sessionSummary
    },
    cloud_nodes: cloudNodes
  };
  if (JSON.stringify(normalized).length > 512 * 1024) {
    throw new Error("正規化後の JSON サイズが上限（512KB）を超えています。");
  }
  return normalized;
}

function quickDigest(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

async function getDashboardSyncState() {
  const stored = (await chrome.storage.local.get(DASHBOARD_SYNC_STORAGE_KEY))[DASHBOARD_SYNC_STORAGE_KEY];
  if (!stored || typeof stored !== "object") {
    return {
      data: structuredClone(DASHBOARD_DEFAULT_DATA),
      settings: { ...DASHBOARD_DEFAULT_SETTINGS },
      lastSyncAt: DASHBOARD_DEFAULT_DATA.updated_at,
      lastSyncSource: "initial_seed",
      lastSyncError: "",
      lastDigest: ""
    };
  }
  const safeData = stored.data ? sanitizeDashboardPayload(stored.data) : structuredClone(DASHBOARD_DEFAULT_DATA);
  return {
    data: safeData,
    settings: { ...DASHBOARD_DEFAULT_SETTINGS, ...(stored.settings || {}) },
    lastSyncAt: stored.lastSyncAt || safeData.updated_at || "",
    lastSyncSource: stored.lastSyncSource || "saved",
    lastSyncError: stored.lastSyncError || "",
    lastDigest: stored.lastDigest || ""
  };
}

async function saveDashboardSyncState(nextState) {
  await chrome.storage.local.set({ [DASHBOARD_SYNC_STORAGE_KEY]: nextState });
  return nextState;
}

async function reconcileDashboardPollAlarm(settings) {
  await chrome.alarms.clear(DASHBOARD_POLL_ALARM);
  const mins = Number(settings?.pollMinutes || 0);
  if (mins >= 1 && settings?.endpointUrl) {
    chrome.alarms.create(DASHBOARD_POLL_ALARM, { periodInMinutes: mins });
  }
}

async function pollDashboardEndpoint() {
  const epoch = ++dashboardPollEpoch;
  const initial = await getDashboardSyncState();
  const url = String(initial.settings?.endpointUrl || "").trim();
  if (!url) return { ...initial, lastSyncError: "" };
  if (!/^https?:\/\//i.test(url)) {
    const latest = await getDashboardSyncState();
    return await saveDashboardSyncState({ ...latest, lastSyncError: "エンドポイント URL は http:// または https:// で指定してください。" });
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5000);
  try {
    const res = await fetch(url, { method: "GET", signal: ac.signal, cache: "no-store", headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = sanitizeDashboardPayload(await res.json());
    const latest = await getDashboardSyncState();
    if (epoch !== dashboardPollEpoch || String(latest.settings?.endpointUrl || "").trim() !== url) {
      return latest;
    }
    const digest = quickDigest(JSON.stringify(parsed));
    return await saveDashboardSyncState({
      ...latest,
      data: parsed,
      lastSyncAt: new Date().toISOString(),
      lastSyncSource: "endpoint_poll",
      lastSyncError: "",
      lastDigest: digest
    });
  } catch (err) {
    const latest = await getDashboardSyncState();
    if (epoch !== dashboardPollEpoch) return latest;
    const msg = err?.name === "AbortError" ? "取得タイムアウト (5s)" : (err?.message || "取得失敗");
    return await saveDashboardSyncState({ ...latest, lastSyncError: `自動取得エラー: ${msg}` });
  } finally {
    clearTimeout(timer);
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === DASHBOARD_POLL_ALARM) {
    void pollDashboardEndpoint().catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.source !== "gemini-dashboard-sync") return;

  (async () => {
    if (message.type === "get") {
      respond(await getDashboardSyncState());
      return;
    }
    if (message.type === "save-data") {
      dashboardPollEpoch++;
      const current = await getDashboardSyncState();
      const parsed = sanitizeDashboardPayload(message.payload);
      const digest = quickDigest(JSON.stringify(parsed));
      if (message.fromGemini && digest === current.lastDigest) {
        respond({ skipped: true, state: current });
        return;
      }
      const saved = await saveDashboardSyncState({
        ...current,
        data: parsed,
        lastSyncAt: new Date().toISOString(),
        lastSyncSource: message.fromGemini ? "gemini_auto_extract" : "manual_import",
        lastSyncError: "",
        lastDigest: digest
      });
      respond({ saved: true, state: saved });
      return;
    }
    if (message.type === "reset-data") {
      dashboardPollEpoch++;
      const current = await getDashboardSyncState();
      const reset = await saveDashboardSyncState({
        ...current,
        data: structuredClone(DASHBOARD_DEFAULT_DATA),
        lastSyncAt: DASHBOARD_DEFAULT_DATA.updated_at,
        lastSyncSource: "initial_seed",
        lastSyncError: "",
        lastDigest: ""
      });
      respond(reset);
      return;
    }
    if (message.type === "save-settings") {
      dashboardPollEpoch++;
      const current = await getDashboardSyncState();
      const pollMinutes = [0, 1, 5, 15].includes(Number(message.pollMinutes)) ? Number(message.pollMinutes) : 5;
      const endpointUrl = String(message.endpointUrl || "").trim();
      const next = await saveDashboardSyncState({
        ...current,
        settings: { pollMinutes, endpointUrl },
        lastSyncError: ""
      });
      await reconcileDashboardPollAlarm(next.settings);
      respond(next);
      return;
    }
    if (message.type === "poll-now") {
      respond(await pollDashboardEndpoint());
      return;
    }
    if (message.type === "open-conversation") {
      const rawId = String(message.conversationId || "").trim().replace(/^c_/, "");
      const geminiCid = extractConversationId(rawId || message.url || "");
      if (geminiCid) {
        const tab = await focusConversationInSingleTabSlot({
          id: geminiCid,
          tabId: typeof message.tabId === "number" ? message.tabId : null,
          url: typeof message.url === "string" ? message.url : ""
        });
        respond({ opened: Boolean(tab), reused: true });
        return;
      }
      if (typeof message.tabId === "number") {
        try {
          const tab = await chrome.tabs.update(message.tabId, { active: true });
          if (tab?.windowId != null) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
          respond({ opened: true, reused: true });
          return;
        } catch {}
      }
      if (typeof message.url === "string" && /^https?:\/\//i.test(message.url)) {
        const tabs = await chrome.tabs.query({});
        const existingUrl = tabs.find((t) => t.url === message.url);
        if (existingUrl) {
          await chrome.tabs.update(existingUrl.id, { active: true });
          if (existingUrl.windowId != null) await chrome.windows.update(existingUrl.windowId, { focused: true }).catch(() => {});
          respond({ opened: true, reused: true });
        } else {
          await chrome.tabs.create({ url: message.url, active: true });
          respond({ opened: true, reused: false });
        }
        return;
      }
      const tab = await focusConversationInSingleTabSlot({ url: "https://gemini.google.com/app" });
      respond({ opened: Boolean(tab), reused: Boolean(tab) });
      return;
    }
    if (message.type === "request-gemini-sync") {
      const promptText = [
        "Google Drive の canban/status/cloud-status.json と現在の Spark スケジュール・セッション一覧を統合し、",
        "最新スナップショット JSON のみを次のマーカーで囲んで出力してください（Chrome拡張が自動取り込みします）：",
        "---CLOUD_STATUS_JSON_START---",
        "{ ... }",
        "---CLOUD_STATUS_JSON_END---"
      ].join("\n");
      const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" });
      let tab = tabs.find((t) => t.active) || tabs[0];
      if (tab) {
        await chrome.tabs.update(tab.id, { active: true });
        if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
        try {
          const fillRes = await chrome.tabs.sendMessage(tab.id, {
            source: "gemini-dashboard-sync",
            type: "fill-sync-prompt",
            prompt: promptText
          });
          respond({ ok: true, filled: Boolean(fillRes?.filled), prompt: promptText });
          return;
        } catch {
          respond({ ok: true, filled: false, prompt: promptText });
          return;
        }
      }
      await chrome.tabs.create({ url: "https://gemini.google.com/app", active: true });
      respond({ ok: true, filled: false, createdTab: true, prompt: promptText });
    }
  })().catch((err) => respond({ error: err?.message || "Dashboard sync error" }));
  return true;
});

void getDashboardSyncState().then((s) => reconcileDashboardPollAlarm(s.settings)).catch(() => {});
