(() => {
  const bridgeKey = "__geminiPermissionsPageBridge";
  const coreBridgeVersion = 3;
  const coreDelegateKey = "__geminiPermissionsCoreDelegate";
  const spaBridgeKey = "__geminiPermissionsSpaNavBridge";
  // background.js と既存テスト (smooth-loop.test.mjs) が data-gg-spa-bridge="3" を参照しているため
  // メジャーバージョン 3 を維持し、spaBridgeRevision で旧タブのクリーン dispose & ホットスワップを行う
  const spaBridgeVersion = 3;
  const spaBridgeRevision = 1;
  const spaNavChannel = "gemini-permissions:spa-nav";

  // 0. Idempotent 3-Tier MAIN-World SPA Router Bridge + Live Structure Telemetry (v4.19.2+ / hot-swap rev 1)
  if (
    !globalThis[spaBridgeKey] ||
    globalThis[spaBridgeKey].version !== spaBridgeVersion ||
    globalThis[spaBridgeKey].revision !== spaBridgeRevision
  ) {
    const preservedBootId = globalThis[spaBridgeKey]?.bootId || Math.random().toString(36).slice(2, 10);
    try { globalThis[spaBridgeKey]?.dispose?.(); } catch {}

    const rpcListeners = new Set();
    let activeTitleGuardCleanup = null;
    let currentNavSeq = 0;
    let disposed = false;

    const sidebarTargetSelector =
      "a[href*='/app/'], a[href*='/gem/'], [data-test-id='conversation'], [data-conversation-id], [data-conv-id], .conversation-items-container [jslog*='c_'], .conversations-container [jslog*='c_'], bard-sidenav [jslog*='c_']";

    try {
      document.documentElement?.setAttribute?.("data-gg-spa-bridge", String(spaBridgeVersion));
      document.documentElement?.setAttribute?.("data-gg-spa-bridge-rev", String(spaBridgeRevision));
      document.documentElement?.setAttribute?.("data-gg-spa-boot", preservedBootId);
    } catch {}

    function nowMs() {
      return typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now();
    }

    function normalizeRawCid(raw) {
      if (typeof raw !== "string") return "";
      const trimmed = raw.trim().replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
      return /^[A-Za-z0-9_-]{4,128}$/.test(trimmed) ? trimmed : "";
    }

    function extractCidFromPath(pathname) {
      if (typeof pathname !== "string") return "";
      const appMatch = pathname.match(/^(?:\/u\/\d+)?\/app\/([A-Za-z0-9_-]+)(?:\/|$)/);
      if (appMatch) return normalizeRawCid(appMatch[1]);
      const gemMatch = pathname.match(/^(?:\/u\/\d+)?\/gem\/[A-Za-z0-9_-]+\/([A-Za-z0-9_-]+)(?:\/|$)/);
      if (gemMatch) return normalizeRawCid(gemMatch[1]);
      return "";
    }

    function detectGeminiSurface(pathname) {
      if (typeof pathname !== "string") return "other";
      if (/^\/u\/\d+\/gem(?:\/|$)/.test(pathname)) return "u-gem";
      if (/^\/gem(?:\/|$)/.test(pathname)) return "gem";
      if (/^\/u\/\d+\/app(?:\/|$)/.test(pathname)) return "u-app";
      if (/^\/app(?:\/|$)/.test(pathname)) return "app";
      if (/^\/(?:u\/\d+\/)?notebook/.test(pathname)) return "notebook";
      if (/task/i.test(pathname)) return "tasks";
      return "other";
    }

    function extractCidFromSidebarNode(node) {
      if (!node || typeof node !== "object") return "";
      const rawHref = node.getAttribute?.("href") || node.href || "";
      if (typeof rawHref === "string" && rawHref && !rawHref.startsWith("#")) {
        try {
          const u = new URL(rawHref, location.origin);
          if (u.origin === location.origin) {
            const fromHref = extractCidFromPath(u.pathname);
            if (fromHref) return fromHref;
          }
        } catch {}
      }
      const attrCid = normalizeRawCid(
        node.getAttribute?.("data-conversation-id") ||
        node.getAttribute?.("data-conv-id") ||
        ""
      );
      if (attrCid) return attrCid;

      const jslog = node.getAttribute?.("jslog") || "";
      if (typeof jslog === "string" && jslog) {
        const hexMatch = jslog.match(/(?:^|[^A-Za-z0-9_])c_([0-9a-f]{12,32})(?:$|[^A-Za-z0-9_])/i);
        if (hexMatch) return hexMatch[1].toLowerCase();
        const genericMatch = jslog.match(/(?:^|[^A-Za-z0-9_])c_([A-Za-z0-9_-]{6,64})(?:$|[^A-Za-z0-9_])/);
        if (genericMatch) return genericMatch[1];
      }
      return "";
    }

    function describeNodeSchema(node) {
      if (!node || typeof node !== "object") return "";
      const tag = typeof node.tagName === "string" ? node.tagName.toLowerCase() : "a";
      const parts = [tag];
      const rawHref = node.getAttribute?.("href") || node.href || "";
      if (typeof rawHref === "string" && rawHref) {
        if (rawHref.includes("/gem/")) parts.push("[href*=/gem/]");
        else if (rawHref.includes("/app/")) parts.push("[href*=/app/]");
      }
      const testId = node.hasAttribute?.("data-test-id") ? (node.getAttribute?.("data-test-id") || "") : "";
      if (testId && /^[A-Za-z0-9_-]{1,32}$/.test(testId)) {
        parts.push(`[data-test-id=${testId}]`);
      }
      if (node.hasAttribute?.("data-conversation-id")) parts.push("[data-conversation-id]");
      else if (node.hasAttribute?.("data-conv-id")) parts.push("[data-conv-id]");
      const jslog = node.hasAttribute?.("jslog") ? (node.getAttribute?.("jslog") || "") : "";
      if (typeof jslog === "string" && /c_[A-Za-z0-9_-]{4,}/i.test(jslog)) {
        parts.push("[jslog*=c_]");
      }
      if (node.hasAttribute?.("routerlink") || node.hasAttribute?.("ng-reflect-router-link")) {
        parts.push("[routerlink]");
      }
      return parts.join("");
    }

    function querySidebarCandidates() {
      try {
        const list = document.querySelectorAll(sidebarTargetSelector);
        return list ? Array.from(list) : [];
      } catch {
        try {
          const fallback = document.querySelectorAll("a[href*='/app/']");
          return fallback ? Array.from(fallback) : [];
        } catch {
          return [];
        }
      }
    }

    function probeLiveStructure(matchedNode = null) {
      const candidates = querySidebarCandidates();
      const sampleNode = matchedNode || candidates[0] || null;
      const domSchema = sampleNode ? describeNodeSchema(sampleNode) : "none";
      let hasRouterLink = Boolean(
        sampleNode?.hasAttribute?.("routerlink") ||
        sampleNode?.hasAttribute?.("ng-reflect-router-link")
      );
      if (!hasRouterLink) {
        try {
          hasRouterLink = Boolean(document.querySelector?.("[routerlink], [ng-reflect-router-link]"));
        } catch {}
      }
      return {
        surface: detectGeminiSurface(location.pathname),
        domSchema,
        matchedSchema: matchedNode ? describeNodeSchema(matchedNode) : "",
        routerCaps: {
          navigationApi: Boolean(globalThis.navigation && typeof globalThis.navigation.navigate === "function"),
          ngGetComponent: typeof globalThis.ng?.getComponent === "function",
          ngGetInjector: typeof globalThis.ng?.getInjector === "function",
          routerLinkAttr: hasRouterLink,
          sidebarItemCount: candidates.length
        }
      };
    }

    function resolveAccountAwarePath(cid, preferredPath) {
      if (typeof preferredPath === "string" && preferredPath) {
        try {
          const u = new URL(preferredPath, location.origin);
          if (u.origin === location.origin) {
            const gemMatch = u.pathname.match(/^(\/u\/\d+)?(\/gem\/[A-Za-z0-9_-]+)\/[A-Za-z0-9_-]+/);
            if (gemMatch) {
              const curAcct = location.pathname.match(/^(\/u\/\d+)\//)?.[1] || gemMatch[1] || "";
              return `${curAcct}${gemMatch[2]}/${cid}`;
            }
            const appMatch = u.pathname.match(/^(\/u\/\d+)?\/app\/[A-Za-z0-9_-]+/);
            if (appMatch) {
              const curAcct = location.pathname.match(/^(\/u\/\d+)\//)?.[1] || appMatch[1] || "";
              return `${curAcct}/app/${cid}`;
            }
          }
        } catch {}
      }
      const curMatch = location.pathname.match(/^(\/u\/\d+)?\/(?:app|gem|notebook)(?:\/|$)/);
      if (curMatch) {
        return `${curMatch[1] || ""}/app/${cid}`;
      }
      return `/app/${cid}`;
    }

    function isGenericGeminiTitle(raw) {
      const t = typeof raw === "string" ? raw.replace(/\s*-\s*Google Gemini$/i, "").trim() : "";
      return !t || /^(?:Google\s+Gemini|Gemini)$/i.test(t);
    }

    function isPlaceholderConvTitle(raw) {
      const t = typeof raw === "string" ? raw.trim() : "";
      return !t || isGenericGeminiTitle(t) || /^会話\s+[A-Za-z0-9_-]{4,16}$/.test(t);
    }

    function clearActiveTitleGuard() {
      if (activeTitleGuardCleanup) {
        const fn = activeTitleGuardCleanup;
        activeTitleGuardCleanup = null;
        try { fn(); } catch {}
      }
    }

    function armSpaTitleGuard(targetCid, expectedTitle) {
      clearActiveTitleGuard();
      if (isPlaceholderConvTitle(expectedTitle)) return;
      const cleanExpected = String(expectedTitle).trim();
      let restores = 0;
      const maxRestores = 4;
      let applying = false;

      const applyExpected = () => {
        if (applying) return;
        applying = true;
        try { document.title = cleanExpected; } catch {}
        applying = false;
      };

      if (isGenericGeminiTitle(document.title) || document.title !== cleanExpected) {
        applyExpected();
      }

      const titleTarget = document.querySelector("title") || document.head || document.documentElement;
      if (!titleTarget) return;

      let timerId = null;
      const obs = new MutationObserver(() => {
        if (applying) return;
        if (extractCidFromPath(location.pathname) !== targetCid) {
          clearActiveTitleGuard();
          return;
        }
        const cur = (document.title || "").trim();
        if (isGenericGeminiTitle(cur)) {
          if (restores < maxRestores) {
            restores += 1;
            applyExpected();
          } else {
            clearActiveTitleGuard();
          }
          return;
        }
        if (cur && cur !== cleanExpected) {
          clearActiveTitleGuard();
        }
      });

      try {
        obs.observe(titleTarget, { childList: true, subtree: true, characterData: true });
      } catch {
        return;
      }

      timerId = setTimeout(() => {
        clearActiveTitleGuard();
      }, 1600);

      activeTitleGuardCleanup = () => {
        if (timerId !== null) clearTimeout(timerId);
        try { obs.disconnect(); } catch {}
      };
    }

    function sleepMs(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function findMatchingSidebarTarget(targetCid) {
      const candidates = querySidebarCandidates();
      let fallbackNonAnchor = null;
      for (const node of candidates) {
        if (extractCidFromSidebarNode(node) !== targetCid) continue;
        const tag = typeof node?.tagName === "string" ? node.tagName.toUpperCase() : "A";
        if (tag === "A") return node;
        if (!fallbackNonAnchor) fallbackNonAnchor = node;
      }
      return fallbackNonAnchor;
    }

    function dispatchNativeClickSequence(el) {
      if (!el || typeof el.dispatchEvent !== "function") return false;
      const clickEv = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        button: 0,
        buttons: 1,
        detail: 1
      });
      el.dispatchEvent(clickEv);
      return true;
    }

    // v4.19.12: Event-driven Navigation API (currententrychange) waiter avoids background-tab setTimeout throttling tails
    function waitForCidNavigation(targetCid, maxWaitMs = 90) {
      if (extractCidFromPath(location.pathname) === targetCid) return Promise.resolve(true);
      return new Promise((resolve) => {
        let settled = false;
        const timers = [];
        const navApi = typeof window.navigation === "object" && window.navigation && typeof window.navigation.addEventListener === "function"
          ? window.navigation
          : null;
        const done = (matched) => {
          if (settled) return;
          settled = true;
          for (const tid of timers) clearTimeout(tid);
          if (navApi) {
            try { navApi.removeEventListener("currententrychange", onNavChange); } catch {}
          }
          resolve(matched);
        };
        const check = () => {
          if (extractCidFromPath(location.pathname) === targetCid) done(true);
        };
        const onNavChange = () => check();
        if (navApi) {
          try { navApi.addEventListener("currententrychange", onNavChange); } catch {}
        }
        if (typeof queueMicrotask === "function") queueMicrotask(check);
        else check();
        for (const stepMs of [4, 14, 32, 65]) {
          if (stepMs < maxWaitMs) timers.push(setTimeout(check, stepMs));
        }
        timers.push(setTimeout(() => done(extractCidFromPath(location.pathname) === targetCid), Math.max(12, maxWaitMs)));
      });
    }

    async function trySidebarAnchorSpaClick(targetCid, preMatched = undefined) {
      const targetNode = preMatched !== undefined ? preMatched : findMatchingSidebarTarget(targetCid);
      if (!targetNode) return { clicked: false, matchedNode: null };
      try {
        dispatchNativeClickSequence(targetNode);
      } catch {
        return { clicked: false, matchedNode: targetNode };
      }
      if (extractCidFromPath(location.pathname) === targetCid) {
        return { clicked: true, matchedNode: targetNode };
      }
      if (await waitForCidNavigation(targetCid, 18)) {
        return { clicked: true, matchedNode: targetNode };
      }
      if (typeof targetNode.tagName === "string" && targetNode.tagName.toUpperCase() !== "A" && typeof targetNode.querySelector === "function") {
        const inner = targetNode.querySelector("a[href], [role='link'], [role='button'], .conversation-title, [data-test-id*='title']");
        if (inner && inner !== targetNode) {
          try { dispatchNativeClickSequence(inner); } catch {}
          if (extractCidFromPath(location.pathname) === targetCid) {
            return { clicked: true, matchedNode: targetNode };
          }
        }
      }
      const matchedAfter = await waitForCidNavigation(targetCid, 60);
      return {
        clicked: matchedAfter,
        matchedNode: targetNode
      };
    }

    function waitForSpaRouterReaction(targetCid, timeoutMs) {
      return new Promise((resolve) => {
        let settled = false;
        let timerId = null;
        let domObs = null;
        let perfObs = null;
        const navApi = typeof window.navigation === "object" && window.navigation && typeof window.navigation.addEventListener === "function"
          ? window.navigation
          : null;
        const onNavEntry = () => {
          if (extractCidFromPath(location.pathname) === targetCid) finish(true, "nav-api");
        };
        if (navApi) {
          try { navApi.addEventListener("currententrychange", onNavEntry); } catch {}
        }

        const finish = (reacted, signal) => {
          if (settled) return;
          settled = true;
          if (timerId !== null) clearTimeout(timerId);
          rpcListeners.delete(onRpc);
          if (navApi) {
            try { navApi.removeEventListener("currententrychange", onNavEntry); } catch {}
          }
          try { domObs?.disconnect(); } catch {}
          try { perfObs?.disconnect(); } catch {}
          resolve({ reacted, signal });
        };

        const onRpc = () => finish(true, "rpc");
        rpcListeners.add(onRpc);

        function isExtensionNoiseMutation(m) {
          const nodes = [...Array.from(m.addedNodes || []), ...Array.from(m.removedNodes || [])];
          if (nodes.length === 0) return true;
          return nodes.every((n) => {
            if (!n || typeof n !== "object") return false;
            const cls = typeof n.className === "string" ? n.className : "";
            if (cls && /\bgg-msg-ts\b/.test(cls)) return true;
            return Boolean(n.getAttribute?.("data-gemini-permissions-delete-bar"));
          });
        }

        const mainEl = document.querySelector("main, [role='main'], chat-window") || document.body;
        const navEl = document.querySelector("bard-sidenav, side-navigation-content, nav, [role='navigation']");
        if (mainEl) {
          domObs = new MutationObserver((mutations) => {
            for (const m of mutations) {
              if (m.target && (m.target === document.head || m.target.tagName === "TITLE")) continue;
              if (m.type === "childList" && (m.addedNodes.length > 0 || m.removedNodes.length > 0)) {
                if (isExtensionNoiseMutation(m)) continue;
                finish(true, "dom-childlist");
                return;
              }
              if (m.type === "attributes" && m.target instanceof Element) {
                const rowNode = m.target.closest?.(sidebarTargetSelector);
                if (rowNode && extractCidFromSidebarNode(rowNode) === targetCid) {
                  finish(true, "dom-nav-active");
                  return;
                }
              }
            }
          });
          try {
            domObs.observe(mainEl, { childList: true, subtree: true });
            if (navEl && navEl !== mainEl) {
              domObs.observe(navEl, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["aria-current", "aria-selected", "class"]
              });
            }
          } catch {}
        }

        if (typeof PerformanceObserver === "function") {
          try {
            perfObs = new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (typeof entry.name === "string" && entry.name.includes("/_/BardChatUi/data/")) {
                  finish(true, "perf-rpc");
                  return;
                }
              }
            });
            perfObs.observe({ entryTypes: ["resource"] });
          } catch {}
        }

        timerId = setTimeout(() => finish(false, "timeout"), timeoutMs);
      });
    }

    async function trySyntheticDelegatedAnchorSpaClick(targetCid, resolvedPath) {
      if (typeof document.createElement !== "function") return false;
      const host = document.querySelector("bard-sidenav, side-navigation-content, nav, [role='navigation']") || document.body;
      if (!host || typeof host.appendChild !== "function") return false;
      let tempAnchor = null;
      const preventFallbackNav = (ev) => {
        if (ev && ev.target === tempAnchor && !ev.defaultPrevented && typeof ev.preventDefault === "function") {
          ev.preventDefault();
        }
      };
      try {
        tempAnchor = document.createElement("a");
        if (!tempAnchor || typeof tempAnchor.setAttribute !== "function") return false;
        tempAnchor.setAttribute("href", resolvedPath);
        tempAnchor.setAttribute("data-gg-synthetic-spa", "1");
        if (tempAnchor.style) tempAnchor.style.display = "none";
        window.addEventListener("click", preventFallbackNav, false);
        host.appendChild(tempAnchor);
        dispatchNativeClickSequence(tempAnchor);
      } catch {
        return false;
      } finally {
        try { window.removeEventListener("click", preventFallbackNav, false); } catch {}
        try {
          if (tempAnchor) {
            if (typeof tempAnchor.remove === "function") tempAnchor.remove();
            else if (typeof host.removeChild === "function") host.removeChild(tempAnchor);
          }
        } catch {}
      }
      if (extractCidFromPath(location.pathname) === targetCid) return true;
      return waitForCidNavigation(targetCid, 36);
    }

    async function navigateSpa({
      targetId = "",
      targetPath = "",
      replaceHistory = false,
      expectedTitle = "",
      verifyTimeoutMs = 420,
      skipTier1 = false
    } = {}) {
      const startedAt = nowMs();
      const cid = normalizeRawCid(targetId);
      if (!cid) {
        return { ok: false, reason: "invalid-id" };
      }

      if (extractCidFromPath(location.pathname) === cid) {
        if (!replaceHistory && expectedTitle) armSpaTitleGuard(cid, expectedTitle);
        const probe = probeLiveStructure(null);
        return {
          ok: true,
          method: "already-here",
          href: location.href,
          routerSwitchMs: 0,
          inSidebarDom: false,
          bridgeBootId: preservedBootId,
          ...probe
        };
      }

      const seq = ++currentNavSeq;
      clearActiveTitleGuard();
      const resolvedPath = resolveAccountAwarePath(cid, targetPath);
      const matchedSidebarNode = skipTier1 ? null : findMatchingSidebarTarget(cid);
      const inSidebarDom = Boolean(matchedSidebarNode);
      const structureSnap = probeLiveStructure(matchedSidebarNode);

      const withTelemetry = (base) => ({
        ...base,
        routerSwitchMs: Math.max(0, Math.round(nowMs() - startedAt)),
        inSidebarDom,
        bridgeBootId: preservedBootId,
        ...structureSnap
      });

      // Tier 1 (Human & Patrol): click official sidebar RouterLink / conversation row first whenever rendered in DOM
      if (matchedSidebarNode) {
        const { clicked } = await trySidebarAnchorSpaClick(cid, matchedSidebarNode);
        if (seq !== currentNavSeq) {
          return withTelemetry({ ok: true, method: "superseded", href: location.href });
        }
        if (clicked) {
          if (!replaceHistory && expectedTitle) armSpaTitleGuard(cid, expectedTitle);
          return withTelemetry({ ok: true, method: "spa-link", href: location.href });
        }
      }

      // Tier 1.5 (Off-DOM & patrol delegated Wiz/Angular router anchor click — 0 full-reload risk via untrusted MouseEvent)
      {
        const synthClicked = await trySyntheticDelegatedAnchorSpaClick(cid, resolvedPath);
        if (seq !== currentNavSeq) {
          return withTelemetry({ ok: true, method: "superseded", href: location.href });
        }
        if (synthClicked) {
          if (!replaceHistory && expectedTitle) armSpaTitleGuard(cid, expectedTitle);
          return withTelemetry({ ok: true, method: "spa-synthetic-link", href: location.href });
        }
      }

      // Tier 2: MAIN-world History API (pushState for Human, replaceState for Patrol) + PopStateEvent for Angular Router
      const prevHref = location.href;
      const prevState = history.state;
      if (!replaceHistory && expectedTitle) {
        armSpaTitleGuard(cid, expectedTitle);
      }
      const reactionPromise = waitForSpaRouterReaction(cid, Math.max(180, Math.min(1200, Number(verifyTimeoutMs) || 550)));

      try {
        if (replaceHistory) {
          history.replaceState({}, "", resolvedPath);
        } else {
          history.pushState({}, "", resolvedPath);
        }
        window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
      } catch (err) {
        clearActiveTitleGuard();
        return withTelemetry({ ok: false, reason: err?.message || "history-error" });
      }

      const reaction = await reactionPromise;
      if (seq !== currentNavSeq) {
        return withTelemetry({ ok: true, method: "superseded", href: location.href });
      }

      if (reaction.reacted && extractCidFromPath(location.pathname) === cid) {
        return withTelemetry({
          ok: true,
          method: replaceHistory ? "spa-replace-popstate" : "spa-push-popstate",
          signal: reaction.signal,
          href: location.href
        });
      }

      // v4.19.11/v4.19.18: Give both human & patrol one more sidebar / synthetic delegated click rescue before falling back to full reload
      {
        const { clicked } = await trySidebarAnchorSpaClick(cid);
        if (clicked) {
          return withTelemetry({ ok: true, method: "spa-link", href: location.href });
        }
        const synthRetry = await trySyntheticDelegatedAnchorSpaClick(cid, resolvedPath);
        if (synthRetry) {
          return withTelemetry({ ok: true, method: "spa-synthetic-link", href: location.href });
        }
      }

      // Tier 2 did not get a router reaction; restore previous URL cleanly so Tier 3 (chrome.tabs.update) can reload reliably
      clearActiveTitleGuard();
      try {
        if (extractCidFromPath(location.pathname) === cid) {
          history.replaceState(prevState, "", prevHref);
        }
      } catch {}
      return withTelemetry({ ok: false, reason: "router-unresponsive" });
    }

    function notifyRpcStarted(url) {
      if (rpcListeners.size === 0) return;
      for (const fn of Array.from(rpcListeners)) {
        try { fn(url); } catch {}
      }
    }

    function onWindowMessage(event) {
      if (disposed) return;
      if (event.source !== window || event.origin !== location.origin) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.source === "gemini-permissions:rpc-observer" && data.type === "rpc-response") {
        notifyRpcStarted(data.url || "");
        return;
      }
      if (data.source !== spaNavChannel) return;
      if (data.type === "probe-structure" && typeof data.requestId === "string") {
        window.postMessage({
          source: spaNavChannel,
          type: "probe-structure-result",
          requestId: data.requestId,
          result: {
            ok: true,
            bridgeVersion: spaBridgeVersion,
            bridgeRevision: spaBridgeRevision,
            bridgeBootId: preservedBootId,
            ...probeLiveStructure(null)
          }
        }, location.origin);
        return;
      }
      if (data.type === "arm-title-guard") {
        const cid = normalizeRawCid(data.targetId || "");
        if (cid && data.expectedTitle) armSpaTitleGuard(cid, String(data.expectedTitle));
        return;
      }
      if (data.type !== "navigate") return;
      const requestId = typeof data.requestId === "string" ? data.requestId : "";
      if (!requestId) return;
      void navigateSpa({
        targetId: data.targetId || "",
        targetPath: data.targetPath || "",
        replaceHistory: data.replaceHistory === true,
        expectedTitle: data.expectedTitle || "",
        verifyTimeoutMs: data.verifyTimeoutMs,
        skipTier1: data.skipTier1 === true
      }).then((result) => {
        if (disposed) return;
        window.postMessage({
          source: spaNavChannel,
          type: "navigate-result",
          requestId,
          result
        }, location.origin);
      }).catch((err) => {
        if (disposed) return;
        window.postMessage({
          source: spaNavChannel,
          type: "navigate-result",
          requestId,
          result: { ok: false, reason: err?.message || "unexpected-error" }
        }, location.origin);
      });
    }

    window.addEventListener("message", onWindowMessage);

    globalThis[spaBridgeKey] = {
      version: spaBridgeVersion,
      revision: spaBridgeRevision,
      bootId: preservedBootId,
      navigateSpa,
      probeLiveStructure,
      notifyRpcStarted,
      dispose() {
        if (disposed) return;
        disposed = true;
        currentNavSeq += 1;
        clearActiveTitleGuard();
        window.removeEventListener("message", onWindowMessage);
        rpcListeners.clear();
      }
    };
  }

  if (globalThis[bridgeKey]?.version === coreBridgeVersion && globalThis[coreDelegateKey]?.wrappersInstalled) {
    globalThis[bridgeKey].navigateSpa = globalThis[spaBridgeKey]?.navigateSpa;
    return;
  }

  // v2 以前のブリッジはグローバルデリゲートを持たずネイティブ API を直接ラップ済みのため、
  // 再注入時にラッパーを積み増すと isNativelyHidden() の破綻や IO/RO/fetch の二重通知が起きる。
  // ここでは SPA ブリッジ参照のみ最新へ更新して二重ラップを防ぎ、
  // コア側のホットスワップはタブ再読み込み後（デリゲート生成後）から有効化する。
  const legacyBridge = globalThis[bridgeKey];
  if (legacyBridge && !globalThis[coreDelegateKey]) {
    legacyBridge.navigateSpa = globalThis[spaBridgeKey]?.navigateSpa;
    return;
  }

  const bootGraceMs = 15_000;
  const observerReflushThrottleMs = 180;
  const activeAttr = "data-gemini-permissions-active";
  const gravityActiveAttr = "data-gemini-gravity-active";
  const wakeupEventName = "gemini-permissions:wakeup";
  const gravityWakeupEventName = "gemini-gravity:wakeup";

  // グローバルデリゲート経由でネイティブ API を初回のみ 1 回だけラップし、
  // 拡張機能ビルド更新後の再注入時は impl 関数のみを最新にホットスワップする
  let coreDelegate = globalThis[coreDelegateKey];
  const shouldInstallNativeWrappers = !coreDelegate;
  if (!coreDelegate) {
    coreDelegate = {
      installedAt: Date.now(),
      swapCount: 0,
      wrappersInstalled: true,
      state: {
        bootStartedAt: Date.now(),
        syntheticEvents: new WeakSet(),
        activeIOInstances: new Set(),
        activeROInstances: new Set(),
        pendingRaf: new Map(),
        microtaskRafScheduled: false,
        fallbackRafTimerId: null,
        inSyntheticRafFlush: false,
        rafChainDepth: 0,
        rafSeq: 1_000_000_000,
        keepaliveLockHeld: false,
        releaseKeepaliveLock: null,
        syncingLegacyAttr: false,
        xhrMetaMap: new WeakMap(),
        consecutiveRpcNetworkFailures: 0,
        firstRpcFailureAt: 0,
        lastRpcAnomalyEmitAt: 0
      },
      natives: {
        hiddenDesc: Object.getOwnPropertyDescriptor(Document.prototype, "hidden"),
        visDesc: Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState"),
        webkitHiddenDesc: Object.getOwnPropertyDescriptor(Document.prototype, "webkitHidden"),
        webkitVisDesc: Object.getOwnPropertyDescriptor(Document.prototype, "webkitVisibilityState"),
        hasFocus: Document.prototype.hasFocus,
        raf: typeof window.requestAnimationFrame === "function" ? window.requestAnimationFrame.bind(window) : null,
        cancelRaf: typeof window.cancelAnimationFrame === "function" ? window.cancelAnimationFrame.bind(window) : null,
        IntersectionObserver: window.IntersectionObserver,
        ResizeObserver: window.ResizeObserver,
        fetch: typeof window.fetch === "function" ? window.fetch.bind(window) : null,
        xhrOpen: globalThis.XMLHttpRequest?.prototype?.open,
        xhrSend: globalThis.XMLHttpRequest?.prototype?.send
      },
      impl: {},
      attrObserver: null
    };
    globalThis[coreDelegateKey] = coreDelegate;
  } else {
    coreDelegate.swapCount += 1;
  }

  const state = coreDelegate.state;
  const natives = coreDelegate.natives;
  const impl = coreDelegate.impl;

  function getNowWallMs() {
    return Date.now();
  }

  function getNowPerfMs() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function roundPx(val) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function getSafeBoundingClientRect(target) {
    try {
      if (target && typeof target.getBoundingClientRect === "function") {
        const rect = target.getBoundingClientRect();
        if (rect && typeof rect === "object") return rect;
      }
    } catch {}
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }

  function createRootBoundsRect(width, height) {
    const w = Number.isFinite(width) && width > 0 ? width : 1280;
    const h = Number.isFinite(height) && height > 0 ? height : 900;
    if (typeof DOMRectReadOnly === "function") {
      return new DOMRectReadOnly(0, 0, w, h);
    }
    return { x: 0, y: 0, top: 0, left: 0, right: w, bottom: h, width: w, height: h };
  }

  function getScrollStateSignature(target, root) {
    const parts = [`w:${roundPx(window.scrollX)},${roundPx(window.scrollY)}`];
    if (root && typeof root === "object" && "scrollTop" in root) {
      parts.push(`r:${roundPx(root.scrollLeft)},${roundPx(root.scrollTop)},${roundPx(root.scrollHeight)}`);
    }
    // ターゲット祖先（infinite-scroller 等）のスクロール状態を最大 8 階層まで軽量取得
    let cur = target?.parentElement || null;
    let depth = 0;
    while (cur && depth < 8) {
      const tag = typeof cur.tagName === "string" ? cur.tagName.toUpperCase() : "";
      const sh = Number(cur.scrollHeight) || 0;
      const ch = Number(cur.clientHeight) || 0;
      const st = Number(cur.scrollTop) || 0;
      const sl = Number(cur.scrollLeft) || 0;
      if (tag === "INFINITE-SCROLLER" || st > 0 || sl > 0 || (sh > 0 && ch > 0 && sh > ch)) {
        parts.push(`a${depth}:${roundPx(sl)},${roundPx(st)},${roundPx(sh)}`);
      }
      cur = cur.parentElement || null;
      depth += 1;
    }
    return parts.join("|");
  }

  function isNativelyHidden() {
    try {
      return natives.hiddenDesc?.get ? Boolean(natives.hiddenDesc.get.call(document)) : false;
    } catch {
      return false;
    }
  }

  function isEmulationActive() {
    const gravityAttr = document.documentElement?.getAttribute(gravityActiveAttr);
    const legacyAttr = document.documentElement?.getAttribute(activeAttr);
    // 旧 Gemini Permissions 拡張が共存して data-gemini-permissions-active="false" に上書きしても、
    // Gravity 側 (data-gemini-gravity-active="true") が監視中なら裏タブ描画維持を絶対に切らない
    if (gravityAttr === "true" || legacyAttr === "true") return true;
    if (gravityAttr === "false" || legacyAttr === "false") return false;
    // 裏タブで新規起動した直後（content.js 設定反映前）の初期ハイドレーション凍結を防ぐ
    return (Date.now() - state.bootStartedAt) < bootGraceMs;
  }

  function shieldBackgroundLifecycleEvent(event) {
    if (state.syntheticEvents.has(event)) return;
    if (isEmulationActive()) {
      event.stopImmediatePropagation();
    }
  }

  // 2. 非表示タブ・背面ウィンドウ（Compositor 停止時）向け requestAnimationFrame 自己修復ブリッジ
  const maxFastRafChain = 4;

  function flushStalledRaf() {
    state.microtaskRafScheduled = false;
    if (state.fallbackRafTimerId !== null) {
      clearTimeout(state.fallbackRafTimerId);
      state.fallbackRafTimerId = null;
    }
    if (!isEmulationActive() || state.pendingRaf.size === 0) {
      state.rafChainDepth = 0;
      return;
    }
    const batch = Array.from(state.pendingRaf.entries());
    state.pendingRaf.clear();
    const now = getNowPerfMs();
    state.inSyntheticRafFlush = true;
    try {
      for (const [, entry] of batch) {
        natives.cancelRaf?.(entry.nativeId);
        try {
          entry.callback(now);
        } catch (error) {
          setTimeout(() => { throw error; }, 0);
        }
      }
    } finally {
      state.inSyntheticRafFlush = false;
      if (state.pendingRaf.size === 0) {
        state.rafChainDepth = 0;
      }
    }
  }

  function scheduleStalledRafFallback() {
    if (!isEmulationActive() || state.pendingRaf.size === 0) return;
    if (state.inSyntheticRafFlush) {
      state.rafChainDepth += 1;
    } else if (!state.microtaskRafScheduled && state.fallbackRafTimerId === null) {
      state.rafChainDepth = 0;
    }

    if (isNativelyHidden() && state.rafChainDepth < maxFastRafChain) {
      if (!state.microtaskRafScheduled) {
        state.microtaskRafScheduled = true;
        queueMicrotask(() => impl.flushStalledRaf?.());
      }
      return;
    }

    if (state.fallbackRafTimerId === null) {
      const delayMs = state.rafChainDepth < maxFastRafChain ? 40 : 200;
      state.fallbackRafTimerId = window.setTimeout(() => impl.flushStalledRaf?.(), delayMs);
    }
  }

  function patchedRequestAnimationFrameImpl(callback) {
    if (!natives.raf) return 0;
    if (typeof callback !== "function" || !isEmulationActive()) {
      return natives.raf(callback);
    }
    const id = ++state.rafSeq;
    const nativeId = natives.raf((ts) => {
      if (!state.pendingRaf.delete(id)) return;
      if (state.pendingRaf.size === 0 && state.fallbackRafTimerId !== null) {
        clearTimeout(state.fallbackRafTimerId);
        state.fallbackRafTimerId = null;
      }
      state.rafChainDepth = 0;
      callback(ts);
    });
    state.pendingRaf.set(id, { callback, nativeId });
    scheduleStalledRafFallback();
    return id;
  }

  function patchedCancelAnimationFrameImpl(id) {
    const entry = state.pendingRaf.get(id);
    if (entry) {
      state.pendingRaf.delete(id);
      natives.cancelRaf?.(entry.nativeId);
      if (state.pendingRaf.size === 0 && state.fallbackRafTimerId !== null) {
        clearTimeout(state.fallbackRafTimerId);
        state.fallbackRafTimerId = null;
      }
      return;
    }
    natives.cancelRaf?.(id);
  }

  // 3. 非表示タブ・背面ウィンドウ向け IntersectionObserver 自己修復ブリッジ
  // ネイティブで isIntersecting === true のみ可視通知済みとして記録し、
  // 初回 isIntersecting: false での永久ロックを防いで裏タブ wakeup / スクロール変化時に再フラッシュする
  function ensureIOInstanceState(instance) {
    if (!instance._targets) instance._targets = new Set();
    if (!instance._intersectedTargets) instance._intersectedTargets = new WeakSet();
    if (!instance._lastSyntheticMap) instance._lastSyntheticMap = new WeakMap();
    return instance;
  }

  function ioOnNativeEntries(instance, entries) {
    ensureIOInstanceState(instance);
    for (const entry of entries) {
      if (!entry?.target) continue;
      if (entry.isIntersecting === true) {
        instance._intersectedTargets.add(entry.target);
      } else {
        instance._intersectedTargets.delete(entry.target);
      }
    }
    instance._callback(entries, instance);
  }

  function ioScheduleFallbackFlush(instance) {
    ensureIOInstanceState(instance);
    if (instance._disconnected || !isEmulationActive()) return;
    if (isNativelyHidden()) {
      if (!instance._microtaskScheduled) {
        instance._microtaskScheduled = true;
        queueMicrotask(() => {
          instance._microtaskScheduled = false;
          if (!instance._disconnected) impl.ioFlushUnnotified?.(instance, { forceWakeup: false });
        });
      }
      return;
    }
    if (instance._timer === null) {
      instance._timer = window.setTimeout(() => {
        instance._timer = null;
        if (!instance._disconnected) impl.ioFlushUnnotified?.(instance, { forceWakeup: false });
      }, 45);
    }
  }

  function ioFlushUnnotified(instance, options = {}) {
    ensureIOInstanceState(instance);
    if (!isEmulationActive() || instance._disconnected || instance._targets.size === 0) return;
    const forceWakeup = options?.forceWakeup === true;
    const nowWall = getNowWallMs();
    const nowPerf = getNowPerfMs();
    const rootBounds = createRootBoundsRect(window.innerWidth || 1280, window.innerHeight || 900);
    const root = instance._native?.root || null;
    const syntheticEntries = [];

    for (const target of Array.from(instance._targets)) {
      if (!target?.isConnected) {
        instance._targets.delete(target);
        instance._intersectedTargets.delete(target);
        instance._lastSyntheticMap.delete(target);
        continue;
      }
      const rect = getSafeBoundingClientRect(target);
      const scrollSig = getScrollStateSignature(target, root);
      const top = roundPx(rect.top);
      const left = roundPx(rect.left);
      const width = roundPx(rect.width);
      const height = roundPx(rect.height);

      const isNativelyVisible = instance._intersectedTargets.has(target);
      const prev = instance._lastSyntheticMap.get(target);
      const movedOrScrolled = Boolean(
        prev && (
          prev.top !== top ||
          prev.left !== left ||
          prev.width !== width ||
          prev.height !== height ||
          prev.scrollSig !== scrollSig
        )
      );

      if (isNativelyVisible) {
        // ネイティブで可視確定済みなら、wakeup かつ位置/スクロール変化時のみ再評価
        if (!forceWakeup || !movedOrScrolled) continue;
      } else if (prev) {
        // 既に合成通知済みだが未可視：wakeup または位置/スクロール変化時のみ再フラッシュ
        if (!forceWakeup && !movedOrScrolled) continue;
      }

      // 最小スロットル 180ms（初回未通知 !prev は即時フラッシュ）
      if (prev && (nowWall - prev.at) < observerReflushThrottleMs) {
        continue;
      }

      instance._lastSyntheticMap.set(target, { at: nowWall, top, left, width, height, scrollSig });
      syntheticEntries.push({
        time: nowPerf,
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
        instance._callback(syntheticEntries, instance);
      } catch (error) {
        setTimeout(() => { throw error; }, 0);
      }
    }
  }

  function ioOnObserve(instance, target) {
    ensureIOInstanceState(instance);
    instance._disconnected = false;
    instance._native.observe(target);
    instance._targets.add(target);
    state.activeIOInstances.add(instance);
    if (isEmulationActive()) {
      impl.ioScheduleFlush?.(instance);
    }
  }

  function ioOnUnobserve(instance, target) {
    ensureIOInstanceState(instance);
    instance._native.unobserve(target);
    instance._targets.delete(target);
    instance._intersectedTargets.delete(target);
    instance._lastSyntheticMap.delete(target);
  }

  function ioOnDisconnect(instance) {
    ensureIOInstanceState(instance);
    instance._disconnected = true;
    instance._native.disconnect();
    instance._targets.clear();
    instance._intersectedTargets = new WeakSet();
    instance._lastSyntheticMap = new WeakMap();
    if (instance._timer !== null) {
      clearTimeout(instance._timer);
      instance._timer = null;
    }
    state.activeIOInstances.delete(instance);
  }

  // 4. 非表示タブ・背面ウィンドウ向け ResizeObserver 自己修復ブリッジ
  // 初回 0x0 通知だけでは永久ロックせず、wakeup 時の実サイズ変化や未通知フォールバックを再フラッシュする
  function ensureROInstanceState(instance) {
    if (!instance._targets) instance._targets = new Set();
    if (!instance._nativeSizedTargets) instance._nativeSizedTargets = new WeakMap();
    if (!instance._lastSyntheticSizeMap) instance._lastSyntheticSizeMap = new WeakMap();
    return instance;
  }

  function readResizeEntrySize(entry) {
    if (!entry || typeof entry !== "object") return { inlineSize: 0, blockSize: 0 };
    const borderBox = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
    if (borderBox && (Number(borderBox.inlineSize) > 0 || Number(borderBox.blockSize) > 0)) {
      return { inlineSize: Number(borderBox.inlineSize) || 0, blockSize: Number(borderBox.blockSize) || 0 };
    }
    const contentBox = Array.isArray(entry.contentBoxSize) ? entry.contentBoxSize[0] : entry.contentBoxSize;
    if (contentBox && (Number(contentBox.inlineSize) > 0 || Number(contentBox.blockSize) > 0)) {
      return { inlineSize: Number(contentBox.inlineSize) || 0, blockSize: Number(contentBox.blockSize) || 0 };
    }
    const rect = entry.contentRect;
    return { inlineSize: Number(rect?.width) || 0, blockSize: Number(rect?.height) || 0 };
  }

  function roOnNativeEntries(instance, entries) {
    ensureROInstanceState(instance);
    for (const entry of entries) {
      if (!entry?.target) continue;
      const { inlineSize, blockSize } = readResizeEntrySize(entry);
      if (inlineSize > 0 || blockSize > 0) {
        instance._nativeSizedTargets.set(entry.target, {
          inlineSize: roundPx(inlineSize),
          blockSize: roundPx(blockSize)
        });
      } else {
        // 0x0 通知だけではロックせず再フラッシュ可能にする
        instance._nativeSizedTargets.delete(entry.target);
      }
    }
    instance._callback(entries, instance);
  }

  function roScheduleFallbackFlush(instance) {
    ensureROInstanceState(instance);
    if (instance._disconnected || !isEmulationActive()) return;
    if (isNativelyHidden()) {
      if (!instance._microtaskScheduled) {
        instance._microtaskScheduled = true;
        queueMicrotask(() => {
          instance._microtaskScheduled = false;
          if (!instance._disconnected) impl.roFlushUnnotified?.(instance, { forceWakeup: false });
        });
      }
      return;
    }
    if (instance._timer === null) {
      instance._timer = window.setTimeout(() => {
        instance._timer = null;
        if (!instance._disconnected) impl.roFlushUnnotified?.(instance, { forceWakeup: false });
      }, 45);
    }
  }

  function roFlushUnnotified(instance, options = {}) {
    ensureROInstanceState(instance);
    if (!isEmulationActive() || instance._disconnected || instance._targets.size === 0) return;
    const forceWakeup = options?.forceWakeup === true;
    const nowWall = getNowWallMs();
    const entries = [];

    for (const target of Array.from(instance._targets)) {
      if (!target?.isConnected) {
        instance._targets.delete(target);
        instance._nativeSizedTargets.delete(target);
        instance._lastSyntheticSizeMap.delete(target);
        continue;
      }
      const rect = getSafeBoundingClientRect(target);
      const rawW = roundPx(rect.width);
      const rawH = roundPx(rect.height);
      const hasRealSize = rawW > 0 || rawH > 0;
      const inlineSize = rawW > 0 ? rawW : 800;
      const blockSize = rawH > 0 ? rawH : 600;
      const isFallback = !hasRealSize;

      const nativeSize = instance._nativeSizedTargets.get(target);
      const prevSynth = instance._lastSyntheticSizeMap.get(target);

      let shouldNotify = false;
      if (!nativeSize && !prevSynth) {
        shouldNotify = true;
      } else if (hasRealSize) {
        const differsFromNative = !nativeSize || nativeSize.inlineSize !== rawW || nativeSize.blockSize !== rawH;
        const differsFromSynth = !prevSynth || prevSynth.isFallback || prevSynth.inlineSize !== rawW || prevSynth.blockSize !== rawH;
        if (differsFromNative && differsFromSynth) {
          shouldNotify = true;
        }
      } else if (forceWakeup && !nativeSize && !prevSynth?.isFallback) {
        shouldNotify = true;
      }

      if (!shouldNotify) continue;
      if (prevSynth && (nowWall - prevSynth.at) < observerReflushThrottleMs) continue;

      instance._lastSyntheticSizeMap.set(target, { at: nowWall, inlineSize, blockSize, isFallback });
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
        instance._callback(entries, instance);
      } catch (error) {
        setTimeout(() => { throw error; }, 0);
      }
    }
  }

  function roOnObserve(instance, target, options) {
    ensureROInstanceState(instance);
    instance._disconnected = false;
    instance._native.observe(target, options);
    instance._targets.add(target);
    state.activeROInstances.add(instance);
    if (isEmulationActive()) {
      impl.roScheduleFlush?.(instance);
    }
  }

  function roOnUnobserve(instance, target) {
    ensureROInstanceState(instance);
    instance._native.unobserve(target);
    instance._targets.delete(target);
    instance._nativeSizedTargets.delete(target);
    instance._lastSyntheticSizeMap.delete(target);
  }

  function roOnDisconnect(instance) {
    ensureROInstanceState(instance);
    instance._disconnected = true;
    instance._native.disconnect();
    instance._targets.clear();
    instance._nativeSizedTargets = new WeakMap();
    instance._lastSyntheticSizeMap = new WeakMap();
    if (instance._timer !== null) {
      clearTimeout(instance._timer);
      instance._timer = null;
    }
    state.activeROInstances.delete(instance);
  }

  function pulseForegroundWakeup() {
    if (!isEmulationActive()) return;
    const vc = new Event("visibilitychange", { bubbles: true });
    const fc = new FocusEvent("focus", { bubbles: false });
    state.syntheticEvents.add(vc);
    state.syntheticEvents.add(fc);
    document.dispatchEvent(vc);
    window.dispatchEvent(fc);
    state.rafChainDepth = 0;
    flushStalledRaf();
    for (const io of state.activeIOInstances) impl.ioFlushUnnotified?.(io, { forceWakeup: true });
    for (const ro of state.activeROInstances) impl.roFlushUnnotified?.(ro, { forceWakeup: true });
  }

  // 5. Web Locks API による Chromium Intensive Wake Up Throttling（裏タブ5分後の1分凍結）免除
  function syncKeepaliveLock() {
    const shouldHold = isEmulationActive();
    if (shouldHold && !state.keepaliveLockHeld) {
      if (!navigator.locks?.request) return;
      state.keepaliveLockHeld = true;
      const lockName = `gemini-permissions-keepalive:${location.pathname}`;
      navigator.locks.request(lockName, { mode: "shared" }, () => new Promise((resolve) => {
        state.releaseKeepaliveLock = () => {
          state.releaseKeepaliveLock = null;
          state.keepaliveLockHeld = false;
          resolve();
        };
        if (!isEmulationActive()) {
          state.releaseKeepaliveLock();
        }
      })).catch(() => {
        state.keepaliveLockHeld = false;
        state.releaseKeepaliveLock = null;
      });
    } else if (!shouldHold && state.keepaliveLockHeld) {
      state.releaseKeepaliveLock?.();
    }
  }

  function healLegacyActiveAttribute() {
    if (state.syncingLegacyAttr || !document.documentElement) return;
    if (
      document.documentElement.getAttribute(gravityActiveAttr) === "true" &&
      document.documentElement.getAttribute(activeAttr) !== "true"
    ) {
      state.syncingLegacyAttr = true;
      try {
        document.documentElement.setAttribute(activeAttr, "true");
      } finally {
        state.syncingLegacyAttr = false;
      }
    }
  }

  function onAttrMutation() {
    healLegacyActiveAttribute();
    syncKeepaliveLock();
  }

  function onPageHide() {
    state.releaseKeepaliveLock?.();
  }

  function onBridgeWakeup() {
    healLegacyActiveAttribute();
    syncKeepaliveLock();
    pulseForegroundWakeup();
  }

  // 6. Passive read-only Gemini Web RPC observer (batchexecute / StreamGenerate)
  const rpcBridgeSource = "gemini-permissions:rpc-observer";
  const maxRpcInspectBytes = 4_000_000;

  function isAbortLikeError(err) {
    if (!err) return false;
    const name = typeof err.name === "string" ? err.name : "";
    if (name === "AbortError") return true;
    const msg = typeof err.message === "string" ? err.message : "";
    return /\babort(?:ed)?\b/i.test(msg);
  }

  function resetRpcFailureTracker() {
    state.consecutiveRpcNetworkFailures = 0;
    state.firstRpcFailureAt = 0;
  }

  function emitObservedRpcAnomaly(kind, detail = {}) {
    const now = Date.now();
    const minGapMs = kind === "http-429-or-block" ? 3_000 : 8_000;
    if (now - state.lastRpcAnomalyEmitAt < minGapMs) return;
    state.lastRpcAnomalyEmitAt = now;
    try {
      window.postMessage({
        source: rpcBridgeSource,
        type: "rpc-anomaly",
        kind,
        url: String(detail.url || ""),
        status: Number.isFinite(detail.status) ? detail.status : 0,
        count: Number.isFinite(detail.count) ? detail.count : 0,
        responseUrl: String(detail.responseUrl || ""),
        href: location.href,
        at: now
      }, location.origin);
    } catch {
      // Never disturb page execution
    }
  }

  function recordRpcNetworkFailure(reqUrl) {
    if (globalThis.navigator && globalThis.navigator.onLine === false) return;
    const now = Date.now();
    if (!state.firstRpcFailureAt || now - state.firstRpcFailureAt > 60_000) {
      state.firstRpcFailureAt = now;
      state.consecutiveRpcNetworkFailures = 1;
    } else {
      state.consecutiveRpcNetworkFailures += 1;
    }
    if (state.consecutiveRpcNetworkFailures >= 2) {
      emitObservedRpcAnomaly("consecutive-network-error", {
        url: reqUrl,
        count: state.consecutiveRpcNetworkFailures
      });
    }
  }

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
    resetRpcFailureTracker();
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

  function observedGeminiFetchImpl(input, init) {
    const reqUrl = typeof input === "string"
      ? input
      : (input instanceof URL ? input.href : (input && typeof input.url === "string" ? input.url : ""));
    const shouldInspect = isInterestingGeminiRpcUrl(reqUrl);
    if (shouldInspect) {
      try { globalThis[spaBridgeKey]?.notifyRpcStarted?.(reqUrl); } catch {}
    }
    const promise = natives.fetch(input, init);
    if (shouldInspect) {
      promise.then((response) => {
        try {
          if (!response) return;
          if (response.status === 429 || (response.redirected && /\/sorry\//i.test(response.url || ""))) {
            emitObservedRpcAnomaly("http-429-or-block", {
              url: reqUrl,
              status: response.status,
              responseUrl: response.url || ""
            });
            return;
          }
          if (!response.ok) return;
          resetRpcFailureTracker();
          const cloned = response.clone();
          cloned.text().then((txt) => {
            emitObservedRpcPayload(reqUrl, txt);
          }).catch(() => {});
        } catch {}
      }).catch((err) => {
        try {
          if (!isAbortLikeError(err)) {
            recordRpcNetworkFailure(reqUrl);
          }
        } catch {}
      });
    }
    return promise;
  }

  function observedGeminiXhrOpenImpl(method, url, ...rest) {
    try {
      const reqUrl = typeof url === "string" ? url : String(url || "");
      if (isInterestingGeminiRpcUrl(reqUrl)) {
        state.xhrMetaMap.set(this, { url: reqUrl });
      } else {
        state.xhrMetaMap.delete(this);
      }
    } catch {}
    return natives.xhrOpen.call(this, method, url, ...rest);
  }

  function observedGeminiXhrSendImpl(...args) {
    const meta = state.xhrMetaMap.get(this);
    if (meta) {
      try { globalThis[spaBridgeKey]?.notifyRpcStarted?.(meta.url); } catch {}
      this.addEventListener("load", function onObservedXhrLoad() {
        try {
          if (this.status === 429 || /\/sorry\//i.test(this.responseURL || "")) {
            emitObservedRpcAnomaly("http-429-or-block", {
              url: meta.url,
              status: this.status,
              responseUrl: this.responseURL || ""
            });
            return;
          }
          if (this.status >= 200 && this.status < 300) {
            resetRpcFailureTracker();
            if (this.responseType === "" || this.responseType === "text") {
              emitObservedRpcPayload(meta.url, this.responseText);
            }
          }
        } catch {}
      }, { once: true });
      this.addEventListener("error", function onObservedXhrError() {
        try {
          recordRpcNetworkFailure(meta.url);
        } catch {}
      }, { once: true });
    }
    return natives.xhrSend.apply(this, args);
  }

  // デリゲートの実装関数を常に最新バージョンへ差し替え
  Object.assign(impl, {
    isNativelyHidden,
    isEmulationActive,
    shieldBackgroundLifecycleEvent,
    flushStalledRaf,
    requestAnimationFrame: patchedRequestAnimationFrameImpl,
    cancelAnimationFrame: patchedCancelAnimationFrameImpl,
    ioOnNativeEntries,
    ioScheduleFlush: ioScheduleFallbackFlush,
    ioFlushUnnotified,
    ioOnObserve,
    ioOnUnobserve,
    ioOnDisconnect,
    roOnNativeEntries,
    roScheduleFlush: roScheduleFallbackFlush,
    roFlushUnnotified,
    roOnObserve,
    roOnUnobserve,
    roOnDisconnect,
    pulseForegroundWakeup,
    syncKeepaliveLock,
    healLegacyActiveAttribute,
    onAttrMutation,
    onPageHide,
    onBridgeWakeup,
    fetch: observedGeminiFetchImpl,
    xhrOpen: observedGeminiXhrOpenImpl,
    xhrSend: observedGeminiXhrSendImpl
  });

  // 初回のみネイティブ API / イベントリスナー / MutationObserver を 1 回だけインストール
  if (shouldInstallNativeWrappers) {
    // 1. Page Visibility & Focus エミュレーション
    if (natives.hiddenDesc?.configurable) {
      Object.defineProperty(Document.prototype, "hidden", {
        configurable: true,
        enumerable: true,
        get() {
          if (this === document && impl.isEmulationActive?.()) return false;
          return natives.hiddenDesc.get ? natives.hiddenDesc.get.call(this) : false;
        }
      });
    }

    if (natives.webkitHiddenDesc?.configurable) {
      Object.defineProperty(Document.prototype, "webkitHidden", {
        configurable: true,
        enumerable: true,
        get() {
          if (this === document && impl.isEmulationActive?.()) return false;
          return natives.webkitHiddenDesc.get ? natives.webkitHiddenDesc.get.call(this) : false;
        }
      });
    }

    if (natives.visDesc?.configurable) {
      Object.defineProperty(Document.prototype, "visibilityState", {
        configurable: true,
        enumerable: true,
        get() {
          if (this === document && impl.isEmulationActive?.()) return "visible";
          return natives.visDesc.get ? natives.visDesc.get.call(this) : "visible";
        }
      });
    }

    if (natives.webkitVisDesc?.configurable) {
      Object.defineProperty(Document.prototype, "webkitVisibilityState", {
        configurable: true,
        enumerable: true,
        get() {
          if (this === document && impl.isEmulationActive?.()) return "visible";
          return natives.webkitVisDesc.get ? natives.webkitVisDesc.get.call(this) : "visible";
        }
      });
    }

    if (typeof natives.hasFocus === "function") {
      Document.prototype.hasFocus = function patchedHasFocus() {
        if (this === document && impl.isEmulationActive?.()) return true;
        return natives.hasFocus.call(this);
      };
    }

    const lifecycleDelegate = (event) => impl.shieldBackgroundLifecycleEvent?.(event);
    for (const type of ["visibilitychange", "webkitvisibilitychange", "freeze"]) {
      document.addEventListener(type, lifecycleDelegate, true);
      window.addEventListener(type, lifecycleDelegate, true);
    }
    window.addEventListener("blur", lifecycleDelegate, true);

    // 2. rAF ラッパー
    window.requestAnimationFrame = function patchedRequestAnimationFrame(callback) {
      return impl.requestAnimationFrame(callback);
    };
    window.cancelAnimationFrame = function patchedCancelAnimationFrame(id) {
      return impl.cancelAnimationFrame(id);
    };

    // 3. IntersectionObserver ラッパー
    if (typeof natives.IntersectionObserver === "function") {
      const NativeIO = natives.IntersectionObserver;
      class PatchedIntersectionObserver {
        constructor(callback, options) {
          if (typeof callback !== "function") {
            throw new TypeError("IntersectionObserver callback must be a function");
          }
          this._callback = callback;
          this._targets = new Set();
          this._intersectedTargets = new WeakSet();
          this._lastSyntheticMap = new WeakMap();
          this._microtaskScheduled = false;
          this._timer = null;
          this._disconnected = false;
          this._native = new NativeIO((entries) => {
            impl.ioOnNativeEntries?.(this, entries);
          }, options);
          state.activeIOInstances.add(this);
        }

        get root() { return this._native.root; }
        get rootMargin() { return this._native.rootMargin; }
        get thresholds() { return this._native.thresholds; }
        get scrollMargin() { return this._native.scrollMargin; }

        observe(target) {
          impl.ioOnObserve?.(this, target);
        }

        unobserve(target) {
          impl.ioOnUnobserve?.(this, target);
        }

        disconnect() {
          impl.ioOnDisconnect?.(this);
        }

        takeRecords() {
          return this._native.takeRecords();
        }

        _scheduleFallbackFlush() {
          impl.ioScheduleFlush?.(this);
        }

        _flushUnnotified(options) {
          impl.ioFlushUnnotified?.(this, options);
        }
      }
      window.IntersectionObserver = PatchedIntersectionObserver;
    }

    // 4. ResizeObserver ラッパー
    if (typeof natives.ResizeObserver === "function") {
      const NativeRO = natives.ResizeObserver;
      class PatchedResizeObserver {
        constructor(callback) {
          if (typeof callback !== "function") {
            throw new TypeError("ResizeObserver callback must be a function");
          }
          this._callback = callback;
          this._targets = new Set();
          this._nativeSizedTargets = new WeakMap();
          this._lastSyntheticSizeMap = new WeakMap();
          this._microtaskScheduled = false;
          this._timer = null;
          this._disconnected = false;
          this._native = new NativeRO((entries) => {
            impl.roOnNativeEntries?.(this, entries);
          });
          state.activeROInstances.add(this);
        }

        observe(target, options) {
          impl.roOnObserve?.(this, target, options);
        }

        unobserve(target) {
          impl.roOnUnobserve?.(this, target);
        }

        disconnect() {
          impl.roOnDisconnect?.(this);
        }

        _scheduleFallbackFlush() {
          impl.roScheduleFlush?.(this);
        }

        _flushUnnotified(options) {
          impl.roFlushUnnotified?.(this, options);
        }
      }
      window.ResizeObserver = PatchedResizeObserver;
    }

    // 5. 属性監視・pagehide・wakeup イベント（初回 1 回だけ登録）
    coreDelegate.attrObserver = new MutationObserver(() => {
      impl.onAttrMutation?.();
    });
    if (document.documentElement) {
      coreDelegate.attrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [activeAttr, gravityActiveAttr]
      });
    }
    window.addEventListener("pagehide", () => impl.onPageHide?.());

    const wakeupDelegate = () => impl.onBridgeWakeup?.();
    window.addEventListener(wakeupEventName, wakeupDelegate);
    window.addEventListener(gravityWakeupEventName, wakeupDelegate);

    // 6. fetch / XHR ラッパー（初回 1 回だけインストール）
    if (natives.fetch) {
      window.fetch = function observedGeminiFetch(input, init) {
        return impl.fetch(input, init);
      };
    }

    if (typeof natives.xhrOpen === "function" && typeof natives.xhrSend === "function") {
      XMLHttpRequest.prototype.open = function observedGeminiXhrOpen(method, url, ...rest) {
        return impl.xhrOpen.call(this, method, url, ...rest);
      };
      XMLHttpRequest.prototype.send = function observedGeminiXhrSend(...args) {
        return impl.xhrSend.apply(this, args);
      };
    }
  }

  healLegacyActiveAttribute();
  syncKeepaliveLock();
  try {
    document.documentElement?.setAttribute?.("data-gg-core-bridge", String(coreBridgeVersion));
  } catch {}

  globalThis[bridgeKey] = {
    version: coreBridgeVersion,
    delegateKey: coreDelegateKey,
    swapCount: coreDelegate.swapCount,
    pulse: pulseForegroundWakeup,
    syncKeepaliveLock,
    isLockHeld: () => state.keepaliveLockHeld,
    isEmulationActive,
    navigateSpa: globalThis[spaBridgeKey]?.navigateSpa
  };
})();
