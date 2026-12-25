import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import { test } from "node:test";
import {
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
      focus() {},
      getAttribute: () => null,
      setAttribute: () => {},
      hasAttribute: () => false,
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
  sendBtn.dispatchEvent = (ev) => {
    if (ev.type === "click") sendBtnClicks += 1;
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
        getManifest: () => ({ version: "4.19.2" }),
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

  // 1) Busy streaming guard blocks overwrite
  stopBtnVisible = true;
  const busyRes = await callMsg({
    source: "gemini-auto-approval",
    type: "inject-self-improve-report",
    id: "9c2319e1a847a109",
    promptText: "line1\nline2",
    autoSend: false
  });
  assert.equal(busyRes.ok, false);
  assert.equal(busyRes.busy, true);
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

  assert.equal(manifest.version, "4.19.2");
  assert.equal(pkg.version, "4.19.2");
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
