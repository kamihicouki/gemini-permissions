export const PROJECT_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#059669",
  "#d97706",
  "#dc2626",
  "#0891b2",
  "#db2777",
  "#4f46e5"
];

export const MAX_PROJECTS = 30;
export const MAX_PROJECT_RULES = 16;

export function normalizeProjectColor(raw, fallbackIndex = 0) {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  }
  return PROJECT_COLORS[Math.abs(Number(fallbackIndex) || 0) % PROJECT_COLORS.length];
}

export function normalizeProjectRules(raw) {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,\n、]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().toLowerCase().slice(0, 64);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= MAX_PROJECT_RULES) break;
  }
  return out;
}

export function normalizeProjectId(raw, fallbackName = "") {
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
    if (cleaned && cleaned !== "all" && cleaned !== "inbox") return cleaned;
  }
  const slug = String(fallbackName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  const rand = Math.random().toString(36).slice(2, 7);
  return `proj_${slug || "item"}_${rand}`;
}

export function normalizeProjectEntry(raw, index = 0) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "";
  if (!name) return null;
  const now = Date.now();
  const defaultMode = raw.defaultMode === "turbo" || raw.defaultMode === "review" ? raw.defaultMode : "";
  const clientRequestId = typeof raw.clientRequestId === "string" && raw.clientRequestId.trim()
    ? raw.clientRequestId.trim().slice(0, 80)
    : undefined;
  return {
    id: normalizeProjectId(raw.id, name),
    name,
    color: normalizeProjectColor(raw.color, index),
    rules: normalizeProjectRules(raw.rules),
    defaultMode,
    ...(clientRequestId ? { clientRequestId } : {}),
    createdAt: Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : now
  };
}

export function normalizeProjectsList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = normalizeProjectEntry(raw[i], i);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
    if (out.length >= MAX_PROJECTS) break;
  }
  return out;
}

export function normalizeProjectIdRef(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, 48);
  if (!trimmed || trimmed === "all" || trimmed === "inbox" || trimmed === "none") return null;
  return trimmed;
}

export function matchProjectForConversation(conv, projects) {
  if (!conv || !Array.isArray(projects) || projects.length === 0) return null;
  const hayParts = [
    conv.title || "",
    ...(Array.isArray(conv.tags) ? conv.tags : []),
    ...(Array.isArray(conv.resources?.repos) ? conv.resources.repos.flatMap((r) => [r.label || "", r.shortName || ""]) : []),
    ...(Array.isArray(conv.resources?.drives) ? conv.resources.drives.map((d) => d.label || "") : []),
    ...(Array.isArray(conv.resources?.hosts) ? conv.resources.hosts.map((h) => h.label || "") : [])
  ];
  const haystack = hayParts.join(" ").toLowerCase();
  if (!haystack.trim()) return null;

  for (const proj of projects) {
    const rules = Array.isArray(proj.rules) && proj.rules.length > 0
      ? proj.rules
      : [String(proj.name || "").trim().toLowerCase()].filter((x) => x.length >= 2);
    for (const rule of rules) {
      if (rule && haystack.includes(rule)) {
        return { projectId: proj.id, projectName: proj.name, matchedRule: rule };
      }
    }
  }
  return null;
}

export function computeAutoAssignSuggestions(conversations, projects) {
  const matches = [];
  if (!Array.isArray(conversations) || !Array.isArray(projects) || projects.length === 0) {
    return { totalCount: 0, matches };
  }
  const projectSet = new Set(projects.map((p) => p.id));
  for (const conv of conversations) {
    if (!conv?.id) continue;
    if (conv.projectId && projectSet.has(conv.projectId)) continue;
    const hit = matchProjectForConversation(conv, projects);
    if (hit) {
      matches.push({
        convId: conv.id,
        projectId: hit.projectId,
        projectName: hit.projectName,
        matchedRule: hit.matchedRule
      });
    }
  }
  return { totalCount: matches.length, matches };
}

export function resolveEffectiveProjectForConversation(conv, projects, taxonomyEntry = null) {
  if (!Array.isArray(projects) || projects.length === 0) return null;
  const projectMap = new Map(projects.filter((p) => p?.id).map((p) => [p.id, p]));
  const explicitPid = normalizeProjectIdRef(taxonomyEntry?.projectId ?? conv?.projectId ?? null);
  if (explicitPid && projectMap.has(explicitPid)) {
    return { project: projectMap.get(explicitPid), source: "explicit" };
  }
  const matched = matchProjectForConversation(conv, projects);
  if (matched && projectMap.has(matched.projectId)) {
    return { project: projectMap.get(matched.projectId), source: "rule", matchedRule: matched.matchedRule };
  }
  return null;
}

