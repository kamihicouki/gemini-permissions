(() => {
  const instanceKey = "__geminiCommandApproval";
  const version = chrome.runtime.getManifest().version;
  const previous = globalThis[instanceKey];
  if (previous?.version === version && previous.isAlive()) return;
  previous?.dispose();

  const cardIds = new WeakMap();
  const sentApprovals = new WeakSet();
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
  let fallbackScanInterval;
  let microtaskScheduled = false;
  let lastObservedHref = location.href;
  let lastStatus;
  let evaluating = false;
  let pendingEvaluate = false;
  const observer = new MutationObserver(onDomMutation);

  function currentUrl() {
    return /^(?:\/u\/\d+)?\/app\/[^/]+\/?$/.test(location.pathname) ? location.href : null;
  }

  function extractConversationId(value) {
    if (typeof value !== "string" || !URL.canParse(value)) return "";
    const match = new URL(value).pathname.match(/^(?:\/u\/\d+)?\/app\/([^/?#]+)\/?$/);
    return match ? match[1] : "";
  }

  function isTargetConversation() {
    if (!autoApprovalConfig || autoApprovalConfig.masterPaused) return false;
    const cid = extractConversationId(currentUrl());
    if (!cid || !Array.isArray(autoApprovalConfig.targets)) return false;
    return autoApprovalConfig.targets.some((target) => target?.id === cid && target.watching === true);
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
          void evaluateAutoApproval();
        }
      }, 2500);
    } else if (!shouldPoll && fallbackScanInterval !== undefined) {
      clearInterval(fallbackScanInterval);
      fallbackScanInterval = undefined;
    }
  }

  function syncObserver() {
    const active = dashboardMonitoring || isTargetConversation();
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
    }
  }

  function onUrlChanged() {
    lastObservedHref = location.href;
    lastStatus = undefined;
    syncObserver();
    scheduleReport();
  }

  function onVisibilityChange() {
    if (dashboardMonitoring || isTargetConversation()) {
      scheduleReport();
    }
  }

  function onDomMutation() {
    if (location.href !== lastObservedHref) {
      onUrlChanged();
      return;
    }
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

  function scheduleReport() {
    const targetActive = isTargetConversation();
    const active = dashboardMonitoring || targetActive;
    if (!active) return;

    // バックグラウンドタブでは setTimeout が Chrome にスロットリングされるため、
    // Mutation 検知直後のマイクロタスクでも即座に自動承認判定を走らせる。
    if (targetActive && document.visibilityState !== "visible") {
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

  function recordApproval(event) {
    if (!event.isTrusted) return;
    const button = event.target instanceof Element && event.target.closest("button");
    const card = button && button.closest("remy-confirmation-card-v2.draft-approval");
    if (!card || !isAvailable(button)) return;
    const section = only(card, "gem-banner > section.gem-banner-container");
    if (!section || only(section, ".button-group > gem-button.primary-button button") !== button) return;
    const command = only(section, ".detail-body code")?.textContent;
    logApproval(currentUrl(), command);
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
    syncObserver();
  }

  function setAutoApprovalConfig(next) {
    autoApprovalConfig = next && typeof next === "object"
      ? {
          masterPaused: next.masterPaused === true,
          targets: Array.isArray(next.targets) ? next.targets : []
        }
      : { masterPaused: false, targets: [] };
    syncObserver();
  }

  function only(root, selector) {
    const elements = root.querySelectorAll(selector);
    return elements.length === 1 ? elements[0] : null;
  }

  function isAvailable(button) {
    // バックグラウンド（非表示）タブでは Chromium が CSS / Web Animations API の
    // フェードイン（opacity: 0 → 1）を t=0 で凍結するため、非表示時は opacityProperty を除外し、
    // display:none / content-visibility:hidden / visibility:hidden / disabled / inert 等で厳密に判定する。
    return Boolean(button) &&
      !button.closest("[hidden], [inert], [aria-disabled='true']") &&
      !button.matches(":disabled") &&
      button.checkVisibility({
        visibilityProperty: true,
        opacityProperty: document.visibilityState === "visible"
      });
  }

  function extractResponseInfo(cardElement) {
    const container = cardElement.closest(
      "[id^='model-response-message-content'], [data-message-id], [data-response-id], model-response[id], message-content[id]"
    );
    if (container) {
      const responseId = container.getAttribute("data-message-id") ||
        container.getAttribute("data-response-id") ||
        container.id ||
        "";
      if (responseId) {
        const cards = Array.from(container.querySelectorAll("remy-confirmation-card-v2.draft-approval"));
        const cardIndex = cards.indexOf(cardElement);
        return { responseId, cardIndex: cardIndex >= 0 ? cardIndex : 0 };
      }
    }
    const allCards = Array.from(document.querySelectorAll("remy-confirmation-card-v2.draft-approval"));
    const globalIndex = allCards.indexOf(cardElement);
    return { responseId: "fallback-card", cardIndex: globalIndex >= 0 ? globalIndex : 0 };
  }

  function inspectCardElement(element) {
    const section = only(element, "gem-banner > section.gem-banner-container");
    if (!section) return null;
    const group = only(section, ".button-group");
    if (!group) return null;
    const allow = only(group, ":scope > gem-button.primary-button button");
    const reject = only(group, ":scope > gem-button.secondary-button button");
    if (!isAvailable(allow) || !isAvailable(reject)) return null;

    const codeElement = only(section, ".detail-body code");
    const rawCommand = codeElement?.textContent ?? "";
    const command = rawCommand.trim();
    const label = (allow.getAttribute("aria-label") || allow.textContent).trim();
    const knownLabel = /^(?:allow|許可|許可する)$/i.test(label);
    const flagged = /flagged as potentially unsafe|安全でない可能性|危険な操作として/i.test(section.textContent);
    return { element, section, allow, reject, rawCommand, command, knownLabel, flagged };
  }

  function* approvalCards() {
    for (const element of document.querySelectorAll("remy-confirmation-card-v2.draft-approval")) {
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
        requiresPage: !inspected.knownLabel || inspected.flagged || sentApprovals.has(inspected.allow)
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
        }
        return;
      }

      // クリック直前の再確認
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
      if (!recheck || !recheck.knownLabel || sentApprovals.has(recheck.allow)) {
        await reportDecision({
          outcome: "held",
          reason: "changed-before-click",
          detail: "クリック直前の再確認でボタンが有効でなくなったため保留しました。",
          url: liveUrl,
          command: recheck?.command || initialCommand,
          cardKey
        });
        return;
      }

      sentApprovals.add(recheck.allow);
      recheck.allow.click();
      logApproval(liveUrl, recheck.command);

      const changed = await waitForCardTransition(element, recheck.allow, 2000);
      if (changed) {
        await reportDecision({
          outcome: "click-accepted",
          reason: "approved",
          detail: "［許可］をクリックし、カードの受付変化を確認しました（コマンド実行の成否は別です）。",
          url: liveUrl,
          command: recheck.command,
          cardKey
        });
      } else {
        await reportDecision({
          outcome: "click-unconfirmed",
          reason: "state-unchanged",
          detail: "［許可］をクリックしましたが、カードの状態変化を確認できませんでした（二重押下防止のため再試行しません）。",
          url: liveUrl,
          command: recheck.command,
          cardKey
        });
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

      for (const element of document.querySelectorAll("remy-confirmation-card-v2.draft-approval")) {
        const inspected = inspectCardElement(element);
        if (!inspected || sentApprovals.has(inspected.allow)) continue;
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
        await processMatchedCard(element, inspected.command, url, conversationId);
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
      sentApprovals.add(allow);
      // パネルの利用者が選んだ、このカードの操作だけを転送する。
      allow.click();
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
      if (message.config) setAutoApprovalConfig(message.config);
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
      setAutoApprovalConfig(null);
      if (fallbackScanInterval !== undefined) {
        clearInterval(fallbackScanInterval);
        fallbackScanInterval = undefined;
      }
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
    .then((config) => { if (autoApprovalRevision === 0 && config) setAutoApprovalConfig(config); }).catch(() => {});
})();
