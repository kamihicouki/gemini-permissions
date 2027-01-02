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
  normalizeProjectsList,
  reconcileTargetsWithProjectDefaultModes,
  resolveEffectiveProjectForConversation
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

test("v4.19.17: reconcileTargetsWithProjectDefaultModes auto-enables Turbo for explicit & rule-matched projects, preserves manual overrides, and reverts project-default targets when disabled or archived", () => {
  const projects = normalizeProjectsList([
    { id: "proj_f3", name: "f3", color: "#059669", rules: ["フィールドファインダー", "field-finder"], defaultMode: "turbo" },
    { id: "proj_rev", name: "Docs", color: "#2563eb", rules: ["docs"], defaultMode: "review" }
  ]);
  const sidebarCatalog = {
    c_f3_rule: { id: "c_f3_rule", title: "フィールドファインダー通知の遅延調査", url: "https://gemini.google.com/app/c_f3_rule" },
    c_f3_explicit: { id: "c_f3_explicit", title: "本番環境へのデプロイ作業", url: "https://gemini.google.com/app/c_f3_explicit" },
    c_manual_rev: { id: "c_manual_rev", title: "field-finder 手動レビュー維持", url: "https://gemini.google.com/app/c_manual_rev" },
    c_archived: { id: "c_archived", title: "field-finder 過去ログ", url: "https://gemini.google.com/app/c_archived" }
  };
  const taxonomy = {
    c_f3_explicit: { projectId: "proj_f3", archived: false, tags: [] },
    c_archived: { projectId: "proj_f3", archived: true, tags: [] }
  };
  const initialTargets = [
    { id: "c_manual_rev", url: "https://gemini.google.com/app/c_manual_rev", title: "field-finder 手動レビュー維持", mode: "review", watching: false, modeSource: "manual", addedAt: 1000 }
  ];

  assert.equal(resolveEffectiveProjectForConversation({ id: "c_f3_rule", title: sidebarCatalog.c_f3_rule.title }, projects)?.project.id, "proj_f3");

  const pass1 = reconcileTargetsWithProjectDefaultModes({
    targets: initialTargets,
    projects,
    taxonomy,
    sidebarCatalog,
    now: 2000
  });
  assert.equal(pass1.changed, true);
  assert.deepEqual(pass1.newlyEnabledIds.sort(), ["c_f3_explicit", "c_f3_rule"]);
  const byId1 = new Map(pass1.targets.map((t) => [t.id, t]));
  assert.equal(byId1.get("c_f3_rule")?.mode, "turbo");
  assert.equal(byId1.get("c_f3_rule")?.watching, true);
  assert.equal(byId1.get("c_f3_rule")?.modeSource, "project-default");
  assert.equal(byId1.get("c_f3_explicit")?.mode, "turbo");
  // Manual review override must stay untouched
  assert.equal(byId1.get("c_manual_rev")?.mode, "review");
  assert.equal(byId1.get("c_manual_rev")?.watching, false);
  // Archived conversation must not auto-enable Turbo
  assert.equal(byId1.has("c_archived"), false);

  // Changing proj_f3 defaultMode to "review" disables project-default targets while leaving manual targets intact
  const updatedProjects = normalizeProjectsList([
    { id: "proj_f3", name: "f3", color: "#059669", rules: ["フィールドファインダー", "field-finder"], defaultMode: "review" }
  ]);
  const pass2 = reconcileTargetsWithProjectDefaultModes({
    targets: pass1.targets,
    projects: updatedProjects,
    taxonomy,
    sidebarCatalog,
    now: 3000
  });
  assert.equal(pass2.changed, true);
  assert.deepEqual(pass2.disabledIds.sort(), ["c_f3_explicit", "c_f3_rule"]);
  const byId2 = new Map(pass2.targets.map((t) => [t.id, t]));
  assert.equal(byId2.get("c_f3_rule")?.mode, "review");
  assert.equal(byId2.get("c_f3_rule")?.watching, false);

  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  assert.ok(html.includes('id="project-modal-default-mode"'));
  assert.ok(bg.includes("syncProjectDefaultModesInStorage"));
});

