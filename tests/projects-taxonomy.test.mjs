import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  PROJECT_COLORS,
  computeAutoAssignSuggestions,
  matchProjectForConversation,
  normalizeProjectColor,
  normalizeProjectEntry,
  normalizeProjectIdRef,
  normalizeProjectRules,
  normalizeProjectsList
} from "../storage/project-utils.mjs";

test("normalizeProjectRules parses comma/newline/Japanese-comma separated rules and deduplicates", () => {
  assert.deepEqual(
    normalizeProjectRules(" Gemini-Permissions, gravity、sidepanel\nGEMINI-PERMISSIONS "),
    ["gemini-permissions", "gravity", "sidepanel"]
  );
  assert.deepEqual(normalizeProjectRules(["  Hermes  ", "", "hermes", "worker-v3"]), ["hermes", "worker-v3"]);
});

test("normalizeProjectEntry and normalizeProjectsList validate names, colors, and deduplicate IDs", () => {
  assert.equal(normalizeProjectEntry({ name: "   " }), null);
  const p = normalizeProjectEntry({ id: "proj_gp", name: "Gemini Permissions", color: "#2563EB", rules: "gemini-permissions, gravity" });
  assert.equal(p.id, "proj_gp");
  assert.equal(p.name, "Gemini Permissions");
  assert.equal(p.color, "#2563eb");
  assert.deepEqual(p.rules, ["gemini-permissions", "gravity"]);

  assert.equal(normalizeProjectColor("invalid", 1), PROJECT_COLORS[1]);
  assert.equal(normalizeProjectIdRef("all"), null);
  assert.equal(normalizeProjectIdRef("inbox"), null);
  assert.equal(normalizeProjectIdRef("proj_gp"), "proj_gp");

  const list = normalizeProjectsList([
    { id: "proj_a", name: "A" },
    { id: "proj_a", name: "Duplicate A" },
    { id: "proj_b", name: "B", color: "#059669" },
    { name: "" }
  ]);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, "A");
  assert.equal(list[1].color, "#059669");
});

test("matchProjectForConversation and computeAutoAssignSuggestions match repos, titles, and tags while skipping assigned items", () => {
  const projects = normalizeProjectsList([
    { id: "proj_gp", name: "Gemini Permissions", color: "#2563eb", rules: ["gemini-permissions", "gravity"] },
    { id: "proj_hermes", name: "Hermes Agent", color: "#7c3aed", rules: ["hermes", "worker-v3"] }
  ]);

  const conversations = [
    {
      id: "conv1",
      title: "サイドバー高密度化",
      projectId: null,
      tags: [],
      resources: { repos: [{ label: "kamihicouki/gemini-permissions", shortName: "gemini-permissions" }], drives: [], hosts: [] }
    },
    {
      id: "conv2",
      title: "Hermesプラグイン管理画面の消失調査",
      projectId: null,
      tags: ["ops"],
      resources: { repos: [], drives: [], hosts: [{ label: "worker-v3" }] }
    },
    {
      id: "conv3",
      title: "既に分類済みの会話",
      projectId: "proj_gp",
      tags: ["hermes"],
      resources: { repos: [], drives: [], hosts: [] }
    },
    {
      id: "conv4",
      title: "ディーター・ラムスの人物調査",
      projectId: null,
      tags: ["design"],
      resources: { repos: [], drives: [], hosts: [] }
    }
  ];

  assert.equal(matchProjectForConversation(conversations[0], projects)?.projectId, "proj_gp");
  assert.equal(matchProjectForConversation(conversations[1], projects)?.projectId, "proj_hermes");
  assert.equal(matchProjectForConversation(conversations[3], projects), null);

  const suggestions = computeAutoAssignSuggestions(conversations, projects);
  assert.equal(suggestions.totalCount, 2);
  assert.deepEqual(
    suggestions.matches.map((m) => [m.convId, m.projectId]),
    [
      ["conv1", "proj_gp"],
      ["conv2", "proj_hermes"]
    ]
  );
});

test("popup.html contains v4.3.0 high-density project pills, auto-follow toggle, and active task dock elements", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  for (const id of [
    "watch-autofollow-toggle",
    "watch-turbo-filter-toggle",
    "watch-density-toggle",
    "watch-project-pills",
    "watch-subtag-bar",
    "watch-autoassign-bar",
    "active-task-dock",
    "active-task-dock-bar",
    "active-task-dock-sheet",
    "project-modal-backdrop",
    "task-meta-projects",
    "watch-projects-modal-btn",
    "watch-tags-modal-btn",
    "watch-active-filters",
    "projects-list-modal-backdrop",
    "tags-list-modal-backdrop",
    "task-hover-card",
    "watch-upper-square",
    "watch-bg-open-icon-btn",
    "dock-tab-btn-meta",
    "dock-tab-btn-links",
    "dock-tab-btn-usage",
    "dock-pane-usage"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing expected element #${id} in popup.html`);
  }
});
