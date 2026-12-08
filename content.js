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
  const wakeupEventName = "gemini-permissions:wakeup";
  const allowLabelPattern = /^(?:allow|allow\s+once|confirm|許可|許可する|1回だけ許可|承認|承認する|実行|実行する)$/i;
  const rejectLabelPattern = /^(?:reject|deny|cancel|decline|disallow|skip|don't\s+allow|do\s+not\s+allow|拒否|拒否する|許可しない|不許可|承認しない|実行しない|続行しない|スキップ|スキップする|キャンセル|却下)$/i;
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

  const genericToolConfirmHintRe = /(?:allow\s+gemini\s+to|allow\s+access|do\s+you\s+want\s+to\s+(?:continue|proceed|allow)|upload\s+to\s+shared|shared\s+with\s+others|on\s+your\s+machine|run\s+[a-z0-9_.-]+\?|execute|permission|google\s+drive|gmail|google\s+calendar|google\s+docs|google\s+sheets|workspace|確認|許可しますか|許可を求める|続行してもよろしいですか|実行しますか|アップロードしますか|共有フォルダ|マシン上|ローカル|ツール|コマンド|\{"[a-z0-9_.-]+":)/i;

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
      if (btn.closest("nav, bard-sidenav, side-navigation-content, [role='navigation'], mat-dialog-container, [role='dialog']")) continue;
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
  const bodyExcludedAncestorSel = "nav, bard-sidenav, side-navigation-content, [role='navigation'], input-area-v2, [class*='input-area'], rich-textarea, form, .cdk-overlay-container";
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

  let lastSidebarCatalogFp = "";
  let sidebarObserver = null;
  let observedSidebarRoot = null;
  let sidebarScanDebounceTimer = undefined;
  const sidebarIgnoredTitles = new Set(["gemini", "新しいチャット", "new chat", "チャットを新規作成", "マイアクティビティ", "設定", "ヘルプ"]);
  const sidebarNavSelector = "bard-sidenav, side-navigation-content, nav, [role='navigation']";

  function getSidebarRowContainer(a, knownCid = "") {
    if (!a) return a;
    const cid = knownCid || extractConversationId(a.href || a.getAttribute("href") || "");
    if (!cid) {
      return a.parentElement || a;
    }
    const navRoot = a.closest(sidebarNavSelector) || document.body;
    let best = a;
    let cur = a.parentElement;
    for (let depth = 0; depth < 5 && cur && cur !== navRoot && cur !== document.body; depth++) {
      const links = cur.querySelectorAll("a[href*='/app/']");
      const ids = new Set();
      for (const link of links) {
        const href = link.href || link.getAttribute("href") || "";
        if (!href) continue;
        try {
          const id = extractConversationId(new URL(href, location.origin).href);
          if (id) ids.add(id);
        } catch {}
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

  function detectSidebarNativeStatus(a, row) {
    const scope = row || a;
    if (!scope) return "";
    if (scope.querySelector("mat-progress-spinner, [role='progressbar'], [aria-busy='true'], [class*='spinner' i], [class*='loading-indicator' i]")) {
      return "running";
    }
    const icons = scope.querySelectorAll(
      "mat-icon, .google-symbols, .material-symbols-outlined, [fonticon], [data-mat-icon-name], [svgicon], [class*='flag' i], [class*='attention' i], [class*='alert' i], [data-test-id*='flag' i]"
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
      if (/^(?:flag|outlined_flag|assistant_photo|priority_high|error|error_outline|warning|warning_amber|notifications_active|notification_important)$/.test(fontIcon)) {
        return "attention";
      }
      if (/^(?:progress_activity|sync|autorenew)$/.test(fontIcon)) {
        return "running";
      }
      const cls = typeof el.className === "string" ? el.className.toLowerCase() : "";
      if (cls.includes("flag") || cls.includes("attention") || cls.includes("alert-icon")) {
        return "attention";
      }
    }
    if (scope.querySelector("[class*='unread' i], [data-test-id*='unread' i], [aria-label*='unread' i], [aria-label*='未読']")) {
      return "unread";
    }
    return "";
  }

  function extractSidebarConversations() {
    const navRoot = document.querySelector(sidebarNavSelector);
    if (!navRoot) return [];
    const links = navRoot.querySelectorAll("a[href*='/app/']");
    const items = [];
    const seen = new Set();
    for (const a of links) {
      const href = a.href || a.getAttribute("href") || "";
      if (!href) continue;
      let absUrl = href;
      try { absUrl = new URL(href, location.origin).href; } catch { continue; }
      const id = extractConversationId(absUrl);
      if (!id || seen.has(id)) continue;
      const titleNode = a.querySelector("[class*='title'], [data-test-id*='title'], .conversation-title");
      const rawTitle = (titleNode?.textContent || a.getAttribute("aria-label") || a.textContent || "")
        .replace(/\s+/g, " ")
        .trim();
      if (!rawTitle || rawTitle.length < 2 || sidebarIgnoredTitles.has(rawTitle.toLowerCase())) continue;
      seen.add(id);
      const row = getSidebarRowContainer(a, id);
      const nativePinned = detectSidebarNativePin(a, row);
      const nativeStatus = detectSidebarNativeStatus(a, row);
      items.push({
        id,
        url: absUrl,
        title: rawTitle.slice(0, 140),
        sidebarIndex: items.length,
        nativePinned,
        nativeStatus
      });
      if (items.length >= 200) break;
    }
    return items;
  }

  function scheduleSidebarCatalogScan(delayMs = 350) {
    if (sidebarScanDebounceTimer !== undefined) return;
    sidebarScanDebounceTimer = setTimeout(() => {
      sidebarScanDebounceTimer = undefined;
      try { scanAndReportSidebarConversations(); } catch {}
    }, delayMs);
  }

  function ensureSidebarObserver() {
    const navRoot = document.querySelector(sidebarNavSelector);
    if (!navRoot || navRoot === observedSidebarRoot) return;
    if (sidebarObserver) {
      try { sidebarObserver.disconnect(); } catch {}
    }
    observedSidebarRoot = navRoot;
    sidebarObserver = new MutationObserver(() => {
      scheduleSidebarCatalogScan(350);
    });
    try {
      sidebarObserver.observe(navRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "aria-label", "aria-current", "aria-busy", "fonticon"]
      });
    } catch {}
  }

  function scanAndReportSidebarConversations() {
    ensureSidebarObserver();
    try { applyGravitySidebarEnhancements(); } catch {}
    const items = extractSidebarConversations();
    if (items.length === 0) return;
    const fp = items.map((x) => `${x.sidebarIndex}:${x.id}:${x.nativePinned ? 1 : 0}:${x.nativeStatus}:${x.title}`).join("|");
    if (fp === lastSidebarCatalogFp) return;
    lastSidebarCatalogFp = fp;
    void chrome.runtime.sendMessage({
      source: "gemini-auto-approval-content",
      type: "sidebar-conversations",
      url: location.href,
      items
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

  // ==================== Gemini Gravity v5: Single-Tab SPA Navigation & Official Sidebar Index/Archive ====================
  // v5 設計思想: 公式サイドバーのクリックは横取りせず、純正の SPA ルーティングをそのまま活かす。
  // 拡張機能 (Side Panel / Index) からの遷移も公式サイドバーの <a> クリックを再現して同一タブ内で SPA 遷移する。

  let gravityIndexState = {
    taxonomy: {},
    viewPrefs: { showArchived: false, filterTag: "all", paneMode: "relations" },
    resources: {}
  };

  function requestMainWorldSpaNavigate(targetUrl, timeoutMs = 600) {
    return new Promise((resolve) => {
      const reqId = `spa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMsg);
        resolve({ ok: false, method: "timeout" });
      }, timeoutMs);
      function onMsg(event) {
        if (event.source !== window) return;
        const d = event.data;
        if (!d || d.source !== "gemini-gravity-page-bridge" || d.type !== "spa-navigate-response" || d.reqId !== reqId) return;
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve({ ok: Boolean(d.ok), method: d.method || "bridge" });
      }
      window.addEventListener("message", onMsg);
      window.postMessage({
        source: "gemini-gravity-content",
        type: "spa-navigate-request",
        reqId,
        url: targetUrl
      }, location.origin);
    });
  }

  async function navigateConversationViaSpa(rawId, rawUrl) {
    const cid = extractConversationId(rawId || rawUrl || "");
    const targetUrl = rawUrl && /^https:\/\/gemini\.google\.com\//.test(rawUrl)
      ? rawUrl
      : (cid ? `${location.origin}/app/${cid}` : `${location.origin}/app`);
    const currentCid = extractConversationId(location.href);
    if (cid && currentCid === cid) {
      return { ok: true, method: "already-active" };
    }

    // Stage 1: 公式サイドバーの <a> 要素を見つけて純正と同一のクリックで SPA 遷移する
    let link = cid ? findSidebarLinkById(cid) : null;
    let openedSidebarTemporarily = false;
    let toggleBtn = null;

    if (!link && cid) {
      // サイドバーが閉じている場合、一時的に開いて DOM から探す
      const navRoot = document.querySelector(sidebarNavSelector);
      const navVisible = navRoot instanceof HTMLElement && isElementVisibleForOverlay(navRoot);
      if (!navVisible) {
        toggleBtn = findSidebarMenuToggleButton();
        if (toggleBtn) {
          openedSidebarTemporarily = true;
          try { toggleBtn.click(); } catch {}
          for (let i = 0; i < 8; i++) {
            await sleepMs(45);
            link = findSidebarLinkById(cid);
            if (link) break;
          }
        }
      }
    }

    if (link instanceof HTMLElement) {
      const beforeHref = location.href;
      try {
        link.click();
      } catch {
        try {
          link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
        } catch {}
      }
      for (let i = 0; i < 12; i++) {
        await sleepMs(40);
        if (location.href !== beforeHref || (cid && extractConversationId(location.href) === cid)) {
          if (openedSidebarTemporarily && toggleBtn) {
            try { toggleBtn.click(); } catch {}
          }
          scheduleResourceScan(450);
          return { ok: true, method: "official-sidebar-click" };
        }
      }
      if (openedSidebarTemporarily && toggleBtn) {
        try { toggleBtn.click(); } catch {}
      }
    } else if (openedSidebarTemporarily && toggleBtn) {
      try { toggleBtn.click(); } catch {}
    }

    // Stage 2: サイドバーに未描画の古い会話は page-bridge.js (MAIN ワールド) で Angular Router / History SPA 遷移を試行
    const bridgeRes = await requestMainWorldSpaNavigate(targetUrl);
    if (bridgeRes.ok && (!cid || extractConversationId(location.href) === cid)) {
      scheduleResourceScan(500);
      return { ok: true, method: `bridge:${bridgeRes.method}` };
    }

    // Stage 3: 最終フォールバックも新規タブは開かず同一タブ内で遷移
    location.assign(targetUrl);
    return { ok: true, method: "same-tab-assign" };
  }

  const gravitySidebarStyleId = "gemini-gravity-sidebar-style";
  const gravityIndexBarId = "gemini-gravity-sidebar-index-bar";

  function ensureGravitySidebarStyle() {
    if (document.getElementById(gravitySidebarStyleId)) return;
    const style = document.createElement("style");
    style.id = gravitySidebarStyleId;
    style.textContent = `
      /* Gemini Gravity v5 — Left Pane (Index) & Pseudo-Archive Enhancements */
      [data-gravity-archived="true"] {
        display: none !important;
      }
      [data-gravity-show-archived="true"] [data-gravity-archived="true"] {
        display: flex !important;
        opacity: 0.56 !important;
      }
      [data-gravity-filtered-out="true"] {
        display: none !important;
      }
      [data-gravity-cid] {
        position: relative !important;
      }
      .gg-row-archive-btn {
        position: absolute;
        right: 34px;
        top: 50%;
        transform: translateY(-50%);
        z-index: 6;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border-radius: 6px;
        border: 1px solid rgba(128, 128, 128, 0.24);
        background: rgba(24, 24, 27, 0.72);
        color: #f4f4f5;
        cursor: pointer;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.14s ease, background 0.14s ease, transform 0.14s ease;
        padding: 0;
      }
      @media (prefers-color-scheme: light) {
        .gg-row-archive-btn {
          background: rgba(255, 255, 255, 0.92);
          color: #27272a;
          border-color: rgba(0, 0, 0, 0.14);
        }
      }
      [data-gravity-cid]:hover > .gg-row-archive-btn,
      [data-gravity-cid]:focus-within > .gg-row-archive-btn,
      .gg-row-archive-btn:focus-visible {
        opacity: 1;
        pointer-events: auto;
      }
      .gg-row-archive-btn:hover {
        transform: translateY(-50%) scale(1.06);
        border-color: #d97706;
        color: #f59e0b;
      }
      .gg-row-archive-btn[data-archived="true"] {
        opacity: 0.9;
        pointer-events: auto;
        border-color: rgba(217, 119, 6, 0.5);
        color: #f59e0b;
      }
      .gg-row-tags {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        margin-left: 6px;
        vertical-align: middle;
        max-width: 96px;
        overflow: hidden;
      }
      .gg-row-tag-chip {
        font-size: 9.5px;
        line-height: 1.3;
        padding: 1px 4px;
        border-radius: 4px;
        background: rgba(128, 128, 128, 0.16);
        color: inherit;
        opacity: 0.78;
        white-space: nowrap;
      }
      #${gravityIndexBarId} {
        display: flex;
        flex-direction: column;
        gap: 5px;
        margin: 6px 10px 8px;
        padding: 7px 8px;
        border-radius: 10px;
        border: 1px solid rgba(128, 128, 128, 0.2);
        background: rgba(128, 128, 128, 0.06);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 11px;
      }
      .gg-idx-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .gg-idx-label {
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        opacity: 0.65;
      }
      .gg-idx-archive-toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 7px;
        border-radius: 999px;
        border: 1px solid rgba(128, 128, 128, 0.28);
        background: transparent;
        color: inherit;
        font-size: 10.5px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.14s ease, border-color 0.14s ease;
      }
      .gg-idx-archive-toggle[aria-pressed="true"] {
        background: rgba(217, 119, 6, 0.18);
        border-color: rgba(217, 119, 6, 0.6);
        color: #f59e0b;
      }
      .gg-idx-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .gg-idx-chip {
        padding: 2px 6px;
        border-radius: 6px;
        border: 1px solid rgba(128, 128, 128, 0.22);
        background: transparent;
        color: inherit;
        font-size: 10px;
        cursor: pointer;
        max-width: 110px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        opacity: 0.82;
      }
      .gg-idx-chip.is-active {
        opacity: 1;
        font-weight: 600;
        background: rgba(59, 130, 246, 0.16);
        border-color: rgba(59, 130, 246, 0.55);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function createArchiveSvg(isArchived) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "13");
    svg.setAttribute("height", "13");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    if (isArchived) {
      // Unarchive / restore arrow
      const p1 = document.createElementNS(svgNS, "polyline");
      p1.setAttribute("points", "17 11 12 6 7 11");
      const p2 = document.createElementNS(svgNS, "line");
      p2.setAttribute("x1", "12");
      p2.setAttribute("y1", "6");
      p2.setAttribute("x2", "12");
      p2.setAttribute("y2", "18");
      const p3 = document.createElementNS(svgNS, "rect");
      p3.setAttribute("x", "3");
      p3.setAttribute("y", "3");
      p3.setAttribute("width", "18");
      p3.setAttribute("height", "18");
      p3.setAttribute("rx", "2");
      svg.append(p3, p1, p2);
    } else {
      // Archive box
      const r1 = document.createElementNS(svgNS, "rect");
      r1.setAttribute("x", "2");
      r1.setAttribute("y", "3");
      r1.setAttribute("width", "20");
      r1.setAttribute("height", "5");
      r1.setAttribute("rx", "1");
      const p1 = document.createElementNS(svgNS, "path");
      p1.setAttribute("d", "M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8");
      const l1 = document.createElementNS(svgNS, "line");
      l1.setAttribute("x1", "10");
      l1.setAttribute("y1", "12");
      l1.setAttribute("x2", "14");
      l1.setAttribute("y2", "12");
      svg.append(r1, p1, l1);
    }
    return svg;
  }

  function matchesSidebarFilterTag(cid, filterTag, taxEntry, resEntry) {
    if (!filterTag || filterTag === "all") return true;
    const f = String(filterTag).trim().toLowerCase();
    if (!f || f === "all") return true;
    if (f.startsWith("repo:")) {
      const targetRepo = f.slice(5);
      return Array.isArray(resEntry?.repos) && resEntry.repos.some((r) => String(r?.key || "").toLowerCase() === targetRepo);
    }
    if (f.startsWith("env:")) {
      const targetEnv = f.slice(4);
      return Array.isArray(resEntry?.desktops) && resEntry.desktops.some((d) => String(d?.key || "").toLowerCase() === targetEnv);
    }
    if (f.startsWith("host:")) {
      const targetHost = f.slice(5);
      return Array.isArray(resEntry?.hosts) && resEntry.hosts.some((h) => String(h?.key || "").toLowerCase() === targetHost);
    }
    if (f.startsWith("cat:")) {
      const targetCat = f.slice(4);
      return String(taxEntry?.category || "").toLowerCase() === targetCat;
    }
    const tags = Array.isArray(taxEntry?.tags) ? taxEntry.tags : [];
    return tags.some((t) => String(t).toLowerCase() === f);
  }

  function renderGravitySidebarIndexBar(navRoot, archivedCount) {
    const viewPrefs = gravityIndexState.viewPrefs || {};
    const taxonomy = gravityIndexState.taxonomy || {};
    const resources = gravityIndexState.resources || {};
    const showArchived = viewPrefs.showArchived === true;
    const activeFilter = viewPrefs.filterTag || "all";

    let bar = document.getElementById(gravityIndexBarId);
    if (!bar) {
      bar = document.createElement("div");
      bar.id = gravityIndexBarId;
      const firstLink = navRoot.querySelector("a[href*='/app/']");
      const listContainer = firstLink ? (firstLink.closest("div.conversations-container, ul, [role='list']") || firstLink.parentElement) : null;
      if (listContainer && listContainer.parentElement) {
        listContainer.parentElement.insertBefore(bar, listContainer);
      } else {
        navRoot.prepend(bar);
      }
    }

    // Collect top user tags & repos across conversations
    const facetCounts = new Map();
    for (const [cid, entry] of Object.entries(taxonomy)) {
      if (entry?.archived && !showArchived) continue;
      for (const tag of Array.isArray(entry?.tags) ? entry.tags : []) {
        const key = tag;
        const prev = facetCounts.get(key) || { key, label: `#${tag}`, count: 0 };
        prev.count += 1;
        facetCounts.set(key, prev);
      }
    }
    for (const [cid, res] of Object.entries(resources)) {
      if (taxonomy[cid]?.archived && !showArchived) continue;
      for (const repo of Array.isArray(res?.repos) ? res.repos : []) {
        if (!repo?.key) continue;
        const key = `repo:${repo.key}`;
        const prev = facetCounts.get(key) || { key, label: repo.label || repo.key, count: 0 };
        prev.count += 1;
        facetCounts.set(key, prev);
      }
    }
    const topFacets = Array.from(facetCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    bar.textContent = "";

    const topRow = document.createElement("div");
    topRow.className = "gg-idx-top";
    const lbl = document.createElement("span");
    lbl.className = "gg-idx-label";
    lbl.textContent = "Index";

    const archiveBtn = document.createElement("button");
    archiveBtn.type = "button";
    archiveBtn.className = "gg-idx-archive-toggle";
    archiveBtn.setAttribute("aria-pressed", showArchived ? "true" : "false");
    archiveBtn.title = showArchived ? "アーカイブ済みを隠す" : "アーカイブ済みを表示";
    archiveBtn.textContent = archivedCount > 0
      ? (showArchived ? `Archive表示中 (${archivedCount})` : `Archive (${archivedCount})`)
      : "Archive (0)";
    archiveBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nextShow = !showArchived;
      gravityIndexState = {
        ...gravityIndexState,
        viewPrefs: { ...viewPrefs, showArchived: nextShow }
      };
      applyGravitySidebarEnhancements();
      void chrome.runtime.sendMessage({
        source: "gemini-auto-approval-content",
        type: "set-show-archived-from-sidebar",
        showArchived: nextShow
      }).catch(() => {});
    });

    topRow.append(lbl, archiveBtn);
    bar.appendChild(topRow);

    if (topFacets.length > 0 || activeFilter !== "all") {
      const chipsRow = document.createElement("div");
      chipsRow.className = "gg-idx-chips";

      const allChip = document.createElement("button");
      allChip.type = "button";
      allChip.className = `gg-idx-chip${activeFilter === "all" ? " is-active" : ""}`;
      allChip.textContent = "All";
      allChip.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        gravityIndexState = {
          ...gravityIndexState,
          viewPrefs: { ...viewPrefs, filterTag: "all" }
        };
        applyGravitySidebarEnhancements();
        void chrome.runtime.sendMessage({
          source: "gemini-auto-approval-content",
          type: "set-filter-tag-from-sidebar",
          filterTag: "all"
        }).catch(() => {});
      });
      chipsRow.appendChild(allChip);

      for (const f of topFacets) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = `gg-idx-chip${activeFilter === f.key ? " is-active" : ""}`;
        chip.textContent = f.label;
        chip.title = `${f.label} (${f.count})`;
        chip.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const nextFilter = activeFilter === f.key ? "all" : f.key;
          gravityIndexState = {
            ...gravityIndexState,
            viewPrefs: { ...viewPrefs, filterTag: nextFilter }
          };
          applyGravitySidebarEnhancements();
          void chrome.runtime.sendMessage({
            source: "gemini-auto-approval-content",
            type: "set-filter-tag-from-sidebar",
            filterTag: nextFilter
          }).catch(() => {});
        });
        chipsRow.appendChild(chip);
      }
      bar.appendChild(chipsRow);
    }
  }

  function applyGravitySidebarEnhancements() {
    ensureGravitySidebarStyle();
    const navRoot = document.querySelector(sidebarNavSelector);
    if (!navRoot) return;
    const taxonomy = gravityIndexState.taxonomy || {};
    const viewPrefs = gravityIndexState.viewPrefs || {};
    const resources = gravityIndexState.resources || {};
    const showArchived = viewPrefs.showArchived === true;
    const activeFilter = viewPrefs.filterTag || "all";

    navRoot.setAttribute("data-gravity-show-archived", showArchived ? "true" : "false");

    const links = navRoot.querySelectorAll("a[href*='/app/']");
    let archivedCount = 0;
    const seenIds = new Set();

    for (const a of links) {
      const href = a.href || a.getAttribute("href") || "";
      if (!href) continue;
      let absUrl = href;
      try { absUrl = new URL(href, location.origin).href; } catch { continue; }
      const cid = extractConversationId(absUrl);
      if (!cid) continue;
      const row = getSidebarRowContainer(a, cid);
      if (!(row instanceof HTMLElement)) continue;

      const entry = taxonomy[cid];
      const isArchived = entry?.archived === true;
      if (isArchived && !seenIds.has(cid)) {
        archivedCount += 1;
      }
      seenIds.add(cid);

      const matchesFilter = matchesSidebarFilterTag(cid, activeFilter, entry, resources[cid]);
      row.setAttribute("data-gravity-cid", cid);
      row.setAttribute("data-gravity-archived", isArchived ? "true" : "false");
      row.setAttribute("data-gravity-filtered-out", matchesFilter ? "false" : "true");

      // Inject or update hover archive/unarchive button
      let btn = row.querySelector(":scope > .gg-row-archive-btn");
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gg-row-archive-btn";
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const targetCid = row.getAttribute("data-gravity-cid") || cid;
          const currentlyArchived = row.getAttribute("data-gravity-archived") === "true";
          const nextArch = !currentlyArchived;
          const nextTax = { ...(gravityIndexState.taxonomy || {}) };
          nextTax[targetCid] = {
            ...(nextTax[targetCid] || { pinned: false, category: "auto", tags: [] }),
            archived: nextArch,
            archivedAt: nextArch ? Date.now() : 0
          };
          gravityIndexState = { ...gravityIndexState, taxonomy: nextTax };
          applyGravitySidebarEnhancements();
          void chrome.runtime.sendMessage({
            source: "gemini-auto-approval-content",
            type: "toggle-archive-from-sidebar",
            id: targetCid,
            archived: nextArch
          }).catch(() => {});
        });
        row.appendChild(btn);
      }
      const prevArchAttr = btn.getAttribute("data-archived");
      const nextArchAttr = isArchived ? "true" : "false";
      if (prevArchAttr !== nextArchAttr || btn.childElementCount === 0) {
        btn.setAttribute("data-archived", nextArchAttr);
        btn.title = isArchived ? "アーカイブを解除 (Gravity)" : "アーカイブして隠す (Gravity)";
        btn.setAttribute("aria-label", btn.title);
        btn.textContent = "";
        btn.appendChild(createArchiveSvg(isArchived));
      }

      // Render micro user-tag chips inline on row if present
      const userTags = Array.isArray(entry?.tags) ? entry.tags : [];
      const titleNode = a.querySelector("[class*='title'], [data-test-id*='title'], .conversation-title") || a;
      let tagWrap = titleNode.querySelector(":scope > .gg-row-tags");
      if (userTags.length > 0) {
        if (!tagWrap) {
          tagWrap = document.createElement("span");
          tagWrap.className = "gg-row-tags";
          titleNode.appendChild(tagWrap);
        }
        const tagSig = userTags.slice(0, 2).join(",");
        if (tagWrap.getAttribute("data-sig") !== tagSig) {
          tagWrap.setAttribute("data-sig", tagSig);
          tagWrap.textContent = "";
          for (const t of userTags.slice(0, 2)) {
            const chip = document.createElement("span");
            chip.className = "gg-row-tag-chip";
            chip.textContent = `#${t}`;
            tagWrap.appendChild(chip);
          }
        }
      } else if (tagWrap) {
        tagWrap.remove();
      }
    }

    renderGravitySidebarIndexBar(navRoot, archivedCount);
  }

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function findSidebarLinkById(cid) {
    const navRoot = document.querySelector(sidebarNavSelector);
    if (!navRoot) return null;
    const links = navRoot.querySelectorAll("a[href*='/app/']");
    for (const a of links) {
      const href = a.href || a.getAttribute("href") || "";
      if (!href) continue;
      try {
        const absUrl = new URL(href, location.origin).href;
        if (extractConversationId(absUrl) === cid) return a;
      } catch {}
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
    setTimeout(() => {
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


  function scheduleResourceScan(delayMs = 1200) {
    if (resourceScanTimer !== undefined) return;
    resourceScanTimer = setTimeout(() => {
      resourceScanTimer = undefined;
      try { scanAndReportConversationResources(); } catch {}
      try { scanAndReportConversationBody(); } catch {}
      try { scanAndReportSidebarConversations(); } catch {}
    }, delayMs);
  }

  const dashboardExtractTimer = setInterval(() => {
    try { extractDashboardJsonFromPage(); } catch {}
    try { scanAndReportConversationResources(); } catch {}
    try { scanAndReportConversationBody(); } catch {}
    try { scanAndReportSidebarConversations(); } catch {}
  }, 4000);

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
    if (message?.source === "gemini-auto-approval" && message.type === "toggle-sidebar-pin") {
      void toggleOfficialSidebarPin(message.id, message.pinned === true)
        .then(respond, (error) => respond({ ok: false, syncedOfficial: false, reason: error?.message || "error" }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "navigate-conversation-spa") {
      void navigateConversationViaSpa(message.id, message.url)
        .then(respond, (error) => respond({ ok: false, reason: error?.message || "error" }));
      return true;
    }
    if (message?.source === "gemini-auto-approval" && message.type === "gravity-index-state") {
      gravityIndexState = {
        taxonomy: message.taxonomy || {},
        viewPrefs: message.viewPrefs || { showArchived: false, filterTag: "all", paneMode: "relations" },
        resources: message.resources || {}
      };
      try { applyGravitySidebarEnhancements(); } catch {}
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
  document.addEventListener("visibilitychange", onVisibilityChange);
  globalThis.navigation?.addEventListener("navigatesuccess", onUrlChanged);
  void chrome.runtime.sendMessage({ source: "gemini-dashboard-content", type: "settings" })
    .then((enabled) => { if (monitorRevision === 0) setDashboardMonitoring(enabled === true); }).catch(() => {});
  void chrome.runtime.sendMessage({ source: "gemini-auto-approval-content", type: "get-config" })
    .then((config) => { if (autoApprovalRevision === 0 && config) setAutoApprovalConfig(config, true); }).catch(() => {});
  void chrome.runtime.sendMessage({ source: "gemini-auto-approval-content", type: "get-gravity-index-state" })
    .then((state) => {
      if (state && typeof state === "object") {
        gravityIndexState = {
          taxonomy: state.taxonomy || {},
          viewPrefs: state.viewPrefs || { showArchived: false, filterTag: "all", paneMode: "relations" },
          resources: state.resources || {}
        };
        try { applyGravitySidebarEnhancements(); } catch {}
      }
    }).catch(() => {});
  scheduleResourceScan(800);
})();
