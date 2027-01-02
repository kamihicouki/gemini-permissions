/**
 * Patrol rate-limiting, triangular jitter, adaptive empty-visit backoff,
 * and defensive HTTP 429 / redirect-block circuit-breaker helpers.
 */

export const PATROL_BASE_TIMINGS = Object.freeze({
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

export const PATROL_BUDGET_LIMITS = Object.freeze({
  window1mMs: 60_000,
  window10mMs: 10 * 60_000,
  normalMax1m: 4,
  normalMax10m: 40,
  urgentMax1m: 6,
  urgentMax10m: 60,
  urgentOverBudgetSpacingMs: 10_000
});

/**
 * Samples a centered triangular multiplier around 1.0 within [1 - spread, 1 + spread].
 */
export function rollTriangularFactor(spread = 0.28, rng = Math.random) {
  const clampedSpread = Math.min(0.6, Math.max(0, Number(spread) || 0));
  if (clampedSpread === 0) return 1;
  const u1 = Math.min(1, Math.max(0, Number(rng()) || 0));
  const u2 = Math.min(1, Math.max(0, Number(rng()) || 0));
  const tri = (u1 + u2) / 2; // [0, 1], mean 0.5
  return 1 + (tri - 0.5) * 2 * clampedSpread;
}

/**
 * Applies centered triangular jitter to a delay in milliseconds.
 */
export function applyTriangularJitter(baseMs, spread = 0.28, rng = Math.random) {
  const base = Math.max(0, Number(baseMs) || 0);
  const factor = rollTriangularFactor(spread, rng);
  return Math.max(80, Math.round(base * factor));
}

/**
 * Exponential/stepwise multiplier for conversations repeatedly visited with no new approvals or attention signals.
 */
export function computeAdaptiveBackoffMultiplier(emptyVisits = 0) {
  const count = Math.max(0, Math.floor(Number(emptyVisits) || 0));
  if (count <= 1) return 1;
  if (count === 2) return 1.6;
  if (count === 3) return 2.5;
  return 4.0;
}

/**
 * Computes the required elapsed cooldown before revisiting a conversation in patrol mode.
 */
export function computeRequiredPatrolCooldownMs({
  tier,
  emptyVisits = 0,
  slowStartActive = false,
  jitterFactor = 1
}) {
  const safeJitter = Math.min(1.6, Math.max(0.5, Number(jitterFactor) || 1));
  const slowMult = slowStartActive ? PATROL_BASE_TIMINGS.slowStartMultiplier : 1;

  if (tier <= 0) {
    return 0;
  }
  if (tier === 1) {
    // Keep attention responsive; apply jitter + optional post-recovery slow-start
    return Math.round(PATROL_BASE_TIMINGS.attentionCooldownMs * slowMult * safeJitter);
  }
  if (tier === 3) {
    return Math.round(PATROL_BASE_TIMINGS.manualSweepCooldownMs * safeJitter);
  }

  const adaptiveMult = computeAdaptiveBackoffMultiplier(emptyVisits);
  if (tier === 2) {
    const scaled = Math.min(
      PATROL_BASE_TIMINGS.maxHotAdaptiveCooldownMs,
      PATROL_BASE_TIMINGS.hotCooldownMs * adaptiveMult
    );
    return Math.round(scaled * slowMult * safeJitter);
  }

  const sweepScaled = Math.min(
    PATROL_BASE_TIMINGS.maxSweepAdaptiveCooldownMs,
    PATROL_BASE_TIMINGS.sweepCooldownMs * adaptiveMult
  );
  return Math.round(sweepScaled * slowMult * safeJitter);
}

/**
 * Prunes patrol transition entries older than the 10-minute sliding window.
 */
export function prunePatrolRateHistory(history, now = Date.now()) {
  if (!Array.isArray(history)) return [];
  const cutoff = now - PATROL_BUDGET_LIMITS.window10mMs;
  return history.filter(
    (item) => item && Number.isFinite(item.at) && item.at > cutoff && Number.isFinite(item.cost) && item.cost > 0
  );
}

/**
 * Evaluates whether a patrol transition of `cost` (0.5 = lightweight same-origin SPA click,
 * 1 = standard transition, 2 = full tabs.update) is permitted within the 1-minute and
 * 10-minute sliding-window budgets.
 */
export function evaluatePatrolRateBudget(history, { now = Date.now(), tier = 2, cost = 1 } = {}) {
  const clean = prunePatrolRateHistory(history, now);
  const reqCost = Math.max(0.5, Number(cost) || 1);
  const isUrgent = tier <= 1;

  const entries1m = clean.filter((e) => now - e.at < PATROL_BUDGET_LIMITS.window1mMs);
  const cost1m = entries1m.reduce((sum, e) => sum + e.cost, 0);
  const cost10m = clean.reduce((sum, e) => sum + e.cost, 0);
  const lastAt = clean.length > 0 ? clean[clean.length - 1].at : 0;

  const max1m = isUrgent ? PATROL_BUDGET_LIMITS.urgentMax1m : PATROL_BUDGET_LIMITS.normalMax1m;
  const max10m = isUrgent ? PATROL_BUDGET_LIMITS.urgentMax10m : PATROL_BUDGET_LIMITS.normalMax10m;

  // Urgent transitions above the normal 1-minute budget must be spaced at least 10s apart
  if (isUrgent && cost1m >= PATROL_BUDGET_LIMITS.normalMax1m && lastAt > 0) {
    const sinceLast = now - lastAt;
    if (sinceLast < PATROL_BUDGET_LIMITS.urgentOverBudgetSpacingMs) {
      return {
        allowed: false,
        reason: "urgent-spacing",
        retryAfterMs: Math.max(1_000, PATROL_BUDGET_LIMITS.urgentOverBudgetSpacingMs - sinceLast + 250),
        cost1m,
        cost10m
      };
    }
  }

  if (cost1m + reqCost > max1m) {
    let freed = 0;
    let releaseAt = now + PATROL_BUDGET_LIMITS.window1mMs;
    const needed = cost1m + reqCost - max1m;
    for (const entry of entries1m) {
      freed += entry.cost;
      if (freed >= needed) {
        releaseAt = entry.at + PATROL_BUDGET_LIMITS.window1mMs;
        break;
      }
    }
    return {
      allowed: false,
      reason: "budget-1m",
      retryAfterMs: Math.min(60_000, Math.max(1_500, releaseAt - now + 250)),
      cost1m,
      cost10m
    };
  }

  if (cost10m + reqCost > max10m) {
    let freed = 0;
    let releaseAt = now + 30_000;
    const needed = cost10m + reqCost - max10m;
    for (const entry of clean) {
      freed += entry.cost;
      if (freed >= needed) {
        releaseAt = entry.at + PATROL_BUDGET_LIMITS.window10mMs;
        break;
      }
    }
    return {
      allowed: false,
      reason: "budget-10m",
      retryAfterMs: Math.min(120_000, Math.max(5_000, releaseAt - now + 250)),
      cost1m,
      cost10m
    };
  }

  return {
    allowed: true,
    reason: "ok",
    retryAfterMs: 0,
    cost1m,
    cost10m
  };
}

/**
 * Records a completed patrol navigation cost into the sliding window history.
 */
export function recordPatrolRateConsumption(history, { now = Date.now(), cost = 1 } = {}) {
  const clean = prunePatrolRateHistory(history, now);
  clean.push({ at: now, cost: Math.max(0.5, Number(cost) || 1) });
  return clean;
}

/**
 * Resolves a safe Gemini app probe URL matching the account slot (/u/N/app or /app).
 */
export function resolveGeminiProbeUrl(rawUrl) {
  if (typeof rawUrl === "string" && rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.origin === "https://gemini.google.com") {
        const match = u.pathname.match(/^\/u\/(\d+)\//);
        if (match) return `https://gemini.google.com/u/${match[1]}/app`;
      }
    } catch {}
  }
  return "https://gemini.google.com/app";
}

/**
 * Classifies the outcome of a read-only probe fetch against gemini.google.com/app.
 */
export function classifyGeminiProbeOutcome({
  ok = false,
  status = 0,
  url = "",
  error = false,
  online = true
} = {}) {
  if (status === 429) {
    return { blocked: true, healthy: false, reason: "http-429" };
  }
  if (typeof url === "string" && /\/sorry\//i.test(url)) {
    return { blocked: true, healthy: false, reason: "sorry-redirect" };
  }
  if (error) {
    // When navigator.onLine is true, a fetch rejection on gemini.google.com/app inside an extension
    // with host_permissions for gemini.google.com indicates a cross-origin redirect blocked by CORS
    // (such as 302 -> www.google.com/sorry/index).
    if (online !== false) {
      return { blocked: true, healthy: false, reason: "cross-origin-redirect" };
    }
    return { blocked: false, healthy: false, reason: "offline" };
  }
  if (ok && status >= 200 && status < 300) {
    if (!url || url.startsWith("https://gemini.google.com/")) {
      return { blocked: false, healthy: true, reason: "ok" };
    }
  }
  return { blocked: false, healthy: false, reason: "indeterminate" };
}
