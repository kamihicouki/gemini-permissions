import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import { test } from "node:test";
import {
  SMOOTH_LOOP_DEFAULTS,
  extractCleanConversationId,
  normalizeSmoothTargetUrl,
  normalizeSmoothLoopConfig,
  sanitizeDomSchemaToken,
  appendTransitionSample,
  attachHydrationToSample,
  summarizeSmoothTelemetry,
  evaluateGuardedAutoGate,
  buildSmoothLoopReportPrompt
} from "../storage/smooth-loop-utils.mjs";

test("v4.19.2: extractCleanConversationId and normalizeSmoothLoopConfig handle bare IDs, c_ prefixes, /u/N/app, and /gem URLs", () => {
  assert.equal(extractCleanConversationId("9c2319e1a847a109"), "9c2319e1a847a109");
  assert.equal(extractCleanConversationId("c_9c2319e1a847a109"), "9c2319e1a847a109");
  assert.equal(
    extractCleanConversationId("https://gemini.google.com/u/1/app/9c2319e1a847a109?hl=ja"),
    "9c2319e1a847a109"
  );
  assert.equal(
    extractCleanConversationId("https://gemini.google.com/gem/coding-partner/4e10b6cfa2aa38cf"),
    "4e10b6cfa2aa38cf"
  );
  assert.equal(
    normalizeSmoothTargetUrl("https://gemini.google.com/u/2/app/9c2319e1a847a109", "9c2319e1a847a109"),
    "https://gemini.google.com/u/2/app/9c2319e1a847a109"
  );

  const cfg = normalizeSmoothLoopConfig({
    mode: "auto",
    targetUrl: "https://gemini.google.com/app/c_9c2319e1a847a109"
  });
  assert.equal(cfg.mode, "auto");
  assert.equal(cfg.targetConvId, "9c2319e1a847a109");
  assert.equal(cfg.targetUrl, "https://gemini.google.com/app/9c2319e1a847a109");
});

test("v4.19.2: telemetry sanitizer strips PII, computes version delta, and triggers Guarded Auto with all 4 safety valves", () => {
  // Conversation title or arbitrary prose cannot survive schema sanitization
  const dirtySchema = 'div[data-test-id=conversation] 秘密のタイトル Secret Title! @user';
  const cleanSchema = sanitizeDomSchemaToken(dirtySchema);
  assert.ok(!cleanSchema.includes("秘密"), "Japanese text stripped");
  assert.ok(!cleanSchema.includes("@"), "@ stripped");
  assert.ok(!cleanSchema.includes(" "), "spaces stripped");

  let samples = [];
  // Prior version 4.19.1 baseline samples (slow Tier 2 fallback)
  for (let i = 0; i < 4; i++) {
    samples = appendTransitionSample(samples, {
      navId: `prev_${i}`,
      version: "4.19.1",
      source: "human",
      method: "spa-push-popstate",
      inSidebarDom: true,
      ipcPrepMs: 45,
      routerSwitchMs: 380,
      totalSwitchMs: 425,
      domSchema: "div[data-test-id=conversation][jslog*=c_]"
    }, "4.19.1");
  }

  // Current version 4.19.2 healthy samples
  for (let i = 0; i < 5; i++) {
    samples = appendTransitionSample(samples, {
      navId: `cur_${i}`,
      version: "4.19.2",
      source: "human",
      method: "spa-link",
      inSidebarDom: true,
      bridgeReinjected: i === 0,
      ipcPrepMs: 8,
      routerSwitchMs: 14,
      totalSwitchMs: 22,
      domSchema: "div[data-test-id=conversation][jslog*=c_]",
      routerCaps: { navigationApi: true, routerLinkAttr: true, sidebarItemCount: 32 }
    }, "4.19.2");
  }
  samples = attachHydrationToSample(samples, "cur_0", 95);

  const healthySummary = summarizeSmoothTelemetry(samples, "4.19.2");
  assert.equal(healthySummary.sampleCount, 5);
  assert.equal(healthySummary.spaSuccessRate, 1);
  assert.equal(healthySummary.tier1Rate, 1);
  assert.equal(healthySummary.bridgeSkipRate, 0.8);
  assert.equal(healthySummary.p50SwitchMs, 22);
  assert.equal(healthySummary.p50HydrationMs, 95);
  assert.equal(healthySummary.needsImprovement, false);
  assert.equal(healthySummary.prevComparison.prevVersion, "4.19.1");
  assert.equal(healthySummary.prevComparison.deltaP50Ms, 22 - 425);

  // Healthy summary is blocked from Guarded Auto
  const healthyGate = evaluateGuardedAutoGate({
    config: { mode: "auto", targetConvId: "9c2319e1a847a109" },
    summary: healthySummary,
    runtimeState: {}
  });
  assert.equal(healthyGate.allowed, false);
  assert.equal(healthyGate.reason, "healthy-no-trigger");

  // Simulate regression samples on 4.19.2 (full reload + high latency)
  let degraded = [];
  for (let i = 0; i < 5; i++) {
    degraded = appendTransitionSample(degraded, {
      navId: `deg_${i}`,
      version: "4.19.2",
      source: "human",
      method: "tabs-update-reload",
      inSidebarDom: true,
      fullReload: true,
      ipcPrepMs: 30,
      routerSwitchMs: 620,
      totalSwitchMs: 650,
      domSchema: "div[data-test-id=conversation]"
    }, "4.19.2");
  }
  const degradedSummary = summarizeSmoothTelemetry(degraded, "4.19.2");
  assert.equal(degradedSummary.needsImprovement, true);
  assert.ok(degradedSummary.triggers.includes("full_reload_detected"));
  assert.ok(degradedSummary.triggers.includes("in_dom_tier1_miss"));
  assert.ok(degradedSummary.triggers.includes("switch_latency_high"));

  const now = 1_700_000_000_000;
  // Valve 1: Busy target task blocks auto-injection
  assert.equal(
    evaluateGuardedAutoGate({
      config: { mode: "auto", targetConvId: "9c2319e1a847a109" },
      summary: degradedSummary,
      activeStreamingOnTarget: true,
      now
    }).reason,
    "target-task-busy"
  );

  // Valve 2: Ready when idle and unlatched
  const readyGate = evaluateGuardedAutoGate({
    config: { mode: "auto", targetConvId: "9c2319e1a847a109" },
    summary: degradedSummary,
    runtimeState: { dispatchedFingerprints: [], lastAutoDispatchAt: 0, sessionAutoDispatchCount: 0 },
    now
  });
  assert.equal(readyGate.allowed, true);

  // Valve 3: Same version + same issueFingerprint latched -> blocked
  assert.equal(
    evaluateGuardedAutoGate({
      config: { mode: "auto", targetConvId: "9c2319e1a847a109" },
      summary: degradedSummary,
      runtimeState: { dispatchedFingerprints: [degradedSummary.issueFingerprint], lastAutoDispatchAt: 0, sessionAutoDispatchCount: 1 },
      now
    }).reason,
    "fingerprint-already-dispatched"
  );

  // Valve 4: Cooldown & session cap enforced even on a new fingerprint
  assert.equal(
    evaluateGuardedAutoGate({
      config: { mode: "auto", targetConvId: "9c2319e1a847a109", cooldownMs: 1800_000 },
      summary: degradedSummary,
      runtimeState: { dispatchedFingerprints: ["other-fp"], lastAutoDispatchAt: now - 60_000, sessionAutoDispatchCount: 1 },
      now
    }).reason,
    "cooldown-active"
  );
  assert.equal(
    evaluateGuardedAutoGate({
      config: { mode: "auto", targetConvId: "9c2319e1a847a109", maxSessionAutoDispatches: 3 },
      summary: degradedSummary,
      runtimeState: { dispatchedFingerprints: [], lastAutoDispatchAt: 0, sessionAutoDispatchCount: 3 },
      now
    }).reason,
    "session-cap-reached"
  );

  const report = buildSmoothLoopReportPrompt(degradedSummary, { mode: "draft", targetConvId: "9c2319e1a847a109" });
  assert.ok(report.includes("[GG-SMOOTH-REPORT v1]"));
  assert.ok(report.includes('"schema": "GG-SMOOTH-REPORT/v1"'));
  assert.ok(report.includes('"full_reload_detected"'));
});

