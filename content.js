(() => {
  const instanceKey = "__geminiCommandApproval";
  const version = chrome.runtime.getManifest().version;
  const previous = globalThis[instanceKey];
  if (previous?.version === version && previous.isAlive()) return;
  previous?.dispose();

  const activeAttr = "data-gemini-permissions-active";
  const wakeupEventName = "gemini-permissions:wakeup";
  const allowLabelPattern = /^(?:allow|allow\s+once|confirm|許可|許可する|1回だけ許可|承認|承認する|実行|実行する)$/i;
  const rejectLabelPattern = /^(?:reject|deny|cancel|decline|disallow|don't\s+allow|do\s+not\s+allow|拒否|拒否する|許可しない|不許可|承認しない|実行しない|続行しない|キャンセル|却下)$/i;
  const retryCooldownMs = 800;
  const maxUnconfirmedRetries = 4;

  const cardIds = new WeakMap();
  const approvedButtons = new WeakSet();
  const notifiedPendingCards = new WeakSet();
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
  let resourceScanTimer;
  const lastResourceFingerprints = new Map();
  const lastBodyFingerprints = new Map();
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
      clearTimeout(timer);
      timer = undefined;
      clearTimeout(retryTimer);
      retryTimer = undefined;
      clearTimeout(resourceScanTimer);
      resourceScanTimer = undefined;
      clearInterval(dashboardExtractTimer);
    }
  }

  function onUrlChanged() {
    lastObservedHref = location.href;
    lastStatus = undefined;
    syncObserver(true);
    scheduleReport();
    scheduleResourceScan(600);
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
    checkDeleteConfirmationModal();
    scheduleReport();
    scheduleResourceScan(1400);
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
      reportQuotaStatusIfChanged(false);
      // 新規の承認待ちカードが出現したらサウンド通知キューを送信（同一カードは1回のみ）
      for (const el of collectPendingConfirmationCards()) {
        if (notifiedPendingCards.has(el)) continue;
        const inspected = inspectCardElement(el);
        if (!inspected) continue;
        notifiedPendingCards.add(el);
        void chrome.runtime.sendMessage({
          source: "gemini-auto-approval-content",
          type: "pending-detected",
          url: currentUrl() || location.href,
          conversationId: extractConversationId(currentUrl() || location.href),
          isTurbo: isTargetConversation()
        }).catch(() => {});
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

  function matchesButtonPattern(button, pattern) {
    if (!button) return false;
    const text = (button.textContent || "").replace(/\s+/g, " ").trim();
    if (text && pattern.test(text)) return true;
    const aria = (button.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    return Boolean(aria && pattern.test(aria));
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

  const genericToolConfirmHintRe = /(?:allow\s+gemini\s+to|allow\s+access|do\s+you\s+want\s+to\s+(?:continue|proceed|allow)|on\s+your\s+machine|run\s+[a-z0-9_.-]+\?|execute|permission|google\s+drive|gmail|google\s+calendar|google\s+docs|google\s+sheets|workspace|確認|許可しますか|許可を求める|続行してもよろしいですか|実行しますか|マシン上|ローカル|ツール|コマンド|\{"[a-z0-9_.-]+":)/i;

  function collectPendingConfirmationCards() {
    const result = [];
    const seen = new Set();

    // 1. 従来の remy-confirmation-card（最優先）
    for (const el of document.querySelectorAll("remy-confirmation-card-v2.draft-approval, remy-confirmation-card.draft-approval")) {
      if (!seen.has(el)) {
        seen.add(el);
        result.push(el);
      }
    }

    // 2. ローカル／デスクトップ MCP ツール確認カード等の汎用検出（例: "Run git_push?" + Cancel / Allow）
    const root = document.body;
    if (!root) return result;

    const allButtons = root.querySelectorAll("button");
    for (const btn of allButtons) {
      if (!isAvailable(btn)) continue;
      if (btn.closest("nav, bard-sidenav, side-navigation-content, [role='navigation'], mat-dialog-container, [role='dialog'], #gp-model-effort-bar")) continue;
      if (!matchesButtonPattern(btn, allowLabelPattern)) continue;
      // すでに Phase 1 で検出したカード内のボタンならスキップ
      let alreadyCovered = false;
      for (const existing of seen) {
        if (existing.contains(btn)) { alreadyCovered = true; break; }
      }
      if (alreadyCovered) continue;

      // 最大 8 階層上へ辿り、ペアとなる Cancel/Deny/許可しない ボタンを含む最小の確認カードコンテナを特定
      let container = btn.parentElement;
      let matchedCard = null;
      for (let depth = 0; depth < 8 && container && container !== root && container !== document.body; depth++) {
        const innerBtns = Array.from(container.querySelectorAll("button")).filter((b) => isAvailable(b));
        const hasReject = innerBtns.some((b) => b !== btn && matchesButtonPattern(b, rejectLabelPattern));
        if (hasReject) {
          // ボタン数が過剰でないコンパクトな確認カードであることを確認
          if (innerBtns.length >= 2 && innerBtns.length <= 6) {
            const rect = container.getBoundingClientRect();
            const txt = (container.textContent || "").trim();
            if (rect.height >= 48 && rect.height <= 680 && txt.length >= 12 && txt.length <= 3500) {
              // テキストが十分にある親カード層（タイトルや引数を含む層）まで 1〜2 段だけ広げる
              let best = container;
              if (txt.length < 40 && container.parentElement && container.parentElement !== root) {
                const pRect = container.parentElement.getBoundingClientRect();
                const pBtns = Array.from(container.parentElement.querySelectorAll("button")).filter((b) => isAvailable(b));
                if (pRect.height <= 680 && pBtns.length <= 6) {
                  best = container.parentElement;
                }
              }
              const bestTxt = (best.textContent || "").trim();
              if (genericToolConfirmHintRe.test(bestTxt) || best.tagName.includes("-")) {
                matchedCard = best;
              }
            }
          }
          if (matchedCard) break;
        }
        container = container.parentElement;
      }

      if (matchedCard && !seen.has(matchedCard)) {
        seen.add(matchedCard);
        result.push(matchedCard);
      }
    }
    return result;
  }

  // センシティブ操作／ネットワーク確認カード・ローカル MCP ツール確認カードを含む全パターンでボタンを解決
  function resolveCardButtons(section) {
    const group = section.querySelector(".button-group") || section;
    let candidates = Array.from(group.querySelectorAll(":scope > gem-button button, :scope > button, gem-button button"))
      .filter((btn, idx, arr) => arr.indexOf(btn) === idx && isAvailable(btn));
    if (candidates.length < 2) {
      candidates = Array.from(section.querySelectorAll("button"))
        .filter((btn, idx, arr) => arr.indexOf(btn) === idx && isAvailable(btn));
    }
    if (candidates.length < 2) return null;

    const allowMatches = candidates.filter((btn) => matchesButtonPattern(btn, allowLabelPattern));
    const rejectMatches = candidates.filter((btn) => matchesButtonPattern(btn, rejectLabelPattern));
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
          knownLabel: matchesButtonPattern(primary, allowLabelPattern)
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
    // 汎用 MCP / ローカルツール確認カード用フォールバック（ボタン文字列を除いてタイトル＋引数を取得）
    const clone = section.cloneNode(true);
    for (const b of clone.querySelectorAll("button, mat-icon, svg")) {
      b.remove();
    }
    const cleaned = (clone.textContent || "").replace(/\s+/g, " ").trim();
    return cleaned.slice(0, 500);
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
    const rawDa = next?.deleteAssist;
    const secs = Number(rawDa?.countdownSeconds);
    autoApprovalConfig = next && typeof next === "object"
      ? {
          masterPaused: next.masterPaused === true,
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
    if (!element.isConnected || !isAvailable(allow)) return true;
    if (element.matches("remy-confirmation-card-v2, remy-confirmation-card")) {
      return !element.classList.contains("draft-approval");
    }
    return false;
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

      const cards = collectPendingConfirmationCards();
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



  // ==================== 会話削除モーダル カウントダウン自動確定 & ショートカット (v2.9.0) ====================
  const deleteModalTitlePattern = /(チャットを削除しますか|会話を削除しますか|タスクを削除しますか|delete chat|delete conversation)/i;
  const deleteBtnLabelPattern = /^(?:削除|削除する|delete)$/i;
  const cancelBtnLabelPattern = /^(?:キャンセル|cancel)$/i;
  const handledDeleteModals = new WeakSet();
  const cancelledDeleteModals = new WeakSet();
  let activeDeleteCountdown = null;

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
      const deleteBtn = buttons.find((btn) => deleteBtnLabelPattern.test(visibleActionText(btn)));
      const cancelBtn = buttons.find((btn) => cancelBtnLabelPattern.test(visibleActionText(btn)));
      if (deleteBtn && cancelBtn && deleteBtn !== cancelBtn) {
        return { dialog, deleteBtn, cancelBtn };
      }
    }
    return null;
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
        if (testId.includes("delete") && /(削除|delete)/i.test(cleanLabel)) return true;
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
      if (el && el.checkVisibility({ visibilityProperty: true, opacityProperty: false })) {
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

  function findSendButton() {
    const candidates = Array.from(document.querySelectorAll(
      "button.send-button, button[aria-label*='送信'], button[aria-label*='Send'], button[aria-label*='Submit'], button[data-test-id='send-button']"
    ));
    return candidates.find((btn) => isAvailable(btn)) || null;
  }

  function isResponseGenerating() {
    const stopBtns = Array.from(document.querySelectorAll(
      "button[aria-label*='停止'], button[aria-label*='Stop'], button.stop-button"
    ));
    return stopBtns.some((btn) => isAvailable(btn));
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
      approvedButtons.add(allow);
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
    const linkEls = root.querySelectorAll("a[href]");
    for (let i = 0; i < linkEls.length && anchors.length < 150; i++) {
      const el = linkEls[i];
      if (el.closest("nav, bard-sidenav, side-navigation-content, [role='navigation']")) continue;
      const href = el.href || el.getAttribute("href") || "";
      if (!/github\.com|gitlab\.com|drive\.google\.com|docs\.google\.com/i.test(href)) continue;
      const text = (el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim();
      anchors.push({ href, text });
    }

    const textChunks = [];
    const codeEls = root.querySelectorAll("pre, code, remy-confirmation-card-v2, remy-confirmation-card");
    const startIdx = Math.max(0, codeEls.length - 80);
    for (let i = startIdx; i < codeEls.length; i++) {
      const el = codeEls[i];
      if (el.closest("nav, bard-sidenav, side-navigation-content, [role='navigation']")) continue;
      const txt = (el.textContent || "").trim();
      if (txt.length >= 6 && txt.length <= 8000) textChunks.push(txt);
    }

    const resources = extractResourcesFromTextAndLinks(anchors, textChunks);
    const desktops = detectMountedDesktopConnections();
    resources.desktops = desktops;
    const total = resources.repos.length + resources.drives.length + resources.hosts.length + desktops.length;
    const hadPrevious = lastResourceFingerprints.has(conversationId);
    if (total === 0 && !hadPrevious) return;

    const fp = JSON.stringify(resources);
    if (lastResourceFingerprints.get(conversationId) === fp) return;
    lastResourceFingerprints.set(conversationId, fp);
    if (lastResourceFingerprints.size > 40) {
      lastResourceFingerprints.delete(lastResourceFingerprints.keys().next().value);
    }

    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "conversation-links",
      url,
      conversationId,
      resources
    }).catch(() => {});
  }

  const MAX_BODY_CHARS = 16_000;
  const BODY_HEAD_CHARS = 6_000;
  const BODY_TAIL_CHARS = 10_000;
  const bodyExcludedAncestorSel = "nav, bard-sidenav, side-navigation-content, [role='navigation'], input-area-v2, [class*='input-area'], rich-textarea, form, .cdk-overlay-container, #gp-model-effort-bar, #gp-model-effort-toast";
  const bodyTurnSel = "user-query, .user-query-container, [data-test-id*='user-query'], model-response, .model-response-text, [data-turn-id]";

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

  function extractConversationBodyText(root) {
    if (!root) return { text: "", charCount: 0 };
    const chunks = [];
    const turnEls = Array.from(root.querySelectorAll(bodyTurnSel));
    const topTurns = turnEls.filter((el) => {
      if (el.closest(bodyExcludedAncestorSel)) return false;
      const parentTurn = el.parentElement?.closest(bodyTurnSel);
      return !parentTurn || !root.contains(parentTurn);
    });

    if (topTurns.length > 0) {
      for (const el of topTurns) {
        const txt = cleanElementTextForIndex(el);
        if (txt.length >= 2) chunks.push(txt);
      }
    } else {
      const clone = root.cloneNode(true);
      for (const junk of clone.querySelectorAll(`${bodyExcludedAncestorSel}, style, script, svg, mat-icon, .mat-icon, .google-symbols, .material-symbols-outlined, [aria-hidden='true']`)) {
        junk.remove();
      }
      const fallbackTxt = (clone.textContent || "").replace(/\s+/g, " ").trim();
      if (fallbackTxt.length >= 2) chunks.push(fallbackTxt);
    }

    const joined = chunks.join(" \n ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
    const charCount = joined.length;
    if (charCount === 0) return { text: "", charCount: 0 };
    if (charCount <= MAX_BODY_CHARS) {
      return { text: joined, charCount };
    }
    const head = joined.slice(0, BODY_HEAD_CHARS).trimEnd();
    const tail = joined.slice(charCount - BODY_TAIL_CHARS).trimStart();
    return { text: `${head} … ${tail}`, charCount };
  }

  function scanAndReportConversationBody() {
    const url = currentUrl();
    const conversationId = extractConversationId(url);
    if (!url || !conversationId) return;

    const root = document.querySelector("main, [role='main'], chat-window") || document.body;
    if (!root) return;

    const { text, charCount } = extractConversationBodyText(root);
    if (text.length < 4) return;

    const fp = quickBodyHash(text);
    if (lastBodyFingerprints.get(conversationId) === fp) return;
    lastBodyFingerprints.set(conversationId, fp);
    if (lastBodyFingerprints.size > 40) {
      lastBodyFingerprints.delete(lastBodyFingerprints.keys().next().value);
    }

    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "conversation-body",
      url,
      conversationId,
      text,
      charCount
    }).then((res) => {
      if (!res?.ok && lastBodyFingerprints.get(conversationId) === fp) {
        lastBodyFingerprints.delete(conversationId);
      }
    }).catch(() => {
      if (lastBodyFingerprints.get(conversationId) === fp) {
        lastBodyFingerprints.delete(conversationId);
      }
    });
  }

  function scheduleResourceScan(delayMs = 1200) {
    if (resourceScanTimer !== undefined) return;
    resourceScanTimer = setTimeout(() => {
      resourceScanTimer = undefined;
      try { scanAndReportConversationResources(); } catch {}
      try { scanAndReportConversationBody(); } catch {}
    }, delayMs);
  }

  const dashboardExtractTimer = setInterval(() => {
    try { extractDashboardJsonFromPage(); } catch {}
    try { scanAndReportConversationResources(); } catch {}
    try { scanAndReportConversationBody(); } catch {}
  }, 4000);

  // ==================== v2.13.0: モデルホバー時のエフォート（思考レベル）選択バー ====================
  const effortBarId = "gp-model-effort-bar";
  const effortStyleId = "gp-model-effort-style";
  const effortToastId = "gp-model-effort-toast";
  const effortStorageKey = "gp_selected_effort_level";

  const effortLevels = [
    { key: "low",    ja: "低",   en: "Low",    re: /^(?:低|low)(?:\s|$|高速|fast)/i },
    { key: "medium", ja: "標準", en: "Medium", re: /^(?:標準|中|medium|standard|balanced)(?:\s|$|バランス)/i },
    { key: "high",   ja: "高",   en: "High",   re: /^(?:高|high)(?:\s|$|徹底|deep|thorough)/i }
  ];

  const modelOptionHintRe = /(?:4\s*(?:neon|carbon|hydrogen)|詳細な分析|コードと複雑な作業|日々の暮らしをサポート|2\.5\s*(?:pro|flash)|thinking|reasoning|pro\b|flash\b|neon\b|carbon\b|hydrogen\b|detailed\s*analysis|complex\s*tasks)/i;
  const effortOptionExcludeRe = /^(?:低|標準|高|思考レベル|自動モード|low|medium|standard|high|thinking\s*level|auto\s*mode)(?:\s|$)/i;

  let activeEffortAnchor = null;
  let effortHideTimer = null;
  let effortToastTimer = null;

  function isJapanesePage() {
    const lang = (document.documentElement.lang || navigator.language || "ja").toLowerCase();
    return lang.startsWith("ja");
  }

  function readStoredEffort() {
    try {
      const v = localStorage.getItem(effortStorageKey);
      if (v === "low" || v === "medium" || v === "high") return v;
    } catch {}
    return "medium";
  }

  function saveStoredEffort(key) {
    try { localStorage.setItem(effortStorageKey, key); } catch {}
  }

  function detectCurrentEffortFromPage() {
    // 1. 開いている gem-menu 内の選択済み思考レベル（role="menuitemradio".selected かつ data-test-id なし）から本物の状態を直接読む
    const menuItems = document.querySelectorAll(".cdk-overlay-pane gem-menu gem-menu-item[role='menuitemradio'].selected, .cdk-overlay-pane [role='menuitemradio'].selected");
    for (const item of menuItems) {
      if (item.getAttribute("data-test-id")?.startsWith("bard-mode-option-")) continue;
      const txt = (item.textContent || "").replace(/\s+/g, " ").trim();
      for (const def of effortLevels) {
        if (def.re.test(txt)) {
          saveStoredEffort(def.key);
          return def.key;
        }
      }
    }
    // 2. ヘッダー／スイッチャーボタンのテキストに「低 / 標準 / 高」が含まれる場合
    const candidates = document.querySelectorAll("[data-test-id='bard-mode-menu-button'], header button, bard-mode-switcher button");
    for (const btn of candidates) {
      const txt = (btn.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt || txt.length > 64) continue;
      if (/(?:neon|carbon|hydrogen|pro|flash|thinking)/i.test(txt)) {
        if (/(?:\s|・)(?:低|low)(?:\s|$)/i.test(txt)) return "low";
        if (/(?:\s|・)(?:高|high)(?:\s|$)/i.test(txt)) return "high";
        if (/(?:\s|・)(?:標準|medium|standard)(?:\s|$)/i.test(txt)) return "medium";
      }
    }
    return readStoredEffort();
  }

  function ensureEffortStyles() {
    if (document.getElementById(effortStyleId)) return;
    const style = document.createElement("style");
    style.id = effortStyleId;
    style.textContent = `
      #${effortBarId} {
        position: fixed;
        z-index: 2147483640;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 6px 4px 10px;
        border-radius: 9999px;
        background: #ffffff;
        color: #1f1f1f;
        border: 1px solid #d5dde8;
        box-shadow: 0 8px 26px rgba(15, 23, 42, 0.16), 0 1px 3px rgba(15, 23, 42, 0.08);
        font: 600 12px/1.2 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        opacity: 0;
        transform: translateX(-4px) scale(0.98);
        transition: opacity 0.14s ease, transform 0.14s ease;
        pointer-events: auto;
      }
      #${effortBarId}.is-visible {
        opacity: 1;
        transform: translateX(0) scale(1);
      }
      @media (prefers-color-scheme: dark) {
        #${effortBarId} {
          background: #1e2024;
          color: #e8eaed;
          border-color: #3c4043;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
        }
      }
      #${effortBarId} .gp-ef-label {
        font-size: 10.5px;
        opacity: 0.72;
        margin-right: 2px;
        white-space: nowrap;
      }
      #${effortBarId} .gp-ef-pills {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        background: rgba(15, 23, 42, 0.06);
        border-radius: 9999px;
        padding: 2px;
      }
      @media (prefers-color-scheme: dark) {
        #${effortBarId} .gp-ef-pills {
          background: rgba(255, 255, 255, 0.08);
        }
      }
      #${effortBarId} .gp-ef-btn {
        border: 0;
        background: transparent;
        color: inherit;
        border-radius: 9999px;
        padding: 4px 10px;
        font: 600 11.5px/1 system-ui, -apple-system, sans-serif;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.12s ease, color 0.12s ease;
      }
      #${effortBarId} .gp-ef-btn:hover {
        background: rgba(26, 115, 232, 0.12);
      }
      #${effortBarId} .gp-ef-btn.is-active {
        background: #1a73e8;
        color: #ffffff;
      }
      #${effortToastId} {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483641;
        background: #18202c;
        color: #ffffff;
        padding: 8px 14px;
        border-radius: 9999px;
        font: 600 12px/1.3 system-ui, -apple-system, sans-serif;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.18s ease;
      }
      #${effortToastId}.is-show {
        opacity: 1;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showEffortToast(text) {
    ensureEffortStyles();
    let el = document.getElementById(effortToastId);
    if (!el) {
      el = document.createElement("div");
      el.id = effortToastId;
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add("is-show");
    clearTimeout(effortToastTimer);
    effortToastTimer = setTimeout(() => el.classList.remove("is-show"), 2000);
  }

  function findThinkingLevelTriggerInOpenMenu() {
    const direct = document.querySelector(".cdk-overlay-pane gem-menu-item[value='thinking_level']");
    if (direct) return direct;
    const candidates = document.querySelectorAll(".cdk-overlay-pane gem-menu-item[role='menuitem'], .cdk-overlay-pane [role='menuitem'][aria-haspopup='true']");
    for (const el of candidates) {
      if (el.closest(`#${effortBarId}`)) continue;
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (/^(?:思考レベル|thinking\s*level|reasoning\s*effort)/i.test(txt)) return el;
    }
    return null;
  }

  function findEffortRadioInOpenMenu(effortKey) {
    const def = effortLevels.find((e) => e.key === effortKey);
    if (!def) return null;
    const tlTrigger = findThinkingLevelTriggerInOpenMenu();
    const subId = tlTrigger?.getAttribute("aria-controls");
    const roots = [];
    if (subId) {
      const sub = document.getElementById(subId);
      if (sub) roots.push(sub);
    }
    roots.push(...document.querySelectorAll(".cdk-overlay-pane gem-menu, .cdk-overlay-pane [role='menu'], .cdk-overlay-pane"));
    for (const root of roots) {
      if (root.id === effortBarId) continue;
      const items = root.querySelectorAll("gem-menu-item[role='menuitemradio'], [role='menuitemradio'], [role='menuitem'], button");
      for (const item of items) {
        if (item.closest(`#${effortBarId}`)) continue;
        if (item.getAttribute("data-test-id")?.startsWith("bard-mode-option-")) continue;
        const txt = (item.textContent || "").replace(/\s+/g, " ").trim();
        if (def.re.test(txt)) return item;
      }
    }
    return null;
  }

  function isModelMenuOpen() {
    return Boolean(document.querySelector(".cdk-overlay-pane gem-menu"));
  }

  function findModeSwitcherButton() {
    const candidates = Array.from(document.querySelectorAll(
      "[data-test-id='bard-mode-menu-button'], bard-mode-switcher button"
    ));
    return candidates.find((b) => isAvailable(b) && b.getBoundingClientRect().width > 0) || candidates[0] || null;
  }

  async function waitForModelMenuClosed(timeoutMs = 800) {
    const start = Date.now();
    while (isModelMenuOpen() && Date.now() - start < timeoutMs) {
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  async function ensureModelMenuOpen() {
    if (isModelMenuOpen()) return true;
    for (let attempt = 0; attempt < 4; attempt++) {
      const switcher = findModeSwitcherButton();
      if (!switcher) return false;
      switcher.click();
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 60));
        if (isModelMenuOpen()) return true;
      }
      await new Promise((r) => setTimeout(r, 140));
    }
    return false;
  }

  async function applyModelAndEffort(modelItem, effortKey) {
    const ja = isJapanesePage();
    const def = effortLevels.find((e) => e.key === effortKey) || effortLevels[1];
    const effortLabel = ja ? def.ja : def.en;
    const modelName = (modelItem?.innerText || modelItem?.textContent || "").split("\n")[0].trim().slice(0, 28);

    saveStoredEffort(effortKey);
    hideEffortBarImmediate();

    // 1. ホバーしたモデルが未選択（.selected なし）なら先にモデルを切り替えてメニューを再オープン
    const alreadySelected = Boolean(
      modelItem?.classList?.contains("selected") ||
      modelItem?.getAttribute("aria-checked") === "true" ||
      modelItem?.getAttribute("aria-selected") === "true"
    );

    if (modelItem && !alreadySelected) {
      modelItem.click();
      await waitForModelMenuClosed(800);
      await new Promise((r) => setTimeout(r, 160));
      const reopened = await ensureModelMenuOpen();
      if (!reopened) {
        showEffortToast(ja ? `${modelName || "モデル"} に切り替えましたがメニュー再表示に失敗しました` : `Switched to ${modelName || "model"}, but failed to reopen menu`);
        return;
      }
      await new Promise((r) => setTimeout(r, 80));
    }

    // 2. 広い画面幅では gem-menu-item[value="thinking_level"] が折りたたまれているため展開してから選択
    const tlTrigger = findThinkingLevelTriggerInOpenMenu();
    if (tlTrigger && tlTrigger.getAttribute("aria-expanded") !== "true") {
      tlTrigger.click();
      await new Promise((r) => setTimeout(r, 180));
    }

    const effortBtn = findEffortRadioInOpenMenu(effortKey);
    if (effortBtn) {
      effortBtn.click();
      showEffortToast(ja ? `${modelName || "モデル"} · 思考レベル「${effortLabel}」を適用しました` : `${modelName || "Model"} · Effort set to ${effortLabel}`);
      return;
    }

    showEffortToast(ja ? `${modelName || "モデル"} は思考レベル切替に対応していません` : `${modelName || "Model"} does not support effort levels`);
  }

  function hideEffortBarImmediate() {
    clearTimeout(effortHideTimer);
    effortHideTimer = null;
    activeEffortAnchor = null;
    const bar = document.getElementById(effortBarId);
    if (bar) {
      bar.classList.remove("is-visible");
      bar.hidden = true;
    }
  }

  function scheduleHideEffortBar(delayMs = 260) {
    clearTimeout(effortHideTimer);
    effortHideTimer = setTimeout(() => {
      hideEffortBarImmediate();
    }, delayMs);
  }

  function showEffortBarForItem(item) {
    ensureEffortStyles();
    clearTimeout(effortHideTimer);
    activeEffortAnchor = item;

    let bar = document.getElementById(effortBarId);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = effortBarId;
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "Thinking Effort");
      bar.addEventListener("mouseenter", () => clearTimeout(effortHideTimer));
      bar.addEventListener("mouseleave", () => scheduleHideEffortBar(220));
      document.body.appendChild(bar);
    }

    const ja = isJapanesePage();
    const currentEffort = detectCurrentEffortFromPage();

    bar.replaceChildren();
    const lbl = document.createElement("span");
    lbl.className = "gp-ef-label";
    lbl.textContent = ja ? "思考レベル" : "Effort";

    const pills = document.createElement("div");
    pills.className = "gp-ef-pills";
    for (const def of effortLevels) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gp-ef-btn" + (currentEffort === def.key ? " is-active" : "");
      btn.dataset.effortKey = def.key;
      btn.textContent = ja ? def.ja : def.en;
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void applyModelAndEffort(activeEffortAnchor, def.key);
      });
      pills.append(btn);
    }
    bar.append(lbl, pills);

    bar.hidden = false;
    const itemRect = item.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Position neatly to the right of the hovered model row (or left if near right edge)
    let left = itemRect.right + 8;
    if (left + barRect.width > vw - 10) {
      left = Math.max(10, itemRect.left - barRect.width - 8);
    }
    let top = itemRect.top + (itemRect.height - barRect.height) / 2;
    top = Math.max(10, Math.min(vh - barRect.height - 10, top));

    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
    requestAnimationFrame(() => bar.classList.add("is-visible"));
  }

  function findHoveredModelMenuItem(target) {
    if (!(target instanceof Element)) return null;
    if (target.closest(`#${effortBarId}`)) return null;
    const item = target.closest("gem-menu-item[role='menuitemradio'], button, [role='menuitem'], [role='menuitemradio'], [role='option']");
    if (!item) return null;
    const menu = item.closest("gem-menu, [role='menu'], [role='listbox'], .mat-mdc-menu-panel, .cdk-overlay-pane");
    if (!menu) return null;
    const txt = (item.innerText || item.textContent || "").replace(/\s+/g, " ").trim();
    if (!txt || txt.length > 100) return null;
    if (effortOptionExcludeRe.test(txt)) return null;
    if (!modelOptionHintRe.test(txt)) return null;
    return item;
  }

  function onGlobalMouseOverForEffort(event) {
    if (event.target instanceof Element && event.target.closest(`#${effortBarId}`)) {
      clearTimeout(effortHideTimer);
      return;
    }
    const item = findHoveredModelMenuItem(event.target);
    if (item) {
      showEffortBarForItem(item);
    } else if (activeEffortAnchor) {
      scheduleHideEffortBar(260);
    }
  }

  function onGlobalScrollOrClickForEffort(event) {
    if (event.target instanceof Element && event.target.closest(`#${effortBarId}`)) return;
    if (activeEffortAnchor && !document.contains(activeEffortAnchor)) {
      hideEffortBarImmediate();
    }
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
      autoApprovalRevision += 1;
      if (message.config) setAutoApprovalConfig(message.config, true);
      else syncPageBridgeState(true);
      reportQuotaStatusIfChanged(false);
      if (isTargetConversation()) void evaluateAutoApproval();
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
      clearActiveDeleteCountdown("");
      window.removeEventListener("popstate", onUrlChanged);
      window.removeEventListener("keydown", onGlobalKeyDown, true);
      document.removeEventListener("mouseover", onGlobalMouseOverForEffort, true);
      document.removeEventListener("click", onGlobalScrollOrClickForEffort, true);
      hideEffortBarImmediate();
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
  window.addEventListener("keydown", onGlobalKeyDown, true);
  document.addEventListener("mouseover", onGlobalMouseOverForEffort, true);
  document.addEventListener("click", onGlobalScrollOrClickForEffort, true);
  document.addEventListener("visibilitychange", onVisibilityChange);
  globalThis.navigation?.addEventListener("navigatesuccess", onUrlChanged);
  void chrome.runtime.sendMessage({ source: "gemini-dashboard-content", type: "settings" })
    .then((enabled) => { if (monitorRevision === 0) setDashboardMonitoring(enabled === true); }).catch(() => {});
  void chrome.runtime.sendMessage({ source: "gemini-auto-approval-content", type: "get-config" })
    .then((config) => { if (autoApprovalRevision === 0 && config) setAutoApprovalConfig(config, true); }).catch(() => {});
  scheduleResourceScan(800);
})();
