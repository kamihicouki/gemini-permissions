// v4.19.5: Self-Improvement Smooth Transition Loop — Telemetry, Trigger, Controls & Guarded-Auto Utilities

export const SMOOTH_LOOP_MODES = new Set(["observe", "draft", "auto"]);
export const SMOOTH_LOOP_MODEL_PRESETS = Object.freeze(["", "Pro", "Thinking", "Fast"]);
export const SMOOTH_LOOP_INTERVAL_PRESETS = Object.freeze([0, 15, 30, 60, 120]);

export const SMOOTH_LOOP_DEFAULTS = Object.freeze({
  mode: "draft",
  targetConvId: "",
  targetUrl: "",
  autoSendEnabled: true,
  preferredModel: "",
  intervalMinutes: 0,
  autoResumeAfterReload: true,
  stopTargetP50Ms: 120,
  maxCyclesPerDay: 6,
  minSamplesForAuto: 3,
  cooldownMs: 30 * 60 * 1000,
  maxSessionAutoDispatches: 3,
  maxStoredSamples: 160,
  targetTier1Rate: 0.8,
  targetP50SwitchMs: 120,
  targetP95SwitchMs: 420
});

const VALID_METHODS = new Set([
  "tier0-router",
  "spa-link",
  "spa-synthetic-link",
  "isolated-spa-link",
  "spa-push-popstate",
  "spa-replace-popstate",
  "tabs-update-reload",
  "tab-activate",
  "tab-create",
  "already-here"
]);

const VALID_SURFACES = new Set(["app", "u-app", "gem", "u-gem", "notebook", "tasks", "other"]);

export function extractCleanConversationId(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const appMatch = u.pathname.match(/^(?:\/u\/\d+)?\/app\/([A-Za-z0-9_-]{4,128})(?:\/|$)/);
      if (appMatch) return appMatch[1].replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
      const gemMatch = u.pathname.match(/^(?:\/u\/\d+)?\/gem\/[A-Za-z0-9_-]+\/([A-Za-z0-9_-]{4,128})(?:\/|$)/);
      if (gemMatch) return gemMatch[1].replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
    } catch {
      return "";
    }
    return "";
  }
  const stripped = trimmed.replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
  return /^[A-Za-z0-9_-]{4,128}$/.test(stripped) ? stripped : "";
}

