export const OFFICIAL_USAGE_URL_RE = /^https:\/\/gemini\.google\.com(?:\/u\/\d+)?\/usage(?:[/?#]|$)/i;
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

const EN_MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11
};

export function isOfficialUsageUrl(url) {
  return typeof url === "string" && OFFICIAL_USAGE_URL_RE.test(url.trim());
}

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function to24Hour(hourRaw, ampm) {
  let h = Number(hourRaw);
  if (!Number.isFinite(h)) return null;
  const ap = String(ampm || "").toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h < 0 || h > 23) return null;
  return h;
}

export function parseResetTimestamp(text, nowMs = Date.now(), kind = "5h") {
  if (typeof text !== "string" || !text.trim()) return null;
  const now = new Date(nowMs);
  const s = text.trim();

  // Japanese date + time: "12月21日の10:25にリセットされます" or "12月21日 10:25"
  const jpDateTime = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*の\s*|\s*)(\d{1,2}):(\d{2})/);
  if (jpDateTime) {
    const month = Number(jpDateTime[1]) - 1;
    const day = Number(jpDateTime[2]);
    const hour = Number(jpDateTime[3]);
    const min = Number(jpDateTime[4]);
    let candidate = new Date(now.getFullYear(), month, day, hour, min, 0, 0);
    if (candidate.getTime() < nowMs - 24 * 60 * 60 * 1000) {
      candidate = new Date(now.getFullYear() + 1, month, day, hour, min, 0, 0);
    }
    return Number.isFinite(candidate.getTime()) ? candidate.getTime() : null;
  }

  // English date + time: "Dec 21 at 10:25 AM" or "Dec 21, 10:25"
  const enDateTime = s.match(/\b([A-Za-z]{3,9})\s+(\d{1,2})(?:,|\s+at)?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (enDateTime) {
    const month = EN_MONTHS[enDateTime[1].toLowerCase()];
    if (month !== undefined) {
      const day = Number(enDateTime[2]);
      const hour = to24Hour(enDateTime[3], enDateTime[5]);
      const min = Number(enDateTime[4]);
      if (hour !== null) {
        let candidate = new Date(now.getFullYear(), month, day, hour, min, 0, 0);
        if (candidate.getTime() < nowMs - 24 * 60 * 60 * 1000) {
          candidate = new Date(now.getFullYear() + 1, month, day, hour, min, 0, 0);
        }
        return Number.isFinite(candidate.getTime()) ? candidate.getTime() : null;
      }
    }
  }

  // Time only: "21:25にリセット" or "9:25 PM"
  const timeOnly = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (timeOnly) {
    const hour = to24Hour(timeOnly[1], timeOnly[3]);
    const min = Number(timeOnly[2]);
    if (hour !== null && min >= 0 && min <= 59) {
      const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, min, 0, 0);
      if (candidate.getTime() <= nowMs - 60_000) {
        candidate.setDate(candidate.getDate() + 1);
      }
      if (kind === "weekly" && candidate.getTime() - nowMs < 60_000) {
        candidate.setDate(candidate.getDate() + 7);
      }
      return candidate.getTime();
    }
  }

  return null;
}

function extractPercent(sectionText) {
  if (!sectionText) return null;
  const m = sectionText.match(/(\d{1,3})\s*%\s*(?:使用中|used|利用中)?/i);
  return m ? clampPct(m[1]) : null;
}

function extractResetLine(sectionText) {
  if (!sectionText) return "";
  const lines = sectionText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (/リセット|reset/i.test(line)) {
      return line.slice(0, 80);
    }
  }
  return "";
}

export function parseOfficialUsageText(rawText, nowMs = Date.now()) {
  if (typeof rawText !== "string" || !rawText.trim()) return null;
  const text = rawText.replace(/\r\n/g, "\n");

  const currentIdx = text.search(/現在の使用量|Current\s+usage/i);
  const weeklyIdx = text.search(/[1１]\s*週間の上限|週間(?:の上限|リミット|の使用量)|Weekly\s+limit/i);

  let currentSection = "";
  let weeklySection = "";

  if (currentIdx >= 0 && weeklyIdx > currentIdx) {
    currentSection = text.slice(currentIdx, weeklyIdx);
    weeklySection = text.slice(weeklyIdx, weeklyIdx + 300);
  } else if (currentIdx >= 0) {
    currentSection = text.slice(currentIdx, currentIdx + 240);
  } else if (weeklyIdx >= 0) {
    weeklySection = text.slice(weeklyIdx, weeklyIdx + 300);
  }

  let fiveHourPct = extractPercent(currentSection);
  let weeklyPct = extractPercent(weeklySection);

  // Fallback: if either section wasn't matched verbatim, inspect first two "% 使用中 / % used" matches
  if (fiveHourPct === null || weeklyPct === null) {
    const scope = currentIdx >= 0 ? text.slice(currentIdx) : text;
    const allPct = Array.from(scope.matchAll(/(\d{1,3})\s*%\s*(?:使用中|used)/gi)).map((m) => clampPct(m[1]));
    if (fiveHourPct === null && allPct.length >= 1) fiveHourPct = allPct[0];
    if (weeklyPct === null && allPct.length >= 2) weeklyPct = allPct[1];
  }

  if (fiveHourPct === null && weeklyPct === null) return null;

  let fiveHourResetLabel = extractResetLine(currentSection);
  let weeklyResetLabel = extractResetLine(weeklySection);
  if (!fiveHourResetLabel || !weeklyResetLabel) {
    const scope = currentIdx >= 0 ? text.slice(currentIdx) : text;
    const resetLines = scope
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && /リセット|reset/i.test(l));
    if (!fiveHourResetLabel && resetLines.length >= 1) fiveHourResetLabel = resetLines[0].slice(0, 80);
    if (!weeklyResetLabel && resetLines.length >= 2) weeklyResetLabel = resetLines[1].slice(0, 80);
  }

  const planMatch = text.match(/\b(ULTRA|AI\s*ULTRA|PRO|AI\s*PRO)\b/);
  const planLabel = planMatch ? planMatch[1].replace(/\s+/g, " ").toUpperCase() : "";

  const updatedMatch = text.match(/(?:更新|Updated)\s*[:：]\s*([^\n]{1,40})/i);
  const updatedLabel = updatedMatch ? updatedMatch[1].trim() : "";

  return {
    planLabel,
    updatedLabel,
    fiveHourPct,
    fiveHourResetLabel,
    fiveHourResetAt: parseResetTimestamp(fiveHourResetLabel, nowMs, "5h"),
    weeklyPct,
    weeklyResetLabel,
    weeklyResetAt: parseResetTimestamp(weeklyResetLabel, nowMs, "weekly"),
    fetchedAt: nowMs
  };
}

