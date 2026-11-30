(() => {
  const instanceKey = "__geminiCommandApproval";
  const version = chrome.runtime.getManifest().version;
  const previous = globalThis[instanceKey];
  if (previous?.version === version && previous.isAlive()) return;
  previous?.dispose();

  const activeAttr = "data-gemini-permissions-active";
  const wakeupEventName = "gemini-permissions:wakeup";
  const allowLabelPattern = /^(?:allow|許可|許可する|承認|承認する|実行|実行する)$/i;
  const rejectLabelPattern = /^(?:reject|deny|cancel|拒否|拒否する|キャンセル|却下)$/i;
  const retryCooldownMs = 800;
  const maxUnconfirmedRetries = 4;

  const cardIds = new WeakMap();
  const approvedButtons = new WeakSet();
  const unconfirmedAttempts = new WeakMap();
  const reportedHeldReasons = new WeakMap();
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
  let lastObservedHref = location.href;
  let lastStatus;
  let evaluating = false;
  let pendingEvaluate = false;
  const observer = new MutationObserver(onDomMutation);

  function currentUrl() {
    return /^(?:\/u\/\d+)?\/app\/[A-Za-z0-9_-]+(?:\/|$)/.test(location.pathname) ? location.href : null;
  }

  function extractConversationId(value) {
    if (typeof value !== "string" || !URL.canParse(value)) return "";
    const match = new URL(value).pathname.match(/^(?:\/u\/\d+)?\/app\/([A-Za-z0-9_-]+)(?:\/|$)/);
    return match ? match[1] : "";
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

  function syncPageBridgeState(sendWakeup = false) {
    const active = isTargetConversation();
    if (document.documentElement) {
      document.documentElement.setAttribute(activeAttr, active ? "true" : "false");
    }
    if (active && sendWakeup) {
      window.dispatchEvent(new CustomEvent(wakeupEventName));
    }
  }

  function syncFallbackScanner() {
    const shouldPoll = isTargetConversation();
    if (shouldPoll && fallbackScanInterval === undefined) {
      fallbackScanInterval = setInterval(() => {
        if (location.href !== lastObservedHref) {
          onUrlChanged();
          return;
        }
        if (isTargetConversation()) {
          window.dispatchEvent(new CustomEvent(wakeupEventName));
          void evaluateAutoApproval();
        }
      }, 800);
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
    const active = dashboardMonitoring || targetActive || hasAnyWatchedConversation();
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
      clearTimeout(timer);
      timer = undefined;
      clearTimeout(retryTimer);
      retryTimer = undefined;
    }
  }

  function onUrlChanged() {
    lastObservedHref = location.href;
    lastStatus = undefined;
    syncObserver(true);
    scheduleReport();
  }

  function onVisibilityChange() {
    if (dashboardMonitoring || isTargetConversation()) {
      scheduleReport();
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

  function onDomMutation(mutations) {
    if (location.href !== lastObservedHref) {
      onUrlChanged();
      return;
    }
    maybeSignalWatchedTabsWakeup(mutations);
    scheduleReport();
  }

  function scheduleImmediateAutoApproval() {
    if (microtaskScheduled || !isTargetConversation()) return;
    microtaskScheduled = true;
    queueMicrotask(() => {
      microtaskScheduled = false;
      if (isTargetConversation()) {
        void evaluateAutoApproval();
      }
    });
  }

  function scheduleDelayedRetry(delayMs = retryCooldownMs + 150) {
    if (retryTimer !== undefined || !isTargetConversation()) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      if (isTargetConversation()) {
        window.dispatchEvent(new CustomEvent(wakeupEventName));
        void evaluateAutoApproval();
      }
    }, delayMs);
  }

  function scheduleReport() {
    const targetActive = isTargetConversation();
    const active = dashboardMonitoring || targetActive;
    if (!active) return;

    if (targetActive) {
      scheduleImmediateAutoApproval();
    }

    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (dashboardMonitoring) {
        const state = currentState();
        const status = state.multiple ? "multiple" : state.card ? "pending" : "idle";
        const key = JSON.stringify([state.url, status]);
        if (state.url && key !== lastStatus) {
          lastStatus = key;
          void chrome.runtime.sendMessage({ source: "gemini-dashboard-content", url: state.url, status })
            .catch(() => { if (lastStatus === key) lastStatus = undefined; });
        }
      }
      if (isTargetConversation()) {
        void evaluateAutoApproval();
      }
    }, 75);
  }

  function buttonLabel(button) {
    return (button?.getAttribute("aria-label") || button?.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function only(root, selector) {
    const elements = root.querySelectorAll(selector);
    return elements.length === 1 ? elements[0] : null;
  }

  function isAvailable(button) {
    return Boolean(button) &&
      !button.closest("[hidden], [inert], [aria-disabled='true']") &&
      !button.matches(":disabled") &&
      button.checkVisibility({
        visibilityProperty: true
      });
  }

  // センシティブ操作／ネットワーク確認カード（拒否が上・許可が下、primary/secondary 入れ替わり等）を含む全パターンでボタンを解決
  function resolveCardButtons(section) {
    const group = section.querySelector(".button-group") || section;
    const candidates = Array.from(group.querySelectorAll(":scope > gem-button button, :scope > button, gem-button button"))
      .filter((btn, idx, arr) => arr.indexOf(btn) === idx && isAvailable(btn));
    if (candidates.length < 2) return null;

    const allowMatches = candidates.filter((btn) => allowLabelPattern.test(buttonLabel(btn)));
    const rejectMatches = candidates.filter((btn) => rejectLabelPattern.test(buttonLabel(btn)));
    if (allowMatches.length === 1 && rejectMatches.length >= 1 && !rejectMatches.includes(allowMatches[0])) {
      return {
        allow: allowMatches[0],
        reject: rejectMatches[0],
        knownLabel: true
      };
    }

    if (group.classList?.contains("button-group")) {
      const primary = only(group, ":scope > gem-button.primary-button button");
      const secondary = only(group, ":scope > gem-button.secondary-button button");
      if (isAvailable(primary) && isAvailable(secondary) && primary !== secondary) {
        return {
          allow: primary,
          reject: secondary,
          knownLabel: allowLabelPattern.test(buttonLabel(primary))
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

  function setAutoApprovalConfig(next, wakeup = false) {
    autoApprovalConfig = next && typeof next === "object"
      ? {
          masterPaused: next.masterPaused === true,
          targets: Array.isArray(next.targets) ? next.targets : []
        }
      : { masterPaused: false, targets: [] };
    syncObserver(wakeup);
  }

  // 承認済みカード（.draft-approval が外れた要素）も含めて数えることで、同一ターン内の2枚目以降のインデックスずれ・衝突を防ぐ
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
        const cardIndex = cardsInTurn.indexOf(cardElement);
        return { responseId, cardIndex: cardIndex >= 0 ? cardIndex : 0 };
      }
    }
    const allCards = Array.from(document.querySelectorAll(allCardSelector));
    const globalIndex = allCards.indexOf(cardElement);
    return { responseId: "doc-cards", cardIndex: globalIndex >= 0 ? globalIndex : 0 };
  }

  function inspectCardElement(element) {
    const section = only(element, "gem-banner > section.gem-banner-container") ||
      element.querySelector("section.gem-banner-container") ||
      element;
    if (!section) return null;

    const resolved = resolveCardButtons(section);
    if (!resolved) return null;

    const rawCommand = extractCommandText(section);
    const command = rawCommand.trim();
    const flagged = /flagged as potentially unsafe|安全でない可能性|危険な操作として|センシティブと思われる操作|ネットワーク アクセスが必要なコマンド/i.test(
      element.textContent || ""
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
    if (approvedButtons.has(allow)) return false;
    const prev = unconfirmedAttempts.get(allow);
    if (!prev) return true;
    if (prev.count >= maxUnconfirmedRetries) return false;
    return (Date.now() - prev.lastAt) >= retryCooldownMs;
  }

  function triggerRealisticApprovalClick(allow) {
    const eventInit = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons: 1 };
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
    for (const element of document.querySelectorAll("remy-confirmation-card-v2.draft-approval, remy-confirmation-card.draft-approval")) {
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
        requiresPage: !inspected.knownLabel || inspected.flagged || approvedButtons.has(inspected.allow)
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
    return chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "report-decision",
      at: Date.now(),
      ...payload
    }).catch(() => null);
  }

  function reportHeldOnce(element, reason, detail, url, command) {
    if (reportedHeldReasons.get(element) === reason) return;
    reportedHeldReasons.set(element, reason);
    void reportDecision({ outcome: "held", reason, detail, url, command, cardKey: null });
  }

  function hasCardTransitioned(element, allow) {
    return !element.isConnected ||
      !element.classList.contains("draft-approval") ||
      !isAvailable(allow);
  }

  function waitForCardTransition(element, allow, timeoutMs = 2000) {
    if (hasCardTransitioned(element, allow)) return Promise.resolve(true);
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
        if (hasCardTransitioned(element, allow)) done(true);
      };
      const transitionObserver = new MutationObserver(check);
      transitionObserver.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: observedAttributes
      });
      const timeoutId = setTimeout(() => done(hasCardTransitioned(element, allow)), timeoutMs);
    });
  }

  async function processMatchedCard(element, initialCommand, url, conversationId) {
    const responseInfo = extractResponseInfo(element);
    const cardKey = `${conversationId}::${responseInfo.responseId}::${responseInfo.cardIndex}::${initialCommand}`;
    if (inFlightKeys.has(cardKey)) return;
    inFlightKeys.add(cardKey);

    try {
      const claimResult = await chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "claim",
        conversationId,
        cardKey,
        command: initialCommand
      }).catch(() => ({ granted: false, reason: "state-unavailable" }));

      if (!claimResult?.granted) {
        if (claimResult?.reason === "state-unavailable") {
          reportHeldOnce(
            element,
            "state-unavailable",
            "処理済み状態を確認できないため、自動承認を保留しました。",
            url,
            initialCommand
          );
        } else if (claimResult?.reason === "retry-cooldown" || claimResult?.reason === "in-flight") {
          scheduleDelayedRetry(claimResult.retryAfterMs ?? retryCooldownMs);
        }
        return;
      }

      const liveUrl = currentUrl();
      if (!isTargetConversation() || !liveUrl || !element.isConnected) {
        await reportDecision({
          outcome: "held",
          reason: "changed-before-click",
          detail: "クリック直前の再確認で対象状態が変化したため保留しました。",
          url: liveUrl || url,
          command: initialCommand,
          cardKey
        });
        return;
      }

      const recheck = inspectCardElement(element);
      if (!recheck || !recheck.knownLabel || !canAttemptButton(recheck.allow)) {
        await reportDecision({
          outcome: "held",
          reason: "changed-before-click",
          detail: "クリック直前の再確認でボタン状態が変化したため保留しました。",
          url: liveUrl,
          command: recheck?.command || initialCommand,
          cardKey
        });
        return;
      }

      triggerRealisticApprovalClick(recheck.allow);
      logApproval(liveUrl, recheck.command);

      const changed = await waitForCardTransition(element, recheck.allow, 900);
      if (changed) {
        approvedButtons.add(recheck.allow);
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
            : "［許可］をクリックしましたがカードの状態変化を確認できませんでした（再試行上限に達したため停止しました）。",
          url: liveUrl,
          command: recheck.command,
          cardKey
        });
        if (nextCount < maxUnconfirmedRetries) {
          scheduleDelayedRetry(retryCooldownMs + 150);
        }
      }
      scheduleReport();
    } finally {
      inFlightKeys.delete(cardKey);
    }
  }

  async function evaluateAutoApproval() {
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

      const cards = document.querySelectorAll(
        "remy-confirmation-card-v2.draft-approval, remy-confirmation-card.draft-approval"
      );
      for (const element of cards) {
        const inspected = inspectCardElement(element);
        if (!inspected) continue;
        if (!canAttemptButton(inspected.allow)) {
          const attempt = unconfirmedAttempts.get(inspected.allow);
          if (attempt && attempt.count < maxUnconfirmedRetries) {
            scheduleDelayedRetry(Math.max(250, retryCooldownMs - (Date.now() - attempt.lastAt) + 100));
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
        await processMatchedCard(element, inspected.command || "command-approval", url, conversationId);
      }
    } finally {
      evaluating = false;
      if (pendingEvaluate) {
        pendingEvaluate = false;
        void evaluateAutoApproval();
      }
    }
  }

  function approveFromPanel(message) {
    const url = currentUrl();
    if (!url || url !== message.url) return { status: "changed" };
    for (const { card, allow, requiresPage } of approvalCards()) {
      if (card.id !== message.cardId) continue;
      if (card.command !== message.command) return { status: "changed" };
      if (requiresPage) return { status: "page-required" };
      approvedButtons.add(allow);
      triggerRealisticApprovalClick(allow);
      logApproval(url, card.command);
      scheduleReport();
      return { status: "sent" };
    }
    return { status: "changed" };
  }

  function handleMessage(message, sender, respond) {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.source === "gemini-dashboard" && message.type === "monitor") {
      monitorRevision += 1;
      setDashboardMonitoring(message.enabled === true);
      respond(true);
      return;
    }
    if (message?.source === "gemini-auto-approval" &&
        (message.type === "config" || message.type === "heartbeat")) {
      autoApprovalRevision += 1;
      if (message.config) setAutoApprovalConfig(message.config, true);
      else syncPageBridgeState(true);
      if (isTargetConversation()) void evaluateAutoApproval();
      respond(true);
      return;
    }
    if (message?.source === "command-approval-popup" && message.type === "approve-from-panel" &&
        sender.url === chrome.runtime.getURL("popup.html")) {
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

  globalThis[instanceKey] = {
    version,
    isAlive() {
      try {
        return chrome.runtime.getManifest().version === version;
      } catch {
        return false;
      }
    },
    dispose() {
      setDashboardMonitoring(false);
      setAutoApprovalConfig(null, false);
      if (fallbackScanInterval !== undefined) {
        clearInterval(fallbackScanInterval);
        fallbackScanInterval = undefined;
      }
      clearTimeout(retryTimer);
      retryTimer = undefined;
      window.removeEventListener("popstate", onUrlChanged);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      globalThis.navigation?.removeEventListener("navigatesuccess", onUrlChanged);
      try {
        chrome.runtime.onMessage.removeListener(handleMessage);
      } catch {
        // 旧コンテキストは拡張の再読み込みで無効化される。
      }
    }
  };
  chrome.runtime.onMessage.addListener(handleMessage);
  window.addEventListener("popstate", onUrlChanged);
  document.addEventListener("visibilitychange", onVisibilityChange);
  globalThis.navigation?.addEventListener("navigatesuccess", onUrlChanged);
  void chrome.runtime.sendMessage({ source: "gemini-dashboard-content", type: "settings" })
    .then((enabled) => { if (monitorRevision === 0) setDashboardMonitoring(enabled === true); }).catch(() => {});
  void chrome.runtime.sendMessage({ source: "gemini-auto-approval-content", type: "get-config" })
    .then((config) => { if (autoApprovalRevision === 0 && config) setAutoApprovalConfig(config, true); }).catch(() => {});
})();