export function normalizeSmoothTargetUrl(rawUrl, cid) {
  const cleanCid = extractCleanConversationId(cid || rawUrl);
  if (!cleanCid) return "";
  if (typeof rawUrl === "string" && /^https:\/\/gemini\.google\.com\//i.test(rawUrl.trim())) {
    try {
      const u = new URL(rawUrl.trim());
      const acctMatch = u.pathname.match(/^(\/u\/\d+)\//);
      const prefix = acctMatch ? acctMatch[1] : "";
      return `https://gemini.google.com${prefix}/app/${cleanCid}`;
    } catch {}
  }
  return `https://gemini.google.com/app/${cleanCid}`;
}

export function sanitizePreferredModel(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").slice(0, 40);
  if (!cleaned || /^(?:auto|default|current|維持|現在)$/i.test(cleaned)) return "";
  return cleaned;
}

export function getLocalDayKey(ts = Date.now()) {
  const d = new Date(Number.isFinite(Number(ts)) ? Number(ts) : Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function normalizeSmoothLoopConfig(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const mode = SMOOTH_LOOP_MODES.has(src.mode) ? src.mode : SMOOTH_LOOP_DEFAULTS.mode;
  const targetConvId = extractCleanConversationId(src.targetConvId || src.targetUrl || "");
  const targetUrl = targetConvId
    ? normalizeSmoothTargetUrl(src.targetUrl || "", targetConvId)
    : "";
  const autoSendEnabled = src.autoSendEnabled === undefined
    ? SMOOTH_LOOP_DEFAULTS.autoSendEnabled
    : Boolean(src.autoSendEnabled);
  const preferredModel = sanitizePreferredModel(src.preferredModel || "");
  const rawInterval = Number(src.intervalMinutes);
  const intervalMinutes = Number.isFinite(rawInterval) && rawInterval > 0
    ? Math.max(5, Math.min(1440, Math.round(rawInterval)))
    : 0;
  const autoResumeAfterReload = src.autoResumeAfterReload === undefined
    ? SMOOTH_LOOP_DEFAULTS.autoResumeAfterReload
    : Boolean(src.autoResumeAfterReload);
  const stopTargetP50Ms = Number.isFinite(Number(src.stopTargetP50Ms)) && Number(src.stopTargetP50Ms) > 0
    ? Math.max(60, Math.min(2000, Math.round(Number(src.stopTargetP50Ms))))
    : SMOOTH_LOOP_DEFAULTS.stopTargetP50Ms;
  const maxCyclesPerDay = Number.isFinite(Number(src.maxCyclesPerDay)) && Number(src.maxCyclesPerDay) > 0
    ? Math.max(1, Math.min(24, Math.round(Number(src.maxCyclesPerDay))))
    : SMOOTH_LOOP_DEFAULTS.maxCyclesPerDay;
  const minSamplesForAuto = Number.isFinite(Number(src.minSamplesForAuto))
    ? Math.max(1, Math.min(30, Math.round(Number(src.minSamplesForAuto))))
    : SMOOTH_LOOP_DEFAULTS.minSamplesForAuto;
  const cooldownMs = Number.isFinite(Number(src.cooldownMs))
    ? Math.max(60_000, Math.min(24 * 3600_000, Math.round(Number(src.cooldownMs))))
    : SMOOTH_LOOP_DEFAULTS.cooldownMs;
  const maxSessionAutoDispatches = Number.isFinite(Number(src.maxSessionAutoDispatches))
    ? Math.max(1, Math.min(20, Math.round(Number(src.maxSessionAutoDispatches))))
    : SMOOTH_LOOP_DEFAULTS.maxSessionAutoDispatches;

  return {
    mode,
    targetConvId,
    targetUrl,
    autoSendEnabled,
    preferredModel,
    intervalMinutes,
    autoResumeAfterReload,
    stopTargetP50Ms,
    maxCyclesPerDay,
    minSamplesForAuto,
    cooldownMs,
    maxSessionAutoDispatches
  };
}

export function sanitizeDomSchemaToken(raw) {
  if (typeof raw !== "string") return "";
  // Strictly strip any non-schema characters so conversation titles/text can never leak
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_.*=\[\]:/>+\-]/g, "")
    .slice(0, 96);
  return cleaned;
}

export function sanitizeRouterCaps(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    navigationApi: Boolean(src.navigationApi),
    ngGetComponent: Boolean(src.ngGetComponent),
    ngGetInjector: Boolean(src.ngGetInjector),
    routerLinkAttr: Boolean(src.routerLinkAttr),
    sidebarItemCount: Number.isFinite(Number(src.sidebarItemCount))
      ? Math.max(0, Math.min(2000, Math.round(Number(src.sidebarItemCount))))
      : 0
  };
}

function clampMs(val, max = 60_000) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(max, Math.round(num));
}

export function sanitizeTransitionSample(raw = {}, fallbackVersion = "") {
  const src = raw && typeof raw === "object" ? raw : {};
  const version = typeof src.version === "string" && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(src.version.trim())
    ? src.version.trim()
    : (typeof fallbackVersion === "string" ? fallbackVersion.trim() : "0.0.0");
  const method = VALID_METHODS.has(src.method) ? src.method : "tabs-update-reload";
  const source = src.source === "patrol" ? "patrol" : "human";
  const surface = VALID_SURFACES.has(src.surface) ? src.surface : "app";
  const ipcPrepMs = clampMs(src.ipcPrepMs) ?? 0;
  const routerSwitchMs = clampMs(src.routerSwitchMs) ?? 0;
  const hydrationMs = src.hydrationMs === null || src.hydrationMs === undefined ? null : clampMs(src.hydrationMs);
  const totalSwitchMs = clampMs(src.totalSwitchMs) ?? (ipcPrepMs + routerSwitchMs);
  const domSchema = sanitizeDomSchemaToken(src.domSchema || "");
  const matchedSchema = sanitizeDomSchemaToken(src.matchedSchema || "");
  const navId = typeof src.navId === "string" ? src.navId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48) : "";
  const failureReason = typeof src.failureReason === "string"
    ? src.failureReason.trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)
    : "";

  return {
    navId,
    at: Number.isFinite(Number(src.at)) && Number(src.at) > 0 ? Math.round(Number(src.at)) : Date.now(),
    version,
    source,
    method,
    surface,
    inSidebarDom: Boolean(src.inSidebarDom),
    bridgeReinjected: Boolean(src.bridgeReinjected),
    reconcileAsync: src.reconcileAsync !== false,
    fullReload: method === "tabs-update-reload" || Boolean(src.fullReload),
    ipcPrepMs,
    routerSwitchMs,
    hydrationMs,
    totalSwitchMs,
    domSchema,
    matchedSchema,
    failureReason,
    routerCaps: sanitizeRouterCaps(src.routerCaps)
  };
}

