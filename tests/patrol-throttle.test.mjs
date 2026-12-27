import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import {
  PATROL_BASE_TIMINGS,
  rollTriangularFactor,
  applyTriangularJitter,
  computeAdaptiveBackoffMultiplier,
  computeRequiredPatrolCooldownMs,
  evaluatePatrolRateBudget,
  recordPatrolRateConsumption,
  resolveGeminiProbeUrl,
  classifyGeminiProbeOutcome
} from "../storage/patrol-throttle-utils.mjs";

test("v4.19.0: triangular jitter stays within configured spread and centers at 1.0", () => {
  assert.equal(rollTriangularFactor(0.28, () => 0.5), 1);
  assert.ok(Math.abs(rollTriangularFactor(0.25, () => 0) - 0.75) < 1e-9);
  assert.ok(Math.abs(rollTriangularFactor(0.25, () => 1) - 1.25) < 1e-9);

  const minSample = applyTriangularJitter(10_000, 0.3, () => 0);
  const midSample = applyTriangularJitter(10_000, 0.3, () => 0.5);
  const maxSample = applyTriangularJitter(10_000, 0.3, () => 1);
  assert.equal(minSample, 7_000);
  assert.equal(midSample, 10_000);
  assert.equal(maxSample, 13_000);
});

test("v4.19.0: adaptive empty-visit backoff scales hot/sweep cooldowns while keeping attention responsive", () => {
  assert.equal(computeAdaptiveBackoffMultiplier(0), 1);
  assert.equal(computeAdaptiveBackoffMultiplier(1), 1);
  assert.equal(computeAdaptiveBackoffMultiplier(2), 1.6);
  assert.equal(computeAdaptiveBackoffMultiplier(3), 2.5);
  assert.equal(computeAdaptiveBackoffMultiplier(6), 4.0);

  // Attention stays responsive regardless of emptyVisits, only scaling during post-block slow-start
  assert.equal(
    computeRequiredPatrolCooldownMs({ tier: 1, emptyVisits: 5, slowStartActive: false, jitterFactor: 1 }),
    PATROL_BASE_TIMINGS.attentionCooldownMs
  );
  assert.equal(
    computeRequiredPatrolCooldownMs({ tier: 1, emptyVisits: 5, slowStartActive: true, jitterFactor: 1 }),
    Math.round(PATROL_BASE_TIMINGS.attentionCooldownMs * PATROL_BASE_TIMINGS.slowStartMultiplier)
  );

  // Tier 2 (running/hot) backs off progressively up to 300s cap
  const baseHot = computeRequiredPatrolCooldownMs({ tier: 2, emptyVisits: 0, slowStartActive: false, jitterFactor: 1 });
  const hot2 = computeRequiredPatrolCooldownMs({ tier: 2, emptyVisits: 2, slowStartActive: false, jitterFactor: 1 });
  const hot4 = computeRequiredPatrolCooldownMs({ tier: 2, emptyVisits: 4, slowStartActive: false, jitterFactor: 1 });
  assert.equal(baseHot, 50_000);
  assert.equal(hot2, 80_000);
  assert.equal(hot4, 200_000);
});

test("v4.19.0: soft patrol transition rate budget enforces 1m and 10m caps with urgent reserve spacing", () => {
  const t0 = 1_000_000;
  let history = [];

  for (let i = 0; i < 4; i += 1) {
    const check = evaluatePatrolRateBudget(history, { now: t0 + i * 2_000, tier: 2, cost: 1 });
    assert.equal(check.allowed, true);
    history = recordPatrolRateConsumption(history, { now: t0 + i * 2_000, cost: 1 });
  }

  // 5th normal navigation within 1 minute is deferred
  const blockedNormal = evaluatePatrolRateBudget(history, { now: t0 + 9_000, tier: 2, cost: 1 });
  assert.equal(blockedNormal.allowed, false);
  assert.equal(blockedNormal.reason, "budget-1m");
  assert.ok(blockedNormal.retryAfterMs >= 50_000);

  // Urgent (tier 1) is temporarily spaced for 10s after the 4th transition, then permitted via urgent reserve
  const urgentTooSoon = evaluatePatrolRateBudget(history, { now: t0 + 9_000, tier: 1, cost: 1 });
  assert.equal(urgentTooSoon.allowed, false);
  assert.equal(urgentTooSoon.reason, "urgent-spacing");

  const urgentSpaced = evaluatePatrolRateBudget(history, { now: t0 + 17_000, tier: 1, cost: 1 });
  assert.equal(urgentSpaced.allowed, true);
});

