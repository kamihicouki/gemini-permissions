import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTaskTaxonomyEntryV5,
  shouldKeepBackgroundTab,
  planSingleTabNavigation,
  buildConversationFacets,
  computeRelatedConversations
} from "../gravity/model.mjs";

test("v5 Single-Tab SPA navigation reuses the primary Gemini tab instead of opening a new tab", () => {
  const tabs = [
    { id: 10, url: "https://example.com", active: false, lastAccessed: 100 },
    { id: 20, url: "https://gemini.google.com/app/aaa111", active: true, discarded: false, lastAccessed: 200 }
  ];
  const plan = planSingleTabNavigation({
    cid: "bbb222",
    targetUrl: "https://gemini.google.com/app/bbb222",
    allTabs: tabs,
    backgroundWatchIds: new Set()
  });
  assert.equal(plan.action, "spa-navigate");
  assert.equal(plan.tab.id, 20);
  assert.equal(plan.cid, "bbb222");
});

test("v5 Single-Tab SPA focuses dedicated tab only when explicitly opted into backgroundWatch", () => {
  const tabs = [
    { id: 20, url: "https://gemini.google.com/app/aaa111", active: true, discarded: false, lastAccessed: 300 },
    { id: 30, url: "https://gemini.google.com/app/bg999", active: false, discarded: false, lastAccessed: 200 }
  ];
  // Navigating to explicitly background-watched task focuses its dedicated tab
  const bgPlan = planSingleTabNavigation({
    cid: "bg999",
    targetUrl: "https://gemini.google.com/app/bg999",
    allTabs: tabs,
    backgroundWatchIds: new Set(["bg999"])
  });
  assert.equal(bgPlan.action, "focus-tab");
  assert.equal(bgPlan.tab.id, 30);

  // Navigating to a normal task reuses the non-background primary tab via SPA
  const normalPlan = planSingleTabNavigation({
    cid: "ccc333",
    targetUrl: "https://gemini.google.com/app/ccc333",
    allTabs: tabs,
    backgroundWatchIds: new Set(["bg999"])
  });
  assert.equal(normalPlan.action, "spa-navigate");
  assert.equal(normalPlan.tab.id, 20);
});

test("v5 Single-Tab SPA creates a tab only when zero Gemini tabs are open", () => {
  const plan = planSingleTabNavigation({
    cid: "aaa111",
    targetUrl: "https://gemini.google.com/app/aaa111",
    allTabs: [{ id: 1, url: "https://github.com/kamihicouki", active: true }]
  });
  assert.equal(plan.action, "create-tab");
  assert.equal(plan.tab, null);
});

test("v5 backgroundWatch opt-in & pseudo-archive gating", () => {
  const normalTarget = { id: "c1", watching: true, backgroundWatch: false };
  const optedTarget = { id: "c2", watching: true, backgroundWatch: true };
  assert.equal(shouldKeepBackgroundTab(normalTarget, normalizeTaskTaxonomyEntryV5(null)), false);
  assert.equal(shouldKeepBackgroundTab(optedTarget, normalizeTaskTaxonomyEntryV5(null)), true);
  // Archiving disables background tab retention
  assert.equal(
    shouldKeepBackgroundTab(optedTarget, normalizeTaskTaxonomyEntryV5({ archived: true, backgroundWatch: true })),
    false
  );
});

test("v5 flat facets & Relations neighborhood scoring excludes archived items by default", () => {
  const focus = {
    id: "focus1",
    title: "Gemini Gravity v5",
    category: "dev",
    userTags: ["gravity", "ui"],
    autoTags: ["chrome"],
    archived: false,
    resources: {
      repos: [{ key: "kamihicouki/gemini-permissions", label: "gemini-permissions" }],
      desktops: [{ key: "macbook-air", label: "MacBook Air" }],
      hosts: []
    }
  };
  const facets = buildConversationFacets(focus);
  assert.ok(facets.some((f) => f.key === "tag:gravity" && f.kind === "user-tag"));
  assert.ok(facets.some((f) => f.key === "repo:kamihicouki/gemini-permissions" && f.kind === "repo"));

  const all = [
    focus,
    {
      id: "rel-strong",
      title: "Sidebar SPA Fix",
      category: "dev",
      userTags: ["gravity"],
      autoTags: [],
      archived: false,
      lastActivityAt: 100,
      resources: { repos: [{ key: "kamihicouki/gemini-permissions", label: "gemini-permissions" }], desktops: [], hosts: [] }
    },
    {
      id: "rel-archived",
      title: "Old Archived Gravity Task",
      category: "dev",
      userTags: ["gravity"],
      autoTags: [],
      archived: true,
      lastActivityAt: 999,
      resources: { repos: [{ key: "kamihicouki/gemini-permissions", label: "gemini-permissions" }], desktops: [], hosts: [] }
    },
    {
      id: "rel-weak",
      title: "Another Dev Task",
      category: "dev",
      userTags: [],
      autoTags: [],
      archived: false,
      lastActivityAt: 500,
      resources: { repos: [], desktops: [], hosts: [] }
    }
  ];

  const related = computeRelatedConversations(focus, all);
  assert.equal(related.length, 2);
  assert.equal(related[0].conv.id, "rel-strong");
  assert.equal(related[1].conv.id, "rel-weak");
  assert.ok(!related.some((r) => r.conv.id === "rel-archived"));
});