export function appendTransitionSample(existingSamples, rawSample, fallbackVersion = "", maxEntries = SMOOTH_LOOP_DEFAULTS.maxStoredSamples) {
  const list = Array.isArray(existingSamples) ? existingSamples.slice() : [];
  const sample = sanitizeTransitionSample(rawSample, fallbackVersion);
  if (sample.method === "already-here") {
    return list;
  }
  list.push(sample);
  const cap = Math.max(10, Math.min(250, Number(maxEntries) || SMOOTH_LOOP_DEFAULTS.maxStoredSamples));
  if (list.length <= cap) return list;

  // v4.19.13: Reserve up to 24 human samples so continuous background patrol sweeps never evict prior-version human baselines
  const reservedHumanCap = Math.min(24, Math.floor(cap / 3));
  const tail = list.slice(list.length - cap);
  const tailHumanCount = tail.filter((s) => s.source === "human").length;
  if (tailHumanCount >= reservedHumanCap) return tail;

  const headHumans = list.slice(0, list.length - cap).filter((s) => s.source === "human");
  if (headHumans.length === 0) return tail;

  const needed = Math.min(headHumans.length, reservedHumanCap - tailHumanCount);
  const preservedHumans = headHumans.slice(-needed);
  const trimmedTail = [];
  let droppedPatrol = 0;
  for (const item of tail) {
    if (droppedPatrol < needed && item.source !== "human") {
      droppedPatrol += 1;
      continue;
    }
    trimmedTail.push(item);
  }
  while (preservedHumans.length + trimmedTail.length > cap) {
    trimmedTail.shift();
  }
  return [...preservedHumans, ...trimmedTail];
}

export function attachHydrationToSample(existingSamples, navId, hydrationMs) {
  if (!Array.isArray(existingSamples) || !navId) return existingSamples || [];
  const clamped = clampMs(hydrationMs);
  if (clamped === null) return existingSamples;
  let updated = false;
  const next = existingSamples.map((item) => {
    if (item && item.navId === navId && item.hydrationMs === null) {
      updated = true;
      return { ...item, hydrationMs: clamped };
    }
    return item;
  });
  return updated ? next : existingSamples;
}

function computePercentile(sortedNums, p) {
  if (!Array.isArray(sortedNums) || sortedNums.length === 0) return null;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1));
  return sortedNums[idx];
}

