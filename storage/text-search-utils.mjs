// Pure text normalization, Japanese/code tokenization, query parsing, and Gemini RPC passive extraction.
// Zero Chrome runtime dependency so it can run in Service Worker, Side Panel, Web Worker, and Node tests.

const jaSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("ja", { granularity: "word" })
  : null;

export function normalizeSearchText(str) {
  return String(str || "").normalize("NFKC").toLowerCase();
}

export function quickHash(str) {
  const s = String(str || "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${s.length}:${(h >>> 0).toString(16)}`;
}

export function splitIdentifierParts(rawToken) {
  if (!rawToken || rawToken.length < 2) return [];
  // Split camelCase, PascalCase, acronyms (SQLiteDB -> SQLite DB), underscores, hyphens, slashes, dots
  const spaced = String(rawToken)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-./:\\@#]+/g, " ");
  const parts = spaced.toLowerCase().split(/\s+/).filter((p) => p.length > 0);
  return parts.length > 1 ? parts : [];
}

/**
 * Produces space-separated tokens optimized for SQLite FTS5 `unicode61`.
 * Combines Intl.Segmenter('ja') word segmentation with code identifier splitting.
 */
export function tokenizeForSearch(input, maxChars = 250_000) {
  const raw = String(input || "").slice(0, maxChars);
  if (!raw.trim()) return "";
  const normalized = raw.normalize("NFKC");
  const out = [];

  if (jaSegmenter) {
    for (const seg of jaSegmenter.segment(normalized)) {
      const piece = seg.segment.trim();
      if (!piece) continue;
      if (seg.isWordLike) {
        const lower = piece.toLowerCase();
        out.push(lower);
        const subParts = splitIdentifierParts(piece);
        for (const sub of subParts) {
          if (sub !== lower) out.push(sub);
        }
      } else if (/^[\p{L}\p{N}]+$/u.test(piece)) {
        out.push(piece.toLowerCase());
      }
    }
  } else {
    for (const piece of normalized.split(/[\s\u3000,;:()[\]{}<>"'`!?。、！？]+/)) {
      if (!piece) continue;
      const lower = piece.toLowerCase();
      out.push(lower);
      for (const sub of splitIdentifierParts(piece)) {
        if (sub !== lower) out.push(sub);
      }
    }
  }

  // Also capture code paths / slash-delimited tokens that Intl.Segmenter splits into pieces
  const compoundRe = /[A-Za-z0-9][A-Za-z0-9._/-]{2,64}/g;
  let m;
  let extraCount = 0;
  while ((m = compoundRe.exec(normalized)) !== null && extraCount < 400) {
    const token = m[0];
    if (/[_./-]|[a-z][A-Z]/.test(token)) {
      const parts = splitIdentifierParts(token);
      for (const p of parts) {
        if (p.length >= 2) out.push(p);
      }
      extraCount += 1;
    }
  }

  return out.join(" ");
}

const VALID_ROLES = new Set(["user", "model", "thought", "tool"]);
const VALID_HAS = new Set(["code", "canvas", "attachment", "repo", "drive", "desktop", "host", "body"]);
const VALID_STATUSES = new Set(["running", "attention", "unread", "open", "active", "closed", "official"]);
const VALID_MODES = new Set(["turbo", "review", "auto", "default"]);

/**
 * Parses structured search queries such as:
 *   repo:gemini-permissions lang:sql role:user has:code pin:true "exact phrase" -excluded foo
 */
export function parseSearchQuery(rawQuery) {
  const raw = String(rawQuery || "");
  const normalized = raw.normalize("NFKC").trim();
  const parsed = {
    raw,
    terms: [],
    phrases: [],
    excludeTerms: [],
    filters: {
      repos: [],
      langs: [],
      roles: [],
      has: [],
      pinned: null, // true | false | null
      archived: null, // true | false | null
      statuses: [],
      tags: [],
      hosts: [],
      drives: [],
      desktops: [],
      modes: [],
      categories: []
    },
    hasFilters: false,
    hasTextQuery: false,
    hasActiveQuery: false
  };
  if (!normalized) return parsed;

  // Tokenize respecting quoted strings (with optional leading - or key:)
  const tokenRe = /(-?[a-z]+:"[^"]+"|-"[^"]+"|"[^"]+"|\S+)/gi;
  const rawTokens = normalized.match(tokenRe) || [];

  for (const tok of rawTokens) {
    if (!tok) continue;

    // Negated quoted phrase: -"foo bar"
    if (tok.startsWith('-"') && tok.endsWith('"') && tok.length > 3) {
      const val = tok.slice(2, -1).trim().toLowerCase();
      if (val) parsed.excludeTerms.push(val);
      continue;
    }

    // Quoted phrase: "foo bar"
    if (tok.startsWith('"') && tok.endsWith('"') && tok.length > 2) {
      const val = tok.slice(1, -1).trim().toLowerCase();
      if (val) parsed.phrases.push(val);
      continue;
    }

    // Field operator: key:value or key:"value"
    const opMatch = tok.match(/^(-)?([a-zA-Z]+):(.+)$/);
    if (opMatch) {
      const negated = Boolean(opMatch[1]);
      const key = opMatch[2].toLowerCase();
      let val = opMatch[3].trim();
      if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
        val = val.slice(1, -1).trim();
      }
      const valLower = val.toLowerCase();
      if (!valLower) continue;

      if (!negated) {
        if (key === "repo" || key === "repository") {
          parsed.filters.repos.push(valLower);
          parsed.hasFilters = true;
          continue;
        }
        if (key === "lang" || key === "language" || key === "code") {
          parsed.filters.langs.push(valLower);
          parsed.hasFilters = true;
          continue;
        }
        if (key === "role" || key === "from" || key === "by") {
          const roleAlias = valLower === "me" || valLower === "prompt" ? "user"
            : (valLower === "ai" || valLower === "gemini" || valLower === "assistant" ? "model" : valLower);
          if (VALID_ROLES.has(roleAlias)) {
            parsed.filters.roles.push(roleAlias);
            parsed.hasFilters = true;
            continue;
          }
        }
        if (key === "has" || key === "is") {
          if (valLower === "pinned" || valLower === "pin") {
            parsed.filters.pinned = true;
            parsed.hasFilters = true;
            continue;
          }
          if (valLower === "archived" || valLower === "archive") {
            parsed.filters.archived = true;
            parsed.hasFilters = true;
            continue;
          }
          if (VALID_HAS.has(valLower)) {
            parsed.filters.has.push(valLower);
            parsed.hasFilters = true;
            continue;
          }
          if (VALID_STATUSES.has(valLower)) {
            parsed.filters.statuses.push(valLower);
            parsed.hasFilters = true;
            continue;
          }
        }
        if (key === "pin" || key === "pinned") {
          if (valLower === "true" || valLower === "1" || valLower === "yes" || valLower === "on") {
            parsed.filters.pinned = true;
            parsed.hasFilters = true;
            continue;
          }
          if (valLower === "false" || valLower === "0" || valLower === "no" || valLower === "off") {
            parsed.filters.pinned = false;
            parsed.hasFilters = true;
            continue;
          }
        }
        if (key === "archived" || key === "archive") {
          if (valLower === "true" || valLower === "1" || valLower === "yes" || valLower === "on") {
            parsed.filters.archived = true;
            parsed.hasFilters = true;
            continue;
          }
          if (valLower === "false" || valLower === "0" || valLower === "no" || valLower === "off") {
            parsed.filters.archived = false;
            parsed.hasFilters = true;
            continue;
          }
        }
        if (key === "status" || key === "state") {
          if (VALID_STATUSES.has(valLower)) {
            parsed.filters.statuses.push(valLower);
            parsed.hasFilters = true;
            continue;
          }
        }
        if (key === "tag" || key === "tags") {
          parsed.filters.tags.push(valLower.replace(/^#+/, ""));
          parsed.hasFilters = true;
          continue;
        }
        if (key === "host" || key === "ssh" || key === "adb") {
          parsed.filters.hosts.push(valLower);
          parsed.hasFilters = true;
          continue;
        }
        if (key === "drive" || key === "doc" || key === "docs") {
          parsed.filters.drives.push(valLower);
          parsed.hasFilters = true;
          continue;
        }
        if (key === "desktop" || key === "device" || key === "mac") {
          parsed.filters.desktops.push(valLower);
          parsed.hasFilters = true;
          continue;
        }
        if (key === "mode") {
          if (VALID_MODES.has(valLower)) {
            parsed.filters.modes.push(valLower);
            parsed.hasFilters = true;
            continue;
          }
        }
        if (key === "cat" || key === "category") {
          parsed.filters.categories.push(valLower);
          parsed.hasFilters = true;
          continue;
        }
      } else {
        if ((key === "is" || key === "has") && (valLower === "archived" || valLower === "archive")) {
          parsed.filters.archived = false;
          parsed.hasFilters = true;
          continue;
        }
        if ((key === "is" || key === "has") && (valLower === "pinned" || valLower === "pin")) {
          parsed.filters.pinned = false;
          parsed.hasFilters = true;
          continue;
        }
      }
      // Fall through: unrecognized operator (e.g., "http://..." or "12:30") is treated as a normal term
    }

    // Negated term: -word
    if (tok.startsWith("-") && tok.length > 1) {
      const val = tok.slice(1).toLowerCase();
      if (val) parsed.excludeTerms.push(val);
      continue;
    }

    // Tag shorthand: #hermes
    if (tok.startsWith("#") && tok.length > 1) {
      parsed.filters.tags.push(tok.slice(1).toLowerCase());
      parsed.hasFilters = true;
      continue;
    }

    parsed.terms.push(tok.toLowerCase());
  }

  parsed.terms = Array.from(new Set(parsed.terms)).slice(0, 10);
  parsed.phrases = Array.from(new Set(parsed.phrases)).slice(0, 6);
  parsed.excludeTerms = Array.from(new Set(parsed.excludeTerms)).slice(0, 6);
  parsed.hasTextQuery = parsed.terms.length > 0 || parsed.phrases.length > 0;
  parsed.hasActiveQuery = parsed.hasTextQuery || parsed.hasFilters || parsed.excludeTerms.length > 0;
  return parsed;
}

export function escapeFtsLiteral(term) {
  const clean = String(term || "").replace(/[\u0000-\u001F"]/g, " ").trim();
  if (!clean) return "";
  return `"${clean}"`;
}

/**
 * Builds safe SQLite FTS5 MATCH expressions for both trigram and unicode61 indexes.
 */
export function buildFts5MatchExpressions(parsed) {
  const allText = [...(parsed.terms || []), ...(parsed.phrases || [])].filter(Boolean);
  if (allText.length === 0) {
    return { trigramMatch: "", tokenMatch: "", hasShortTerm: false, highlightTokens: [] };
  }

  // Trigram index requires >= 3 characters per literal
  const trigramClauses = [];
  for (const t of allText) {
    if (t.length >= 3) {
      const lit = escapeFtsLiteral(t);
      if (lit) trigramClauses.push(lit);
    }
  }

  // Tokenized unicode61 index handles 1-2 char terms, segmented Japanese words, and prefix queries
  const tokenClauses = [];
  for (const t of allText) {
    const segmented = tokenizeForSearch(t, 500)
      .split(/\s+/)
      .filter(Boolean);
    const uniqueSegs = Array.from(new Set(segmented)).slice(0, 6);
    if (uniqueSegs.length === 0) {
      const lit = escapeFtsLiteral(t);
      if (lit) tokenClauses.push(`${lit}*`);
    } else if (uniqueSegs.length === 1) {
      const lit = escapeFtsLiteral(uniqueSegs[0]);
      if (lit) tokenClauses.push(`${lit}*`);
    } else {
      const inner = uniqueSegs.map((s) => `${escapeFtsLiteral(s)}*`).filter(Boolean).join(" AND ");
      if (inner) tokenClauses.push(`(${inner})`);
    }
  }

  return {
    trigramMatch: trigramClauses.join(" AND "),
    tokenMatch: tokenClauses.join(" AND "),
    hasShortTerm: allText.some((t) => t.length < 3),
    highlightTokens: allText
  };
}

/**
 * Passively extracts conversation list items and conversation turns from Gemini Web
 * `batchexecute` RPC response payloads (`)]}'\n<len>\n[[...]]`).
 * Purely defensive: returns empty arrays on any unrecognized format.
 */
const GEMINI_CID_RE = /^(?:c_)?([0-9a-f]{12,32})$/i;
const GEMINI_CID_STRICT_RE = /^c_([0-9a-f]{12,32})$/i;

function normalizeRpcConversationId(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  const strict = trimmed.match(GEMINI_CID_STRICT_RE);
  if (strict) return strict[1];
  return "";
}

export function cleanConversationTitleString(raw, maxLen = 200) {
  if (typeof raw !== "string") return "";
  let s = raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  s = s
    .replace(/^(?:\(\d+\)|[•●])\s*/, "")
    .replace(/\s*[-–—|·:]\s*(?:Google\s+Gemini|Gemini)\s*$/i, "")
    .replace(/^(?:Google\s+Gemini|Gemini)\s*[-–—|·:]\s*/i, "")
    .trim();
  if (!s) return "";
  if (/^(?:Google\s+Gemini|Gemini|新しいチャット|new\s+chat|チャットを新規作成|無題のチャット|無題の会話|untitled(?:\s+chat)?|マイアクティビティ|設定|ヘルプ)$/i.test(s)) {
    return "";
  }
  if (/^会話\s+[A-Za-z0-9_-]{4,16}$/.test(s)) return "";
  return s.slice(0, maxLen);
}

function isLikelyConversationTitle(str) {
  if (typeof str !== "string") return false;
  const s = cleanConversationTitleString(str, 180);
  if (s.length < 2 || s.length > 180) return false;
  if (/^https?:\/\//i.test(s)) return false;
  if (/^(?:c_|r_|rc_)[0-9a-f]{8,}$/i.test(s)) return false;
  if (/^[0-9a-f]{12,}$/i.test(s)) return false;
  if (/^[\[{]/.test(s)) return false;
  return true;
}

export function extractBatchexecuteData(rawText) {
  const sidebarMap = new Map();
  const turnsByConv = new Map();
  if (typeof rawText !== "string" || rawText.length < 16) {
    return { sidebarItems: [], conversationTurns: [] };
  }

  // Strip Google XSSI prefix )]}'
  const cleaned = rawText.replace(/^\)\]\}'\s*/, "");
  const jsonChunks = [];

  // batchexecute streams alternating line-length + JSON array lines
  const lines = cleaned.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^\d+$/.test(trimmed)) continue;
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        jsonChunks.push(JSON.parse(trimmed));
      } catch {
        // Ignore truncated or partial chunk lines
      }
    }
  }

  const parsedPayloads = [];
  function unwrapEnvelope(node, depth = 0) {
    if (!node || depth > 5) return;
    if (Array.isArray(node)) {
      if (node[0] === "wrb.fr" && typeof node[2] === "string") {
        try {
          parsedPayloads.push({ rpcId: String(node[1] || ""), data: JSON.parse(node[2]) });
        } catch {}
        return;
      }
      for (let i = 0; i < node.length && i < 64; i++) {
        unwrapEnvelope(node[i], depth + 1);
      }
    }
  }

  for (const chunk of jsonChunks) {
    unwrapEnvelope(chunk, 0);
  }

  function scanForSidebarEntries(node, depth = 0) {
    if (!Array.isArray(node) || depth > 8) return;
    // Heuristic for Gemini conversation list row: ["c_<hex>", "Title string", ...]
    if (typeof node[0] === "string" && typeof node[1] === "string") {
      const cid = normalizeRpcConversationId(node[0]);
      if (cid && isLikelyConversationTitle(node[1])) {
        const title = cleanConversationTitleString(node[1], 140);
        let updatedAt = 0;
        let nativePinned = false;
        for (let j = 2; j < Math.min(node.length, 14); j++) {
          const val = node[j];
          if (Array.isArray(val) && typeof val[0] === "number" && val[0] > 1_650_000_000 && val[0] < 2_500_000_000) {
            updatedAt = Math.max(updatedAt, Math.floor(val[0] * 1000));
          } else if (typeof val === "number" && val > 1_650_000_000 && val < 2_500_000_000) {
            updatedAt = Math.max(updatedAt, Math.floor(val * 1000));
          } else if (val === true && j >= 4 && j <= 10) {
            nativePinned = true;
          }
        }
        if (!sidebarMap.has(cid)) {
          sidebarMap.set(cid, {
            id: cid,
            title,
            nativePinned,
            updatedAt,
            fromRpc: true
          });
        }
        return;
      }
    }
    for (let i = 0; i < node.length && i < 400; i++) {
      if (Array.isArray(node[i])) scanForSidebarEntries(node[i], depth + 1);
    }
  }

  function collectMeaningfulStrings(node, out, depth, maxDepth) {
    if (depth > maxDepth || out.length >= 16) return;
    if (typeof node === "string") {
      const s = node.trim();
      if (
        s.length >= 4 &&
        !/^(?:c_|r_|rc_|SW_|[0-9a-f]{16,})/i.test(s) &&
        !/^https?:\/\/lh\d+\./i.test(s) &&
        !/^image\/(png|jpeg|webp)/i.test(s)
      ) {
        out.push(s);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length && i < 40; i++) {
        collectMeaningfulStrings(node[i], out, depth + 1, maxDepth);
      }
    }
  }

  function extractTurnTimestampMs(turnNode) {
    if (!Array.isArray(turnNode)) return 0;
    let found = 0;
    function scanTs(val, depth) {
      if (found || depth > 2 || val === null || val === undefined) return;
      if (Array.isArray(val)) {
        if (
          val.length >= 1 &&
          val.length <= 2 &&
          typeof val[0] === "number" &&
          Number.isInteger(val[0]) &&
          val[0] > 1_650_000_000 &&
          val[0] < 2_500_000_000 &&
          (val.length === 1 || (typeof val[1] === "number" && val[1] >= 0 && val[1] < 1_000_000_000))
        ) {
          const nanos = val.length === 2 ? Math.floor(val[1] / 1_000_000) : 0;
          found = val[0] * 1000 + nanos;
          return;
        }
        for (let i = 0; i < val.length && i < 24; i++) {
          if (depth === 0 && (i === 0 || i === 2 || i === 3)) continue;
          scanTs(val[i], depth + 1);
          if (found) return;
        }
      } else if (typeof val === "number" && Number.isInteger(val) && val > 1_650_000_000 && val < 2_500_000_000) {
        found = val * 1000;
      }
    }
    scanTs(turnNode, 0);
    return found;
  }

  function scanForConversationTurns(node, depth = 0) {
    if (!Array.isArray(node) || depth > 8) return;
    // Heuristic for Gemini turn tuple containing ["c_<hex>", "r_<hex>"] followed by prompt/response arrays
    if (
      Array.isArray(node[0]) &&
      typeof node[0][0] === "string" &&
      typeof node[0][1] === "string" &&
      GEMINI_CID_STRICT_RE.test(node[0][0]) &&
      /^r_[0-9a-f]{8,}$/i.test(node[0][1])
    ) {
      const cid = normalizeRpcConversationId(node[0][0]);
      const turnId = node[0][1];
      const timestampMs = extractTurnTimestampMs(node);
      const userTexts = [];
      const modelTexts = [];

      if (Array.isArray(node[2])) {
        collectMeaningfulStrings(node[2], userTexts, 0, 5);
      }
      if (Array.isArray(node[3])) {
        collectMeaningfulStrings(node[3], modelTexts, 0, 6);
      }

      const bucket = turnsByConv.get(cid) || [];
      if (userTexts.length > 0) {
        const entry = { role: "user", turnId: `${turnId}:u`, text: userTexts[0] };
        if (timestampMs > 0) entry.timestampMs = timestampMs;
        bucket.push(entry);
      }
      if (modelTexts.length > 0) {
        const bestModel = modelTexts.sort((a, b) => b.length - a.length)[0];
        if (bestModel && bestModel.length >= 2) {
          const entry = { role: "model", turnId: `${turnId}:m`, text: bestModel };
          if (timestampMs > 0) entry.timestampMs = timestampMs;
          bucket.push(entry);
        }
      }
      if (bucket.length > 0) turnsByConv.set(cid, bucket);
      return;
    }

    for (let i = 0; i < node.length && i < 400; i++) {
      if (Array.isArray(node[i])) scanForConversationTurns(node[i], depth + 1);
    }
  }

  for (const { data } of parsedPayloads) {
    scanForSidebarEntries(data, 0);
    scanForConversationTurns(data, 0);
  }

  const conversationTurns = [];
  for (const [cid, turns] of turnsByConv.entries()) {
    const validTs = turns
      .map((t) => t?.timestampMs)
      .filter((ts) => Number.isFinite(ts) && ts > 0);
    const startedAt = validTs.length > 0 ? Math.min(...validTs) : 0;
    const latestTurnAt = validTs.length > 0 ? Math.max(...validTs) : 0;
    conversationTurns.push({ conversationId: cid, turns, startedAt, latestTurnAt });
  }

  return {
    sidebarItems: Array.from(sidebarMap.values()),
    conversationTurns
  };
}

export { GEMINI_CID_RE };