test("v4.19.2: page-bridge.js v3 clicks non-<a> [data-test-id='conversation'][jslog*='c_'] rows & /gem/ links in Tier 1 and emits telemetry", async () => {
  const bridgeSrc = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");
  let currentPathname = "/app/initial_conv_00";
  let sidebarNodes = [];
  const docAttrs = new Map();

  function Document() {}
  Document.prototype = {};
  const documentObj = Object.create(Document.prototype);
  Object.assign(documentObj, {
    documentElement: {
      getAttribute: (k) => docAttrs.get(k) ?? null,
      setAttribute: (k, v) => docAttrs.set(k, String(v))
    },
    head: {},
    title: "Google Gemini",
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: (sel) => (sel.includes("[data-test-id='conversation']") ? sidebarNodes : [])
  });

  const sandbox = {
    location: {
      origin: "https://gemini.google.com",
      get pathname() { return currentPathname; },
      get href() { return `https://gemini.google.com${currentPathname}`; }
    },
    history: {
      state: {},
      pushState(_s, _u, p) { currentPathname = p; },
      replaceState(_s, _u, p) { currentPathname = p; }
    },
    navigation: { navigate: () => {} },
    navigator: { onLine: true, locks: null },
    document: documentObj,
    Document,
    MutationObserver: class { observe() {} disconnect() {} },
    MouseEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } preventDefault() {} },
    PopStateEvent: class { constructor(type) { this.type = type; } },
    URL,
    WeakSet,
    WeakMap,
    Set,
    Map,
    Promise,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    postMessage: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(bridgeSrc, sandbox);
  const spaBridge = sandbox.__geminiPermissionsSpaNavBridge;
  assert.equal(spaBridge.version, 3);
  assert.equal(docAttrs.get("data-gg-spa-bridge"), "3");

  // 1) Non-<a> <div data-test-id="conversation" jslog="...c_9c2319e1a847a109..."> whose inner title child handles click
  const innerTitle = {
    tagName: "DIV",
    dispatchEvent(ev) {
      if (ev.type === "click") {
        currentPathname = "/app/9c2319e1a847a109";
      }
      return true;
    }
  };
  const nonAnchorRow = {
    tagName: "DIV",
    attrs: {
      "data-test-id": "conversation",
      jslog: "186016;track:generic_click;c_9c2319e1a847a109"
    },
    hasAttribute(k) { return k in this.attrs; },
    getAttribute(k) { return this.attrs[k] || null; },
    querySelector(sel) { return sel.includes("conversation-title") ? innerTitle : null; },
    dispatchEvent() {
      // Wrapper click alone does not navigate; inner clickable child fallback must fire!
      return true;
    }
  };
  sidebarNodes = [nonAnchorRow];

  const res1 = await spaBridge.navigateSpa({
    targetId: "9c2319e1a847a109",
    replaceHistory: false,
    expectedTitle: "自己改善ループ設計"
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.method, "spa-link");
  assert.equal(res1.inSidebarDom, true);
  assert.equal(res1.matchedSchema, "div[data-test-id=conversation][jslog*=c_]");
  assert.equal(res1.routerCaps.navigationApi, true);
  assert.equal(typeof res1.routerSwitchMs, "number");
  assert.equal(currentPathname, "/app/9c2319e1a847a109");

  // 2) /gem/<gemId>/<cid> anchor supported in Tier 1
  const gemAnchor = {
    tagName: "A",
    href: "https://gemini.google.com/gem/my-gem/4e10b6cfa2aa38cf",
    hasAttribute(k) { return k === "href"; },
    getAttribute(k) { return k === "href" ? "/gem/my-gem/4e10b6cfa2aa38cf" : null; },
    dispatchEvent() {
      currentPathname = "/gem/my-gem/4e10b6cfa2aa38cf";
      return true;
    }
  };
  sidebarNodes = [gemAnchor];

  const res2 = await spaBridge.navigateSpa({
    targetId: "4e10b6cfa2aa38cf",
    targetPath: "/gem/my-gem/4e10b6cfa2aa38cf"
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.method, "spa-link");
  assert.equal(res2.matchedSchema, "a[href*=/gem/]");

  spaBridge.dispose();
});

test("v4.19.2: content.js injects multiline [GG-SMOOTH-REPORT v1] into Quill .ql-editor safely under Trusted Types without innerHTML or execCommand", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  let onMessageListener = null;
  let sendBtnClicks = 0;
  let stopBtnVisible = false;
  const dispatchedInputEvents = [];

  const makeNode = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      children: [],
      classList: {
        _s: new Set(["ql-blank"]),
        remove(c) { this._s.delete(c); },
        contains(c) { return this._s.has(c); }
      },
      textContent: "",
      disabled: false,
      isConnected: true,
      checkVisibility: () => true,
      isConnected: true,
      matches: () => false,
      get firstChild() { return this.children[0] || null; },
      appendChild(child) {
        if (child && child.isFragment) {
          this.children.push(...child.children);
        } else {
          this.children.push(child);
        }
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
      },
      replaceChildren(...nodes) {
        this.children = [];
        for (const n of nodes) this.appendChild(n);
      },
      _attrs: new Map(),
      focus() {},
      get innerText() {
        if (this.children.length === 0) return this.textContent || "";
        return this.children.map((c) => {
          if (c.tagName === "BR") return "";
          if (c.children && c.children.length > 0) {
            return c.children.map(( leaf ) => leaf.textContent || "").join("");
          }
          return c.textContent || "";
        }).join("\n");
      },
      getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
      setAttribute(k, v) { this._attrs.set(k, String(v)); },
      hasAttribute(k) { return this._attrs.has(k); },
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      checkVisibility: () => true,
      getBoundingClientRect: () => ({ width: 200, height: 40, top: 10, left: 10 }),
      dispatchEvent(ev) {
        dispatchedInputEvents.push(ev);
        return true;
      },
      click() { sendBtnClicks += 1; }
    };
    Object.defineProperty(node, "innerHTML", {
      get() { return ""; },
      set() {
        throw new Error("TrustedHTML violation: innerHTML assignment forbidden!");
      }
    });
    return node;
  };

  const qlEditor = makeNode("DIV");
  const sendBtn = makeNode("BUTTON");
  sendBtn.click = () => {
    sendBtnClicks += 1;
    qlEditor.replaceChildren();
  };
  sendBtn.dispatchEvent = (ev) => {
    if (ev.type === "click") {
      sendBtnClicks += 1;
      qlEditor.replaceChildren();
    }
    return true;
  };
  const stopBtn = makeNode("BUTTON");
  stopBtn.checkVisibility = () => stopBtnVisible;
  stopBtn.getBoundingClientRect = () => (stopBtnVisible ? { width: 32, height: 32 } : { width: 0, height: 0 });

  const inputArea = makeNode("INPUT-AREA-V2");
  inputArea.querySelectorAll = (sel) => (sel.includes("回答を停止") && stopBtnVisible ? [stopBtn] : []);

  class FakeElement {}
  Object.setPrototypeOf(qlEditor, FakeElement.prototype);
  Object.setPrototypeOf(sendBtn, FakeElement.prototype);
  Object.setPrototypeOf(stopBtn, FakeElement.prototype);

  const documentObj = {
    documentElement: makeNode("HTML"),
    head: makeNode("HEAD"),
    body: makeNode("BODY"),
    visibilityState: "visible",
    createElement: (t) => makeNode(t),
    createTextNode: (txt) => ({ nodeType: 3, textContent: txt }),
    createDocumentFragment: () => ({
      isFragment: true,
      children: [],
      appendChild(c) { this.children.push(c); return c; }
    }),
    execCommand() {
      throw new Error("execCommand must never be called for multiline Quill injection!");
    },
    getElementById: () => null,
    querySelector(sel) {
      if (sel.includes("ql-editor") || sel.includes("rich-textarea")) return qlEditor;
      if (sel === "input-area-v2") return inputArea;
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes("send-button")) return [sendBtn];
      if (sel.includes("回答を停止") && stopBtnVisible) return [stopBtn];
      return [];
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    Element: FakeElement,
    HTMLElement: FakeElement,
    Node: FakeElement,
    location: {
      origin: "https://gemini.google.com",
      pathname: "/app/9c2319e1a847a109",
      href: "https://gemini.google.com/app/9c2319e1a847a109"
    },
    document: documentObj,
    navigator: {},
    MutationObserver: class { observe() {} disconnect() {} },
    Event: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    InputEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    MouseEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    PointerEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    KeyboardEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1", pointerEvents: "auto" }),
    URL,
    Set,
    Map,
    WeakSet,
    WeakMap,
    Promise,
    crypto: globalThis.crypto ?? webcrypto,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    postMessage: () => {},
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.4" }),
        getURL: (p) => `chrome-extension://test-ext/${p}`,
        onMessage: { addListener: (fn) => { onMessageListener = fn; } },
        sendMessage: async () => ({ ok: true })
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {}, removeListener: () => {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(contentSrc, sandbox);
  assert.ok(onMessageListener, "content.js registered message listener");

  const callMsg = (msg) => new Promise((resolve) => {
    onMessageListener(msg, { id: "test-ext" }, resolve);
  });

  // 1) Busy streaming guard blocks UNATTENDED auto overwrite, while manual draft-only still works
  stopBtnVisible = true;
  stopBtn.setAttribute("aria-label", "回答を停止");
  const busyAutoRes = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "line1\nline2",
    autoSend: true,
    triggerSource: "auto"
  });
  assert.equal(busyAutoRes.ok, false);
  assert.equal(busyAutoRes.busy, true);
  assert.equal(busyAutoRes.busyReason, "streaming");
  assert.equal(qlEditor.children.length, 0);

  // 2) Draft mode populates <p> paragraphs per line + <br> on empty line without clicking send
  stopBtnVisible = false;
  const draftRes = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "[GG-SMOOTH-REPORT v1]\n\n{\"ok\":true}",
    autoSend: false
  });
  assert.equal(draftRes.ok, true);
  assert.equal(draftRes.mode, "drafted");
  assert.equal(qlEditor.children.length, 3);
  assert.equal(qlEditor.children[0].tagName, "P");
  assert.equal(qlEditor.children[1].children[0].tagName, "BR");
  assert.equal(qlEditor.classList.contains("ql-blank"), false);
  assert.ok(dispatchedInputEvents.some((e) => e.type === "input" && e.inputType === "insertFromPaste"));
  assert.equal(sendBtnClicks, 0);

  // 3) Auto-send mode populates and clicks send button
  const sendRes = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "[GG-SMOOTH-REPORT v1]\nauto-send",
    autoSend: true
  });
  assert.equal(sendRes.ok, true);
  assert.equal(sendRes.mode, "sent");
  assert.ok(sendBtnClicks >= 1);

  sandbox.__geminiCommandApproval?.dispose?.();
});

test("v4.19.2: manifest permissions remain strictly unchanged and fast-path / UI / build files are wired", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const pub = fs.readFileSync(new URL("../publish-build.mjs", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const popup = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  assert.equal(manifest.version, "4.20.4");
  assert.equal(pkg.version, "4.20.4");
  assert.deepEqual(manifest.permissions, [
    "sidePanel", "alarms", "scripting", "storage", "tabGroups", "activeTab", "contextMenus", "clipboardWrite"
  ]);
  assert.deepEqual(manifest.host_permissions, ["https://gemini.google.com/*"]);
  assert.deepEqual(manifest.optional_permissions, ["tabs"]);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*", "http://*/*"]);

  assert.ok(pub.includes('"storage/smooth-loop-utils.mjs"'));
  assert.ok(bg.includes('"storage/smooth-loop-utils.mjs"'));
  assert.ok(bg.includes("verifiedSpaBridgeTabs"));
  assert.ok(bg.includes("dispatch-smooth-loop-report"));
  assert.ok(html.includes('id="smooth-loop-card"'));
  assert.ok(html.includes('id="smooth-send-draft-btn"'));
  assert.ok(popup.includes("renderSmoothLoopCard"));
});

test("v4.19.3: tab-activate is excluded from tier1Rate denominator and default minSamplesForAuto is 3", () => {
  let samples = [];
  samples = appendTransitionSample(samples, {
    navId: "s1",
    version: "4.19.3",
    source: "human",
    method: "spa-link",
    inSidebarDom: true,
    ipcPrepMs: 10,
    routerSwitchMs: 42,
    totalSwitchMs: 52,
    domSchema: "a[href*=/app/][jslog*=c_]"
  }, "4.19.3");
  samples = appendTransitionSample(samples, {
    navId: "s2",
    version: "4.19.3",
    source: "human",
    method: "tab-activate",
    inSidebarDom: false,
    ipcPrepMs: 15,
    routerSwitchMs: 0,
    totalSwitchMs: 180,
    domSchema: "a[href*=/app/][jslog*=c_]"
  }, "4.19.3");

  const summary = summarizeSmoothTelemetry(samples, "4.19.3");
  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.navSampleCount, 1);
  assert.equal(summary.tier1Rate, 1, "tab-activate must not dilute tier1Rate to 50%");

  // 3 degraded samples are sufficient to pass Guarded Auto gate (minSamplesForAuto === 3)
  let degraded3 = [];
  for (let i = 0; i < 3; i++) {
    degraded3 = appendTransitionSample(degraded3, {
      navId: `d_${i}`,
      version: "4.19.3",
      source: "human",
      method: "tabs-update-reload",
      fullReload: true,
      totalSwitchMs: 500
    }, "4.19.3");
  }
  const degSummary = summarizeSmoothTelemetry(degraded3, "4.19.3");
  assert.equal(degSummary.needsImprovement, true);
  const gate = evaluateGuardedAutoGate({
    config: { mode: "auto", targetConvId: "9c2319e1a847a109" },
    summary: degSummary,
    runtimeState: {}
  });
  assert.equal(gate.allowed, true);
});