function computeGroupMetrics(items) {
  const count = items.length;
  if (count === 0) {
    return {
      sampleCount: 0,
      navSampleCount: 0,
      spaSuccessRate: null,
      tier1Rate: null,
      tier2Rate: null,
      fullReloadCount: 0,
      fullReloadRate: null,
      inDomSampleCount: 0,
      inDomTier1HitRate: null,
      bridgeSkipRate: null,
      p50SwitchMs: null,
      p95SwitchMs: null,
      p50IpcPrepMs: null,
      p50RouterMs: null,
      p50HydrationMs: null,
      methodCounts: {},
      failureReasons: {}
    };
  }
  const methodCounts = {};
  const failureReasons = {};
  let navSampleCount = 0;
  let spaEvalCount = 0;
  let tier1Count = 0;
  let tier2Count = 0;
  let spaOkCount = 0;
  let reloadCount = 0;
  let inDomCount = 0;
  let inDomTier1Hits = 0;
  let bridgeSkipped = 0;
  const switchTimes = [];
  const ipcTimes = [];
  const routerTimes = [];
  const hydrationTimes = [];

  for (const s of items) {
    methodCounts[s.method] = (methodCounts[s.method] || 0) + 1;
    if (s.failureReason) {
      failureReasons[s.failureReason] = (failureReasons[s.failureReason] || 0) + 1;
    }
    const isTabCreate = s.method === "tab-create";
    const isTabSwitchOnly = s.method === "tab-activate" || isTabCreate;
    const isTier1 = s.method === "tier0-router" || s.method === "spa-link" || s.method === "spa-synthetic-link" || s.method === "isolated-spa-link";
    const isTier2 = s.method === "spa-push-popstate" || s.method === "spa-replace-popstate";
    if (!isTabSwitchOnly) {
      navSampleCount += 1;
    }
    if (!isTabCreate) {
      spaEvalCount += 1;
    }
    if (isTier1) tier1Count += 1;
    if (isTier2) tier2Count += 1;
    if (!s.fullReload && (isTier1 || isTier2 || s.method === "tab-activate")) {
      spaOkCount += 1;
    }
    if (s.fullReload || s.method === "tabs-update-reload") {
      reloadCount += 1;
    }
    if (!isTabSwitchOnly && s.inSidebarDom) {
      inDomCount += 1;
      if (isTier1) inDomTier1Hits += 1;
    }
    if (!s.bridgeReinjected) {
      bridgeSkipped += 1;
    }
    // v4.20.4: Exclude cold chrome.tabs.create ("tab-create") from in-page SPA latency percentiles
    if (!isTabCreate) {
      if (Number.isFinite(s.totalSwitchMs)) switchTimes.push(s.totalSwitchMs);
      if (Number.isFinite(s.ipcPrepMs)) ipcTimes.push(s.ipcPrepMs);
      if (Number.isFinite(s.routerSwitchMs)) routerTimes.push(s.routerSwitchMs);
      if (Number.isFinite(s.hydrationMs)) hydrationTimes.push(s.hydrationMs);
    }
  }

  switchTimes.sort((a, b) => a - b);
  ipcTimes.sort((a, b) => a - b);
  routerTimes.sort((a, b) => a - b);
  hydrationTimes.sort((a, b) => a - b);

  const roundRate = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 1000 : null);

  return {
    sampleCount: count,
    navSampleCount,
    spaSuccessRate: roundRate(spaOkCount, spaEvalCount),
    tier1Rate: roundRate(tier1Count, navSampleCount),
    tier2Rate: roundRate(tier2Count, navSampleCount),
    fullReloadCount: reloadCount,
    fullReloadRate: roundRate(reloadCount, count),
    inDomSampleCount: inDomCount,
    inDomTier1HitRate: roundRate(inDomTier1Hits, inDomCount),
    bridgeSkipRate: roundRate(bridgeSkipped, count),
    p50SwitchMs: computePercentile(switchTimes, 50),
    p95SwitchMs: computePercentile(switchTimes, 95),
    p50IpcPrepMs: computePercentile(ipcTimes, 50),
    p50RouterMs: computePercentile(routerTimes, 50),
    p50HydrationMs: computePercentile(hydrationTimes, 50),
    methodCounts,
    failureReasons
  };
}

