(() => {
  const bridgeKey = "__geminiPermissionsPageBridge";
  if (globalThis[bridgeKey]) return;

  const bootStartedAt = Date.now();
  const bootGraceMs = 15_000;
  const activeAttr = "data-gemini-permissions-active";
  const wakeupEventName = "gemini-permissions:wakeup";

  const nativeHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, "hidden");
  const nativeVisDesc = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState");
  const nativeWebkitHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, "webkitHidden");
  const nativeWebkitVisDesc = Object.getOwnPropertyDescriptor(Document.prototype, "webkitVisibilityState");
  const nativeHasFocus = Document.prototype.hasFocus;
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const nativeCancelRaf = window.cancelAnimationFrame.bind(window);
  const NativeIntersectionObserver = window.IntersectionObserver;
  const NativeResizeObserver = window.ResizeObserver;

  const syntheticEvents = new WeakSet();
  const activeIOInstances = new Set();
  const activeROInstances = new Set();

  function isNativelyHidden() {
    try {
      return nativeHiddenDesc?.get ? Boolean(nativeHiddenDesc.get.call(document)) : false;
    } catch {
      return false;
    }
  }

  function isEmulationActive() {
    const attr = document.documentElement?.getAttribute(activeAttr);
    if (attr === "true") return true;
    if (attr === "false") return false;
    // 裏タブで新規起動した直後（content.js 設定反映前）の初期ハイドレーション凍結を防ぐ
    return (Date.now() - bootStartedAt) < bootGraceMs;
  }

  // 1. Page Visibility & Focus エミュレーション（裏タブや背面ウィンドウでも Gemini Web の通信・描画を止めない）
  if (nativeHiddenDesc?.configurable) {
    Object.defineProperty(Document.prototype, "hidden", {
      configurable: true,
      enumerable: true,
      get() {
        if (this === document && isEmulationActive()) return false;
        return nativeHiddenDesc.get ? nativeHiddenDesc.get.call(this) : false;
      }
    });
  }

  if (nativeWebkitHiddenDesc?.configurable) {
    Object.defineProperty(Document.prototype, "webkitHidden", {
      configurable: true,
      enumerable: true,
      get() {
        if (this === document && isEmulationActive()) return false;
        return nativeWebkitHiddenDesc.get ? nativeWebkitHiddenDesc.get.call(this) : false;
      }
    });
  }

  if (nativeVisDesc?.configurable) {
    Object.defineProperty(Document.prototype, "visibilityState", {
      configurable: true,
      enumerable: true,
      get() {
        if (this === document && isEmulationActive()) return "visible";
        return nativeVisDesc.get ? nativeVisDesc.get.call(this) : "visible";
      }
    });
  }

  if (nativeWebkitVisDesc?.configurable) {
    Object.defineProperty(Document.prototype, "webkitVisibilityState", {
      configurable: true,
      enumerable: true,
      get() {
        if (this === document && isEmulationActive()) return "visible";
        return nativeWebkitVisDesc.get ? nativeWebkitVisDesc.get.call(this) : "visible";
      }
    });
  }

  if (typeof nativeHasFocus === "function") {
    Document.prototype.hasFocus = function patchedHasFocus() {
      if (this === document && isEmulationActive()) return true;
      return nativeHasFocus.call(this);
    };
  }

  function shieldBackgroundLifecycleEvent(event) {
    if (syntheticEvents.has(event)) return;
    if (isEmulationActive()) {
      event.stopImmediatePropagation();
    }
  }

  for (const type of ["visibilitychange", "webkitvisibilitychange", "freeze"]) {
    document.addEventListener(type, shieldBackgroundLifecycleEvent, true);
    window.addEventListener(type, shieldBackgroundLifecycleEvent, true);
  }
  window.addEventListener("blur", shieldBackgroundLifecycleEvent, true);

  // 2. 非表示タブ・背面ウィンドウ（Compositor 停止時）向け requestAnimationFrame 自己修復ブリッジ
  // - フォアグラウンド描画中はネイティブ rAF が先に発火して fallback を自動キャンセル（二重発火ゼロ）
  // - 裏タブ (isNativelyHidden) では初期数フレームを queueMicrotask で即時消化し、連続スピナーのみ 200ms 周期へ抑制
  // - 背面ウィンドウ遮蔽等で isNativelyHidden=false のままネイティブ rAF が停止している場合も 40ms デッドラインで確実に消化
  const pendingRaf = new Map();
  const maxFastRafChain = 4;
  let microtaskRafScheduled = false;
  let fallbackRafTimerId = null;
  let inSyntheticRafFlush = false;
  let rafChainDepth = 0;
  let rafSeq = 1_000_000_000;

  function flushStalledRaf() {
    microtaskRafScheduled = false;
    if (fallbackRafTimerId !== null) {
      clearTimeout(fallbackRafTimerId);
      fallbackRafTimerId = null;
    }
    if (!isEmulationActive() || pendingRaf.size === 0) {
      rafChainDepth = 0;
      return;
    }
    const batch = Array.from(pendingRaf.entries());
    pendingRaf.clear();
    const now = performance.now();
    inSyntheticRafFlush = true;
    try {
      for (const [, entry] of batch) {
        nativeCancelRaf(entry.nativeId);
        try {
          entry.callback(now);
        } catch (error) {
          setTimeout(() => { throw error; }, 0);
        }
      }
    } finally {
      inSyntheticRafFlush = false;
      if (pendingRaf.size === 0) {
        rafChainDepth = 0;
      }
    }
  }

  function scheduleStalledRafFallback() {
    if (!isEmulationActive() || pendingRaf.size === 0) return;
    if (inSyntheticRafFlush) {
      rafChainDepth += 1;
    } else if (!microtaskRafScheduled && fallbackRafTimerId === null) {
      rafChainDepth = 0;
    }

    if (isNativelyHidden() && rafChainDepth < maxFastRafChain) {
      if (!microtaskRafScheduled) {
        microtaskRafScheduled = true;
        queueMicrotask(flushStalledRaf);
      }
      return;
    }

    if (fallbackRafTimerId === null) {
      const delayMs = rafChainDepth < maxFastRafChain ? 40 : 200;
      fallbackRafTimerId = window.setTimeout(flushStalledRaf, delayMs);
    }
  }

  window.requestAnimationFrame = function patchedRequestAnimationFrame(callback) {
    if (typeof callback !== "function" || !isEmulationActive()) {
      return nativeRaf(callback);
    }
    const id = ++rafSeq;
    const nativeId = nativeRaf((ts) => {
      if (!pendingRaf.delete(id)) return;
      if (pendingRaf.size === 0 && fallbackRafTimerId !== null) {
        clearTimeout(fallbackRafTimerId);
        fallbackRafTimerId = null;
      }
      rafChainDepth = 0;
      callback(ts);
    });
    pendingRaf.set(id, { callback, nativeId });
    scheduleStalledRafFallback();
    return id;
  };

  window.cancelAnimationFrame = function patchedCancelAnimationFrame(id) {
    const entry = pendingRaf.get(id);
    if (entry) {
      pendingRaf.delete(id);
      nativeCancelRaf(entry.nativeId);
      if (pendingRaf.size === 0 && fallbackRafTimerId !== null) {
        clearTimeout(fallbackRafTimerId);
        fallbackRafTimerId = null;
      }
      return;
    }
    nativeCancelRaf(id);
  };

  // 3. 非表示タブ・背面ウィンドウ向け IntersectionObserver 自己修復ブリッジ
  if (typeof NativeIntersectionObserver === "function") {
    class PatchedIntersectionObserver {
      constructor(callback, options) {
        if (typeof callback !== "function") {
          throw new TypeError("IntersectionObserver callback must be a function");
        }
        this._callback = callback;
        this._targets = new Set();
        this._notifiedTargets = new WeakSet();
        this._microtaskScheduled = false;
        this._timer = null;
        this._disconnected = false;
        this._native = new NativeIntersectionObserver((entries) => {
          for (const entry of entries) {
            this._notifiedTargets.add(entry.target);
          }
          this._callback(entries, this);
        }, options);
        activeIOInstances.add(this);
      }

      get root() { return this._native.root; }
      get rootMargin() { return this._native.rootMargin; }
      get thresholds() { return this._native.thresholds; }
      get scrollMargin() { return this._native.scrollMargin; }

      observe(target) {
        this._disconnected = false;
        this._native.observe(target);
        this._targets.add(target);
        if (isEmulationActive()) {
          this._scheduleFallbackFlush();
        }
      }

      unobserve(target) {
        this._native.unobserve(target);
        this._targets.delete(target);
      }

      disconnect() {
        this._disconnected = true;
        this._native.disconnect();
        this._targets.clear();
        if (this._timer !== null) {
          clearTimeout(this._timer);
          this._timer = null;
        }
        activeIOInstances.delete(this);
      }

      takeRecords() {
        return this._native.takeRecords();
      }

      _scheduleFallbackFlush() {
        if (this._disconnected || !isEmulationActive()) return;
        if (isNativelyHidden()) {
          if (!this._microtaskScheduled) {
            this._microtaskScheduled = true;
            queueMicrotask(() => {
              this._microtaskScheduled = false;
              if (!this._disconnected) this._flushUnnotified();
            });
          }
          return;
        }
        if (this._timer === null) {
          this._timer = window.setTimeout(() => {
            this._timer = null;
            if (!this._disconnected) this._flushUnnotified();
          }, 45);
        }
      }

      _flushUnnotified() {
        if (!isEmulationActive() || this._targets.size === 0) return;
        const now = performance.now();
        const rootBounds = new DOMRectReadOnly(0, 0, window.innerWidth || 1280, window.innerHeight || 900);
        const syntheticEntries = [];
        for (const target of Array.from(this._targets)) {
          if (!target?.isConnected) {
            this._targets.delete(target);
            continue;
          }
          if (this._notifiedTargets.has(target)) continue;
          this._notifiedTargets.add(target);
          const rect = target.getBoundingClientRect();
          syntheticEntries.push({
            time: now,
            target,
            rootBounds,
            boundingClientRect: rect,
            intersectionRect: rect,
            isIntersecting: true,
            intersectionRatio: 1
          });
        }
        if (syntheticEntries.length > 0) {
          try {
            this._callback(syntheticEntries, this);
          } catch (error) {
            setTimeout(() => { throw error; }, 0);
          }
        }
      }
    }
    window.IntersectionObserver = PatchedIntersectionObserver;
  }

  // 4. 非表示タブ・背面ウィンドウ向け ResizeObserver 自己修復ブリッジ
  if (typeof NativeResizeObserver === "function") {
    class PatchedResizeObserver {
      constructor(callback) {
        if (typeof callback !== "function") {
          throw new TypeError("ResizeObserver callback must be a function");
        }
        this._callback = callback;
        this._targets = new Set();
        this._notifiedTargets = new WeakSet();
        this._microtaskScheduled = false;
        this._timer = null;
        this._disconnected = false;
        this._native = new NativeResizeObserver((entries) => {
          for (const entry of entries) {
            this._notifiedTargets.add(entry.target);
          }
          this._callback(entries, this);
        });
        activeROInstances.add(this);
      }

      observe(target, options) {
        this._disconnected = false;
        this._native.observe(target, options);
        this._targets.add(target);
        if (isEmulationActive()) {
          this._scheduleFallbackFlush();
        }
      }

      unobserve(target) {
        this._native.unobserve(target);
        this._targets.delete(target);
      }

      disconnect() {
        this._disconnected = true;
        this._native.disconnect();
        this._targets.clear();
        if (this._timer !== null) {
          clearTimeout(this._timer);
          this._timer = null;
        }
        activeROInstances.delete(this);
      }

      _scheduleFallbackFlush() {
        if (this._disconnected || !isEmulationActive()) return;
        if (isNativelyHidden()) {
          if (!this._microtaskScheduled) {
            this._microtaskScheduled = true;
            queueMicrotask(() => {
              this._microtaskScheduled = false;
              if (!this._disconnected) this._flushUnnotified();
            });
          }
          return;
        }
        if (this._timer === null) {
          this._timer = window.setTimeout(() => {
            this._timer = null;
            if (!this._disconnected) this._flushUnnotified();
          }, 45);
        }
      }

      _flushUnnotified() {
        if (!isEmulationActive() || this._targets.size === 0) return;
        const entries = [];
        for (const target of Array.from(this._targets)) {
          if (!target?.isConnected) {
            this._targets.delete(target);
            continue;
          }
          if (this._notifiedTargets.has(target)) continue;
          this._notifiedTargets.add(target);
          const rect = target.getBoundingClientRect();
          const inlineSize = rect.width || 800;
          const blockSize = rect.height || 600;
          entries.push({
            target,
            contentRect: rect,
            borderBoxSize: [{ inlineSize, blockSize }],
            contentBoxSize: [{ inlineSize, blockSize }],
            devicePixelContentBoxSize: [{ inlineSize, blockSize }]
          });
        }
        if (entries.length > 0) {
          try {
            this._callback(entries, this);
          } catch (error) {
            setTimeout(() => { throw error; }, 0);
          }
        }
      }
    }
    window.ResizeObserver = PatchedResizeObserver;
  }

  function pulseForegroundWakeup() {
    if (!isEmulationActive()) return;
    const vc = new Event("visibilitychange", { bubbles: true });
    const fc = new FocusEvent("focus", { bubbles: false });
    syntheticEvents.add(vc);
    syntheticEvents.add(fc);
    document.dispatchEvent(vc);
    window.dispatchEvent(fc);
    rafChainDepth = 0;
    flushStalledRaf();
    for (const io of activeIOInstances) io._flushUnnotified();
    for (const ro of activeROInstances) ro._flushUnnotified();
  }

  // 5. Web Locks API による Chromium Intensive Wake Up Throttling（裏タブ5分後の1分凍結）免除
  // 監視中 (Turbo) の間だけ軽量な共有ロックを保持し、監視オフ時は即座に解放する
  let keepaliveLockHeld = false;
  let releaseKeepaliveLock = null;

  function syncKeepaliveLock() {
    const shouldHold = isEmulationActive();
    if (shouldHold && !keepaliveLockHeld) {
      if (!navigator.locks?.request) return;
      keepaliveLockHeld = true;
      const lockName = `gemini-permissions-keepalive:${location.pathname}`;
      navigator.locks.request(lockName, { mode: "shared" }, () => new Promise((resolve) => {
        releaseKeepaliveLock = () => {
          releaseKeepaliveLock = null;
          keepaliveLockHeld = false;
          resolve();
        };
        if (!isEmulationActive()) {
          releaseKeepaliveLock();
        }
      })).catch(() => {
        keepaliveLockHeld = false;
        releaseKeepaliveLock = null;
      });
    } else if (!shouldHold && keepaliveLockHeld) {
      releaseKeepaliveLock?.();
    }
  }

  const attrObserver = new MutationObserver(() => {
    syncKeepaliveLock();
  });
  if (document.documentElement) {
    attrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [activeAttr]
    });
  }
  syncKeepaliveLock();
  window.addEventListener("pagehide", () => releaseKeepaliveLock?.());

  window.addEventListener(wakeupEventName, () => {
    syncKeepaliveLock();
    pulseForegroundWakeup();
  });

  // 6. Passive read-only Gemini Web RPC observer (batchexecute / StreamGenerate)
  // Extracts conversation list updates & deep turn histories without altering network behavior.
  const rpcBridgeSource = "gemini-permissions:rpc-observer";
  const maxRpcInspectBytes = 4_000_000;
  const nativeFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
  const nativeXhrOpen = XMLHttpRequest?.prototype?.open;
  const nativeXhrSend = XMLHttpRequest?.prototype?.send;
  const xhrMetaMap = new WeakMap();

  function isInterestingGeminiRpcUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const u = new URL(rawUrl, location.origin);
      if (u.origin !== location.origin) return false;
      return u.pathname.includes("/_/BardChatUi/data/");
    } catch {
      return false;
    }
  }

  function emitObservedRpcPayload(url, text) {
    if (typeof text !== "string" || text.length < 32 || text.length > maxRpcInspectBytes) return;
    if (!text.includes("wrb.fr")) return;
    try {
      window.postMessage({
        source: rpcBridgeSource,
        type: "rpc-response",
        url: String(url || ""),
        href: location.href,
        text,
        at: Date.now()
      }, location.origin);
    } catch {
      // Never disturb page execution
    }
  }

  if (nativeFetch) {
    window.fetch = function observedGeminiFetch(input, init) {
      const reqUrl = typeof input === "string"
        ? input
        : (input instanceof URL ? input.href : (input && typeof input.url === "string" ? input.url : ""));
      const shouldInspect = isInterestingGeminiRpcUrl(reqUrl);
      const promise = nativeFetch(input, init);
      if (shouldInspect) {
        promise.then((response) => {
          try {
            if (!response || !response.ok) return;
            const cloned = response.clone();
            cloned.text().then((txt) => {
              emitObservedRpcPayload(reqUrl, txt);
            }).catch(() => {});
          } catch {}
        }).catch(() => {});
      }
      return promise;
    };
  }

  if (typeof nativeXhrOpen === "function" && typeof nativeXhrSend === "function") {
    XMLHttpRequest.prototype.open = function observedGeminiXhrOpen(method, url, ...rest) {
      try {
        const reqUrl = typeof url === "string" ? url : String(url || "");
        if (isInterestingGeminiRpcUrl(reqUrl)) {
          xhrMetaMap.set(this, { url: reqUrl });
        } else {
          xhrMetaMap.delete(this);
        }
      } catch {}
      return nativeXhrOpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function observedGeminiXhrSend(...args) {
      const meta = xhrMetaMap.get(this);
      if (meta) {
        this.addEventListener("load", function onObservedXhrLoad() {
          try {
            if (this.status >= 200 && this.status < 300 && (this.responseType === "" || this.responseType === "text")) {
              emitObservedRpcPayload(meta.url, this.responseText);
            }
          } catch {}
        }, { once: true });
      }
      return nativeXhrSend.apply(this, args);
    };
  }

  globalThis[bridgeKey] = {
    pulse: pulseForegroundWakeup,
    syncKeepaliveLock,
    isLockHeld: () => keepaliveLockHeld
  };
})();
