(() => {
  const bridgeKey = "__geminiPermissionsPageBridge";
  const coreBridgeVersion = 2;
  const spaBridgeKey = "__geminiPermissionsSpaNavBridge";
  const spaBridgeVersion = 3;
  const spaNavChannel = "gemini-permissions:spa-nav";

  // 0. Idempotent 3-Tier MAIN-World SPA Router Bridge + Live Structure Telemetry (v4.19.2)
  if (!globalThis[spaBridgeKey] || globalThis[spaBridgeKey].version !== spaBridgeVersion) {
    const preservedBootId = globalThis[spaBridgeKey]?.bootId || Math.random().toString(36).slice(2, 10);
    try { globalThis[spaBridgeKey]?.dispose?.(); } catch {}

    const rpcListeners = new Set();
    let activeTitleGuardCleanup = null;
    let currentNavSeq = 0;

    const sidebarTargetSelector =
      "a[href*='/app/'], a[href*='/gem/'], [data-test-id='conversation'], [data-conversation-id], [data-conv-id], .conversation-items-container [jslog*='c_'], .conversations-container [jslog*='c_'], bard-sidenav [jslog*='c_']";

    try {
      document.documentElement?.setAttribute?.("data-gg-spa-bridge", String(spaBridgeVersion));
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

      // v4.19.11: Give patrol one more sidebar / synthetic delegated click attempt before returning router-unresponsive
      if (replaceHistory) {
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
        window.postMessage({
          source: spaNavChannel,
          type: "navigate-result",
          requestId,
          result
        }, location.origin);
      }).catch((err) => {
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
      bootId: preservedBootId,
      navigateSpa,
      probeLiveStructure,
      notifyRpcStarted,
      dispose() {
        clearActiveTitleGuard();
        window.removeEventListener("message", onWindowMessage);
        rpcListeners.clear();
      }
    };
  }

  if (globalThis[bridgeKey]?.version === coreBridgeVersion) {
    globalThis[bridgeKey].navigateSpa = globalThis[spaBridgeKey]?.navigateSpa;
    return;
  }

  const bootStartedAt = Date.now();
  const bootGraceMs = 15_000;
  const activeAttr = "data-gemini-permissions-active";
  const gravityActiveAttr = "data-gemini-gravity-active";
  const wakeupEventName = "gemini-permissions:wakeup";
  const gravityWakeupEventName = "gemini-gravity:wakeup";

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
    const gravityAttr = document.documentElement?.getAttribute(gravityActiveAttr);
    const legacyAttr = document.documentElement?.getAttribute(activeAttr);
    // 旧 Gemini Permissions 拡張が共存して data-gemini-permissions-active="false" に上書きしても、
    // Gravity 側 (data-gemini-gravity-active="true") が監視中なら裏タブ描画維持を絶対に切らない
    if (gravityAttr === "true" || legacyAttr === "true") return true;
    if (gravityAttr === "false" || legacyAttr === "false") return false;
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

  let syncingLegacyAttr = false;
  function healLegacyActiveAttribute() {
    if (syncingLegacyAttr || !document.documentElement) return;
    if (
      document.documentElement.getAttribute(gravityActiveAttr) === "true" &&
      document.documentElement.getAttribute(activeAttr) !== "true"
    ) {
      syncingLegacyAttr = true;
      try {
        document.documentElement.setAttribute(activeAttr, "true");
      } finally {
        syncingLegacyAttr = false;
      }
    }
  }

  const attrObserver = new MutationObserver(() => {
    healLegacyActiveAttribute();
    syncKeepaliveLock();
  });
  if (document.documentElement) {
    attrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [activeAttr, gravityActiveAttr]
    });
  }
  healLegacyActiveAttribute();
  syncKeepaliveLock();
  window.addEventListener("pagehide", () => releaseKeepaliveLock?.());

  const onBridgeWakeup = () => {
    healLegacyActiveAttribute();
    syncKeepaliveLock();
    pulseForegroundWakeup();
  };
  window.addEventListener(wakeupEventName, onBridgeWakeup);
  window.addEventListener(gravityWakeupEventName, onBridgeWakeup);

  // 6. Passive read-only Gemini Web RPC observer (batchexecute / StreamGenerate)
  // Extracts conversation list updates & deep turn histories without altering network behavior.
  const rpcBridgeSource = "gemini-permissions:rpc-observer";
  const maxRpcInspectBytes = 4_000_000;
  const nativeFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
  const nativeXhrOpen = globalThis.XMLHttpRequest?.prototype?.open;
  const nativeXhrSend = globalThis.XMLHttpRequest?.prototype?.send;
  const xhrMetaMap = new WeakMap();
  let consecutiveRpcNetworkFailures = 0;
  let firstRpcFailureAt = 0;
  let lastRpcAnomalyEmitAt = 0;

  function isAbortLikeError(err) {
    if (!err) return false;
    const name = typeof err.name === "string" ? err.name : "";
    if (name === "AbortError") return true;
    const msg = typeof err.message === "string" ? err.message : "";
    return /\babort(?:ed)?\b/i.test(msg);
  }

  function resetRpcFailureTracker() {
    consecutiveRpcNetworkFailures = 0;
    firstRpcFailureAt = 0;
  }

  function emitObservedRpcAnomaly(kind, detail = {}) {
    const now = Date.now();
    const minGapMs = kind === "http-429-or-block" ? 3_000 : 8_000;
    if (now - lastRpcAnomalyEmitAt < minGapMs) return;
    lastRpcAnomalyEmitAt = now;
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
    if (!firstRpcFailureAt || now - firstRpcFailureAt > 60_000) {
      firstRpcFailureAt = now;
      consecutiveRpcNetworkFailures = 1;
    } else {
      consecutiveRpcNetworkFailures += 1;
    }
    if (consecutiveRpcNetworkFailures >= 2) {
      emitObservedRpcAnomaly("consecutive-network-error", {
        url: reqUrl,
        count: consecutiveRpcNetworkFailures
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

  if (nativeFetch) {
    window.fetch = function observedGeminiFetch(input, init) {
      const reqUrl = typeof input === "string"
        ? input
        : (input instanceof URL ? input.href : (input && typeof input.url === "string" ? input.url : ""));
      const shouldInspect = isInterestingGeminiRpcUrl(reqUrl);
      if (shouldInspect) {
        try { globalThis[spaBridgeKey]?.notifyRpcStarted?.(reqUrl); } catch {}
      }
      const promise = nativeFetch(input, init);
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
      return nativeXhrSend.apply(this, args);
    };
  }

  globalThis[bridgeKey] = {
    version: coreBridgeVersion,
    pulse: pulseForegroundWakeup,
    syncKeepaliveLock,
    isLockHeld: () => keepaliveLockHeld,
    isEmulationActive,
    navigateSpa: globalThis[spaBridgeKey]?.navigateSpa
  };
})();