export function summarizeSmoothTelemetry(samples, currentVersion = "", config = null) {
  const cfg = config ? normalizeSmoothLoopConfig(config) : SMOOTH_LOOP_DEFAULTS;
  const targetP50Ms = cfg.stopTargetP50Ms || SMOOTH_LOOP_DEFAULTS.targetP50SwitchMs;
  const targetP95Ms = Math.max(SMOOTH_LOOP_DEFAULTS.targetP95SwitchMs, Math.round(targetP50Ms * 2.6));
  const cleanList = Array.isArray(samples)
    ? samples.map((s) => sanitizeTransitionSample(s, currentVersion))
    : [];
  const humanAll = cleanList.filter((s) => s.source === "human");
  const patrolAll = cleanList.filter((s) => s.source === "patrol");
  const curHuman = currentVersion
    ? humanAll.filter((s) => s.version === currentVersion)
    : humanAll;
  const prevHuman = currentVersion
    ? humanAll.filter((s) => s.version && s.version !== currentVersion)
    : [];

  const currentMetrics = computeGroupMetrics(curHuman);
  const patrolMetrics = computeGroupMetrics(
    currentVersion ? patrolAll.filter((s) => s.version === currentVersion) : patrolAll
  );

  // Collect observed DOM schemas & latest router capabilities
  const schemaFreq = new Map();
  const surfaceSet = new Set();
  let latestRouterCaps = sanitizeRouterCaps({});
  for (const s of (curHuman.length > 0 ? curHuman : cleanList)) {
    if (s.domSchema) schemaFreq.set(s.domSchema, (schemaFreq.get(s.domSchema) || 0) + 1);
    if (s.matchedSchema) schemaFreq.set(s.matchedSchema, (schemaFreq.get(s.matchedSchema) || 0) + 1);
    if (s.surface) surfaceSet.add(s.surface);
    if (s.routerCaps) latestRouterCaps = s.routerCaps;
  }
  const observedSchemas = Array.from(schemaFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([schema]) => schema);

  const prevPatrol = currentVersion
    ? patrolAll.filter((s) => s.version && s.version !== currentVersion)
    : [];

  // Previous version comparison (human preferred; falls back to patrol baseline when prior version had patrol-only runs)
  let prevComparison = null;
  if (prevHuman.length > 0) {
    const lastPrevVer = prevHuman[prevHuman.length - 1].version;
    const prevVerItems = prevHuman.filter((s) => s.version === lastPrevVer);
    const prevMetrics = computeGroupMetrics(prevVerItems);
    prevComparison = {
      prevVersion: lastPrevVer,
      prevSource: "human",
      prevSampleCount: prevMetrics.sampleCount,
      prevP50SwitchMs: prevMetrics.p50SwitchMs,
      prevFullReloadRate: prevMetrics.fullReloadRate,
      prevTier1Rate: prevMetrics.tier1Rate,
      deltaP50Ms: (currentMetrics.p50SwitchMs !== null && prevMetrics.p50SwitchMs !== null)
        ? currentMetrics.p50SwitchMs - prevMetrics.p50SwitchMs
        : null
    };
  } else if (prevPatrol.length > 0) {
    const lastPrevVer = prevPatrol[prevPatrol.length - 1].version;
    const prevVerItems = prevPatrol.filter((s) => s.version === lastPrevVer);
    const prevMetrics = computeGroupMetrics(prevVerItems);
    const refCurP50 = currentMetrics.p50SwitchMs ?? patrolMetrics.p50SwitchMs;
    prevComparison = {
      prevVersion: lastPrevVer,
      prevSource: "patrol",
      prevSampleCount: prevMetrics.sampleCount,
      prevP50SwitchMs: prevMetrics.p50SwitchMs,
      prevFullReloadRate: prevMetrics.fullReloadRate,
      prevTier1Rate: prevMetrics.tier1Rate,
      deltaP50Ms: (refCurP50 !== null && prevMetrics.p50SwitchMs !== null)
        ? refCurP50 - prevMetrics.p50SwitchMs
        : null
    };
  }

  // Evaluate improvement triggers once >= 3 samples exist on current version
  // v4.19.8: 裏稼働のみ（人間クリック 0〜2 件）でも patrol サンプルが 3 件以上あればバックグラウンド自律評価を許可
  const patrolFallbackEvaluated = currentMetrics.sampleCount < 3 && patrolMetrics.sampleCount >= 3;
  const evalMetrics = patrolFallbackEvaluated ? patrolMetrics : currentMetrics;
  const triggers = [];
  if (evalMetrics.sampleCount >= 3) {
    if (evalMetrics.fullReloadCount > 0) {
      triggers.push("full_reload_detected");
    }
    if (
      evalMetrics.inDomSampleCount >= 2 &&
      evalMetrics.inDomTier1HitRate !== null &&
      evalMetrics.inDomTier1HitRate < SMOOTH_LOOP_DEFAULTS.targetTier1Rate
    ) {
      triggers.push("in_dom_tier1_miss");
    } else if (
      evalMetrics.navSampleCount >= 2 &&
      evalMetrics.tier1Rate !== null &&
      evalMetrics.tier1Rate < SMOOTH_LOOP_DEFAULTS.targetTier1Rate &&
      (evalMetrics.p50SwitchMs ?? 0) > 90
    ) {
      triggers.push("off_dom_router_fallback");
    }
    // v4.19.13/v4.19.16/v4.20.1: Background-throttled patrol-only evaluation uses a 2x (min 220ms) P50 budget; foreground human keeps strict targetP50Ms (+15ms when <10 samples)
    const baseP50Limit = patrolFallbackEvaluated ? Math.max(targetP50Ms * 2, 220) : targetP50Ms;
    const effectiveP50Limit = evalMetrics.sampleCount >= 10 ? baseP50Limit : (baseP50Limit + 15);
    const effectiveP95Limit = evalMetrics.sampleCount >= 10 ? targetP95Ms : (targetP95Ms * 2);
    if (
      (evalMetrics.p50SwitchMs !== null && evalMetrics.p50SwitchMs > effectiveP50Limit) ||
      (evalMetrics.p95SwitchMs !== null && evalMetrics.p95SwitchMs > effectiveP95Limit)
    ) {
      triggers.push("switch_latency_high");
    }
  }

  const primarySchema = observedSchemas[0] || "unknown";
  const issueFingerprint = triggers.length > 0
    ? `${currentVersion || "0.0.0"}:${triggers.join("+")}:${primarySchema}`
    : "";

  return {
    version: currentVersion || "0.0.0",
    totalStoredSamples: cleanList.length,
    ...currentMetrics,
    patrolSampleCount: patrolMetrics.sampleCount,
    patrolSpaSuccessRate: patrolMetrics.spaSuccessRate,
    patrolFullReloadCount: patrolMetrics.fullReloadCount,
    patrolP50SwitchMs: patrolMetrics.p50SwitchMs,
    patrolP95SwitchMs: patrolMetrics.p95SwitchMs,
    patrolTier1Rate: patrolMetrics.tier1Rate,
    patrolMethodCounts: patrolMetrics.methodCounts,
    patrolFailureReasons: patrolMetrics.failureReasons,
    patrolFallbackEvaluated,
    observedSchemas,
    observedSurfaces: Array.from(surfaceSet),
    latestRouterCaps,
    prevComparison,
    triggers,
    needsImprovement: triggers.length > 0,
    issueFingerprint
  };
}

