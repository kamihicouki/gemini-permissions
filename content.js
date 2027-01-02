(() => {
  const instanceKey = "__geminiCommandApproval";
  const version = chrome.runtime.getManifest().version;
  const previous = globalThis[instanceKey];
  if (previous?.version === version && previous.isAlive()) return;
  previous?.dispose();

  // 旧バージョンが残したエフォート選択バーの DOM / ストレージ残骸を回収
  for (const legacyId of ["gp-model-effort-bar", "gp-model-effort-style", "gp-model-effort-toast"]) {
    document.getElementById(legacyId)?.remove();
  }
  try { localStorage.removeItem("gp_selected_effort_level"); } catch {}

  const activeAttr = "data-gemini-permissions-active";
  const gravityActiveAttr = "data-gemini-gravity-active";
  const wakeupEventName = "gemini-permissions:wakeup";
  const gravityWakeupEventName = "gemini-gravity:wakeup";
  const alwaysAllowLabelPattern = /^(?:always\s+allow|allow\s+always|always\s+permit|always\s+approve|allow\s+all|allow\s+for\s+this\s+(?:session|chat|conversation)|allow\s+in\s+this\s+(?:session|chat|conversation)|常に許可|常に許可する|いつも許可|いつも許可する|すべて許可|すべて許可する|常に承認|常に承認する|すべて承認|すべて承認する|今後(?:は)?常に許可(?:する)?|このセッション中は許可(?:する)?|このチャットでは常に許可(?:する)?|この会話では常に許可(?:する)?|このタスクでは常に許可(?:する)?|始终允许|总是允许|全部允许|在此(?:会话|对话)中始终允许|在此(?:会话|对话)中总是允许|始終允許|總是允許|全部允許|在此(?:會話|對話)中始終允許|在此(?:會話|對話)中總是允許)$/i;
  const primaryAllowLabelPattern = /^(?:allow|approve|permit|accept|authorize|allow\s+access|grant\s+access|approve\s+(?:and|&)\s+continue|allow\s+(?:and|&)\s+continue|unblock|yes,?\s*(?:allow|approve)|許可|許可する|許可して続行(?:する)?|(?:[^.!?\n]{1,40}への)?アクセスを許可(?:する)?|接続を許可(?:する)?|実行を許可(?:する)?|承認|承認する|承認して続行(?:する)?|タスクを承認(?:する)?|ブロックを解除(?:する)?|承諾|承諾する|はい、?\s*(?:許可|承認)(?:する)?|允许|批准|同意|接受|是[，,]?\s*允许|允許|是[，,]?\s*允許)$/i;
  const onceAllowLabelPattern = /^(?:allow\s+once|allow\s+this\s+time|allow\s+just\s+once|allow\s+for\s+now|一度許可|一度許可する|一度だけ許可|一度だけ許可する|一度のみ許可|一度のみ許可する|1度許可|1度許可する|1度だけ許可|1度だけ許可する|1度のみ許可|1度のみ許可する|今回のみ許可|今回のみ許可する|今回だけ許可|今回だけ許可する|1回許可|1回許可する|1回だけ許可|1回だけ許可する|1回のみ許可|1回のみ許可する|今回のみ|一度のみ|一度だけ|1回のみ|1回だけ|仅允许这一次|仅允许一次|仅本次允许|允许一次|仅此一次|仅这一次|僅允許這一次|僅允許一次|僅本次允許|允許一次|僅此一次|僅這一次)$/i;
  const proceedAllowLabelPattern = /^(?:confirm|confirm\s+(?:and|&)\s+continue|continue|continue\s+without\s+(?:a\s+)?backup|proceed|resume|run|run\s+command|execute|yes,?\s*(?:continue|proceed)|確認|確認する|確認して続行(?:する)?|実行|実行する|続行|続行する|続ける|このまま続行(?:する)?|バックアップ(?:なし|を行わず)に続行(?:する)?|再開|再開する|はい、?\s*続行(?:する)?|确认|确定|继续|运行|运行命令|执行|执行命令|是[，,]?\s*继续|確認|確定|繼續|運行|運行命令|執行|執行命令|是[，,]?\s*繼續)$/i;
  const pairedYesAllowLabelPattern = /^(?:yes|はい)$/i;
  const explicitPermissionLabelPattern = /^(?:allow|allow\s+once|allow\s+this\s+time|allow\s+just\s+once|allow\s+for\s+now|always\s+allow|allow\s+always|always\s+permit|always\s+approve|allow\s+all|allow\s+access|grant\s+access|authorize|allow\s+for\s+this\s+(?:session|chat|conversation)|allow\s+in\s+this\s+(?:session|chat|conversation)|approve|approve\s+(?:and|&)\s+continue|allow\s+(?:and|&)\s+continue|continue\s+without\s+(?:a\s+)?backup|unblock|permit|yes,?\s*(?:allow|approve)|許可|許可する|許可して続行(?:する)?|(?:[^.!?\n]{1,40}への)?アクセスを許可(?:する)?|接続を許可(?:する)?|実行を許可(?:する)?|一度許可|一度許可する|一度だけ許可|一度だけ許可する|一度のみ許可|一度のみ許可する|1度許可|1度許可する|1度だけ許可|1度だけ許可する|1度のみ許可|1度のみ許可する|今回のみ許可|今回のみ許可する|今回だけ許可|今回だけ許可する|1回許可|1回許可する|1回だけ許可|1回だけ許可する|1回のみ許可|1回のみ許可する|常に許可|常に許可する|いつも許可|いつも許可する|すべて許可|すべて許可する|常に承認|常に承認する|すべて承認|すべて承認する|今後(?:は)?常に許可(?:する)?|このセッション中は許可(?:する)?|このチャットでは常に許可(?:する)?|この会話では常に許可(?:する)?|このタスクでは常に許可(?:する)?|バックアップ(?:なし|を行わず)に続行(?:する)?|承認|承認する|承認して続行(?:する)?|タスクを承認(?:する)?|ブロックを解除(?:する)?|はい、?\s*(?:許可|承認)(?:する)?|始终允许|总是允许|全部允许|在此(?:会话|对话)中始终允许|在此(?:会话|对话)中总是允许|始終允許|總是允許|全部允許|在此(?:會話|對話)中始終允許|在此(?:會話|對話)中總是允許|允许|批准|同意|是[，,]?\s*允许|允許|是[，,]?\s*允許|仅允许这一次|仅允许一次|仅本次允许|允许一次|僅允許這一次|僅允許一次|僅本次允許|允許一次)$/i;
  const allowLabelPattern = /^(?:allow|allow\s+once|allow\s+this\s+time|allow\s+just\s+once|allow\s+for\s+now|always\s+allow|allow\s+always|always\s+permit|always\s+approve|allow\s+all|allow\s+access|grant\s+access|authorize|allow\s+for\s+this\s+(?:session|chat|conversation)|allow\s+in\s+this\s+(?:session|chat|conversation)|approve|approve\s+(?:and|&)\s+continue|allow\s+(?:and|&)\s+continue|unblock|permit|accept|confirm|confirm\s+(?:and|&)\s+continue|continue|continue\s+without\s+(?:a\s+)?backup|proceed|resume|run|run\s+command|execute|yes,?\s*(?:allow|approve|continue|proceed)|許可|許可する|許可して続行(?:する)?|(?:[^.!?\n]{1,40}への)?アクセスを許可(?:する)?|接続を許可(?:する)?|実行を許可(?:する)?|一度許可|一度許可する|一度だけ許可|一度だけ許可する|一度のみ許可|一度のみ許可する|1度許可|1度許可する|1度だけ許可|1度だけ許可する|1度のみ許可|1度のみ許可する|今回のみ許可|今回のみ許可する|今回だけ許可|今回だけ許可する|1回許可|1回許可する|1回だけ許可|1回だけ許可する|1回のみ許可|1回のみ許可する|今回のみ|一度のみ|一度だけ|1回のみ|1回だけ|常に許可|常に許可する|いつも許可|いつも許可する|すべて許可|すべて許可する|常に承認|常に承認する|すべて承認|すべて承認する|今後(?:は)?常に許可(?:する)?|このセッション中は許可(?:する)?|このチャットでは常に許可(?:する)?|この会話では常に許可(?:する)?|このタスクでは常に許可(?:する)?|承認|承認する|承認して続行(?:する)?|タスクを承認(?:する)?|ブロックを解除(?:する)?|承諾|承諾する|確認|確認する|確認して続行(?:する)?|実行|実行する|続行|続行する|続ける|このまま続行(?:する)?|バックアップ(?:なし|を行わず)に続行(?:する)?|再開|再開する|はい、?\s*(?:許可|承認|続行)(?:する)?|始终允许|总是允许|全部允许|在此(?:会话|对话)中始终允许|在此(?:会话|对话)中总是允许|始終允許|總是允許|全部允許|在此(?:會話|對話)中始終允許|在此(?:會話|對話)中總是允許|允许|批准|同意|接受|是[，,]?\s*允许|允許|是[，,]?\s*允許|仅允许这一次|仅允许一次|仅本次允许|允许一次|仅此一次|仅这一次|僅允許這一次|僅允許一次|僅本次允許|允許一次|僅此一次|僅這一次|确认|确定|继续|运行|运行命令|执行|执行命令|是[，,]?\s*继续|確認|確定|繼續|運行|運行命令|執行|執行命令|是[，,]?\s*繼續)$/i;
  const rejectLabelPattern = /^(?:reject|deny|cancel|decline|disallow|skip|stop|abort|dismiss|don['’]t\s+allow|do\s+not\s+allow|not\s+now|no|拒否|拒否する|許可しない|不許可|承認しない|実行しない|続行しない|停止|停止する|中止|中止する|スキップ|スキップする|キャンセル|却下|いいえ|今はしない|拒绝|不允许|不同意|取消|跳过|停止|中止|关闭|否|暂不|不批准|不执行|不继续|拒絕|不允許|跳過|關閉|暫不|不執行|不繼續)$/i;
  const retryCooldownMs = 800;
  const maxUnconfirmedRetries = 4;
  const approvedRelockReleaseMs = 5000;
  const unconfirmedResetAfterMs = 12000;
  const stateUnavailableResetAfterMs = 10000;
  const wakeRetryDelays = [140, 360, 850];

  const cardIds = new WeakMap();
  const approvedButtons = new WeakMap();
  const notifiedPendingCards = new WeakSet();
  let unconfirmedAttempts = new WeakMap();
  let stateUnavailableAttempts = new WeakMap();
  const reportedHeldReasons = new WeakMap();
  const explicitOnlyFallbackCards = new WeakSet();
  const cardDiscoveryMeta = new WeakMap();
  const trackedTimers = new Set();
  const patrolNavigateTimers = new Set();
  let disposed = false;
  let lastEmittedLiveStatusKey = "";
  let patrolNavState = { targetCid: "", preNavTurnSig: "", startedAt: 0 };
  let lastVirtualScrollFollowupAt = 0;
  let virtualScrollFollowupTimer;
  let lastUserScrollIntentAt = 0;

  function onGlobalUserScrollIntent() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    lastUserScrollIntentAt = Date.now();
  }

  function isInvalidatedContextError(err) {
    return /Extension context invalidated/i.test(String(err?.message || err || ""));
  }

  function isExtensionContextValid() {
    if (disposed) return false;
    try {
      return Boolean(globalThis.chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function trackTimeout(fn, delayMs) {
    if (disposed) return undefined;
    const tid = setTimeout(() => {
      trackedTimers.delete(tid);
      if (disposed || !isExtensionContextValid()) {
        dispose();
        return;
      }
      fn();
    }, delayMs);
    trackedTimers.add(tid);
    return tid;
  }

  function clearTrackedTimeout(tid) {
    if (tid === undefined || tid === null) return;
    clearTimeout(tid);
    trackedTimers.delete(tid);
  }

  function clearPatrolNavigateTimers() {
    for (const tid of patrolNavigateTimers) {
      clearTrackedTimeout(tid);
    }
    patrolNavigateTimers.clear();
  }

  function safeRuntimeSendMessage(payload, { onCatch = null } = {}) {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return Promise.resolve(undefined);
    }
    try {
      const p = chrome.runtime.sendMessage(payload);
      if (p && typeof p.catch === "function") {
        return p.catch((err) => {
          if (isInvalidatedContextError(err) || !isExtensionContextValid()) {
            dispose();
          }
          if (typeof onCatch === "function") onCatch(err);
          return undefined;
        });
      }
      return Promise.resolve(p);
    } catch (err) {
      if (isInvalidatedContextError(err) || !isExtensionContextValid()) {
        dispose();
      }
      if (typeof onCatch === "function") onCatch(err);
      return Promise.resolve(undefined);
    }
  }

  function resetApprovalAttemptLocks() {
    unconfirmedAttempts = new WeakMap();
    stateUnavailableAttempts = new WeakMap();
  }

  function isButtonLockedAsApproved(allow) {
    const entry = approvedButtons.get(allow);
    if (!entry) return false;
    const approvedAt = typeof entry === "number" ? entry : Number(entry.approvedAt) || 0;
    // クリック直後に一瞬 :disabled になって登録された後、裏タブ RPC 失敗等で再び有効に戻り
    // 5000ms 以上承認待ちカードとして残存している場合はロックを解除して再承認可能にする
    if (approvedAt > 0 && (Date.now() - approvedAt) >= approvedRelockReleaseMs && isAvailable(allow)) {
      approvedButtons.delete(allow);
      return false;
    }
    return true;
  }

  async function sendRuntimeMessageWithWakeRetry(payload, retryDelays = wakeRetryDelays, options = {}) {
    const shouldContinueRetry = typeof options?.shouldContinueRetry === "function"
      ? options.shouldContinueRetry
      : null;
    let lastRes = undefined;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      if (disposed || !isExtensionContextValid()) {
        dispose();
        return undefined;
      }
      if (attempt > 0 && shouldContinueRetry && !shouldContinueRetry()) {
        return { granted: false, reason: "changed-before-click", abortedBeforeRetry: true };
      }
      try {
        const res = await chrome.runtime.sendMessage(payload);
        if (res !== undefined && res !== null) {
          if (payload?.type === "claim" && res?.reason === "state-unavailable" && attempt < retryDelays.length) {
            lastRes = res;
          } else {
            return res;
          }
        }
      } catch (err) {
        if (isInvalidatedContextError(err) || !isExtensionContextValid()) {
          dispose();
          return undefined;
        }
        // MV3 Service Worker waking or reloading; retry after short backoff
      }
      if (attempt < retryDelays.length) {
        await new Promise((resolve) => trackTimeout(resolve, retryDelays[attempt]));
        if (disposed || !isExtensionContextValid()) {
          dispose();
          return undefined;
        }
        if (shouldContinueRetry && !shouldContinueRetry()) {
          return { granted: false, reason: "changed-before-click", abortedBeforeRetry: true };
        }
      }
    }
    return lastRes;
  }
  const inFlightKeys = new Set();
  const instanceId = crypto.randomUUID();
  const observedAttributes = [
    "disabled",
    "hidden",
    "aria-disabled",
    "class",
    "inert",
    "style",
    "aria-label"
  ];

  let lastCardId = 0;
  let dashboardMonitoring = false;
  let monitorRevision = 0;
  let autoApprovalRevision = 0;
  let autoApprovalConfig = {
    masterPaused: false,
    targets: []
  };
  let timer;
  let retryTimer;
  let fallbackScanInterval;
  let microtaskScheduled = false;
  let immediateEvalTimer;
  let lastImmediateEvalAt = 0;
  let deleteModalCheckTimer;
  let heartbeatFollowupTimer;
  const buttonLabelCache = new WeakMap();
  let lastObservedHref = location.href;
  let lastStatus;
  let resourceScanTimer;
  const lastResourceFingerprints = new Map();
  const lastBodyFingerprints = new Map();
  let evaluating = false;
  let pendingEvaluate = false;
  const observer = new MutationObserver(onDomMutation);

  const sidebarConvLinkSelector = "a[href*='/app/'], a[href*='/gem/']";
  const sidebarConvItemSelector = "a[href*='/app/'], a[href*='/gem/'], [data-test-id='conversation'], [data-conversation-id], [data-conv-id], .conversation-items-container [jslog*='c_'], .conversations-container [jslog*='c_']";

  function currentUrl() {
    return /^(?:\/u\/\d+)?\/(?:app\/[A-Za-z0-9_-]+|gem\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)(?:\/|$)/.test(location.pathname)
      ? location.href
      : null;
  }

  function extractConversationId(value) {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (/^[A-Za-z0-9_-]{4,128}$/.test(trimmed)) return trimmed;
    const pageOrigin = location.origin || (typeof location.href === "string" && URL.canParse(location.href) ? new URL(location.href).origin : "https://gemini.google.com");
    let url = null;
    try {
      if (trimmed.startsWith("/")) {
        url = new URL(trimmed, pageOrigin);
      } else if (URL.canParse(trimmed)) {
        url = new URL(trimmed);
      }
    } catch {
      return "";
    }
    if (!url || url.origin !== pageOrigin) return "";
    const match = url.pathname.match(/^(?:\/u\/\d+)?\/(?:app\/([A-Za-z0-9_-]+)|gem\/[A-Za-z0-9_-]+\/([A-Za-z0-9_-]+))(?:\/|$)/);
    return match ? (match[1] || match[2] || "") : "";
  }

  function currentTargetMode() {
    if (!autoApprovalConfig || autoApprovalConfig.masterPaused) return "review";
    const cid = extractConversationId(currentUrl());
    if (!cid || !Array.isArray(autoApprovalConfig.targets)) return "review";
    const entry = autoApprovalConfig.targets.find((target) => target?.id === cid);
    if (!entry) return "review";
    if (typeof entry.mode === "string") return entry.mode;
    return entry.watching === true ? "turbo" : "review";
  }

  function isTargetConversation() {
    return currentTargetMode() === "turbo";
  }

  let isPatrolWorkerTab = false;
  let patrolHibernating = false;
  let smoothLoopBackgroundBridgeHold = false;
  let bypassSidebarInterceptUntil = 0;

  function emitBridgeWakeup() {
    if (typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
    window.dispatchEvent(new CustomEvent(gravityWakeupEventName));
    window.dispatchEvent(new CustomEvent(wakeupEventName));
  }

  function syncPageBridgeState(sendWakeup = false) {
    const active = smoothLoopBackgroundBridgeHold || (!patrolHibernating && (isTargetConversation() || isPatrolWorkerTab));
    if (document.documentElement) {
      // v4.20.2: Avoid prematurely writing "false" on cold background tabs before first config/patrol-navigate arrives,
      // preserving page-bridge.js's 15s bootGraceMs visibility/rAF/WebLock emulation during Angular hydration.
      const preserveColdBackgroundBootGrace = !active && autoApprovalRevision === 0 && document.visibilityState !== "visible";
      if (!preserveColdBackgroundBootGrace) {
        document.documentElement.setAttribute(gravityActiveAttr, active ? "true" : "false");
        document.documentElement.setAttribute(activeAttr, active ? "true" : "false");
      }
    }
    if (active && sendWakeup) {
      emitBridgeWakeup();
    }
  }

  function syncFallbackScanner() {
    const shouldPoll = isTargetConversation();
    if (shouldPoll && fallbackScanInterval === undefined) {
      fallbackScanInterval = setInterval(() => {
        if (Date.now() < inFlightSpaNavUntil) return;
        if (disposed || !isExtensionContextValid()) { dispose(); return; }
        if (location.href !== lastObservedHref) {
          onUrlChanged();
          return;
        }
        if (isTargetConversation()) {
          emitBridgeWakeup();
          void evaluateAutoApproval();
        }
      }, 2500);
    } else if (!shouldPoll && fallbackScanInterval !== undefined) {
      clearInterval(fallbackScanInterval);
      fallbackScanInterval = undefined;
    }
  }

  function hasAnyWatchedConversation() {
    return !autoApprovalConfig?.masterPaused &&
      Array.isArray(autoApprovalConfig?.targets) &&
      autoApprovalConfig.targets.some((t) => t.mode === "turbo" || t.watching === true);
  }

  function syncObserver(sendWakeup = false) {
    const targetActive = isTargetConversation();
    const active = dashboardMonitoring || targetActive || hasAnyWatchedConversation() || autoApprovalConfig?.deleteAssist?.autoConfirmEnabled === true;
    syncPageBridgeState(sendWakeup);
    syncFallbackScanner();
    if (active) {
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: observedAttributes
      });
      scheduleReport();
    } else {
      observer.disconnect();
      clearTrackedTimeout(timer);
      timer = undefined;
      clearTrackedTimeout(retryTimer);
      retryTimer = undefined;
      clearTrackedTimeout(immediateEvalTimer);
      immediateEvalTimer = undefined;
      clearTrackedTimeout(deleteModalCheckTimer);
      deleteModalCheckTimer = undefined;
      clearTrackedTimeout(heartbeatFollowupTimer);
      heartbeatFollowupTimer = undefined;
      clearTrackedTimeout(virtualScrollFollowupTimer);
      virtualScrollFollowupTimer = undefined;
    }
  }

  function hasRenderedTurnsInMain() {
    const root = document.querySelector("main, [role='main'], chat-window");
    if (!root) return false;
    return Boolean(root.querySelector(bodyTurnSel));
  }

  function onUrlChanged({ deferSidebarScan = false, knownTitle = "", knownInSidebar = false } = {}) {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    lastObservedHref = location.href;
    lastStatus = undefined;
    const now = Date.now();
    const nowCid = extractConversationId(location.href);
    if (nowCid) {
      // v4.19.6: O(1) single-node title/presence lookup — never synchronously scrape 500-881 sidebar nodes or force layout reflow during SPA route transitions
      const directNode = deferSidebarScan && knownTitle ? null : findSidebarLinkById(nowCid);
      let resolvedTitle = typeof knownTitle === "string" ? knownTitle.trim() : "";
      if (!resolvedTitle && directNode) {
        try {
          const row = getSidebarRowContainer(directNode, nowCid);
          resolvedTitle = extractCleanTextFromSidebarLink(directNode, row) || "";
        } catch {}
      }
      activeConvEntryWatch = {
        cid: nowCid,
        enteredAt: now,
        hadTurns: hasRenderedTurnsInMain(),
        wasInTopSidebar: Boolean(knownInSidebar || directNode)
      };
      scheduleNotFoundCheckForConversation(nowCid);
      void chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "active-url-changed",
        id: nowCid,
        url: location.href,
        title: resolvedTitle
      }).catch(() => {});
    } else if (
      isRootGeminiAppLocation() &&
      activeConvEntryWatch.cid &&
      (now - activeConvEntryWatch.enteredAt < 3200) &&
      (now - lastUserNewChatClickAt > 4500) &&
      (now - lastUserHistoryNavAt > 4500) &&
      !isPatrolWorkerTab
    ) {
      const watchSnap = { ...activeConvEntryWatch };
      const bouncedCid = watchSnap.cid;
      trackTimeout(() => {
        if (reportedDeletedConvIds.has(bouncedCid)) return;
        if (!isRootGeminiAppLocation()) return;
        if (Date.now() - lastUserNewChatClickAt <= 4500) return;
        if (Date.now() - lastUserHistoryNavAt <= 4500) return;
        const hasBanner = hasDeletedOrNotFoundBanner();
        const sb = extractSidebarConversations();
        const navRoot = resolveSidebarNavRoot();
        const scrollEl = findSidebarScrollContainer(navRoot);
        const unScrolled = !scrollEl || scrollEl.scrollTop <= 40;
        const vanishedFromTopSidebar = Boolean(
          !watchSnap.hadTurns &&
          watchSnap.wasInTopSidebar &&
          unScrolled &&
          sb.length > 0 &&
          !sb.some((x) => x.id === bouncedCid)
        );
        const explicitlyArmed = (pendingDeleteArmedMap.get(bouncedCid) || 0) > Date.now();
        if (hasBanner || explicitlyArmed || vanishedFromTopSidebar) {
          reportConversationDeletedToBackground(bouncedCid, "not-found-redirect");
        }
      }, 380);
    }
    syncObserver(true);
    scheduleReport();
    scheduleResourceScan(400);
    scheduleSidebarCatalogScan(deferSidebarScan ? 220 : 120);
    ensureConversationContentObserver();
  }

  function onVisibilityChange() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    if (dashboardMonitoring || isTargetConversation()) {
      scheduleReport();
    }
    if (document.visibilityState === "visible") {
      scheduleSidebarCatalogScan(120);
      scheduleResourceScan(400);
    }
  }

  let lastWakeSignalAt = 0;
  function maybeSignalWatchedTabsWakeup(mutations) {
    if (document.visibilityState !== "visible") return;
    const myId = extractConversationId(currentUrl());
    const hasOtherWatched = !autoApprovalConfig?.masterPaused &&
      Array.isArray(autoApprovalConfig?.targets) &&
      autoApprovalConfig.targets.some((t) => (t.mode === "turbo" || t.watching === true) && t.id !== myId);
    if (!hasOtherWatched) return;

    const now = Date.now();
    if (now - lastWakeSignalAt < 350) return;

    const touchedSidebar = Array.isArray(mutations) && mutations.some((m) => {
      const el = m.target instanceof Element ? m.target : m.target?.parentElement;
      return Boolean(el?.closest?.("nav, side-navigation-content, bard-sidenav, [role='navigation'], .conversations-container, .conversation-items-container"));
    });
    if (!touchedSidebar) return;

    lastWakeSignalAt = now;
    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "wake-watched-tabs",
      url: location.href
    }).catch(() => {});
  }

  let inFlightSpaNavUntil = 0;

  function onDomMutation(mutations) {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    // v4.19.13: Suppress mid-click MutationObserver microtask hijack of onUrlChanged() while SPA switch is in flight
    if (Date.now() < inFlightSpaNavUntil) return;
    if (location.href !== lastObservedHref) {
      onUrlChanged();
      return;
    }
    maybeSignalWatchedTabsWakeup(mutations);
    if (autoApprovalConfig?.deleteAssist?.autoConfirmEnabled === true) {
      const touchedOverlay = Array.isArray(mutations) && mutations.some((m) => {
        const el = m.target instanceof Element ? m.target : m.target?.parentElement;
        return Boolean(el?.closest?.(".cdk-overlay-container, mat-dialog-container, [role='dialog'], [role='alertdialog'], .mdc-dialog"));
      });
      if (touchedOverlay) {
        checkDeleteConfirmationModal();
      } else if (deleteModalCheckTimer === undefined) {
        deleteModalCheckTimer = trackTimeout(() => {
          deleteModalCheckTimer = undefined;
          checkDeleteConfirmationModal();
        }, 220);
      }
    }
    scheduleReport();
    scheduleResourceScan(1400);
  }

  function scheduleImmediateAutoApproval() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    if (!isTargetConversation()) return;
    const now = Date.now();
    const elapsed = now - lastImmediateEvalAt;
    if (elapsed >= 140) {
      if (microtaskScheduled) return;
      microtaskScheduled = true;
      lastImmediateEvalAt = now;
      queueMicrotask(() => {
        microtaskScheduled = false;
        if (disposed || !isExtensionContextValid()) {
          dispose();
          return;
        }
        if (isTargetConversation()) {
          void evaluateAutoApproval();
        }
      });
      return;
    }
    if (immediateEvalTimer !== undefined) return;
    immediateEvalTimer = trackTimeout(() => {
      immediateEvalTimer = undefined;
      lastImmediateEvalAt = Date.now();
      if (isTargetConversation()) {
        void evaluateAutoApproval();
      }
    }, Math.max(20, 140 - elapsed));
  }

  function scheduleDelayedRetry(delayMs = retryCooldownMs + 150) {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    if (retryTimer !== undefined || !isTargetConversation()) return;
    retryTimer = trackTimeout(() => {
      retryTimer = undefined;
      if (isTargetConversation()) {
        emitBridgeWakeup();
        void evaluateAutoApproval();
      }
    }, delayMs);
  }

  function emitConversationLiveStatusIfChanged(pendingCountOverride = null) {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    const cid = extractConversationId(location.href);
    if (!cid) return;
    let pendingCount = pendingCountOverride;
    if (pendingCount === null || !Number.isFinite(pendingCount)) {
      try {
        pendingCount = collectPendingConfirmationCards().length;
      } catch {
        pendingCount = 0;
      }
    }
    let liveState = "idle";
    if (pendingCount > 0) {
      liveState = "pending";
    } else if (isActiveChatThreadStreaming()) {
      liveState = "streaming";
    }
    // 会話ハイドレーション中は一時的な idle で PR-2 側の attention 赤旗を消さない
    if (liveState === "idle" && !hasRenderedTurnsInMain()) return;
    const key = `${cid}::${liveState}::${pendingCount}`;
    if (key === lastEmittedLiveStatusKey) return;
    lastEmittedLiveStatusKey = key;
    void safeRuntimeSendMessage({
      source: "gemini-auto-approval",
      type: "conversation-live-status",
      id: cid,
      liveState,
      pendingCount,
      url: location.href,
      title: document.title || ""
    });
  }

  function scheduleReport() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    const targetActive = isTargetConversation();
    const active = dashboardMonitoring || targetActive;
    if (!active) return;

    if (targetActive) {
      scheduleImmediateAutoApproval();
    }

    if (timer !== undefined) return;
    timer = trackTimeout(() => {
      timer = undefined;
      if (dashboardMonitoring) {
        const state = currentState();
        const status = state.multiple ? "multiple" : state.card ? "pending" : "idle";
        const key = JSON.stringify([state.url, status]);
        if (state.url && key !== lastStatus) {
          lastStatus = key;
          void safeRuntimeSendMessage(
            { source: "gemini-dashboard-content", url: state.url, status },
            { onCatch: () => { if (lastStatus === key) lastStatus = undefined; } }
          );
        }
      }
      reportQuotaStatusIfChanged(false);
      // 新規の承認待ちカードが出現したらサウンド通知キューを送信（同一カードは1回のみ）
      const pendingCards = collectPendingConfirmationCards();
      emitConversationLiveStatusIfChanged(pendingCards.length);
      for (const el of pendingCards) {
        if (notifiedPendingCards.has(el)) continue;
        const inspected = inspectCardElement(el);
        if (!inspected) continue;
        notifiedPendingCards.add(el);
        void safeRuntimeSendMessage({
          source: "gemini-auto-approval-content",
          type: "pending-detected",
          url: currentUrl() || location.href,
          conversationId: extractConversationId(currentUrl() || location.href),
          isTurbo: isTargetConversation()
        });
      }
      if (isTargetConversation() && pendingCards.length > 0) {
        void evaluateAutoApproval();
      }
    }, 180);
  }

  const buttonIconNoiseSelector = "mat-icon, .mat-icon, .material-icons, .material-symbols-outlined, .material-symbols-rounded, .google-symbols, svg, [aria-hidden='true'], kbd, .shortcut, .hotkey, [class*='shortcut']";

  function normalizeButtonCandidateText(raw) {
    return String(raw || "")
      .replace(/\s*\((?:enter|return|esc|escape|⌘[^)]*|ctrl\+[^)]*|alt\+[^)]*|shift\+[^)]*)\)\s*$/i, "")
      .replace(/\s*(?:⌘\s*↵|ctrl\s*\+\s*enter|↵)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function computeButtonChildSignature(button) {
    const childCount = Number(button.childElementCount ?? button.children?.length ?? 0);
    let sig = "";
    try {
      const descendants = typeof button.querySelectorAll === "function"
        ? button.querySelectorAll("*")
        : (Array.isArray(button.children) ? button.children : []);
      const limit = Math.min(descendants.length || 0, 12);
      for (let i = 0; i < limit; i++) {
        const node = descendants[i];
        if (!node) continue;
        const tag = String(node.tagName || "");
        const ariaHidden = String(node.getAttribute?.("aria-hidden") ?? "");
        const hidden = String(node.getAttribute?.("hidden") ?? "");
        const cls = typeof node.className === "string" ? node.className.slice(0, 24) : "";
        sig += `${tag}:${ariaHidden}:${hidden}:${cls}|`;
      }
    } catch {}
    return { childCount, childSig: sig };
  }

  function extractButtonLabelCandidates(button) {
    if (!button) return [];
    const rawText = String(button.textContent || "");
    const ariaLabel = String(button.getAttribute?.("aria-label") || "");
    const { childCount, childSig } = computeButtonChildSignature(button);
    const cached = buttonLabelCache.get(button);
    if (
      cached &&
      cached.rawText === rawText &&
      cached.ariaLabel === ariaLabel &&
      cached.childCount === childCount &&
      cached.childSig === childSig
    ) {
      return cached.candidates;
    }
    const candidates = [];
    const seen = new Set();
    const push = (val) => {
      const normalized = normalizeButtonCandidateText(val);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        candidates.push(normalized);
      }
    };
    const hasNoiseChild = typeof button.querySelector === "function"
      ? Boolean(button.querySelector(buttonIconNoiseSelector))
      : false;
    if (hasNoiseChild && typeof button.cloneNode === "function") {
      try {
        const clone = button.cloneNode(true);
        if (typeof clone.querySelectorAll === "function") {
          for (const noise of clone.querySelectorAll(buttonIconNoiseSelector)) {
            noise.remove?.();
          }
        }
        push(clone.textContent);
      } catch {}
    }
    push(rawText);
    push(ariaLabel);
    try { buttonLabelCache.set(button, { rawText, ariaLabel, childCount, childSig, candidates }); } catch {}
    return candidates;
  }

  function buttonLabel(button) {
    return extractButtonLabelCandidates(button)[0] ||
      (button?.getAttribute("aria-label") || button?.textContent || "")
        .replace(/\s+/g, " ")
        .trim();
  }

  function matchesButtonPattern(button, pattern) {
    if (!button) return false;
    for (const candidate of extractButtonLabelCandidates(button)) {
      if (pattern.test(candidate)) return true;
    }
    return false;
  }

  function only(root, selector) {
    const elements = root.querySelectorAll(selector);
    return elements.length === 1 ? elements[0] : null;
  }

  function isAvailable(button, scanCache = null) {
    if (!button || button.isConnected === false) return false;
    if (button.matches?.(":disabled")) return false;
    return isElementVisibleOrBackgroundLive(button, scanCache);
  }

  const genericToolConfirmHintRe = /(?:allow\s+gemini\s+to|allow\s+.*\s+to\s+use|allow\s+access|grant\s+access|authorize|do\s+you\s+want\s+to\s+(?:continue|proceed|allow)|upload\s+to\s+shared|shared\s+with\s+others|on\s+your\s+machine|run\s+[a-z0-9_.-]+\?|execute|permission|google\s+drive|gmail|google\s+calendar|google\s+docs|google\s+sheets|workspace|backup\s+can['’]?t\s+be\s+completed|backup\s+limit|continue\s+without\s+(?:a\s+)?backup|failed\s+backups?|バックアップを完了できません|バックアップ(?:の)?上限|バックアップ(?:なし|を行わず)に続行|バックアップ(?:の)?失敗|確認|許可しますか|許可を求める|使用を許可|接続を許可|アクセスを許可|実行を許可|このアプリでの操作を許可|次回以降は確認しない|続行してもよろしいですか|実行しますか|承認しますか|アクセスを求め|アップロードしますか|共有フォルダ|マシン上|ローカル|ツール|コマンド|运行命令|执行命令|请审核你认为可能敏感的操作和信息|了解相关风险|权限|是否继续|(?<![不未已]|不再|禁止|无法|不能|无权)允许[^。！？；\n]{0,40}使用|是否允许|不再询问|授权|上传到共享|運行命令|執行命令|請審核你認為可能敏感的操作和資訊|了解相關風險|權限|是否繼續|(?<![不未已]|不再|禁止|無法|不能|無權)允許[^。！？；\n]{0,40}使用|是否允許|不再詢問|授權|上傳到共享|确认|確認|\{"[a-z0-9_.-]+":)/i;
  const generalSettingsModalTitlePattern = /^(?:設定|一般設定|環境設定|通知の設定|外観|テーマ|言語(?:設定)?|キーボード\s*ショートカット|カスタム指示|プライバシー|利用状況|プランを管理|设置|常规设置|通用设置|偏好设置|通知设置|外观|主题|语言(?:设置)?|键盘\s*快捷键|自定义指令|隐私(?:设置)?|使用情况|使用限制|用量限制|管理方案|管理套餐|偏好設定|通知設定|外觀|主題|語言(?:設定)?|鍵盤\s*(?:快速|快捷)鍵|自訂指令|隱私(?:權)?(?:設定)?|使用情況|settings|preferences|notification\s+settings|keyboard\s+shortcuts|appearance|theme|language|privacy(?:\s+settings)?|usage\s+limits|manage\s+plan)$/i;
  const approvalExcludedAreaSelector = [
    "nav",
    "bard-sidenav",
    "side-navigation-content",
    "[role='navigation']",
    "[role='banner']",
    "#gb",
    ".conversations-container",
    ".conversation-items-container",
    "input-area-v2",
    ".input-area-container",
    "rich-textarea",
    ".text-input-field",
    "[contenteditable='true']",
    "user-query",
    "user-query-content",
    "[data-test-id='user-query']",
    ".user-query-container",
    "mat-dialog-container",
    "[role='dialog']",
    "[role='alertdialog']",
    ".mdc-dialog",
    "[role='menu']",
    "[role='listbox']",
    "[role='menuitem']",
    "[role='menuitemradio']",
    "[role='menuitemcheckbox']",
    "[role='tooltip']",
    "[role='status']",
    ".mat-mdc-menu-panel",
    "mat-tooltip-component",
    ".mdc-tooltip",
    "snack-bar-container",
    "mat-snack-bar-container",
    ".response-footer",
    "message-actions",
    "code-block",
    ".code-block",
    "pre",
    "code",
    "[data-gemini-permissions-delete-bar]"
  ].join(", ");
  const overlayOrHeaderSurfaceSelector = ".cdk-overlay-pane, header";
  const chatWorkspaceRootSelector = "main, [role='main'], chat-window";
  const conversationMessageSelector = "model-response, message-content, [data-message-id], [data-response-id], response-container, .response-container";
  const proseOrMessageHistorySelector = "model-response, message-content, [data-message-id], [data-response-id], response-container, .response-container, user-query, .user-query-container, .query-text, .markdown, p, li, blockquote, pre, code";
  const activeChatThreadRootSelector = "model-response, message-content, [data-message-id], [data-response-id], response-container, .response-container, chat-window, infinite-scroller, #chat-history, main, [role='main']";
  const cardBoundarySelector = "model-response, message-content, [data-message-id], [data-response-id], response-container, .response-container, infinite-scroller, #chat-history, main, [role='main'], chat-window, .cdk-overlay-container";
  // Strict active step counter or explicit permission prompt ONLY (never bare nouns like "パソコン", "確認", "ツール")
  const activeStepProgressRe = /(?:ステップ\s*\d+\s*\/\s*\d+|步骤\s*\d+\s*\/\s*\d+|步驟\s*\d+\s*\/\s*\d+|\bstep\s+\d+\s*(?:\/|of)\s*\d+)/i;
  const strictStepOrApprovalPromptRe = /(?:allow\s+gemini\s+to\b|allow\s+\S.*\s+to\s+use\b|do\s+you\s+want\s+to\s+(?:allow|proceed|continue)\b|このアプリでの操作を許可|使用を許可しますか|アクセスを許可しますか|実行を許可しますか|接続を許可しますか|許可しますか|続行してもよろしいですか|(?<![不未已]|不再|禁止|无法|不能|无权)允许\s*gemini\s*(?:使用|访问|执行|调用|操作|读取|写入)|(?<![不未已]|不再|禁止|無法|不能|無權)允許\s*gemini\s*(?:使用|存取|訪問|執行|調用|操作|讀取|寫入)|(?<![不未已]|不再|禁止|无法|不能|无权)允许[^。！？；\n]{0,40}使用|(?<![不未已]|不再|禁止|無法|不能|無權)允許[^。！？；\n]{0,40}使用|是否允许|是否允許|是否继续|是否繼續|请审核你认为可能敏感的操作和信息|請審核你認為可能敏感的操作和資訊)/i;

  function getNonCodeTextLength(el) {
    if (!el) return 0;
    const rawLen = (el.textContent || "").trim().length;
    if (rawLen <= 3500) return rawLen;
    if (typeof el.cloneNode !== "function") return rawLen;
    try {
      const clone = el.cloneNode(true);
      if (typeof clone.querySelectorAll === "function") {
        for (const codeNode of clone.querySelectorAll("pre, code, code-block, .code-block")) {
          codeNode.remove?.();
        }
      }
      return (clone.textContent || "").replace(/\s+/g, " ").trim().length;
    } catch {
      return rawLen;
    }
  }

  function isPlausibleCardHeight(rect, minHeight, maxHeight = 680) {
    const h = Number(rect?.height) || 0;
    if (h >= minHeight && h <= maxHeight) return true;
    // 裏タブでの未レイアウト状態・content-visibility: auto スキップ・display: contents / inline ラッパー (height === 0) を弾かない
    if (h === 0) return true;
    return false;
  }

  function isPlausibleCardTextLength(el, txt, maxRawLen = 30000, maxNonCodeLen = 3500, minLen = 6) {
    const len = txt.length;
    if (len < minLen) return false;
    if (len <= maxRawLen) return true;
    return getNonCodeTextLength(el) <= maxNonCodeLen;
  }

  function isExcludedDeleteOrSettingsSurface(surfaceEl) {
    if (!surfaceEl) return true;
    const rawText = (surfaceEl.textContent || "").replace(/\s+/g, " ").trim();
    if (!rawText) return true;
    // 削除確認モーダルは専用フローに任せて自動承認から必ず除外する
    if (deleteModalTitlePattern.test(rawText)) return true;
    // 一般設定モーダルのタイトルと一致する場合も除外（ただしバックアップ上限警告は除外しない）
    const hasBackupAlert = /backup\s+can['’]?t\s+be\s+completed|backup\s+limit|continue\s+without\s+(?:a\s+)?backup|バックアップを完了できません|バックアップ(?:の)?上限|バックアップ(?:なし|を行わず)に続行/i.test(rawText);
    if (!hasBackupAlert && typeof surfaceEl.querySelectorAll === "function") {
      const titles = surfaceEl.querySelectorAll("h1, h2, h3, [mat-dialog-title], .mat-mdc-dialog-title, .mdc-dialog__title, [class*='dialog-title']");
      for (const t of titles) {
        const titleTxt = (t.textContent || "").replace(/\s+/g, " ").trim();
        if (titleTxt && generalSettingsModalTitlePattern.test(titleTxt)) {
          return true;
        }
      }
    }
    return false;
  }

  function hasSelfContainedConfirmPairWithContext(surfaceEl) {
    if (!surfaceEl || surfaceEl.closest?.(approvalExcludedAreaSelector)) return false;
    if (typeof surfaceEl.querySelector === "function" && surfaceEl.querySelector("[role='menu'], [role='listbox'], .mat-mdc-menu-panel, mat-dialog-container, [role='dialog'], [role='alertdialog'], .mdc-dialog")) {
      return false;
    }
    if (isExcludedDeleteOrSettingsSurface(surfaceEl)) return false;
    const buttons = Array.from(surfaceEl.querySelectorAll("button, [role='button']"))
      .filter((b) => isAvailable(b) && !b.closest?.(approvalExcludedAreaSelector));
    if (buttons.length < 2 || buttons.length > 6) return false;
    // 削除ボタンを含むモーダルは除外
    if (buttons.some((b) => deleteBtnLabelPattern.test(buttonLabel(b)))) return false;
    const rejectBtns = buttons.filter((b) => matchesButtonPattern(b, rejectLabelPattern));
    if (rejectBtns.length === 0) return false;
    const explicitAllowBtns = buttons.filter((b) => !rejectBtns.includes(b) && matchesButtonPattern(b, explicitPermissionLabelPattern));
    if (!selectStrictExplicitAllowButton(explicitAllowBtns)) return false;
    const contextText = extractOverlayNonButtonText(surfaceEl);
    if (!contextText) return false;
    return (
      activeStepProgressRe.test(contextText) ||
      strictStepOrApprovalPromptRe.test(contextText) ||
      genericToolConfirmHintRe.test(contextText)
    );
  }

  const explicitNonInheritingHideStyleRe = /(?:^|;)\s*(?:display\s*:\s*none|opacity\s*:\s*0(?:\.0+)?)\s*(?:;|$)/i;
  const explicitVisibilityHiddenStyleRe = /(?:^|;)\s*visibility\s*:\s*(?:hidden|collapse)\s*(?:;|$)/i;
  const explicitVisibilityVisibleStyleRe = /(?:^|;)\s*visibility\s*:\s*visible\s*(?:;|$)/i;

  function inspectOwnExplicitHideFlags(node) {
    if (!node || node.isConnected === false) {
      return { hardHidden: true, visibilityHidden: true, visibilityVisible: false };
    }
    if (node.matches?.("[hidden], [inert], [aria-hidden='true'], [aria-disabled='true']")) {
      return { hardHidden: true, visibilityHidden: false, visibilityVisible: false };
    }
    const inlineStyle = node.getAttribute?.("style") || "";
    if (inlineStyle && explicitNonInheritingHideStyleRe.test(inlineStyle)) {
      return { hardHidden: true, visibilityHidden: false, visibilityVisible: false };
    }
    let visibilityHidden = Boolean(inlineStyle && explicitVisibilityHiddenStyleRe.test(inlineStyle));
    let visibilityVisible = Boolean(inlineStyle && explicitVisibilityVisibleStyleRe.test(inlineStyle));
    if (typeof getComputedStyle === "function") {
      try {
        const cs = getComputedStyle(node);
        if (cs) {
          if (cs.display === "none" || cs.opacity === "0") {
            return { hardHidden: true, visibilityHidden: false, visibilityVisible: false };
          }
          if (cs.visibility === "hidden" || cs.visibility === "collapse") {
            visibilityHidden = true;
            visibilityVisible = false;
          } else if (cs.visibility === "visible" && !inlineStyle) {
            // Leave ancestor inline style inheritance decidable when mock getComputedStyle doesn't propagate
          }
        }
      } catch {}
    }
    return { hardHidden: false, visibilityHidden, visibilityVisible };
  }

  function isExplicitlyHiddenDomNode(el, scanCache = null) {
    if (!el || el.isConnected === false) return true;
    if (scanCache && scanCache.has(el)) return scanCache.get(el);
    // Walk self -> ancestors checking non-overrideable hides (display:none, opacity:0, [hidden], [inert], [aria-hidden], [aria-disabled])
    // and inherited visibility:hidden (unless a nearer child explicitly set visibility:visible).
    const chain = [];
    let cur = el;
    let decided = null;
    let sawVisibilityOverride = false;
    while (cur) {
      if (scanCache && scanCache.has(cur) && scanCache.get(cur) === true && !sawVisibilityOverride) {
        decided = true;
        break;
      }
      chain.push(cur);
      const flags = inspectOwnExplicitHideFlags(cur);
      if (flags.hardHidden) {
        decided = true;
        break;
      }
      if (flags.visibilityHidden && !sawVisibilityOverride) {
        decided = true;
        break;
      }
      if (flags.visibilityVisible) {
        sawVisibilityOverride = true;
      }
      cur = cur.parentElement || null;
    }
    const result = decided === true;
    if (scanCache) {
      scanCache.set(el, result);
      if (!result && !sawVisibilityOverride) {
        for (const node of chain) {
          if (!scanCache.has(node)) scanCache.set(node, false);
        }
      }
    }
    return result;
  }

  function isElementVisibleOrBackgroundLive(el, scanCache = null) {
    if (isExplicitlyHiddenDomNode(el, scanCache)) return false;
    if (typeof el.checkVisibility === "function") {
      if (el.checkVisibility({ visibilityProperty: true })) {
        return true;
      }
      // In focused foreground tabs, trust checkVisibility() === false; in background, unfocused-window, or patrol tabs, rescue content-visibility: auto skips ONLY when neither self nor any ancestor is explicitly hidden
      const isUnfocusedWindow = typeof document.hasFocus === "function" && !document.hasFocus();
      if (document.visibilityState === "visible" && !isUnfocusedWindow && !isPatrolWorkerTab && !smoothLoopBackgroundBridgeHold) {
        return false;
      }
      return true;
    }
    return true;
  }

  function pruneInvisibleOrProseChildrenFromClone(liveNode, cloneNode, scanCache = null) {
    const liveChildren = liveNode?.children;
    const cloneChildren = cloneNode?.children;
    if (!liveChildren || !cloneChildren) return;
    const len = Math.min(liveChildren.length, cloneChildren.length);
    for (let i = len - 1; i >= 0; i--) {
      const liveChild = liveChildren[i];
      const cloneChild = cloneChildren[i];
      const excludeChild =
        !liveChild ||
        Boolean(liveChild.matches?.(proseOrMessageHistorySelector)) ||
        Boolean(liveChild.matches?.(approvalExcludedAreaSelector)) ||
        !isElementVisibleOrBackgroundLive(liveChild, scanCache);
      if (excludeChild) {
        if (typeof cloneChild?.remove === "function") {
          cloneChild.remove();
        } else if (Array.isArray(cloneNode.children)) {
          cloneNode.children.splice(i, 1);
        }
      } else {
        pruneInvisibleOrProseChildrenFromClone(liveChild, cloneChild, scanCache);
      }
    }
  }

  function extractNonProseOwnText(el, scanCache = null) {
    const cache = scanCache || new WeakMap();
    if (!el || !isElementVisibleOrBackgroundLive(el, cache)) return "";
    if (typeof el.cloneNode === "function") {
      try {
        const clone = el.cloneNode(true);
        pruneInvisibleOrProseChildrenFromClone(el, clone, cache);
        if (typeof clone.querySelectorAll === "function") {
          for (const bad of clone.querySelectorAll(`${proseOrMessageHistorySelector}, ${approvalExcludedAreaSelector}, [hidden], [inert], [aria-hidden='true']`)) {
            bad.remove?.();
          }
        }
        return (clone.textContent || "").replace(/\s+/g, " ").trim();
      } catch {}
    }
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function extractOverlayNonButtonText(paneEl) {
    if (!paneEl || typeof paneEl.cloneNode !== "function") {
      return (paneEl?.textContent || "").replace(/\s+/g, " ").trim();
    }
    try {
      const clone = paneEl.cloneNode(true);
      if (typeof clone.querySelectorAll === "function") {
        for (const uiNode of clone.querySelectorAll("button, [role='button'], mat-icon, svg")) {
          uiNode.remove?.();
        }
      }
      return (clone.textContent || "").replace(/\s+/g, " ").trim();
    } catch {
      return (paneEl.textContent || "").replace(/\s+/g, " ").trim();
    }
  }

  function isAllowedChatStepHeader(headerEl) {
    if (!headerEl || headerEl.closest?.(approvalExcludedAreaSelector)) return false;
    // Header inside an actual conversation message card is allowed
    if (headerEl.closest?.(conversationMessageSelector)) return true;
    if (headerEl.closest?.(proseOrMessageHistorySelector)) return false;
    const txt = extractNonProseOwnText(headerEl);
    if (!txt || txt.length > 260) return false;
    // Outside message cards, <header> remains excluded by default unless inside the chat area AND showing an active step counter (e.g. ステップ 1/2) or explicit permission prompt outside prose descendants
    const inChatRoot = Boolean(headerEl.closest?.(chatWorkspaceRootSelector));
    if (inChatRoot && (activeStepProgressRe.test(txt) || strictStepOrApprovalPromptRe.test(txt))) {
      return true;
    }
    return false;
  }

  function findLiveChatStepToolbarControls(chatRootEl = null) {
    const root = chatRootEl || document.querySelector(chatWorkspaceRootSelector);
    if (!root || root === document.body) return [];
    const scanCache = new WeakMap();
    const controls = [];
    // Never inspect root.textContent or prose/message descendants; only inspect dedicated live UI toolbar / step controls
    const candidates = root.querySelectorAll("header, [role='toolbar'], [data-test-id*='step'], button, [role='button']");
    for (const el of candidates) {
      if (!isElementVisibleOrBackgroundLive(el, scanCache)) continue;
      if (el.closest?.(approvalExcludedAreaSelector)) continue;
      if (el.closest?.(proseOrMessageHistorySelector)) continue;
      const txt = extractNonProseOwnText(el, scanCache);
      if (txt.length >= 4 && txt.length <= 96 && activeStepProgressRe.test(txt)) {
        controls.push(el);
      }
    }
    return controls;
  }

  function isPureExplicitPermissionPillPane(paneEl) {
    if (!paneEl || paneEl.closest?.(approvalExcludedAreaSelector)) return false;
    // A standalone connected pill overlay must NOT contain any unrelated descriptive prose (e.g. "通知の設定") outside the button(s)
    if (extractOverlayNonButtonText(paneEl) !== "") return false;
    const paneButtons = Array.from(paneEl.querySelectorAll("button, [role='button']"))
      .filter((b) => isAvailable(b) && !isExcludedApprovalElement(b));
    if (paneButtons.length < 1 || paneButtons.length > 3) return false;
    const nonRejectBtns = paneButtons.filter((b) => !matchesButtonPattern(b, rejectLabelPattern));
    if (nonRejectBtns.length === 0) return false;
    if (!nonRejectBtns.every((b) => matchesButtonPattern(b, explicitPermissionLabelPattern))) return false;
    return selectStrictExplicitAllowButton(nonRejectBtns) !== null;
  }

  function hasSelfContainedOverlayStepContext(paneEl) {
    if (!paneEl || paneEl.closest?.(approvalExcludedAreaSelector)) return false;
    if (isExcludedDeleteOrSettingsSurface(paneEl)) return false;
    const cleanText = extractNonProseOwnText(paneEl);
    if (Boolean(cleanText) && (activeStepProgressRe.test(cleanText) || strictStepOrApprovalPromptRe.test(cleanText))) {
      return true;
    }
    return hasSelfContainedConfirmPairWithContext(paneEl);
  }

  function hasAllowedOverlayStepContext(paneEl, chatRootEl = null) {
    if (!paneEl || paneEl.closest?.(approvalExcludedAreaSelector)) return false;
    if (hasSelfContainedOverlayStepContext(paneEl)) {
      return true;
    }
    if (!isPureExplicitPermissionPillPane(paneEl)) {
      return false;
    }
    const stepControls = findLiveChatStepToolbarControls(chatRootEl);
    if (stepControls.length === 0) return false;

    // 1) Prefer explicit ARIA target linkage (aria-controls / aria-owns).
    //    Distinguish attribute presence from resolution: if an explicit target ID is declared
    //    but unresolved (not yet mounted) or resolves ambiguously to 0 / 2+ panes, fail closed!
    let hasExplicitAriaTargetDeclaration = false;
    const linkedOverlayPanes = new Set();
    for (const ctrl of stepControls) {
      const holders = [ctrl, ctrl.parentElement].filter(Boolean);
      for (const h of holders) {
        for (const attr of ["aria-controls", "aria-owns"]) {
          const rawIds = (h.getAttribute?.(attr) || "").trim();
          if (!rawIds) continue;
          const ids = rawIds.split(/\s+/).filter(Boolean);
          if (ids.length === 0) continue;
          hasExplicitAriaTargetDeclaration = true;
          for (const id of ids) {
            const target = document.getElementById?.(id);
            const targetPane = target?.matches?.(".cdk-overlay-pane") ? target : target?.closest?.(".cdk-overlay-pane");
            if (targetPane && isPureExplicitPermissionPillPane(targetPane)) {
              linkedOverlayPanes.add(targetPane);
            }
          }
        }
      }
    }
    if (hasExplicitAriaTargetDeclaration) {
      if (linkedOverlayPanes.size !== 1) return false;
      return linkedOverlayPanes.has(paneEl);
    }

    // 2) Only when NO explicit ARIA target is declared, require unambiguous 1-to-1 correspondence (fail closed if 2+ pure pill overlays coexist)
    const allPureConnectedPanes = Array.from(document.querySelectorAll(".cdk-overlay-pane"))
      .filter((p) => !hasSelfContainedOverlayStepContext(p) && isPureExplicitPermissionPillPane(p));
    return allPureConnectedPanes.length === 1 && allPureConnectedPanes[0] === paneEl;
  }

  function isExcludedApprovalElement(el, headerCache = null) {
    if (!el) return true;
    if (el.closest?.(approvalExcludedAreaSelector)) return true;
    const headerAncestor = el.matches?.("header") ? el : el.closest?.("header");
    if (headerAncestor) {
      let allowed;
      if (headerCache && headerCache.has(headerAncestor)) {
        allowed = headerCache.get(headerAncestor);
      } else {
        allowed = isAllowedChatStepHeader(headerAncestor);
        if (headerCache) headerCache.set(headerAncestor, allowed);
      }
      if (!allowed) return true;
    }
    return false;
  }

  function isRestrictedExplicitSurface(el) {
    if (!el) return false;
    if (explicitOnlyFallbackCards.has(el)) return true;
    if (el.matches?.(overlayOrHeaderSurfaceSelector)) return !el.closest?.(conversationMessageSelector);
    if (el.closest?.(overlayOrHeaderSurfaceSelector)) return !el.closest?.(conversationMessageSelector);
    return false;
  }

  function selectStrictExplicitAllowButton(explicitAllows) {
    if (!Array.isArray(explicitAllows) || explicitAllows.length === 0) return null;
    if (explicitAllows.length === 1) return explicitAllows[0];
    // Only pick between 2 explicit buttons when they form a distinct Always-Allow vs Once/Primary permission tier pair
    if (explicitAllows.length === 2) {
      const alwaysMatches = explicitAllows.filter((b) => matchesButtonPattern(b, alwaysAllowLabelPattern));
      const nonAlwaysMatches = explicitAllows.filter((b) => !matchesButtonPattern(b, alwaysAllowLabelPattern));
      if (alwaysMatches.length === 1 && nonAlwaysMatches.length === 1) {
        return alwaysMatches[0];
      }
    }
    // Ambiguous multiple explicit permission buttons without distinct tier -> fail closed
    return null;
  }

  function isActionableApprovalButton(btn, scanCache = null, headerCache = null) {
    return !isExcludedApprovalElement(btn, headerCache) && isAvailable(btn, scanCache);
  }

  function selectPreferredAllowButton(nonRejectAllows) {
    if (!Array.isArray(nonRejectAllows) || nonRejectAllows.length === 0) return null;
    if (nonRejectAllows.length === 1) return nonRejectAllows[0];
    return (
      nonRejectAllows.find((btn) => matchesButtonPattern(btn, alwaysAllowLabelPattern)) ||
      nonRejectAllows.find((btn) => matchesButtonPattern(btn, primaryAllowLabelPattern)) ||
      nonRejectAllows.find((btn) => matchesButtonPattern(btn, onceAllowLabelPattern)) ||
      nonRejectAllows.find((btn) => matchesButtonPattern(btn, proceedAllowLabelPattern)) ||
      nonRejectAllows[0]
    );
  }

  function collectPendingConfirmationCards() {
    const result = [];
    const seen = new Set();
    const scanCache = new WeakMap();
    const headerCache = new WeakMap();
    const overlayCache = new WeakMap();
    const isOverlayStepAllowed = (paneEl) => {
      if (overlayCache.has(paneEl)) return overlayCache.get(paneEl);
      const ok = hasAllowedOverlayStepContext(paneEl, root);
      overlayCache.set(paneEl, ok);
      return ok;
    };

    // 1. 公式ドラフト承認カード（remy-confirmation-card*.draft-approval を最優先）
    for (const el of document.querySelectorAll("remy-confirmation-card-v2.draft-approval, remy-confirmation-card.draft-approval")) {
      if (isExcludedApprovalElement(el, headerCache)) continue;
      if (!seen.has(el)) {
        seen.add(el);
        result.push(el);
      }
    }

    // 2. 会話メッセージ内の承認カード／Workspace 権限カード／ローカル・MCP ツール確認カード／Backup 上限アラート等の検出
    // v4.19.7: 881件超のサイドバー内ボタンを毎回走査しないよう main/chat-window にスコープ限定
    const root = document.querySelector("main, [role='main'], chat-window") || document.body;
    if (!root) return result;

    // v4.19.18: Pre-filter overlay/header surfaces by cheap explicit-permission label match before running cloneNode/getComputedStyle
    const buttonSet = new Set(root.querySelectorAll("button, [role='button']"));
    if (root !== document.body) {
      for (const surface of document.querySelectorAll(overlayOrHeaderSurfaceSelector)) {
        const surfaceBtns = surface.querySelectorAll("button, [role='button']");
        if (surfaceBtns.length === 0) continue;
        let hasExplicitCandidate = false;
        for (const b of surfaceBtns) {
          if (matchesButtonPattern(b, explicitPermissionLabelPattern) && !matchesButtonPattern(b, rejectLabelPattern)) {
            hasExplicitCandidate = true;
            break;
          }
        }
        if (!hasExplicitCandidate) continue;
        if (isExcludedApprovalElement(surface, headerCache)) continue;
        if (surface.matches?.(".cdk-overlay-pane") && !isOverlayStepAllowed(surface)) continue;
        for (const b of surfaceBtns) {
          buttonSet.add(b);
        }
      }
    }

    for (const btn of buttonSet) {
      // v4.19.18: Cheap label regex checks FIRST before getComputedStyle / cloneNode ancestor walks
      if (!matchesButtonPattern(btn, allowLabelPattern) && !matchesButtonPattern(btn, pairedYesAllowLabelPattern)) continue;
      if (matchesButtonPattern(btn, rejectLabelPattern)) continue;
      if (!isActionableApprovalButton(btn, scanCache, headerCache)) continue;
      const remyAncestor = btn.closest?.("remy-confirmation-card-v2, remy-confirmation-card");
      if (remyAncestor && !remyAncestor.classList?.contains("draft-approval")) continue;

      const inConversationMessage = Boolean(btn.closest?.(conversationMessageSelector));
      const inActiveChatThread = inConversationMessage || Boolean(btn.closest?.(activeChatThreadRootSelector));
      const overlayPaneAncestor = !inConversationMessage ? (btn.closest?.(".cdk-overlay-pane") || null) : null;
      if (overlayPaneAncestor && !isOverlayStepAllowed(overlayPaneAncestor)) {
        continue;
      }
      const headerScopeAncestor = !inConversationMessage ? (btn.closest?.("header") || null) : null;
      // Immutable boundary & restriction carried from origin button through final click
      const scopeRoot = overlayPaneAncestor || headerScopeAncestor || null;
      const inOverlayOrHeader = Boolean(scopeRoot);
      // Outside chat thread messages, step-header/CDK-overlay surfaces strictly require an explicit permission label (e.g. 許可する / Allow)
      if (inOverlayOrHeader && !matchesButtonPattern(btn, explicitPermissionLabelPattern)) {
        continue;
      }

      // すでに検出済みのカード内のボタンならスキップ
      let alreadyCovered = false;
      for (const existing of seen) {
        if (existing.contains(btn)) { alreadyCovered = true; break; }
      }
      if (alreadyCovered) continue;

      let matchedCard = null;
      let isFallbackSingleMatch = false;
      const isWithinSameBoundaryScope = (b) => {
        if (!isActionableApprovalButton(b, scanCache, headerCache)) return false;
        if (scopeRoot) return scopeRoot.contains(b);
        if (b.closest?.(overlayOrHeaderSurfaceSelector) && !b.closest?.(conversationMessageSelector)) {
          return false;
        }
        return true;
      };

      // 最大 8 階層上へ辿り、ペアとなる Cancel/Deny/許可しない ボタンを含む最小の確認カードコンテナを特定
      // scopeRoot (.cdk-overlay-pane / header) がある場合はその境界を外へ絶対に越えない（外側のボタンも内側の header/overlay ボタンを借用しない）
      let container = btn.parentElement;
      for (let depth = 0; depth < 8 && container && container !== root && container !== document.body; depth++) {
        if (scopeRoot && !scopeRoot.contains(container)) break;
        if (container.matches?.(cardBoundarySelector)) break;
        if (container.matches?.(approvalExcludedAreaSelector)) break;
        if (!scopeRoot && container.matches?.(overlayOrHeaderSurfaceSelector)) break;
        const innerBtns = Array.from(container.querySelectorAll("button, [role='button']"))
          .filter(isWithinSameBoundaryScope);
        const hasReject = innerBtns.some((b) => b !== btn && matchesButtonPattern(b, rejectLabelPattern));
        if (hasReject) {
          if (innerBtns.length >= 2 && innerBtns.length <= 6) {
            const rect = container.getBoundingClientRect();
            const txt = (container.textContent || "").trim();
            const maxCardHeight = (inActiveChatThread || hasReject) ? 3200 : 680;
            if (isPlausibleCardHeight(rect, 36, maxCardHeight) && isPlausibleCardTextLength(container, txt, 30000, 3500, 6)) {
              // テキストが十分にある親カード層（タイトルや引数を含む層）まで 1〜2 段だけ広げる（scopeRoot 境界は厳守）
              let best = container;
              for (let up = 0; up < 2 && ((best.textContent || "").trim().length < 100) && best.parentElement && best.parentElement !== root && best.parentElement !== document.body; up++) {
                const parent = best.parentElement;
                if (scopeRoot && !scopeRoot.contains(parent)) break;
                if (parent.matches?.(cardBoundarySelector)) break;
                if (parent.matches?.(approvalExcludedAreaSelector)) break;
                if (!scopeRoot && parent.matches?.(overlayOrHeaderSurfaceSelector)) break;
                const pRect = parent.getBoundingClientRect();
                const pBtns = Array.from(parent.querySelectorAll("button, [role='button']"))
                  .filter(isWithinSameBoundaryScope);
                // Never merge buttons across a nested header or .cdk-overlay-pane boundary into an outer card
                if (!scopeRoot && pBtns.some((b) => Boolean(b.closest?.(overlayOrHeaderSurfaceSelector)))) break;
                if (isPlausibleCardHeight(pRect, 0, maxCardHeight) && pBtns.length <= 6) {
                  best = parent;
                } else {
                  break;
                }
              }
              const bestTxt = (best.textContent || "").trim();
              const isExplicitPermissionBtn = matchesButtonPattern(btn, explicitPermissionLabelPattern);
              if (
                inActiveChatThread ||
                genericToolConfirmHintRe.test(bestTxt) ||
                best.tagName.includes("-") ||
                (inOverlayOrHeader && isExplicitPermissionBtn)
              ) {
                matchedCard = best;
              }
            }
          }
          if (matchedCard) break;
        }
        if (scopeRoot && container === scopeRoot) break;
        container = container.parentElement;
      }

      // 会話スレッド内（<model-response> 確定前のストリーミング枠）または上部ステップバー / CDKオーバーレイに明確な許可ボタン（「許可する」「一度許可する」「常に許可」「Allow」等）が出現した場合も救済
      if (!matchedCard && (inActiveChatThread || inOverlayOrHeader) && matchesButtonPattern(btn, explicitPermissionLabelPattern)) {
        const singleMaxHeight = inActiveChatThread ? 3200 : 680;
        let singleContainer = btn.parentElement;
        for (let depth = 0; depth < 6 && singleContainer && singleContainer !== root && singleContainer !== document.body; depth++) {
          if (scopeRoot && !scopeRoot.contains(singleContainer)) break;
          if (singleContainer.matches?.(cardBoundarySelector)) break;
          if (singleContainer.matches?.(approvalExcludedAreaSelector)) break;
          const innerBtns = Array.from(singleContainer.querySelectorAll("button, [role='button']"))
            .filter(isWithinSameBoundaryScope);
          if (!scopeRoot && innerBtns.some((b) => Boolean(b.closest?.(overlayOrHeaderSurfaceSelector)))) break;
          if (innerBtns.length >= 1 && innerBtns.length <= 5) {
            const rect = singleContainer.getBoundingClientRect();
            const txt = (singleContainer.textContent || "").trim();
            if (isPlausibleCardHeight(rect, 24, singleMaxHeight) && isPlausibleCardTextLength(singleContainer, txt, inActiveChatThread ? 30000 : 3500, 3500, 2)) {
              matchedCard = singleContainer;
              if (txt.length >= 24 || (scopeRoot && singleContainer === scopeRoot) || singleContainer.matches?.(overlayOrHeaderSurfaceSelector)) break;
            }
          } else {
            break;
          }
          if ((scopeRoot && singleContainer === scopeRoot) || singleContainer.matches?.(overlayOrHeaderSurfaceSelector)) break;
          singleContainer = singleContainer.parentElement;
        }
        if (!matchedCard && inOverlayOrHeader) {
          matchedCard = btn;
        }
        if (matchedCard) {
          isFallbackSingleMatch = true;
          explicitOnlyFallbackCards.add(matchedCard);
        }
      }

      if (matchedCard && !seen.has(matchedCard)) {
        cardDiscoveryMeta.set(matchedCard, {
          restrictedExplicitOnly: inOverlayOrHeader || isFallbackSingleMatch,
          scopeRoot,
          overlayPane: overlayPaneAncestor,
          headerScope: headerScopeAncestor
        });
        seen.add(matchedCard);
        result.push(matchedCard);
      }
    }
    return result;
  }

  // 会話メッセージ内承認カード・Workspace 権限カード・ローカル/MCP 確認カード・Backup アラートの全パターンで前向きに許可ボタンを解決
  function resolveCardButtons(section, discoveryMeta = null) {
    const scopeRoot = discoveryMeta?.scopeRoot || null;
    const restrictedExplicitOnly = Boolean(discoveryMeta?.restrictedExplicitOnly) || isRestrictedExplicitSurface(section);
    const withinScope = (btn) => {
      if (!isActionableApprovalButton(btn)) return false;
      if (scopeRoot) return scopeRoot.contains(btn);
      // When card was NOT discovered inside an overlay/header scope, never pull in buttons from a nested header or overlay pane
      if (!section.closest?.(overlayOrHeaderSurfaceSelector) && !section.matches?.(overlayOrHeaderSurfaceSelector)) {
        if (btn.closest?.(overlayOrHeaderSurfaceSelector) && !btn.closest?.(conversationMessageSelector)) {
          return false;
        }
      }
      return true;
    };

    let candidates = [];
    const group = section.querySelector(".button-group") || section;
    if (restrictedExplicitOnly) {
      // On restricted surfaces (overlay / step header / single-button fallback), NEVER narrow to .button-group first,
      // so sibling buttons outside .button-group cannot bypass ambiguity detection.
      const fullScope = scopeRoot || section;
      candidates = Array.from(fullScope.querySelectorAll("button, [role='button']"))
        .filter((btn, idx, arr) => arr.indexOf(btn) === idx && withinScope(btn));
      if (candidates.length === 0 && fullScope.matches?.("button, [role='button']") && withinScope(fullScope)) {
        candidates = [fullScope];
      }
    } else {
      candidates = Array.from(group.querySelectorAll(":scope > gem-button button, :scope > button, gem-button button, :scope > [role='button']"))
        .filter((btn, idx, arr) => arr.indexOf(btn) === idx && withinScope(btn));
      if (candidates.length < 2) {
        candidates = Array.from(section.querySelectorAll("button, [role='button']"))
          .filter((btn, idx, arr) => arr.indexOf(btn) === idx && withinScope(btn));
      }
      if (candidates.length === 0 && section.matches?.("button, [role='button']") && withinScope(section)) {
        candidates = [section];
      }
    }
    if (candidates.length === 0) return null;
    const rejectMatches = candidates.filter((btn) => matchesButtonPattern(btn, rejectLabelPattern));
    const effectiveAllowPattern = restrictedExplicitOnly ? explicitPermissionLabelPattern : allowLabelPattern;
    const allowMatches = candidates.filter((btn) => matchesButtonPattern(btn, effectiveAllowPattern));
    const nonRejectAllows = allowMatches.filter((btn) => !rejectMatches.includes(btn));

    if (nonRejectAllows.length >= 1 && rejectMatches.length >= 1) {
      const selectedAllow = restrictedExplicitOnly
        ? selectStrictExplicitAllowButton(nonRejectAllows)
        : selectPreferredAllowButton(nonRejectAllows);
      if (selectedAllow) {
        return {
          allow: selectedAllow,
          reject: rejectMatches[0],
          knownLabel: true
        };
      }
      if (restrictedExplicitOnly) {
        return null;
      }
    }
    if (!restrictedExplicitOnly && nonRejectAllows.length === 0 && rejectMatches.length >= 1) {
      const pairedYesBtn = candidates.find((btn) => !rejectMatches.includes(btn) && matchesButtonPattern(btn, pairedYesAllowLabelPattern));
      if (pairedYesBtn) {
        return {
          allow: pairedYesBtn,
          reject: rejectMatches[0],
          knownLabel: true
        };
      }
    }

    if (!restrictedExplicitOnly && candidates.length >= 2 && group.classList?.contains("button-group")) {
      const primary = only(group, ":scope > gem-button.primary-button button");
      const secondary = only(group, ":scope > gem-button.secondary-button button");
      if (
        isActionableApprovalButton(primary) &&
        isActionableApprovalButton(secondary) &&
        primary !== secondary &&
        !matchesButtonPattern(primary, rejectLabelPattern)
      ) {
        return {
          allow: primary,
          reject: secondary,
          knownLabel: matchesButtonPattern(primary, allowLabelPattern)
        };
      }
    }

    // 会話スレッド内または上部ステップバー / CDKオーバーレイの単一明確許可ボタン（または拒否側が非定型ラベルのカード）でも許可側へ倒して解決
    if (section.closest?.(activeChatThreadRootSelector) || section.closest?.(overlayOrHeaderSurfaceSelector) || section.matches?.("button, [role='button']")) {
      const explicitAllows = nonRejectAllows.filter((btn) => matchesButtonPattern(btn, explicitPermissionLabelPattern));
      const selectedExplicit = selectStrictExplicitAllowButton(explicitAllows);
      if (selectedExplicit) {
        return {
          allow: selectedExplicit,
          reject: rejectMatches[0] || null,
          knownLabel: true
        };
      }
    }
    return null;
  }

  function extractCommandText(section) {
    const codeEl = section.querySelector(".detail-body code, .detail-body pre, pre code, code");
    if (codeEl?.textContent?.trim()) {
      return codeEl.textContent;
    }
    const detailBody = section.querySelector(".detail-body");
    if (detailBody?.textContent?.trim()) {
      return detailBody.textContent.trim();
    }
    // 汎用 MCP / ローカルツール / メッセージ内確認カード用フォールバック（ボタン文字列を除いてタイトル＋引数を取得）
    const clone = section.cloneNode(true);
    for (const b of clone.querySelectorAll("button, [role='button'], mat-icon, svg")) {
      b.remove?.();
    }
    const cleaned = (clone.textContent || "").replace(/\s+/g, " ").trim();
    if (cleaned) return cleaned.slice(0, 500);
    const prevText = (section.previousElementSibling?.textContent || "").replace(/\s+/g, " ").trim();
    if (prevText) return prevText.slice(0, 500);
    return "";
  }

  function recordApproval(event) {
    if (!event.isTrusted) return;
    const button = event.target instanceof Element && event.target.closest("button");
    const card = button && button.closest("remy-confirmation-card-v2.draft-approval, remy-confirmation-card.draft-approval");
    if (!card || !isAvailable(button)) return;
    const inspected = inspectCardElement(card);
    if (!inspected || inspected.allow !== button) return;
    logApproval(currentUrl(), inspected.rawCommand);
  }

  function logApproval(url, command) {
    if (dashboardMonitoring && url && command?.trim()) {
      void chrome.runtime.sendMessage({
        source: "gemini-dashboard-content", url, command: command.slice(0, 1000), at: Date.now()
      }).catch(() => {});
    }
  }

  function setDashboardMonitoring(enabled) {
    dashboardMonitoring = enabled;
    if (enabled) {
      document.addEventListener("click", recordApproval, true);
    } else {
      lastStatus = undefined;
      document.removeEventListener("click", recordApproval, true);
    }
    syncObserver(false);
  }

  function normalizeAutoApprovalConfig(next) {
    const rawDa = next?.deleteAssist;
    const secs = Number(rawDa?.countdownSeconds);
    return next && typeof next === "object"
      ? {
          masterPaused: next.masterPaused === true,
          singleTabFocusMode: next.singleTabFocusMode !== false,
          watchStrategy: next.watchStrategy === "multi-tab" ? "multi-tab" : "patrol",
          patrolAutoHibernate: next.patrolAutoHibernate === true,
          deleteAssist: {
            autoConfirmEnabled: rawDa?.autoConfirmEnabled === true,
            countdownSeconds: Number.isFinite(secs) ? Math.min(10, Math.max(1, Math.round(secs))) : 3,
            shortcutsEnabled: rawDa?.shortcutsEnabled !== false
          },
          targets: Array.isArray(next.targets) ? next.targets : []
        }
      : {
          masterPaused: false,
          deleteAssist: { autoConfirmEnabled: false, countdownSeconds: 3, shortcutsEnabled: true },
          targets: []
        };
  }

  function setAutoApprovalConfig(next, wakeup = false) {
    autoApprovalConfig = normalizeAutoApprovalConfig(next);
    syncObserver(wakeup);
  }

  // 承認済みカード（.draft-approval が外れた要素）も含めて数えることで、同一ターン内の2枚目以降のインデックスずれ・衝突を防ぐ
  const seenGenericCardsByScope = new WeakMap();

  function getStableScopedCardIndex(scopeEl, cardElement, fallbackOffset = 0) {
    const scope = scopeEl || document.body || document.documentElement;
    let list = seenGenericCardsByScope.get(scope);
    if (!list) {
      list = [];
      seenGenericCardsByScope.set(scope, list);
    }
    let idx = list.indexOf(cardElement);
    if (idx < 0) {
      idx = list.length;
      list.push(cardElement);
    }
    return fallbackOffset + idx;
  }

  function extractResponseInfo(cardElement) {
    const allCardSelector = "remy-confirmation-card-v2, remy-confirmation-card";
    const container = cardElement.closest(
      "[id^='model-response-message-content'], [data-message-id], [data-response-id], model-response, message-content"
    );
    if (container) {
      const explicitId = container.getAttribute("data-message-id") ||
        container.getAttribute("data-response-id") ||
        container.id ||
        "";
      let responseId = explicitId;
      if (!responseId) {
        const turns = Array.from(document.querySelectorAll("model-response, message-content"));
        const turnIndex = turns.indexOf(container);
        responseId = turnIndex >= 0 ? `turn-${turnIndex}` : "";
      }
      if (responseId) {
        const cardsInTurn = Array.from(container.querySelectorAll(allCardSelector));
        let cardIndex = cardsInTurn.indexOf(cardElement);
        if (cardIndex < 0 && cardElement.tagName?.includes("-")) {
          const sameTagCards = Array.from(container.querySelectorAll(cardElement.tagName.toLowerCase()));
          const tagIdx = sameTagCards.indexOf(cardElement);
          if (tagIdx >= 0) cardIndex = cardsInTurn.length + tagIdx;
        }
        if (cardIndex < 0) {
          cardIndex = getStableScopedCardIndex(container, cardElement, cardsInTurn.length);
        }
        return { responseId, cardIndex };
      }
    }
    const allCards = Array.from(document.querySelectorAll(allCardSelector));
    let globalIndex = allCards.indexOf(cardElement);
    if (globalIndex < 0) {
      globalIndex = getStableScopedCardIndex(document.body || document.documentElement, cardElement, allCards.length);
    }
    return { responseId: "doc-cards", cardIndex: globalIndex };
  }

  function inspectCardElement(element) {
    if (isExcludedApprovalElement(element)) return null;
    const discoveryMeta = cardDiscoveryMeta.get(element) || null;
    const overlayPane = discoveryMeta?.overlayPane ||
      (!element.closest?.(conversationMessageSelector)
        ? (element.matches?.(".cdk-overlay-pane") ? element : element.closest?.(".cdk-overlay-pane"))
        : null);
    if (overlayPane && !hasAllowedOverlayStepContext(overlayPane, null)) {
      return null;
    }
    const headerScope = discoveryMeta?.headerScope ||
      (!element.closest?.(conversationMessageSelector)
        ? (element.matches?.("header") ? element : element.closest?.("header"))
        : null);
    if (headerScope && !isAllowedChatStepHeader(headerScope)) {
      return null;
    }
    const section = only(element, "gem-banner > section.gem-banner-container") ||
      element.querySelector("section.gem-banner-container") ||
      element;
    if (!section) return null;

    const resolved = resolveCardButtons(section, discoveryMeta);
    if (!resolved) return null;

    const rawCommand = extractCommandText(section) || buttonLabel(resolved.allow) || "permission-approval";
    const command = rawCommand.trim();
    const cardText = element.textContent || "";
    const flagged = /flagged as potentially unsafe|安全でない可能性|危険な操作として|センシティブと思われる操作|ネットワーク アクセスが必要なコマンド/i.test(
      cardText
    );
    return {
      element,
      section,
      allow: resolved.allow,
      reject: resolved.reject,
      rawCommand,
      command,
      knownLabel: resolved.knownLabel,
      flagged
    };
  }

  function canAttemptButton(allow) {
    if (isButtonLockedAsApproved(allow)) return false;
    const prev = unconfirmedAttempts.get(allow);
    if (!prev) return true;
    const elapsed = Date.now() - prev.lastAt;
    if (prev.count >= maxUnconfirmedRetries) {
      if (elapsed >= unconfirmedResetAfterMs) {
        unconfirmedAttempts.delete(allow);
        return true;
      }
      return false;
    }
    return elapsed >= retryCooldownMs;
  }

  function triggerRealisticApprovalClick(allow) {
    let clientX = 0;
    let clientY = 0;
    try {
      const rect = allow.getBoundingClientRect?.();
      if (rect && (Number(rect.width) > 0 || Number(rect.height) > 0)) {
        clientX = Math.round((Number(rect.left) || 0) + (Number(rect.width) || 0) / 2);
        clientY = Math.round((Number(rect.top) || 0) + (Number(rect.height) || 0) / 2);
      }
    } catch {}
    const eventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 0,
      buttons: 1,
      clientX,
      clientY
    };
    try {
      allow.focus?.({ preventScroll: true });
    } catch {}
    try {
      allow.dispatchEvent(new PointerEvent("pointerdown", { ...eventInit, pointerId: 1, isPrimary: true }));
      allow.dispatchEvent(new MouseEvent("mousedown", eventInit));
      allow.dispatchEvent(new PointerEvent("pointerup", { ...eventInit, buttons: 0, pointerId: 1, isPrimary: true }));
      allow.dispatchEvent(new MouseEvent("mouseup", { ...eventInit, buttons: 0 }));
    } catch {
      // 標準 click にフォールバック
    }
    allow.click();
  }

  function* approvalCards() {
    for (const element of collectPendingConfirmationCards()) {
      const inspected = inspectCardElement(element);
      if (!inspected || !inspected.command) continue;
      if (!cardIds.has(element)) cardIds.set(element, ++lastCardId);
      yield {
        card: { id: instanceId + ":" + cardIds.get(element), command: inspected.rawCommand },
        allow: inspected.allow,
        reject: inspected.reject,
        element,
        flagged: inspected.flagged,
        knownLabel: inspected.knownLabel,
        requiresPage: !inspected.knownLabel || inspected.flagged || isButtonLockedAsApproved(inspected.allow)
      };
    }
  }

  function currentState(includeCommands = false) {
    const url = currentUrl();
    const state = { version, url, card: null, multiple: false };
    if (includeCommands) state.commands = [];
    if (!url) return state;

    for (const { card, requiresPage } of approvalCards()) {
      if (includeCommands) {
        state.commands.push({ ...card, requiresPage });
        continue;
      }
      if (state.card) return { ...state, card: null, multiple: true };
      state.card = card;
    }
    return state;
  }

  function reportDecision(payload) {
    return safeRuntimeSendMessage({
      source: "gemini-auto-approval-content",
      type: "report-decision",
      at: Date.now(),
      ...payload
    }).then((res) => (res === undefined ? null : res));
  }

  function reportDecisionWithWakeRetry(payload, retryDelays = wakeRetryDelays) {
    return sendRuntimeMessageWithWakeRetry(
      {
        source: "gemini-auto-approval-content",
        type: "report-decision",
        at: Date.now(),
        ...payload
      },
      retryDelays
    ).then((res) => (res === undefined ? null : res));
  }

  function reportHeldOnce(element, reason, detail, url, command) {
    if (reportedHeldReasons.get(element) === reason) return;
    reportedHeldReasons.set(element, reason);
    void reportDecision({ outcome: "held", reason, detail, url, command, cardKey: null });
  }

  function hasCardTransitioned(element, allow, hadDraftApproval = false) {
    if (!element.isConnected || !allow?.isConnected || !isAvailable(allow)) return true;
    if (hadDraftApproval && element.matches("remy-confirmation-card-v2, remy-confirmation-card")) {
      return !element.classList.contains("draft-approval");
    }
    if (!matchesButtonPattern(allow, allowLabelPattern) && !matchesButtonPattern(allow, pairedYesAllowLabelPattern)) return true;
    return false;
  }

  function waitForCardTransition(element, allow, timeoutMs = 2000, hadDraftApproval = false) {
    if (hasCardTransitioned(element, allow, hadDraftApproval)) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const done = (changed) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        transitionObserver.disconnect();
        resolve(changed);
      };
      const check = () => {
        if (hasCardTransitioned(element, allow, hadDraftApproval)) done(true);
      };
      const transitionObserver = new MutationObserver(check);
      transitionObserver.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: observedAttributes
      });
      const timeoutId = setTimeout(() => {
        if (disposed) {
          done(false);
          return;
        }
        done(hasCardTransitioned(element, allow, hadDraftApproval));
      }, timeoutMs);
    });
  }

  function verifyClaimedCardIdentity(element, { url, conversationId, cardKey, initialCommand, initialAllow }) {
    const liveUrl = currentUrl();
    if (!liveUrl || liveUrl !== url) {
      return { ok: false, liveUrl, recheck: null, detail: "クリック直前の再確認でURLが変化したため保留しました。" };
    }
    if (extractConversationId(liveUrl) !== conversationId || !isTargetConversation()) {
      return { ok: false, liveUrl, recheck: null, detail: "クリック直前の再確認で対象会話が変化したため保留しました。" };
    }
    if (!element?.isConnected || (initialAllow && !initialAllow.isConnected)) {
      return { ok: false, liveUrl, recheck: null, detail: "クリック直前の再確認で対象要素が変化したため保留しました。" };
    }
    const recheck = inspectCardElement(element);
    if (!recheck || !recheck.knownLabel || !canAttemptButton(recheck.allow) || matchesButtonPattern(recheck.allow, rejectLabelPattern)) {
      return { ok: false, liveUrl, recheck, detail: "クリック直前の再確認でボタン状態が変化したため保留しました。" };
    }
    const liveCommand = recheck.command || "command-approval";
    if (liveCommand !== initialCommand || (initialAllow && recheck.allow !== initialAllow)) {
      return { ok: false, liveUrl, recheck, detail: "クリック直前の再確認で承認コマンドまたは対象ボタンが変化したため保留しました。" };
    }
    const liveRespInfo = extractResponseInfo(element);
    const liveCardKey = `${conversationId}::${liveRespInfo.responseId}::${liveRespInfo.cardIndex}::${liveCommand}`;
    if (liveCardKey !== cardKey) {
      return { ok: false, liveUrl, recheck, detail: "クリック直前の再確認でカード識別子が変化したため保留しました。" };
    }
    return { ok: true, liveUrl, recheck, detail: "" };
  }

  async function processMatchedCard(element, initialCommand, initialAllow, url, conversationId) {
    const responseInfo = extractResponseInfo(element);
    const cardKey = `${conversationId}::${responseInfo.responseId}::${responseInfo.cardIndex}::${initialCommand}`;
    if (inFlightKeys.has(cardKey)) return;
    inFlightKeys.add(cardKey);
    const identitySpec = { url, conversationId, cardKey, initialCommand, initialAllow };

    try {
      const claimResult = (await sendRuntimeMessageWithWakeRetry(
        {
          source: "gemini-auto-approval-content",
          type: "claim",
          url,
          conversationId,
          cardKey,
          command: initialCommand
        },
        wakeRetryDelays,
        {
          shouldContinueRetry: () => verifyClaimedCardIdentity(element, identitySpec).ok
        }
      )) ?? { granted: false, reason: "state-unavailable" };

      if (!claimResult?.granted) {
        if (claimResult?.reason === "changed-before-click") {
          scheduleDelayedRetry(60);
          return;
        }
        if (!claimResult || claimResult.reason === "state-unavailable") {
          const rawPrev = stateUnavailableAttempts.get(element);
          const prev = typeof rawPrev === "number"
            ? { count: rawPrev, lastAt: 0 }
            : (rawPrev || { count: 0, lastAt: 0 });
          const now = Date.now();
          const expired = prev.lastAt > 0 && (now - prev.lastAt) >= stateUnavailableResetAfterMs;
          const prevTries = expired ? 0 : prev.count;
          if (expired) reportedHeldReasons.delete(element);
          if (prevTries < 3) {
            stateUnavailableAttempts.set(element, { count: prevTries + 1, lastAt: now });
            scheduleDelayedRetry(retryCooldownMs * (prevTries + 1));
          } else {
            // 上限到達時刻を保持し、10,000ms 経過後に自動リセットできるようにする
            if (!prev.lastAt) stateUnavailableAttempts.set(element, { count: prevTries, lastAt: now });
            reportHeldOnce(
              element,
              "state-unavailable",
              "処理済み状態を確認できないため、自動承認を保留しました。",
              url,
              initialCommand
            );
            const resetInMs = Math.max(250, stateUnavailableResetAfterMs - (now - (prev.lastAt || now)) + 80);
            scheduleDelayedRetry(Math.min(resetInMs, stateUnavailableResetAfterMs + 100));
          }
        } else if (claimResult.reason === "retry-cooldown" || claimResult.reason === "in-flight") {
          scheduleDelayedRetry(claimResult.retryAfterMs ?? retryCooldownMs);
        }
        return;
      }
      stateUnavailableAttempts.delete(element);

      const verified = verifyClaimedCardIdentity(element, identitySpec);
      if (!verified.ok) {
        await reportDecisionWithWakeRetry({
          outcome: "held",
          reason: "changed-before-click",
          detail: verified.detail,
          url: verified.liveUrl || url,
          command: initialCommand,
          cardKey
        });
        scheduleDelayedRetry(60);
        return;
      }
      const { liveUrl, recheck } = verified;

      const hadDraftApproval = element.matches("remy-confirmation-card-v2, remy-confirmation-card") &&
        element.classList.contains("draft-approval");
      triggerRealisticApprovalClick(recheck.allow);
      logApproval(liveUrl, recheck.command);

      const changed = await waitForCardTransition(element, recheck.allow, 900, hadDraftApproval);
      if (changed) {
        approvedButtons.set(recheck.allow, { approvedAt: Date.now() });
        unconfirmedAttempts.delete(recheck.allow);
        await reportDecision({
          outcome: "click-accepted",
          reason: "approved",
          detail: "［許可］をクリックし、カードの受付変化を確認しました（コマンド実行の成否は別です）。",
          url: liveUrl,
          command: recheck.command,
          cardKey
        });
      } else {
        const prev = unconfirmedAttempts.get(recheck.allow) ?? { count: 0, lastAt: 0 };
        const nextCount = prev.count + 1;
        unconfirmedAttempts.set(recheck.allow, { count: nextCount, lastAt: Date.now() });
        await reportDecision({
          outcome: "click-unconfirmed",
          reason: "state-unchanged",
          detail: nextCount < maxUnconfirmedRetries
            ? `［許可］をクリックしましたが状態変化未確認のため、クールダウン後に再確認します（${nextCount}/${maxUnconfirmedRetries}）。`
            : `［許可］をクリックしましたがカードの状態変化を確認できませんでした（${Math.round(unconfirmedResetAfterMs / 1000)}秒後に再試行します）。`,
          url: liveUrl,
          command: recheck.command,
          cardKey
        });
        if (nextCount < maxUnconfirmedRetries) {
          scheduleDelayedRetry(retryCooldownMs + 150);
        } else {
          scheduleDelayedRetry(unconfirmedResetAfterMs + 120);
        }
      }
      scheduleReport();
    } finally {
      inFlightKeys.delete(cardKey);
    }
  }

  function keepBackgroundChatPinnedToBottom(allowUnfocusedVisible = false) {
    // 非表示の裏タブまたは巡回ワーカータブは仮想スクローラ最下部を維持して最新カードを描画させる
    const isBackgroundOrPatrol = document.visibilityState !== "visible" || isPatrolWorkerTab;
    if (!isBackgroundOrPatrol) {
      // 可視・非フォーカス通常タブは原則スクロール位置を奪わない。
      // allowUnfocusedVisible 指定時（heartbeat）でもユーザー操作後30秒間および最下部から400px以上離れた過去ログ閲覧中は追従しない。
      const isUnfocusedWindow = allowUnfocusedVisible && typeof document.hasFocus === "function" && !document.hasFocus();
      if (!isUnfocusedWindow) return false;
      if (lastUserScrollIntentAt > 0 && (Date.now() - lastUserScrollIntentAt) < 30_000) return false;
      const scroller = findChatScrollContainer();
      if (!scroller) return false;
      const distanceFromBottom = (scroller.scrollHeight || 0) - (scroller.scrollTop || 0) - (scroller.clientHeight || 0);
      if (distanceFromBottom >= 400) return false;
    }
    if (!isTargetConversation() && !isPatrolWorkerTab) return false;
    try {
      const res = scrollChatToLatestOnce();
      return Boolean(res?.clickedDownButton || res?.scrolledContainer);
    } catch {
      return false;
    }
  }

  let lazyConfigFetchInFlight = false;
  async function evaluateAutoApproval() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    if (autoApprovalRevision === 0 && !lazyConfigFetchInFlight) {
      lazyConfigFetchInFlight = true;
      const cfg = await sendRuntimeMessageWithWakeRetry({ source: "gemini-auto-approval-content", type: "get-config" }, wakeRetryDelays);
      lazyConfigFetchInFlight = false;
      if (autoApprovalRevision === 0 && cfg && typeof cfg === "object") {
        if (typeof cfg.isPatrolWorker === "boolean") {
          isPatrolWorkerTab = cfg.isPatrolWorker;
          if (isPatrolWorkerTab) patrolHibernating = false;
        }
        autoApprovalRevision += 1;
        setAutoApprovalConfig(cfg, false);
      }
    }
    if (!isTargetConversation()) return;
    if (evaluating) {
      pendingEvaluate = true;
      return;
    }
    evaluating = true;
    try {
      const url = currentUrl();
      const conversationId = extractConversationId(url);
      if (!url || !conversationId) return;

      const shouldPinBackground = document.visibilityState !== "visible" || isPatrolWorkerTab;
      let cards = collectPendingConfirmationCards();
      if (cards.length === 0 && shouldPinBackground) {
        const didScroll = keepBackgroundChatPinnedToBottom(false);
        cards = collectPendingConfirmationCards();
        if (cards.length === 0 && didScroll) {
          const now = Date.now();
          if ((now - lastVirtualScrollFollowupAt) >= 1200 && virtualScrollFollowupTimer === undefined) {
            lastVirtualScrollFollowupAt = now;
            virtualScrollFollowupTimer = trackTimeout(() => {
              virtualScrollFollowupTimer = undefined;
              if (isTargetConversation()) void evaluateAutoApproval();
            }, 180);
          }
        }
      }
      emitConversationLiveStatusIfChanged(cards.length);
      for (const element of cards) {
        const inspected = inspectCardElement(element);
        if (!inspected) continue;
        if (!canAttemptButton(inspected.allow)) {
          const attempt = unconfirmedAttempts.get(inspected.allow);
          if (attempt) {
            const elapsed = Date.now() - attempt.lastAt;
            if (attempt.count < maxUnconfirmedRetries) {
              scheduleDelayedRetry(Math.max(250, retryCooldownMs - elapsed + 100));
            } else if (elapsed < unconfirmedResetAfterMs) {
              scheduleDelayedRetry(Math.max(250, unconfirmedResetAfterMs - elapsed + 100));
            }
          }
          continue;
        }
        if (!inspected.knownLabel) {
          reportHeldOnce(
            element,
            "unknown-button-label",
            "許可ボタンの文言を確認できないため、個別確認に回しました。",
            url,
            inspected.command
          );
          continue;
        }
        await processMatchedCard(element, inspected.command || "command-approval", inspected.allow, url, conversationId);
      }
    } finally {
      evaluating = false;
      if (pendingEvaluate) {
        pendingEvaluate = false;
        void evaluateAutoApproval();
      }
    }
  }



  // ==================== 会話削除モーダル カウントダウン自動確定 & ショートカット & 削除同期 (v4.11.0) ====================
  const deleteModalTitlePattern = /(チャットを削除|会話を削除|タスクを削除|このチャットを削除|アクティビティ.*削除|删除(?:此|该|这个)?(?:对话|聊天|任务)|删除.*活动|对话将被删除|聊天将被删除|刪除(?:此|該|這個)?(?:對話|聊天|任務)|刪除.*活動|對話將被刪除|聊天將被刪除|delete\s+(?:this\s+)?(?:chat|conversation|activity)|chat\s+will\s+be\s+deleted)/i;
  const deleteBtnLabelPattern = /^(?:削除|削除する|删除|刪除|delete)$/i;
  const cancelBtnLabelPattern = /^(?:キャンセル|取消|cancel)$/i;
  const notFoundBannerPattern = /(このチャットは削除されました|この会話は削除されました|会話が見つかりません|conversation\s+not\s+found|(?:this\s+)?(?:chat|conversation)\s+(?:was|has\s+been)\s+deleted)/i;
  const newChatActionPattern = /(?:新しいチャット|チャットを新規作成|新規チャット|new\s+chat)/i;
  const moveToNotebookPattern = /(?:ノートブックに移動|ノートブックに追加|move\s+to\s+notebook|add\s+to\s+notebook)/i;
  const removeFromNotebookPattern = /(?:ノートブックから削除|remove\s+from\s+notebook)/i;
  const reportedNotebookState = new Map();

  function reportNotebookMembershipToBackground(cidRaw, inNotebook, reason = "menu") {
    const cid = extractConversationId(cidRaw || location.href);
    if (!cid) return;
    const desired = Boolean(inNotebook);
    const prev = reportedNotebookState.get(cid);
    if (prev === desired) return;
    reportedNotebookState.set(cid, desired);
    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "notebook-membership",
      id: cid,
      url: location.href,
      inNotebook: desired,
      reason
    }).then((res) => {
      if (!res?.ok && reportedNotebookState.get(cid) === desired) {
        reportedNotebookState.delete(cid);
      }
    }).catch(() => {
      if (reportedNotebookState.get(cid) === desired) {
        reportedNotebookState.delete(cid);
      }
    });
  }

  function scanNotebookContextInPage() {
    const cid = extractConversationId(location.href);
    if (!cid) return;
    const sb = extractSidebarConversations();
    const inOfficialSidebar = sb.length > 0 && sb.some((x) => x.id === cid);
    // 1. 公式サイドバー（すべて一覧）に存在するなら通常会話（ノートブック外）として確定
    if (inOfficialSidebar) {
      if (reportedNotebookState.get(cid) === true) {
        reportNotebookMembershipToBackground(cid, false, "visible-in-official-sidebar");
      } else {
        reportedNotebookState.set(cid, false);
      }
      return;
    }
    // 2. 開いている可視メニューに「ノートブックから削除」のみが存在し（「ノートブックに移動」が同時表示されておらず）、かつ対象会話が公式サイドバーに存在しない場合のみノートブック所属と判定
    const openMenus = getOpenOverlayMenus();
    if (openMenus.length > 0) {
      const targetCid = (Date.now() - lastActionMenuTarget.at < 60_000 && lastActionMenuTarget.cid) ? lastActionMenuTarget.cid : cid;
      const targetInSidebar = sb.length > 0 && sb.some((x) => x.id === targetCid);
      if (!targetInSidebar) {
        let hasRemove = false;
        let hasMove = false;
        for (const menu of openMenus) {
          const menuItems = menu.querySelectorAll("[role='menuitem'], .mat-mdc-menu-item, button.mat-mdc-menu-item");
          for (const item of menuItems) {
            if (!(item instanceof HTMLElement) || !isElementVisibleForOverlay(item)) continue;
            const txt = (item.textContent || "").replace(/\s+/g, " ").trim();
            if (!txt) continue;
            if (removeFromNotebookPattern.test(txt)) hasRemove = true;
            if (moveToNotebookPattern.test(txt)) hasMove = true;
          }
        }
        if (hasRemove && !hasMove && sb.length > 0) {
          reportNotebookMembershipToBackground(targetCid, true, "menu-has-only-remove-from-notebook");
          return;
        }
      }
    }
    // 3. 公式サイドバーに存在せず、ヘッダーにノートブック戻る導線がある場合はノートブック内会話とみなす
    if (sb.length > 0) {
      const backBtn = document.querySelector(
        "header a[href*='/notebook'], header button[aria-label*='ノートブック'], header button[aria-label*='notebook' i], [data-test-id*='notebook' i] button, button[aria-label*='戻る'][aria-label*='ノートブック']"
      );
      if (backBtn) {
        reportNotebookMembershipToBackground(cid, true, "notebook-header");
      }
    }
  }
  const handledDeleteModals = new WeakSet();
  const cancelledDeleteModals = new WeakSet();
  let activeDeleteCountdown = null;
  let lastActionMenuTarget = { cid: "", source: "", at: 0 };
  let lastUserNewChatClickAt = 0;
  let lastUserHistoryNavAt = 0;
  const pendingDeleteArmedMap = new Map();
  let activeConvEntryWatch = {
    cid: extractConversationId(location.href),
    enteredAt: Date.now(),
    hadTurns: false,
    wasInTopSidebar: false
  };
  const reportedDeletedConvIds = new Set();

  function onPopStateForHistoryNav() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    lastUserHistoryNavAt = Date.now();
  }
  window.addEventListener("popstate", onPopStateForHistoryNav);

  function getDeleteAssistConfig() {
    const da = autoApprovalConfig?.deleteAssist;
    return {
      autoConfirmEnabled: da?.autoConfirmEnabled === true,
      countdownSeconds: Number.isFinite(da?.countdownSeconds) ? da.countdownSeconds : 3,
      shortcutsEnabled: da?.shortcutsEnabled !== false
    };
  }

  function clearActiveDeleteCountdown(statusMessage = "") {
    if (!activeDeleteCountdown) return;
    const current = activeDeleteCountdown;
    activeDeleteCountdown = null;
    if (current.intervalId !== null) clearInterval(current.intervalId);
    if (current.timeoutId !== null) clearTimeout(current.timeoutId);
    if (current.bannerEl) {
      if (statusMessage) {
        current.bannerEl.textContent = statusMessage;
        current.bannerEl.setAttribute("data-state", "cancelled");
      } else {
        current.bannerEl.remove();
      }
    }
  }

  function visibleActionText(el) {
    if (!el) return "";
    const aria = (el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    if (aria) return aria;
    const clone = el.cloneNode(true);
    for (const icon of clone.querySelectorAll("mat-icon, .mat-icon, .material-icons, .material-symbols-outlined, .google-symbols, svg, [aria-hidden='true']")) {
      icon.remove();
    }
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function findDeleteConfirmModal() {
    const dialogs = Array.from(document.querySelectorAll(
      "[role='dialog'], [role='alertdialog'], mat-dialog-container, .mdc-dialog--open"
    ));
    for (const dialog of dialogs) {
      if (!dialog.checkVisibility({ visibilityProperty: true, opacityProperty: false })) continue;
      const text = (dialog.textContent || "").replace(/\s+/g, " ").trim();
      if (!deleteModalTitlePattern.test(text)) continue;

      const buttons = Array.from(dialog.querySelectorAll("button")).filter((btn) => isAvailable(btn));
      const cancelBtn = buttons.find((btn) =>
        cancelBtnLabelPattern.test(visibleActionText(btn)) ||
        /cancel|close/i.test(btn.getAttribute("data-test-id") || "")
      );
      const deleteBtn = buttons.find((btn) =>
        btn !== cancelBtn && (
          deleteBtnLabelPattern.test(visibleActionText(btn)) ||
          /confirm|delete/i.test(btn.getAttribute("data-test-id") || "")
        )
      );
      if (deleteBtn && cancelBtn && deleteBtn !== cancelBtn) {
        return { dialog, deleteBtn, cancelBtn };
      }
    }
    return null;
  }

  function isRootGeminiAppLocation() {
    return /^(?:\/u\/\d+)?\/app\/?$/.test(location.pathname) && !extractConversationId(location.href);
  }

  function hasDeletedOrNotFoundBanner() {
    const nodes = document.querySelectorAll(
      "mat-snack-bar-container, simple-snack-bar, .mdc-snackbar, .cdk-overlay-container [role='alert'], .cdk-overlay-container [role='status']"
    );
    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.classList.contains("cdk-visually-hidden")) continue;
      if (node.closest("main, [role='main'], chat-window, .cdk-visually-hidden")) continue;
      if (!node.checkVisibility?.({ visibilityProperty: true, opacityProperty: false })) continue;
      const text = (node.textContent || "").replace(/\s+/g, " ").trim();
      if (text && text.length <= 240 && notFoundBannerPattern.test(text)) return true;
    }
    return false;
  }

  function reportConversationDeletedToBackground(rawCid, reason = "gemini-delete") {
    const cid = extractConversationId(rawCid) || (typeof rawCid === "string" && /^[A-Za-z0-9_-]{4,128}$/.test(rawCid.trim()) ? rawCid.trim() : "");
    if (!cid) return;
    reportedDeletedConvIds.add(cid);
    knownSidebarCache.delete(cid);
    lastSidebarCatalogFp = "";
    if (activeConvEntryWatch.cid === cid) {
      activeConvEntryWatch = { cid: "", enteredAt: 0 };
    }
    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "conversation-deleted",
      id: cid,
      url: location.href,
      reason
    }).catch(() => {});
    scheduleSidebarCatalogScan(90);
  }

  function armPendingConversationDeletion(hintCid = "") {
    const activeCidBefore = extractConversationId(location.href);
    const menuCid = (Date.now() - lastActionMenuTarget.at < 60_000) ? lastActionMenuTarget.cid : "";
    const primaryCid = hintCid || menuCid || activeCidBefore;
    if (primaryCid) {
      pendingDeleteArmedMap.set(primaryCid, Date.now() + 15_000);
    }
    const sidebarBefore = extractSidebarConversations();
    const sidebarIdsBefore = new Set(sidebarBefore.map((x) => x.id));
    let settled = false;

    const verifyStep = () => {
      if (settled) return;
      const nowSidebar = extractSidebarConversations();
      const nowIds = new Set(nowSidebar.map((x) => x.id));
      const nowActiveCid = extractConversationId(location.href);
      const modalOpen = Boolean(findDeleteConfirmModal());

      let confirmedCid = "";
      if (primaryCid) {
        const vanishedFromSidebar = sidebarIdsBefore.has(primaryCid) && !nowIds.has(primaryCid);
        const redirectedFromActive = activeCidBefore === primaryCid && nowActiveCid !== primaryCid;
        const absentAfterModalClose = !modalOpen && !nowIds.has(primaryCid) && nowActiveCid !== primaryCid;
        if (vanishedFromSidebar || redirectedFromActive || absentAfterModalClose) {
          confirmedCid = primaryCid;
        }
      }

      if (confirmedCid) {
        settled = true;
        reportConversationDeletedToBackground(confirmedCid, "gemini-delete-confirmed");
      }
    };

    for (const delay of [90, 240, 520, 1000, 1800, 2900]) {
      trackTimeout(verifyStep, delay);
    }
  }

  function extractRowCidFromSidebarElement(targetEl) {
    if (!(targetEl instanceof Element)) return "";
    const navRoot = targetEl.closest(sidebarNavSelector);
    if (!navRoot) return "";
    const directAnchor = targetEl.closest(sidebarConvLinkSelector);
    if (directAnchor && navRoot.contains(directAnchor)) {
      try {
        return extractConversationId(new URL(directAnchor.getAttribute("href") || directAnchor.href || "", location.origin).href);
      } catch {}
    }
    let cur = targetEl;
    for (let depth = 0; depth < 6 && cur && cur !== navRoot && cur !== document.body; depth++) {
      const links = cur.querySelectorAll(sidebarConvLinkSelector);
      const ids = new Set();
      for (const link of links) {
        try {
          const id = extractConversationId(new URL(link.getAttribute("href") || link.href || "", location.origin).href);
          if (id) ids.add(id);
        } catch {}
        if (ids.size > 1) break;
      }
      if (ids.size === 1) return Array.from(ids)[0];
      cur = cur.parentElement;
    }
    return "";
  }

  function isNewChatElement(targetEl) {
    if (!(targetEl instanceof Element)) return false;
    const actionable = targetEl.closest("a, button, [role='button'], [role='menuitem']");
    if (!actionable) return false;
    const href = actionable.getAttribute("href") || "";
    if (href) {
      try {
        const u = new URL(href, location.origin);
        if (u.origin === location.origin && /^(?:\/u\/\d+)?\/app\/?$/.test(u.pathname)) {
          return true;
        }
      } catch {}
    }
    const testId = (actionable.getAttribute("data-test-id") || "").toLowerCase();
    if (testId.includes("new-chat") || testId.includes("new-conversation")) return true;
    const label = `${actionable.getAttribute("aria-label") || ""} ${actionable.getAttribute("title") || ""} ${visibleActionText(actionable)}`.trim();
    return newChatActionPattern.test(label);
  }

  function onDocumentPointerDownForDeleteSync(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (isNewChatElement(target)) {
      lastUserNewChatClickAt = Date.now();
    }
    const sidebarRowCid = extractRowCidFromSidebarElement(target);
    if (sidebarRowCid) {
      const inRowButton = target.closest("button, [role='button']");
      if (inRowButton && !inRowButton.matches(sidebarConvLinkSelector)) {
        lastActionMenuTarget = { cid: sidebarRowCid, source: "sidebar-row", at: Date.now() };
      }
      return;
    }
    if (!target.closest(sidebarNavSelector) && !target.closest("[role='dialog'], [role='alertdialog'], mat-dialog-container")) {
      const btn = target.closest("button, [role='button']");
      const activeCid = extractConversationId(location.href);
      if (btn && activeCid) {
        const aria = `${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""} ${btn.getAttribute("data-test-id") || ""}`.toLowerCase();
        const hasPopup = btn.getAttribute("aria-haspopup");
        if (hasPopup || /(?:menu|more|actions|options|conversation|chat|その他|メニュー|オプション|操作)/.test(aria)) {
          lastActionMenuTarget = { cid: activeCid, source: "header-menu", at: Date.now() };
        }
      }
    }
  }

  function onDocumentClickForDeleteSync(event) {
    const nbEl = event.target instanceof Element ? event.target.closest("[role='menuitem'], .mat-mdc-menu-item, button") : null;
    if (nbEl) {
      const nbTxt = (nbEl.textContent || nbEl.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      if (nbTxt) {
        const targetCid = (Date.now() - lastActionMenuTarget.at < 60_000 && lastActionMenuTarget.cid)
          ? lastActionMenuTarget.cid
          : extractConversationId(location.href);
        if (targetCid) {
          if (moveToNotebookPattern.test(nbTxt)) {
            reportNotebookMembershipToBackground(targetCid, true, "click-move-to-notebook");
          } else if (removeFromNotebookPattern.test(nbTxt)) {
            reportNotebookMembershipToBackground(targetCid, false, "click-remove-from-notebook");
          }
        }
      }
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (isNewChatElement(target)) {
      lastUserNewChatClickAt = Date.now();
    }
    const modal = findDeleteConfirmModal();
    if (modal && modal.deleteBtn.contains(target)) {
      armPendingConversationDeletion();
    }
  }

  function scheduleNotFoundCheckForConversation(cid) {
    if (!cid) return;
    for (const delay of [1300, 2900]) {
      trackTimeout(() => {
        if (reportedDeletedConvIds.has(cid)) return;
        const curCid = extractConversationId(location.href);
        if (curCid && curCid !== cid) return;
        if (hasRenderedTurnsInMain()) return;
        if (!hasDeletedOrNotFoundBanner()) return;
        const sb = extractSidebarConversations();
        if (sb.length === 0) return;
        const navRoot = resolveSidebarNavRoot();
        const scrollEl = findSidebarScrollContainer(navRoot);
        const unScrolled = !scrollEl || scrollEl.scrollTop <= 40;
        if (unScrolled && !sb.some((x) => x.id === cid)) {
          reportConversationDeletedToBackground(cid, "not-found-banner");
        }
      }, delay);
    }
  }

  function injectCountdownBadge(dialog, deleteBtn, initialSec) {
    const existing = dialog.querySelector("[data-gemini-permissions-delete-bar]");
    if (existing) existing.remove();
    const bar = document.createElement("div");
    bar.setAttribute("data-gemini-permissions-delete-bar", "true");
    bar.setAttribute("role", "status");
    bar.style.cssText = [
      "margin: 10px 0 0 auto",
      "padding: 6px 12px",
      "border-radius: 9999px",
      "font-size: 12px",
      "font-weight: 600",
      "display: inline-flex",
      "align-items: center",
      "gap: 8px",
      "background: rgba(11, 87, 208, 0.12)",
      "color: #0b57d0",
      "font-family: system-ui, -apple-system, sans-serif"
    ].join(";");
    bar.textContent = `⏱ ${initialSec}秒後に自動削除 · Esc で中止`;
    const parent = deleteBtn.parentElement;
    if (parent && parent.parentElement) {
      parent.parentElement.appendChild(bar);
    } else {
      dialog.appendChild(bar);
    }
    return bar;
  }

  function checkDeleteConfirmationModal() {
    const da = getDeleteAssistConfig();
    if (!da.autoConfirmEnabled) {
      if (activeDeleteCountdown) clearActiveDeleteCountdown("");
      return;
    }

    const found = findDeleteConfirmModal();
    if (!found) {
      if (activeDeleteCountdown && !activeDeleteCountdown.dialog.isConnected) {
        clearActiveDeleteCountdown("");
      }
      return;
    }

    const { dialog, deleteBtn, cancelBtn } = found;
    if (cancelledDeleteModals.has(dialog) || handledDeleteModals.has(dialog)) return;
    handledDeleteModals.add(dialog);

    clearActiveDeleteCountdown("");
    const totalSec = Math.max(1, da.countdownSeconds);
    let remaining = totalSec;
    const bannerEl = injectCountdownBadge(dialog, deleteBtn, remaining);

    const stopOnManualClick = () => {
      cancelledDeleteModals.add(dialog);
      clearActiveDeleteCountdown("");
    };
    cancelBtn.addEventListener("click", stopOnManualClick, { once: true });
    deleteBtn.addEventListener("click", stopOnManualClick, { once: true });

    const intervalId = setInterval(() => {
      if (!dialog.isConnected || !isAvailable(deleteBtn) || cancelledDeleteModals.has(dialog)) {
        clearActiveDeleteCountdown("");
        return;
      }
      remaining -= 1;
      if (remaining > 0 && bannerEl.isConnected) {
        bannerEl.textContent = `⏱ ${remaining}秒後に自動削除 · Esc で中止`;
      }
    }, 1000);

    const timeoutId = setTimeout(() => {
      if (!dialog.isConnected || !isAvailable(deleteBtn) || cancelledDeleteModals.has(dialog)) {
        clearActiveDeleteCountdown("");
        return;
      }
      const currentDa = getDeleteAssistConfig();
      clearActiveDeleteCountdown("");
      if (!currentDa.autoConfirmEnabled) return;
      armPendingConversationDeletion();
      triggerRealisticApprovalClick(deleteBtn);
    }, totalSec * 1000);

    activeDeleteCountdown = { dialog, deleteBtn, cancelBtn, bannerEl, intervalId, timeoutId };
  }

  function findVisibleMenuDeleteItem() {
    const menus = Array.from(document.querySelectorAll(
      "[role='menu'], .mat-mdc-menu-panel, .mat-menu-panel, .cdk-overlay-pane"
    ));
    for (const menu of menus) {
      if (!menu.checkVisibility({ visibilityProperty: true, opacityProperty: false })) continue;
      if (menu.querySelector("[role='dialog'], [role='alertdialog'], mat-dialog-container")) continue;
      const items = Array.from(menu.querySelectorAll("[role='menuitem'], button, a"));
      const match = items.find((item) => {
        if (!isAvailable(item)) return false;
        const cleanLabel = visibleActionText(item);
        if (deleteBtnLabelPattern.test(cleanLabel)) return true;
        const testId = (item.getAttribute("data-test-id") || "").toLowerCase();
        if (testId.includes("delete") && /(削除|删除|刪除|delete)/i.test(cleanLabel)) return true;
        return false;
      });
      if (match) return match;
    }
    return null;
  }

  function isEditableTarget(target) {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']"));
  }

  function onGlobalKeyDown(event) {
    // 1. カウントダウン中に Esc を押したら最優先で自動削除を解除
    if (event.key === "Escape" && activeDeleteCountdown) {
      cancelledDeleteModals.add(activeDeleteCountdown.dialog);
      clearActiveDeleteCountdown("自動削除を中止しました（Esc）");
      return;
    }

    const da = getDeleteAssistConfig();
    if (!da.shortcutsEnabled || isEditableTarget(event.target)) return;

    // 2. 削除確認モーダル表示中（自動削除 ON/OFF 問わず）に Enter で即削除
    if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const targetModal = activeDeleteCountdown
        ? { dialog: activeDeleteCountdown.dialog, deleteBtn: activeDeleteCountdown.deleteBtn }
        : findDeleteConfirmModal();
      if (targetModal && targetModal.dialog.isConnected && isAvailable(targetModal.deleteBtn)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelledDeleteModals.add(targetModal.dialog);
        clearActiveDeleteCountdown("");
        armPendingConversationDeletion();
        triggerRealisticApprovalClick(targetModal.deleteBtn);
        return;
      }
    }

    // 3. 3点リーダーメニュー表示中に D（または Delete / Backspace）キーで「削除」を即選択
    if (!event.metaKey && !event.ctrlKey && !event.altKey &&
        (event.key === "d" || event.key === "D" || event.code === "KeyD" || event.key === "Delete" || event.key === "Backspace")) {
      const menuDelete = findVisibleMenuDeleteItem();
      if (menuDelete) {
        event.preventDefault();
        event.stopImmediatePropagation();
        triggerRealisticApprovalClick(menuDelete);
      }
    }
  }

  // ==================== 上限検知・使用状況・安全自動再開 ====================
  let lastReportedQuotaSignature = "";

  function parseQuotaResetTime(text, nowMs = Date.now()) {
    if (!text) return { resetAt: null, resetLabel: "" };
    const normalized = text.replace(/\s+/g, " ").trim();

    // 相対時間: 「あと 45 分」「in 45 minutes」「in 2 hours」
    const relJa = normalized.match(/あと\s*(\d+)\s*(時間|分)/);
    if (relJa) {
      const amount = Number(relJa[1]);
      const unitMs = relJa[2] === "時間" ? 3_600_000 : 60_000;
      const resetAt = nowMs + amount * unitMs;
      const d = new Date(resetAt);
      const resetLabel = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
      return { resetAt, resetLabel };
    }
    const relEn = normalized.match(/resets?\s+in\s+(\d+)\s*(hour|hr|minute|min)/i);
    if (relEn) {
      const amount = Number(relEn[1]);
      const unitMs = /^h/i.test(relEn[2]) ? 3_600_000 : 60_000;
      const resetAt = nowMs + amount * unitMs;
      const d = new Date(resetAt);
      const resetLabel = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
      return { resetAt, resetLabel };
    }

    // 絶対時刻: 「11:25 にリセット」「明日 02:10 にリセット」「Resets at 11:25 AM」「Resets at 23:25」
    const absJa = normalized.match(/(明日\s*)?(\d{1,2}):(\d{2})\s*にリセット/);
    const absEn = !absJa ? normalized.match(/resets?\s+(?:at\s+)?(?:(tomorrow)\s+)?(\d{1,2}):(\d{2})(?:\s*(am|pm))?/i) : null;
    const match = absJa || absEn;
    if (!match) return { resetAt: null, resetLabel: "" };

    const isTomorrowExplicit = Boolean(match[1]);
    let hours = Number(match[2]);
    const minutes = Number(match[3]);
    const meridiem = absEn && match[4] ? match[4].toLowerCase() : "";
    if (meridiem === "pm" && hours < 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
    if (hours > 23 || minutes > 59) return { resetAt: null, resetLabel: "" };

    const target = new Date(nowMs);
    target.setSeconds(0, 0);
    target.setHours(hours, minutes, 0, 0);
    if (isTomorrowExplicit || target.getTime() <= nowMs - 60_000) {
      target.setDate(target.getDate() + 1);
    }
    const hh = String(hours).padStart(2, "0");
    const mm = String(minutes).padStart(2, "0");
    return { resetAt: target.getTime(), resetLabel: `${hh}:${mm}` };
  }

  function isPromptEditorAvailable(el) {
    if (!el || el.isConnected === false) return false;
    if (el.closest?.("[hidden], [inert], [aria-disabled='true']")) return false;
    if (typeof el.checkVisibility === "function" && el.checkVisibility({ visibilityProperty: true, opacityProperty: false })) {
      return true;
    }
    // v4.19.8: 裏タブ / バックグラウンド自律ループ実行時は checkVisibility() が false を返すため computedStyle で救済
    if ((document.visibilityState !== "visible" || isPatrolWorkerTab || smoothLoopBackgroundBridgeHold) && typeof getComputedStyle === "function") {
      try {
        const cs = getComputedStyle(el);
        if (cs && cs.display !== "none" && cs.visibility !== "hidden" && cs.visibility !== "collapse") {
          return true;
        }
      } catch {}
    }
    return false;
  }

  function findPromptEditor() {
    const selectors = [
      "rich-textarea [contenteditable='true']",
      ".ql-editor[contenteditable='true']",
      "div[role='textbox'][contenteditable='true']",
      "textarea[aria-label]",
      "textarea"
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (isPromptEditorAvailable(el)) {
        return el;
      }
    }
    return null;
  }

  function readDraftText() {
    const editor = findPromptEditor();
    if (!editor) return "";
    if (editor.tagName === "TEXTAREA" || editor.tagName === "INPUT") {
      return (editor.value || "").trim();
    }
    return (editor.innerText || editor.textContent || "").replace(/​/g, "").trim();
  }

  function isStopButtonState(btn) {
    if (!btn) return false;
    const aria = String(btn.getAttribute?.("aria-label") || "").trim();
    if (/(?:送信|send|submit|音声|mic|microphone)/i.test(aria)) return false;
    if (/(?:回答を停止|生成を停止|stop\s*response|^停止$|^stop$)/i.test(aria)) return true;
    if (btn.classList?.contains?.("stop-button") || btn.classList?.contains?.("stop")) return true;
    if (btn.matches?.("button.stop-button, button.send-button.stop, button.stop")) return true;
    return false;
  }

  function isMicOrVoiceButtonState(btn) {
    if (!btn) return false;
    const aria = String(btn.getAttribute?.("aria-label") || "").trim();
    const tooltip = String(btn.getAttribute?.("mattooltip") || btn.getAttribute?.("title") || "").trim();
    const combined = `${aria} ${tooltip}`;
    if (/(?:音声|マイク|microphone|\bmic\b|voice|live)/i.test(combined) && !/(?:送信|send|submit)/i.test(combined)) {
      return true;
    }
    const iconName = String(
      btn.querySelector?.("mat-icon[fonticon]")?.getAttribute?.("fonticon") ||
      btn.querySelector?.("mat-icon")?.textContent ||
      ""
    ).trim().toLowerCase();
    if (/^(?:mic|mic_none|keyboard_voice|graphic_eq)$/.test(iconName)) {
      return true;
    }
    return false;
  }

  function isButtonDisabled(btn) {
    if (!btn) return true;
    if (btn.disabled === true) return true;
    if (String(btn.getAttribute?.("aria-disabled") || "").toLowerCase() === "true") return true;
    if (btn.classList?.contains?.("disabled") || btn.classList?.contains?.("mat-mdc-button-disabled")) return true;
    return false;
  }

  function findSendButton() {
    const sel = "button.send-button, button[aria-label*='送信'], button[aria-label*='Send'], button[aria-label*='Submit'], button[data-test-id='send-button']";
    const scopes = [
      document.querySelector("input-area-v2"),
      document.querySelector(".input-area-container"),
      document
    ].filter(Boolean);
    for (const scope of scopes) {
      const candidates = Array.from(scope.querySelectorAll(sel));
      const found = candidates.find((btn) =>
        isAvailable(btn) &&
        !isStopButtonState(btn) &&
        !isMicOrVoiceButtonState(btn) &&
        !isButtonDisabled(btn)
      );
      if (found) return found;
    }
    return null;
  }

  function buildModelMatchRegex(preferredModel) {
    const raw = String(preferredModel || "").trim();
    if (!raw) return null;
    if (/^pro$/i.test(raw)) return /(?:\bpro\b|プロ)/i;
    if (/^thinking$/i.test(raw)) return /(?:thinking|思考)/i;
    if (/^(?:fast|flash)$/i.test(raw)) return /(?:\bfast\b|\bflash\b|高速)/i;
    const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(escaped, "i");
  }

  async function selectGeminiModelIfRequested(preferredModel) {
    const raw = String(preferredModel || "").trim();
    if (!raw) {
      return { ok: true, skipped: true, currentModel: detectCurrentModelLabel() };
    }
    const matcher = buildModelMatchRegex(raw);
    if (!matcher) {
      return { ok: true, skipped: true, currentModel: detectCurrentModelLabel() };
    }
    const beforeLabel = detectCurrentModelLabel();
    if (beforeLabel && matcher.test(beforeLabel)) {
      return { ok: true, alreadySelected: true, currentModel: beforeLabel };
    }

    const switcherSelectors = [
      "bard-mode-switcher button",
      "[data-test-id='bard-mode-menu-button']",
      ".input-area-container button[aria-haspopup='menu']",
      "input-area-v2 button[aria-haspopup='menu']"
    ];
    let switcherBtn = null;
    for (const sel of switcherSelectors) {
      const candidate = document.querySelector(sel);
      if (candidate && isAvailable(candidate)) {
        switcherBtn = candidate;
        break;
      }
    }
    if (!switcherBtn) {
      return { ok: false, reason: "model-switcher-not-found", currentModel: beforeLabel };
    }

    triggerRealisticApprovalClick(switcherBtn);
    const menuDeadline = Date.now() + 1200;
    let matchedOption = null;
    while (Date.now() < menuDeadline) {
      await sleepMs(80);
      const overlayRoot = document.querySelector(".cdk-overlay-container") || document;
      const items = Array.from(overlayRoot.querySelectorAll(
        "[role='menuitem'], [role='menuitemradio'], [role='option'], mat-option, button.mat-mdc-menu-item, .bard-mode-list-button"
      ));
      matchedOption = items.find((item) => {
        if (!isAvailable(item) || isButtonDisabled(item)) return false;
        const txt = String(item.textContent || item.getAttribute?.("aria-label") || "").replace(/\s+/g, " ").trim();
        return Boolean(txt && matcher.test(txt));
      }) || null;
      if (matchedOption) break;
    }

    if (!matchedOption) {
      try {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      } catch {}
      return { ok: false, reason: "model-option-not-found", requestedModel: raw, currentModel: detectCurrentModelLabel() };
    }

    triggerRealisticApprovalClick(matchedOption);
    await sleepMs(260);
    return {
      ok: true,
      switched: true,
      requestedModel: raw,
      previousModel: beforeLabel,
      currentModel: detectCurrentModelLabel()
    };
  }

  function isResponseGenerating() {
    return isActiveChatThreadStreaming();
  }

  function detectCurrentModelLabel() {
    const selectors = [
      "bard-mode-switcher button",
      "[data-test-id='bard-mode-menu-button']",
      ".input-area-container button[aria-haspopup='menu']",
      "input-area-v2 button[aria-haspopup='menu']"
    ];
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      const txt = (btn?.textContent || "").replace(/\s+/g, " ").trim();
      if (txt && txt.length <= 28 && !/送信|Send|使用状況|Usage|アップグレード|Upgrade/i.test(txt)) {
        return txt;
      }
    }
    return "";
  }

  function findUsageTriggerButton() {
    const scopes = [
      document.querySelector("input-area-v2"),
      document.querySelector(".input-area-container"),
      document.body
    ].filter(Boolean);
    for (const root of scopes) {
      const els = Array.from(root.querySelectorAll("button, a, [role='button']"));
      const found = els.find((el) => {
        const lbl = buttonLabel(el);
        return /^(?:使用状況|usage|check usage|view usage)$/i.test(lbl) && isAvailable(el);
      });
      if (found) return found;
    }
    return null;
  }

  function detectQuotaLimitBanner() {
    const limitPattern = /(上限に達しました|上限に達しています|利用制限に達しました|reached (?:your |the )?limit|usage limit|limit reached)/i;
    const resetHintPattern = /(リセット|resets?\s+(?:at|in)|利用可能|available)/i;

    const candidateRoots = [
      ...document.querySelectorAll("input-area-v2, .input-area-container, [role='alert'], [role='status'], .quota-banner, .rate-limit-banner, .limit-banner, mat-snack-bar-container, form")
    ];
    if (candidateRoots.length === 0 && document.body) {
      candidateRoots.push(document.body);
    }

    let matchedText = "";
    for (const root of candidateRoots) {
      const fullText = (root.textContent || "").replace(/\s+/g, " ").trim();
      if (!limitPattern.test(fullText)) continue;

      // もっとも具体的で短い要素テキストを抽出する
      const leaves = Array.from(root.querySelectorAll("div, p, span, section")).filter((el) => {
        if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: false })) return false;
        const t = (el.textContent || "").replace(/\s+/g, " ").trim();
        return t.length >= 6 && t.length <= 240 && limitPattern.test(t);
      });
      leaves.sort((a, b) => (a.textContent?.length ?? 999) - (b.textContent?.length ?? 999));
      const bestWithReset = leaves.find((el) => resetHintPattern.test(el.textContent || ""));
      matchedText = ((bestWithReset || leaves[0])?.textContent || fullText).replace(/\s+/g, " ").trim().slice(0, 200);
      if (matchedText) break;
    }

    const draftText = readDraftText();
    const modelLabel = detectCurrentModelLabel();
    const hasUsageButton = Boolean(findUsageTriggerButton());

    if (!matchedText) {
      return {
        limited: false,
        resetAt: null,
        resetLabel: "",
        rawText: "",
        modelLabel,
        hasUsageButton,
        hasDraft: Boolean(draftText),
        draftPreview: draftText.slice(0, 60)
      };
    }

    const parsed = parseQuotaResetTime(matchedText);
    return {
      limited: true,
      resetAt: parsed.resetAt,
      resetLabel: parsed.resetLabel,
      rawText: matchedText,
      modelLabel,
      hasUsageButton,
      hasDraft: Boolean(draftText),
      draftPreview: draftText.slice(0, 60)
    };
  }

  function reportQuotaStatusIfChanged(force = false) {
    const url = currentUrl();
    const conversationId = extractConversationId(url);
    if (!url || !conversationId) return null;

    const snap = detectQuotaLimitBanner();
    const sig = JSON.stringify([
      conversationId,
      snap.limited,
      snap.resetLabel,
      snap.modelLabel,
      snap.hasDraft,
      snap.draftPreview
    ]);
    if (!force && sig === lastReportedQuotaSignature) return snap;
    lastReportedQuotaSignature = sig;

    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "quota-status",
      url,
      conversationId,
      ...snap
    }).catch(() => {});
    return snap;
  }

  function openUsageModalInPage() {
    const btn = findUsageTriggerButton();
    if (!btn) return { opened: false, reason: "not-found" };
    triggerRealisticApprovalClick(btn);
    return { opened: true };
  }

  function setPromptTextAndSubmit(text) {
    const editor = findPromptEditor();
    if (!editor) return false;
    editor.focus();
    if (editor.tagName === "TEXTAREA" || editor.tagName === "INPUT") {
      editor.value = text;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      editor.textContent = text;
      editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
    const sendBtn = findSendButton();
    if (!sendBtn) return false;
    triggerRealisticApprovalClick(sendBtn);
    return true;
  }

  async function executeQuotaResume(options = {}) {
    const snap = reportQuotaStatusIfChanged(true);
    if (snap?.limited) {
      return { status: "still-limited", resetAt: snap.resetAt, resetLabel: snap.resetLabel };
    }
    if (isResponseGenerating()) {
      return { status: "already-generating" };
    }

    // 1. 未処理の承認待ちカードがあれば最優先で自動承認
    const pendingCards = collectPendingConfirmationCards();
    if (pendingCards.length > 0 && isTargetConversation()) {
      await evaluateAutoApproval();
      return { status: "resumed-approval" };
    }

    // 2. 入力欄に未送信の下書き（例: 「許可」）が残っていれば送信（①安全モードの既定動作）
    const draft = readDraftText();
    if (draft) {
      const sendBtn = findSendButton();
      if (sendBtn) {
        triggerRealisticApprovalClick(sendBtn);
        return { status: "resumed-draft", text: draft.slice(0, 120) };
      }
      return { status: "send-button-unavailable" };
    }

    // 3. ②「継続プロンプトも自動送信」モード選択時のみ、指定文言を送信
    if (options.mode === "continue-prompt") {
      const promptText = (typeof options.resumePrompt === "string" && options.resumePrompt.trim())
        ? options.resumePrompt.trim()
        : "続けてください";
      const ok = setPromptTextAndSubmit(promptText);
      return ok ? { status: "resumed-prompt", text: promptText } : { status: "editor-unavailable" };
    }

    return { status: "idle" };
  }

  function approveFromPanel(message) {
    const url = currentUrl();
    if (!url || url !== message.url) return { status: "changed" };
    for (const { card, allow, requiresPage } of approvalCards()) {
      if (card.id !== message.cardId) continue;
      if (card.command !== message.command) return { status: "changed" };
      if (requiresPage) return { status: "page-required" };
      approvedButtons.set(allow, { approvedAt: Date.now() });
      triggerRealisticApprovalClick(allow);
      logApproval(url, card.command);
      scheduleReport();
      return { status: "sent" };
    }
    return { status: "changed" };
  }

  const seenDashboardSnapshots = new Set();

  function extractDashboardJsonFromPage() {
    const startMarker = "---CLOUD_STATUS_JSON_START---";
    const endMarker = "---CLOUD_STATUS_JSON_END---";
    const candidates = [];
    const blocks = document.querySelectorAll("pre, code");
    for (let i = blocks.length - 1; i >= Math.max(0, blocks.length - 12); i--) {
      const txt = blocks[i].textContent || "";
      if (txt.includes("spark_snapshot") || txt.includes("cloud_nodes")) {
        candidates.push(txt);
      }
    }
    const bodyText = document.body?.innerText || "";
    const markerIdx = bodyText.lastIndexOf(startMarker);
    if (markerIdx >= 0) {
      const after = bodyText.slice(markerIdx + startMarker.length);
      const endIdx = after.indexOf(endMarker);
      if (endIdx > 0) candidates.push(after.slice(0, endIdx));
    }
    for (const raw of candidates) {
      const trimmed = raw.trim();
      const firstBrace = trimmed.indexOf("{");
      const lastBrace = trimmed.lastIndexOf("}");
      if (firstBrace < 0 || lastBrace <= firstBrace) continue;
      const slice = trimmed.slice(firstBrace, lastBrace + 1);
      if (slice.length > 512 * 1024) continue;
      if (seenDashboardSnapshots.has(slice)) continue;
      try {
        const parsed = JSON.parse(slice);
        if (parsed && typeof parsed === "object" && (parsed.spark_snapshot || Array.isArray(parsed.cloud_nodes))) {
          seenDashboardSnapshots.add(slice);
          if (seenDashboardSnapshots.size > 20) {
            seenDashboardSnapshots.delete(seenDashboardSnapshots.values().next().value);
          }
          void chrome.runtime.sendMessage({
            source: "gemini-dashboard-sync",
            type: "save-data",
            fromGemini: true,
            payload: parsed
          }).catch(() => {});
          return;
        }
      } catch {}
    }
  }

  function fillGeminiPromptInput(text) {
    const editor = document.querySelector('div.ql-editor[contenteditable="true"], [role="textbox"][contenteditable="true"]');
    if (!editor) return false;
    editor.focus();
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand("insertText", false, text);
    } catch {
      editor.textContent = text;
    }
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    return true;
  }

  function isStopNodeStrictlyVisible(el) {
    if (!el || el.isConnected === false) return false;
    if (el.disabled === true || el.matches?.(":disabled")) return false;
    if (el.classList?.contains?.("hidden") || el.classList?.contains?.("ng-hide")) return false;
    if (el.getAttribute?.("aria-hidden") === "true" || el.getAttribute?.("aria-disabled") === "true") return false;
    if (el.closest?.("[hidden], [inert], [aria-disabled='true'], .hidden, .ng-hide, bard-sidenav, .cdk-overlay-container, [role='alert'], [role='dialog']")) {
      return false;
    }
    if (typeof el.checkVisibility === "function") {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    }
    if (typeof getComputedStyle === "function") {
      try {
        const st = getComputedStyle(el);
        if (st && (st.display === "none" || st.visibility === "hidden" || Number.parseFloat(st.opacity ?? "1") <= 0.05)) {
          return false;
        }
      } catch {}
    }
    return true;
  }

  function isActiveChatThreadStreaming() {
    const scopes = [
      document.querySelector("input-area-v2"),
      document.querySelector(".input-area-container"),
      document.querySelector("main, [role='main'], chat-window")
    ].filter(Boolean);
    const explicitStopBtnSel = "button[aria-label*='回答を停止'], button[aria-label*='生成を停止'], button[aria-label*='Stop response' i], button.stop-button, button.send-button.stop";
    const stopIconSel = "mat-icon[fonticon='stop_circle'], .stop-icon";

    for (const scope of scopes) {
      for (const btn of scope.querySelectorAll(explicitStopBtnSel)) {
        if (isStopNodeStrictlyVisible(btn) && !/(?:送信|send|submit|音声|mic|microphone)/i.test(btn.getAttribute?.("aria-label") || "")) {
          return true;
        }
      }
      for (const icon of scope.querySelectorAll(stopIconSel)) {
        // Must verify the icon ITSELF is visible AND its parent button is actually in Stop state (not an idle Send/Mic button keeping a hidden .stop-icon child)
        if (!isStopNodeStrictlyVisible(icon)) continue;
        const btn = icon.closest?.("button") || icon;
        if (!isStopNodeStrictlyVisible(btn)) continue;
        const aria = String(btn.getAttribute?.("aria-label") || "").trim();
        if (/(?:送信|send|submit|音声|mic|microphone)/i.test(aria)) continue;
        if (btn === icon || isStopButtonState(btn) || !aria) {
          return true;
        }
      }
    }
    return false;
  }

  function hasActiveThreadPendingApproval() {
    for (const item of approvalCards()) {
      const el = item.element;
      if (!el || el.isConnected === false) continue;
      // Scope strictly to the active conversation thread or official draft-approval card (exclude background Neon floating toasts for other tasks)
      const isOfficialDraftCard = Boolean(el.matches?.("remy-confirmation-card-v2.draft-approval, remy-confirmation-card.draft-approval"));
      const inMainThread = isOfficialDraftCard || Boolean(el.closest?.(activeChatThreadRootSelector));
      if (!inMainThread) continue;
      if (isButtonLockedAsApproved(item.allow)) continue;
      if (canAttemptButton(item.allow) || item.requiresPage) {
        return true;
      }
    }
    return false;
  }

  function getSelfImproveBusyState() {
    if (evaluating || inFlightKeys.size > 0) {
      return { busy: true, busyReason: "auto-approving" };
    }
    if (isActiveChatThreadStreaming()) {
      return { busy: true, busyReason: "streaming" };
    }
    if (hasActiveThreadPendingApproval()) {
      return { busy: true, busyReason: "pending-approval" };
    }
    return { busy: false, busyReason: "" };
  }

  function writeMultilinePromptToGeminiComposer(editor, promptText) {
    if (!editor || typeof promptText !== "string") return false;
    const normalized = promptText.replace(/\r\n/g, "\n");
    try { editor.focus?.(); } catch {}

    if (editor.tagName === "TEXTAREA" || editor.tagName === "INPUT") {
      editor.value = normalized;
      try { editor.dispatchEvent(new Event("input", { bubbles: true, composed: true })); } catch {}
      try { editor.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
      return true;
    }

    // Trusted-Types-safe DOM assembly for Quill (.ql-editor): never use innerHTML or multiline execCommand('insertText')
    const lines = normalized.split("\n");
    const frag = typeof document.createDocumentFragment === "function"
      ? document.createDocumentFragment()
      : null;
    const paragraphNodes = lines.map((line) => {
      const p = document.createElement("p");
      if (line.length > 0) {
        if (typeof document.createTextNode === "function") {
          p.appendChild(document.createTextNode(line));
        } else {
          p.textContent = line;
        }
      } else {
        p.appendChild(document.createElement("br"));
      }
      if (frag) frag.appendChild(p);
      return p;
    });

    if (typeof editor.replaceChildren === "function") {
      if (frag) editor.replaceChildren(frag);
      else editor.replaceChildren(...paragraphNodes);
    } else {
      while (editor.firstChild) {
        editor.removeChild(editor.firstChild);
      }
      if (frag) editor.appendChild(frag);
      else paragraphNodes.forEach((p) => editor.appendChild(p));
    }

    try { editor.classList?.remove?.("ql-blank"); } catch {}

    // Move caret to end of Quill editor so Quill Selection & Angular rich-textarea recognize active input
    try {
      if (typeof window.getSelection === "function" && typeof document.createRange === "function") {
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        sel?.removeAllRanges?.();
        sel?.addRange?.(range);
      }
    } catch {}

    try {
      editor.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        composed: true,
        cancelable: false,
        inputType: "insertFromPaste",
        data: normalized
      }));
    } catch {
      try { editor.dispatchEvent(new Event("input", { bubbles: true, composed: true })); } catch {}
    }
    try { editor.dispatchEvent(new Event("change", { bubbles: true })); } catch {}
    try {
      if (typeof KeyboardEvent === "function") {
        editor.dispatchEvent(new KeyboardEvent("keyup", {
          key: " ",
          code: "Space",
          bubbles: true,
          composed: true
        }));
      }
    } catch {}
    return true;
  }

  function didComposerSubmissionTakeEffect(expectedTextLength = 0) {
    const remaining = readDraftText();
    if (!remaining) return true;
    if (expectedTextLength >= 80 && remaining.length < Math.min(20, Math.floor(expectedTextLength / 4))) {
      return true;
    }
    if (isActiveChatThreadStreaming()) return true;
    const stopCandidate = document.querySelector("button.send-button.stop, button.stop-button, button[aria-label*='停止'], button[aria-label*='Stop']");
    if (stopCandidate && isAvailable(stopCandidate) && isStopButtonState(stopCandidate)) {
      return true;
    }
    return false;
  }

  async function waitForSubmissionConfirmation(expectedTextLength, timeoutMs = 1000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (didComposerSubmissionTakeEffect(expectedTextLength)) return true;
      await sleepMs(80);
    }
    return didComposerSubmissionTakeEffect(expectedTextLength);
  }

  function dispatchComposerEnterKey(editor, { ctrlOrMeta = false } = {}) {
    if (!editor) return;
    try { editor.focus?.(); } catch {}
    try {
      if (typeof window.getSelection === "function" && typeof document.createRange === "function") {
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        sel?.removeAllRanges?.();
        sel?.addRange?.(range);
      }
    } catch {}
    if (typeof KeyboardEvent !== "function") return;
    const baseInit = {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
      composed: true,
      ctrlKey: ctrlOrMeta,
      metaKey: ctrlOrMeta
    };
    try { editor.dispatchEvent(new KeyboardEvent("keydown", baseInit)); } catch {}
    try { editor.dispatchEvent(new KeyboardEvent("keypress", baseInit)); } catch {}
    try { editor.dispatchEvent(new KeyboardEvent("keyup", baseInit)); } catch {}
  }

  async function submitGeminiComposerWithVerification(editor, expectedTextLength) {
    let sendBtn = null;
    for (let i = 0; i < 20; i++) {
      sendBtn = findSendButton();
      if (sendBtn) break;
      if (document.visibilityState !== "visible" && i % 2 === 0) {
        emitBridgeWakeup();
      }
      await sleepMs(80);
    }

    // Strategy 1: Realistic pointer/mouse click on active send button
    if (sendBtn) {
      triggerRealisticApprovalClick(sendBtn);
      if (await waitForSubmissionConfirmation(expectedTextLength, 1100)) {
        return { sent: true, strategy: "send-button-realistic" };
      }

      // Strategy 2: Direct native .click() on send button (handles Angular listeners ignoring synthetic pointerup)
      const freshBtn = findSendButton() || sendBtn;
      if (freshBtn && !isButtonDisabled(freshBtn) && !isStopButtonState(freshBtn) && !isMicOrVoiceButtonState(freshBtn)) {
        try { freshBtn.click?.(); } catch {}
        if (await waitForSubmissionConfirmation(expectedTextLength, 900)) {
          return { sent: true, strategy: "send-button-click" };
        }
      }
    }

    // Strategy 3: Native Enter key submission on .ql-editor
    const activeEditor = findPromptEditor() || editor;
    if (activeEditor) {
      dispatchComposerEnterKey(activeEditor, { ctrlOrMeta: false });
      if (await waitForSubmissionConfirmation(expectedTextLength, 1000)) {
        return { sent: true, strategy: "editor-enter-key" };
      }

      // Strategy 4: Ctrl/Meta+Enter submission fallback
      dispatchComposerEnterKey(activeEditor, { ctrlOrMeta: true });
      if (await waitForSubmissionConfirmation(expectedTextLength, 800)) {
        return { sent: true, strategy: "editor-mod-enter-key" };
      }
    }

    return {
      sent: false,
      strategy: sendBtn ? "unconfirmed-after-retries" : "send-button-unavailable"
    };
  }

  async function injectSelfImproveReportIntoComposer({
    targetCid = "",
    promptText = "",
    autoSend = false,
    triggerSource = "manual",
    preserveExistingDraft = false,
    preferredModel = ""
  } = {}) {
    const cleanTarget = normalizeConversationId(targetCid);
    const text = typeof promptText === "string" ? promptText.trim() : "";
    if (!text) return { ok: false, reason: "empty-prompt" };

    // v4.19.8: バックグラウンドタブでの自律ループ実行時は page-bridge の rAF/visibility 擬装を一時有効化
    const shouldHoldBridge = document.visibilityState !== "visible" || triggerSource === "auto";
    if (shouldHoldBridge) {
      smoothLoopBackgroundBridgeHold = true;
      syncPageBridgeState(true);
    }
    try {
    // Wait for route & Quill editor readiness (extended in background tabs where Angular hydrates slower)
    const deadline = Date.now() + (document.visibilityState !== "visible" ? 4500 : 2200);
    let editor = findPromptEditor();
    let waitTicks = 0;
    while ((!editor || (cleanTarget && extractConversationId(location.href) !== cleanTarget)) && Date.now() < deadline) {
      if (shouldHoldBridge && waitTicks % 3 === 0) {
        emitBridgeWakeup();
      }
      waitTicks += 1;
      await sleepMs(90);
      editor = findPromptEditor();
    }
    if (cleanTarget && extractConversationId(location.href) !== cleanTarget) {
      return { ok: false, reason: "route-mismatch", currentCid: extractConversationId(location.href) };
    }
    if (!editor) {
      return { ok: false, reason: "editor-not-found" };
    }

    const existingDraft = readDraftText();
    const hasNonReportUserDraft = Boolean(existingDraft && !existingDraft.startsWith("[GG-SMOOTH-REPORT"));
    const isUnattendedAuto = triggerSource === "auto" || preserveExistingDraft === true;

    // Never overwrite a user's unsent draft during unattended auto-loop dispatch
    if (isUnattendedAuto && hasNonReportUserDraft) {
      return { ok: false, skipped: true, reason: "composer-has-draft" };
    }

    const busyState = getSelfImproveBusyState();
    if (busyState.busy) {
      if (isUnattendedAuto) {
        return { ok: false, busy: true, busyReason: busyState.busyReason, reason: "task-busy" };
      }
      // Manual click on "⚡ 即送信" while genuinely streaming/approving: safely draft into composer without pressing Send
      if (autoSend) {
        const composedWhenBusy = hasNonReportUserDraft ? `${existingDraft}\n\n${text}` : text;
        const draftedWhileBusy = writeMultilinePromptToGeminiComposer(editor, composedWhenBusy);
        if (!draftedWhileBusy) {
          return { ok: false, busy: true, busyReason: busyState.busyReason, reason: "task-busy" };
        }
        return {
          ok: true,
          mode: "drafted-busy-held",
          busyReason: busyState.busyReason,
          cid: extractConversationId(location.href),
          charCount: composedWhenBusy.length
        };
      }
      // Manual click on "🔧 入力欄へ流し込む" (autoSend === false): always proceed to write draft into composer
    }

    const finalText = (!isUnattendedAuto && hasNonReportUserDraft)
      ? `${existingDraft}\n\n${text}`
      : text;

    const wrote = writeMultilinePromptToGeminiComposer(editor, finalText);
    if (!wrote) {
      return { ok: false, reason: "write-failed" };
    }

    if (!autoSend) {
      return {
        ok: true,
        mode: "drafted",
        cid: extractConversationId(location.href),
        charCount: finalText.length
      };
    }

    let modelSwitchResult = null;
    if (preferredModel) {
      modelSwitchResult = await selectGeminiModelIfRequested(preferredModel);
    }

    // Revalidate route, editor identity, draft integrity, and idle state right before submitting
    if (cleanTarget && extractConversationId(location.href) !== cleanTarget) {
      return { ok: false, reason: "route-changed-before-send", currentCid: extractConversationId(location.href) };
    }
    const currentEditor = findPromptEditor();
    const currentDraft = readDraftText();
    if (currentEditor && currentEditor !== editor) {
      return { ok: false, reason: "editor-changed-before-send" };
    }
    if (currentDraft && !currentDraft.includes("[GG-SMOOTH-REPORT")) {
      return { ok: false, reason: "draft-modified-before-send" };
    }
    const preSendBusy = getSelfImproveBusyState();
    if (preSendBusy.busy) {
      return {
        ok: true,
        mode: "drafted-busy-held",
        busyReason: preSendBusy.busyReason,
        cid: extractConversationId(location.href),
        charCount: finalText.length,
        modelSwitch: modelSwitchResult
      };
    }

    const submitRes = await submitGeminiComposerWithVerification(currentEditor || editor, finalText.length);
    if (!submitRes.sent) {
      return {
        ok: true,
        mode: submitRes.strategy === "send-button-unavailable" ? "drafted-send-unavailable" : "drafted-send-unconfirmed",
        submitStrategy: submitRes.strategy,
        cid: extractConversationId(location.href),
        charCount: finalText.length,
        modelSwitch: modelSwitchResult
      };
    }

    return {
      ok: true,
      mode: "sent",
      submitStrategy: submitRes.strategy,
      cid: extractConversationId(location.href),
      charCount: finalText.length,
      modelSwitch: modelSwitchResult
    };
    } finally {
      if (shouldHoldBridge) {
        smoothLoopBackgroundBridgeHold = false;
        syncPageBridgeState(false);
      }
    }
  }

  // v4.19.13: O(1) turn signature avoids serializing 50KB+ .textContent subtrees before human SPA click
  function captureRenderedTurnsSignature() {
    const root = document.querySelector("main, [role='main'], chat-window");
    if (!root) return "";
    const turns = root.querySelectorAll(bodyTurnSel);
    const len = turns ? turns.length : 0;
    if (len === 0) return "";
    const first = turns[0];
    const last = turns[len - 1];
    const firstId = first.getAttribute?.("data-message-id") || first.getAttribute?.("data-response-id") || first.id || "";
    const lastId = last.getAttribute?.("data-message-id") || last.getAttribute?.("data-response-id") || last.id || "";
    if (firstId || lastId) {
      return `${len}:${firstId}:${lastId}:${last.childElementCount || 0}`;
    }
    const sampleLeafText = (el) => {
      let cur = el;
      let depth = 0;
      while (cur && cur.firstElementChild && depth < 5) {
        cur = cur.firstElementChild;
        depth += 1;
      }
      const raw = cur?.firstChild?.nodeValue || cur?.textContent || "";
      return String(raw).trim().slice(0, 48);
    };
    return `${len}:::${sampleLeafText(first)}:${sampleLeafText(last)}`;
  }

  let activeHydrationWatchCleanup = null;
  function scheduleHydrationTelemetry(targetCid, navId, preNavTurnSig = "") {
    if (!targetCid || !navId) return;
    if (activeHydrationWatchCleanup) {
      try { activeHydrationWatchCleanup(); } catch {}
      activeHydrationWatchCleanup = null;
    }
    const startedAt = Date.now();
    const reportIfHydrated = () => {
      if (extractConversationId(location.href) !== targetCid) return false;
      if (!hasRenderedTurnsInMain()) return false;
      if (preNavTurnSig && captureRenderedTurnsSignature() === preNavTurnSig) return false;
      const hydrationMs = Math.max(0, Date.now() - startedAt);
      void chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "smooth-hydration-metric",
        navId,
        id: targetCid,
        url: location.href,
        hydrationMs
      }).catch(() => {});
      return true;
    };
    if (reportIfHydrated()) return;

    const root = document.querySelector("main, [role='main'], chat-window") || document.body;
    if (!root) return;
    let obs = null;
    let timerId = null;
    const cleanup = () => {
      if (timerId !== null) clearTimeout(timerId);
      timerId = null;
      try { obs?.disconnect(); } catch {}
      if (activeHydrationWatchCleanup === cleanup) {
        activeHydrationWatchCleanup = null;
      }
    };
    obs = new MutationObserver(() => {
      if (extractConversationId(location.href) !== targetCid) {
        cleanup();
        return;
      }
      if (reportIfHydrated()) {
        cleanup();
      }
    });
    try {
      obs.observe(root, { childList: true, subtree: true });
    } catch {
      return;
    }
    timerId = trackTimeout(cleanup, 4500);
    activeHydrationWatchCleanup = cleanup;
  }

  const nonRepoOwners = new Set([
    "settings", "notifications", "marketplace", "explore", "orgs", "topics",
    "login", "signup", "issues", "pulls", "features", "pricing", "about",
    "contact", "enterprise", "sponsors", "collections", "events", "trending",
    "search", "codespaces", "copilot", "security", "apps", "new", "sessions",
    "users", "help", "admin", "dashboard", "projects", "groups", "-"
  ]);
  const ignoredLocalDirs = new Set([
    "artifacts", "tmp", "temp", "node_modules", "dist", "build", "bin", "lib",
    "usr", "var", "etc", "home", "users", "library", "cloudstorage", "local",
    "cache", "logs", "log", "out", "output", "intermediate", "public", "assets", "null", "undefined", "zero", "stdin", "stdout", "stderr"
  ]);
  const sshFlagsWithArg = new Set(["-b", "-c", "-D", "-E", "-e", "-F", "-I", "-i", "-J", "-L", "-l", "-m", "-O", "-o", "-p", "-Q", "-R", "-S", "-W", "-w"]);

  function cleanRepoSlug(owner, repo) {
    const o = String(owner || "").trim().replace(/[^A-Za-z0-9._-]/g, "");
    const r = String(repo || "").trim().replace(/\.git$/i, "").replace(/[),.;:`'"\]}]+$/g, "");
    if (!o || !r || o.length > 64 || r.length > 80) return null;
    if (nonRepoOwners.has(o.toLowerCase())) return null;
    if (!/^[A-Za-z0-9._-]+$/.test(r)) return null;
    return { owner: o, repo: r };
  }

  function extractResourcesFromTextAndLinks(anchors, textChunks) {
    const repoMap = new Map();
    const driveMap = new Map();
    const hostMap = new Map();

    function addRepo(provider, owner, repo, url) {
      if (provider === "local") {
        const clean = String(repo || "").trim().replace(/\.git$/i, "");
        if (!clean || clean.length < 2 || clean.length > 60) return;
        if (ignoredLocalDirs.has(clean.toLowerCase())) return;
        const lower = clean.toLowerCase();
        for (const existing of repoMap.values()) {
          if (existing.shortName.toLowerCase() === lower) return;
        }
        const key = `local:${lower}`;
        if (!repoMap.has(key)) {
          repoMap.set(key, { key, label: clean, shortName: clean, provider: "local", url: "" });
        }
        return;
      }
      const slug = cleanRepoSlug(owner, repo);
      if (!slug) return;
      const key = `${provider}:${slug.owner.toLowerCase()}/${slug.repo.toLowerCase()}`;
      const canonicalUrl = url || `https://${provider}.com/${slug.owner}/${slug.repo}`;
      repoMap.set(key, {
        key,
        label: `${slug.owner}/${slug.repo}`,
        shortName: slug.repo,
        provider,
        url: canonicalUrl
      });
      // Remove weaker local entry with same repo name
      repoMap.delete(`local:${slug.repo.toLowerCase()}`);
    }

    function addDrive(kind, idOrPath, label, url) {
      const key = `${kind}:${String(idOrPath || "").trim()}`;
      if (!idOrPath) return;
      const prev = driveMap.get(key);
      const cleanLabel = String(label || "").replace(/\s+/g, " ").trim().slice(0, 52);
      const isGeneric = !cleanLabel || /^https?:\/\//i.test(cleanLabel) || cleanLabel.length < 2;
      const fallbackByKind = {
        folder: `Drive フォルダ (${String(idOrPath).slice(0, 6)}…)`,
        file: `Drive ファイル (${String(idOrPath).slice(0, 6)}…)`,
        doc: `Google Docs (${String(idOrPath).slice(0, 6)}…)`,
        sheet: `Google Sheets (${String(idOrPath).slice(0, 6)}…)`,
        slide: `Google Slides (${String(idOrPath).slice(0, 6)}…)`,
        "local-drive": `Drive/${String(idOrPath).slice(0, 40)}`
      };
      const finalLabel = !isGeneric
        ? cleanLabel
        : (prev && !prev.generic ? prev.label : (fallbackByKind[kind] || String(idOrPath).slice(0, 40)));
      driveMap.set(key, {
        key,
        kind,
        label: finalLabel,
        url: url || prev?.url || "",
        generic: isGeneric && (!prev || prev.generic)
      });
    }

    function addHost(kind, host, detail) {
      const h = String(host || "").trim().replace(/^['"`]+|['"`,.;:)\]}]+$/g, "");
      if (!h || h.length < 2 || h.length > 64) return;
      if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|-.*)$/i.test(h)) return;
      const key = `${kind}:${h.toLowerCase()}`;
      if (!hostMap.has(key)) {
        hostMap.set(key, { key, kind, label: h, detail: String(detail || "").slice(0, 80) });
      }
    }

    function parseUrlCandidate(rawUrl, linkText = "") {
      if (typeof rawUrl !== "string" || !rawUrl.startsWith("http")) return;
      let u;
      try { u = new URL(rawUrl); } catch { return; }
      const host = u.hostname.toLowerCase();
      const parts = u.pathname.split("/").filter(Boolean);
      if (host === "github.com" && parts.length >= 2) {
        addRepo("github", parts[0], parts[1], `https://github.com/${parts[0]}/${parts[1].replace(/\.git$/i, "")}`);
        return;
      }
      if (host === "gitlab.com" && parts.length >= 2) {
        addRepo("gitlab", parts[0], parts[1], `https://gitlab.com/${parts[0]}/${parts[1].replace(/\.git$/i, "")}`);
        return;
      }
      if (host === "drive.google.com") {
        const folderMatch = u.pathname.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
        if (folderMatch) {
          addDrive("folder", folderMatch[1], linkText, `https://drive.google.com/drive/folders/${folderMatch[1]}`);
          return;
        }
        const fileMatch = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/);
        if (fileMatch) {
          addDrive("file", fileMatch[1], linkText, `https://drive.google.com/file/d/${fileMatch[1]}/view`);
          return;
        }
      }
      if (host === "docs.google.com") {
        const docMatch = u.pathname.match(/\/(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{10,})/);
        if (docMatch) {
          const kindMap = { document: "doc", spreadsheets: "sheet", presentation: "slide" };
          addDrive(kindMap[docMatch[1]], docMatch[2], linkText, `https://docs.google.com/${docMatch[1]}/d/${docMatch[2]}/edit`);
        }
      }
    }

    for (const a of anchors) {
      parseUrlCandidate(a.href, a.text);
    }

    for (const text of textChunks) {
      if (!text || typeof text !== "string") continue;
      // HTTP(S) URLs in text/code
      const urlRe = /https?:\/\/(?:github\.com|gitlab\.com|drive\.google\.com|docs\.google\.com)\/[^\s"'`<>)\]]+/gi;
      let m;
      while ((m = urlRe.exec(text)) !== null) {
        parseUrlCandidate(m[0].replace(/[.,;:]+$/, ""), "");
      }
      // git@github.com:owner/repo(.git) or git@gitlab.com:owner/repo(.git)
      const gitSshRe = /git@(github|gitlab)\.com:([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?=$|[\s"'`<>)\],;])/gi;
      while ((m = gitSshRe.exec(text)) !== null) {
        addRepo(m[1].toLowerCase(), m[2], m[3], `https://${m[1].toLowerCase()}.com/${m[2]}/${m[3]}`);
      }
      // Local repo paths: /repo/<name>, /working_dir/<id>/<name>, ~/dev/<name>
      const localRepoRe = /(?:\/(?:repo|repos|projects|workspace|dev)|\/working_dir\/[A-Za-z0-9._-]+)\/([A-Za-z0-9._-]{2,50})(?=$|[\/\s"'`<>)\],;])/g;
      while ((m = localRepoRe.exec(text)) !== null) {
        addRepo("local", "", m[1], "");
      }
      // Local Google Drive sync paths
      const localDriveRe = /(?:GoogleDrive-[^\/\s"'`]+|マイドライブ|My Drive)\/(?:(?:マイドライブ|My Drive)\/)?([^\s"'`|;&<>)\]]{2,80})/g;
      while ((m = localDriveRe.exec(text)) !== null) {
        const segs = m[1].replace(/[.,;:]+$/, "").split("/").filter(Boolean).slice(0, 3);
        if (segs.length > 0) {
          const norm = segs.join("/");
          addDrive("local-drive", norm.toLowerCase(), `Drive/${norm}`, "");
        }
      }
      // SSH commands
      const sshLineRe = /(?:^|[\s;&|(])ssh\s+([^\n;&|]+)/gm;
      while ((m = sshLineRe.exec(text)) !== null) {
        const tokens = m[1].trim().split(/\s+/);
        for (let i = 0; i < tokens.length; i++) {
          const tok = tokens[i];
          if (!tok) continue;
          if (sshFlagsWithArg.has(tok)) { i += 1; continue; }
          if (tok.startsWith("-")) continue;
          const target = tok.includes("@") ? tok.split("@").pop() : tok;
          if (/^[A-Za-z0-9._-]{2,64}$/.test(target) && !/^\d+$/.test(target)) {
            addHost("ssh", target, `ssh ${tok}`);
          }
          break;
        }
      }
      // ADB serial / connect
      const adbRe = /\badb\s+(?:-s\s+|connect\s+)([A-Za-z0-9._:-]{3,48})/g;
      while ((m = adbRe.exec(text)) !== null) {
        addHost("adb", m[1], `adb ${m[1]}`);
      }
    }

    return {
      repos: Array.from(repoMap.values()).slice(0, 8),
      drives: Array.from(driveMap.values()).map(({ generic, ...rest }) => rest).slice(0, 8),
      hosts: Array.from(hostMap.values()).slice(0, 6)
    };
  }

  const desktopIconNameRe = /(?:laptop|computer|desktop|devices|mac|terminal|pc|workstation|monitor|tv|dock)/i;
  const desktopNoiseTextRe = /^(?:追加で質問する|ask\s*gemini|tool|tools|ツール|画像|動画|canvas|deep\s*research|canvasを作成|学習|研究|search|検索|低|標準|高|neon|carbon|hydrogen|pro|flash|auto|turbo|review|閉じる|close|削除|remove)$/i;

  function extractCleanChipText(el) {
    const clone = el.cloneNode(true);
    for (const icon of clone.querySelectorAll("mat-icon, svg, [aria-hidden='true'], .mat-icon, .google-symbols, .material-symbols-outlined")) {
      icon.remove();
    }
    for (const closeBtn of clone.querySelectorAll("button[aria-label*='削除'], button[aria-label*='解除'], button[aria-label*='閉じる'], button[aria-label*='remove' i], button[aria-label*='close' i], button[aria-label*='disconnect' i], [matChipRemove]")) {
      closeBtn.remove();
    }
    return (clone.textContent || "").replace(/[×✕✖]/g, " ").replace(/\s+/g, " ").trim();
  }

  function detectMountedDesktopConnections() {
    const found = new Map();
    const inputRoot =
      document.querySelector("input-area-v2, [class*='input-area'], [class*='bottom-container'], rich-textarea")?.closest("form, fieldset, input-area-v2, [class*='input-area'], [class*='bottom-container'], .input-area-container") ||
      document.querySelector("input-area-v2") ||
      document.body;
    if (!inputRoot) return [];

    const candidates = inputRoot.querySelectorAll(
      "mat-chip-row, mat-chip, [role='option'], [class*='chip'], [class*='toolbox-drawer-item'], [class*='device'], button, span, div"
    );
    const seenEls = new Set();
    for (let i = 0; i < candidates.length && found.size < 4; i++) {
      const el = candidates[i];
      if (seenEls.has(el)) continue;
      if (el.closest("nav, bard-sidenav, side-navigation-content, [role='navigation']")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 42 || rect.width > 280 || rect.height < 18 || rect.height > 48) continue;

      // Must contain a desktop/laptop icon (mat-icon or inline svg)
      const icons = Array.from(el.querySelectorAll("mat-icon, .mat-icon, .google-symbols, .material-symbols-outlined, svg"));
      if (icons.length === 0) continue;

      let hasDesktopIcon = false;
      let hasCloseMark = false;
      for (const ic of icons) {
        const icText = (ic.textContent || "").trim();
        const fontIcon = (ic.getAttribute("fonticon") || ic.getAttribute("data-mat-icon-name") || ic.getAttribute("aria-label") || "").trim();
        const combined = `${icText} ${fontIcon}`;
        if (desktopIconNameRe.test(combined)) hasDesktopIcon = true;
        if (/^(?:close|cancel|clear)$/i.test(icText) || /^(?:close|cancel|clear)$/i.test(fontIcon)) hasCloseMark = true;
      }

      // Also check close button / × character
      if (!hasCloseMark) {
        const closeEl = el.querySelector("[matChipRemove], button[aria-label*='削除'], button[aria-label*='解除'], button[aria-label*='閉じる'], button[aria-label*='remove' i], button[aria-label*='close' i], button[aria-label*='disconnect' i]");
        if (closeEl || /[×✕✖]/.test(el.textContent || "")) hasCloseMark = true;
      }
      // If it has 2 SVGs (left device icon + right × icon) or a chip container with SVG + close button
      if (!hasDesktopIcon && hasCloseMark && icons.length >= 1) {
        const hasSvgOrIcon = icons.some((ic) => ic.tagName.toLowerCase() === "svg" || ic.tagName.toLowerCase() === "mat-icon");
        if (hasSvgOrIcon) {
          const ariaHint = (el.getAttribute("aria-label") || el.getAttribute("data-test-id") || el.className || "").toString();
          if (/device|desktop|local|computer|laptop|mount|host|machine|chip|toolbox/i.test(ariaHint) || icons.length >= 2) {
            hasDesktopIcon = true;
          }
        }
      }
      if (!hasDesktopIcon || !hasCloseMark) continue;

      // Avoid matching a big parent wrapper when a tighter child already matches
      const label = extractCleanChipText(el);
      if (!label || label.length < 2 || label.length > 48) continue;
      if (desktopNoiseTextRe.test(label)) continue;
      // Host/device names typically have no Japanese sentence punctuation
      if (/[。、！？]/.test(label)) continue;

      const key = `desktop:${label.toLowerCase()}`;
      if (!found.has(key)) {
        found.set(key, { key, label, connected: true });
        seenEls.add(el);
      }
    }
    return Array.from(found.values());
  }

  function scanAndReportConversationResources() {
    const url = currentUrl();
    const conversationId = extractConversationId(url);
    if (!url || !conversationId) return;

    const root = document.querySelector("main, [role='main'], chat-window") || document.body;
    if (!root) return;

    const anchors = [];
    const extraUrls = [];
    const seenExtraUrls = new Set();
    const linkEls = root.querySelectorAll("a[href]");
    for (let i = 0; i < linkEls.length && anchors.length < 350; i++) {
      const el = linkEls[i];
      if (el.closest("nav, bard-sidenav, side-navigation-content, [role='navigation']")) continue;
      const href = el.href || el.getAttribute("href") || "";
      if (!href.startsWith("http")) continue;
      const text = (el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
      if (/github\.com|gitlab\.com|drive\.google\.com|docs\.google\.com/i.test(href)) {
        anchors.push({ href, text });
      } else if (extraUrls.length < 12 && !/gemini\.google\.com|accounts\.google\.com|support\.google\.com/i.test(href)) {
        try {
          const u = new URL(href);
          const normKey = `url:${u.origin}${u.pathname}`.slice(0, 120).toLowerCase();
          if (!seenExtraUrls.has(normKey)) {
            seenExtraUrls.add(normKey);
            extraUrls.push({
              key: normKey,
              host: u.hostname,
              label: (text || `${u.hostname}${u.pathname}`).slice(0, 80),
              url: u.href.slice(0, 300)
            });
          }
        } catch {}
      }
    }

    const textChunks = [];
    const codeEls = root.querySelectorAll("pre, code, remy-confirmation-card-v2, remy-confirmation-card, user-query, model-response");
    const step = codeEls.length > 350 ? Math.ceil(codeEls.length / 350) : 1;
    for (let i = 0; i < codeEls.length && textChunks.length < 350; i += step) {
      const el = codeEls[i];
      if (el.closest("nav, bard-sidenav, side-navigation-content, [role='navigation']")) continue;
      const txt = (el.textContent || "").trim();
      if (txt.length >= 6 && txt.length <= 16_000) textChunks.push(txt);
    }

    const resources = extractResourcesFromTextAndLinks(anchors, textChunks);
    const desktops = detectMountedDesktopConnections();
    resources.desktops = desktops;
    resources.urls = extraUrls;
    const total = resources.repos.length + resources.drives.length + resources.hosts.length + desktops.length + extraUrls.length;
    const hadPrevious = lastResourceFingerprints.has(conversationId);
    if (total === 0 && !hadPrevious) return resources;

    const fp = JSON.stringify(resources);
    if (lastResourceFingerprints.get(conversationId) === fp) return resources;
    lastResourceFingerprints.set(conversationId, fp);
    if (lastResourceFingerprints.size > 60) {
      lastResourceFingerprints.delete(lastResourceFingerprints.keys().next().value);
    }

    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "conversation-links",
      url,
      conversationId,
      resources
    }).catch(() => {});
    return resources;
  }

  const MAX_BODY_CHARS = 16_000;
  const BODY_HEAD_CHARS = 6_000;
  const BODY_TAIL_CHARS = 10_000;
  const MAX_DEEP_TURN_CHARS = 40_000;
  const MAX_DEEP_TOTAL_CHARS = 400_000;
  const bodyExcludedAncestorSel = "nav, bard-sidenav, side-navigation-content, [role='navigation'], input-area-v2, [class*='input-area'], rich-textarea, form, .cdk-overlay-container";
  const bodyTurnSel = "user-query, .user-query-container, [data-test-id*='user-query'], model-response, .model-response-text, [data-turn-id], model-thoughts, [class*='thought-content'], remy-confirmation-card-v2, remy-confirmation-card";
  const userTurnMatchSel = "user-query, .user-query-container, [data-test-id*='user-query']";
  const thoughtTurnMatchSel = "model-thoughts, [class*='thought-content'], [data-test-id*='thought']";
  const toolTurnMatchSel = "remy-confirmation-card-v2, remy-confirmation-card";
  const canvasPanelSel = "immersive-panel, code-immersive-panel, [class*='immersive-panel'], [class*='canvas-panel'], [class*='deep-research-report']";
  const knownCodeLangSet = new Set([
    "js", "javascript", "ts", "typescript", "tsx", "jsx", "mjs", "cjs",
    "py", "python", "sql", "sqlite", "bash", "sh", "zsh", "shell", "powershell",
    "json", "jsonc", "yaml", "yml", "toml", "xml", "html", "css", "scss",
    "go", "rust", "rs", "java", "kotlin", "swift", "c", "cpp", "csharp", "cs",
    "php", "ruby", "rb", "dart", "markdown", "md", "dockerfile", "docker", "nginx", "graphql", "diff"
  ]);
  const lastDeepSnapshotFingerprints = new Map();

  function quickBodyHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${str.length}:${(h >>> 0).toString(16)}`;
  }

  function cleanElementTextForIndex(el) {
    const clone = el.cloneNode(true);
    for (const junk of clone.querySelectorAll("style, script, svg, mat-icon, .mat-icon, .google-symbols, .material-symbols-outlined, button[aria-label], [aria-hidden='true']")) {
      junk.remove();
    }
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function detectCodeLanguagesInElement(el) {
    const langs = new Set();
    for (const node of el.querySelectorAll("code[class*='language-'], pre[class*='language-'], [data-language], .code-block-decoration span, .code-block-header span")) {
      const cls = typeof node.className === "string" ? node.className : "";
      const m = cls.match(/language-([a-z0-9+#_-]{1,20})/i);
      if (m) {
        const l = m[1].toLowerCase();
        if (knownCodeLangSet.has(l)) langs.add(l);
      }
      const attrLang = (node.getAttribute("data-language") || "").trim().toLowerCase();
      if (attrLang && knownCodeLangSet.has(attrLang)) langs.add(attrLang);
      if (node.tagName === "SPAN") {
        const lbl = (node.textContent || "").trim().toLowerCase();
        if (lbl && knownCodeLangSet.has(lbl)) langs.add(lbl);
      }
    }
    return Array.from(langs).slice(0, 12);
  }

  function detectAttachmentsInElement(el) {
    const atts = new Set();
    const candidates = el.querySelectorAll(
      "[data-test-id*='file' i], [data-test-id*='attachment' i], [class*='file-preview' i], [class*='file-name' i], [class*='attachment' i], a[download], img[alt]"
    );
    for (const node of candidates) {
      if (atts.size >= 12) break;
      const raw = (
        node.getAttribute("title") ||
        node.getAttribute("download") ||
        node.getAttribute("alt") ||
        node.textContent ||
        ""
      ).replace(/\s+/g, " ").trim();
      if (!raw || raw.length < 2 || raw.length > 100) continue;
      if (/^(?:image|photo|avatar|profile|gemini|icon|thumbnail)$/i.test(raw)) continue;
      if (/\.[a-z0-9]{2,6}$/i.test(raw) || node.matches("[data-test-id*='file' i], [class*='file-name' i], a[download]")) {
        atts.add(raw);
      }
    }
    return Array.from(atts);
  }

  function inferTurnRole(el) {
    if (el.matches(userTurnMatchSel)) return "user";
    if (el.matches(thoughtTurnMatchSel)) return "thought";
    if (el.matches(toolTurnMatchSel)) return "tool";
    return "model";
  }

  function cleanExtractedConversationTitle(raw, maxLen = 160) {
    if (typeof raw !== "string") return "";
    let s = raw
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!s) return "";
    s = s
      .replace(/^(?:\(\d+\)|[•●])\s*/, "")
      .replace(/\s*[-–—|·:]\s*(?:Google\s+Gemini|Gemini)\s*$/i, "")
      .replace(/^(?:Google\s+Gemini|Gemini)\s*[-–—|·:]\s*/i, "")
      .trim();
    if (!s || s.length < 2) return "";
    const lower = s.toLowerCase();
    if (sidebarIgnoredTitles.has(lower)) return "";
    if (/^(?:google\s+gemini|gemini|untitled(?:\s+chat)?)$/i.test(s)) return "";
    if (/^会話\s+[A-Za-z0-9_-]{4,16}$/.test(s)) return "";
    return s.slice(0, maxLen);
  }

  function stripSidebarRowNoiseText(el) {
    if (!el) return "";
    const clone = el.cloneNode(true);
    for (const junk of clone.querySelectorAll(
      "mat-icon, .mat-icon, .material-icons, .material-symbols-outlined, .google-symbols, svg, button, [role='button'], [aria-hidden='true']"
    )) {
      junk.remove();
    }
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function extractCleanTextFromSidebarLink(link, row = null) {
    if (!link) return "";
    const titleSel = "[data-test-id='conversation-title'], .conversation-title, [class*='conversation-title' i], [class*='title'], [data-test-id*='title']";
    const titleNode = link.querySelector(titleSel) || (row && row !== link ? row.querySelector(titleSel) : null);
    const candidates = [
      titleNode ? stripSidebarRowNoiseText(titleNode) || titleNode.textContent || "" : "",
      link.getAttribute?.("aria-label") || "",
      stripSidebarRowNoiseText(link),
      row && row !== link ? stripSidebarRowNoiseText(row) : ""
    ];
    for (const cand of candidates) {
      const cleaned = cleanExtractedConversationTitle(cand, 160);
      if (cleaned) return cleaned;
    }
    return "";
  }

  function resolveCurrentConversationTitle(cid) {
    const link = findSidebarLinkById(cid);
    if (link) {
      const txt = extractCleanTextFromSidebarLink(link);
      if (txt) return txt;
    }
    const headerTitleNode = document.querySelector(
      "[data-test-id='conversation-title'], .conversation-title-container [class*='title'], top-bar-actions [class*='conversation-title']"
    );
    if (headerTitleNode) {
      const hdrTxt = cleanExtractedConversationTitle(headerTitleNode.textContent || "", 160);
      if (hdrTxt) return hdrTxt;
    }
    return cleanExtractedConversationTitle(String(document.title || ""), 160);
  }

  function extractStructuredConversation(root, cid) {
    if (!root) {
      return {
        turns: [],
        turnCount: 0,
        charCount: 0,
        codeLangs: [],
        attachments: [],
        hasCanvas: false,
        lastUserPreview: "",
        lastModelPreview: "",
        legacyBodyText: ""
      };
    }

    const turnEls = Array.from(root.querySelectorAll(bodyTurnSel));
    const topTurns = turnEls.filter((el) => {
      if (el.closest(bodyExcludedAncestorSel)) return false;
      const parentTurn = el.parentElement?.closest(bodyTurnSel);
      return !parentTurn || !root.contains(parentTurn);
    });

    const turns = [];
    const allLangs = new Set();
    const allAttachments = new Set();
    let hasCanvas = false;
    let totalChars = 0;

    if (topTurns.length > 0) {
      for (const el of topTurns) {
        if (totalChars >= MAX_DEEP_TOTAL_CHARS) break;
        const role = inferTurnRole(el);
        const rawText = cleanElementTextForIndex(el);
        if (rawText.length < 2) continue;
        const remaining = MAX_DEEP_TOTAL_CHARS - totalChars;
        const text = rawText.slice(0, Math.min(MAX_DEEP_TURN_CHARS, remaining));
        const codeLangs = detectCodeLanguagesInElement(el);
        const attachments = detectAttachmentsInElement(el);
        const turnCanvas = Boolean(el.querySelector("immersive-entry-chip, [data-test-id*='canvas' i], [class*='immersive-card' i], [class*='canvas-card' i]"));
        for (const l of codeLangs) allLangs.add(l);
        for (const a of attachments) allAttachments.add(a);
        if (turnCanvas) hasCanvas = true;

        turns.push({
          turnIndex: turns.length,
          role,
          text,
          codeLangs,
          attachments,
          hasCanvas: turnCanvas,
          contentHash: quickBodyHash(`${role}|${codeLangs.join(",")}|${text}`)
        });
        totalChars += text.length;
      }
    } else {
      const clone = root.cloneNode(true);
      for (const junk of clone.querySelectorAll(`${bodyExcludedAncestorSel}, style, script, svg, mat-icon, .mat-icon, .google-symbols, .material-symbols-outlined, [aria-hidden='true']`)) {
        junk.remove();
      }
      const fallbackTxt = (clone.textContent || "").replace(/\s+/g, " ").trim().slice(0, MAX_DEEP_TURN_CHARS);
      if (fallbackTxt.length >= 2) {
        const codeLangs = detectCodeLanguagesInElement(root);
        for (const l of codeLangs) allLangs.add(l);
        turns.push({
          turnIndex: 0,
          role: "model",
          text: fallbackTxt,
          codeLangs,
          attachments: [],
          hasCanvas: false,
          contentHash: quickBodyHash(`model|${fallbackTxt}`)
        });
        totalChars = fallbackTxt.length;
      }
    }

    // Also capture open Canvas / Deep Research immersive side panel if visible
    const canvasPanel = document.querySelector(canvasPanelSel);
    if (canvasPanel && !canvasPanel.closest(bodyExcludedAncestorSel)) {
      const canvasText = cleanElementTextForIndex(canvasPanel).slice(0, MAX_DEEP_TURN_CHARS);
      if (canvasText.length >= 16) {
        hasCanvas = true;
        const cLangs = detectCodeLanguagesInElement(canvasPanel);
        for (const l of cLangs) allLangs.add(l);
        turns.push({
          turnIndex: turns.length,
          role: "model",
          text: canvasText,
          codeLangs: cLangs,
          attachments: [],
          hasCanvas: true,
          contentHash: quickBodyHash(`canvas|${canvasText}`)
        });
        totalChars += canvasText.length;
      }
    }

    const userTurns = turns.filter((t) => t.role === "user");
    const modelTurns = turns.filter((t) => t.role === "model");
    const lastUserPreview = userTurns.length ? userTurns[userTurns.length - 1].text.slice(0, 220) : "";
    const lastModelPreview = modelTurns.length ? modelTurns[modelTurns.length - 1].text.slice(0, 220) : "";

    return {
      title: resolveCurrentConversationTitle(cid),
      turns,
      turnCount: turns.length,
      charCount: totalChars,
      codeLangs: Array.from(allLangs).slice(0, 16),
      attachments: Array.from(allAttachments).slice(0, 16),
      hasCanvas,
      lastUserPreview,
      lastModelPreview
    };
  }

  function getEarliestServerTimestampForConv(cid) {
    if (!cid || !msgTsStore || typeof msgTsStore !== "object") return 0;
    const rec = msgTsStore[cid];
    if (!rec || typeof rec !== "object") return 0;
    let minTs = 0;
    for (const bucket of [rec.byTurnId, rec.byTextKey]) {
      if (!bucket || typeof bucket !== "object") continue;
      for (const v of Object.values(bucket)) {
        if (Number.isFinite(v) && v > 0 && (minTs === 0 || v < minTs)) {
          minTs = v;
        }
      }
    }
    return minTs;
  }

  function scanAndReportConversationBody(force = false, preExtractedResources = null) {
    const url = currentUrl();
    const conversationId = extractConversationId(url);
    if (!url || !conversationId) return;

    const root = document.querySelector("main, [role='main'], chat-window") || document.body;
    if (!root) return;

    const structured = extractStructuredConversation(root, conversationId);
    if (structured.turnCount > 0 && activeConvEntryWatch.cid === conversationId) {
      activeConvEntryWatch.hadTurns = true;
    }
    if (structured.charCount < 4) return;

    const serverStartedAt = getEarliestServerTimestampForConv(conversationId);
    const deepFp = quickBodyHash(
      `${structured.title}|${structured.turnCount}|${structured.charCount}|${serverStartedAt}|${structured.codeLangs.join(",")}|${structured.attachments.join(",")}|${structured.hasCanvas ? 1 : 0}|${structured.turns.map((t) => t.contentHash).join(",")}`
    );

    if (force || lastDeepSnapshotFingerprints.get(conversationId) !== deepFp) {
      lastDeepSnapshotFingerprints.set(conversationId, deepFp);
      if (lastDeepSnapshotFingerprints.size > 60) {
        lastDeepSnapshotFingerprints.delete(lastDeepSnapshotFingerprints.keys().next().value);
      }

      return chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "conversation-deep-snapshot",
        url,
        conversationId,
        snapshot: {
          conversationId,
          url,
          title: structured.title,
          startedAt: serverStartedAt || 0,
          turns: structured.turns,
          turnCount: structured.turnCount,
          charCount: structured.charCount,
          codeLangs: structured.codeLangs,
          attachments: structured.attachments,
          hasCanvas: structured.hasCanvas,
          lastUserPreview: structured.lastUserPreview,
          lastModelPreview: structured.lastModelPreview,
          resources: preExtractedResources || null,
          updatedAt: Date.now()
        }
      }).then((res) => {
        if (!res?.ok && lastDeepSnapshotFingerprints.get(conversationId) === deepFp) {
          lastDeepSnapshotFingerprints.delete(conversationId);
        }
      }).catch(() => {
        if (lastDeepSnapshotFingerprints.get(conversationId) === deepFp) {
          lastDeepSnapshotFingerprints.delete(conversationId);
        }
      });
    }
  }

  let lastSidebarCatalogFp = "";
  let sidebarObserver = null;
  let sidebarBootObserver = null;
  let observedSidebarRoot = null;
  let conversationContentObserver = null;
  let observedMainRoot = null;
  let sidebarScanDebounceTimer = undefined;
  const knownSidebarCache = new Map();
  const sidebarIgnoredTitles = new Set([
    "gemini",
    "google gemini",
    "新しいチャット",
    "new chat",
    "チャットを新規作成",
    "無題のチャット",
    "無題の会話",
    "untitled",
    "マイアクティビティ",
    "設定",
    "ヘルプ"
  ]);
  const dedicatedSidebarRootSelector = "bard-sidenav, side-navigation-content, side-navigation-v2, conversations-list";
  const fallbackSidebarRootSelector = "nav, [role='navigation']";
  const sidebarNavSelector = `${dedicatedSidebarRootSelector}, ${fallbackSidebarRootSelector}`;

  let cachedSidebarNavRoot = null;
  function resolveSidebarNavRoot() {
    if (cachedSidebarNavRoot && cachedSidebarNavRoot.isConnected) {
      return cachedSidebarNavRoot;
    }
    const convHintSel = "a[href*='/app/'], [data-test-id='conversation'], .conversations-container, .conversation-items-container";
    const dedicated = Array.from(document.querySelectorAll(dedicatedSidebarRootSelector));
    for (const el of dedicated) {
      if (el.querySelector(convHintSel)) {
        cachedSidebarNavRoot = el;
        return el;
      }
    }
    if (dedicated.length > 0) {
      cachedSidebarNavRoot = dedicated[0];
      return dedicated[0];
    }
    const fallbacks = Array.from(document.querySelectorAll(fallbackSidebarRootSelector));
    for (const el of fallbacks) {
      if (el.querySelector(convHintSel)) {
        cachedSidebarNavRoot = el;
        return el;
      }
    }
    cachedSidebarNavRoot = fallbacks[0] || null;
    return cachedSidebarNavRoot;
  }

  function extractConversationIdFromSidebarNode(node) {
    if (!(node instanceof Element)) return { id: "", absUrl: "" };
    const href = node.getAttribute("href") || ("href" in node ? node.href : "") || "";
    if (href) {
      try {
        const absUrl = new URL(href, location.origin).href;
        const id = extractConversationId(absUrl);
        if (id) return { id, absUrl };
      } catch {}
    }
    const acctPrefix = location.pathname.match(/^(\/u\/\d+)\//)?.[1] || "";
    const rawAttrId = (
      node.getAttribute("data-conversation-id") ||
      node.getAttribute("data-conv-id") ||
      ""
    ).trim();
    const attrId = rawAttrId.replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
    if (/^[0-9a-f]{12,32}$/i.test(attrId)) {
      const id = attrId.toLowerCase();
      return { id, absUrl: new URL(`${acctPrefix}/app/${id}`, location.origin).href };
    }
    if (/^[A-Za-z0-9_-]{4,128}$/.test(attrId)) {
      return { id: attrId, absUrl: new URL(`${acctPrefix}/app/${attrId}`, location.origin).href };
    }
    const jslog = node.getAttribute("jslog") || "";
    const m = jslog.match(/(?:^|[^A-Za-z0-9_])c_([0-9a-f]{12,32})(?:$|[^A-Za-z0-9_])/i);
    if (m) {
      const id = m[1].toLowerCase();
      return { id, absUrl: new URL(`${acctPrefix}/app/${id}`, location.origin).href };
    }
    return { id: "", absUrl: "" };
  }

  function getSidebarRowContainer(a, knownCid = "") {
    if (!a) return a;
    const cid = knownCid || extractConversationIdFromSidebarNode(a).id || extractConversationId(a.href || a.getAttribute("href") || "");
    if (!cid) {
      return a.parentElement || a;
    }
    const navRoot = a.closest(sidebarNavSelector) || document.body;
    let best = a;
    let cur = a.parentElement;
    for (let depth = 0; depth < 5 && cur && cur !== navRoot && cur !== document.body; depth++) {
      const nodes = cur.querySelectorAll(sidebarConvItemSelector);
      const ids = new Set();
      for (const node of nodes) {
        const id = extractConversationIdFromSidebarNode(node).id;
        if (id) ids.add(id);
        if (ids.size > 1) break;
      }
      if (ids.size === 1 && ids.has(cid)) {
        best = cur;
        cur = cur.parentElement;
      } else {
        break;
      }
    }
    return best;
  }

  // v4.18.0: Official Sidebar Archive Hiding (non-destructive CSS-only hiding)
  const ARCHIVED_STYLE_ID = "gemini-gravity-archived-style";
  const ARCHIVED_ID_STYLE_ID = "gemini-gravity-archived-id-rules";
  const ARCHIVED_ROW_ATTR = "data-gemini-gravity-archived";
  const ARCHIVED_ROW_ID_ATTR = "data-gemini-gravity-archived-id";
  const ARCHIVED_FORBIDDEN_CONTAINER_SEL = "nav, ul, ol, [role='navigation'], [role='list'], bard-sidenav, side-navigation-content, side-navigation-v2, conversations-list, .conversations-container, .conversation-items-container";
  const SAFE_ARCHIVE_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
  const archivedConvIds = new Set();
  let archivedIdsLoaded = false;
  let archiveIdsLoadPromise = null;
  let pendingScanAfterArchiveLoad = false;

  function normalizeArchiveConvId(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed) return "";
    const extracted = extractConversationId(trimmed) || trimmed;
    const stripped = extracted.replace(/^c_(?=[0-9a-f]{12,32}$)/i, "");
    return /^[0-9a-f]{12,32}$/i.test(stripped) ? stripped.toLowerCase() : stripped;
  }

  function ensureOfficialSidebarArchiveStyle() {
    if (typeof document === "undefined" || !document.getElementById) return;
    if (document.getElementById(ARCHIVED_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = ARCHIVED_STYLE_ID;
    style.textContent = `[${ARCHIVED_ROW_ATTR}="true"] { display: none !important; }`;
    (document.head || document.documentElement)?.appendChild(style);
  }

  function updateArchivedIdDynamicStyle() {
    if (typeof document === "undefined" || !document.getElementById) return;
    let style = document.getElementById(ARCHIVED_ID_STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = ARCHIVED_ID_STYLE_ID;
      (document.head || document.documentElement)?.appendChild(style);
    }
    const selectors = [];
    for (const rawId of archivedConvIds) {
      const id = normalizeArchiveConvId(rawId);
      if (!SAFE_ARCHIVE_ID_RE.test(id)) continue;
      selectors.push(
        `a[href$="/app/${id}"]`,
        `a[href*="/app/${id}?"]`,
        `a[href*="/app/${id}/"]`,
        `a[href*="/app/${id}#"]`,
        `a[href$="/gem/${id}"]`,
        `a[href*="/gem/${id}?"]`,
        `a[href*="/gem/${id}/"]`,
        `a[href*="/gem/${id}#"]`,
        `[data-conversation-id="${id}"]`,
        `[data-conversation-id="c_${id}"]`,
        `[data-conv-id="${id}"]`,
        `[data-conv-id="c_${id}"]`
      );
    }
    style.textContent = selectors.length > 0
      ? `${selectors.join(",\n")} { display: none !important; }`
      : "";
  }

  function getHideableSidebarRowContainer(a, id) {
    const candidate = getSidebarRowContainer(a, id) || a;
    if (!candidate || candidate === document.body || candidate === document.documentElement) return a;
    try {
      if (candidate.matches?.(ARCHIVED_FORBIDDEN_CONTAINER_SEL)) return a;
    } catch {}
    return candidate;
  }

  function applyOfficialSidebarArchiveVisibility() {
    ensureOfficialSidebarArchiveStyle();
    if (!archivedIdsLoaded) return;
    const navRoot = resolveSidebarNavRoot();
    if (!navRoot) return;

    const currentlyHidden = navRoot.querySelectorAll(`[${ARCHIVED_ROW_ATTR}="true"]`);
    for (const el of currentlyHidden) {
      const hiddenId = normalizeArchiveConvId(el.getAttribute(ARCHIVED_ROW_ID_ATTR) || "");
      if (!hiddenId || !archivedConvIds.has(hiddenId)) {
        el.removeAttribute(ARCHIVED_ROW_ATTR);
        el.removeAttribute(ARCHIVED_ROW_ID_ATTR);
      }
    }

    const items = navRoot.querySelectorAll(sidebarConvItemSelector);
    for (const node of items) {
      const rawId = extractConversationIdFromSidebarNode(node).id;
      const id = normalizeArchiveConvId(rawId);
      if (!id) continue;
      const row = getHideableSidebarRowContainer(node, rawId);
      if (archivedConvIds.has(id)) {
        if (row.getAttribute(ARCHIVED_ROW_ATTR) !== "true") {
          row.setAttribute(ARCHIVED_ROW_ATTR, "true");
        }
        if (row.getAttribute(ARCHIVED_ROW_ID_ATTR) !== id) {
          row.setAttribute(ARCHIVED_ROW_ID_ATTR, id);
        }
      } else {
        if (row.hasAttribute(ARCHIVED_ROW_ATTR)) {
          row.removeAttribute(ARCHIVED_ROW_ATTR);
          row.removeAttribute(ARCHIVED_ROW_ID_ATTR);
        }
        if (node !== row && node.hasAttribute(ARCHIVED_ROW_ATTR)) {
          node.removeAttribute(ARCHIVED_ROW_ATTR);
          node.removeAttribute(ARCHIVED_ROW_ID_ATTR);
        }
      }
    }
  }

  function rebuildArchivedConvIds(taxonomyMap, catalogMap) {
    archivedConvIds.clear();
    const tax = taxonomyMap && typeof taxonomyMap === "object" ? taxonomyMap : {};
    const cat = catalogMap && typeof catalogMap === "object" ? catalogMap : {};
    const seenTaxIds = new Set();
    for (const [id, entry] of Object.entries(tax)) {
      const norm = normalizeArchiveConvId(id);
      if (!norm) continue;
      seenTaxIds.add(norm);
      if (entry && entry.archived === true) archivedConvIds.add(norm);
    }
    for (const [id, entry] of Object.entries(cat)) {
      const norm = normalizeArchiveConvId(id);
      if (!norm || seenTaxIds.has(norm)) continue;
      if (entry && entry.archived === true) archivedConvIds.add(norm);
    }
    archivedIdsLoaded = true;
    updateArchivedIdDynamicStyle();
    applyOfficialSidebarArchiveVisibility();
  }

  async function loadArchivedConvIdsFromStorage() {
    const task = (async () => {
      try {
        const data = await chrome.storage.local.get(["geminiTaskTaxonomy", "geminiSidebarCatalog"]);
        rebuildArchivedConvIds(data?.geminiTaskTaxonomy, data?.geminiSidebarCatalog);
      } catch {}
    })();
    archiveIdsLoadPromise = task;
    try {
      await task;
    } finally {
      if (archiveIdsLoadPromise === task) archiveIdsLoadPromise = null;
      if (archivedIdsLoaded && pendingScanAfterArchiveLoad) {
        pendingScanAfterArchiveLoad = false;
        try { scanAndReportSidebarConversations(); } catch {}
      }
    }
  }

  function onStorageChangedForArchive(changes, areaName) {
    if (areaName !== "local") return;
    if ("geminiTaskTaxonomy" in changes || "geminiSidebarCatalog" in changes) {
      void loadArchivedConvIdsFromStorage();
    }
  }

  function detectSidebarNativePin(a, row) {
    const scope = row || a;
    if (!scope) return false;
    const scopeCls = typeof scope.className === "string" ? scope.className.toLowerCase() : "";
    const linkCls = typeof a?.className === "string" ? a.className.toLowerCase() : "";
    if (/(?:^|\s|-)pinned(?:\s|$|-)/.test(scopeCls) || /(?:^|\s|-)pinned(?:\s|$|-)/.test(linkCls)) {
      return true;
    }
    const icons = scope.querySelectorAll(
      "mat-icon, .google-symbols, .material-symbols-outlined, [fonticon], [data-mat-icon-name], [svgicon], [class*='pin' i], [data-test-id*='pin' i]"
    );
    for (const el of icons) {
      if (el.closest("[role='menu'], [role='menuitem']")) continue;
      const fontIcon = (
        el.getAttribute("fonticon") ||
        el.getAttribute("data-mat-icon-name") ||
        el.getAttribute("svgicon") ||
        el.textContent ||
        ""
      ).trim().toLowerCase();
      if (/^(?:keep|keep_public|keep_filled|push_pin|pin)$/.test(fontIcon)) return true;
      const testId = (el.getAttribute("data-test-id") || "").toLowerCase();
      if (testId && testId.includes("pin") && !testId.includes("unpin") && !testId.includes("spinner")) {
        return true;
      }
      const cls = typeof el.className === "string" ? el.className.toLowerCase() : "";
      if ((cls.includes("pinned") || cls.includes("pin-icon") || cls.includes("pin-indicator")) && !cls.includes("spinner")) {
        return true;
      }
    }
    const labeled = scope.querySelectorAll("[aria-label], [title]");
    for (const el of labeled) {
      if (el.closest("[role='menu'], [role='menuitem']")) continue;
      const label = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("title") || ""}`.toLowerCase();
      if (/(?:pinned|ピン留め済み|ピン留め中|固定済み|固定された)/.test(label)) return true;
    }
    return false;
  }

  function isElementHiddenForSidebarStatus(el, stopAt = null) {
    let cur = el;
    while (cur && cur !== stopAt) {
      if (cur.matches?.("[hidden], [aria-hidden='true']")) return true;
      const inlineStyle = cur.getAttribute?.("style") || "";
      if (inlineStyle && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:;|$)/i.test(inlineStyle)) {
        return true;
      }
      if (typeof getComputedStyle === "function") {
        try {
          const cs = getComputedStyle(cur);
          if (cs && (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse")) {
            return true;
          }
        } catch {}
      }
      cur = cur.parentElement || null;
    }
    return false;
  }

  function detectSidebarNativeStatus(a, row) {
    const scope = row || a;
    if (!scope) return "";
    let hasRunningIcon = false;
    // 1. 赤旗・要確認（attention）を running より最優先で判定する（非表示アイコンは除外）
    const icons = scope.querySelectorAll(
      "mat-icon, .google-symbols, .material-symbols-outlined, [fonticon], [data-mat-icon-name], [svgicon], [class*='flag' i], [class*='attention' i], [class*='alert' i], [data-test-id*='flag' i]"
    );
    for (const el of icons) {
      if (el.closest?.("[role='menu'], [role='menuitem']")) continue;
      if (isElementHiddenForSidebarStatus(el, scope.parentElement || null)) continue;
      const fontIcon = (
        el.getAttribute("fonticon") ||
        el.getAttribute("data-mat-icon-name") ||
        el.getAttribute("svgicon") ||
        el.textContent ||
        ""
      ).trim().toLowerCase();
      if (/^(?:flag|outlined_flag|assistant_photo|priority_high|error|error_outline|warning|warning_amber|notifications_active|notification_important|pan_tool|front_hand|gpp_maybe|pending|pause_circle|help_outline)$/.test(fontIcon)) {
        return "attention";
      }
      if (/^(?:progress_activity|sync|autorenew)$/.test(fontIcon)) {
        hasRunningIcon = true;
      }
      const cls = typeof el.className === "string" ? el.className.toLowerCase() : "";
      if (cls.includes("flag") || cls.includes("attention") || cls.includes("alert-icon")) {
        return "attention";
      }
    }
    const attentionLabeled = scope.querySelectorAll(
      "[aria-label*='確認待ち'], [aria-label*='承認待ち'], [aria-label*='要確認'], [aria-label*='許可が必要'], [aria-label*='入力待ち'], [aria-label*='action required' i], [aria-label*='waiting for confirmation' i], [aria-label*='needs approval' i]"
    );
    for (const el of attentionLabeled) {
      if (el.closest?.("[role='menu'], [role='menuitem']")) continue;
      if (!isElementHiddenForSidebarStatus(el, scope.parentElement || null)) {
        return "attention";
      }
    }
    // 2. 非表示スピナーを除外して running を判定する
    if (hasRunningIcon) return "running";
    const spinners = scope.querySelectorAll(
      "mat-progress-spinner, [role='progressbar'], [aria-busy='true'], [class*='spinner' i], [class*='loading-indicator' i]"
    );
    for (const el of spinners) {
      if (el.closest?.("[role='menu'], [role='menuitem']")) continue;
      if (!isElementHiddenForSidebarStatus(el, scope.parentElement || null)) {
        return "running";
      }
    }
    // 3. 未読
    const unreads = scope.querySelectorAll(
      "[class*='unread' i], [data-test-id*='unread' i], [aria-label*='unread' i], [aria-label*='未読']"
    );
    for (const el of unreads) {
      if (el.closest?.("[role='menu'], [role='menuitem']")) continue;
      if (!isElementHiddenForSidebarStatus(el, scope.parentElement || null)) {
        return "unread";
      }
    }
    return "";
  }

  function extractSidebarConversations() {
    const navRoot = resolveSidebarNavRoot();
    if (!navRoot) return [];
    const currentCid = extractConversationId(location.href);
    const candidates = navRoot.querySelectorAll(sidebarConvItemSelector);
    const items = [];
    const seen = new Set();
    for (const node of candidates) {
      if (!(node instanceof Element)) continue;
      if (node.tagName !== "A" && node.querySelector(sidebarConvLinkSelector)) continue;
      if (node.closest("[role='menu'], [data-test-id*='notebook' i], [class*='notebook-list' i], [class*='notebooks-section' i]")) continue;
      const { id, absUrl } = extractConversationIdFromSidebarNode(node);
      if (!id || !absUrl || seen.has(id)) continue;
      if (node.tagName === "A" || !sidebarLinkElementCache.has(id)) {
        sidebarLinkElementCache.set(id, node);
      }
      if (items.length >= 500) {
        seen.add(id);
        continue;
      }
      const row = getSidebarRowContainer(node, id);
      const rawTitle = extractCleanTextFromSidebarLink(node, row);
      if (!rawTitle) continue;
      seen.add(id);
      const nativePinned = detectSidebarNativePin(node, row) || Boolean(row?.closest?.("[data-test-id*='pinned' i], [class*='pinned-conversations' i]"));
      const nativeStatus = detectSidebarNativeStatus(node, row);
      const aCls = typeof node.className === "string" ? node.className.toLowerCase() : "";
      const rowCls = typeof row?.className === "string" ? row.className.toLowerCase() : "";
      const isActiveDom =
        node.getAttribute("aria-current") === "page" ||
        node.getAttribute("aria-selected") === "true" ||
        row?.getAttribute?.("aria-selected") === "true" ||
        /\bselected\b|\bactive\b/.test(aCls) ||
        /\bselected\b|\bactive\b/.test(rowCls) ||
        (Boolean(currentCid) && id === currentCid);
      if (items.length < 500) {
        items.push({
          id,
          url: absUrl,
          title: rawTitle.slice(0, 140),
          sidebarIndex: items.length,
          nativePinned,
          nativeStatus,
          isActiveDom
        });
      }
    }
    return items;
  }

  function findSidebarScrollContainer(navRoot) {
    if (!navRoot) return null;
    const candidates = [
      navRoot.querySelector(".conversations-container, .conversation-items-container, [class*='overflow'], [class*='scroll']"),
      navRoot
    ].filter(Boolean);
    for (const el of candidates) {
      if (el.scrollHeight > el.clientHeight + 16) return el;
    }
    return navRoot;
  }

  function scheduleSidebarCatalogScan(delayMs = 120) {
    if (sidebarScanDebounceTimer !== undefined) return;
    sidebarScanDebounceTimer = setTimeout(() => {
      sidebarScanDebounceTimer = undefined;
      try { scanAndReportSidebarConversations(); } catch {}
    try { scanNotebookContextInPage(); } catch {}
    }, delayMs);
  }

  function ensureSidebarObserver() {
    if (observedSidebarRoot && !observedSidebarRoot.isConnected) {
      cachedSidebarNavRoot = null;
      observedSidebarRoot = null;
    }
    const navRoot = resolveSidebarNavRoot();
    if (!navRoot) {
      if (!sidebarBootObserver && document.documentElement) {
        sidebarBootObserver = new MutationObserver(() => {
          if (resolveSidebarNavRoot()) {
            try { sidebarBootObserver.disconnect(); } catch {}
            sidebarBootObserver = null;
            ensureSidebarObserver();
            scheduleSidebarCatalogScan(100);
          }
        });
        try {
          sidebarBootObserver.observe(document.documentElement, { childList: true, subtree: true });
        } catch {}
      }
      return;
    }
    if (navRoot === observedSidebarRoot && observedSidebarRoot.isConnected) return;
    if (sidebarObserver) {
      try { sidebarObserver.disconnect(); } catch {}
    }
    observedSidebarRoot = navRoot;
    if (archivedIdsLoaded) applyOfficialSidebarArchiveVisibility();
    sidebarObserver = new MutationObserver(() => {
      if (observedSidebarRoot && !observedSidebarRoot.isConnected) {
        cachedSidebarNavRoot = null;
        observedSidebarRoot = null;
        ensureSidebarObserver();
      }
      if (archivedIdsLoaded) applyOfficialSidebarArchiveVisibility();
      scheduleSidebarCatalogScan(350);
    });
    try {
      sidebarObserver.observe(navRoot, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["class", "aria-label", "aria-current", "aria-selected", "aria-busy", "fonticon", "data-test-id", "title", "href"]
      });
    } catch {}
  }

  function ensureConversationContentObserver() {
    const mainRoot = document.querySelector("main, [role='main'], chat-window");
    if (!mainRoot || (mainRoot === observedMainRoot && observedMainRoot.isConnected)) return;
    if (conversationContentObserver) {
      try { conversationContentObserver.disconnect(); } catch {}
    }
    observedMainRoot = mainRoot;
    conversationContentObserver = new MutationObserver(() => {
      if (Date.now() < inFlightSpaNavUntil) return;
      if (location.href !== lastObservedHref) {
        onUrlChanged();
        return;
      }
      scheduleResourceScan(650);
    });
    try {
      conversationContentObserver.observe(mainRoot, {
        childList: true,
        subtree: true,
        characterData: true
      });
    } catch {}
  }

  function scanAndReportSidebarConversations(force = false) {
    ensureSidebarObserver();
    if (!archivedIdsLoaded) {
      pendingScanAfterArchiveLoad = true;
      if (!archiveIdsLoadPromise) void loadArchivedConvIdsFromStorage();
      return Promise.resolve(null);
    }
    applyOfficialSidebarArchiveVisibility();
    const navRoot = resolveSidebarNavRoot();
    const items = extractSidebarConversations();
    if (items.length === 0) return Promise.resolve(null);

    const scrollEl = findSidebarScrollContainer(navRoot);
    const isScrolledDown = Boolean(scrollEl && scrollEl.scrollTop > 40);
    const partialScan = isScrolledDown;

    const liveIdSet = new Set(items.map((x) => x.id));
    for (const liveId of liveIdSet) {
      reportedDeletedConvIds.delete(liveId);
    }
    // Maintain cumulative session cache so scrolling down preserves top items while discovering older ones
    if (!isScrolledDown) {
      knownSidebarCache.clear();
    } else {
      for (const delId of reportedDeletedConvIds) {
        knownSidebarCache.delete(delId);
      }
    }
    if (!isScrolledDown) {
      for (const item of items) {
        knownSidebarCache.set(item.id, item);
      }
    } else {
      // Keep items seen above the current scroll window, then append live visible items in fresh DOM order
      const nextCache = new Map();
      for (const [cid, prevItem] of knownSidebarCache.entries()) {
        if (!liveIdSet.has(cid)) {
          nextCache.set(cid, prevItem);
        }
      }
      for (const item of items) {
        nextCache.set(item.id, item);
      }
      knownSidebarCache.clear();
      for (const [cid, val] of nextCache.entries()) {
        knownSidebarCache.set(cid, val);
      }
    }
    const mergedItems = (isScrolledDown
      ? Array.from(knownSidebarCache.values()).map((x, idx) => ({ ...x, sidebarIndex: idx }))
      : items
    ).map((x) => ({ ...x, inLiveDom: liveIdSet.has(x.id) }));

    const fp = `${partialScan ? "P" : "F"}|` + mergedItems
      .map((x) => `${x.sidebarIndex}:${x.id}:${x.nativePinned ? 1 : 0}:${x.nativeStatus}:${x.isActiveDom ? 1 : 0}:${x.title}`)
      .join("|");
    if (!force && fp === lastSidebarCatalogFp) return Promise.resolve(null);
    lastSidebarCatalogFp = fp;
    return chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "sidebar-conversations",
      url: location.href,
      partialScan,
      fromActivePage: document.visibilityState === "visible",
      observedAt: Date.now(),
      items: mergedItems
    }).then((res) => {
      if (!res?.ok && lastSidebarCatalogFp === fp) {
        lastSidebarCatalogFp = "";
      }
    }).catch(() => {
      if (lastSidebarCatalogFp === fp) {
        lastSidebarCatalogFp = "";
      }
    });
  }

  async function crawlFullOfficialSidebar() {
    ensureSidebarObserver();
    let openedTemporarily = false;
    let toggleBtn = null;
    let navRoot = resolveSidebarNavRoot();
    if (!navRoot || !isElementVisibleForOverlay(navRoot)) {
      toggleBtn = findSidebarMenuToggleButton();
      if (toggleBtn) {
        triggerRealisticApprovalClick(toggleBtn);
        openedTemporarily = true;
        await sleepMs(260);
        navRoot = resolveSidebarNavRoot();
      }
    }
    if (!navRoot) return { ok: false, reason: "sidebar-not-found", items: [] };

    const scrollEl = findSidebarScrollContainer(navRoot);
    const originalScrollTop = scrollEl ? scrollEl.scrollTop : 0;
    const collected = new Map();

    const harvest = () => {
      for (const item of extractSidebarConversations()) {
        collected.set(item.id, item);
      }
    };

    let reachedEnd = false;
    try {
      harvest();
      let stagnantRounds = 0;
      for (let step = 0; step < 12; step++) {
        const beforeCount = collected.size;
        // Click "Show more" / "さらに表示" inside sidebar if present
        const moreBtn = Array.from(navRoot.querySelectorAll("button, [role='button']")).find((b) => {
          const txt = (b.textContent || b.getAttribute("aria-label") || "").trim();
          return /^(?:さらに表示|もっと見る|show\s+more|load\s+more)$/i.test(txt) && isElementVisibleForOverlay(b);
        });
        if (moreBtn) {
          try { moreBtn.click(); } catch {}
          await sleepMs(380);
        } else if (scrollEl) {
          const prevTop = scrollEl.scrollTop;
          scrollEl.scrollTop = Math.min(scrollEl.scrollHeight, prevTop + Math.max(480, scrollEl.clientHeight * 0.9));
          await sleepMs(360);
          if (scrollEl.scrollTop === prevTop) stagnantRounds += 1;
        } else {
          break;
        }
        harvest();
        if (collected.size === beforeCount) {
          stagnantRounds += 1;
          if (stagnantRounds >= 2) break;
        } else {
          stagnantRounds = 0;
        }
      }
    } finally {
      try {
        const remainingMoreBtn = Array.from(navRoot.querySelectorAll("button, [role='button']")).some((b) => {
          const txt = (b.textContent || b.getAttribute("aria-label") || "").trim();
          return /^(?:さらに表示|もっと見る|show\s+more|load\s+more)$/i.test(txt) && isElementVisibleForOverlay(b);
        });
        reachedEnd = !remainingMoreBtn && (
          !scrollEl ||
          scrollEl.scrollHeight <= scrollEl.clientHeight + 28 ||
          scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 28
        );
      } catch {}
      if (scrollEl) {
        try { scrollEl.scrollTop = originalScrollTop; } catch {}
      }
      if (openedTemporarily && toggleBtn) {
        await sleepMs(100);
        try { triggerRealisticApprovalClick(toggleBtn); } catch {}
      }
    }

    const items = Array.from(collected.values()).map((item, idx) => ({ ...item, sidebarIndex: idx, inLiveDom: true }));
    if (items.length > 0) {
      lastSidebarCatalogFp = "";
      await chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "sidebar-conversations",
        url: location.href,
        partialScan: false,
        exhaustiveScan: reachedEnd,
        observedAt: Date.now(),
        items
      }).catch(() => {});
    }
    return { ok: true, count: items.length, exhaustiveScan: reachedEnd, items };
  }


  // =========================================================================
  // v4.7.0: Per-Message Timestamp Display (Server hNvQHb + Live First-Seen)
  // =========================================================================
  const MSG_TS_STORAGE_KEY = "geminiGravityMsgTimestampsV1";
  const MSG_TS_MAX_CONVS = 200;
  const MSG_TS_STYLE_ID = "gemini-gravity-msg-ts-style";
  let msgTsStore = {};
  let msgTsStoreLoaded = false;
  let msgTsPersistTimer;
  let msgTsRenderTimer;
  let msgTsHydratedConvId = "";
  let msgTsHydratedAt = 0;
  let msgTsHydratedDomCount = 0;

  function ensureMessageTimestampStyles() {
    if (document.getElementById(MSG_TS_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = MSG_TS_STYLE_ID;
    style.textContent = `
      .gg-msg-ts {
        display: block;
        font-size: 11px;
        line-height: 1.4;
        font-variant-numeric: tabular-nums;
        color: var(--gm-sys-color-on-surface-variant, rgba(128, 134, 139, 0.9));
        opacity: 0.72;
        margin-top: 4px;
        user-select: none;
        pointer-events: auto;
        letter-spacing: 0.01em;
      }
      .gg-msg-ts.is-user {
        text-align: right;
        padding-right: 6px;
      }
      .gg-msg-ts.is-model {
        text-align: left;
        padding-left: 2px;
        margin-top: 6px;
      }
    `;
    (document.head || document.documentElement)?.appendChild(style);
  }

  function normalizeTsTextKey(role, text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (clean.length < 2) return "";
    return `${role}:${quickBodyHash(clean)}`;
  }

  function formatMessageTimestampDisplay(tsMs) {
    if (!Number.isFinite(tsMs) || tsMs <= 0) return { label: "", full: "" };
    const d = new Date(tsMs);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const full = `${y}/${pad(m)}/${pad(day)} ${hhmm}:${pad(d.getSeconds())}`;
    const sameYear = y === now.getFullYear();
    const sameDay = sameYear && m === (now.getMonth() + 1) && day === now.getDate();
    const label = sameDay ? hhmm : (sameYear ? `${m}/${day} ${hhmm}` : `${y}/${m}/${day} ${hhmm}`);
    return { label, full };
  }

  function loadMessageTimestampStore() {
    if (msgTsStoreLoaded) return Promise.resolve();
    msgTsStoreLoaded = true;
    try {
      return chrome.storage.local.get(MSG_TS_STORAGE_KEY).then((res) => {
        const raw = res?.[MSG_TS_STORAGE_KEY];
        if (raw && typeof raw === "object") {
          msgTsStore = raw;
        }
        scheduleRenderMessageTimestamps(120);
      }).catch(() => {});
    } catch {
      return Promise.resolve();
    }
  }

  function schedulePersistMessageTimestampStore() {
    clearTimeout(msgTsPersistTimer);
    msgTsPersistTimer = setTimeout(() => {
      try {
        const entries = Object.entries(msgTsStore);
        if (entries.length > MSG_TS_MAX_CONVS) {
          entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
          msgTsStore = Object.fromEntries(entries.slice(0, MSG_TS_MAX_CONVS));
        }
        void chrome.storage.local.set({ [MSG_TS_STORAGE_KEY]: msgTsStore }).catch(() => {});
      } catch {}
    }, 600);
  }

  function upsertConvTimestampEntry(convId, { turnId = "", textKey = "", tsMs = 0, source = "server" }) {
    if (!convId || !Number.isFinite(tsMs) || tsMs <= 0) return false;
    let rec = msgTsStore[convId];
    if (!rec || typeof rec !== "object") {
      rec = { byTurnId: {}, byTextKey: {}, updatedAt: 0 };
      msgTsStore[convId] = rec;
    }
    if (!rec.byTurnId) rec.byTurnId = {};
    if (!rec.byTextKey) rec.byTextKey = {};
    let changed = false;
    if (turnId) {
      const prev = rec.byTurnId[turnId];
      if (!prev || (source === "server" && prev !== tsMs)) {
        rec.byTurnId[turnId] = tsMs;
        changed = true;
      }
    }
    if (textKey) {
      const prev = rec.byTextKey[textKey];
      if (!prev || (source === "server" && prev !== tsMs)) {
        rec.byTextKey[textKey] = tsMs;
        changed = true;
      }
    }
    if (changed) {
      rec.updatedAt = Date.now();
      schedulePersistMessageTimestampStore();
    }
    return changed;
  }

  function ingestTurnTimestampsFromRpc(rawText) {
    if (typeof rawText !== "string" || rawText.length < 32 || !rawText.includes("r_")) return;
    const cleaned = rawText.replace(/^\)\]\}'\s*/, "");
    const lines = cleaned.split(/\r?\n/);
    const payloads = [];

    function unwrap(node, depth = 0) {
      if (!Array.isArray(node) || depth > 5) return;
      if (node[0] === "wrb.fr" && typeof node[2] === "string") {
        try { payloads.push(JSON.parse(node[2])); } catch {}
        return;
      }
      for (let i = 0; i < node.length && i < 64; i++) {
        if (Array.isArray(node[i])) unwrap(node[i], depth + 1);
      }
    }

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || /^\d+$/.test(trimmed) || (!trimmed.startsWith("[") && !trimmed.startsWith("{"))) continue;
      try { unwrap(JSON.parse(trimmed), 0); } catch {}
    }

    function findTs(turnNode) {
      let found = 0;
      function scan(val, d) {
        if (found || d > 2 || val === null || val === undefined) return;
        if (Array.isArray(val)) {
          if (
            val.length >= 1 && val.length <= 2 &&
            typeof val[0] === "number" && Number.isInteger(val[0]) &&
            val[0] > 1_650_000_000 && val[0] < 2_500_000_000 &&
            (val.length === 1 || (typeof val[1] === "number" && val[1] >= 0 && val[1] < 1_000_000_000))
          ) {
            found = val[0] * 1000 + (val.length === 2 ? Math.floor(val[1] / 1_000_000) : 0);
            return;
          }
          for (let i = 0; i < val.length && i < 24; i++) {
            if (d === 0 && (i === 0 || i === 2 || i === 3)) continue;
            scan(val[i], d + 1);
            if (found) return;
          }
        } else if (typeof val === "number" && Number.isInteger(val) && val > 1_650_000_000 && val < 2_500_000_000) {
          found = val * 1000;
        }
      }
      scan(turnNode, 0);
      return found;
    }

    function collectStrs(node, out, d, maxD) {
      if (d > maxD || out.length >= 8) return;
      if (typeof node === "string") {
        const s = node.trim();
        if (s.length >= 2 && !/^(?:c_|r_|rc_|SW_|[0-9a-f]{16,})/i.test(s) && !/^https?:\/\/lh\d+\./i.test(s)) {
          out.push(s);
        }
        return;
      }
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length && i < 32; i++) collectStrs(node[i], out, d + 1, maxD);
      }
    }

    let anyUpdated = false;
    function scanTurns(node, depth = 0) {
      if (!Array.isArray(node) || depth > 8) return;
      if (
        Array.isArray(node[0]) &&
        typeof node[0][0] === "string" &&
        typeof node[0][1] === "string" &&
        /^c_[0-9a-f]{8,}$/i.test(node[0][0]) &&
        /^r_[0-9a-f]{8,}$/i.test(node[0][1])
      ) {
        const cid = node[0][0].replace(/^c_/i, "").toLowerCase();
        const turnId = node[0][1];
        const tsMs = findTs(node);
        if (tsMs > 0) {
          const uTexts = [];
          const mTexts = [];
          if (Array.isArray(node[2])) collectStrs(node[2], uTexts, 0, 5);
          if (Array.isArray(node[3])) collectStrs(node[3], mTexts, 0, 6);
          const uKey = uTexts.length > 0 ? normalizeTsTextKey("user", uTexts[0]) : "";
          const bestModel = mTexts.length > 0 ? mTexts.sort((a, b) => b.length - a.length)[0] : "";
          const mKey = bestModel ? normalizeTsTextKey("model", bestModel) : "";
          if (upsertConvTimestampEntry(cid, { turnId, textKey: uKey, tsMs, source: "server" })) anyUpdated = true;
          if (mKey && upsertConvTimestampEntry(cid, { turnId, textKey: mKey, tsMs, source: "server" })) anyUpdated = true;
        }
        return;
      }
      for (let i = 0; i < node.length && i < 400; i++) {
        if (Array.isArray(node[i])) scanTurns(node[i], depth + 1);
      }
    }

    for (const data of payloads) scanTurns(data, 0);
    if (anyUpdated) scheduleRenderMessageTimestamps(80);
  }

  function extractDomTurnId(el) {
    let cur = el;
    for (let i = 0; i < 4 && cur; i++) {
      for (const attr of ["data-turn-id", "data-response-id", "data-message-id", "id"]) {
        const val = cur.getAttribute?.(attr) || "";
        const m = val.match(/(r_[0-9a-f]{8,})/i);
        if (m) return m[1];
      }
      cur = cur.parentElement;
    }
    return "";
  }

  function extractDomCleanTurnText(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".gg-msg-ts, style, script, button, mat-icon, .mat-icon").forEach((n) => n.remove());
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function renderMessageTimestampsInDom() {
    const convId = extractConversationId(location.href);
    if (!convId) return;
    ensureMessageTimestampStyles();

    const root = findConversationMainRoot();
    if (!root) return;

    const rawNodes = Array.from(root.querySelectorAll("user-query, model-response"));
    const turnNodes = rawNodes.filter((el) => {
      if (el.closest(bodyExcludedAncestorSel)) return false;
      const parentTurn = el.parentElement?.closest("user-query, model-response");
      return !parentTurn || !root.contains(parentTurn);
    });

    if (convId !== msgTsHydratedConvId) {
      msgTsHydratedConvId = convId;
      msgTsHydratedAt = Date.now();
      msgTsHydratedDomCount = turnNodes.length;
    } else if (msgTsHydratedDomCount === 0 && turnNodes.length > 0 && Date.now() - msgTsHydratedAt < 4000) {
      msgTsHydratedDomCount = turnNodes.length;
    }

    const rec = msgTsStore[convId] || { byTurnId: {}, byTextKey: {} };
    const allowLiveStamp = Date.now() - msgTsHydratedAt > 4000 && turnNodes.length > msgTsHydratedDomCount;
    const resolvedList = [];

    for (let idx = 0; idx < turnNodes.length; idx++) {
      const el = turnNodes[idx];
      const role = el.tagName.toLowerCase() === "user-query" ? "user" : "model";
      const turnId = extractDomTurnId(el);
      const cleanText = extractDomCleanTurnText(el);
      const textKey = normalizeTsTextKey(role, cleanText);

      let tsMs = (turnId && rec.byTurnId?.[turnId]) || (textKey && rec.byTextKey?.[textKey]) || 0;
      if (!tsMs && allowLiveStamp && idx >= msgTsHydratedDomCount && cleanText.length >= 2) {
        tsMs = Date.now();
        upsertConvTimestampEntry(convId, { turnId, textKey, tsMs, source: "live" });
      }
      resolvedList.push({ el, role, tsMs });
    }

    if (turnNodes.length > msgTsHydratedDomCount && Date.now() - msgTsHydratedAt > 4000) {
      msgTsHydratedDomCount = turnNodes.length;
    }

    // Sibling fallback: if user-query has server timestamp and immediately following model-response lacks one (or vice versa)
    for (let i = 0; i < resolvedList.length; i++) {
      const cur = resolvedList[i];
      if (!cur.tsMs) {
        const prev = i > 0 ? resolvedList[i - 1] : null;
        const next = i + 1 < resolvedList.length ? resolvedList[i + 1] : null;
        if (cur.role === "model" && prev?.role === "user" && prev.tsMs) {
          cur.tsMs = prev.tsMs;
        } else if (cur.role === "user" && next?.role === "model" && next.tsMs) {
          cur.tsMs = next.tsMs;
        }
      }
    }

    for (const { el, role, tsMs } of resolvedList) {
      const existing = el.querySelector(":scope > .gg-msg-ts");
      if (!tsMs) continue;
      const { label, full } = formatMessageTimestampDisplay(tsMs);
      if (!label) continue;
      if (existing) {
        if (existing.dataset.ggTs !== String(tsMs)) {
          existing.dataset.ggTs = String(tsMs);
          existing.textContent = label;
          existing.title = full;
        }
      } else {
        const badge = document.createElement("div");
        badge.className = `gg-msg-ts is-${role}`;
        badge.dataset.ggTs = String(tsMs);
        badge.textContent = label;
        badge.title = full;
        el.appendChild(badge);
      }
    }
  }

  function scheduleRenderMessageTimestamps(delayMs = 240) {
    clearTimeout(msgTsRenderTimer);
    msgTsRenderTimer = setTimeout(() => {
      try {
        renderMessageTimestampsInDom();
      } catch {}
    }, delayMs);
  }

  const spaNavChannel = "gemini-permissions:spa-nav";
  const pendingSpaNavRequests = new Map();

  function buildAccountAwareAppPath(targetId, rawUrl = "") {
    const curAcct = location.pathname.match(/^(\/u\/\d+)\//)?.[1] || "";
    if (typeof rawUrl === "string" && rawUrl) {
      try {
        const u = new URL(rawUrl, location.origin);
        if (u.origin === location.origin) {
          const gemMatch = u.pathname.match(/^(\/u\/\d+)?\/gem\/([A-Za-z0-9_-]+)\/[A-Za-z0-9_-]+(?:\/|$)/);
          if (gemMatch) {
            const acct = curAcct || gemMatch[1] || "";
            return `${acct}/gem/${gemMatch[2]}/${targetId}`;
          }
          const appMatch = u.pathname.match(/^(\/u\/\d+)?\/app\/[A-Za-z0-9_-]+(?:\/|$)/);
          if (appMatch) {
            const acct = curAcct || appMatch[1] || "";
            return `${acct}/app/${targetId}`;
          }
        }
      } catch {}
    }
    const curMatch = location.pathname.match(/^(\/u\/\d+)?\/app(?:\/|$)/);
    if (curMatch) {
      return `${curMatch[1] || ""}/app/${targetId}`;
    }
    return `${curAcct}/app/${targetId}`;
  }

  function nowPerfMs() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function detectContentSurface(pathname) {
    if (typeof pathname !== "string") return "other";
    if (/^\/u\/\d+\/gem(?:\/|$)/.test(pathname)) return "u-gem";
    if (/^\/gem(?:\/|$)/.test(pathname)) return "gem";
    if (/^\/u\/\d+\/app(?:\/|$)/.test(pathname)) return "u-app";
    if (/^\/app(?:\/|$)/.test(pathname)) return "app";
    if (/^\/(?:u\/\d+\/)?notebook/.test(pathname)) return "notebook";
    return "other";
  }

  function describeContentSidebarNodeSchema(node) {
    if (!node || typeof node !== "object") return "";
    const tag = typeof node.tagName === "string" ? node.tagName.toLowerCase() : "a";
    const parts = [tag];
    const rawHref = node.getAttribute?.("href") || node.href || "";
    if (typeof rawHref === "string" && rawHref) {
      if (rawHref.includes("/gem/")) parts.push("[href*=/gem/]");
      else if (rawHref.includes("/app/")) parts.push("[href*=/app/]");
    }
    const testId = node.hasAttribute?.("data-test-id") ? (node.getAttribute?.("data-test-id") || "") : "";
    if (testId && /^[A-Za-z0-9_-]{1,32}$/.test(testId)) parts.push(`[data-test-id=${testId}]`);
    if (node.hasAttribute?.("data-conversation-id")) parts.push("[data-conversation-id]");
    else if (node.hasAttribute?.("data-conv-id")) parts.push("[data-conv-id]");
    const jslog = node.hasAttribute?.("jslog") ? (node.getAttribute?.("jslog") || "") : "";
    if (typeof jslog === "string" && /c_[A-Za-z0-9_-]{4,}/i.test(jslog)) parts.push("[jslog*=c_]");
    if (node.hasAttribute?.("routerlink") || node.hasAttribute?.("ng-reflect-router-link")) parts.push("[routerlink]");
    return parts.join("");
  }

  let cachedSidebarStructureMeta = {
    at: 0,
    routerLinkAttr: false,
    sidebarItemCount: 0,
    sampleSchema: ""
  };
  let sidebarStructureRefreshScheduled = false;

  function refreshSidebarStructureMetaNow() {
    try {
      const navRoot = resolveSidebarNavRoot() || document;
      const allCandidates = navRoot?.querySelectorAll?.(sidebarConvItemSelector) || [];
      const firstNode = allCandidates[0] || null;
      let routerLinkAttr = false;
      const limit = Math.min(allCandidates.length, 16);
      for (let i = 0; i < limit; i++) {
        const n = allCandidates[i];
        if (n?.hasAttribute?.("routerlink") || n?.hasAttribute?.("ng-reflect-router-link")) {
          routerLinkAttr = true;
          break;
        }
      }
      cachedSidebarStructureMeta = {
        at: Date.now(),
        routerLinkAttr,
        sidebarItemCount: allCandidates.length,
        sampleSchema: firstNode ? describeContentSidebarNodeSchema(firstNode) : ""
      };
    } catch {}
  }

  function scheduleSidebarStructureMetaRefresh() {
    if (sidebarStructureRefreshScheduled) return;
    sidebarStructureRefreshScheduled = true;
    const run = () => {
      sidebarStructureRefreshScheduled = false;
      refreshSidebarStructureMetaNow();
    };
    // v4.20.4: Keep 700+ node sidebar structure scan completely clear of Angular's 120-365ms hydration window
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(run, { timeout: 600 });
    } else {
      trackTimeout(run, 450);
    }
  }

  function probeContentLiveStructure(matchedNode = null) {
    const now = Date.now();
    const isFresh = cachedSidebarStructureMeta.at > 0 && (now - cachedSidebarStructureMeta.at) < 15_000;
    if (!isFresh) {
      // v4.19.13: Always refresh 880-node sidebar count asynchronously off the SPA click critical path
      scheduleSidebarStructureMetaRefresh();
    }
    const matchedSchema = matchedNode ? describeContentSidebarNodeSchema(matchedNode) : "";
    const routerLinkAttr = matchedNode
      ? Boolean(matchedNode.hasAttribute?.("routerlink") || matchedNode.hasAttribute?.("ng-reflect-router-link") || cachedSidebarStructureMeta.routerLinkAttr)
      : cachedSidebarStructureMeta.routerLinkAttr;
    return {
      surface: detectContentSurface(location.pathname),
      domSchema: matchedSchema || cachedSidebarStructureMeta.sampleSchema || "",
      matchedSchema,
      routerCaps: {
        navigationApi: typeof window.navigation === "object" && window.navigation !== null,
        ngGetComponent: false,
        ngGetInjector: false,
        routerLinkAttr,
        sidebarItemCount: cachedSidebarStructureMeta.sidebarItemCount || (matchedNode ? 1 : 0)
      }
    };
  }

  function armTitleGuardNonBlocking(cid, expectedTitle) {
    const cleanTitle = typeof expectedTitle === "string" ? expectedTitle.trim() : "";
    if (!cleanTitle || /^(?:Google\s+Gemini|Gemini|会話\s+[A-Za-z0-9_-]{4,16})$/i.test(cleanTitle)) return;
    try { document.title = cleanTitle; } catch {}
    try {
      window.postMessage({
        source: spaNavChannel,
        type: "arm-title-guard",
        targetId: cid,
        expectedTitle: cleanTitle
      }, location.origin);
    } catch {}
  }

  function dispatchFastSpaClick(el) {
    if (!el || typeof el.dispatchEvent !== "function") return false;
    el.dispatchEvent(new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 0,
      buttons: 1,
      detail: 1
    }));
    return true;
  }

  // v4.19.16: Event-driven Navigation API (navigate + currententrychange) + foreground rAF + fine-grained fallback timers
  function waitForConversationUrlMatch(cid, maxWaitMs = 180) {
    if (extractConversationId(location.href) === cid) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      let rafId = 0;
      const timers = [];
      const navApi = typeof window.navigation === "object" && window.navigation && typeof window.navigation.addEventListener === "function"
        ? window.navigation
        : null;
      const done = (matched) => {
        if (settled) return;
        settled = true;
        for (const tid of timers) clearTimeout(tid);
        if (rafId && typeof cancelAnimationFrame === "function") {
          try { cancelAnimationFrame(rafId); } catch {}
          rafId = 0;
        }
        if (navApi) {
          try { navApi.removeEventListener("currententrychange", onNavChange); } catch {}
          try { navApi.removeEventListener("navigate", onNavigate); } catch {}
        }
        resolve(matched);
      };
      const check = () => {
        if (extractConversationId(location.href) === cid) done(true);
      };
      const onNavChange = () => check();
      let finalTimerId = null;
      let extendedForNavigate = false;
      const scheduleFinalTimeout = (waitMs) => {
        if (finalTimerId !== null) clearTimeout(finalTimerId);
        finalTimerId = setTimeout(() => {
          if (disposed) {
            done(false);
            return;
          }
          done(extractConversationId(location.href) === cid);
        }, Math.max(20, waitMs));
        timers.push(finalTimerId);
      };
      const onNavigate = (ev) => {
        if (ev?.destination?.url && extractConversationId(ev.destination.url) === cid) {
          // v4.20.3: Positive Navigation API confirmation that Angular accepted the click — extend grace to avoid colliding spa-push-popstate fallback
          if (!extendedForNavigate) {
            extendedForNavigate = true;
            scheduleFinalTimeout(Math.min(720, Math.max(240, maxWaitMs) + 240));
          }
          queueMicrotask(check);
        }
        check();
      };
      if (navApi) {
        try { navApi.addEventListener("currententrychange", onNavChange); } catch {}
        try { navApi.addEventListener("navigate", onNavigate); } catch {}
      }
      const tickRaf = () => {
        if (settled) return;
        check();
        if (!settled && document.visibilityState === "visible" && typeof requestAnimationFrame === "function") {
          rafId = requestAnimationFrame(tickRaf);
        }
      };
      queueMicrotask(check);
      if (document.visibilityState === "visible" && typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(tickRaf);
      }
      for (const stepMs of [4, 12, 22, 36, 54, 76, 100, 128, 160, 200, 250, 310, 370]) {
        if (stepMs < maxWaitMs) timers.push(setTimeout(() => {
          if (disposed) {
            done(false);
            return;
          }
          check();
        }, stepMs));
      }
      scheduleFinalTimeout(maxWaitMs);
    });
  }

  function releaseInFlightSpaNav(onLanded = null) {
    inFlightSpaNavUntil = 0;
    if (typeof onLanded === "function") {
      onLanded();
    }
    scheduleReport();
    if (isTargetConversation()) {
      scheduleImmediateAutoApproval();
    }
  }

  async function performInPageSpaNavigation({
    targetId = "",
    targetUrl = "",
    replaceHistory = false,
    expectedTitle = "",
    verifyTimeoutMs = 420,
    onAfterClick = null
  } = {}) {
    const startedAt = nowPerfMs();
    const cid = extractConversationId(targetId || targetUrl || "");
    if (!cid) return { ok: false, reason: "invalid-id" };
    if (extractConversationId(location.href) === cid) {
      if (!replaceHistory && expectedTitle) armTitleGuardNonBlocking(cid, expectedTitle);
      return { ok: true, method: "already-here", href: location.href, routerSwitchMs: 0 };
    }

    bypassSidebarInterceptUntil = Date.now() + 1200;
    inFlightSpaNavUntil = Date.now() + 650;
    const targetPath = buildAccountAwareAppPath(cid, targetUrl);
    const spaBridgeAttr = document.documentElement?.getAttribute?.("data-gg-spa-bridge") || "";

    // FAST LANE 1 (0ms IPC / 0 postMessage / 0 executeScript): Direct Isolated-World DOM click on rendered sidebar item
    const directNode = findSidebarLinkById(cid);
    if (directNode) {
      try {
        // Click FIRST before building telemetry metadata so Angular router starts immediately
        dispatchFastSpaClick(directNode);
        if (typeof onAfterClick === "function") {
          try { onAfterClick(); } catch {}
        }
        if (extractConversationId(location.href) !== cid && directNode.tagName !== "A" && typeof directNode.querySelector === "function") {
          const inner = directNode.querySelector("a[href], [role='link'], [role='button'], .conversation-title, [data-test-id*='title']");
          if (inner && inner !== directNode) dispatchFastSpaClick(inner);
        }
        // v4.20.3: 420ms Fast Lane 1 wait prevents premature spa-push-popstate fallback on heavy threads (zero penalty on fast clicks)
        const matched = extractConversationId(location.href) === cid ? true : await waitForConversationUrlMatch(cid, 420);
        if (matched) {
          const routerSwitchMs = Math.max(0, Math.round(nowPerfMs() - startedAt));
          const structureSnap = probeContentLiveStructure(directNode);
          if (!replaceHistory && expectedTitle) armTitleGuardNonBlocking(cid, expectedTitle);
          trackTimeout(() => {
            inFlightSpaNavUntil = 0;
            scheduleReport();
            if (isTargetConversation()) scheduleImmediateAutoApproval();
            onUrlChanged({ deferSidebarScan: true, knownTitle: expectedTitle || "", knownInSidebar: true });
          }, 120);
          return {
            ok: true,
            method: "spa-link",
            href: location.href,
            routerSwitchMs,
            inSidebarDom: true,
            spaBridgeVersionAttr: spaBridgeAttr || "3",
            ...structureSnap
          };
        }
      } catch {}
    }

    // FAST LANE 1.5 (Off-DOM conversations #122+ / patrol off-DOM): Transient synthetic <a href> click inside sidebar root for delegated Wiz/Angular router
    if (!directNode && typeof document.createElement === "function") {
      const host = resolveSidebarNavRoot() || document.body;
      if (host && typeof host.appendChild === "function") {
        let tempAnchor = null;
        const preventDefaultGuard = (ev) => {
          if (ev && ev.target === tempAnchor && !ev.defaultPrevented && typeof ev.preventDefault === "function") {
            ev.preventDefault();
          }
        };
        try {
          tempAnchor = document.createElement("a");
          if (tempAnchor && typeof tempAnchor.setAttribute === "function") {
            tempAnchor.setAttribute("href", targetPath);
            tempAnchor.setAttribute("data-gg-synthetic-spa", "1");
            if (tempAnchor.style) tempAnchor.style.display = "none";
            window.addEventListener("click", preventDefaultGuard, false);
            host.appendChild(tempAnchor);
            bypassSidebarInterceptUntil = Date.now() + 1200;
            dispatchFastSpaClick(tempAnchor);
          }
        } catch {} finally {
          try { window.removeEventListener("click", preventDefaultGuard, false); } catch {}
          try {
            if (tempAnchor) {
              if (typeof tempAnchor.remove === "function") tempAnchor.remove();
              else if (typeof host.removeChild === "function") host.removeChild(tempAnchor);
            }
          } catch {}
        }
        if (typeof onAfterClick === "function") {
          try { onAfterClick(); } catch {}
        }
        const syntheticMatched = extractConversationId(location.href) === cid
          ? true
          : await waitForConversationUrlMatch(cid, 360);
        if (syntheticMatched) {
          const routerSwitchMs = Math.max(0, Math.round(nowPerfMs() - startedAt));
          const structureSnap = probeContentLiveStructure(null);
          if (!replaceHistory && expectedTitle) armTitleGuardNonBlocking(cid, expectedTitle);
          trackTimeout(() => {
            inFlightSpaNavUntil = 0;
            scheduleReport();
            if (isTargetConversation()) scheduleImmediateAutoApproval();
            onUrlChanged({ deferSidebarScan: true, knownTitle: expectedTitle || "", knownInSidebar: false });
          }, 120);
          return {
            ok: true,
            method: "spa-synthetic-link",
            href: location.href,
            routerSwitchMs,
            inSidebarDom: false,
            spaBridgeVersionAttr: spaBridgeAttr || "3",
            ...structureSnap
          };
        }
      }
    }
    const structureSnap = probeContentLiveStructure(directNode);

    // v4.19.12: Re-check URL before Lane 2 postMessage in case Fast Lane 1/1.5 committed during probe/microtask
    if (extractConversationId(location.href) === cid) {
      const routerSwitchMs = Math.max(0, Math.round(nowPerfMs() - startedAt));
      if (!replaceHistory && expectedTitle) armTitleGuardNonBlocking(cid, expectedTitle);
      trackTimeout(() => {
        inFlightSpaNavUntil = 0;
        scheduleReport();
        if (isTargetConversation()) scheduleImmediateAutoApproval();
        onUrlChanged({ deferSidebarScan: true, knownTitle: expectedTitle || "", knownInSidebar: Boolean(directNode) });
      }, 0);
      return {
        ok: true,
        method: directNode ? "spa-link" : "spa-synthetic-link",
        href: location.href,
        routerSwitchMs,
        inSidebarDom: Boolean(directNode),
        spaBridgeVersionAttr: spaBridgeAttr || "3",
        ...structureSnap
      };
    }

    // LANE 2: MAIN-world page-bridge.js History pushState/replaceState + PopStateEvent
    const requestId = crypto.randomUUID();
    const effectiveVerifyMs = Math.max(180, Math.min(600, Number(verifyTimeoutMs) || 420));
    const waitBudgetMs = spaBridgeAttr === "3" ? (effectiveVerifyMs + 160) : Math.max(320, Math.min(effectiveVerifyMs, 480));

    const bridgeResult = await new Promise((resolve) => {
      const timerId = setTimeout(() => {
        pendingSpaNavRequests.delete(requestId);
        resolve(null);
      }, waitBudgetMs);
      pendingSpaNavRequests.set(requestId, {
        resolve: (res) => {
          clearTimeout(timerId);
          pendingSpaNavRequests.delete(requestId);
          resolve(res);
        }
      });
      try {
        window.postMessage({
          source: spaNavChannel,
          type: "navigate",
          requestId,
          targetId: cid,
          targetPath,
          replaceHistory: replaceHistory === true,
          expectedTitle: typeof expectedTitle === "string" ? expectedTitle : "",
          verifyTimeoutMs: effectiveVerifyMs,
          skipTier1: Boolean(directNode)
        }, location.origin);
      } catch {
        clearTimeout(timerId);
        pendingSpaNavRequests.delete(requestId);
        resolve(null);
      }
    });

    releaseInFlightSpaNav();
    const latestBridgeAttr = document.documentElement?.getAttribute?.("data-gg-spa-bridge") || spaBridgeAttr;
    if (bridgeResult?.ok) {
      onUrlChanged({ deferSidebarScan: true, knownTitle: expectedTitle || "", knownInSidebar: Boolean(directNode) });
      if (isTargetConversation()) {
        scheduleImmediateAutoApproval();
      }
      return {
        ...structureSnap,
        ...bridgeResult,
        inSidebarDom: Boolean(directNode || bridgeResult.inSidebarDom),
        routerSwitchMs: Math.max(0, Math.round(nowPerfMs() - startedAt)),
        spaBridgeVersionAttr: latestBridgeAttr
      };
    }

    if (!bridgeResult) {
      return {
        ok: false,
        reason: "bridge-timeout",
        inSidebarDom: Boolean(directNode),
        routerSwitchMs: Math.max(0, Math.round(nowPerfMs() - startedAt)),
        ...structureSnap
      };
    }

    return {
      ...structureSnap,
      ...bridgeResult,
      inSidebarDom: Boolean(directNode || bridgeResult.inSidebarDom),
      routerSwitchMs: Math.max(0, Math.round(nowPerfMs() - startedAt))
    };
  }

  let lastRpcForwardAt = 0;
  let lastRpcAnomalyForwardAt = 0;
  function onPageBridgeRpcMessage(event) {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (data && data.source === spaNavChannel && data.type === "navigate-result" && typeof data.requestId === "string") {
      const pending = pendingSpaNavRequests.get(data.requestId);
      if (pending) pending.resolve(data.result || { ok: false, reason: "empty-result" });
      return;
    }
    if (!data || data.source !== "gemini-permissions:rpc-observer") return;
    if (data.type === "rpc-anomaly") {
      const now = Date.now();
      const minGap = data.kind === "http-429-or-block" ? 2_500 : 7_500;
      if (now - lastRpcAnomalyForwardAt < minGap) return;
      lastRpcAnomalyForwardAt = now;
      void chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "rpc-anomaly",
        kind: String(data.kind || ""),
        status: Number.isFinite(data.status) ? data.status : 0,
        count: Number.isFinite(data.count) ? data.count : 0,
        responseUrl: String(data.responseUrl || ""),
        url: location.href,
        rpcUrl: String(data.url || ""),
        observedAt: data.at || now
      }).catch(() => {});
      return;
    }
    if (data.type !== "rpc-response") return;
    if (typeof data.text !== "string" || data.text.length < 32) return;
    try { ingestTurnTimestampsFromRpc(data.text); } catch {}
    const now = Date.now();
    if (now - lastRpcForwardAt < 150) return;
    lastRpcForwardAt = now;
    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "rpc-observed",
      url: location.href,
      rpcUrl: data.url || "",
      text: data.text,
      observedAt: data.at || now
    }).catch(() => {});
  }

  window.addEventListener("message", onPageBridgeRpcMessage);

  function handleOfficialSidebarClick(event) {
    if (Date.now() < bypassSidebarInterceptUntil) return;
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (autoApprovalConfig && autoApprovalConfig.singleTabFocusMode === false) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const navRoot = target.closest(sidebarNavSelector);
    if (!navRoot) return;
    const a = target.closest(sidebarConvLinkSelector) || target.closest(sidebarConvItemSelector);
    if (!a || !navRoot.contains(a)) return;
    const innerControl = target.closest("button, [role='menu'], [role='menuitem']");
    if (innerControl && innerControl !== a) return;
    const extracted = extractConversationIdFromSidebarNode(a);
    const targetCid = extracted.id;
    const absUrl = extracted.absUrl;
    if (!targetCid || !absUrl) return;
    const currentCid = extractConversationId(location.href);
    if (targetCid === currentCid) return;
    const clickedTitleNode = a.querySelector("[class*='title'], [data-test-id*='title'], .conversation-title");
    const clickedTitle = (clickedTitleNode?.textContent || a.getAttribute("aria-label") || a.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);
    if (!autoApprovalConfig || autoApprovalConfig.watchStrategy !== "multi-tab") {
      void chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "human-left-conversation",
        id: currentCid || "",
        targetId: targetCid,
        targetUrl: absUrl,
        targetTitle: clickedTitle
      }).catch(() => {});
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "sidebar-link-click",
      id: targetCid,
      url: absUrl
    }).then((res) => {
      if (!res?.ok) location.assign(absUrl);
    }).catch(() => {
      location.assign(absUrl);
    });
  }

  document.addEventListener("click", handleOfficialSidebarClick, true);
  document.addEventListener("pointerdown", onDocumentPointerDownForDeleteSync, true);
  document.addEventListener("click", onDocumentClickForDeleteSync, true);

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  const sidebarLinkElementCache = new Map();

  function findSidebarLinkById(cid) {
    if (cid) {
      const cached = sidebarLinkElementCache.get(cid);
      if (cached && cached.isConnected !== false && extractConversationIdFromSidebarNode(cached).id === cid) {
        return cached;
      }
      sidebarLinkElementCache.delete(cid);
    }
    const navRoot = resolveSidebarNavRoot();
    const roots = navRoot ? [navRoot] : [document];
    const safeCid = typeof cid === "string" && /^[A-Za-z0-9_-]{4,128}$/.test(cid) ? cid : "";
    if (safeCid) {
      const primarySel = `a[href*="/app/${safeCid}"]`;
      const secondarySel = [
        `a[href*="/${safeCid}"]`,
        `[data-conversation-id="${safeCid}"]`,
        `[data-conv-id="${safeCid}"]`,
        `[jslog*="c_${safeCid}"]`
      ].join(", ");
      for (const root of roots) {
        if (!root || typeof root.querySelector !== "function") continue;
        try {
          const direct = root.querySelector(primarySel) || root.querySelector(secondarySel);
          if (direct) {
            if (root === document && direct.closest?.("main, [role='main'], chat-window, input-area-v2, .input-area-container")) {
              // skip main-body links
            } else if (extractConversationIdFromSidebarNode(direct).id === cid) {
              sidebarLinkElementCache.set(cid, direct);
              return direct;
            }
          }
        } catch {}
      }
    }
    let fallbackNode = null;
    for (const root of roots) {
      if (!root || typeof root.querySelectorAll !== "function") continue;
      const candidates = root.querySelectorAll(sidebarConvItemSelector);
      for (const node of candidates) {
        if (root === document && node.closest?.("main, [role='main'], chat-window, input-area-v2, .input-area-container")) {
          continue;
        }
        const { id } = extractConversationIdFromSidebarNode(node);
        if (id !== cid) continue;
        if (node.tagName === "A") {
          sidebarLinkElementCache.set(cid, node);
          return node;
        }
        if (!fallbackNode) fallbackNode = node;
      }
      if (fallbackNode) {
        sidebarLinkElementCache.set(cid, fallbackNode);
        return fallbackNode;
      }
    }
    return null;
  }

  function findSidebarMenuToggleButton() {
    const candidates = document.querySelectorAll(
      "[data-test-id='side-nav-menu-button'], [data-test-id*='side-nav' i] button, button[aria-label*='メイン メニュー'], button[aria-label*='メインメニュー'], button[aria-label*='サイドバー'], button[aria-label*='ナビゲーション'], button[aria-label*='Main menu' i], button[aria-label*='Expand menu' i], button[aria-label*='Collapse menu' i], button[aria-label*='sidebar' i], button[aria-label*='メニューを開'], button[aria-label*='メニューを閉']"
    );
    for (const btn of candidates) {
      if (btn instanceof HTMLElement && isElementVisibleForOverlay(btn)) return btn;
    }
    return null;
  }

  function isElementVisibleForOverlay(el) {
    if (!(el instanceof HTMLElement) || !el.isConnected) return false;
    if (typeof el.checkVisibility === "function") {
      try {
        if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: false })) return false;
      } catch {}
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getOpenOverlayMenus() {
    return Array.from(document.querySelectorAll(
      ".cdk-overlay-pane [role='menu'], .cdk-overlay-pane .mat-mdc-menu-panel, .cdk-overlay-pane .mat-menu-panel, [role='menu'].mat-mdc-menu-panel"
    )).filter((el) => el instanceof HTMLElement && isElementVisibleForOverlay(el));
  }

  async function dismissOpenOverlayMenus() {
    if (getOpenOverlayMenus().length === 0) return;
    const backdrops = document.querySelectorAll(".cdk-overlay-backdrop.cdk-overlay-backdrop-showing, .cdk-overlay-backdrop");
    for (const bd of backdrops) {
      if (bd instanceof HTMLElement) {
        try { bd.click(); } catch {}
      }
    }
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    try {
      active.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
    } catch {}
    for (let i = 0; i < 6; i++) {
      await sleepMs(35);
      if (getOpenOverlayMenus().length === 0) break;
    }
  }

  function simulateRowHover(link, row) {
    const targets = [];
    const seen = new Set();
    let cur = link;
    while (cur && cur instanceof HTMLElement) {
      if (!seen.has(cur)) {
        seen.add(cur);
        targets.push(cur);
      }
      if (cur === row) break;
      cur = cur.parentElement;
    }
    if (row instanceof HTMLElement) {
      if (!seen.has(row)) {
        seen.add(row);
        targets.push(row);
      }
      for (const child of row.children) {
        if (child instanceof HTMLElement && !seen.has(child)) {
          seen.add(child);
          targets.push(child);
        }
      }
    }
    const rect = (row || link).getBoundingClientRect();
    const clientX = Math.round(rect.left + Math.max(8, rect.width * 0.75));
    const clientY = Math.round(rect.top + Math.max(4, rect.height * 0.5));
    for (const el of targets) {
      try {
        el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, cancelable: true, composed: true, clientX, clientY, pointerId: 1, isPrimary: true }));
        el.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false, cancelable: false, composed: true, clientX, clientY, pointerId: 1, isPrimary: true }));
        el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true, composed: true, clientX, clientY }));
        el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false, cancelable: false, composed: true, clientX, clientY }));
        el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, composed: true, clientX, clientY, pointerId: 1, isPrimary: true }));
        el.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true, composed: true, clientX, clientY }));
      } catch {}
    }
  }

  function findRowActionMenuButton(a, row) {
    const scope = row || a;
    if (!scope) return null;
    const buttons = Array.from(scope.querySelectorAll("button, [role='button']"))
      .filter((el) => el !== a && el instanceof HTMLElement && !el.closest("[role='menu'], [role='menuitem']"));
    for (const btn of buttons) {
      const testId = (btn.getAttribute("data-test-id") || "").toLowerCase();
      const cls = typeof btn.className === "string" ? btn.className.toLowerCase() : "";
      const aria = `${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""}`.toLowerCase();
      if (testId.includes("actions-menu") || testId.includes("conversation-menu") || testId.includes("more")) return btn;
      if (cls.includes("actions-menu") || cls.includes("mat-mdc-menu-trigger") || cls.includes("mat-menu-trigger")) return btn;
      if (btn.getAttribute("aria-haspopup") === "menu" || btn.getAttribute("aria-haspopup") === "true") return btn;
      if (/(?:more|actions|options|menu|その他|オプション|メニュー|操作)/.test(aria)) return btn;
      const icon = btn.querySelector("mat-icon, .google-symbols, .material-symbols-outlined, [fonticon], [data-mat-icon-name], [svgicon]");
      const iconName = (
        icon?.getAttribute("fonticon") ||
        icon?.getAttribute("data-mat-icon-name") ||
        icon?.getAttribute("svgicon") ||
        icon?.textContent ||
        ""
      ).trim().toLowerCase();
      if (iconName === "more_vert" || iconName === "more_horiz") return btn;
    }
    return buttons.find((b) => isElementVisibleForOverlay(b)) || buttons[0] || null;
  }

  function temporarilyRevealMenuButton(menuBtn, row) {
    const restorers = [];
    let cur = menuBtn;
    while (cur && cur instanceof HTMLElement) {
      const prevStyle = cur.getAttribute("style");
      restorers.push(() => {
        if (prevStyle === null) cur.removeAttribute("style");
        else cur.setAttribute("style", prevStyle);
      });
      const cs = getComputedStyle(cur);
      if (cs.display === "none") cur.style.setProperty("display", "inline-flex", "important");
      if (cs.visibility === "hidden") cur.style.setProperty("visibility", "visible", "important");
      if (parseFloat(cs.opacity || "1") === 0) cur.style.setProperty("opacity", "1", "important");
      if (cs.pointerEvents === "none") cur.style.setProperty("pointer-events", "auto", "important");
      if (cur === row) break;
      cur = cur.parentElement;
    }
    return () => {
      for (const restore of restorers) {
        try { restore(); } catch {}
      }
    };
  }

  function extractMenuItemMetadata(item) {
    const textNode = item.querySelector(".mat-mdc-menu-item-text, .mdc-list-item__primary-text");
    let cleanLabel = "";
    if (textNode) {
      const clone = textNode.cloneNode(true);
      for (const ic of clone.querySelectorAll("mat-icon, .mat-icon, .google-symbols, .material-symbols-outlined, svg, [aria-hidden='true']")) {
        ic.remove();
      }
      cleanLabel = (clone.textContent || "").replace(/\s+/g, " ").trim();
    }
    if (!cleanLabel) {
      cleanLabel = visibleActionText(item);
    }
    const aria = (item.getAttribute("aria-label") || item.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    const testId = (item.getAttribute("data-test-id") || "").trim().toLowerCase();
    const icon = item.querySelector("mat-icon, .google-symbols, .material-symbols-outlined, [fonticon], [data-mat-icon-name], [svgicon]");
    const iconName = (
      icon?.getAttribute("fonticon") ||
      icon?.getAttribute("data-mat-icon-name") ||
      icon?.getAttribute("svgicon") ||
      icon?.textContent ||
      ""
    ).trim().toLowerCase();
    return { cleanLabel, aria, testId, iconName };
  }

  function findPinMenuItemInOverlay(desiredPinned) {
    const menus = getOpenOverlayMenus();
    const rawItems = menus.length > 0
      ? menus.flatMap((m) => Array.from(m.querySelectorAll("[role='menuitem'], button[mat-menu-item], .mat-mdc-menu-item, button")))
      : Array.from(document.querySelectorAll(
          ".cdk-overlay-pane [role='menuitem'], .cdk-overlay-pane button[mat-menu-item], .cdk-overlay-pane .mat-mdc-menu-item, .cdk-overlay-pane [role='menu'] button"
        ));
    const seen = new Set();
    const seenLabels = [];

    for (const item of rawItems) {
      if (!(item instanceof HTMLElement) || seen.has(item)) continue;
      seen.add(item);
      if (!isElementVisibleForOverlay(item)) continue;

      const { cleanLabel, aria, testId, iconName } = extractMenuItemMetadata(item);
      if (cleanLabel) seenLabels.push(cleanLabel);
      const candidates = [cleanLabel, aria].filter(Boolean);

      const isUnpin =
        candidates.some((t) => /^(?:固定を解除|固定解除|固定を外す|チャットの固定を解除|会話の固定を解除|ピン留めを解除|ピン留め解除|ピンを外す|unpin(?:\s+chat|\s+conversation)?)$/i.test(t)) ||
        candidates.some((t) => /(?:固定.*解除|ピン.*解除|ピン.*外す|\bunpin\b)/i.test(t)) ||
        testId.includes("unpin") ||
        iconName === "keep_off";

      const isPin = !isUnpin && (
        candidates.some((t) => /^(?:固定|固定する|チャットを固定|会話を固定|ピン留め|ピン留めする|ピンで固定|pin(?:\s+chat|\s+conversation)?)$/i.test(t)) ||
        (testId.includes("pin") && !testId.includes("unpin")) ||
        /^(?:keep|keep_public|keep_filled|push_pin)$/.test(iconName)
      );

      if (desiredPinned && isPin) return { item, action: "pin", seenLabels };
      if (!desiredPinned && isUnpin) return { item, action: "unpin", seenLabels };
    }
    return { item: null, action: null, seenLabels };
  }

  function normalizeConversationId(value) {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (/^[A-Za-z0-9_-]{4,128}$/.test(trimmed)) return trimmed;
    return extractConversationId(trimmed);
  }

  async function toggleOfficialSidebarPin(rawId, desiredPinned) {
    const cid = normalizeConversationId(rawId || "");
    if (!cid) return { ok: false, syncedOfficial: false, reason: "invalid-id" };

    await dismissOpenOverlayMenus();

    let openedNavTemporarily = false;
    let toggleBtn = null;
    let link = findSidebarLinkById(cid);
    let row = link ? getSidebarRowContainer(link, cid) : null;

    const needsNavExpand = !link || !isElementVisibleForOverlay(link);
    if (needsNavExpand) {
      toggleBtn = findSidebarMenuToggleButton();
      if (toggleBtn) {
        triggerRealisticApprovalClick(toggleBtn);
        openedNavTemporarily = true;
        for (let i = 0; i < 14; i++) {
          await sleepMs(60);
          link = findSidebarLinkById(cid);
          if (link && isElementVisibleForOverlay(link)) {
            row = getSidebarRowContainer(link, cid);
            break;
          }
        }
      }
    }

    if (!link) {
      if (openedNavTemporarily && toggleBtn) {
        try { triggerRealisticApprovalClick(toggleBtn); } catch {}
      }
      return { ok: false, syncedOfficial: false, reason: "not-found-in-sidebar" };
    }

    row = getSidebarRowContainer(link, cid);
    const currentlyPinned = detectSidebarNativePin(link, row);
    if (currentlyPinned === desiredPinned) {
      const items = extractSidebarConversations();
      lastSidebarCatalogFp = "";
      scanAndReportSidebarConversations();
      if (openedNavTemporarily && toggleBtn) {
        await sleepMs(80);
        try { triggerRealisticApprovalClick(toggleBtn); } catch {}
      }
      return { ok: true, syncedOfficial: true, nativePinned: desiredPinned, alreadySynced: true, items };
    }

    try {
      row.scrollIntoView({ block: "nearest" });
    } catch {}
    simulateRowHover(link, row);

    let menuBtn = null;
    for (let i = 0; i < 12; i++) {
      menuBtn = findRowActionMenuButton(link, row);
      if (menuBtn) break;
      await sleepMs(40);
      simulateRowHover(link, row);
    }

    if (!menuBtn && !openedNavTemporarily) {
      toggleBtn = findSidebarMenuToggleButton();
      if (toggleBtn) {
        triggerRealisticApprovalClick(toggleBtn);
        openedNavTemporarily = true;
        for (let i = 0; i < 12; i++) {
          await sleepMs(60);
          link = findSidebarLinkById(cid) || link;
          row = getSidebarRowContainer(link, cid);
          simulateRowHover(link, row);
          menuBtn = findRowActionMenuButton(link, row);
          if (menuBtn) break;
        }
      }
    }

    if (!menuBtn) {
      if (openedNavTemporarily && toggleBtn) {
        try { triggerRealisticApprovalClick(toggleBtn); } catch {}
      }
      return { ok: false, syncedOfficial: false, reason: "menu-button-not-found" };
    }

    const restoreStyles = temporarilyRevealMenuButton(menuBtn, row);
    let matchResult = { item: null, action: null, seenLabels: [] };
    try {
      triggerRealisticApprovalClick(menuBtn);
      for (let i = 0; i < 16; i++) {
        await sleepMs(45);
        if (i === 5 && getOpenOverlayMenus().length === 0) {
          menuBtn.click();
        }
        matchResult = findPinMenuItemInOverlay(desiredPinned);
        if (matchResult.item) break;
        if (getOpenOverlayMenus().length > 0) {
          const opposite = findPinMenuItemInOverlay(!desiredPinned);
          if (opposite.item && !matchResult.item) {
            await dismissOpenOverlayMenus();
            restoreStyles();
            const items = extractSidebarConversations();
            lastSidebarCatalogFp = "";
            scanAndReportSidebarConversations();
            if (openedNavTemporarily && toggleBtn) {
              await sleepMs(80);
              try { triggerRealisticApprovalClick(toggleBtn); } catch {}
            }
            return { ok: true, syncedOfficial: true, nativePinned: desiredPinned, alreadySynced: true, items };
          }
        }
      }

      if (!matchResult.item) {
        await dismissOpenOverlayMenus();
        restoreStyles();
        if (openedNavTemporarily && toggleBtn) {
          await sleepMs(80);
          try { triggerRealisticApprovalClick(toggleBtn); } catch {}
        }
        return {
          ok: false,
          syncedOfficial: false,
          reason: "pin-menu-item-not-found",
          seenLabels: matchResult.seenLabels
        };
      }

      await sleepMs(55);
      triggerRealisticApprovalClick(matchResult.item);
    } finally {
      restoreStyles();
    }

    let verifiedDom = false;
    for (let i = 0; i < 30; i++) {
      await sleepMs(80);
      const updatedLink = findSidebarLinkById(cid);
      if (updatedLink) {
        const updatedRow = getSidebarRowContainer(updatedLink, cid);
        if (detectSidebarNativePin(updatedLink, updatedRow) === desiredPinned) {
          verifiedDom = true;
          break;
        }
      }
    }

    await sleepMs(80);
    const finalItems = extractSidebarConversations();
    lastSidebarCatalogFp = "";
    scanAndReportSidebarConversations();
    trackTimeout(() => {
      try {
        lastSidebarCatalogFp = "";
        scanAndReportSidebarConversations();
      } catch {}
    }, 950);

    if (openedNavTemporarily && toggleBtn) {
      await sleepMs(100);
      try { triggerRealisticApprovalClick(toggleBtn); } catch {}
    }

    return {
      ok: true,
      syncedOfficial: true,
      verifiedDom,
      nativePinned: desiredPinned,
      items: finalItems
    };
  }


  function scheduleResourceScan(delayMs = 800) {
    scheduleRenderMessageTimestamps(Math.min(delayMs, 350));
    if (resourceScanTimer !== undefined) return;
    resourceScanTimer = setTimeout(() => {
      resourceScanTimer = undefined;
      ensureConversationContentObserver();
      let res = null;
      try { res = scanAndReportConversationResources(); } catch {}
      try { scanAndReportConversationBody(false, res); } catch {}
      try { scanAndReportSidebarConversations(false); } catch {}
    }, delayMs);
  }

  const dashboardExtractTimer = setInterval(() => {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    try { ensureSidebarObserver(); } catch {}
    try { ensureConversationContentObserver(); } catch {}
    try { extractDashboardJsonFromPage(); } catch {}
    let res = null;
    try { res = scanAndReportConversationResources(); } catch {}
    try { scanAndReportConversationBody(false, res); } catch {}
    try { scanAndReportSidebarConversations(false); } catch {}
    try { emitConversationLiveStatusIfChanged(); } catch {}
  }, 4000);

  const scrollDownExcludeSelector = "nav, bard-sidenav, side-navigation-content, [role='navigation'], header, [role='dialog'], [role='alertdialog'], mat-dialog-container, remy-confirmation-card, remy-confirmation-card-v2, input-area-v2, .input-area-container, model-response, message-content, .response-footer";
  const scrollDownLabelRe = /(?:下にスクロール|最下部(?:へ|まで)?(?:スクロール|移動)?|最新(?:へ|まで)?(?:スクロール|移動)|scroll\s+(?:to\s+)?(?:the\s+)?bottom|scroll\s+down|jump\s+to\s+(?:the\s+)?(?:bottom|latest))/i;
  const scrollDownAttrRe = /scroll[-_ ]?(?:to[-_ ]?)?(?:bottom|down)|jump[-_ ]?to[-_ ]?(?:bottom|latest)/i;
  const scrollDownIconRe = /^(?:arrow_downward|south|keyboard_arrow_down|expand_more)$/i;
  let scrollToLatestTimers = [];
  let scrollToLatestAbortCleanup = null;

  function cancelScheduledScrollToLatest() {
    for (const tid of scrollToLatestTimers) {
      clearTimeout(tid);
    }
    scrollToLatestTimers = [];
    if (typeof scrollToLatestAbortCleanup === "function") {
      try { scrollToLatestAbortCleanup(); } catch {}
      scrollToLatestAbortCleanup = null;
    }
  }

  function findChatScrollToBottomButton() {
    const mainScope = document.querySelector("chat-window, main, [role='main']");
    const root = mainScope || document.body;
    if (!root) return null;
    const buttons = Array.from(root.querySelectorAll("button"));
    for (const btn of buttons) {
      if (!isAvailable(btn)) continue;
      if (btn.closest?.(scrollDownExcludeSelector)) continue;
      const aria = (btn.getAttribute?.("aria-label") || "").replace(/\s+/g, " ").trim();
      const title = (btn.getAttribute?.("title") || "").replace(/\s+/g, " ").trim();
      const testId = (btn.getAttribute?.("data-test-id") || "").trim();
      const cls = (btn.getAttribute?.("class") || "").trim();
      if (
        scrollDownLabelRe.test(aria) ||
        scrollDownLabelRe.test(title) ||
        scrollDownAttrRe.test(testId) ||
        scrollDownAttrRe.test(cls)
      ) {
        return btn;
      }
      if (mainScope) {
        const iconEl = btn.querySelector?.("mat-icon, .google-symbols, .material-symbols-outlined, .material-icons");
        if (iconEl) {
          const iconName = (iconEl.getAttribute?.("fonticon") || iconEl.textContent || "").replace(/\s+/g, " ").trim();
          const cleanText = extractButtonLabelCandidates(btn)[0] || "";
          if (scrollDownIconRe.test(iconName) && (!cleanText || scrollDownLabelRe.test(cleanText) || scrollDownIconRe.test(cleanText))) {
            return btn;
          }
        }
      }
    }
    return null;
  }

  function findChatScrollContainer() {
    const explicit = document.querySelector(
      "infinite-scroller.chat-history, [data-test-id='chat-history-container'], chat-window infinite-scroller, main infinite-scroller, .chat-history-scroll-container"
    );
    if (explicit && (explicit.scrollHeight || 0) > (explicit.clientHeight || 0)) {
      return explicit;
    }
    const mainScope = document.querySelector("chat-window, main, [role='main']");
    if (mainScope) {
      const turns = mainScope.querySelectorAll("model-response, message-content, user-query");
      const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
      let cur = lastTurn?.parentElement || null;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (!cur.closest?.("nav, bard-sidenav, side-navigation-content, [role='navigation']") &&
            (cur.scrollHeight || 0) > (cur.clientHeight || 0) + 16) {
          return cur;
        }
        cur = cur.parentElement;
      }
      if ((mainScope.scrollHeight || 0) > (mainScope.clientHeight || 0) + 16) {
        return mainScope;
      }
    }
    return explicit || null;
  }

  function scrollChatToLatestOnce() {
    let clickedDownButton = false;
    let scrolledContainer = false;
    const downBtn = findChatScrollToBottomButton();
    if (downBtn) {
      try {
        downBtn.click();
        clickedDownButton = true;
      } catch {}
    }
    const scrollEl = findChatScrollContainer();
    if (scrollEl && (scrollEl.scrollHeight || 0) > (scrollEl.clientHeight || 0)) {
      const maxTop = scrollEl.scrollHeight;
      if ((scrollEl.scrollTop || 0) + (scrollEl.clientHeight || 0) < maxTop - 4) {
        try {
          if (typeof scrollEl.scrollTo === "function") {
            scrollEl.scrollTo({ top: maxTop, behavior: "instant" });
          }
        } catch {}
        try {
          scrollEl.scrollTop = maxTop;
          scrolledContainer = true;
        } catch {}
      }
    }
    if (!clickedDownButton && !scrolledContainer) {
      const mainScope = document.querySelector("chat-window, main, [role='main']");
      const turns = mainScope ? mainScope.querySelectorAll("model-response, message-content, user-query") : [];
      const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
      if (lastTurn && typeof lastTurn.scrollIntoView === "function") {
        try {
          lastTurn.scrollIntoView({ block: "end" });
          scrolledContainer = true;
        } catch {}
      }
    }
    return { ok: true, clickedDownButton, scrolledContainer };
  }

  function scheduleScrollChatToLatest(expectedCid = "") {
    cancelScheduledScrollToLatest();
    const targetCid = normalizeConversationId(expectedCid || "");
    const initial = scrollChatToLatestOnce();

    const onUserScrollIntent = (event) => {
      if (event?.type === "keydown") {
        if (!["ArrowUp", "PageUp", "Home"].includes(event.key)) return;
      }
      if (event?.type === "wheel" && typeof event.deltaY === "number" && event.deltaY >= 0) return;
      cancelScheduledScrollToLatest();
      if (activeHydrationWatchCleanup) { try { activeHydrationWatchCleanup(); } catch {} activeHydrationWatchCleanup = null; }
    };
    window.addEventListener("wheel", onUserScrollIntent, { passive: true, capture: true });
    window.addEventListener("touchmove", onUserScrollIntent, { passive: true, capture: true });
    window.addEventListener("keydown", onUserScrollIntent, true);
    scrollToLatestAbortCleanup = () => {
      window.removeEventListener("wheel", onUserScrollIntent, true);
      window.removeEventListener("touchmove", onUserScrollIntent, true);
      window.removeEventListener("keydown", onUserScrollIntent, true);
    };

    const delays = [160, 460, 950, 1600];
    delays.forEach((delay, idx) => {
      const tid = setTimeout(() => {
        if (targetCid) {
          const curCid = extractConversationId(location.href);
          if (curCid && curCid !== targetCid) {
            cancelScheduledScrollToLatest();
            return;
          }
        }
        scrollChatToLatestOnce();
        if (idx === delays.length - 1) {
          cancelScheduledScrollToLatest();
        }
      }, delay);
      scrollToLatestTimers.push(tid);
    });
    return initial;
  }

  function handleMessage(message, sender, respond) {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.source === "gemini-dashboard-sync" && message.type === "fill-sync-prompt") {
      const filled = fillGeminiPromptInput(String(message.prompt || ""));
      respond({ filled });
      return;
    }
    if (message?.source === "gemini-dashboard" && message.type === "monitor") {
      monitorRevision += 1;
      setDashboardMonitoring(message.enabled === true);
      respond(true);
      return;
    }
    if (message?.source === "gemini-auto-approval" &&
        (message.type === "config" || message.type === "heartbeat")) {
      stateUnavailableAttempts = new WeakMap();
      if (typeof message.isPatrolWorker === "boolean") {
        isPatrolWorkerTab = message.isPatrolWorker;
        if (isPatrolWorkerTab) patrolHibernating = false;
      }
      autoApprovalRevision += 1;
      if (message.config) setAutoApprovalConfig(message.config, true);
      else syncPageBridgeState(true);
      reportQuotaStatusIfChanged(false);
      if (isTargetConversation()) {
        if (message.type === "heartbeat") {
          keepBackgroundChatPinnedToBottom(true);
        }
        void evaluateAutoApproval();
        const isUnfocusedWin = typeof document.hasFocus === "function" && !document.hasFocus();
        if (message.type === "heartbeat" && (document.visibilityState !== "visible" || isPatrolWorkerTab || isUnfocusedWin) && heartbeatFollowupTimer === undefined) {
          heartbeatFollowupTimer = trackTimeout(() => {
            heartbeatFollowupTimer = undefined;
            if (isTargetConversation()) void evaluateAutoApproval();
          }, 180);
        }
      }
      respond(true);
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "quota-check") {
      respond(reportQuotaStatusIfChanged(true));
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "quota-resume") {
      void executeQuotaResume(message).then(respond, (error) => respond({ status: "error", detail: error.message }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "open-usage-modal") {
      respond(openUsageModalInPage());
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "sync-archived-ids") {
      const nextIds = Array.isArray(message.archivedIds) ? message.archivedIds : [];
      archivedConvIds.clear();
      for (const rawId of nextIds) {
        const norm = normalizeArchiveConvId(rawId);
        if (norm) archivedConvIds.add(norm);
      }
      archivedIdsLoaded = true;
      updateArchivedIdDynamicStyle();
      applyOfficialSidebarArchiveVisibility();
      respond({ ok: true, count: archivedConvIds.size });
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "toggle-sidebar-pin") {
      void toggleOfficialSidebarPin(message.id, message.pinned === true)
        .then(respond, (error) => respond({ ok: false, syncedOfficial: false, reason: error?.message || "error" }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "scan-sidebar-now") {
      void Promise.resolve()
        .then(() => scanAndReportSidebarConversations(true))
        .catch(() => {})
        .then(() => respond({ ok: true, url: location.href, sidebarCount: knownSidebarCache.size }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "force-sync-now") {
      void (async () => {
        await Promise.resolve().then(() => scanAndReportSidebarConversations(true)).catch(() => {});
        let res = null;
        try { res = scanAndReportConversationResources(); } catch {}
        await Promise.resolve().then(() => scanAndReportConversationBody(true, res)).catch(() => {});
        return { ok: true, url: location.href, sidebarCount: knownSidebarCache.size };
      })().then(respond, () => respond({ ok: false, url: location.href, sidebarCount: 0 }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "crawl-full-sidebar") {
      void crawlFullOfficialSidebar()
        .then(respond, (error) => respond({ ok: false, reason: error?.message || "error", items: [] }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "patrol-can-leave") {
      let hasActionableCard = false;
      let pendingCardCount = 0;
      const turboTarget = isTargetConversation();
      const currentCid = extractConversationId(location.href);
      if (turboTarget && (document.visibilityState !== "visible" || isPatrolWorkerTab)) {
        keepBackgroundChatPinnedToBottom(false);
      }
      for (const item of approvalCards()) {
        pendingCardCount += 1;
        if ((turboTarget ? item.knownLabel : !item.requiresPage) && canAttemptButton(item.allow)) {
          hasActionableCard = true;
        }
      }
      if (hasActionableCard && turboTarget) {
        void evaluateAutoApproval();
      }
      const isStreaming = isActiveChatThreadStreaming();
      const isHydratingFreshEntry = Boolean(
        turboTarget &&
        activeConvEntryWatch.cid &&
        activeConvEntryWatch.cid === currentCid &&
        (Date.now() - activeConvEntryWatch.enteredAt) < 4200 &&
        !hasRenderedTurnsInMain()
      );
      const elapsedSincePatrolNav = patrolNavState.startedAt > 0 ? (Date.now() - patrolNavState.startedAt) : Infinity;
      const isHydratingTurnSwap = Boolean(
        patrolNavState.targetCid &&
        currentCid === patrolNavState.targetCid &&
        patrolNavState.preNavTurnSig &&
        elapsedSincePatrolNav < 5500 &&
        captureRenderedTurnsSignature() === patrolNavState.preNavTurnSig
      );
      emitConversationLiveStatusIfChanged(pendingCardCount);
      respond({
        ok: true,
        busy: Boolean(evaluating || inFlightKeys.size > 0 || hasActionableCard || isHydratingFreshEntry || isHydratingTurnSwap),
        ...(isHydratingTurnSwap ? { reason: "hydrating-turn-swap" } : {}),
        streaming: isStreaming
      });
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "patrol-navigate") {
      isPatrolWorkerTab = message.isPatrolWorker !== false;
      patrolHibernating = false;
      clearPatrolNavigateTimers();
      resetApprovalAttemptLocks();
      if (message.config && typeof message.config === "object") {
        autoApprovalRevision += 1;
        autoApprovalConfig = normalizeAutoApprovalConfig(message.config);
      }
      // v4.20.1 の遅延回避のため wakeup イベントは飛ばさないが、裏タブ Angular Router 凍結を防ぐためアクティブ属性は SPA クリック前に即時セットする
      if (document.documentElement) {
        document.documentElement.setAttribute(gravityActiveAttr, "true");
        document.documentElement.setAttribute(activeAttr, "true");
      }
      const patrolTargetCid = normalizeConversationId(message.id || message.url || "");
      const currentCidBeforeNav = extractConversationId(location.href);
      patrolNavState = {
        targetCid: patrolTargetCid,
        preNavTurnSig: (patrolTargetCid && currentCidBeforeNav && patrolTargetCid !== currentCidBeforeNav)
          ? captureRenderedTurnsSignature()
          : "",
        startedAt: Date.now()
      };
      void performInPageSpaNavigation({
        targetId: message.id || "",
        targetUrl: message.url || "",
        replaceHistory: true,
        expectedTitle: "",
        verifyTimeoutMs: 560
      }).then((res) => {
        if (disposed || !isExtensionContextValid()) {
          dispose();
          return;
        }
        if (res?.ok) {
          syncObserver(false);
          for (const delay of [250, 700, 1500, 2800, 4500, 6200]) {
            const tid = trackTimeout(() => {
              patrolNavigateTimers.delete(tid);
              if (patrolTargetCid && extractConversationId(location.href) !== patrolTargetCid) return;
              syncPageBridgeState(true);
              keepBackgroundChatPinnedToBottom(false);
              if (isTargetConversation()) void evaluateAutoApproval();
            }, delay);
            if (tid !== undefined) patrolNavigateTimers.add(tid);
          }
        } else {
          syncObserver(true);
          syncPageBridgeState(true);
        }
        respond(res || { ok: false, reason: "no-response" });
      }).catch((err) => {
        syncObserver(true);
        syncPageBridgeState(true);
        respond({ ok: false, reason: err?.message || "patrol-spa-error" });
      });
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "human-spa-navigate") {
      const targetCid = normalizeConversationId(message.id || message.url || "");
      let preNavTurnSig = "";
      if (targetCid) {
        activeConvEntryWatch = { cid: targetCid, enteredAt: Date.now() };
      }
      void performInPageSpaNavigation({
        targetId: message.id || "",
        targetUrl: message.url || "",
        replaceHistory: false,
        expectedTitle: message.expectedTitle || "",
        verifyTimeoutMs: 550,
        onAfterClick: message.navId
          ? () => { if (!preNavTurnSig) preNavTurnSig = captureRenderedTurnsSignature(); }
          : null
      }).then((res) => {
        respond(res || { ok: false, reason: "no-response" });
        if (res?.ok) {
          if (message.navId && res.method !== "already-here") {
            scheduleHydrationTelemetry(targetCid, String(message.navId), preNavTurnSig);
          }
          if (message.scrollToBottom !== false) {
            trackTimeout(() => scheduleScrollChatToLatest(targetCid), 0);
          }
        }
      }).catch((err) => {
        respond({ ok: false, reason: err?.message || "human-spa-error" });
      });
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "check-self-improve-busy") {
      const busyState = getSelfImproveBusyState();
      const draft = readDraftText();
      respond({
        ok: true,
        cid: extractConversationId(location.href),
        busy: busyState.busy,
        busyReason: busyState.busyReason,
        hasUserDraft: Boolean(draft && !draft.startsWith("[GG-SMOOTH-REPORT")),
        hasEditor: Boolean(findPromptEditor())
      });
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "inject-self-improve-report") {
      void injectSelfImproveReportIntoComposer({
        targetCid: message.id || message.targetCid || "",
        promptText: message.promptText || "",
        autoSend: message.autoSend === true,
        triggerSource: message.triggerSource || "manual",
        preserveExistingDraft: message.preserveExistingDraft === true,
        preferredModel: typeof message.preferredModel === "string" ? message.preferredModel : ""
      }).then(respond, (err) => respond({ ok: false, reason: err?.message || "inject-error" }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "scroll-to-latest") {
      const targetCid = normalizeConversationId(message.id || message.url || "");
      respond(scheduleScrollChatToLatest(targetCid));
      return;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "verify-deleted-redirect") {
      const targetCid = normalizeConversationId(message.id || "");
      void (async () => {
        let sb = extractSidebarConversations();
        if (sb.length === 0) {
          for (let i = 0; i < 6 && sb.length === 0; i++) {
            await sleepMs(140);
            sb = extractSidebarConversations();
          }
        }
        const isRootApp = isRootGeminiAppLocation();
        const userClickedNewChat = (Date.now() - lastUserNewChatClickAt) <= 4500 || (Date.now() - lastUserHistoryNavAt) <= 4500;
        const inSidebar = Boolean(targetCid && sb.some((x) => x.id === targetCid));
        const hasBanner = hasDeletedOrNotFoundBanner();
        const explicitlyArmed = Boolean(targetCid && (pendingDeleteArmedMap.get(targetCid) || 0) > Date.now());
        const navRoot = resolveSidebarNavRoot();
        const scrollEl = findSidebarScrollContainer(navRoot);
        const unScrolled = !scrollEl || scrollEl.scrollTop <= 40;
        const watchedMatch = activeConvEntryWatch.cid === targetCid ? activeConvEntryWatch : null;
        const vanishedFromTopSidebar = Boolean(
          watchedMatch &&
          !watchedMatch.hadTurns &&
          watchedMatch.wasInTopSidebar &&
          unScrolled &&
          sb.length > 0 &&
          !inSidebar
        );
        const confirmedDeleted = Boolean(hasBanner || explicitlyArmed || vanishedFromTopSidebar);
        if (targetCid && isRootApp && !userClickedNewChat && confirmedDeleted) {
          reportedDeletedConvIds.add(targetCid);
          knownSidebarCache.delete(targetCid);
          lastSidebarCatalogFp = "";
        }
        return {
          ok: true,
          isRootApp,
          userClickedNewChat,
          sidebarLoaded: sb.length > 0,
          inSidebar,
          hasNotFoundBanner: hasBanner,
          confirmedDeleted
        };
      })().then(respond, () => respond({ ok: false }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "patrol-prepare-hibernate") {
      patrolHibernating = true;
      isPatrolWorkerTab = false;
      syncPageBridgeState(false);
      respond({ ok: true });
      return;
    }
    if (message?.source === "command-approval-popup" && message.type === "approve-from-panel" &&
        typeof sender.url === "string" && sender.url.split(/[?#]/)[0] === chrome.runtime.getURL("popup.html")) {
      respond(approveFromPanel(message));
      return;
    }
    if (message?.type === "pending-commands" && message.source === "command-approval-popup") {
      respond(currentState(true));
      return;
    }
    if (message?.type !== "status") return;
    if (message.source === "command-approval-popup" || message.source === "command-approval-reloader") {
      respond(currentState());
    }
  }

  function onVisibilityChangeForSidebar() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    if (document.visibilityState === "visible") {
      scheduleSidebarCatalogScan(60);
    }
  }

  function onWindowFocusForSidebar() {
    if (disposed || !isExtensionContextValid()) {
      dispose();
      return;
    }
    scheduleSidebarCatalogScan(60);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearPatrolNavigateTimers();
    for (const tid of trackedTimers) {
      clearTimeout(tid);
    }
    trackedTimers.clear();
    clearTimeout(timer);
    timer = undefined;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    clearTimeout(immediateEvalTimer);
    immediateEvalTimer = undefined;
    clearTimeout(deleteModalCheckTimer);
    deleteModalCheckTimer = undefined;
    clearTimeout(heartbeatFollowupTimer);
    heartbeatFollowupTimer = undefined;
    clearTimeout(virtualScrollFollowupTimer);
    virtualScrollFollowupTimer = undefined;
    clearTimeout(sidebarScanDebounceTimer);
    sidebarScanDebounceTimer = undefined;
    clearTimeout(resourceScanTimer);
    resourceScanTimer = undefined;
    clearTimeout(msgTsRenderTimer);
    msgTsRenderTimer = undefined;
    clearTimeout(msgTsPersistTimer);
    msgTsPersistTimer = undefined;
    if (fallbackScanInterval !== undefined) {
      clearInterval(fallbackScanInterval);
      fallbackScanInterval = undefined;
    }
    clearInterval(dashboardExtractTimer);
    if (typeof activeHydrationWatchCleanup === "function") {
      try { activeHydrationWatchCleanup(); } catch {}
      activeHydrationWatchCleanup = null;
    }
    setDashboardMonitoring(false);
    setAutoApprovalConfig(null, false);
    try { observer?.disconnect(); } catch {}
    try { sidebarObserver?.disconnect(); } catch {}
    try { sidebarBootObserver?.disconnect(); } catch {}
    try { conversationContentObserver?.disconnect(); } catch {}
    for (const [, entry] of pendingSpaNavRequests) {
      try { entry.resolve({ ok: false, reason: "disposed" }); } catch {}
    }
    pendingSpaNavRequests.clear();
    window.removeEventListener("message", onPageBridgeRpcMessage);
    document.removeEventListener("click", handleOfficialSidebarClick, true);
    document.removeEventListener("pointerdown", onDocumentPointerDownForDeleteSync, true);
    document.removeEventListener("click", onDocumentClickForDeleteSync, true);
    clearActiveDeleteCountdown("");
    cancelScheduledScrollToLatest();
    window.removeEventListener("popstate", onUrlChanged);
    window.removeEventListener("popstate", onPopStateForHistoryNav);
    window.removeEventListener("keydown", onGlobalKeyDown, true);
    window.removeEventListener("wheel", onGlobalUserScrollIntent, true);
    window.removeEventListener("touchmove", onGlobalUserScrollIntent, true);
    window.removeEventListener("keydown", onGlobalUserScrollIntent, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    document.removeEventListener("visibilitychange", onVisibilityChangeForSidebar);
    window.removeEventListener("focus", onWindowFocusForSidebar);
    globalThis.navigation?.removeEventListener("navigatesuccess", onUrlChanged);
    try {
      chrome.runtime.onMessage.removeListener(handleMessage);
    } catch {
      // 旧コンテキストは拡張の再読み込みで無効化される。
    }
    try {
      chrome.storage?.onChanged?.removeListener(onStorageChangedForArchive);
    } catch {}
  }

  globalThis[instanceKey] = {
    version,
    isAlive() {
      if (disposed || !isExtensionContextValid()) return false;
      try {
        return chrome.runtime.getManifest().version === version;
      } catch {
        return false;
      }
    },
    dispose
  };
  chrome.runtime.onMessage.addListener(handleMessage);
  try {
    chrome.storage?.onChanged?.addListener(onStorageChangedForArchive);
  } catch {}
  window.addEventListener("popstate", onUrlChanged);
  window.addEventListener("keydown", onGlobalKeyDown, true);
  document.addEventListener("visibilitychange", onVisibilityChange);
  globalThis.navigation?.addEventListener("navigatesuccess", onUrlChanged);
  void safeRuntimeSendMessage({ source: "gemini-dashboard-content", type: "settings" })
    .then((enabled) => { if (!disposed && monitorRevision === 0) setDashboardMonitoring(enabled === true); });
  void sendRuntimeMessageWithWakeRetry({ source: "gemini-auto-approval-content", type: "get-config" })
    .then((config) => {
      if (disposed || !isExtensionContextValid()) {
        dispose();
        return;
      }
      if (autoApprovalRevision === 0 && config && typeof config === "object") {
        if (typeof config.isPatrolWorker === "boolean") {
          isPatrolWorkerTab = config.isPatrolWorker;
          if (isPatrolWorkerTab) patrolHibernating = false;
        }
        autoApprovalRevision += 1;
        setAutoApprovalConfig(config, true);
      }
    }).catch(() => {});
  ensureSidebarObserver();
  void loadArchivedConvIdsFromStorage();
  ensureConversationContentObserver();
  if (activeConvEntryWatch.cid) {
    scheduleNotFoundCheckForConversation(activeConvEntryWatch.cid);
  }
  document.addEventListener("visibilitychange", onVisibilityChangeForSidebar);
  window.addEventListener("focus", onWindowFocusForSidebar);
  window.addEventListener("wheel", onGlobalUserScrollIntent, { passive: true, capture: true });
  window.addEventListener("touchmove", onGlobalUserScrollIntent, { passive: true, capture: true });
  window.addEventListener("keydown", onGlobalUserScrollIntent, true);
  scheduleSidebarCatalogScan(150);
  scheduleResourceScan(600);
  void loadMessageTimestampStore();
})();
