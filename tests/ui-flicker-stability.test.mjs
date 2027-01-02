import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const readText = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");

test("PR-1: popup.js は単一コアレス化・重複リスナー解消・二重 drain 解消・穏やかなポーリング周期を満たす", () => {
  const popup = readText("../popup.js");

  // 単一 single-flight + デバウンススケジューラ
  assert.match(popup, /const autoApprovalRefreshState = \{/);
  assert.match(popup, /function scheduleAutoApprovalRefresh\(/);
  assert.match(popup, /autoApprovalRefreshState\.rerunRequested = true/);
  assert.match(popup, /queueSidebarAwareAutoApprovalRefresh\(\)\s*\{\s*scheduleAutoApprovalRefresh\(\{\s*delayMs:\s*60\s*\}\);/);

  // tabs.onUpdated リスナーが重複せず 1 つに統合されている
  const onUpdatedMatches = popup.match(/chrome\.tabs\.onUpdated\.addListener\(/g) || [];
  assert.equal(onUpdatedMatches.length, 1, `chrome.tabs.onUpdated リスナーは 1 つであるべき (実際: ${onUpdatedMatches.length})`);

  // panelKeepalivePort.onMessage 内に手動 sqliteUiState.client.drain() が残っていない
  const keepaliveMatch = popup.match(/panelKeepalivePort\.onMessage\.addListener\(\(msg\)\s*=>\s*\{([\s\S]*?)\n\s*\}\);/);
  assert.ok(keepaliveMatch, "panelKeepalivePort.onMessage リスナーが見つかりません");
  assert.ok(!keepaliveMatch[1].includes("sqliteUiState.client.drain()"), "keepalive メッセージ内での二重 drain は禁止");
  assert.ok(!keepaliveMatch[1].includes("renderAutoApproval("), "keepalive メッセージ内での直接 renderAutoApproval は禁止");

  // pollWatchedConversations の定期実行が 8 秒以上かつ操作・ミューテーション非飛行中ガード付き
  const pollIntervalMatch = popup.match(/setInterval\(\(\)\s*=>\s*\{([\s\S]*?pollWatchedConversations\(\);[\s\S]*?)\},\s*([0-9_]+)\);/);
  assert.ok(pollIntervalMatch, "pollWatchedConversations の setInterval が見つかりません");
  const intervalMs = Number(pollIntervalMatch[2].replace(/_/g, ""));
  assert.ok(intervalMs >= 8000, `ポーリング周期は 8000ms 以上であるべき (実際: ${intervalMs}ms)`);
  assert.match(pollIntervalMatch[1], /inFlightMutations === 0/);
  assert.match(pollIntervalMatch[1], /!dockInteractionState\.pointerDownInDock/);
});

test("PR-1: popup.js はミューテーション世代管理・選択タスク保護・冗長再描画解消を満たす", () => {
  const popup = readText("../popup.js");

  // ミューテーション世代管理と古い応答破棄
  assert.match(popup, /const READ_ONLY_AUTO_APPROVAL_ACTIONS = new Set\(/);
  assert.match(popup, /if \(isMutation\)\s*\{[\s\S]*?autoApprovalRenderSeq \+= 1;\s*inFlightMutations \+= 1;/);
  assert.match(popup, /if \(seq < autoApprovalRenderSeq\) return;/);
  assert.match(popup, /if \(inFlightMutations > 0\) return;/);

  // pendingFocusConvId による選択タスク保護
  assert.match(popup, /function markPendingFocus\(/);
  assert.match(popup, /function getActivePendingFocusConvId\(/);
  assert.match(popup, /function clearPendingFocusIfMatched\(/);
  assert.match(popup, /if \(payload\.activeTab\?\.id && !protectedFocusId\)/);

  // triggerRealtimeSidebarSync の二重 renderAutoApproval 解消
  const syncFnMatch = popup.match(/async function triggerRealtimeSidebarSync[\s\S]*?\n\}/);
  assert.ok(syncFnMatch, "triggerRealtimeSidebarSync が見つかりません");
  const renderCallsInSync = syncFnMatch[0].match(/renderAutoApproval\(res\);/g) || [];
  assert.equal(renderCallsInSync.length, 1, "triggerRealtimeSidebarSync 内の renderAutoApproval は 1 回のみ");

  // monitorTasks change finally 内の冗長 queueDashboardRefresh 削除
  const monitorChangeMatch = popup.match(/monitorTasks\.addEventListener\("change"[\s\S]*?\n\}\);/);
  assert.ok(monitorChangeMatch, "monitorTasks change リスナーが見つかりません");
  assert.ok(!monitorChangeMatch[0].includes("queueDashboardRefresh()"), "monitorTasks finally の冗長 queueDashboardRefresh は削除済みであるべき");

  // autoFollowProject 重複送信ガード
  assert.match(popup, /projectUiState\.lastAutoFollowSyncedKey !== autoFollowKey/);
});

test("PR-1: popup.js は不要な replaceChildren 全破棄・孤児ノード is-opening・非表示タブ描画・ツールチップフラッシュを解消している", () => {
  const popup = readText("../popup.js");

  // lastTaskListRenderSig = "" の強制クリアが全廃止されている
  const forcedClearMatches = popup.match(/lastTaskListRenderSig\s*=\s*""/g) || [];
  assert.equal(forcedClearMatches.length, 0, `lastTaskListRenderSig = "" の強制クリアは 0 件であるべき (実際: ${forcedClearMatches.length})`);

  // findConnectedConvBtn による再描画後 is-opening 付与
  assert.match(popup, /function findConnectedConvBtn\(/);
  assert.match(popup, /let openingEl = findConnectedConvBtn\(convId, target\);/);

  // 下段ドック pointerdown 保留 & シグネチャ比較
  assert.match(popup, /const dockInteractionState = \{/);
  assert.match(popup, /if \(dockInteractionState\.pointerDownInDock\)/);
  assert.match(popup, /if \(dockSig === dockInteractionState\.lastRenderSig\)/);

  // 各領域シグネチャ比較
  assert.match(popup, /if \(nextCurrentRowSig !== uiState\.lastCurrentRowSig && currentRow\)/);
  assert.match(popup, /if \(nextSig === uiState\.lastWatchViewControlsSig\) return;/);
  assert.match(popup, /if \(objectBarSig === uiState\.lastObjectBarRenderSig\) return;/);
  assert.match(popup, /if \(pSig !== uiState\.lastProjectsModalSig\)/);
  assert.match(popup, /if \(tSig !== uiState\.lastTagsModalSig\)/);
  assert.match(popup, /if \(hSig !== uiState\.lastHoverCardSig\)/);
  assert.match(popup, /const changed = !themeUiState\.initialized \|\| themeUiState\.activeTheme !== nextTheme;/);

  // 非表示タブの dirty スキップと展開状態保持
  assert.match(popup, /if \(uiState\.activeTab !== "logs"\)[\s\S]*?uiState\.historyDirty = true;/);
  assert.match(popup, /uiState\.expandedHistoryKeys/);
  assert.match(popup, /if \(uiState\.activeTab !== "dashboard"\)[\s\S]*?uiState\.dashboardDirty = true;/);

  // ツールチップの計測時非表示 & 切断アンカー保護
  assert.match(popup, /richTooltipEl\.style\.visibility = "hidden";/);
  assert.match(popup, /if \(richTooltipAnchor && !richTooltipAnchor\.isConnected\)/);
});

test("PR-1: popup.css / popup.html / agy/controller.mjs のレイアウトシフト・ネスト・競合修正を検証", () => {
  const css = readText("../popup.css");
  const html = readText("../popup.html");
  const controller = readText("../agy/controller.mjs");

  // .is-pure-row ホバー時もカウント/Turbo バッジを display: none !important に統一
  assert.match(css, /\.g-square-panel\.is-upper \.g-conv-pill\.is-dense-row\.is-pure-row:hover \.g-pure-count-badge,[\s\S]*?\.g-pure-turbo-badge\s*\{\s*display:\s*none\s*!important;/);

  // #auto-approval-feedback フローティングトースト化 & #watch-search-meta オーバーレイ化
  assert.match(css, /#auto-approval-feedback\s*\{[\s\S]*?position:\s*fixed;/);
  assert.match(css, /\.g-search-meta-bar\s*\{[\s\S]*?position:\s*absolute;/);

  // scrollbar-gutter: stable
  assert.match(css, /\.g-grouped-container\s*\{[^}]*scrollbar-gutter:\s*stable;/);
  assert.match(css, /\.g-lower-body\.is-p2-body\s*\{[^}]*scrollbar-gutter:\s*stable;/);
  assert.match(css, /\.g-obj-list\s*\{[^}]*scrollbar-gutter:\s*stable;/);

  // popup.html: #usage-breakdown-box が #dock-p2-summary-strip を内包していないこと & #dock-p2-summary-strip が #active-task-dock-sheet 内直下階層にあること
  const usageBoxStart = html.indexOf('id="usage-breakdown-box"');
  const summaryStripStart = html.indexOf('id="dock-p2-summary-strip"');
  assert.ok(usageBoxStart > 0 && summaryStripStart > usageBoxStart);
  const between = html.slice(usageBoxStart, summaryStripStart);
  assert.ok(between.includes("</section>"), "#usage-panel が #dock-p2-summary-strip より前に閉じられていること");

  // #active-task-dock-sheet の div 開閉バランス検証
  const sheetStart = html.indexOf('<div id="active-task-dock-sheet"');
  const barStart = html.indexOf('<!-- 互換用非表示バー -->');
  assert.ok(sheetStart > 0 && barStart > sheetStart);
  const sheetHtml = html.slice(sheetStart, barStart);
  const opens = (sheetHtml.match(/<div\b/g) || []).length;
  const closes = (sheetHtml.match(/<\/div>/g) || []).length;
  assert.equal(opens, closes, `#active-task-dock-sheet 内の div 開閉数が一致すべき (open=${opens}, close=${closes})`);

  // agy/controller.mjs: action.onClicked で Promise.any の二重 open が解消されている
  assert.ok(!controller.includes("Promise.any(["), "action.onClicked で Promise.any による二重 sidePanel.open は禁止");
});

test("PR-1 動作検証: single-flight スケジューラのコアレスと pendingFocus 保護・世代破棄が機能する", async () => {
  const popup = readText("../popup.js");
  const schedStart = popup.indexOf("const autoApprovalRefreshState = {");
  const schedEnd = popup.indexOf("function queueSidebarAwareAutoApprovalRefresh()");
  const focusStart = popup.indexOf("let autoApprovalRenderSeq = 0;");
  const focusEnd = popup.indexOf("const SAFE_RETRY_AUTO_APPROVAL_ACTIONS =");
  assert.ok(schedStart > 0 && schedEnd > schedStart);
  assert.ok(focusStart > 0 && focusEnd > focusStart);

  let refreshCalls = 0;
  let timers = [];
  let nextTimerId = 1;
  let resolveInFlight = null;

  const ctx = {
    Date,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.push({ id, fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((t) => t.id !== id);
    },
    refreshAutoApproval: () => {
      if (ctx.autoApprovalRefreshState.inFlight) {
        ctx.autoApprovalRefreshState.rerunRequested = true;
        return;
      }
      ctx.autoApprovalRefreshState.inFlight = true;
      refreshCalls += 1;
      return new Promise((resolve) => {
        resolveInFlight = () => {
          ctx.autoApprovalRefreshState.inFlight = false;
          if (ctx.autoApprovalRefreshState.rerunRequested) {
            ctx.autoApprovalRefreshState.rerunRequested = false;
            ctx.scheduleAutoApprovalRefresh({ delayMs: 60 });
          }
          resolve();
        };
      });
    }
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${popup.slice(schedStart, schedEnd)}\n${popup.slice(focusStart, focusEnd)}\n` +
    `this.autoApprovalRefreshState = autoApprovalRefreshState;` +
    `this.scheduleAutoApprovalRefresh = scheduleAutoApprovalRefresh;` +
    `this.markPendingFocus = markPendingFocus;` +
    `this.getActivePendingFocusConvId = getActivePendingFocusConvId;` +
    `this.clearPendingFocusIfMatched = clearPendingFocusIfMatched;`,
    ctx
  );

  // 1) デバウンス窓内の連続呼び出しが 1 回にコアレスされる
  ctx.scheduleAutoApprovalRefresh();
  ctx.scheduleAutoApprovalRefresh();
  ctx.scheduleAutoApprovalRefresh();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 60);
  const firstTimer = timers.shift();
  firstTimer.fn();
  assert.equal(refreshCalls, 1);

  // 2) 飛行中に複数回来ても完了後に 1 回だけ再実行予約される
  ctx.scheduleAutoApprovalRefresh();
  ctx.scheduleAutoApprovalRefresh();
  assert.equal(refreshCalls, 1);
  assert.equal(ctx.autoApprovalRefreshState.rerunRequested, true);
  resolveInFlight();
  assert.equal(timers.length, 1, "飛行中要求は完了後に 1 回だけ再実行予約される");
  timers.shift().fn();
  assert.equal(refreshCalls, 2);

  // 3) pendingFocus 保護と一致解除
  ctx.markPendingFocus("conv-target", 2500);
  assert.equal(ctx.getActivePendingFocusConvId(), "conv-target");
  ctx.clearPendingFocusIfMatched("conv-old");
  assert.equal(ctx.getActivePendingFocusConvId(), "conv-target", "別タブ ID では解除されない");
  ctx.clearPendingFocusIfMatched("conv-target");
  assert.equal(ctx.getActivePendingFocusConvId(), "", "目的タブ ID 到達で即解除される");
});

test("PR-1 回帰テスト: renderAutoApproval 経路の楽観描画で pendingFocus 保護が消えず旧 activeTab で巻き戻らない", () => {
  const popup = readText("../popup.js");

  // renderAutoApproval 本体で clearPendingFocusIfMatched を呼んでいないこと（楽観描画での即解除防止）
  const renderStart = popup.indexOf("function renderAutoApproval(payload) {");
  const renderEnd = popup.indexOf("async function refreshAutoApproval() {", renderStart);
  assert.ok(renderStart > 0 && renderEnd > renderStart);
  const renderBody = popup.slice(renderStart, renderEnd);
  assert.ok(
    !renderBody.includes("clearPendingFocusIfMatched("),
    "renderAutoApproval 内で clearPendingFocusIfMatched を呼ぶと楽観描画直後に保護が解除される"
  );

  // applyFastFocusResult + renderAutoApproval 内の保護ブロックを切り出して実挙動を検証
  const focusStart = popup.indexOf("let autoApprovalRenderSeq = 0;");
  const focusEnd = popup.indexOf("const SAFE_RETRY_AUTO_APPROVAL_ACTIONS =");
  const fastFocusStart = popup.indexOf("let postFocusRefreshTimer = null;");
  const fastFocusEnd = popup.indexOf("function renderAutoApproval(payload) {", fastFocusStart);
  const guardStart = popup.indexOf("const protectedFocusId = getActivePendingFocusConvId();", renderStart);
  const guardEnd = popup.indexOf("// 上段の一覧フィルタ自動追従はオプトイン", guardStart);
  const dockGuardStart = popup.indexOf("if (payload.activeTab?.id && !protectedFocusId)", guardEnd);
  const dockGuardEnd = popup.indexOf("const dockFallbackConv =", dockGuardStart);
  assert.ok(focusStart > 0 && fastFocusStart > 0 && guardStart > 0 && dockGuardStart > 0);

  const guardSnippet = `${popup.slice(guardStart, guardEnd)}\n${popup.slice(dockGuardStart, dockGuardEnd)}`;
  const ctx = {
    Date,
    setTimeout: () => 1,
    clearTimeout: () => {},
    scheduleAutoApprovalRefresh: () => {},
    projectUiState: { lastActiveTabId: "conv-A", selectedDetailConvId: "conv-A" },
    uiState: {
      lastPayload: {
        config: {},
        activeTab: { id: "conv-A", title: "Task A" }
      }
    }
  };
  ctx.renderAutoApproval = (payload) => {
    const activeTab = payload.activeTab;
    const merged = [
      { id: "conv-A", title: "Task A" },
      { id: "conv-B", title: "Task B" }
    ];
    ctx.__tmpPayload = payload;
    ctx.__tmpActiveTab = activeTab;
    ctx.__tmpMerged = merged;
    vm.runInContext(
      `(() => { const payload = __tmpPayload; const activeTab = __tmpActiveTab; const merged = __tmpMerged;\n${guardSnippet}\n})();`,
      ctx
    );
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${popup.slice(focusStart, focusEnd)}\n${popup.slice(fastFocusStart, fastFocusEnd)}\n` +
    `this.markPendingFocus = markPendingFocus;` +
    `this.getActivePendingFocusConvId = getActivePendingFocusConvId;` +
    `this.applyFastFocusResult = applyFastFocusResult;`,
    ctx
  );

  // 1) conv-B クリック → 楽観描画（scheduleFullSync === false）後でも pendingFocus 保護が維持される
  ctx.markPendingFocus("conv-B", 2500);
  ctx.applyFastFocusResult({ activeTab: { id: "conv-B", title: "Task B" } }, false);
  assert.equal(ctx.getActivePendingFocusConvId(), "conv-B", "楽観描画後に pendingFocus 保護が消えてはいけない");
  assert.equal(ctx.projectUiState.selectedDetailConvId, "conv-B");
  assert.equal(ctx.projectUiState.lastActiveTabId, "conv-B");

  // 2) タブ切替遅延で旧 activeTab (conv-A) を含む status 応答が届いても conv-B から巻き戻らない
  ctx.renderAutoApproval({ config: {}, activeTab: { id: "conv-A", title: "Task A" } });
  assert.equal(ctx.getActivePendingFocusConvId(), "conv-B", "旧 activeTab 応答では解除されない");
  assert.equal(ctx.projectUiState.selectedDetailConvId, "conv-B", "selectedDetailConvId が旧 conv-A に巻き戻らない");
  assert.equal(ctx.projectUiState.lastActiveTabId, "conv-B", "lastActiveTabId が旧 conv-A に巻き戻らない");

  // 3) サーバー確定応答（scheduleFullSync === true）が conv-B を返したら即解除される
  ctx.applyFastFocusResult({ activeTab: { id: "conv-B", title: "Task B" } }, true);
  assert.equal(ctx.getActivePendingFocusConvId(), "", "サーバー確定応答一致で pendingFocus が解除される");
});