test("v4.19.0: probe URL & probe outcome classification distinguish multi-login /u/N/app from 429 and /sorry/ redirects", () => {
  assert.equal(resolveGeminiProbeUrl("https://gemini.google.com/u/2/app/abc123"), "https://gemini.google.com/u/2/app");
  assert.equal(resolveGeminiProbeUrl("https://gemini.google.com/app/abc123"), "https://gemini.google.com/app");

  assert.deepEqual(
    classifyGeminiProbeOutcome({ ok: true, status: 200, url: "https://gemini.google.com/u/0/app" }),
    { blocked: false, healthy: true, reason: "ok" }
  );
  assert.deepEqual(
    classifyGeminiProbeOutcome({ ok: false, status: 429, url: "https://gemini.google.com/app" }),
    { blocked: true, healthy: false, reason: "http-429" }
  );
  assert.deepEqual(
    classifyGeminiProbeOutcome({ ok: false, status: 200, url: "https://www.google.com/sorry/index?continue=https://gemini.google.com/app" }),
    { blocked: true, healthy: false, reason: "sorry-redirect" }
  );
  assert.deepEqual(
    classifyGeminiProbeOutcome({ error: true, online: true }),
    { blocked: true, healthy: false, reason: "cross-origin-redirect" }
  );
  assert.deepEqual(
    classifyGeminiProbeOutcome({ error: true, online: false }),
    { blocked: false, healthy: false, reason: "offline" }
  );
});

