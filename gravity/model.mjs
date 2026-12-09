// Gemini Gravity v5 — Pure Core Model (Single-Tab SPA, Pseudo-Archive, Flat Facets & 3-Pane Relations)

export const VALID_PANE_MODES = new Set(["relations", "index", "split"]);
export const VALID_TASK_CATEGORIES = new Set(["auto", "dev", "research", "ops", "content", "other"]);

export function normalizeTagName(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, "-").toLowerCase().slice(0, 24);
}

export function normalizeTaskTaxonomyEntryV5(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      pinned: false,
      category: "auto",
      tags: [],
      archived: false,
      archivedAt: 0,
      backgroundWatch: false
    };
  }
  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.map(normalizeTagName).filter(Boolean))).slice(0, 12)
    : [];
  const archived = raw.archived === true;
  const archivedAt = archived && Number.isFinite(raw.archivedAt) && raw.archivedAt > 0
    ? raw.archivedAt
    : (archived ? Date.now() : 0);
  return {
    pinned: raw.pinned === true,
    category: VALID_TASK_CATEGORIES.has(raw.category) ? raw.category : "auto",
    tags,
    archived,
    archivedAt,
    backgroundWatch: raw.backgroundWatch === true
  };
}

export function shouldKeepBackgroundTab(target, taxonomyEntry) {
  if (!target || target.watching !== true) return false;
  const explicitBg = target.backgroundWatch === true || taxonomyEntry?.backgroundWatch === true;
  if (!explicitBg) return false;
  if (taxonomyEntry?.archived === true) return false;
  return true;
}

export function extractConversationIdFromUrl(value, geminiOrigin = "https://gemini.google.com") {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.origin !== geminiOrigin) return "";
    const match = url.pathname.match(/^(?:\/u\/\d+)?\/app\/([A-Za-z0-9_-]+)(?:\/|$)/);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}