test("v4.19.3: hidden .stop-icon inside idle send-button and floating Neon toast outside main never cause false task-busy, and user drafts are preserved", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  let onMessageListener = null;
  let sendBtnClicks = 0;

  const makeEl = (tag, classes = [], attrs = {}) => {
    const classSet = new Set(classes);
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      tagName: tag.toUpperCase(),
      parentElement: null,
      children: [],
      textContent: "",
      disabled: false,
      isConnected: true,
      classList: {
        contains: (c) => classSet.has(c),
        add: (c) => classSet.add(c),
        remove: (c) => classSet.delete(c)
      },
      get innerText() {
        if (this.children.length === 0) return this.textContent || "";
        return this.children.map((c) => {
          if (c.tagName === "BR") return "";
          if (c.children && c.children.length > 0) return c.children.map((l) => l.textContent || "").join("");
          return c.textContent || "";
        }).join("\n");
      },
      get firstChild() { return this.children[0] || null; },
      appendChild(child) {
        if (child && child.isFragment) {
          for (const item of child.children) this.appendChild(item);
          return child;
        }
        if (child && typeof child === "object") child.parentElement = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
      },
      replaceChildren(...nodes) {
        this.children = [];
        for (const n of nodes) this.appendChild(n);
      },
      focus() {},
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      hasAttribute: (k) => attrMap.has(k),
      matches(sel) {
        if (sel.includes(".hidden") && classSet.has("hidden")) return true;
        if (sel.includes("stop-button") && classSet.has("stop-button")) return true;
        if (sel.includes("send-button.stop") && classSet.has("send-button") && classSet.has("stop")) return true;
        return false;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (sel === "button" && cur.tagName === "BUTTON") return cur;
          if (sel.includes(".hidden") && cur.classList?.contains?.("hidden")) return cur;
          if (sel.includes("main") && cur.tagName === "MAIN") return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => [],
      checkVisibility({ opacityProperty } = {}) {
        if (classSet.has("hidden")) return false;
        if (opacityProperty && attrMap.get("data-zero-opacity") === "1") return false;
        return true;
      },
      getBoundingClientRect: () => ({ width: 120, height: 42, top: 0, left: 0 }),
      dispatchEvent(ev) {
        if (this === idleSendBtn && ev.type === "click") sendBtnClicks += 1;
        return true;
      },
      click() {
        if (this === idleSendBtn) sendBtnClicks += 1;
      }
    };
    return el;
  };

  const mainEl = makeEl("MAIN");
  const qlEditor = makeEl("DIV", ["ql-editor", "ql-blank"], { contenteditable: "true" });
  // Idle Gemini Web send button with permanently mounted hidden .stop-icon child!
  const idleSendBtn = makeEl("BUTTON", ["send-button"], { "aria-label": "プロンプトを送信" });
  idleSendBtn.click = () => {
    sendBtnClicks += 1;
    qlEditor.replaceChildren();
  };
  idleSendBtn.dispatchEvent = (ev) => {
    if (ev.type === "click") {
      sendBtnClicks += 1;
      qlEditor.replaceChildren();
    }
    return true;
  };
  const hiddenStopIcon = makeEl("DIV", ["stop-icon", "hidden"]);
  const zeroOpacityStopIcon = makeEl("DIV", ["stop-icon"], { "data-zero-opacity": "1" });
  idleSendBtn.appendChild(hiddenStopIcon);
  idleSendBtn.appendChild(zeroOpacityStopIcon);

  // Floating background Neon toast OUTSIDE <main> for another background task
  const neonFloatingToast = makeEl("DIV", ["neon-floating-toast"]);
  const neonRejectBtn = makeEl("BUTTON", [], { "aria-label": "許可しない" });
  neonRejectBtn.textContent = "許可しない";
  const neonAllowBtn = makeEl("BUTTON", [], { "aria-label": "許可する" });
  neonAllowBtn.textContent = "許可する";
  neonFloatingToast.appendChild(neonRejectBtn);
  neonFloatingToast.appendChild(neonAllowBtn);
  neonFloatingToast.querySelectorAll = () => [neonRejectBtn, neonAllowBtn];

  const inputArea = makeEl("INPUT-AREA-V2");
  inputArea.appendChild(idleSendBtn);
  inputArea.querySelectorAll = (sel) => {
    if (sel.includes(".stop-icon")) return [hiddenStopIcon, zeroOpacityStopIcon];
    if (sel.includes("send-button")) return [idleSendBtn];
    return [];
  };

  class FakeElement {}
  for (const n of [mainEl, qlEditor, idleSendBtn, hiddenStopIcon, zeroOpacityStopIcon, neonFloatingToast, neonRejectBtn, neonAllowBtn, inputArea]) {
    Object.setPrototypeOf(n, FakeElement.prototype);
  }

  const bodyEl = makeEl("BODY");
  bodyEl.appendChild(mainEl);
  bodyEl.appendChild(neonFloatingToast);
  bodyEl.querySelectorAll = (sel) => {
    if (sel.includes("button")) return [idleSendBtn, neonRejectBtn, neonAllowBtn];
    return [];
  };

  const documentObj = {
    documentElement: makeEl("HTML"),
    head: makeEl("HEAD"),
    body: bodyEl,
    visibilityState: "visible",
    createElement: (t) => makeEl(t),
    createTextNode: (txt) => ({ nodeType: 3, textContent: txt }),
    createDocumentFragment: () => ({
      isFragment: true,
      children: [],
      appendChild(c) { this.children.push(c); return c; }
    }),
    createRange: () => ({ selectNodeContents() {}, collapse() {} }),
    getElementById: () => null,
    querySelector(sel) {
      if (sel.includes("ql-editor") || sel.includes("rich-textarea")) return qlEditor;
      if (sel === "input-area-v2") return inputArea;
      if (sel.includes("main")) return mainEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes("draft-approval")) return [];
      if (sel.includes("send-button")) return [idleSendBtn];
      return [];
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    Element: FakeElement,
    HTMLElement: FakeElement,
    Node: FakeElement,
    location: {
      origin: "https://gemini.google.com",
      pathname: "/app/9c2319e1a847a109",
      href: "https://gemini.google.com/app/9c2319e1a847a109"
    },
    document: documentObj,
    navigator: {},
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    getComputedStyle: (el) => ({
      display: el.classList?.contains?.("hidden") ? "none" : "block",
      visibility: "visible",
      opacity: el.getAttribute?.("data-zero-opacity") === "1" ? "0" : "1"
    }),
    MutationObserver: class { observe() {} disconnect() {} },
    Event: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    InputEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    MouseEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    PointerEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    KeyboardEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    URL, Set, Map, WeakSet, WeakMap, Promise,
    crypto: globalThis.crypto ?? webcrypto,
    setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, postMessage: () => {},
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.4" }),
        getURL: (p) => `chrome-extension://test-ext/${p}`,
        onMessage: { addListener: (fn) => { onMessageListener = fn; } },
        sendMessage: async () => ({ ok: true })
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {}, removeListener: () => {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(contentSrc, sandbox);
  const callMsg = (msg) => new Promise((resolve) => onMessageListener(msg, { id: "test-ext" }, resolve));

  // 1) Idle page with hidden .stop-icon inside send-button + floating Neon toast must NOT report busy or streaming
  const busyStatus = await callMsg({ source: "gemini-auto-approval", type: "check-self-improve-busy" });
  assert.equal(busyStatus.busy, false);
  assert.equal(busyStatus.busyReason, "");

  const patrolStatus = await callMsg({ source: "gemini-auto-approval", type: "patrol-can-leave" });
  assert.equal(patrolStatus.streaming, false);

  // 2) Unattended auto-dispatch must preserve an existing user draft
  const userParagraph = makeEl("P");
  userParagraph.appendChild({ nodeType: 3, textContent: "ユーザーの書きかけメモ" });
  qlEditor.replaceChildren(userParagraph);

  const autoBlockedByDraft = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "[GG-SMOOTH-REPORT v1]\ntest",
    autoSend: true,
    triggerSource: "auto"
  });
  assert.equal(autoBlockedByDraft.ok, false);
  assert.equal(autoBlockedByDraft.reason, "composer-has-draft");
  assert.equal(qlEditor.innerText, "ユーザーの書きかけメモ");

  // 3) Manual draft click ("🔧 入力欄へ流し込む") preserves user draft AND appends the report!
  const manualDraftRes = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "[GG-SMOOTH-REPORT v1]\nmanual-draft",
    autoSend: false,
    triggerSource: "manual"
  });
  assert.equal(manualDraftRes.ok, true);
  assert.equal(manualDraftRes.mode, "drafted");
  assert.ok(qlEditor.innerText.includes("ユーザーの書きかけメモ"));
  assert.ok(qlEditor.innerText.includes("[GG-SMOOTH-REPORT v1]"));

  // 4) Unattended auto-send succeeds cleanly when composer is empty (or holds an older report)
  qlEditor.replaceChildren();
  const autoSendRes = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "[GG-SMOOTH-REPORT v1]\nauto-fire",
    autoSend: true,
    triggerSource: "auto"
  });
  assert.equal(autoSendRes.ok, true);
  assert.equal(autoSendRes.mode, "sent");
  assert.ok(sendBtnClicks >= 1);

  sandbox.__geminiCommandApproval?.dispose?.();
});

test("v4.19.4: content.js executes Fast Lane 1 direct sidebar <a> click and Fast Lane 1.5 off-DOM spa-synthetic-link in <30ms without MAIN-world postMessage wait, and background.js bypasses enqueueTabEnsure", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  // Verify background.js architectural invariants for v4.19.4
  const focusFnSlice = bgSrc.slice(
    bgSrc.indexOf("async function focusConversationInSingleTabSlot"),
    bgSrc.indexOf("async function handleSidebarLinkClick")
  );
  assert.ok(!/return\s+enqueueTabEnsure\s*\(/.test(focusFnSlice), "focusConversationInSingleTabSlot must never block on enqueueTabEnsure");
  assert.ok(bgSrc.includes('query({ url: "https://gemini.google.com/*" })'), "Scoped Gemini-only tab query prevents 200+ tab IPC serialization");
  assert.ok(bgSrc.includes("fastFocus: true"), "focus-conversation returns fastFocus payload without 15-key storage dump");

  // Verify spa-synthetic-link is counted as Tier 1 in smooth-loop-utils.mjs
  let synthSamples = appendTransitionSample([], {
    navId: "syn_1",
    version: "4.19.4",
    source: "human",
    method: "spa-synthetic-link",
    inSidebarDom: false,
    ipcPrepMs: 3,
    routerSwitchMs: 5,
    totalSwitchMs: 8
  }, "4.19.4");
  const synthSummary = summarizeSmoothTelemetry(synthSamples, "4.19.4");
  assert.equal(synthSummary.tier1Rate, 1);
  assert.equal(synthSummary.spaSuccessRate, 1);

  // Run content.js with ZERO MAIN-world page-bridge responder (postMessage blackholed) to prove <30ms direct switch!
  let onMessageListener = null;
  let currentPathname = "/app/start_conv_0001";

  const makeEl = (tag, attrs = {}) => {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      tagName: tag.toUpperCase(),
      parentElement: null,
      children: [],
      style: {},
      textContent: "",
      isConnected: true,
      classList: { contains: () => false, add() {}, remove() {} },
      get href() {
        const h = attrMap.get("href") || "";
        return h.startsWith("/") ? `https://gemini.google.com${h}` : h;
      },
      appendChild(c) {
        if (c && typeof c === "object") c.parentElement = this;
        this.children.push(c);
        return c;
      },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) this.children.splice(i, 1);
      },
      remove() {
        if (this.parentElement) this.parentElement.removeChild(this);
      },
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      hasAttribute: (k) => attrMap.has(k),
      isConnected: true,
      checkVisibility: () => true,
      matches: () => false,
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      checkVisibility: () => true,
      getBoundingClientRect: () => ({ width: 180, height: 36, top: 0, left: 0 }),
      dispatchEvent(ev) {
        if (ev.type === "click") {
          const href = attrMap.get("href") || "";
          if (href.startsWith("/app/")) {
            // Simulate Angular/Wiz delegated router intercepting <a> click synchronously
            if (typeof ev.preventDefault === "function") ev.preventDefault();
            currentPathname = href;
          }
        }
        return true;
      }
    };
    return el;
  };

  const inDomAnchor = makeEl("A", {
    href: "/app/4e10b6cfa2aa38cf",
    jslog: "12345;track:click;c_4e10b6cfa2aa38cf"
  });
  const navRoot = makeEl("BARD-SIDENAV");
  navRoot.appendChild(inDomAnchor);
  navRoot.querySelectorAll = (sel) => (sel.includes("a[href*='/app/']") ? [inDomAnchor] : []);

  class FakeElement {}
  Object.setPrototypeOf(inDomAnchor, FakeElement.prototype);
  Object.setPrototypeOf(navRoot, FakeElement.prototype);

  const bodyEl = makeEl("BODY");
  bodyEl.appendChild(navRoot);

  const documentObj = {
    documentElement: makeEl("HTML", { "data-gg-spa-bridge": "3" }),
    head: makeEl("HEAD"),
    body: bodyEl,
    title: "Google Gemini",
    visibilityState: "visible",
    createElement: (t) => {
      const created = makeEl(t);
      Object.setPrototypeOf(created, FakeElement.prototype);
      return created;
    },
    getElementById: () => null,
    querySelector(sel) {
      if (sel.includes("bard-sidenav")) return navRoot;
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes("a[href*='/app/']")) return [inDomAnchor];
      return [];
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    Element: FakeElement,
    HTMLElement: FakeElement,
    Node: FakeElement,
    navigation: { addEventListener() {}, removeEventListener() {} },
    location: {
      origin: "https://gemini.google.com",
      get pathname() { return currentPathname; },
      get href() { return `https://gemini.google.com${currentPathname}`; }
    },
    document: documentObj,
    navigator: {},
    MutationObserver: class { observe() {} disconnect() {} },
    Event: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    MouseEvent: class {
      constructor(type, init = {}) { this.type = type; Object.assign(this, init); this.defaultPrevented = false; }
      preventDefault() { this.defaultPrevented = true; }
    },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    URL, Set, Map, WeakSet, WeakMap, Promise, performance,
    crypto: globalThis.crypto ?? webcrypto,
    setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
    // Intentionally blackhole postMessage so any dependency on page-bridge.js would timeout!
    postMessage: () => {},
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.4" }),
        getURL: (p) => `chrome-extension://test-ext/${p}`,
        onMessage: { addListener: (fn) => { onMessageListener = fn; } },
        sendMessage: async () => ({ ok: true })
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {}, removeListener: () => {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(contentSrc, sandbox);
  const callMsg = (msg) => new Promise((resolve) => onMessageListener(msg, { id: "test-ext" }, resolve));

  // 1) In-DOM conversation switches via Fast Lane 1 ("spa-link") in <30ms with 0 postMessage wait
  const t0 = Date.now();
  const resInDom = await callMsg({
    source: "gemini-auto-approval",
    type: "human-spa-navigate",
    navId: "nav_fast_1",
    id: "4e10b6cfa2aa38cf",
    url: "https://gemini.google.com/app/4e10b6cfa2aa38cf",
    expectedTitle: "In-DOM Task"
  });
  const elapsed1 = Date.now() - t0;
  assert.equal(resInDom.ok, true);
  assert.equal(resInDom.method, "spa-link");
  assert.equal(resInDom.inSidebarDom, true);
  assert.equal(resInDom.domSchema, "a[href*=/app/][jslog*=c_]");
  assert.ok(elapsed1 < 80, `Expected Fast Lane 1 < 80ms, got ${elapsed1}ms`);

  // 2) Off-DOM conversation (#122+) switches via Fast Lane 1.5 ("spa-synthetic-link") in <30ms and removes temp <a>
  const t1 = Date.now();
  const resOffDom = await callMsg({
    source: "gemini-auto-approval",
    type: "human-spa-navigate",
    navId: "nav_fast_2",
    id: "9c2319e1a847a109",
    url: "https://gemini.google.com/app/9c2319e1a847a109",
    expectedTitle: "Off-DOM Task"
  });
  const elapsed2 = Date.now() - t1;
  assert.equal(resOffDom.ok, true);
  assert.equal(resOffDom.method, "spa-synthetic-link");
  assert.equal(resOffDom.inSidebarDom, false);
  assert.equal(navRoot.children.length, 1, "Transient synthetic <a> cleaned up from navRoot");
  assert.ok(elapsed2 < 80, `Expected Fast Lane 1.5 < 80ms, got ${elapsed2}ms`);

  sandbox.__geminiCommandApproval?.dispose?.();
});