export function evaluateGuardedAutoGate({
  config,
  summary,
  runtimeState = {},
  activeStreamingOnTarget = false,
  now = Date.now()
} = {}) {
  const cfg = normalizeSmoothLoopConfig(config);
  if (cfg.mode !== "auto") {
    return { allowed: false, reason: "mode-not-auto" };
  }
  if (!cfg.targetConvId) {
    return { allowed: false, reason: "missing-target-task" };
  }
  if (!summary || !summary.needsImprovement || !summary.issueFingerprint) {
    return { allowed: false, reason: "healthy-no-trigger" };
  }
  const effectiveSamples = summary.patrolFallbackEvaluated
    ? Math.max(summary.sampleCount || 0, summary.patrolSampleCount || 0)
    : (summary.sampleCount || 0);
  if (effectiveSamples < cfg.minSamplesForAuto) {
    return { allowed: false, reason: "insufficient-samples" };
  }
  if (activeStreamingOnTarget) {
    return { allowed: false, reason: "target-task-busy" };
  }
  const dispatched = Array.isArray(runtimeState.dispatchedFingerprints)
    ? runtimeState.dispatchedFingerprints
    : [];
  if (dispatched.includes(summary.issueFingerprint)) {
    return { allowed: false, reason: "fingerprint-already-dispatched" };
  }
  const todayKey = getLocalDayKey(now);
  const dailyCount = runtimeState.dailyAutoDispatchDate === todayKey
    ? (Number(runtimeState.dailyAutoDispatchCount) || 0)
    : 0;
  if (dailyCount >= cfg.maxCyclesPerDay) {
    return { allowed: false, reason: "daily-cap-reached" };
  }
  const sessionCount = Number(runtimeState.sessionAutoDispatchCount) || 0;
  if (sessionCount >= cfg.maxSessionAutoDispatches) {
    return { allowed: false, reason: "session-cap-reached" };
  }
  const lastAutoAt = Number(runtimeState.lastAutoDispatchAt) || 0;
  if (lastAutoAt > 0 && (now - lastAutoAt) < cfg.cooldownMs) {
    return {
      allowed: false,
      reason: "cooldown-active",
      retryAfterMs: cfg.cooldownMs - (now - lastAutoAt)
    };
  }
  return {
    allowed: true,
    reason: "ready",
    issueFingerprint: summary.issueFingerprint
  };
}

