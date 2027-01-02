import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const bridgeSrc = fs.readFileSync(new URL("../page-bridge.js", import.meta.url), "utf8");

function createDomSandbox({
  hidden = true,
  activeAttr = "true",
  gravityActiveAttr = "true",
  initialNow = 1_000_000
} = {}) {
  let fakeNow = initialNow;
  const attrs = new Map();
  if (activeAttr !== null) attrs.set("data-gemini-permissions-active", activeAttr);
  if (gravityActiveAttr !== null) attrs.set("data-gemini-gravity-active", gravityActiveAttr);

  const windowListeners = new Map();
  const documentListeners = new Map();
  const listenerAddCounts = { window: new Map(), document: new Map() };
  const postedMessages = [];
  const ioNativeInstances = [];
  const roNativeInstances = [];
  let nativeFetchCalls = 0;
  let nativeXhrOpenCalls = 0;
  let nativeXhrSendCalls = 0;

  function addListener(store, countStore, type, fn) {
    const arr = store.get(type) || [];
    arr.push(fn);
    store.set(type, arr);
    countStore.set(type, (countStore.get(type) || 0) + 1);
  }
  function removeListener(store, type, fn) {
    const arr = store.get(type) || [];
    store.set(type, arr.filter((x) => x !== fn));
  }
  function dispatch(store, ev) {
    const arr = store.get(ev.type) || [];
    let stopped = false;
    ev.stopImmediatePropagation = () => { stopped = true; };
    for (const fn of Array.from(arr)) {
      fn(ev);
      if (stopped) break;
    }
    return !ev.defaultPrevented;
  }

  function Document() {}
  Document.prototype = {};
  Object.defineProperty(Document.prototype, "hidden", {
    configurable: true,
    enumerable: true,
    get() { return hidden; }
  });
  Object.defineProperty(Document.prototype, "webkitHidden", {
    configurable: true,
    enumerable: true,
    get() { return hidden; }
  });
  Object.defineProperty(Document.prototype, "visibilityState", {
    configurable: true,
    enumerable: true,
    get() { return hidden ? "hidden" : "visible"; }
  });
  Object.defineProperty(Document.prototype, "webkitVisibilityState", {
    configurable: true,
    enumerable: true,
    get() { return hidden ? "hidden" : "visible"; }
  });
  Document.prototype.hasFocus = () => !hidden;

  function XMLHttpRequest() {
    this.status = 200;
    this.responseType = "text";
    this.responseText = "";
    this.responseURL = "";
    this._listeners = new Map();
  }
  XMLHttpRequest.prototype.open = function open() {
    nativeXhrOpenCalls += 1;
  };
  XMLHttpRequest.prototype.send = function send() {
    nativeXhrSendCalls += 1;
  };
  XMLHttpRequest.prototype.addEventListener = function addEventListener(t, fn) {
    const arr = this._listeners.get(t) || [];
    arr.push(fn);
    this._listeners.set(t, arr);
  };

  class FakeNativeIO {
    constructor(cb, options = {}) {
      this._cb = cb;
      this.root = options.root ?? null;
      this.rootMargin = options.rootMargin ?? "0px";
      this.thresholds = options.thresholds ?? [0];
      this.scrollMargin = "0px";
      this.observed = new Set();
      this.disconnected = false;
      ioNativeInstances.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() { this.disconnected = true; this.observed.clear(); }
    takeRecords() { return []; }
    emit(entries) { this._cb(entries, this); }
  }

  class FakeNativeRO {
    constructor(cb) {
      this._cb = cb;
      this.observed = new Set();
      this.disconnected = false;
      roNativeInstances.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() { this.disconnected = true; this.observed.clear(); }
    emit(entries) { this._cb(entries, this); }
  }

  class FakeDate extends Date {
    static now() { return fakeNow; }
  }

  const docEl = {
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k)
  };

  const documentInst = Object.create(Document.prototype);
  Object.assign(documentInst, {
    documentElement: docEl,
    head: { tagName: "HEAD" },
    body: { tagName: "BODY" },
    title: "Google Gemini",
    addEventListener: (t, fn) => addListener(documentListeners, listenerAddCounts.document, t, fn),
    removeEventListener: (t, fn) => removeListener(documentListeners, t, fn),
    dispatchEvent: (ev) => dispatch(documentListeners, ev),
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const sandbox = {
    location: {
      origin: "https://gemini.google.com",
      href: "https://gemini.google.com/app/test_conv",
      pathname: "/app/test_conv"
    },
    history: { state: {}, pushState() {}, replaceState() {} },
    navigator: { onLine: true, locks: null },
    document: documentInst,
    Document,
    XMLHttpRequest,
    MutationObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: FakeNativeIO,
    ResizeObserver: FakeNativeRO,
    MouseEvent: class { constructor(t) { this.type = t; } },
    PopStateEvent: class { constructor(t) { this.type = t; } },
    Event: class { constructor(t, o) { this.type = t; this.bubbles = Boolean(o?.bubbles); } },
    FocusEvent: class { constructor(t, o) { this.type = t; this.bubbles = Boolean(o?.bubbles); } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    URL,
    WeakSet,
    WeakMap,
    Set,
    Map,
    Date: FakeDate,
    Math,
    Number,
    Array,
    Object,
    Promise,
    TypeError,
    innerWidth: 1280,
    innerHeight: 900,
    scrollX: 0,
    scrollY: 0,
    performance: { now: () => fakeNow },
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    queueMicrotask,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    fetch: async (url) => {
      nativeFetchCalls += 1;
      const body = ")]}'\n64\n[[\"wrb.fr\",\"MaZiqc\",\"[]\",null,null,null,\"generic\"]]\n";
      return {
        ok: true,
        status: 200,
        redirected: false,
        url,
        clone: () => ({ text: async () => body })
      };
    },
    postMessage: (msg) => postedMessages.push(msg),
    addEventListener: (t, fn) => addListener(windowListeners, listenerAddCounts.window, t, fn),
    removeEventListener: (t, fn) => removeListener(windowListeners, t, fn),
    dispatchEvent: (ev) => dispatch(windowListeners, ev)
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  return {
    sandbox,
    attrs,
    docEl,
    ioNativeInstances,
    roNativeInstances,
    postedMessages,
    listenerAddCounts,
    advanceTime: (ms) => { fakeNow += ms; },
    getFetchCalls: () => nativeFetchCalls,
    getXhrCounts: () => ({ open: nativeXhrOpenCalls, send: nativeXhrSendCalls }),
    setHidden: (val) => { hidden = val; },
    emitWakeup: () => sandbox.dispatchEvent(new sandbox.Event("gemini-gravity:wakeup")),
    runBridge: () => vm.runInNewContext(bridgeSrc, sandbox)
  };
}

test("PatchedIntersectionObserver: 初回 isIntersecting: false で永久ロックせず、裏タブ wakeup とスクロール変化で再フラッシュし 180ms スロットルが効く", async () => {
  const env = createDomSandbox({ hidden: true });
  env.runBridge();

  const scroller = {
    tagName: "INFINITE-SCROLLER",
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: 4000,
    clientHeight: 800,
    parentElement: null
  };
  let rect = { x: 0, y: 1200, top: 1200, left: 0, right: 800, bottom: 1300, width: 800, height: 100 };
  const target = {
    isConnected: true,
    parentElement: scroller,
    getBoundingClientRect: () => rect
  };

  const received = [];
  const io = new env.sandbox.IntersectionObserver((entries) => {
    for (const e of entries) received.push(e.isIntersecting);
  }, { root: scroller });
  io.observe(target);

  // 1) ネイティブ IO が初回 isIntersecting: false で発火してもロックされないこと
  const nativeIo = env.ioNativeInstances[0];
  nativeIo.emit([{ target, isIntersecting: false }]);
  assert.deepEqual(received, [false]);

  // 初回マイクロタスクフラッシュで合成 isIntersecting: true が送られる
  await Promise.resolve();
  assert.deepEqual(received, [false, true]);

  // 2) 180ms 未満の wakeup 連打はスロットルで抑止される
  env.advanceTime(100);
  env.emitWakeup();
  assert.deepEqual(received, [false, true]);

  // 3) 180ms 経過 + 裏タブスクロール後に wakeup すると再び合成 isIntersecting: true が発火する
  scroller.scrollTop = 3200;
  rect = { x: 0, y: 400, top: 400, left: 0, right: 800, bottom: 500, width: 800, height: 100 };
  env.advanceTime(120); // 合計 220ms
  env.emitWakeup();
  assert.deepEqual(received, [false, true, true]);

  // 4) ネイティブ IO が isIntersecting: true を確定通知した後は、静止状態での wakeup で重複発火しない
  nativeIo.emit([{ target, isIntersecting: true }]);
  env.advanceTime(500);
  env.emitWakeup();
  assert.deepEqual(received, [false, true, true, true]);

  // 5) その後再び isIntersecting: false に戻れば、wakeup で再フラッシュ可能になる
  nativeIo.emit([{ target, isIntersecting: false }]);
  env.advanceTime(250);
  env.emitWakeup();
  assert.deepEqual(received, [false, true, true, true, false, true]);

  // 6) 再入 wakeup をコールバック内で発火してもスロットルにより無限ループしない
  let reentrantCount = 0;
  const target2 = {
    isConnected: true,
    parentElement: scroller,
    getBoundingClientRect: () => rect
  };
  const io2 = new env.sandbox.IntersectionObserver((entries) => {
    reentrantCount += entries.length;
    if (reentrantCount < 5) env.emitWakeup();
  });
  io2.observe(target2);
  await Promise.resolve();
  assert.equal(reentrantCount, 1);

  // 7) 監視オフ (data-gemini-gravity-active="false") では合成通知されない
  env.attrs.set("data-gemini-gravity-active", "false");
  env.attrs.set("data-gemini-permissions-active", "false");
  env.advanceTime(500);
  const beforeOff = received.length;
  env.emitWakeup();
  assert.equal(received.length, beforeOff);

  // 8) 切断済みターゲットは自動削除される
  env.attrs.set("data-gemini-gravity-active", "true");
  target.isConnected = false;
  env.advanceTime(500);
  env.emitWakeup();
  assert.equal(received.length, beforeOff);
});

test("PatchedResizeObserver: 初回 0x0 通知だけで永久ロックせず、wakeup 時の実サイズ変化やフォールバック未通知を再フラッシュする", async () => {
  const env = createDomSandbox({ hidden: true });
  env.runBridge();

  let rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  const target = {
    isConnected: true,
    getBoundingClientRect: () => rect
  };

  const sizes = [];
  const ro = new env.sandbox.ResizeObserver((entries) => {
    for (const e of entries) {
      const box = e.borderBoxSize?.[0] || { inlineSize: e.contentRect.width, blockSize: e.contentRect.height };
      sizes.push(`${box.inlineSize}x${box.blockSize}`);
    }
  });
  ro.observe(target);

  // 1) ネイティブが 0x0 を返してもロックされず、フォールバック 800x600 が合成される
  const nativeRo = env.roNativeInstances[0];
  nativeRo.emit([{
    target,
    contentRect: rect,
    borderBoxSize: [{ inlineSize: 0, blockSize: 0 }]
  }]);
  await Promise.resolve();
  assert.deepEqual(sizes, ["0x0", "800x600"]);

  // 2) 180ms 未満の wakeup はスロットルされる
  rect = { x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 320, width: 420, height: 320 };
  env.advanceTime(80);
  env.emitWakeup();
  assert.deepEqual(sizes, ["0x0", "800x600"]);

  // 3) 180ms 経過後の wakeup で実サイズ 420x320 が再フラッシュされる
  env.advanceTime(150); // 合計 230ms
  env.emitWakeup();
  assert.deepEqual(sizes, ["0x0", "800x600", "420x320"]);

  // 4) ネイティブで実サイズ 420x320 通知済み・変化なしの場合は重複通知されない
  nativeRo.emit([{
    target,
    contentRect: rect,
    borderBoxSize: [{ inlineSize: 420, blockSize: 320 }]
  }]);
  env.advanceTime(300);
  env.emitWakeup();
  assert.deepEqual(sizes, ["0x0", "800x600", "420x320", "420x320"]);

  // 5) さらに実サイズが 420x640 に変化すれば wakeup で再フラッシュされる
  rect = { x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 640, width: 420, height: 640 };
  env.advanceTime(250);
  env.emitWakeup();
  assert.deepEqual(sizes, ["0x0", "800x600", "420x320", "420x320", "420x640"]);
});

test("ホットスワップ: 再注入時に SPA ブリッジをクリーン dispose し、ネイティブ API とイベントリスナーを絶対に二重ラップしない", async () => {
  const env = createDomSandbox({ hidden: true });

  // 旧タブの v3 (revision なし) SPA ブリッジを模擬して dispose() 呼び出しを検証
  let oldSpaDisposeCalls = 0;
  env.sandbox.__geminiPermissionsSpaNavBridge = {
    version: 3,
    bootId: "keep1234",
    dispose() {
      oldSpaDisposeCalls += 1;
    }
  };

  // 1 回目の注入（v3 / spa rev 1 導入）
  env.runBridge();
  assert.equal(oldSpaDisposeCalls, 1, "旧 SPA ブリッジが dispose されること");
  assert.equal(env.sandbox.__geminiPermissionsSpaNavBridge.version, 3);
  assert.equal(env.sandbox.__geminiPermissionsSpaNavBridge.revision, 1);
  assert.equal(env.sandbox.__geminiPermissionsSpaNavBridge.bootId, "keep1234");
  assert.equal(env.attrs.get("data-gg-spa-bridge"), "3");
  assert.equal(env.attrs.get("data-gg-spa-bridge-rev"), "1");
  assert.equal(env.attrs.get("data-gg-core-bridge"), "3");
  assert.equal(env.sandbox.__geminiPermissionsPageBridge.version, 3);
  assert.equal(env.sandbox.__geminiPermissionsPageBridge.swapCount, 0);

  // 初回ラッパー参照を記録
  const w = env.sandbox;
  const firstFetch = w.fetch;
  const firstXhrOpen = w.XMLHttpRequest.prototype.open;
  const firstXhrSend = w.XMLHttpRequest.prototype.send;
  const firstRaf = w.requestAnimationFrame;
  const firstCancelRaf = w.cancelAnimationFrame;
  const firstIO = w.IntersectionObserver;
  const firstRO = w.ResizeObserver;
  const firstHiddenGet = Object.getOwnPropertyDescriptor(w.Document.prototype, "hidden").get;
  const firstVisGet = Object.getOwnPropertyDescriptor(w.Document.prototype, "visibilityState").get;
  const firstHasFocus = w.Document.prototype.hasFocus;
  const firstWakeupAddCount = env.listenerAddCounts.window.get("gemini-gravity:wakeup");
  const firstVisAddCount = env.listenerAddCounts.document.get("visibilitychange");

  // 再注入前から存在する IO インスタンスを用意
  const target = {
    isConnected: true,
    parentElement: null,
    getBoundingClientRect: () => ({ x: 0, y: 100, top: 100, left: 0, right: 300, bottom: 200, width: 300, height: 100 })
  };
  const ioEvents = [];
  const existingIo = new w.IntersectionObserver((entries) => {
    ioEvents.push(...entries.map((e) => e.isIntersecting));
  });
  existingIo.observe(target);
  env.ioNativeInstances[0].emit([{ target, isIntersecting: false }]);
  await Promise.resolve();
  assert.deepEqual(ioEvents, [false, true]);

  // 同一バージョン・同一リビジョン再注入は冪等（余計なスワップなし）
  env.runBridge();
  assert.equal(w.__geminiPermissionsPageBridge.swapCount, 0);

  // ビルド更新後を模擬して coreBridge.version / spaBridge.revision を古い値へ戻し再注入
  const prevSpaDispose = w.__geminiPermissionsSpaNavBridge.dispose;
  let swappedSpaDisposed = 0;
  w.__geminiPermissionsSpaNavBridge.dispose = () => {
    swappedSpaDisposed += 1;
    prevSpaDispose();
  };
  w.__geminiPermissionsSpaNavBridge.revision = 0;
  w.__geminiPermissionsPageBridge.version = 2;

  env.runBridge();

  assert.equal(swappedSpaDisposed, 1, "ホットスワップ時に直前の SPA ブリッジが dispose されること");
  assert.equal(w.__geminiPermissionsPageBridge.version, 3);
  assert.equal(w.__geminiPermissionsPageBridge.swapCount, 1, "デリゲート impl の差し替え回数が記録されること");

  // ネイティブ API が一切二重ラップされていないことを厳密検証
  assert.equal(w.fetch, firstFetch);
  assert.equal(w.XMLHttpRequest.prototype.open, firstXhrOpen);
  assert.equal(w.XMLHttpRequest.prototype.send, firstXhrSend);
  assert.equal(w.requestAnimationFrame, firstRaf);
  assert.equal(w.cancelAnimationFrame, firstCancelRaf);
  assert.equal(w.IntersectionObserver, firstIO);
  assert.equal(w.ResizeObserver, firstRO);
  assert.equal(Object.getOwnPropertyDescriptor(w.Document.prototype, "hidden").get, firstHiddenGet);
  assert.equal(Object.getOwnPropertyDescriptor(w.Document.prototype, "visibilityState").get, firstVisGet);
  assert.equal(w.Document.prototype.hasFocus, firstHasFocus);

  // イベントリスナーの二重登録ゼロ
  assert.equal(env.listenerAddCounts.window.get("gemini-gravity:wakeup"), firstWakeupAddCount);
  assert.equal(env.listenerAddCounts.document.get("visibilitychange"), firstVisAddCount);

  // ホットスワップ後の existingIo でも pulse() が最新実装で動作する
  env.advanceTime(300);
  w.__geminiPermissionsPageBridge.pulse();
  assert.deepEqual(ioEvents, [false, true, true]);

  // fetch が二重呼び出し・二重 rpc-response 送信を起こさないこと
  await w.fetch("https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=MaZiqc");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(env.getFetchCalls(), 1);
  assert.equal(env.postedMessages.filter((m) => m?.type === "rpc-response").length, 1);

  // XHR も二重呼び出しされず 1 回のみネイティブに委譲されること
  const xhr = new w.XMLHttpRequest();
  xhr.open("POST", "https://gemini.google.com/_/BardChatUi/data/batchexecute");
  xhr.send("body");
  assert.deepEqual(env.getXhrCounts(), { open: 1, send: 1 });
});

test("旧 v2 ブリッジ（デリゲート未生成）注入済みタブへの再注入でネイティブ API を二重ラップしない", () => {
  const env = createDomSandbox({ hidden: true });
  const w = env.sandbox;

  // 旧 v2 ブリッジ（__geminiPermissionsCoreDelegate なし）が事前導入されている状態を模擬
  const legacyBridge = { version: 2, navigateSpa: null };
  w.__geminiPermissionsPageBridge = legacyBridge;

  let oldSpaDisposeCalls = 0;
  w.__geminiPermissionsSpaNavBridge = {
    version: 3,
    bootId: "legacy99",
    dispose() {
      oldSpaDisposeCalls += 1;
    }
  };

  // 注入前の API 参照とリスナー数を記録
  const beforeRaf = w.requestAnimationFrame;
  const beforeIO = w.IntersectionObserver;
  const beforeRO = w.ResizeObserver;
  const beforeFetch = w.fetch;
  const beforeXhrOpen = w.XMLHttpRequest.prototype.open;
  const beforeXhrSend = w.XMLHttpRequest.prototype.send;
  const beforeHiddenGet = Object.getOwnPropertyDescriptor(w.Document.prototype, "hidden").get;
  const beforeDocVisCount = env.listenerAddCounts.document.get("visibilitychange") || 0;
  const beforeWinVisCount = env.listenerAddCounts.window.get("visibilitychange") || 0;

  env.runBridge();

  // コア側のラッパーは積み増さず、ネイティブ（既存 v2 ラッパー）参照を一切変更しないこと
  assert.equal(w.requestAnimationFrame, beforeRaf);
  assert.equal(w.IntersectionObserver, beforeIO);
  assert.equal(w.ResizeObserver, beforeRO);
  assert.equal(w.fetch, beforeFetch);
  assert.equal(w.XMLHttpRequest.prototype.open, beforeXhrOpen);
  assert.equal(w.XMLHttpRequest.prototype.send, beforeXhrSend);
  assert.equal(Object.getOwnPropertyDescriptor(w.Document.prototype, "hidden").get, beforeHiddenGet);
  assert.equal(env.listenerAddCounts.document.get("visibilitychange") || 0, beforeDocVisCount);
  assert.equal(env.listenerAddCounts.window.get("visibilitychange") || 0, beforeWinVisCount);
  assert.equal(w.__geminiPermissionsCoreDelegate, undefined);
  assert.equal(w.__geminiPermissionsPageBridge, legacyBridge);
  assert.equal(w.__geminiPermissionsPageBridge.version, 2);

  // SPA ブリッジのみクリーン dispose のうえ最新へ更新され、legacyBridge.navigateSpa 参照も最新化されること
  assert.equal(oldSpaDisposeCalls, 1);
  assert.equal(w.__geminiPermissionsSpaNavBridge.version, 3);
  assert.equal(w.__geminiPermissionsSpaNavBridge.revision, 1);
  assert.equal(legacyBridge.navigateSpa, w.__geminiPermissionsSpaNavBridge.navigateSpa);
});
