import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("v4.20.2: preserves page-bridge.js bootGraceMs on cold background tabs and passes config + isPatrolWorker", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");
  const backgroundJs = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  assert.match(
    contentJs,
    /preserveColdBackgroundBootGrace\s*=\s*!active\s*&&\s*autoApprovalRevision === 0\s*&&\s*document\.visibilityState !== "visible"/,
    "syncPageBridgeState must preserve page-bridge.js bootGraceMs before first config on hidden tabs"
  );
  assert.match(
    backgroundJs,
    /const isPatrolWorker = patrolRuntime\.patrolTabId !== null && tab\.id === patrolRuntime\.patrolTabId;/,
    "deliverAutoApprovalToTab must pass isPatrolWorker flag"
  );
  assert.match(
    backgroundJs,
    /type:\s*"patrol-navigate",\s*\n\s*id:\s*nextTarget\.id,\s*\n\s*url:\s*nextTarget\.url,\s*\n\s*config,\s*\n\s*isPatrolWorker:\s*true/,
    "patrol-navigate must pass config and isPatrolWorker: true"
  );
  assert.match(
    contentJs,
    /if \(typeof message\.isPatrolWorker === "boolean"\)/,
    "content.js config/heartbeat must honor isPatrolWorker"
  );
});

test("v4.20.2: unfreezes live DOM nativeStatus & new-task sidebarIndex under preserveOrder and wakes patrol on unread", () => {
  const backgroundJs = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");

  assert.match(
    backgroundJs,
    /const liveDomItem = !fromRpc && item\.inLiveDom !== false;/,
    "upsertSidebarCatalog must distinguish live non-RPC DOM items"
  );
  assert.match(
    backgroundJs,
    /else if \(entry\.nativeStatus === "running" \|\| entry\.nativeStatus === "unread"\)/,
    "upsertSidebarCatalog must wake patrol when watched tasks report unread"
  );
  assert.match(
    backgroundJs,
    /else if \(nativeStatus === "running" \|\| nativeStatus === "unread" \|\| isHot\)/,
    "runPatrolTick must prioritize unread watched tasks in Tier 2"
  );
  assert.match(
    backgroundJs,
    /else if \(!config\.patrolAutoHibernate\)\s*\{/,
    "runPatrolTick Tier 4 must sweep all watched tasks when patrolAutoHibernate is OFF"
  );
});

test("v4.20.2: getSidebarRowContainer handles non-<a> sidebar items and content.js rescues unfocused windows & compound approval labels", () => {
  const contentJs = fs.readFileSync(new URL("../content.js", import.meta.url), "utf8");

  const rowIdx = contentJs.indexOf("function getSidebarRowContainer(");
  assert.ok(rowIdx > 0, "getSidebarRowContainer must exist");
  const rowBlock = contentJs.slice(rowIdx, rowIdx + 900);
  assert.ok(
    rowBlock.includes("extractConversationIdFromSidebarNode(a).id") && rowBlock.includes("sidebarConvItemSelector"),
    "getSidebarRowContainer must use extractConversationIdFromSidebarNode and sidebarConvItemSelector"
  );

  assert.match(
    contentJs,
    /const isUnfocusedWindow = typeof document\.hasFocus === "function" && !document\.hasFocus\(\);/,
    "isElementVisibleOrBackgroundLive must rescue content-visibility:auto in unfocused Chrome windows"
  );
  assert.match(
    contentJs,
    /keepBackgroundChatPinnedToBottom\(true\);/,
    "heartbeat must allow pinning chat bottom on unfocused windows"
  );
  for (const label of ["承認して続行", "許可して続行", "確認して続行", "タスクを承認", "ブロックを解除", "再開", "Approve and continue", "Allow and continue", "Unblock", "Resume"]) {
    assert.ok(
      contentJs.includes("pairedYesAllowLabelPattern"),
      "pairedYesAllowLabelPattern must be defined"
    );
    // Verify regexes match expected compound labels
    const allowMatch = contentJs.match(/const allowLabelPattern = (\/.*\/i);/);
    assert.ok(allowMatch, "allowLabelPattern regex literal must exist");
    const allowRe = new RegExp(allowMatch[1].slice(1, -2), "i");
    assert.equal(allowRe.test(label), true, `allowLabelPattern must match "${label}"`);
  }
});