export function normalizeUsageSnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;
  const fiveHourPct = raw.fiveHourPct === null || raw.fiveHourPct === undefined ? null : clampPct(raw.fiveHourPct);
  const weeklyPct = raw.weeklyPct === null || raw.weeklyPct === undefined ? null : clampPct(raw.weeklyPct);
  if (fiveHourPct === null && weeklyPct === null) return null;

  return {
    planLabel: typeof raw.planLabel === "string" ? raw.planLabel.trim().slice(0, 24) : "",
    updatedLabel: typeof raw.updatedLabel === "string" ? raw.updatedLabel.trim().slice(0, 40) : "",
    fiveHourPct,
    fiveHourResetLabel: typeof raw.fiveHourResetLabel === "string" ? raw.fiveHourResetLabel.trim().slice(0, 80) : "",
    fiveHourResetAt: Number.isFinite(raw.fiveHourResetAt) ? Number(raw.fiveHourResetAt) : null,
    weeklyPct,
    weeklyResetLabel: typeof raw.weeklyResetLabel === "string" ? raw.weeklyResetLabel.trim().slice(0, 80) : "",
    weeklyResetAt: Number.isFinite(raw.weeklyResetAt) ? Number(raw.weeklyResetAt) : null,
    fetchedAt: Number.isFinite(raw.fetchedAt) ? Number(raw.fetchedAt) : Date.now(),
    sourceUrl: typeof raw.sourceUrl === "string" ? raw.sourceUrl.slice(0, 200) : ""
  };
}

export function computeUsagePaceMetrics(snapshot, nowMs = Date.now()) {
  const norm = normalizeUsageSnapshot(snapshot);
  if (!norm) {
    return {
      hasData: false,
      fiveHourPct: null,
      weeklyPct: null,
      elapsedPct: null,
      diffPt: null,
      paceLevel: "idle",
      paceLabel: "未取得",
      fiveHourLevel: "idle",
      fiveHourLabel: "未取得",
      remainingWeeklyPct: null,
      projectedWeeklyPct: null
    };
  }

  let elapsedPct = null;
  if (Number.isFinite(norm.weeklyResetAt)) {
    const remainingMs = norm.weeklyResetAt - nowMs;
    if (remainingMs > 0 && remainingMs <= WEEK_MS) {
      elapsedPct = clampPct(((WEEK_MS - remainingMs) / WEEK_MS) * 100);
    } else if (remainingMs <= 0) {
      elapsedPct = 100;
    }
  }

  const pw = norm.weeklyPct;
  const p5 = norm.fiveHourPct;
  const diffPt = pw !== null && elapsedPct !== null ? Math.round(pw - elapsedPct) : null;

  let paceLevel = "ok";
  let paceLabel = "適正ペース";
  if (pw === null) {
    paceLevel = "idle";
    paceLabel = "未取得";
  } else if (pw >= 95) {
    paceLevel = "over";
    paceLabel = pw >= 100 ? "上限到達" : "上限間近";
  } else if (diffPt !== null) {
    if (diffPt >= 20) {
      paceLevel = "over";
      paceLabel = "使いすぎ注意";
    } else if (diffPt >= 8) {
      paceLevel = "warn";
      paceLabel = "ややハイペース";
    } else if (diffPt <= -15) {
      paceLevel = "ok";
      paceLabel = "余裕あり";
    } else {
      paceLevel = "ok";
      paceLabel = "適正ペース";
    }
  } else if (pw >= 85) {
    paceLevel = "over";
    paceLabel = "使いすぎ注意";
  } else if (pw >= 65) {
    paceLevel = "warn";
    paceLabel = "ややハイペース";
  }

  let fiveHourLevel = "ok";
  let fiveHourLabel = "余裕あり";
  if (p5 === null) {
    fiveHourLevel = "idle";
    fiveHourLabel = "未取得";
  } else if (p5 >= 80) {
    fiveHourLevel = "over";
    fiveHourLabel = "上限間近";
  } else if (p5 >= 55) {
    fiveHourLevel = "warn";
    fiveHourLabel = "消費多め";
  }

  const remainingWeeklyPct = pw !== null ? Math.max(0, Math.min(100, 100 - pw)) : null;
  const projectedWeeklyPct =
    pw !== null && elapsedPct !== null && elapsedPct >= 5
      ? Math.min(999, Math.round((pw / elapsedPct) * 100))
      : null;

  return {
    ...norm,
    hasData: true,
    elapsedPct,
    diffPt,
    paceLevel,
    paceLabel,
    fiveHourLevel,
    fiveHourLabel,
    remainingWeeklyPct,
    projectedWeeklyPct
  };
}