export function buildSmoothLoopReportPrompt(summary, config = {}) {
  const cfg = normalizeSmoothLoopConfig(config);
  const s = summary && typeof summary === "object" ? summary : summarizeSmoothTelemetry([], "");
  const reportPayload = {
    schema: "GG-SMOOTH-REPORT/v1",
    generatedAt: new Date().toISOString(),
    version: s.version,
    loopMode: cfg.mode,
    loopControl: {
      autoSendEnabled: cfg.autoSendEnabled,
      preferredModel: cfg.preferredModel || "current",
      intervalMinutes: cfg.intervalMinutes,
      autoResumeAfterReload: cfg.autoResumeAfterReload,
      stopTargetP50Ms: cfg.stopTargetP50Ms,
      maxCyclesPerDay: cfg.maxCyclesPerDay
    },
    samples: {
      humanCount: s.sampleCount,
      inPageNavCount: s.navSampleCount,
      patrolCount: s.patrolSampleCount,
      inSidebarDomCount: s.inDomSampleCount
    },
    rates: {
      spaSuccessRate: s.spaSuccessRate,
      tier1DirectRate: s.tier1Rate,
      tier2HistoryPopstateRate: s.tier2Rate,
      fullReloadRate: s.fullReloadRate,
      inDomTier1HitRate: s.inDomTier1HitRate,
      bridgeSkipFastPathRate: s.bridgeSkipRate,
      patrolSpaSuccessRate: s.patrolSpaSuccessRate
    },
    latencyMs: {
      p50TotalSwitch: s.p50SwitchMs,
      p95TotalSwitch: s.p95SwitchMs,
      p50IpcPrep: s.p50IpcPrepMs,
      p50RouterSwitch: s.p50RouterMs,
      p50Hydration: s.p50HydrationMs
    },
    methods: s.methodCounts || {},
    patrolMetrics: {
      fullReloadCount: s.patrolFullReloadCount ?? 0,
      p50TotalSwitch: s.patrolP50SwitchMs ?? null,
      p95TotalSwitch: s.patrolP95SwitchMs ?? null,
      tier1DirectRate: s.patrolTier1Rate ?? null,
      methods: s.patrolMethodCounts || {},
      failureReasons: s.patrolFailureReasons || {}
    },
    liveStructure: {
      surfaces: s.observedSurfaces || [],
      sidebarDomSchemas: s.observedSchemas || [],
      routerCapabilities: s.latestRouterCaps || {}
    },
    prevVersionComparison: s.prevComparison || null,
    detectedTriggers: s.triggers || [],
    issueFingerprint: s.issueFingerprint || "manual-diagnostic"
  };

  const displayP50 = s.patrolFallbackEvaluated ? s.patrolP50SwitchMs : s.p50SwitchMs;
  const displayReloads = s.patrolFallbackEvaluated ? (s.patrolFullReloadCount ?? 0) : s.fullReloadCount;
  const displayScope = s.patrolFallbackEvaluated ? "パトロール計測: " : "";
  const statusLine = s.needsImprovement
    ? `検知トリガー: ${s.triggers.join(", ")}（${displayScope}P50=${displayP50 ?? "--"}ms / フルリロード=${displayReloads}回）`
    : `計測サマリー共有（サンプル=${s.sampleCount}件 / P50=${s.p50SwitchMs ?? "--"}ms / SPA成功率=${s.spaSuccessRate !== null ? Math.round(s.spaSuccessRate * 100) + "%" : "--"}）`;

  return [
    `[GG-SMOOTH-REPORT v1] Gemini Gravity v${s.version} 実機遷移モニタからの自己改善レポートです。`,
    statusLine,
    "以下の実測テレメトリとライブDOM/ルーター構造を解析し、オフィシャルサイドバー同等の滑らかなSPA遷移に近づける次の改善パッチを設計・実装してください（manifest.json の権限追加は行わず、単体テスト全通過後に GitHub PR 更新/push と Google Drive dist/main 同期を実行してください）。",
    "```json",
    JSON.stringify(reportPayload, null, 2),
    "```"
  ].join("\n");
}
