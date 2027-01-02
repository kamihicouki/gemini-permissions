(() => {
  const STORAGE_KEY = "gravityUiLanguage";
  const SUPPORTED_MODES = ["auto", "en", "zh-CN", "ja"];
  const CHROME_LOCALE_MAP = {
    en: "en",
    "zh-CN": "zh_CN",
    ja: "ja"
  };
  const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label", "data-tip-title", "data-tip-sub"];
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "NOSCRIPT"]);
  const SKIP_TEXT_SELECTORS = [
    ".g-task-title",
    ".g-tl-conv-chip",
    ".g-latest-cmd",
    ".g-history-cmd",
    ".g-meta-deep-body",
    ".g-project-modal-chip-name",
    ".g-lang-option",
    "[data-i18n-skip]",
    "textarea",
    "code",
    "pre",
    "#pending-command",
    "#auto-approval-latest-title",
    "#auto-approval-latest-cmd",
    "#task-meta-title",
    "#hover-card-title",
    "#dock-bar-title"
  ].join(",");

  const patternRules = () => globalThis.GravityI18nPatterns || [];

  // Per-language caches populated lazily via fetch or synchronously via registerLanguageData().
  const dictCache = new Map();
  const messageCache = new Map();
  const loadPromises = new Map();

  function normalizeLanguageMode(value) {
    const raw = String(value || "").trim();
    if (raw === "zh" || raw === "zh-CN" || raw === "zh_CN" || raw === "zh-Hans" || raw === "zh-SG") return "zh-CN";
    if (raw === "en" || raw.startsWith("en-") || raw.startsWith("en_")) return "en";
    if (raw === "ja" || raw.startsWith("ja-") || raw.startsWith("ja_")) return "ja";
    if (raw === "auto") return "auto";
    return "auto";
  }

  function detectBrowserLanguage() {
    const candidate =
      (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage?.()) ||
      globalThis.navigator?.language ||
      "en";
    return String(candidate || "en");
  }

  function resolveLanguage(mode, browserLang = detectBrowserLanguage()) {
    const normalized = normalizeLanguageMode(mode);
    if (normalized !== "auto") return normalized;
    const raw = String(browserLang || "").toLowerCase();
    if (raw.startsWith("zh")) return "zh-CN";
    if (raw.startsWith("ja")) return "ja";
    return "en";
  }

  function getIntlLocale(lang = currentLang) {
    if (lang === "zh-CN") return "zh-CN";
    if (lang === "ja") return "ja-JP";
    return "en-US";
  }

  function getLanguageDisplayName(lang) {
    if (lang === "zh-CN") return "简体中文";
    if (lang === "ja") return "日本語";
    return "English";
  }

  function normalizeMessagesJson(raw) {
    if (!raw || typeof raw !== "object") return {};
    const out = Object.create(null);
    for (const [key, entry] of Object.entries(raw)) {
      if (typeof entry === "string") {
        out[key] = entry;
      } else if (entry && typeof entry.message === "string") {
        out[key] = entry.message;
      }
    }
    return out;
  }

  function registerLanguageData(lang, { dict, messages } = {}) {
    const resolved = resolveLanguage(lang);
    if (dict && typeof dict === "object") {
      dictCache.set(resolved, dict);
    }
    if (messages && typeof messages === "object") {
      messageCache.set(resolved, normalizeMessagesJson(messages));
    }
  }

  async function fetchJsonAsset(relPath) {
    if (typeof fetch !== "function" || typeof chrome === "undefined" || !chrome.runtime?.getURL) {
      return null;
    }
    const url = chrome.runtime.getURL(relPath);
    const res = await fetch(url);
    if (!res.ok) return null;
    return res.json();
  }

  async function ensureLanguageLoaded(lang) {
    const resolved = resolveLanguage(lang);
    const needDict = resolved !== "ja" && !dictCache.has(resolved);
    const needMessages = !messageCache.has(resolved);
    if (!needDict && !needMessages) return;

    if (loadPromises.has(resolved)) {
      await loadPromises.get(resolved);
      return;
    }

    const job = (async () => {
      const chromeDir = CHROME_LOCALE_MAP[resolved] || "en";
      const tasks = [];
      if (needDict) {
        tasks.push(
          fetchJsonAsset(`i18n/dicts/${resolved}.json`)
            .then((data) => {
              if (data && typeof data === "object") dictCache.set(resolved, data);
            })
            .catch(() => {})
        );
      }
      if (needMessages) {
        tasks.push(
          fetchJsonAsset(`_locales/${chromeDir}/messages.json`)
            .then((data) => {
              if (data && typeof data === "object") {
                messageCache.set(resolved, normalizeMessagesJson(data));
              }
            })
            .catch(() => {})
        );
      }
      await Promise.all(tasks);
    })().finally(() => {
      loadPromises.delete(resolved);
    });

    loadPromises.set(resolved, job);
    await job;
  }

  function translateText(text, lang = currentLang) {
    if (typeof text !== "string" || !text) return text;
    if (lang === "ja") return text;
    const leading = text.match(/^\s*/)?.[0] || "";
    const trailing = text.match(/\s*$/)?.[0] || "";
    const trimmed = text.trim();
    if (!trimmed) return text;

    const dict = dictCache.get(lang);
    if (dict && Object.prototype.hasOwnProperty.call(dict, trimmed)) {
      return leading + dict[trimmed] + trailing;
    }

    for (const [regex, formatter] of patternRules()) {
      const match = trimmed.match(regex);
      if (match) {
        return leading + formatter(match, lang, translateText) + trailing;
      }
    }
    return text;
  }

  function t(key, fallback = "", lang = currentLang) {
    const messages = messageCache.get(lang);
    if (messages && Object.prototype.hasOwnProperty.call(messages, key)) {
      return messages[key];
    }
    if (typeof chrome !== "undefined" && chrome.i18n?.getMessage) {
      const msg = chrome.i18n.getMessage(key);
      if (msg && lang === resolveLanguage("auto")) return msg;
    }
    return fallback || key;
  }

  let currentMode = "auto";
  let currentLang = resolveLanguage("auto");
  let requestSeq = 0;
  let appliedSeq = 0;
  let applying = false;
  let observer = null;
  let observedRoot = null;
  const listeners = new Set();

  const textOrigMap = new WeakMap();
  const textLastMap = new WeakMap();
  const attrOrigMap = new WeakMap();
  const attrLastMap = new WeakMap();

  function shouldSkipTextNode(node) {
    const parent = node?.parentElement;
    if (!parent) return true;
    if (SKIP_TAGS.has(parent.tagName)) return true;
    if (parent.hasAttribute("data-i18n")) return true;
    if (typeof parent.closest === "function" && parent.closest(SKIP_TEXT_SELECTORS)) return true;
    return false;
  }

  function translateTextNode(node, lang) {
    if (!node || node.nodeType !== 3) return;
    if (shouldSkipTextNode(node)) return;
    const current = node.nodeValue ?? "";
    const last = textLastMap.get(node);
    if (!textOrigMap.has(node) || (last !== undefined && current !== last)) {
      textOrigMap.set(node, current);
    }
    const orig = textOrigMap.get(node);
    if (typeof orig !== "string" || !orig.trim()) return;
    const next = lang === "ja" ? orig : translateText(orig, lang);
    textLastMap.set(node, next);
    if (current !== next) node.nodeValue = next;
  }

  function translateElementAttrs(el, lang) {
    if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return;
    let origs = attrOrigMap.get(el);
    let lasts = attrLastMap.get(el);
    if (!origs) {
      origs = Object.create(null);
      attrOrigMap.set(el, origs);
    }
    if (!lasts) {
      lasts = Object.create(null);
      attrLastMap.set(el, lasts);
    }
    for (const attr of TRANSLATABLE_ATTRS) {
      if (!el.hasAttribute(attr)) continue;
      const cur = el.getAttribute(attr) ?? "";
      if (!(attr in origs) || (attr in lasts && cur !== lasts[attr])) {
        origs[attr] = cur;
      }
      const orig = origs[attr];
      if (!orig || !orig.trim()) continue;
      const next = lang === "ja" ? orig : translateText(orig, lang);
      lasts[attr] = next;
      if (cur !== next) el.setAttribute(attr, next);
    }
  }

  function applyToSubtree(node, lang) {
    if (!node) return;
    if (node.nodeType === 3) {
      translateTextNode(node, lang);
      return;
    }
    if (node.nodeType !== 1 || SKIP_TAGS.has(node.tagName)) return;
    translateElementAttrs(node, lang);
    if (node.hasAttribute("data-i18n")) {
      const key = node.getAttribute("data-i18n");
      const val = key ? t(key, "", lang) : "";
      if (val && val !== key && node.textContent !== val) {
        node.textContent = val;
      }
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      applyToSubtree(child, lang);
    }
  }

  function applyToDocument(root = typeof document !== "undefined" ? document : null, lang = currentLang) {
    if (!root || applying) return;
    applying = true;
    try {
      const doc = root.nodeType === 9 ? root : root.ownerDocument || document;
      if (doc?.documentElement) doc.documentElement.lang = lang;
      if (doc?.title) {
        if (!textOrigMap.has(doc)) textOrigMap.set(doc, doc.title);
        const origTitle = textOrigMap.get(doc);
        const nextTitle = lang === "ja" ? origTitle : translateText(origTitle, lang);
        if (doc.title !== nextTitle) doc.title = nextTitle;
      }
      const target = root.nodeType === 9 ? root.body || root.documentElement : root;
      if (target) applyToSubtree(target, lang);
    } finally {
      applying = false;
    }
  }

  function observeDocument(root = typeof document !== "undefined" ? document.body : null) {
    if (!root || typeof MutationObserver === "undefined") return;
    if (observer && observedRoot === root) return;
    observer?.disconnect();
    observedRoot = root;
    observer = new MutationObserver((mutations) => {
      if (applying) return;
      applying = true;
      try {
        for (const m of mutations) {
          if (m.type === "characterData") {
            translateTextNode(m.target, currentLang);
          } else if (m.type === "attributes" && m.target?.nodeType === 1) {
            if (TRANSLATABLE_ATTRS.includes(m.attributeName)) {
              translateElementAttrs(m.target, currentLang);
            }
          } else if (m.type === "childList" && m.addedNodes?.length) {
            for (const added of m.addedNodes) applyToSubtree(added, currentLang);
          }
        }
      } finally {
        applying = false;
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS
    });
  }

  function notifyListeners() {
    for (const fn of listeners) {
      try {
        fn({ mode: currentMode, lang: currentLang });
      } catch {
        // Isolate listener failures
      }
    }
  }

  async function applyModeInternal(nextMode, shouldApply = true, seq = ++requestSeq) {
    if (seq !== requestSeq) return { mode: currentMode, lang: currentLang };
    const targetMode = normalizeLanguageMode(nextMode);
    const targetLang = resolveLanguage(targetMode);
    currentMode = targetMode;
    currentLang = targetLang;
    await ensureLanguageLoaded(targetLang);
    if (seq !== requestSeq) return { mode: currentMode, lang: currentLang };
    if (shouldApply && typeof document !== "undefined") {
      applyToDocument(document, targetLang);
      observeDocument(document.body);
    }
    appliedSeq = seq;
    notifyListeners();
    return { mode: currentMode, lang: currentLang };
  }

  async function load() {
    const seq = ++requestSeq;
    let stored = "auto";
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        if (typeof res?.[STORAGE_KEY] === "string") stored = res[STORAGE_KEY];
      }
    } catch {
      stored = "auto";
    }
    if (seq !== requestSeq) return { mode: currentMode, lang: currentLang };
    return applyModeInternal(stored, true, seq);
  }

  async function setMode(mode) {
    const seq = ++requestSeq;
    const normalized = normalizeLanguageMode(mode);
    const result = await applyModeInternal(normalized, true, seq);
    if (seq !== requestSeq) return { mode: currentMode, lang: currentLang };
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local?.set) {
        await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
      }
    } catch {
      // Best-effort persistence
    }
    return result;
  }

  function onChange(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  if (typeof chrome !== "undefined" && chrome.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !(STORAGE_KEY in changes)) return;
      const next = normalizeLanguageMode(changes[STORAGE_KEY]?.newValue);
      if (next !== currentMode || resolveLanguage(next) !== currentLang || appliedSeq === 0) {
        const seq = ++requestSeq;
        void applyModeInternal(next, true, seq);
      }
    });
  }

  globalThis.GravityI18n = {
    STORAGE_KEY,
    SUPPORTED_MODES,
    normalizeLanguageMode,
    resolveLanguage,
    getIntlLocale,
    getLanguageDisplayName,
    getMode: () => currentMode,
    getLanguage: () => currentLang,
    registerLanguageData,
    ensureLanguageLoaded,
    t,
    translateText,
    applyToDocument,
    observeDocument,
    load,
    setMode,
    onChange
  };
})();
