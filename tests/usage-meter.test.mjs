import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isOfficialUsageUrl,
  parseOfficialUsageText,
  computeUsagePaceMetrics
} from "../storage/usage-meter-utils.mjs";

test("isOfficialUsageUrl matches official Gemini usage pages only", () => {
  assert.equal(isOfficialUsageUrl("https://gemini.google.com/usage"), true);
  assert.equal(isOfficialUsageUrl("https://gemini.google.com/u/0/usage?hl=ja"), true);
  assert.equal(isOfficialUsageUrl("https://gemini.google.com/app/abcdef123456"), false);
  assert.equal(isOfficialUsageUrl("https://example.com/usage"), false);
});

test("parseOfficialUsageText parses Japanese official usage page accurately", () => {
  const now = new Date(2026, 11, 16, 17, 0, 0).getTime(); // 2026-12-16 17:00 local
  const sample = `
使用量上限 ULTRA
Gemini を使用できる時間は、プランの上限によって決まります。
更新: たった今

現在の使用量
7% 使用中
21:25にリセット

1週間の上限
23% 使用中
12月21日の10:25にリセットされます
`;
  const parsed = parseOfficialUsageText(sample, now);
  assert.ok(parsed);
  assert.equal(parsed.planLabel, "ULTRA");
  assert.equal(parsed.updatedLabel, "たった今");
  assert.equal(parsed.fiveHourPct, 7);
  assert.equal(parsed.fiveHourResetLabel, "21:25にリセット");
  assert.equal(parsed.weeklyPct, 23);
  assert.equal(parsed.weeklyResetLabel, "12月21日の10:25にリセットされます");

  const metrics = computeUsagePaceMetrics(parsed, now);
  assert.equal(metrics.hasData, true);
  assert.equal(metrics.elapsedPct, 32);
  assert.equal(metrics.diffPt, -9);
  assert.equal(metrics.paceLevel, "ok");
  assert.equal(metrics.paceLabel, "適正ペース");
  assert.equal(metrics.fiveHourLevel, "ok");
  assert.equal(metrics.remainingWeeklyPct, 77);
  assert.equal(metrics.projectedWeeklyPct, 72);
});

test("parseOfficialUsageText parses English official usage page accurately", () => {
  const now = new Date(2026, 11, 16, 17, 0, 0).getTime();
  const sample = `
Usage limits AI PRO
Updated: Just now
Current usage
62% used
Resets at 9:25 PM
Weekly limit
58% used
Resets Dec 21 at 10:25 AM
`;
  const parsed = parseOfficialUsageText(sample, now);
  assert.ok(parsed);
  assert.equal(parsed.planLabel, "AI PRO");
  assert.equal(parsed.fiveHourPct, 62);
  assert.equal(parsed.weeklyPct, 58);

  const metrics = computeUsagePaceMetrics(parsed, now);
  assert.equal(metrics.fiveHourLevel, "warn");
  assert.equal(metrics.paceLevel, "over");
  assert.equal(metrics.paceLabel, "使いすぎ注意");
});

test("computeUsagePaceMetrics classifies warn and idle states properly", () => {
  const idle = computeUsagePaceMetrics(null);
  assert.equal(idle.hasData, false);
  assert.equal(idle.paceLevel, "idle");

  const now = new Date(2026, 11, 16, 17, 0, 0).getTime();
  const resetAt = new Date(2026, 11, 21, 10, 25, 0).getTime(); // ~32% elapsed
  const warn = computeUsagePaceMetrics({
    fiveHourPct: 82,
    weeklyPct: 44,
    weeklyResetAt: resetAt,
    fetchedAt: now
  }, now);
  assert.equal(warn.fiveHourLevel, "over");
  assert.equal(warn.paceLevel, "warn");
  assert.equal(warn.paceLabel, "ややハイペース");
  assert.equal(warn.diffPt, 12);
});

test("popup.html includes tachometer header button and official-style usage popover", () => {
  const html = readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  for (const id of [
    'id="usage-meter-btn"',
    'id="usage-tacho-needle"',
    'id="usage-fuel-fill"',
    'id="usage-fuel-pace"',
    'id="usage-meter-popover"',
    'id="usage-pop-sync"',
    'id="usage-pop-wk-pace-marker"'
  ]) {
    assert.ok(html.includes(id), `missing ${id} in popup.html`);
  }
});

test("parseOfficialUsageText handles spaced Japanese heading '1 週間の上限'", () => {
  const now = new Date(2026, 11, 16, 20, 4, 0).getTime();
  const sample = `
使用量上限 ULTRA
更新: たった今

現在の使用量
38% 使用中
21:25にリセット

1 週間の上限
26% 使用中
12 月 21 日の 10:25 にリセットされます
`;
  const parsed = parseOfficialUsageText(sample, now);
  assert.ok(parsed);
  assert.equal(parsed.fiveHourPct, 38);
  assert.equal(parsed.weeklyPct, 26);
  assert.ok(parsed.weeklyResetAt > now);
  const metrics = computeUsagePaceMetrics(parsed, now);
  assert.equal(metrics.hasData, true);
  assert.equal(metrics.remainingWeeklyPct, 74);
  assert.equal(metrics.paceLevel, "ok");
});

test("computeUsagePaceMetrics does not warn when weekly usage is below elapsed pace (e.g. 75% at 100% elapsed)", () => {
  const now = new Date(2026, 11, 21, 18, 4, 0).getTime();
  const resetAt = new Date(2026, 11, 21, 18, 25, 0).getTime(); // ~100% elapsed
  const metrics = computeUsagePaceMetrics({
    fiveHourPct: 9,
    weeklyPct: 75,
    weeklyResetAt: resetAt,
    fetchedAt: now
  }, now);
  assert.equal(metrics.elapsedPct, 100);
  assert.equal(metrics.diffPt, -25);
  assert.equal(metrics.paceLevel, "ok");
  assert.equal(metrics.paceLabel, "余裕あり");

  const lateOnPace = computeUsagePaceMetrics({
    fiveHourPct: 12,
    weeklyPct: 88,
    weeklyResetAt: new Date(2026, 11, 22, 2, 0, 0).getTime(), // ~95% elapsed
    fetchedAt: now
  }, now);
  assert.equal(lateOnPace.paceLevel, "ok");
  assert.equal(lateOnPace.paceLabel, "適正ペース");

  const nearCap = computeUsagePaceMetrics({
    fiveHourPct: 20,
    weeklyPct: 96,
    weeklyResetAt: resetAt,
    fetchedAt: now
  }, now);
  assert.equal(nearCap.paceLevel, "over");
  assert.equal(nearCap.paceLabel, "上限間近");
});