test("v4.19.0: page-bridge.js emits rpc-anomaly on 429 and consecutive non-abort TypeErrors, and resets on healthy wrb.fr RPC", async () => {
  const bridgeCode = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");
  const posted = [];
  let nextFetchImpl = async () => ({ ok: true, status: 200, redirected: false, url: "https://gemini.google.com/_/BardChatUi/data/batchexecute", clone: () => ({ text: async () => "" }) });

  function Document() {}
  Document.prototype = {};

  const sandbox = {
    location: {
      origin: "https://gemini.google.com",
      href: "https://gemini.google.com/app/testconv",
      pathname: "/app/testconv"
    },
    navigator: { onLine: true, locks: null },
    document: {
      visibilityState: "visible",
      hidden: false,
      documentElement: {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {}
      },
      hasFocus: () => true,
      addEventListener: () => {},
      dispatchEvent: () => {},
      querySelectorAll: () => []
    },
    Document,
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    MouseEvent: class MouseEvent { constructor(t) { this.type = t; } },
    PopStateEvent: class PopStateEvent { constructor(t) { this.type = t; } },
    history: { pushState: () => {}, replaceState: () => {} },
    Event: class Event { constructor(t) { this.type = t; } },
    CustomEvent: class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    URL,
    WeakSet,
    WeakMap,
    Set,
    Map,
    Date,
    Math,
    Promise,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    fetch: (...args) => nextFetchImpl(...args),
    postMessage: (msg) => posted.push(msg),
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(bridgeCode, sandbox);

  const rpcUrl = "https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=MaZiqc";

  // 1) AbortError must be ignored (normal SPA cancel)
  nextFetchImpl = async () => {
    const e = new Error("The user aborted a request.");
    e.name = "AbortError";
    throw e;
  };
  await sandbox.window.fetch(rpcUrl).catch(() => {});
  await sandbox.window.fetch(rpcUrl).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(posted.filter((m) => m?.type === "rpc-anomaly").length, 0);

  // 2) Two consecutive TypeErrors (e.g. CORS redirect to /sorry/index) emit consecutive-network-error
  nextFetchImpl = async () => {
    throw new TypeError("Failed to fetch");
  };
  await sandbox.window.fetch(rpcUrl).catch(() => {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(posted.filter((m) => m?.type === "rpc-anomaly").length, 0);

  await sandbox.window.fetch(rpcUrl).catch(() => {});
  await new Promise((r) => setTimeout(r, 15));
  const netAnomalies = posted.filter((m) => m?.type === "rpc-anomaly");
  assert.equal(netAnomalies.length, 1);
  assert.equal(netAnomalies[0].kind, "consecutive-network-error");
  assert.equal(netAnomalies[0].count, 2);

  // 3) Healthy wrb.fr response resets failure counter and emits rpc-response
  const validPayload = ")]}'\n64\n[[\"wrb.fr\",\"MaZiqc\",\"[]\",null,null,null,\"generic\"]]\n";
  nextFetchImpl = async () => ({
    ok: true,
    status: 200,
    redirected: false,
    url: rpcUrl,
    clone: () => ({ text: async () => validPayload })
  });
  await sandbox.window.fetch(rpcUrl);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(posted.filter((m) => m?.type === "rpc-response").length, 1);
});

test("v4.19.0: circuit breaker UI banner & manual verification controls are wired without manifest permission escalation", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const content = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");
  const popup = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const buildScript = fs.readFileSync(new URL("../publish-build.mjs", import.meta.url), "utf8");

  assert.deepEqual(manifest.host_permissions, ["https://gemini.google.com/*"]);
  assert.ok(buildScript.includes('"storage/patrol-throttle-utils.mjs"'));
  assert.ok(content.includes('type: "rpc-anomaly"'));
  assert.ok(bg.includes("handleObservedRpcAnomaly"));
  assert.ok(bg.includes('message.type === "open-gemini-verify-tab"'));
  assert.ok(bg.includes('message.type === "resume-patrol-after-block"'));
  assert.ok(html.includes('id="patrol-block-banner"'));
  assert.ok(css.includes(".g-patrol-block-banner"));
  assert.ok(popup.includes('autoApprovalAction("open-gemini-verify-tab")'));
  assert.ok(popup.includes('autoApprovalAction("resume-patrol-after-block")'));
});

test("v4.19.1: page-bridge.js protects background visibility emulation from legacy data-gemini-permissions-active=false overwrite and filters .gg-msg-ts SPA noise", async () => {
  const bridgeCode = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");
  const attrs = new Map([
    ["data-gemini-gravity-active", "true"],
    ["data-gemini-permissions-active", "true"]
  ]);
  const docElObservers = [];
  const mainObservers = [];
  let currentPathname = "/app/conv_initial";
  let anchorsInDom = [];

  const docEl = {
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => {
      attrs.set(k, String(v));
      for (const obs of Array.from(docElObservers)) {
        obs.cb([{ type: "attributes", target: docEl, attributeName: k }]);
      }
    },
    removeAttribute: (k) => attrs.delete(k)
  };
  const mainNode = { tagName: "MAIN" };

  function Document() {}
  Document.prototype = {};
  Object.defineProperty(Document.prototype, "hidden", {
    configurable: true,
    enumerable: true,
    get() { return true; }
  });
  Object.defineProperty(Document.prototype, "visibilityState", {
    configurable: true,
    enumerable: true,
    get() { return "hidden"; }
  });
  Document.prototype.hasFocus = () => false;

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; }
    observe(target) {
      if (target === docEl) docElObservers.push(this);
      if (target === mainNode) mainObservers.push(this);
    }
    disconnect() {
      const i1 = docElObservers.indexOf(this);
      if (i1 >= 0) docElObservers.splice(i1, 1);
      const i2 = mainObservers.indexOf(this);
      if (i2 >= 0) mainObservers.splice(i2, 1);
    }
  }

  const documentInst = Object.create(Document.prototype);
  Object.assign(documentInst, {
    documentElement: docEl,
    head: { tagName: "HEAD" },
    body: mainNode,
    addEventListener: () => {},
    dispatchEvent: () => {},
    querySelector: (sel) => (sel.includes("main") ? mainNode : null),
    querySelectorAll: (sel) => (sel.includes("a[href*='/app/']") ? anchorsInDom : [])
  });

  const sandbox = {
    location: {
      origin: "https://gemini.google.com",
      get pathname() { return currentPathname; },
      get href() { return "https://gemini.google.com" + currentPathname; }
    },
    history: {
      state: {},
      pushState(_s, _u, p) { currentPathname = p; },
      replaceState(_s, _u, p) { currentPathname = p.startsWith("http") ? new URL(p).pathname : p; }
    },
    navigator: { onLine: true, locks: null },
    document: documentInst,
    Document,
    MutationObserver: FakeMutationObserver,
    MouseEvent: class MouseEvent { constructor(t) { this.type = t; } },
    PopStateEvent: class PopStateEvent { constructor(t) { this.type = t; } },
    Event: class Event { constructor(t) { this.type = t; } },
    FocusEvent: class FocusEvent { constructor(t) { this.type = t; } },
    CustomEvent: class CustomEvent { constructor(t) { this.type = t; } },
    URL,
    WeakSet,
    WeakMap,
    Set,
    Map,
    Date,
    Math,
    Number,
    Array,
    Promise,
    performance: { now: () => Date.now() },
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    queueMicrotask,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    postMessage: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(bridgeCode, sandbox);

  // 1) Simulate legacy Gemini Permissions extension overwriting data-gemini-permissions-active="false"
  docEl.setAttribute("data-gemini-permissions-active", "false");
  assert.equal(sandbox.__geminiPermissionsPageBridge.isEmulationActive(), true);
  assert.equal(documentInst.hidden, false);
  assert.equal(documentInst.visibilityState, "visible");
  assert.equal(documentInst.hasFocus(), true);
  assert.equal(docEl.getAttribute("data-gemini-permissions-active"), "true", "healed legacy attribute back to true");

  // 2) Patrol navigateSpa clicks live sidebar anchor first even when replaceHistory=true
  anchorsInDom = [{
    href: "https://gemini.google.com/app/patrol_live_anchor_01",
    getAttribute: () => "/app/patrol_live_anchor_01",
    dispatchEvent() {
      currentPathname = "/app/patrol_live_anchor_01";
      return true;
    }
  }];
  const navLive = await sandbox.__geminiPermissionsSpaNavBridge.navigateSpa({
    targetId: "patrol_live_anchor_01",
    replaceHistory: true,
    verifyTimeoutMs: 200
  });
  assert.equal(navLive.ok, true);
  assert.equal(navLive.method, "spa-link");

  // 3) Off-DOM Tier 2 ignores .gg-msg-ts timestamp noise and cleanly reports router-unresponsive when router didn't react
  anchorsInDom = [];
  const navNoisePromise = sandbox.__geminiPermissionsSpaNavBridge.navigateSpa({
    targetId: "patrol_unresponsive_02",
    replaceHistory: true,
    verifyTimeoutMs: 180
  });
  setTimeout(() => {
    for (const obs of Array.from(mainObservers)) {
      obs.cb([{
        type: "childList",
        target: mainNode,
        addedNodes: [{ className: "gg-msg-ts is-model", getAttribute: () => null }],
        removedNodes: []
      }]);
    }
  }, 20);
  const navNoise = await navNoisePromise;
  assert.equal(navNoise.ok, false);
  assert.equal(navNoise.reason, "router-unresponsive");
  assert.equal(currentPathname, "/app/patrol_live_anchor_01");
});

test("v4.19.1: background.js persists patrolRuntime to session storage, reschedules cooldown waits, and sweeps recent in-sidebar watched tasks", () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  assert.match(bg, /patrolRuntimeSessionKey\s*=\s*"gemini-patrol-runtime-v1"/);
  assert.match(bg, /async function ensurePatrolRuntimeHydrated\(/);
  assert.match(bg, /function schedulePersistPatrolRuntime\(/);
  assert.match(bg, /nearestCooldownWaitMs/);
  assert.match(bg, /recent-watched-sweep/);
});