test("v4.19.17 P1-4 & P2-3: serialized config mutation queue prevents races with manual Review / masterPaused=true, and unarchive immediately restores project defaultMode Turbo", async () => {
  const projects = normalizeProjectsList([
    { id: "proj_f3", name: "f3", color: "#059669", rules: ["field-finder"], defaultMode: "turbo" }
  ]);
  const sidebarCatalog = {
    c_race_1: { id: "c_race_1", title: "field-finder pipeline", url: "https://gemini.google.com/app/c_race_1" },
    c_race_2: { id: "c_race_2", title: "field-finder availability", url: "https://gemini.google.com/app/c_race_2" }
  };

  // Simulated async storage backing autoApprovalConfigKey + taskTaxonomyKey with deliberate async delays
  let storedConfig = {
    masterPaused: false,
    targets: [
      { id: "c_race_1", url: "https://gemini.google.com/app/c_race_1", title: "field-finder pipeline", mode: "turbo", watching: true, modeSource: "project-default", addedAt: 100 }
    ]
  };
  let storedTaxonomy = {};
  let queue = Promise.resolve();
  const enqueueConfigMutation = (fn) => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const readConfig = async (delayMs = 5) => {
    await sleep(delayMs);
    return structuredClone(storedConfig);
  };
  const writeConfig = async (cfg, delayMs = 5) => {
    await sleep(delayMs);
    storedConfig = structuredClone(cfg);
  };

  const runAutoProjectSync = () => enqueueConfigMutation(async () => {
    const freshCfg = await readConfig(15);
    const res = reconcileTargetsWithProjectDefaultModes({
      targets: freshCfg.targets,
      projects,
      taxonomy: structuredClone(storedTaxonomy),
      sidebarCatalog,
      now: 500
    });
    if (res.changed) {
      freshCfg.targets = res.targets;
      await writeConfig(freshCfg, 10);
    }
    return res;
  });

  const runSetMasterPaused = (paused) => enqueueConfigMutation(async () => {
    const freshCfg = await readConfig(2);
    freshCfg.masterPaused = paused;
    await writeConfig(freshCfg, 2);
    return freshCfg;
  });

  const runManualModeChange = (cid, nextMode) => enqueueConfigMutation(async () => {
    const freshCfg = await readConfig(2);
    const idx = freshCfg.targets.findIndex((t) => t.id === cid);
    freshCfg.targets[idx] = {
      ...freshCfg.targets[idx],
      mode: nextMode,
      watching: nextMode !== "review",
      modeSource: "manual"
    };
    await writeConfig(freshCfg, 2);
    return freshCfg;
  });

  // 1) Fire auto project sync (adds c_race_2) concurrently with set-master-paused(true) AND manual Turbo -> Review on c_race_1
  await Promise.all([
    runAutoProjectSync(),
    runSetMasterPaused(true),
    runManualModeChange("c_race_1", "review"),
    runAutoProjectSync()
  ]);

  assert.equal(storedConfig.masterPaused, true, "masterPaused=true must never be overwritten by concurrent project sync");
  const t1 = storedConfig.targets.find((t) => t.id === "c_race_1");
  const t2 = storedConfig.targets.find((t) => t.id === "c_race_2");
  assert.equal(t1?.mode, "review", "manual Review override must never be reverted to Turbo by concurrent project sync");
  assert.equal(t1?.modeSource, "manual");
  assert.equal(t2?.mode, "turbo", "c_race_2 must still be auto-enabled via project defaultMode");
  assert.equal(t2?.modeSource, "project-default");

  // 2) P2-3: Archive c_race_2 -> turns Review; then Unarchive c_race_2 -> immediately restores Turbo!
  storedTaxonomy.c_race_2 = { archived: true, tags: [] };
  await runAutoProjectSync();
  assert.equal(storedConfig.targets.find((t) => t.id === "c_race_2")?.mode, "review");
  assert.equal(storedConfig.targets.find((t) => t.id === "c_race_2")?.watching, false);
  assert.equal(storedConfig.targets.find((t) => t.id === "c_race_2")?.modeSource, "project-default");

  storedTaxonomy.c_race_2 = { archived: false, tags: [] };
  await runAutoProjectSync();
  assert.equal(storedConfig.targets.find((t) => t.id === "c_race_2")?.mode, "turbo");
  assert.equal(storedConfig.targets.find((t) => t.id === "c_race_2")?.watching, true);

  // 3) Verify background.js routes every single autoApprovalConfigKey write through enqueueAutoApprovalConfigMutation / mutateAutoApprovalConfig
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const setMatches = [...bg.matchAll(/chrome\.storage\.local\.set\(\{[^}]*autoApprovalConfigKey/g)];
  assert.equal(setMatches.length, 3, "all autoApprovalConfigKey writes must be consolidated inside the 3 serialized mutex helpers");
  assert.ok(bg.includes("async function mutateAutoApprovalConfig(mutator)"));
  const archiveIdx = bg.indexOf('if (message.type === "set-conversation-archived")');
  const archiveBlock = bg.slice(archiveIdx, archiveIdx + 3300);
  assert.ok(archiveBlock.includes("syncProjectDefaultModesInStorage()"), "set-conversation-archived must invoke syncProjectDefaultModesInStorage on unarchive/archive");
  const restoreIdx = bg.indexOf('if (message.type === "restore-deleted-conversation")');
  const restoreBlock = bg.slice(restoreIdx, restoreIdx + 1800);
  assert.ok(restoreBlock.includes("syncProjectDefaultModesInStorage()"), "restore-deleted-conversation must invoke syncProjectDefaultModesInStorage");
});

test("v4.19.17 P2-1: create-project persists clientRequestId atomically inside project record under enqueueProjectMutation and popup does not blindly retry create-project after port close", async () => {
  const bg = fs.readFileSync(new URL("../background.js", import.meta.url), "utf8");
  const popup = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");

  assert.ok(bg.includes("function enqueueProjectMutation(fn)"));
  assert.ok(bg.includes("projects.find((p) => p.clientRequestId === reqId)"));
  assert.ok(popup.includes("SAFE_RETRY_AUTO_APPROVAL_ACTIONS"));
  const safeSetMatch = popup.match(/const SAFE_RETRY_AUTO_APPROVAL_ACTIONS = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(safeSetMatch && !safeSetMatch[1].includes('"create-project"'), "create-project must NOT blindly retry on post-connection message port closed");

  // Verify normalizeProjectEntry persists clientRequestId in the exact same project object stored in [projectsKey]
  const entry = normalizeProjectEntry({
    name: "f3",
    color: "#059669",
    rules: ["field-finder"],
    defaultMode: "turbo",
    clientRequestId: "req_atomic_001"
  });
  assert.equal(entry.clientRequestId, "req_atomic_001");
  const list = normalizeProjectsList([entry]);
  assert.equal(list[0].clientRequestId, "req_atomic_001");

  // Verify concurrent duplicate create-project calls with same clientRequestId produce strictly 1 project
  let storedProjects = [];
  let q = Promise.resolve();
  const enqueueProj = (fn) => { const n = q.then(fn, fn); q = n.catch(() => {}); return n; };
  const createOnce = (reqId) => enqueueProj(async () => {
    await new Promise((r) => setTimeout(r, 5));
    const existing = storedProjects.find((p) => p.clientRequestId === reqId);
    if (existing) return { created: existing, deduplicated: true };
    const created = normalizeProjectEntry({ name: "f3", defaultMode: "turbo", clientRequestId: reqId }, storedProjects.length);
    storedProjects = normalizeProjectsList([...storedProjects, created]);
    return { created, deduplicated: false };
  });
  const [r1, r2] = await Promise.all([createOnce("req_atomic_001"), createOnce("req_atomic_001")]);
  assert.equal(storedProjects.length, 1);
  assert.equal(r1.deduplicated, false);
  assert.equal(r2.deduplicated, true);
  assert.equal(r1.created.id, r2.created.id);

  // Execute popup.js autoApprovalAction directly in a VM sandbox to verify all 3 response-loss cases:
  // (a) undefined response on create-project does NOT re-send create-project
  // (b) message port closed + status WITHOUT matching clientRequestId throws SW_UNRESPONSIVE_ERROR_MSG (does NOT falsely succeed)
  // (c) message port closed + status WITH matching clientRequestId restores createdProject so follow-up conversation assignment completes!
  const vm = await import("node:vm");
  const startIdx = popup.indexOf("const SW_UNRESPONSIVE_ERROR_MSG =");
  const endIdx = popup.indexOf("function closeModeMenu()");
  assert.ok(startIdx > 0 && endIdx > startIdx);
  const snippet = popup.slice(startIdx, endIdx);

  async function runPopupActionScenario(handler) {
    const sent = [];
    let renderedState = null;
    const ctx = {
      Number,
      String,
      Array,
      Set,
      Error,
      Promise,
      Date,
      Math,
      setTimeout: (fn) => { fn(); return 1; },
      windowId: Promise.resolve(1),
      panelKeepalivePort: {},
      connectPanelKeepalive: () => {},
      autoFeedback: { textContent: "" },
      rawElementText: new WeakMap(),
      showText: (el, txt) => {
        const nextText = txt == null ? "" : String(txt);
        ctx.rawElementText.set(el, nextText);
        el.textContent = nextText;
      },
      renderAutoApproval: (st) => { renderedState = st; },
      chrome: {
        runtime: {
          sendMessage: async (msg) => {
            sent.push(msg);
            return await handler(msg, sent);
          }
        }
      }
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(snippet, ctx);
    return { autoApprovalAction: ctx.autoApprovalAction, sent, getRenderedState: () => renderedState };
  }

  // (a) undefined response on create-project -> sends create-project ONLY ONCE (then checks status, never re-sends create-project)
  const scenUndefined = await runPopupActionScenario(async (msg) => {
    if (msg.type === "create-project") return undefined;
    if (msg.type === "status") return { config: { targets: [] }, projects: [] };
    return undefined;
  });
  await assert.rejects(
    () => scenUndefined.autoApprovalAction("create-project", { project: { name: "f3" }, clientRequestId: "req_undef_1" }),
    /拡張機能のバックグラウンドが応答しません/
  );
  assert.deepEqual(
    scenUndefined.sent.map((m) => m.type),
    ["create-project", "status"],
    "must not re-send create-project on undefined response"
  );

  // (b) message port closed + status has no matching clientRequestId -> rejects (modal stays open, error shown)
  const scenUncreated = await runPopupActionScenario(async (msg) => {
    if (msg.type === "create-project") {
      throw new Error("The message port closed before a response was received.");
    }
    if (msg.type === "status") {
      return { config: { targets: [] }, projects: [{ id: "proj_other", name: "other" }] };
    }
    return undefined;
  });
  await assert.rejects(
    () => scenUncreated.autoApprovalAction("create-project", { project: { name: "f3" }, clientRequestId: "req_lost_uncreated" }),
    /拡張機能のバックグラウンドが応答しません/
  );
  assert.deepEqual(scenUncreated.sent.map((m) => m.type), ["create-project", "status"]);

  // (c) message port closed AFTER project persisted -> status matches clientRequestId, restores createdProject, allowing follow-up assignment
  const scenCreated = await runPopupActionScenario(async (msg) => {
    if (msg.type === "create-project") {
      throw new Error("The message port closed before a response was received.");
    }
    if (msg.type === "status") {
      return {
        config: { targets: [] },
        projects: [{ id: "proj_f3_ok", name: "f3", defaultMode: "turbo", clientRequestId: "req_lost_created" }]
      };
    }
    if (msg.type === "update-task-taxonomy") {
      return { config: { targets: [] }, projects: [{ id: "proj_f3_ok", name: "f3" }], assignedOk: msg.patch.projectId };
    }
    return undefined;
  });
  const recoveredPayload = await scenCreated.autoApprovalAction("create-project", {
    project: { name: "f3", defaultMode: "turbo" },
    clientRequestId: "req_lost_created"
  });
  assert.equal(recoveredPayload.createdProject?.id, "proj_f3_ok");
  const assignPayload = await scenCreated.autoApprovalAction("update-task-taxonomy", {
    id: "c_assign_after_recover",
    patch: { projectId: recoveredPayload.createdProject.id }
  });
  assert.equal(assignPayload.assignedOk, "proj_f3_ok");

  // (d) Codex P2: incomplete normal response { config: {} } (missing createdProject.id) on create-project:
  //     must NOT treat { config: {} } as success; must run status verification -> recover ONLY when clientRequestId matches, else reject for ALL callers!
  const scenPartialUnmatched = await runPopupActionScenario(async (msg) => {
    if (msg.type === "create-project") return { config: { targets: [] } };
    if (msg.type === "status") return { config: { targets: [] }, projects: [] };
    return undefined;
  });
  await assert.rejects(
    () => scenPartialUnmatched.autoApprovalAction("create-project", { project: { name: "f3" }, clientRequestId: "req_partial_miss" }),
    /拡張機能のバックグラウンドが応答しません/
  );
  assert.deepEqual(scenPartialUnmatched.sent.map((m) => m.type), ["create-project", "status"]);

  const scenPartialMatched = await runPopupActionScenario(async (msg) => {
    if (msg.type === "create-project") return { config: { targets: [] } };
    if (msg.type === "status") {
      return {
        config: { targets: [] },
        projects: [{ id: "proj_f3_recovered", name: "f3", clientRequestId: "req_partial_hit" }]
      };
    }
    return undefined;
  });
  const partialRecovered = await scenPartialMatched.autoApprovalAction("create-project", {
    project: { name: "f3" },
    clientRequestId: "req_partial_hit"
  });
  assert.equal(partialRecovered.createdProject?.id, "proj_f3_recovered");
  assert.deepEqual(scenPartialMatched.sent.map((m) => m.type), ["create-project", "status"]);
});