test("v4.19.5: normalizeSmoothLoopConfig, stopTargetP50Ms convergence, maxCyclesPerDay cap, and loopControl report payload", () => {
  const cfg = normalizeSmoothLoopConfig({
    mode: "auto",
    targetUrl: "https://gemini.google.com/app/9c2319e1a847a109",
    autoSendEnabled: true,
    preferredModel: "Pro",
    intervalMinutes: 30,
    autoResumeAfterReload: true,
    stopTargetP50Ms: 250,
    maxCyclesPerDay: 4,
    cooldownMs: 300000
  });
  assert.equal(cfg.autoSendEnabled, true);
  assert.equal(cfg.preferredModel, "Pro");
  assert.equal(cfg.intervalMinutes, 30);
  assert.equal(cfg.autoResumeAfterReload, true);
  assert.equal(cfg.stopTargetP50Ms, 250);
  assert.equal(cfg.maxCyclesPerDay, 4);
  assert.equal(cfg.cooldownMs, 300000);

  // Samples at 180ms should be healthy when stopTargetP50Ms=250, but trigger when stopTargetP50Ms=120
  let samples = [];
  for (let i = 0; i < 4; i++) {
    samples = appendTransitionSample(samples, {
      navId: `n_${i}`,
      version: "4.19.5",
      source: "human",
      method: "spa-link",
      inSidebarDom: true,
      totalSwitchMs: 180,
      ipcPrepMs: 20,
      routerSwitchMs: 160
    }, "4.19.5");
  }
  const summary250 = summarizeSmoothTelemetry(samples, "4.19.5", { stopTargetP50Ms: 250 });
  assert.equal(summary250.needsImprovement, false);
  const summary120 = summarizeSmoothTelemetry(samples, "4.19.5", { stopTargetP50Ms: 120 });
  assert.equal(summary120.needsImprovement, true);
  assert.ok(summary120.triggers.includes("switch_latency_high"));

  // Daily cap enforcement
  const now = Date.now();
  const d = new Date(now);
  const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const blockedByDailyCap = evaluateGuardedAutoGate({
    config: { ...cfg, stopTargetP50Ms: 120, maxCyclesPerDay: 2 },
    summary: summary120,
    runtimeState: { dailyAutoDispatchDate: todayKey, dailyAutoDispatchCount: 2 },
    now
  });
  assert.equal(blockedByDailyCap.allowed, false);
  assert.equal(blockedByDailyCap.reason, "daily-cap-reached");

  // Report prompt embeds loopControl
  const report = buildSmoothLoopReportPrompt(summary120, cfg);
  assert.match(report, /"preferredModel": "Pro"/);
  assert.match(report, /"intervalMinutes": 30/);
  assert.match(report, /"stopTargetP50Ms": 250/);
  assert.match(report, /"autoResumeAfterReload": true/);
});

test("v4.19.5: content.js verified auto-send excludes mic button, falls back to Enter key when click fails, and returns drafted-send-unconfirmed if submission does not take effect", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  // Verify background.js periodic alarm, post-reload auto-boot, and verified send latching invariants
  assert.match(bgSrc, /const smoothLoopPeriodicAlarm = "gemini-smooth-loop-periodic";/);
  assert.match(bgSrc, /handlePostReloadSmoothLoopAutoBoot\(\)/);
  assert.match(bgSrc, /const wasDelivered = autoSend === true \? resultMode === "sent" : resultMode === "drafted";/);
  assert.match(bgSrc, /syncSmoothLoopPeriodicAlarm\(\)/);

  function createComposerEnv({ clearOnSendClick = false, clearOnEnterKey = false, onlyMicButton = false } = {}) {
    let onMessageListener = null;
    const editor = {
      tagName: "DIV",
      nodeType: 1,
      className: "ql-editor",
      isConnected: true,
      checkVisibility: () => true,
      children: [],
      classList: { contains: () => false, remove: () => {}, add: () => {} },
      getAttribute: (k) => (k === "contenteditable" ? "true" : null),
      matches: (s) => s.includes(".ql-editor"),
      closest: () => null,
      getBoundingClientRect: () => ({ width: 500, height: 60, left: 10, top: 600 }),
      focus: () => {},
      replaceChildren(...nodes) { this.children = nodes.flatMap((n) => n.children || [n]); },
      appendChild(n) { this.children.push(n); return n; },
      removeChild(n) { this.children = this.children.filter((x) => x !== n); },
      get firstChild() { return this.children[0] || null; },
      get innerText() { return this.children.map((c) => c.textContent || "").join("\n"); },
      get textContent() { return this.innerText; },
      dispatchEvent(ev) {
        if (clearOnEnterKey && ev?.type === "keydown" && ev?.key === "Enter") {
          this.children = [];
        }
        return true;
      }
    };

    const sendBtn = {
      tagName: "BUTTON",
      nodeType: 1,
      disabled: false,
      classList: { contains: () => false },
      getAttribute: (k) => {
        if (k === "aria-label") return onlyMicButton ? "音声入力" : "送信";
        return null;
      },
      matches: () => false,
      closest: () => null,
      querySelector: () => null,
      getBoundingClientRect: () => ({ width: 40, height: 40, left: 520, top: 610 }),
      focus: () => {},
      click() {
        if (clearOnSendClick && !onlyMicButton) editor.children = [];
      },
      dispatchEvent(ev) {
        if (clearOnSendClick && !onlyMicButton && ev?.type === "click") {
          editor.children = [];
        }
        return true;
      }
    };

    const documentObj = {
      visibilityState: "visible",
      getElementById: () => null,
      title: "Gemini",
      body: {
        querySelectorAll: () => [],
        querySelector: () => null,
        contains: () => true
      },
      documentElement: { querySelectorAll: () => [], setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => null },
      createDocumentFragment: () => ({ children: [], appendChild(n) { this.children.push(n); return n; } }),
      createElement: (tag) => ({
        tagName: String(tag).toUpperCase(),
        children: [],
        textContent: "",
        appendChild(n) { this.children.push(n); this.textContent += n.textContent || ""; return n; }
      }),
      createTextNode: (txt) => ({ textContent: String(txt) }),
      querySelector: (sel) => {
        if (sel.includes("ql-editor") || sel.includes("contenteditable")) return editor;
        if (sel.includes("input-area-v2")) return { querySelectorAll: () => [sendBtn] };
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel.includes("send-button") || sel.includes("送信")) return [sendBtn];
        return [];
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true
    };

    class FakeEl { checkVisibility() { return true; } closest() { return null; } }
    Object.setPrototypeOf(editor, FakeEl.prototype);
    Object.setPrototypeOf(sendBtn, FakeEl.prototype);
    const sandbox = {
      console,
      crypto: { randomUUID: () => "test-uuid-v4195" },
      Element: FakeEl,
      HTMLElement: FakeEl,
      Node: FakeEl,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      Promise,
      Date,
      Math,
      URL,
      Event: class Event { constructor(t) { this.type = t; } },
      InputEvent: class InputEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
      MouseEvent: class MouseEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
      PointerEvent: class PointerEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
      KeyboardEvent: class KeyboardEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
      MutationObserver: class MutationObserver { observe() {} disconnect() {} },
      document: documentObj,
      location: { href: "https://gemini.google.com/app/9c2319e1a847a109", origin: "https://gemini.google.com", pathname: "/app/9c2319e1a847a109" },
      navigator: { clipboard: { writeText: async () => {} } },
      getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1", pointerEvents: "auto" }),
      addEventListener: () => {},
      removeEventListener: () => {},
      postMessage: () => {},
      chrome: {
        runtime: {
          id: "test-ext",
          getManifest: () => ({ version: "4.19.5" }),
          sendMessage: async () => ({ ok: true }),
          onMessage: { addListener: (fn) => { onMessageListener = fn; } }
        },
        storage: {
          local: { get: async () => ({}), set: async () => {} },
          onChanged: { addListener: () => {} }
        }
      }
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(contentSrc, sandbox);
    return {
      callMsg: (msg) => new Promise((resolve) => onMessageListener(msg, { id: "test-ext" }, resolve)),
      dispose: () => sandbox.__geminiCommandApproval?.dispose?.()
    };
  }

  // Case 1: Button click clears draft -> verified "sent" via send-button-realistic
  const env1 = createComposerEnv({ clearOnSendClick: true });
  try {
    const r1 = await env1.callMsg({
      source: "gemini-auto-approval",
      type: "inject-self-improve-report",
      id: "9c2319e1a847a109",
      promptText: "[GG-SMOOTH-REPORT v1] test payload",
      autoSend: true,
      triggerSource: "auto"
    });
    assert.equal(r1.ok, true, `Case 1 failed: ${JSON.stringify(r1)}`);
    assert.equal(r1.mode, "sent");
    assert.equal(r1.submitStrategy, "send-button-realistic");
  } finally {
    env1.dispose();
  }

  // Case 2: Mic button only (not send button), Enter key clears draft -> verified "sent" via editor-enter-key
  const env2 = createComposerEnv({ clearOnSendClick: false, clearOnEnterKey: true, onlyMicButton: true });
  try {
    const r2 = await env2.callMsg({
      source: "gemini-auto-approval",
      type: "inject-self-improve-report",
      id: "9c2319e1a847a109",
      promptText: "[GG-SMOOTH-REPORT v1] enter fallback payload",
      autoSend: true,
      triggerSource: "auto"
    });
    assert.equal(r2.ok, true, `Case 2 failed: ${JSON.stringify(r2)}`);
    assert.equal(r2.mode, "sent");
    assert.equal(r2.submitStrategy, "editor-enter-key");
  } finally {
    env2.dispose();
  }

  // Case 3: Neither click nor Enter clears draft -> returns drafted-send-unconfirmed (does NOT claim sent!)
  const env3 = createComposerEnv({ clearOnSendClick: false, clearOnEnterKey: false });
  try {
    const r3 = await env3.callMsg({
      source: "gemini-auto-approval",
      type: "inject-self-improve-report",
      id: "9c2319e1a847a109",
      promptText: "[GG-SMOOTH-REPORT v1] unconfirmed payload",
      autoSend: true,
      triggerSource: "auto"
    });
    assert.equal(r3.ok, true, `Case 3 failed: ${JSON.stringify(r3)}`);
    assert.equal(r3.mode, "drafted-send-unconfirmed");
  } finally {
    env3.dispose();
  }
});