export function reconcileTargetsWithProjectDefaultModes({
  targets = [],
  projects = [],
  taxonomy = {},
  sidebarCatalog = {},
  conversationResources = {},
  deletedConversations = {},
  now = Date.now(),
  normalizeUrl = (url, id) => (typeof url === "string" && url.trim() ? url.trim() : `https://gemini.google.com/app/${id}`)
} = {}) {
  const normProjects = normalizeProjectsList(projects);
  const hasAnyDefaultMode = normProjects.some((p) => p.defaultMode === "turbo" || p.defaultMode === "review");
  const nextTargets = Array.isArray(targets) ? targets.map((t) => ({ ...t })) : [];
  const targetIdxById = new Map();
  for (let i = 0; i < nextTargets.length; i++) {
    if (nextTargets[i]?.id) targetIdxById.set(nextTargets[i].id, i);
  }
  if (!hasAnyDefaultMode && !nextTargets.some((t) => t.modeSource === "project-default")) {
    return { targets: nextTargets, changed: false, newlyEnabledIds: [], disabledIds: [] };
  }

  const candidateIds = new Set();
  for (const t of nextTargets) if (t?.id) candidateIds.add(t.id);
  if (sidebarCatalog && typeof sidebarCatalog === "object") {
    for (const cid of Object.keys(sidebarCatalog)) if (cid) candidateIds.add(cid);
  }
  if (taxonomy && typeof taxonomy === "object") {
    for (const cid of Object.keys(taxonomy)) if (cid) candidateIds.add(cid);
  }
  if (conversationResources && typeof conversationResources === "object") {
    for (const cid of Object.keys(conversationResources)) if (cid) candidateIds.add(cid);
  }

  let changed = false;
  const newlyEnabledIds = [];
  const disabledIds = [];

  for (const cid of candidateIds) {
    if (!cid || (deletedConversations && cid in deletedConversations)) continue;
    const tax = taxonomy && typeof taxonomy === "object" ? taxonomy[cid] : null;
    const cat = sidebarCatalog && typeof sidebarCatalog === "object" ? sidebarCatalog[cid] : null;
    const res = conversationResources && typeof conversationResources === "object" ? conversationResources[cid] : null;
    const existingIdx = targetIdxById.has(cid) ? targetIdxById.get(cid) : -1;
    const existing = existingIdx >= 0 ? nextTargets[existingIdx] : null;

    // Respect user manual overrides
    if (existing && existing.modeSource !== "project-default") {
      continue;
    }

    const isArchived = tax?.archived === true;
    const title = (cat?.title || existing?.title || tax?.archivedTitle || "").trim();
    const convObj = {
      id: cid,
      title,
      projectId: tax?.projectId || null,
      tags: Array.isArray(tax?.tags) ? tax.tags : [],
      resources: res || null
    };
    const resolved = resolveEffectiveProjectForConversation(convObj, normProjects, tax);
    const desiredDefault = isArchived ? "" : (resolved?.project?.defaultMode || "");

    if (desiredDefault === "turbo") {
      if (!existing) {
        const added = {
          id: cid,
          url: normalizeUrl(cat?.url || tax?.archivedUrl || "", cid),
          title: title || `会話 ${cid.slice(0, 8)}`,
          mode: "turbo",
          watching: true,
          modeSource: "project-default",
          addedAt: now
        };
        targetIdxById.set(cid, nextTargets.length);
        nextTargets.push(added);
        newlyEnabledIds.push(cid);
        changed = true;
      } else if (existing.mode !== "turbo" || existing.watching !== true) {
        nextTargets[existingIdx] = {
          ...existing,
          mode: "turbo",
          watching: true,
          modeSource: "project-default",
          title: title || existing.title
        };
        newlyEnabledIds.push(cid);
        changed = true;
      }
    } else if (existing && existing.modeSource === "project-default" && (existing.mode !== "review" || existing.watching !== false)) {
      nextTargets[existingIdx] = {
        ...existing,
        mode: "review",
        watching: false,
        modeSource: "project-default"
      };
      disabledIds.push(cid);
      changed = true;
    }
  }

  return { targets: nextTargets, changed, newlyEnabledIds, disabledIds };
}