export function isGeminiAppTabUrl(value, geminiOrigin = "https://gemini.google.com") {
  if (typeof value !== "string" || !value) return false;
  try {
    const url = new URL(value);
    if (url.origin !== geminiOrigin) return false;
    return /^(?:\/u\/\d+)?\/app(?:\/|$)/.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Decides how to navigate to a target conversation under v5 Single-Tab SPA First policy.
 * - Never opens a new tab if any Gemini tab already exists (reuses primary Gemini tab via SPA).
 * - If the target is explicitly opted into backgroundWatch AND already has a dedicated open tab,
 *   focuses that tab directly so its background approval DOM is preserved.
 * - Otherwise picks the active/most-recent non-background-pinned Gemini tab and requests SPA navigation.
 */
export function planSingleTabNavigation({
  cid = "",
  targetUrl = "",
  allTabs = [],
  backgroundWatchIds = new Set(),
  preferredTabId = null
} = {}) {
  const geminiTabs = (Array.isArray(allTabs) ? allTabs : []).filter((t) =>
    t && typeof t.id === "number" && isGeminiAppTabUrl(t.url || t.pendingUrl || "")
  );

  // 1. If target is already open in the active Gemini tab, just focus it (no reload)
  if (cid) {
    const exactMatches = geminiTabs.filter((t) => extractConversationIdFromUrl(t.url || t.pendingUrl || "") === cid);
    const activeExact = exactMatches.find((t) => t.active && !t.discarded);
    if (activeExact) {
      return { action: "focus-tab", tab: activeExact, cid, targetUrl, reason: "already-active" };
    }
    // If explicitly background-watched and already open in a dedicated tab, focus that tab
    if (backgroundWatchIds instanceof Set && backgroundWatchIds.has(cid) && exactMatches.length > 0) {
      const bestExact = exactMatches.find((t) => !t.discarded) || exactMatches[0];
      return { action: "focus-tab", tab: bestExact, cid, targetUrl, reason: "background-watch-tab" };
    }
    // If there is only one Gemini tab and it already shows this conversation
    if (exactMatches.length > 0 && geminiTabs.length === 1) {
      return { action: "focus-tab", tab: exactMatches[0], cid, targetUrl, reason: "only-tab-exact" };
    }
  }

  if (geminiTabs.length === 0) {
    return { action: "create-tab", tab: null, cid, targetUrl, reason: "no-gemini-tab" };
  }

  // 2. Pick the primary Gemini tab for in-place SPA navigation.
  // Avoid hijacking a tab dedicated to a different explicit background-watched conversation if another Gemini tab exists.
  const isDedicatedOtherBg = (tab) => {
    const tabCid = extractConversationIdFromUrl(tab.url || tab.pendingUrl || "");
    return Boolean(tabCid) && tabCid !== cid && backgroundWatchIds instanceof Set && backgroundWatchIds.has(tabCid);
  };

  const primaryCandidates = geminiTabs.filter((t) => !isDedicatedOtherBg(t));
  const pool = primaryCandidates.length > 0 ? primaryCandidates : geminiTabs;

  const sorted = [...pool].sort((a, b) => {
    if (typeof preferredTabId === "number") {
      const aPref = a.id === preferredTabId ? 1 : 0;
      const bPref = b.id === preferredTabId ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
    }
    const aActive = a.active ? 1 : 0;
    const bActive = b.active ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const aAlive = a.discarded ? 0 : 1;
    const bAlive = b.discarded ? 0 : 1;
    if (aAlive !== bAlive) return bAlive - aAlive;
    return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
  });

  const primary = sorted[0];
  const primaryCid = extractConversationIdFromUrl(primary.url || primary.pendingUrl || "");
  if (cid && primaryCid === cid) {
    return { action: "focus-tab", tab: primary, cid, targetUrl, reason: "primary-exact" };
  }
  return {
    action: "spa-navigate",
    tab: primary,
    cid,
    targetUrl,
    reason: "single-tab-spa"
  };
}

/**
 * Extracts flat facets (auto-detected attributes + user tags) for a conversation.
 */
export function buildConversationFacets(conv) {
  if (!conv || typeof conv !== "object") return [];
  const facets = [];
  const seen = new Set();
  const push = (facet) => {
    if (!facet?.key || seen.has(facet.key)) return;
    seen.add(facet.key);
    facets.push(facet);
  };

  // User tags (highest priority)
  for (const tag of Array.isArray(conv.userTags) ? conv.userTags : []) {
    const norm = normalizeTagName(tag);
    if (!norm) continue;
    push({ key: `tag:${norm}`, kind: "user-tag", label: `#${norm}`, value: norm, filterValue: norm });
  }

  // Primary & detected repos
  for (const repo of Array.isArray(conv.resources?.repos) ? conv.resources.repos : []) {
    if (!repo?.key) continue;
    push({
      key: `repo:${repo.key}`,
      kind: "repo",
      label: repo.label || repo.key,
      value: repo.key,
      url: repo.url || "",
      filterValue: `repo:${repo.key}`
    });
  }

  // Desktop / environment
  for (const desk of Array.isArray(conv.resources?.desktops) ? conv.resources.desktops : []) {
    if (!desk?.key) continue;
    push({
      key: `env:${desk.key}`,
      kind: "env",
      label: desk.label || desk.key,
      value: desk.key,
      filterValue: `env:${desk.key}`
    });
  }

  // Hosts
  for (const host of Array.isArray(conv.resources?.hosts) ? conv.resources.hosts : []) {
    if (!host?.key) continue;
    push({
      key: `host:${host.key}`,
      kind: "host",
      label: host.label || host.key,
      value: host.key,
      filterValue: `host:${host.key}`
    });
  }

  // Auto-inferred tags
  for (const tag of Array.isArray(conv.autoTags) ? conv.autoTags : []) {
    const norm = normalizeTagName(tag);
    if (!norm) continue;
    push({ key: `tag:${norm}`, kind: "auto-tag", label: `#${norm}`, value: norm, filterValue: norm });
  }

  // Category
  if (conv.category && conv.category !== "other") {
    push({
      key: `cat:${conv.category}`,
      kind: "category",
      label: conv.category,
      value: conv.category,
      filterValue: `cat:${conv.category}`
    });
  }

  return facets;
}

/**
 * Computes related conversations for the Relations pane (2D+ graph neighborhood of Focus).
 */
export function computeRelatedConversations(focusConv, allConvs, { limit = 12, includeArchived = false } = {}) {
  if (!focusConv?.id || !Array.isArray(allConvs)) return [];

  const focusUserTags = new Set((focusConv.userTags || []).map(normalizeTagName).filter(Boolean));
  const focusAutoTags = new Set((focusConv.autoTags || []).map(normalizeTagName).filter(Boolean));
  const focusRepos = new Set((focusConv.resources?.repos || []).map((r) => r.key).filter(Boolean));
  const focusHosts = new Set((focusConv.resources?.hosts || []).map((h) => h.key).filter(Boolean));
  const focusDesktops = new Set((focusConv.resources?.desktops || []).map((d) => d.key).filter(Boolean));
  const focusCat = focusConv.category || "";

  const scored = [];
  for (const cand of allConvs) {
    if (!cand?.id || cand.id === focusConv.id) continue;
    if (!includeArchived && cand.archived) continue;

    let score = 0;
    const reasons = [];

    for (const r of cand.resources?.repos || []) {
      if (r?.key && focusRepos.has(r.key)) {
        score += 5;
        reasons.push({ kind: "repo", label: r.label || r.key });
      }
    }
    for (const rawTag of cand.userTags || []) {
      const t = normalizeTagName(rawTag);
      if (t && focusUserTags.has(t)) {
        score += 4;
        reasons.push({ kind: "user-tag", label: `#${t}` });
      }
    }
    for (const d of cand.resources?.desktops || []) {
      if (d?.key && focusDesktops.has(d.key)) {
        score += 3;
        reasons.push({ kind: "env", label: d.label || d.key });
      }
    }
    for (const h of cand.resources?.hosts || []) {
      if (h?.key && focusHosts.has(h.key)) {
        score += 2.5;
        reasons.push({ kind: "host", label: h.label || h.key });
      }
    }
    for (const rawTag of cand.autoTags || []) {
      const t = normalizeTagName(rawTag);
      if (t && (focusAutoTags.has(t) || focusUserTags.has(t)) && !reasons.some((x) => x.label === `#${t}`)) {
        score += 2;
        reasons.push({ kind: "auto-tag", label: `#${t}` });
      }
    }
    if (focusCat && focusCat !== "other" && cand.category === focusCat) {
      score += 1;
      reasons.push({ kind: "category", label: focusCat });
    }

    if (score > 0) {
      scored.push({
        conv: cand,
        score,
        reasons: reasons.slice(0, 4)
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.conv.lastActivityAt || 0) - (a.conv.lastActivityAt || 0);
  });

  return scored.slice(0, limit);
}
