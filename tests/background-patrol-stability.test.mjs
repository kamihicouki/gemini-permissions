import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  PATROL_BASE_TIMINGS,
  PATROL_BUDGET_LIMITS,
  evaluatePatrolRateBudget,
  recordPatrolRateConsumption,
  classifyGeminiProbeOutcome
} from "../storage/patrol-throttle-utils.mjs";

const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
const idbStore = fs.readFileSync(new URL("../storage/idb-store.mjs", import.meta.url), "utf8");

test("PR-2: chrome.tabs.onUpdated fetches config after ensuring hydration and uses deliverAutoApprovalToTab", () => {
  const onUpdatedStart = bg.indexOf("chrome.tabs.onUpdated.addListener(");
  assert.ok(onUpdatedStart > 0, "tabs.onUpdated listener must exist");
  const block = bg.slice(onUpdatedStart, onUpdatedStart + 4500);

  const taskGuardIdx = block.indexOf("if (!isGeminiTaskUrl(tabUrl)) return;");
  const hydrateIdx = block.indexOf("await ensurePatrolRuntimeHydrated();", taskGuardIdx);
  const configIdx = block.indexOf("const config = await getFastAutoApprovalConfig();", taskGuardIdx);
  assert.ok(taskGuardIdx > 0, "isGeminiTaskUrl guard must exist");
  assert.ok(hydrateIdx > taskGuardIdx, "must hydrate patrolRuntime after task URL guard");
  assert.ok(configIdx > hydrateIdx, "must load config before referencing config.targets");
  assert.match(
    block,
    /config\.targets\.some\(\(t\) => t\.id === cid && \(t\.mode === "turbo" \|\| t\.watching === true\)\)/,
    "isWatched must include mode === 'turbo' || watching === true"
  );
  assert.match(
    block,
    /const delivered = await deliverAutoApprovalToTab\(tab, config, "config"\);/,
    "completion delivery must go through deliverAutoApprovalToTab (includes isPatrolWorker + retry)"
  );
  assert.match(block, /if \(!delivered\)/, "must fallback to cooldown-gated reload when delivery fails");
});

