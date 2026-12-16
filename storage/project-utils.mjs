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
  return {
    id: normalizeProjectId(raw.id, name),
    name,
    color: normalizeProjectColor(raw.color, index),
    rules: normalizeProjectRules(raw.rules),
    defaultMode,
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