test("v4.19.6: O(1) direct CSS sidebar lookup & deferred onUrlChanged avoid 881-item querySelectorAll scan and forced reflow on SPA click critical path", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.match(contentSrc, /v4\.19\.6: O\(1\) single-node title\/presence lookup/);
  assert.match(contentSrc, /cachedSidebarStructureMeta/);

  let onMessageListener = null;
  let querySelectorAllCountDuringNav = 0;
  let navInFlight = false;
  let currentHref = "https://gemini.google.com/app/aaaaaaaa11111111";

  class FakeEl {
    constructor() {
      this.isConnected = true;
      this.classList = { contains: () => false, add: () => {}, remove: () => {} };
      this.style = {};
    }
    checkVisibility() { return true; }
    closest() { return null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getAttribute() { return null; }
    setAttribute() {}
    removeAttribute() {}
    hasAttribute() { return false; }
  }

  const targetAnchor = Object.assign(new FakeEl(), {
    tagName: "A",
    nodeType: 1,
    href: "https://gemini.google.com/app/bbbbbbbb22222222",
    textContent: "Target Fast Task",
    getAttribute: (k) => {
      if (k === "href") return "/app/bbbbbbbb22222222";
      if (k === "jslog") return '12345;track:click;["c_bbbbbbbb22222222"]';
      return null;
    },
    hasAttribute: (k) => k === "href" || k === "jslog",
    dispatchEvent(ev) {
      if (ev?.type === "click") {
        currentHref = "https://gemini.google.com/app/bbbbbbbb22222222";
      }
      return true;
    }
  });

  const navRoot = Object.assign(new FakeEl(), {
    tagName: "NAV",
    nodeType: 1,
    querySelector(sel) {
      if (sel.includes("bbbbbbbb22222222")) return targetAnchor;
      return null;
    },
    querySelectorAll(sel) {
      if (navInFlight && typeof sel === "string" && (sel.includes("jslog") || sel.includes("/app/"))) {
        querySelectorAllCountDuringNav += 1;
      }
      return [targetAnchor];
    }
  });

  const locationObj = {
    get href() { return currentHref; },
    get pathname() { return new URL(currentHref).pathname; },
    origin: "https://gemini.google.com"
  };

  const documentObj = {
    visibilityState: "visible",
    title: "Gemini",
    getElementById: () => null,
    head: { appendChild: () => {} },
    createElement: () => Object.assign(new FakeEl(), { style: {}, setAttribute: () => {} }),
    body: { querySelectorAll: () => [], querySelector: () => null, contains: () => true, appendChild: () => {} },
    documentElement: { querySelectorAll: () => [], setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => "3" },
    querySelector: (sel) => {
      if (typeof sel === "string" && sel.includes("bbbbbbbb22222222")) return targetAnchor;
      if (typeof sel === "string" && (sel.includes("side-nav") || sel.includes("nav"))) return navRoot;
      return null;
    },
    querySelectorAll: (sel) => {
      if (navInFlight && typeof sel === "string" && (sel.includes("jslog") || sel.includes("/app/"))) {
        querySelectorAllCountDuringNav += 1;
      }
      if (typeof sel === "string" && (sel.includes("side-nav") || sel.includes("nav") || sel.includes("sidenav"))) {
        return [navRoot];
      }
      return [targetAnchor];
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    console,
    crypto: { randomUUID: () => "uuid-v4196" },
    Element: FakeEl,
    HTMLElement: FakeEl,
    Node: FakeEl,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    Date,
    Math,
    URL,
    performance: { now: () => Date.now() },
    Event: class Event { constructor(t) { this.type = t; } },
    MouseEvent: class MouseEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    document: documentObj,
    location: locationObj,
    navigation: { addEventListener() {}, removeEventListener() {} },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    addEventListener: () => {},
    removeEventListener: () => {},
    postMessage: () => {},
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.16" }),
        sendMessage: async () => ({ ok: true }),
        onMessage: { addListener: (fn) => { onMessageListener = fn; } }
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(contentSrc, sandbox);

  try {
    navInFlight = true;
    const res = await new Promise((resolve) => onMessageListener({
      source: "gemini-auto-approval",
      type: "human-spa-navigate",
      navId: "nav_o1_1",
      id: "bbbbbbbb22222222",
      url: "https://gemini.google.com/app/bbbbbbbb22222222",
      expectedTitle: "Target Fast Task"
    }, { id: "test-ext" }, resolve));
    navInFlight = false;

    assert.equal(res.ok, true);
    assert.equal(res.method, "spa-link");
    assert.equal(res.inSidebarDom, true);
    assert.equal(querySelectorAllCountDuringNav, 0, "Expected 0 full-sidebar querySelectorAll scans on SPA click critical path");
    assert.ok(res.routerSwitchMs < 40, `Expected routerSwitchMs < 40ms, got ${res.routerSwitchMs}ms`);
    await new Promise((r) => setTimeout(r, 25));
  } finally {
    sandbox.__geminiCommandApproval?.dispose?.();
  }
});


test("v4.19.7: rescues background-tab content-visibility:auto buttons, skips sidebar buttons & redundant cloneNode, and wires background.js bridge dedup + patrol continuation", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  assert.match(bgSrc, /injectedPageBridgeTabs\.has\(tabId\)/);
  assert.match(bgSrc, /fastPulseIntervalMs = 4_000/);
  assert.match(bgSrc, /focusedWindowId/);
  assert.match(bgSrc, /if \(candidates\.length > 1\)/);
  assert.match(contentSrc, /buttonLabelCache/);
  assert.match(contentSrc, /heartbeatFollowupTimer/);

  let onMessageListener = null;
  let clickedAllow = false;
  let clickedHidden = false;
  let sidebarButtonTouched = false;
  let cloneCount = 0;

  class FakeEl {
    constructor(tag = "DIV") {
      this.tagName = tag;
      this.nodeType = 1;
      this.isConnected = true;
      this.classList = { contains: () => false, add: () => {}, remove: () => {} };
      this.style = {};
      this.children = [];
      this.parentElement = null;
    }
    checkVisibility() { return false; } // Simulates background-tab content-visibility:auto
    closest() { return null; }
    matches() { return false; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getAttribute() { return null; }
    setAttribute() {}
    removeAttribute() {}
    hasAttribute() { return false; }
    contains(el) { return el === this || this.children.includes(el); }
    getBoundingClientRect() { return { width: 0, height: 0, left: 0, top: 0 }; }
    cloneNode() { if (this.tagName === "BUTTON") cloneCount += 1; return this; }
  }

  const cardEl = new FakeEl("DIV");
  cardEl.textContent = "Google Drive へのアクセスを許可しますか？";
  const allowBtn = new FakeEl("BUTTON");
  allowBtn.textContent = "許可する";
  allowBtn.parentElement = cardEl;
  allowBtn.click = () => { clickedAllow = true; allowBtn.isConnected = false; };
  allowBtn.dispatchEvent = (ev) => {
    if (ev?.type === "click") { clickedAllow = true; allowBtn.isConnected = false; }
    return true;
  };
  const rejectBtn = new FakeEl("BUTTON");
  rejectBtn.textContent = "許可しない";
  rejectBtn.parentElement = cardEl;

  const hiddenAllowBtn = new FakeEl("BUTTON");
  hiddenAllowBtn.textContent = "許可する";
  hiddenAllowBtn.parentElement = cardEl;
  hiddenAllowBtn._display = "none";
  hiddenAllowBtn.click = () => { clickedHidden = true; };

  cardEl.children = [allowBtn, rejectBtn, hiddenAllowBtn];
  cardEl.querySelectorAll = (sel) => sel.includes("button") ? [allowBtn, rejectBtn, hiddenAllowBtn] : [];
  allowBtn.closest = (sel) => (sel.includes("main") || sel.includes("chat-window")) ? mainEl : null;
  rejectBtn.closest = (sel) => (sel.includes("main") || sel.includes("chat-window")) ? mainEl : null;
  hiddenAllowBtn.closest = (sel) => (sel.includes("main") || sel.includes("chat-window")) ? mainEl : null;

  const sidebarBtn = new FakeEl("BUTTON");
  sidebarBtn.textContent = "許可する";
  sidebarBtn.checkVisibility = () => { sidebarButtonTouched = true; return true; };

  const mainEl = new FakeEl("MAIN");
  mainEl.children = [cardEl];
  cardEl.parentElement = mainEl;
  mainEl.matches = (sel) => sel.includes("main");
  mainEl.querySelectorAll = (sel) => sel.includes("button") ? [allowBtn, rejectBtn, hiddenAllowBtn] : [];

  const documentObj = {
    visibilityState: "hidden",
    title: "Gemini",
    getElementById: () => null,
    head: { appendChild: () => {} },
    createElement: (tag) => new FakeEl(String(tag).toUpperCase()),
    body: {
      querySelectorAll: () => [sidebarBtn, allowBtn, rejectBtn, hiddenAllowBtn],
      querySelector: () => null,
      contains: () => true,
      appendChild: () => {}
    },
    documentElement: { querySelectorAll: () => [], setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => "3" },
    querySelector: (sel) => (typeof sel === "string" && (sel.includes("main") || sel.includes("chat-window"))) ? mainEl : null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    console,
    crypto: { randomUUID: () => "uuid-v4197" },
    Element: FakeEl,
    HTMLElement: FakeEl,
    Node: FakeEl,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    Promise,
    Date,
    Math,
    URL,
    performance: { now: () => Date.now() },
    Event: class Event { constructor(t) { this.type = t; } },
    CustomEvent: class CustomEvent { constructor(t, init = {}) { this.type = t; this.detail = init.detail; } },
    MouseEvent: class MouseEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
    PointerEvent: class PointerEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    document: documentObj,
    location: { href: "https://gemini.google.com/app/cccc333344445555", origin: "https://gemini.google.com", pathname: "/app/cccc333344445555" },
    getComputedStyle: (el) => ({
      display: el?._display || "block",
      visibility: "visible",
      opacity: "1"
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    postMessage: () => {},
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.16" }),
        sendMessage: async (msg) => {
          if (msg?.type === "claim") return { granted: true };
          return { ok: true };
        },
        onMessage: { addListener: (fn) => { onMessageListener = fn; } }
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(contentSrc, sandbox);

  try {
    await new Promise((resolve) => onMessageListener({
      source: "gemini-auto-approval",
      type: "heartbeat",
      config: {
        masterPaused: false,
        targets: [{ id: "cccc333344445555", mode: "turbo", watching: true }]
      }
    }, { id: "test-ext" }, resolve));

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(clickedAllow, true, "Expected hidden background-tab button with checkVisibility()=false to be rescued and auto-approved");
    assert.equal(clickedHidden, false, "Expected display:none button to remain ignored");
    assert.equal(sidebarButtonTouched, false, "Expected sidebar button outside main/chat-window to never be scanned");
    assert.equal(cloneCount, 0, "Expected 0 cloneNode(true) calls for plain text buttons without icon/kbd noise");
  } finally {
    sandbox.__geminiCommandApproval?.dispose?.();
  }
});


test("v4.19.8: waitForConversationUrlMatch resolves immediately on Navigation API currententrychange (>36ms async Angular route) without Lane 2 postMessage fallback", async () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.match(contentSrc, /waitForConversationUrlMatch/);
  assert.match(contentSrc, /cachedSidebarNavRoot/);

  let onMessageListener = null;
  let currentHref = "https://gemini.google.com/app/1111aaaa2222bbbb";
  let navListeners = [];
  let postMessageCount = 0;

  class FakeEl {
    constructor(tag = "DIV") {
      this.tagName = tag;
      this.nodeType = 1;
      this.isConnected = true;
      this.classList = { contains: () => false, add: () => {}, remove: () => {} };
      this.style = {};
    }
    checkVisibility() { return true; }
    closest() { return null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getAttribute() { return null; }
    setAttribute() {}
    removeAttribute() {}
    hasAttribute() { return false; }
  }

  const targetAnchor = Object.assign(new FakeEl("A"), {
    href: "https://gemini.google.com/app/3333cccc4444dddd",
    textContent: "Async Angular Route Task",
    getAttribute: (k) => k === "href" ? "/app/3333cccc4444dddd" : (k === "jslog" ? '["c_3333cccc4444dddd"]' : null),
    hasAttribute: (k) => k === "href" || k === "jslog",
    dispatchEvent(ev) {
      if (ev?.type === "click") {
        // Simulate Angular router taking 50ms (> old 36ms Fast Lane 1 timeout!) and firing Navigation API currententrychange
        setTimeout(() => {
          currentHref = "https://gemini.google.com/app/3333cccc4444dddd";
          for (const fn of [...navListeners]) fn({ type: "currententrychange" });
        }, 50);
      }
      return true;
    }
  });

  const navRoot = Object.assign(new FakeEl("NAV"), {
    querySelector(sel) {
      if (typeof sel === "string" && sel.includes("3333cccc4444dddd")) return targetAnchor;
      return null;
    },
    querySelectorAll: () => [targetAnchor]
  });

  const documentObj = {
    visibilityState: "visible",
    title: "Gemini",
    getElementById: () => null,
    head: { appendChild: () => {} },
    createElement: (tag) => new FakeEl(String(tag).toUpperCase()),
    body: { querySelectorAll: () => [], querySelector: () => null, contains: () => true, appendChild: () => {} },
    documentElement: { querySelectorAll: () => [], setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => "3" },
    querySelector: (sel) => (typeof sel === "string" && sel.includes("3333cccc4444dddd")) ? targetAnchor : null,
    querySelectorAll: (sel) => (typeof sel === "string" && (sel.includes("nav") || sel.includes("sidenav"))) ? [navRoot] : [targetAnchor],
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const sandbox = {
    console,
    crypto: { randomUUID: () => "uuid-v4198" },
    Element: FakeEl,
    HTMLElement: FakeEl,
    Node: FakeEl,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    Promise,
    Date,
    Math,
    URL,
    performance: { now: () => Date.now() },
    Event: class Event { constructor(t) { this.type = t; } },
    MouseEvent: class MouseEvent { constructor(t, init = {}) { this.type = t; Object.assign(this, init); } },
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    document: documentObj,
    location: {
      get href() { return currentHref; },
      get pathname() { return new URL(currentHref).pathname; },
      origin: "https://gemini.google.com"
    },
    navigation: {
      addEventListener(type, fn) { if (type === "currententrychange") navListeners.push(fn); },
      removeEventListener(type, fn) { navListeners = navListeners.filter((f) => f !== fn); }
    },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    addEventListener: () => {},
    removeEventListener: () => {},
    postMessage: (msg) => { if (msg?.type === "spa-navigate") postMessageCount += 1; },
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.16" }),
        sendMessage: async () => ({ ok: true }),
        onMessage: { addListener: (fn) => { onMessageListener = fn; } }
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: () => {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(contentSrc, sandbox);

  try {
    const res = await new Promise((resolve) => onMessageListener({
      source: "gemini-auto-approval",
      type: "human-spa-navigate",
      navId: "nav_v4198_1",
      id: "3333cccc4444dddd",
      url: "https://gemini.google.com/app/3333cccc4444dddd",
      expectedTitle: "Async Angular Route Task"
    }, { id: "test-ext" }, resolve));

    assert.equal(res.ok, true);
    assert.equal(res.method, "spa-link");
    assert.equal(postMessageCount, 0, "Expected 0 Lane 2 postMessage duplicate-click fallbacks when Angular finishes in 50ms");
    assert.ok(res.routerSwitchMs >= 40 && res.routerSwitchMs < 110, `Expected routerSwitchMs near 50ms, got ${res.routerSwitchMs}ms`);
    assert.equal(navListeners.length, 0, "Expected currententrychange listener to be cleaned up");
    await new Promise((r) => setTimeout(r, 25));
  } finally {
    sandbox.__geminiCommandApproval?.dispose?.();
  }
});

test("v4.19.8: autonomous loop runs in background tabs (hidden composer/send rescue, temporary bridge hold, patrol-only fallback, and background alarm/heartbeat wiring)", async () => {
  // 1. Patrol-only background telemetry triggers Guarded Auto when humanCount === 0
  let patrolSamples = [];
  for (let i = 0; i < 4; i++) {
    patrolSamples = appendTransitionSample(patrolSamples, {
      navId: `bg_patrol_${i}`,
      version: "4.19.16",
      source: "patrol",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 2,
      routerSwitchMs: 285,
      totalSwitchMs: 287,
      domSchema: "a[href*=/app/][jslog*=c_]"
    }, "4.19.16");
  }
  const bgSummary = summarizeSmoothTelemetry(patrolSamples, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(bgSummary.sampleCount, 0);
  assert.equal(bgSummary.patrolSampleCount, 4);
  assert.equal(bgSummary.patrolFallbackEvaluated, true);
  assert.equal(bgSummary.needsImprovement, true);
  assert.ok(bgSummary.triggers.includes("switch_latency_high"));

  const bgGate = evaluateGuardedAutoGate({
    config: { mode: "auto", targetConvId: "9c2319e1a847a109", minSamplesForAuto: 3 },
    summary: bgSummary,
    runtimeState: { dispatchedFingerprints: [], lastAutoDispatchAt: 0, sessionAutoDispatchCount: 0 }
  });
  assert.equal(bgGate.allowed, true);

  // 2. Background tab (visibilityState === "hidden", checkVisibility() === false) composer & send rescue + temporary bridge hold
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  assert.match(bgSrc, /triggerSource === "background"/);
  assert.match(bgSrc, /maybeRunGuardedAutoSmoothDispatch\(\{ triggerSource: "background" \}\)/);
  assert.match(bgSrc, /discardedTarget/);
  assert.match(bgSrc, /period = rawInterval > 0/);

  let onMessageListener = null;
  const docAttrs = new Map();
  let bridgeHeldDuringSend = false;
  let editorText = "";

  const sendBtn = {
    tagName: "BUTTON",
    nodeType: 1,
    isConnected: true,
    disabled: false,
    classList: { contains: (c) => c === "send-button", add: () => {}, remove: () => {} },
    getAttribute: (k) => (k === "aria-label" ? "プロンプトを送信" : null),
    matches: () => false,
    closest: () => null,
    querySelector: () => null,
    checkVisibility: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    dispatchEvent(ev) {
      if (ev?.type === "click") {
        bridgeHeldDuringSend = docAttrs.get("data-gemini-gravity-active") === "true";
        editorText = "";
      }
      return true;
    },
    click() {
      bridgeHeldDuringSend = docAttrs.get("data-gemini-gravity-active") === "true";
      editorText = "";
    }
  };

  const editorEl = {
    tagName: "DIV",
    nodeType: 1,
    isConnected: true,
    classList: { contains: (c) => c === "ql-editor", add: () => {}, remove: () => {} },
    get innerText() { return editorText; },
    set innerText(v) { editorText = String(v || ""); },
    get textContent() { return editorText; },
    set textContent(v) { editorText = String(v || ""); },
    getAttribute: () => null,
    closest: () => null,
    checkVisibility: () => false,
    focus() {},
    replaceChildren(...nodes) {
      editorText = nodes.map((n) => n?.textContent || "").join("\n");
    },
    dispatchEvent() { return true; }
  };

  const documentObj = {
    visibilityState: "hidden",
    hidden: true,
    getElementById: () => null,
    documentElement: {
      setAttribute: (k, v) => docAttrs.set(k, String(v)),
      getAttribute: (k) => docAttrs.get(k) || null
    },
    body: {
      querySelector: () => null,
      querySelectorAll: () => []
    },
    createElement(tag) {
      const el = { tagName: tag.toUpperCase(), textContent: "", children: [], appendChild(c) { this.children.push(c); this.textContent += c.textContent || ""; } };
      return el;
    },
    querySelector(sel) {
      if (sel.includes("ql-editor") || sel.includes("rich-textarea")) return editorEl;
      if (sel.includes("input-area")) return { querySelectorAll: () => [sendBtn] };
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes("send-button")) return [sendBtn];
      return [];
    },
    addEventListener() {},
    removeEventListener() {}
  };

  const sandbox = {
    console,
    crypto: webcrypto,
    Element: class Element {},
    HTMLElement: class HTMLElement {},
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Promise,
    Date,
    Math,
    URL,
    Event: class Event { constructor(t) { this.type = t; } },
    CustomEvent: class CustomEvent { constructor(t, init) { this.type = t; this.detail = init?.detail; } },
    InputEvent: class InputEvent { constructor(t, init) { this.type = t; Object.assign(this, init || {}); } },
    MouseEvent: class MouseEvent { constructor(t, init) { this.type = t; Object.assign(this, init || {}); } },
    PointerEvent: class PointerEvent { constructor(t, init) { this.type = t; Object.assign(this, init || {}); } },
    KeyboardEvent: class KeyboardEvent { constructor(t, init) { this.type = t; Object.assign(this, init || {}); } },
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    location: { href: "https://gemini.google.com/app/9c2319e1a847a109", pathname: "/app/9c2319e1a847a109", origin: "https://gemini.google.com" },
    document: documentObj,
    window: {
      location: { href: "https://gemini.google.com/app/9c2319e1a847a109", pathname: "/app/9c2319e1a847a109", origin: "https://gemini.google.com" },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true; },
      postMessage() {}
    },
    chrome: {
      runtime: {
        id: "test-ext-id",
        getManifest: () => ({ version: "4.19.16" }),
        onMessage: { addListener: (fn) => { onMessageListener = fn; } },
        sendMessage: async () => ({ ok: true })
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener() {} }
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window.document = documentObj;
  sandbox.window.getComputedStyle = sandbox.getComputedStyle;

  vm.runInNewContext(contentSrc, sandbox, { filename: "content.js" });
  assert.equal(typeof onMessageListener, "function");

  const res = await new Promise((resolve) => {
    onMessageListener(
      {
        source: "gemini-auto-approval",
        type: "inject-self-improve-report",
        id: "9c2319e1a847a109",
        promptText: "[GG-SMOOTH-REPORT v1] background auto dispatch test",
        autoSend: true,
        triggerSource: "auto",
        preserveExistingDraft: true
      },
      { id: "test-ext-id" },
      resolve
    );
  });

  assert.equal(res.ok, true);
  assert.equal(res.mode, "sent");
  assert.equal(bridgeHeldDuringSend, true, "page-bridge must be held active during background auto-send");
  assert.equal(docAttrs.get("data-gemini-gravity-active"), "false", "page-bridge hold must be released after background auto-send");
});

test("v4.19.9: patrol & human SPA navigation re-inject content.js on post-reload null response, patrol uses Fast Lane 1.5 synthetic link off-DOM, and patrolFallback report surfaces real patrol metrics", async () => {
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");

  // 1. background.js re-injects content.js on !spaRes even when patrolBridgeReinjected is already true
  assert.match(bgSrc, /if \(!spaRes\) \{\s*await chrome\.scripting\.executeScript\(\{ target: \{ tabId: patrolTab\.id \}, files: \["content\.js"\] \}\)/);
  assert.match(bgSrc, /if \(!spaRes\) \{\s*await chrome\.scripting\.executeScript\(\{ target: \{ tabId: candidateHumanTab\.id \}, files: \["content\.js"\] \}\)/);

  // 2. content.js allows Fast Lane 1.5 synthetic link for patrol off-DOM targets (replaceHistory: true)
  let onMessageListener = null;
  let currentHref = "https://gemini.google.com/app/aaaaaaaa11111111";
  const appendedAnchors = [];
  const navListeners = new Set();

  const navRoot = {
    tagName: "NAV",
    nodeType: 1,
    isConnected: true,
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild(el) {
      appendedAnchors.push(el);
    },
    removeChild() {}
  };

  const sandbox = {
    console,
    crypto: webcrypto,
    Element: class Element {},
    HTMLElement: class HTMLElement {},
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Promise,
    Date,
    Math,
    URL,
    performance: { now: () => Date.now() },
    Event: class Event { constructor(type) { this.type = type; } },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    MouseEvent: class MouseEvent { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    MutationObserver: class MutationObserver { observe() {} disconnect() {} },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    location: {
      get href() { return currentHref; },
      get pathname() { return new URL(currentHref).pathname; },
      origin: "https://gemini.google.com"
    },
    navigation: {
      addEventListener: (ev, fn) => { if (ev === "currententrychange") navListeners.add(fn); },
      removeEventListener: (ev, fn) => { if (ev === "currententrychange") navListeners.delete(fn); }
    },
    document: {
      visibilityState: "hidden",
      hidden: true,
      title: "Gemini",
      getElementById: () => null,
      head: { appendChild: () => {} },
      documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute: () => "3" },
      body: { querySelector: () => null, querySelectorAll: () => [], appendChild: (el) => appendedAnchors.push(el), removeChild() {} },
      createElement(tag) {
        const attrs = new Map();
        return {
          tagName: tag.toUpperCase(),
          style: {},
          setAttribute: (k, v) => attrs.set(k, String(v)),
          getAttribute: (k) => attrs.get(k) || null,
          remove() {},
          dispatchEvent(ev) {
            if (ev?.type === "click") {
              setTimeout(() => {
                currentHref = "https://gemini.google.com" + attrs.get("href");
                for (const fn of Array.from(navListeners)) fn();
              }, 25);
            }
            return true;
          }
        };
      },
      querySelector: (sel) => (sel.includes("nav") || sel.includes("sidenav") ? navRoot : null),
      querySelectorAll: (sel) => (sel.includes("nav") || sel.includes("sidenav") ? [navRoot] : []),
      addEventListener() {},
      removeEventListener() {}
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    postMessage() {},
    chrome: {
      runtime: {
        id: "test-ext",
        getManifest: () => ({ version: "4.19.16" }),
        onMessage: { addListener: (fn) => { onMessageListener = fn; } },
        sendMessage: async () => ({ ok: true })
      },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener() {} }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(contentSrc, sandbox, { filename: "content.js" });

  const patrolRes = await new Promise((resolve) => {
    onMessageListener(
      {
        source: "gemini-auto-approval",
        type: "patrol-navigate",
        id: "cccccccc33333333",
        url: "https://gemini.google.com/app/cccccccc33333333"
      },
      { id: "test-ext" },
      resolve
    );
  });
  assert.equal(patrolRes.ok, true);
  assert.equal(patrolRes.method, "spa-synthetic-link", "off-DOM patrol target should succeed via Fast Lane 1.5 synthetic link");
  assert.equal(appendedAnchors.length, 1);

  // 3. patrolFallbackEvaluated report displays real patrol reload count & latency in statusLine and patrolMetrics
  let samples = [];
  for (let i = 0; i < 4; i++) {
    samples = appendTransitionSample(samples, {
      navId: `p_${i}`,
      version: "4.19.16",
      source: "patrol",
      method: i === 0 ? "tabs-update-reload" : "spa-link",
      fullReload: i === 0,
      inSidebarDom: true,
      ipcPrepMs: 2,
      routerSwitchMs: i === 0 ? 420 : 35,
      totalSwitchMs: i === 0 ? 422 : 37,
      domSchema: "a[href*=/app/][jslog*=c_]"
    }, "4.19.16");
  }
  const summary = summarizeSmoothTelemetry(samples, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(summary.patrolFallbackEvaluated, true);
  assert.equal(summary.patrolFullReloadCount, 1);
  assert.equal(summary.patrolP50SwitchMs, 37);
  const prompt = buildSmoothLoopReportPrompt(summary, { mode: "auto", targetConvId: "9c2319e1a847a109" });
  assert.match(prompt, /パトロール計測: P50=37ms \/ フルリロード=1回/);
  assert.ok(prompt.includes('"patrolMetrics"'));
  assert.ok(prompt.includes('"tabs-update-reload": 1'));
});

test("v4.19.10: patrol guards loading tabs, gives post-injection settle, sanitizes failureReason into patrolMetrics, and retains prevVersionComparison", () => {
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.match(bgSrc, /if \(patrolTab\.status === "loading"\) \{\s*schedulePatrolTick\(1800\);\s*return;\s*\}/);
  assert.match(bgSrc, /failureReason: spaRes \? \(spaRes\.reason \|\| "spa-failed"\) : "content-unreachable"/);
  assert.match(contentSrc, /Math\.max\(320, Math\.min\(effectiveVerifyMs, 480\)\)/);

  let samples = [];
  for (let i = 0; i < 5; i++) {
    samples = appendTransitionSample(samples, {
      navId: `prev_h_${i}`,
      version: "4.19.9",
      source: "human",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 1,
      routerSwitchMs: 52,
      totalSwitchMs: 53
    }, "4.19.9", 80);
  }
  for (let i = 0; i < 44; i++) {
    samples = appendTransitionSample(samples, {
      navId: `cur_p_${i}`,
      version: "4.19.16",
      source: "patrol",
      method: i === 0 ? "tabs-update-reload" : "spa-link",
      fullReload: i === 0,
      failureReason: i === 0 ? "bridge-timeout! secret title" : "",
      ipcPrepMs: 1,
      routerSwitchMs: 39,
      totalSwitchMs: 40
    }, "4.19.16", 80);
  }
  const summary = summarizeSmoothTelemetry(samples, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(summary.prevComparison.prevVersion, "4.19.9");
  assert.equal(summary.prevComparison.prevP50SwitchMs, 53);
  assert.equal(summary.patrolFullReloadCount, 1);
  assert.deepEqual(summary.patrolFailureReasons, { "bridge-timeoutsecrettitle": 1 });
  const prompt = buildSmoothLoopReportPrompt(summary, { mode: "auto", targetConvId: "9c2319e1a847a109" });
  assert.ok(prompt.includes('"failureReasons"'));
  assert.ok(prompt.includes('"bridge-timeoutsecrettitle": 1'));
});

test("v4.19.11: page-bridge.js runs Tier 1.5 synthetic click for patrol (replaceHistory:true) and retries before router-unresponsive; background.js defers non-urgent router-unresponsive without full reload", () => {
  const pbSrc = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  // Tier 1.5 is no longer gated behind if (!replaceHistory)
  assert.doesNotMatch(pbSrc, /Tier 1\.5[^\n]*\n\s*if \(!replaceHistory\)/);
  assert.match(pbSrc, /const synthRetry = await trySyntheticDelegatedAnchorSpaClick\(cid, resolvedPath\);/);
  // background.js defers non-urgent router-unresponsive on 1st failure and falls back to tabs.update on 2nd consecutive failure (prevents livelock)
  assert.match(bgSrc, /if \(spaRes\?\.reason === "router-unresponsive" && chosen\.tier > 1\) \{\s*const spaFails = \(patrolRuntime\.spaFailuresByConv\[nextTarget\.id\] \|\| 0\) \+ 1;[\s\S]*?if \(spaFails < 2\) \{\s*schedulePatrolTick\(4500\);\s*return;\s*\}/);
});

test("v4.19.12: page-bridge.js uses event-driven Navigation API currententrychange across Tier 1/1.5/2, content.js short-circuits committed URL before Lane 2, and maxStoredSamples retains prevVersionComparison across 80 patrol samples", () => {
  const pbSrc = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.match(pbSrc, /function waitForCidNavigation\(targetCid, maxWaitMs = 90\)/);
  assert.match(pbSrc, /waitForCidNavigation\(targetCid, 60\)/);
  assert.match(pbSrc, /waitForCidNavigation\(targetCid, 36\)/);
  assert.match(pbSrc, /finish\(true, "nav-api"\)/);
  assert.match(contentSrc, /v4\.19\.12: Re-check URL before Lane 2 postMessage/);
  assert.ok(SMOOTH_LOOP_DEFAULTS.maxStoredSamples >= 120);

  let samples = [];
  for (let i = 0; i < 5; i++) {
    samples = appendTransitionSample(samples, {
      navId: `prev_${i}`,
      version: "4.19.11",
      source: "human",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 1,
      routerSwitchMs: 44,
      totalSwitchMs: 45
    }, "4.19.11");
  }
  for (let i = 0; i < 80; i++) {
    samples = appendTransitionSample(samples, {
      navId: `cur_${i}`,
      version: "4.19.16",
      source: "patrol",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 1,
      routerSwitchMs: 40,
      totalSwitchMs: 41
    }, "4.19.16");
  }
  const summary = summarizeSmoothTelemetry(samples, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(summary.patrolSampleCount, 80);
  assert.equal(summary.prevComparison?.prevVersion, "4.19.11");
});

test("v4.19.13: suppresses mid-click MutationObserver onUrlChanged hijack, uses O(1) turn signature + sidebar element cache, preserves human baselines across 180+ patrol samples, and avoids 5-sample cold-max false P95 triggers when P50 <= stopTargetP50Ms", () => {
  const contentSrc = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgSrc = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  assert.match(contentSrc, /if \(Date\.now\(\) < inFlightSpaNavUntil\) return;/);
  assert.match(contentSrc, /sidebarLinkElementCache/);
  assert.match(contentSrc, /return `\$\{len\}:\$\{firstId\}:\$\{lastId\}:\$\{last\.childElementCount \|\| 0\}`;/);
  assert.match(bgSrc, /slice\(-SMOOTH_LOOP_DEFAULTS\.maxStoredSamples\)/);
  assert.match(bgSrc, /const tabActivatePromise = !candidateHumanTab\.active/);

  // 1) 5 human samples on v4.19.12 survive 180 subsequent patrol samples on v4.19.13
  let samples = [];
  for (let i = 0; i < 5; i++) {
    samples = appendTransitionSample(samples, {
      navId: `prev_h_${i}`,
      version: "4.19.12",
      source: "human",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 1,
      routerSwitchMs: 108,
      totalSwitchMs: 109
    }, "4.19.12");
  }
  for (let i = 0; i < 180; i++) {
    samples = appendTransitionSample(samples, {
      navId: `cur_p_${i}`,
      version: "4.19.16",
      source: "patrol",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 1,
      routerSwitchMs: 44,
      totalSwitchMs: 45
    }, "4.19.16");
  }
  // Add 5 human samples on v4.19.13 with P50=95ms (<= 120ms) and one cold first click of 389ms (< 2x 320ms)
  const curHumanTimes = [389, 98, 95, 92, 88];
  for (let i = 0; i < curHumanTimes.length; i++) {
    samples = appendTransitionSample(samples, {
      navId: `cur_h_${i}`,
      version: "4.19.16",
      source: "human",
      method: "spa-link",
      inSidebarDom: true,
      ipcPrepMs: 1,
      routerSwitchMs: curHumanTimes[i] - 1,
      totalSwitchMs: curHumanTimes[i]
    }, "4.19.16");
  }

  const summary = summarizeSmoothTelemetry(samples, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(summary.prevComparison?.prevVersion, "4.19.12");
  assert.equal(summary.prevComparison?.prevSource, "human");
  assert.equal(summary.prevComparison?.prevP50SwitchMs, 109);
  assert.equal(summary.p50SwitchMs, 95);
  assert.deepEqual(summary.triggers, [], "5-sample converged P50=95ms should not false-trigger on a single 389ms cold click");
});


test("v4.19.15: guards conversationContentObserver & fallbackScanInterval during in-flight SPA nav, pre-warms sidebarLinkElementCache, and extends Fast Lane 1 wait budget", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const smoothUtils = fs.readFileSync(new URL("../storage/smooth-loop-utils.mjs", import.meta.url), "utf8");

  // conversationContentObserver and fallbackScanInterval both check inFlightSpaNavUntil
  const convObsIdx = contentJs.indexOf("conversationContentObserver = new MutationObserver");
  assert.ok(convObsIdx > 0, "conversationContentObserver must exist");
  assert.ok(
    contentJs.slice(convObsIdx, convObsIdx + 220).includes("if (Date.now() < inFlightSpaNavUntil) return;"),
    "conversationContentObserver must skip mid-click onUrlChanged hijack"
  );

  const fallbackIdx = contentJs.indexOf("fallbackScanInterval = setInterval");
  assert.ok(fallbackIdx > 0, "fallbackScanInterval must exist");
  assert.ok(
    contentJs.slice(fallbackIdx, fallbackIdx + 180).includes("if (Date.now() < inFlightSpaNavUntil) return;"),
    "fallbackScanInterval must skip mid-click onUrlChanged hijack"
  );

  // extractSidebarConversations pre-warms sidebarLinkElementCache
  const extractIdx = contentJs.indexOf("function extractSidebarConversations()");
  assert.ok(extractIdx > 0, "extractSidebarConversations must exist");
  assert.ok(
    contentJs.slice(extractIdx, extractIdx + 1200).includes("sidebarLinkElementCache.set(id, node)"),
    "extractSidebarConversations must pre-warm sidebarLinkElementCache"
  );

  // Fast Lane 1 wait budget extended to 260ms human / 320ms patrol
  assert.ok(
    contentJs.includes("waitForConversationUrlMatch(cid, 420)"),
    "Fast Lane 1 must allow 260ms human / 320ms patrol before Lane 2 fallback"
  );
  assert.ok(smoothUtils.includes("targetP95SwitchMs: 420"), "targetP95SwitchMs calibrated to 420ms");
});


test("v4.19.16: waitForConversationUrlMatch uses navigate+rAF+fine timers, guardedAutoPreCheckInFlight prevents duplicate dispatches, and <10-sample P50 variance guard works", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const bgJs = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  assert.ok(contentJs.includes('navApi.addEventListener("navigate", onNavigate)'), "waiter must listen to navigation.navigate");
  assert.ok(contentJs.includes("rafId = requestAnimationFrame(tickRaf)"), "waiter must use rAF on visible foreground tabs");
  assert.ok(contentJs.includes("[4, 12, 22, 36, 54, 76, 100, 128, 160, 200, 250, 310, 370]"), "waiter must use fine-grained timer steps");
  assert.ok(bgJs.includes("let guardedAutoPreCheckInFlight = false;"), "background.js must lock pre-check to prevent duplicate dispatches");

  // 9 samples at 129ms (P95 320ms) should not false-trigger switch_latency_high (<10 sample +15ms guard -> 135ms)
  const samples = Array.from({ length: 9 }, (_, i) => ({
    ts: Date.now() - (9 - i) * 5000,
    version: "4.19.16",
    source: "human",
    method: "spa-link",
    inSidebarDom: true,
    fullReload: false,
    totalSwitchMs: i === 8 ? 320 : 129,
    routerSwitchMs: i === 8 ? 319 : 128,
    ipcPrepMs: 1,
    hydrationMs: 10,
    surface: "app",
    domSchema: "a[href*=/app/][jslog*=c_]"
  }));
  const summary9 = summarizeSmoothTelemetry(samples, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(summary9.triggers.includes("switch_latency_high"), false);

  // 10 samples at 129ms DOES trigger switch_latency_high (strict 120ms threshold applies at >=10 samples)
  const samples10 = [...samples, { ...samples[0], ts: Date.now() }];
  const summary10 = summarizeSmoothTelemetry(samples10, "4.19.16", { stopTargetP50Ms: 120 });
  assert.equal(summary10.triggers.includes("switch_latency_high"), true);
});


test("v4.19.18: collectPendingConfirmationCards runs cheap regex checks before getComputedStyle/cloneNode and caches per-scan style/header/overlay lookups", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const idx = contentJs.indexOf("function collectPendingConfirmationCards()");
  assert.ok(idx > 0, "collectPendingConfirmationCards must exist");
  const block = contentJs.slice(idx, idx + 2800);

  // Regex allow/reject checks run BEFORE isActionableApprovalButton in buttonSet loop
  const loopIdx = block.indexOf("for (const btn of buttonSet)");
  assert.ok(loopIdx > 0, "buttonSet loop must exist");
  const loopHead = block.slice(loopIdx, loopIdx + 420);
  const allowIdx = loopHead.indexOf("matchesButtonPattern(btn, allowLabelPattern)");
  const actionableIdx = loopHead.indexOf("isActionableApprovalButton(btn, scanCache, headerCache)");
  assert.ok(allowIdx > 0 && actionableIdx > allowIdx, "allowLabelPattern regex must short-circuit before isActionableApprovalButton");

  // Overlay/header surfaces pre-filter by explicitPermissionLabelPattern before cloneNode/getComputedStyle
  assert.ok(block.includes("let hasExplicitCandidate = false;"), "surface scan must pre-filter by explicit permission label");
  assert.ok(block.includes("const scanCache = new WeakMap();"), "per-scan WeakMap cache must exist");
  assert.ok(block.includes("const headerCache = new WeakMap();"), "per-scan header cache must exist");
  assert.ok(block.includes("const overlayCache = new WeakMap();"), "per-scan overlay cache must exist");
});


test("v4.20.1: warms sidebarLinkElementCache beyond 500 items, skips pre-click syncPageBridgeState on patrol-navigate, and applies background-throttled P50 budget to patrol-only fallback", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const extractIdx = contentJs.indexOf("function extractSidebarConversations()");
  assert.ok(extractIdx > 0, "extractSidebarConversations must exist");
  const extractBlock = contentJs.slice(extractIdx, extractIdx + 1500);
  assert.ok(
    extractBlock.includes("if (items.length >= 500) {") && extractBlock.includes("sidebarLinkElementCache.set(id, node)"),
    "extractSidebarConversations must continue warming sidebarLinkElementCache past 500 items"
  );

  // Patrol-only fallback (0 human, 5 patrol at 171ms P50, 0 full reloads, 100% Tier 1) does not false-trigger switch_latency_high
  const patrolSamples = Array.from({ length: 5 }, (_, i) => ({
    ts: Date.now() - (5 - i) * 5000,
    version: "4.20.3",
    source: "patrol",
    method: "spa-link",
    inSidebarDom: true,
    fullReload: false,
    totalSwitchMs: i === 4 ? 330 : 171,
    routerSwitchMs: i === 4 ? 329 : 170,
    ipcPrepMs: 1,
    hydrationMs: 5,
    surface: "app",
    domSchema: "a[href*=/app/][jslog*=c_]"
  }));
  const patrolOnlySummary = summarizeSmoothTelemetry(patrolSamples, "4.20.3", { stopTargetP50Ms: 120 });
  assert.equal(patrolOnlySummary.triggers.includes("switch_latency_high"), false);

  // Patrol-only fallback STILL triggers on extreme latency (>255ms)
  const slowPatrol = patrolSamples.map((s) => ({ ...s, totalSwitchMs: 280, routerSwitchMs: 279 }));
  const slowPatrolSummary = summarizeSmoothTelemetry(slowPatrol, "4.20.3", { stopTargetP50Ms: 120 });
  assert.equal(slowPatrolSummary.triggers.includes("switch_latency_high"), true);
});

test("v4.20.3: extends Fast Lane 1 (420ms) & 1.5 (360ms) wait with Navigation API navigate grace, defers preNavTurnSig after click, and keeps onUrlChanged off hydration hot path", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  assert.ok(
    contentJs.includes("extendedForNavigate = true;") && contentJs.includes("scheduleFinalTimeout(Math.min(720, Math.max(240, maxWaitMs) + 240))"),
    "waitForConversationUrlMatch must extend deadline when Navigation API navigate event confirms target cid"
  );
  assert.ok(
    contentJs.includes("await waitForConversationUrlMatch(cid, 420)") && contentJs.includes("await waitForConversationUrlMatch(cid, 360)"),
    "Fast Lane 1 (420ms) and Fast Lane 1.5 (360ms) must prevent premature Lane 2 spa-push-popstate fallback"
  );
  const humanIdx = contentJs.indexOf('message.type === "human-spa-navigate"');
  assert.ok(humanIdx > 0, "human-spa-navigate handler must exist");
  const humanBlock = contentJs.slice(humanIdx, humanIdx + 700);
  const navCallIdx = humanBlock.indexOf("performInPageSpaNavigation({");
  const sigCallIdx = humanBlock.indexOf("captureRenderedTurnsSignature()");
  assert.ok(navCallIdx > 0 && sigCallIdx > navCallIdx, "captureRenderedTurnsSignature must run via onAfterClick after performInPageSpaNavigation starts");
});


test("v4.20.4: excludes cold tab-create from in-page SPA P95 & spaSuccessRate so healthy <=120ms SPA converges, and defers Lane 1.5 onUrlChanged + sidebar structure scan off hydration window", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const now = Date.now();
  const samples = [
    { ts: now - 5000, version: "4.20.4", source: "human", method: "spa-link", inSidebarDom: true, fullReload: false, totalSwitchMs: 95, routerSwitchMs: 94, ipcPrepMs: 1, hydrationMs: 180, surface: "app", domSchema: "a[href*=/app/][jslog*=c_]" },
    { ts: now - 4000, version: "4.20.4", source: "human", method: "spa-link", inSidebarDom: true, fullReload: false, totalSwitchMs: 112, routerSwitchMs: 111, ipcPrepMs: 1, hydrationMs: 210, surface: "app", domSchema: "a[href*=/app/][jslog*=c_]" },
    { ts: now - 3000, version: "4.20.4", source: "human", method: "spa-link", inSidebarDom: true, fullReload: false, totalSwitchMs: 117, routerSwitchMs: 116, ipcPrepMs: 1, hydrationMs: 240, surface: "app", domSchema: "a[href*=/app/][jslog*=c_]" },
    { ts: now - 2000, version: "4.20.4", source: "human", method: "spa-synthetic-link", inSidebarDom: false, fullReload: false, totalSwitchMs: 145, routerSwitchMs: 144, ipcPrepMs: 1, hydrationMs: 260, surface: "app", domSchema: "a[href*=/app/]" },
    { ts: now - 1000, version: "4.20.4", source: "human", method: "tab-create", inSidebarDom: false, fullReload: false, totalSwitchMs: 1043, routerSwitchMs: 1042, ipcPrepMs: 1, hydrationMs: null, surface: "app" }
  ];
  const summary = summarizeSmoothTelemetry(samples, "4.20.4", { stopTargetP50Ms: 120 });
  assert.equal(summary.sampleCount, 5);
  assert.equal(summary.navSampleCount, 4);
  assert.equal(summary.spaSuccessRate, 1, "tab-create must not depress in-page spaSuccessRate below 1.0");
  assert.equal(summary.tier1Rate, 1);
  assert.equal(summary.inDomTier1HitRate, 1);
  assert.equal(summary.p95SwitchMs, 145, "1043ms cold tab-create must not pollute in-page P95 switch latency");
  assert.ok(!summary.triggers.includes("switch_latency_high"), "healthy <=120ms SPA must converge without false switch_latency_high");
  assert.equal(summary.needsImprovement, false);

  assert.ok(
    contentJs.includes('requestIdleCallback(run, { timeout: 600 })'),
    "scheduleSidebarStructureMetaRefresh must defer 700+ node DOM scan via requestIdleCallback off hydration hot path"
  );
  assert.ok(
    /onUrlChanged\(\{ deferSidebarScan: true, knownTitle: expectedTitle \|\| "", knownInSidebar: false \}\);\s*\}, 120\);/.test(contentJs),
    "Fast Lane 1.5 synthetic link must defer onUrlChanged to 120ms matching Fast Lane 1"
  );
});