test("PR-2: patrolRuntime guards against unhydrated overwrites, exposes isPatrolWorker in get-config, and persists reload handoff", () => {
  assert.match(
    bg,
    /if \(!patrolRuntime\.hydrated\)\s*\{\s*await ensurePatrolRuntimeHydrated\(\);\s*\}/,
    "schedulePersistPatrolRuntime must hydrate before writing session state"
  );
  assert.match(
    bg,
    /if \(message\.type === "get-config"\)\s*\{[\s\S]*?await ensurePatrolRuntimeHydrated\(\);[\s\S]*?isPatrolWorker:\s*senderTabId !== null && senderTabId === patrolRuntime\.patrolTabId/,
    "get-config must return isPatrolWorker flag"
  );
  assert.match(bg, /const reloadHandoffStorageKey = "geminiReloadHandoffV1";/);
  assert.match(bg, /const RELOAD_HANDOFF_TTL_MS = 120_000;/);
  assert.match(bg, /await saveReloadHandoffSnapshot\(\)\.catch\(\(\) => \{\}\);/);
  assert.match(bg, /await restoreReloadHandoffIfPresent\(\);/);
  assert.match(bg, /liveTabIds\.has\(saved\.patrolTabId\)/, "handoff restore must validate patrolTabId against live tabs");

  // 主要エントリポイントでのハイドレート保証
  assert.match(bg, /async function runWatchHeartbeat\(\)\s*\{\s*await ensurePatrolRuntimeHydrated\(\);/);
  assert.match(bg, /async function recoverTurboAfterLifecycle\([^)]*\)\s*\{\s*await ensurePatrolRuntimeHydrated\(\);/);
  assert.match(bg, /chrome\.tabs\.onRemoved\.addListener\(\(id\) => \{[\s\S]*?await ensurePatrolRuntimeHydrated\(\);/);
  assert.match(bg, /chrome\.tabs\.onActivated\.addListener\(\(activeInfo\) => \{[\s\S]*?await ensurePatrolRuntimeHydrated\(\);/);
  assert.match(bg, /if \(message\.type === "sidebar-conversations"\)\s*\{\s*await ensurePatrolRuntimeHydrated\(\);/);
});

test("PR-2: runPatrolTick eliminates router-unresponsive livelock, caps streaming wait, preserves nextTickDueAt, and avoids emptyVisits inflation during running/streaming", () => {
  assert.match(
    bg,
    /canLeaveRes\?\.streaming &&[\s\S]*?smoothLoopConfig\.targetConvId &&[\s\S]*?currentCid === smoothLoopConfig\.targetConvId &&[\s\S]*?chosen\.tier > 1 &&[\s\S]*?sinceNav < 20_000/,
    "smoothLoopConfig streaming wait must be capped at 20s and bypassed for tier <= 1"
  );
  assert.match(
    bg,
    /if \(spaRes\?\.reason === "router-unresponsive" && chosen\.tier > 1\)\s*\{[\s\S]*?spaFailuresByConv\[nextTarget\.id\][\s\S]*?if \(spaFails < 2\)/,
    "router-unresponsive must retry once then fall back to tabs.update"
  );
  assert.match(
    bg,
    /patrolRuntime\.nextTickDueAt > now &&\s*targetDueAt >= patrolRuntime\.nextTickDueAt/,
    "schedulePatrolTick must not overwrite an earlier scheduled tick with a later delay"
  );
  assert.match(
    bg,
    /function recordPatrolVisitOutcome\(cid, cost = 1, now = Date\.now\(\), \{ preserveBackoff = false \} = \{\}\)/,
    "recordPatrolVisitOutcome must support preserveBackoff"
  );
  assert.match(
    bg,
    /const isLiveStreaming = patrolRuntime\.liveStatusByConv\?\.\[cid\] === "streaming";\s*if \(!preserveBackoff && !isLiveStreaming\)/,
    "must not increment emptyVisitsByConv while running or live streaming"
  );
  assert.match(
    bg,
    /const scheduleNextPatrolAfterVisit = \(visitedAt = now\) => \{[\s\S]*?if \(!config\.patrolAutoHibernate \|\| chosen\.tier <= 2\)/,
    "single-candidate patrol must keep scheduling next cooldown tick"
  );
});

test("PR-2: patrol rate budget supports lightweight SPA cost 0.5 for 10-50 task sweeps without starving budget-10m", () => {
  assert.equal(PATROL_BUDGET_LIMITS.normalMax1m, 4);
  assert.ok(PATROL_BUDGET_LIMITS.normalMax10m >= 40, "10m normal budget should accommodate larger sweeps");

  const t0 = 5_000_000;
  let history = [];
  // 50 tasks visited sequentially over 9 minutes (spaced ~10.8s apart) at SPA cost 0.5
  for (let i = 0; i < 50; i += 1) {
    const now = t0 + i * 10_800;
    const check = evaluatePatrolRateBudget(history, { now, tier: 4, cost: 0.5 });
    assert.equal(check.allowed, true, `SPA visit #${i + 1} must not starve under budget-10m (${check.reason})`);
    history = recordPatrolRateConsumption(history, { now, cost: 0.5 });
  }
  const finalSnap = evaluatePatrolRateBudget(history, { now: t0 + 50 * 10_800, tier: 4, cost: 0.5 });
  assert.ok(finalSnap.cost10m <= PATROL_BUDGET_LIMITS.normalMax10m);
});

test("PR-2: circuit breaker tolerates single transient cross-origin-redirect, auto-probes on alarm, and keeps local heartbeat alive", () => {
  // Existing classifyGeminiProbeOutcome contract must remain intact
  assert.deepEqual(
    classifyGeminiProbeOutcome({ error: true, online: true }),
    { blocked: true, healthy: false, reason: "cross-origin-redirect" }
  );

  assert.match(bg, /consecutiveRedirectFailures/);
  assert.match(bg, /transientRedirect:\s*true/, "single cross-origin-redirect must be treated as transient before tripping");
  assert.match(bg, /const circuitBreakerProbeAlarm = "gemini-circuit-breaker-probe";/);
  assert.match(bg, /async function runCircuitBreakerAutoProbe\(\)/);
  assert.match(bg, /clearPatrolCircuitBreaker\("auto-probe-recovered"\)/);

  const hbStart = bg.indexOf("async function runWatchHeartbeat()");
  const hbBlock = bg.slice(hbStart, hbStart + 900);
  assert.match(hbBlock, /if \(config\.masterPaused\) return;/);
  assert.doesNotMatch(hbBlock, /if \(config\.masterPaused \|\| patrolRuntime\.circuitBreaker\.blocked\) return;/);
  assert.match(hbBlock, /if \(patrolRuntime\.circuitBreaker\.blocked\)/);
});

test("PR-2: live status integration, /u/N/ prefix protection, no-op storage write suppression, reload gate hardening, and fallback schema parity", () => {
  // conversation-live-status & pending-detected & report-decision
  assert.match(bg, /"conversation-live-status"/);
  assert.match(bg, /async function applyConversationLiveStatus\(/);
  assert.match(bg, /broadcastRealtimeSync\("live_status_changed"/);
  assert.match(bg, /if \(message\.type === "pending-detected"\)[\s\S]*?applyConversationLiveStatus\(/);
  assert.match(bg, /decision\.outcome === "held" && conversationId[\s\S]*?applyConversationLiveStatus\(/);

  // preserveOrder vs partialScan separation
  assert.match(bg, /const partialScan = options\.partialScan === true \|\| fromRpc;/);
  assert.match(bg, /const exhaustiveScan = options\.exhaustiveScan === true && !partialScan && !preserveOrder;/);

  // /u/N/ multi-account URL prefix protection
  assert.match(bg, /function extractAccountPrefix\(/);
  assert.match(bg, /function preserveAccountPrefixUrl\(/);
  assert.match(bg, /handleObservedRpcResponse\(message\.text, message\.observedAt, sender\.tab\?\.url \|\| message\.url \|\| ""\)/);
  assert.match(bg, /const nextUrl = preserveAccountPrefixUrl\(item\.url, prev\?\.url, id\);/);

  // active-url-changed evaluates project defaults immediately
  assert.match(
    bg,
    /if \(message\.type === "active-url-changed"\)[\s\S]*?syncProjectDefaultModesInStorage\(\{ notifyEnvironment: false \}\)[\s\S]*?deliverAutoApprovalToTab\(sender\.tab, cfg, "config"\)/
  );

  // No-op storage.local.set suppression
  const panelStart = bg.indexOf("async function autoApprovalPanelState(");
  const panelEnd = bg.indexOf("chrome.runtime.onMessage.addListener(", panelStart);
  const panelBlock = bg.slice(panelStart, panelEnd);
  assert.doesNotMatch(panelBlock, /mutateAutoApprovalConfig/, "read-only autoApprovalPanelState must not write config back to storage.local");
  assert.match(bg, /if \(!isSamePending\)\s*\{\s*await chrome\.storage\.local\.set\(\{ pendingReload \}\);\s*\}/);
  assert.match(bg, /if \(!stateChanged\)\s*\{\s*return state;\s*\}/);

  // checkSafeAutoReloadGate hardening
  const gateStart = bg.indexOf("async function checkSafeAutoReloadGate()");
  const gateEnd = bg.indexOf("async function checkLocalBuild(", gateStart);
  const gateBlock = bg.slice(gateStart, gateEnd);
  assert.match(gateBlock, /await ensurePatrolRuntimeHydrated\(\);/);
  assert.match(gateBlock, /reason:\s*"priority-queue-active"/);
  assert.match(gateBlock, /reason:\s*"attention-pending"/);
  assert.match(gateBlock, /reason:\s*"probe-timeout"/);

  // Fallback schema parity at top of background.js
  assert.match(bg, /minDwellMs:\s*4_000/);
  assert.equal(PATROL_BASE_TIMINGS.minDwellMs, 4_000);
  assert.doesNotMatch(bg, /:\s*\(samples\) => \(\{ samples:/);
  assert.match(bg, /:\s*\(existingSamples\) => \(Array\.isArray\(existingSamples\) \? existingSamples : \[\]\);/);
  assert.doesNotMatch(bg, /eligible:\s*false,\s*reason:\s*"module-sync-pending"/);
  assert.match(bg, /allowed:\s*false,\s*reason:\s*"module-sync-pending"/);

  // storage/idb-store.mjs trims queue overflow even across frequent SW sleeps
  assert.match(idbStore, /seq % 50 === 0[\s\S]*?trimIngestQueueOverflow\(\)/);
});
