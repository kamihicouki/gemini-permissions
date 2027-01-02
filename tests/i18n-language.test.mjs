import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(new URL(relPath, import.meta.url), "utf8"));
}

function loadI18nInSandbox({ browserLang = "en-US", storedMode, enableFetch = true } = {}) {
  const localStore = storedMode !== undefined ? { gravityUiLanguage: storedMode } : {};
  const storageListeners = [];
  const fetchedPaths = [];
  const assetMap = {
    "i18n/dicts/en.json": readJson("../i18n/dicts/en.json"),
    "i18n/dicts/zh-CN.json": readJson("../i18n/dicts/zh-CN.json"),
    "_locales/en/messages.json": readJson("../_locales/en/messages.json"),
    "_locales/zh_CN/messages.json": readJson("../_locales/zh_CN/messages.json"),
    "_locales/ja/messages.json": readJson("../_locales/ja/messages.json")
  };

  const ctx = {
    navigator: { language: browserLang },
    fetch: enableFetch
      ? async (url) => {
          const rel = String(url).replace(/^chrome-extension:\/\/test-id\//, "");
          fetchedPaths.push(rel);
          const data = assetMap[rel];
          if (!data) return { ok: false, json: async () => null };
          return { ok: true, json: async () => data };
        }
      : undefined,
    chrome: {
      runtime: {
        getURL: (p) => `chrome-extension://test-id/${p}`
      },
      i18n: {
        getUILanguage: () => browserLang,
        getMessage: () => ""
      },
      storage: {
        local: {
          get: async (key) => ({ [key]: localStore[key] }),
          set: async (obj) => {
            Object.assign(localStore, obj);
            for (const fn of storageListeners) {
              fn(
                Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, { newValue: v }])),
                "local"
              );
            }
          }
        },
        onChanged: {
          addListener: (fn) => storageListeners.push(fn)
        }
      }
    }
  };
  ctx.globalThis = ctx;
  const patternsCode = fs.readFileSync(new URL("../i18n/patterns.js", import.meta.url), "utf8");
  const runtimeCode = fs.readFileSync(new URL("../i18n/runtime.js", import.meta.url), "utf8");
  vm.runInNewContext(patternsCode, ctx, { filename: "i18n/patterns.js" });
  vm.runInNewContext(runtimeCode, ctx, { filename: "i18n/runtime.js" });
  return { i18n: ctx.GravityI18n, localStore, fetchedPaths, assetMap };
}

function createFakeDom(initialTitle = "Gemini Gravity in Chrome") {
  function makeText(value, parent) {
    return { nodeType: 3, nodeValue: value, parentElement: parent, firstChild: null, nextSibling: null };
  }
  function makeEl(tag, attrs = {}, children = []) {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs: attrMap,
      childNodes: [],
      firstChild: null,
      nextSibling: null,
      parentElement: null,
      hasAttribute: (k) => attrMap.has(k),
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      removeAttribute: (k) => attrMap.delete(k),
      closest: (selector) => {
        const parts = selector.split(",").map((s) => s.trim());
        let cur = el;
        while (cur) {
          for (const part of parts) {
            if (part.startsWith(".") && (cur.getAttribute("class") || "").split(/\s+/).includes(part.slice(1))) return cur;
            if (part.startsWith("#") && cur.getAttribute("id") === part.slice(1)) return cur;
            if (part.startsWith("[") && part.endsWith("]") && cur.hasAttribute(part.slice(1, -1))) return cur;
            if (/^[a-z]+$/i.test(part) && cur.tagName === part.toUpperCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      get textContent() {
        return el.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join("");
      },
      set textContent(v) {
        const txt = makeText(String(v), el);
        el.childNodes = [txt];
        el.firstChild = txt;
      }
    };
    let prev = null;
    for (const child of children) {
      const node = typeof child === "string" ? makeText(child, el) : child;
      node.parentElement = el;
      if (!el.firstChild) el.firstChild = node;
      if (prev) prev.nextSibling = node;
      prev = node;
      el.childNodes.push(node);
    }
    return el;
  }
  const tabLabel = makeEl("span", { "data-i18n": "tabWatch" }, ["タスク"]);
  const btn = makeEl("button", { title: "今すぐ更新を確認", "data-tip-title": "設定" }, ["保存"]);
  const userTitle = makeEl("span", { class: "g-task-title" }, ["保存"]);
  const convChip = makeEl("button", { class: "g-tl-conv-chip" }, ["設定"]);
  const projFallback = makeEl("span", { id: "dock-proj-dropdown-name", class: "g-p2-proj-name" }, ["未分類"]);
  const projNamed = makeEl("span", { class: "g-p2-proj-name", "data-i18n-skip": "1" }, ["設定"]);
  const langBtn = makeEl("button", { class: "g-lang-option", "data-ui-lang": "zh-CN" }, ["简体中文"]);
  const body = makeEl("body", {}, [tabLabel, btn, userTitle, convChip, projFallback, projNamed, langBtn]);
  const docEl = { lang: "ja" };
  const doc = { nodeType: 9, documentElement: docEl, body, title: initialTitle };
  return { doc, tabLabel, btn, userTitle, convChip, projFallback, projNamed, langBtn };
}

test("_locales/{en,ja,zh_CN}/messages.json share identical keys as single source of truth", () => {
  const en = readJson("../_locales/en/messages.json");
  const ja = readJson("../_locales/ja/messages.json");
  const zh = readJson("../_locales/zh_CN/messages.json");
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(ja).sort());
  for (const key of ["languageTitle", "languageSub", "languageAuto", "languageAutoNote"]) {
    assert.ok(en[key]?.message && ja[key]?.message && zh[key]?.message, `missing ${key}`);
  }
  for (const [key, entry] of Object.entries(zh)) {
    assert.ok(typeof entry.message === "string" && entry.message.trim().length > 0, `empty zh_CN message for ${key}`);
  }
});

test("i18n/dicts/en.json and zh-CN.json have identical keys and cover popup.html UI text", () => {
  const enDict = readJson("../i18n/dicts/en.json");
  const zhDict = readJson("../i18n/dicts/zh-CN.json");
  assert.deepEqual(Object.keys(zhDict).sort(), Object.keys(enDict).sort());
  for (const [key, val] of Object.entries(enDict)) {
    assert.ok(typeof val === "string" && val.trim().length > 0, `empty en dict entry: ${key}`);
    assert.ok(typeof zhDict[key] === "string" && zhDict[key].trim().length > 0, `empty zh-CN dict entry: ${key}`);
  }

  const popupHtml = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const dataI18nValues = new Set();
  for (const m of popupHtml.matchAll(/data-i18n="[^"]+">([^<]+)</g)) {
    dataI18nValues.add(m[1].replace(/\s+/g, " ").trim());
  }
  const missingInEn = [];
  const check = (raw) => {
    const s = raw.replace(/\s+/g, " ").trim();
    if (!s || !/[\u3040-\u30ff\u3400-\u9fff]/.test(s)) return;
    if (s === "日本語" || s === "简体中文" || s === "自動" || dataI18nValues.has(s)) return;
    if (!(s in enDict)) missingInEn.push(s);
  };
  for (const m of popupHtml.matchAll(/>([^<]*[\u3040-\u30ff\u3400-\u9fff][^<]*)</g)) check(m[1]);
  for (const m of popupHtml.matchAll(/(?:aria-label|title|placeholder|data-tip-title|data-tip-sub)="([^"]*[\u3040-\u30ff\u3400-\u9fff][^"]*)"/g)) check(m[1]);
  assert.deepEqual([...new Set(missingInEn)], [], "popup.html contains untranslated Japanese strings");
});

test("i18n lazy-loads only the active language dict and skips dict fetch for ja", async () => {
  const jaEnv = loadI18nInSandbox({ browserLang: "ja-JP" });
  await jaEnv.i18n.load();
  assert.equal(jaEnv.i18n.getLanguage(), "ja");
  assert.ok(!jaEnv.fetchedPaths.some((p) => p.startsWith("i18n/dicts/")), "ja must not fetch any translation dict");
  assert.ok(jaEnv.fetchedPaths.includes("_locales/ja/messages.json"));

  await jaEnv.i18n.setMode("zh-CN");
  assert.equal(jaEnv.localStore.gravityUiLanguage, "zh-CN");
  assert.ok(jaEnv.fetchedPaths.includes("i18n/dicts/zh-CN.json"));
  assert.ok(!jaEnv.fetchedPaths.includes("i18n/dicts/en.json"), "must not eagerly load unused en dict");
  assert.equal(jaEnv.i18n.t("tabSettings"), "设置");

  await jaEnv.i18n.setMode("en");
  assert.equal(jaEnv.localStore.gravityUiLanguage, "en");
  assert.ok(jaEnv.fetchedPaths.includes("i18n/dicts/en.json"));
  assert.equal(jaEnv.i18n.t("tabSettings"), "Settings");

  const countBefore = jaEnv.fetchedPaths.length;
  await jaEnv.i18n.setMode("zh-CN");
  assert.equal(jaEnv.fetchedPaths.length, countBefore, "subsequent switches must hit cache");
});

test("i18n resolves modes, translates dynamic patterns, and switches live without double-translation", async () => {
  const { i18n, assetMap } = loadI18nInSandbox({ browserLang: "en-US", enableFetch: false });
  assert.equal(i18n.resolveLanguage("auto", "zh-CN"), "zh-CN");
  assert.equal(i18n.resolveLanguage("auto", "zh-TW"), "zh-CN");
  assert.equal(i18n.resolveLanguage("auto", "ja-JP"), "ja");
  assert.equal(i18n.resolveLanguage("auto", "en-GB"), "en");
  assert.equal(i18n.resolveLanguage("auto", "fr-FR"), "en");
  assert.equal(i18n.normalizeLanguageMode("zh_CN"), "zh-CN");
  assert.equal(i18n.normalizeLanguageMode("unknown"), "auto");

  i18n.registerLanguageData("en", { dict: assetMap["i18n/dicts/en.json"], messages: assetMap["_locales/en/messages.json"] });
  i18n.registerLanguageData("zh-CN", { dict: assetMap["i18n/dicts/zh-CN.json"], messages: assetMap["_locales/zh_CN/messages.json"] });
  i18n.registerLanguageData("ja", { messages: assetMap["_locales/ja/messages.json"] });

  // Dynamic patterns (including nested translateText calls)
  assert.equal(i18n.translateText("5分前", "en"), "5m ago");
  assert.equal(i18n.translateText("5分前", "zh-CN"), "5 分钟前");
  assert.equal(i18n.translateText("稼働中 · 本日 3回", "en"), "Active · 3 today");
  assert.equal(i18n.translateText("稼働中 · 本日 3回", "zh-CN"), "运行中 · 今日 3 次");
  assert.equal(i18n.translateText("自動承認累計: 本日 4回 / 直近7日 19回", "zh-CN"), "累计自动批准: 今日 4 次 / 近 7 天 19 次");
  assert.equal(i18n.translateText("アーカイブ済み (2)", "en"), "Archived (2)");
  assert.equal(i18n.translateText("公式パネル連携: 有効", "zh-CN"), "官方面板联动: 已启用");
  assert.equal(i18n.translateText("自動再開まで あと 5分3秒 · 予約済み", "en"), "Auto-resume in 5m 3s · Scheduled");
  assert.equal(i18n.translateText("自動再開まで あと 1時間5分 · 自動再開オフ", "zh-CN"), "距自动恢复还有 1 小时 5 分 · 自动恢复已关闭");
  assert.equal(i18n.translateText("残り 00:12:34  →  16:30:00 に自動再開", "en"), "00:12:34 remaining  →  auto-resume at 16:30:00");
  assert.equal(i18n.translateText("残り 00:12:34  →  16:30:00 に自動再開", "zh-CN"), "剩余 00:12:34  →  16:30:00 自动恢复");
  assert.equal(i18n.translateText("待機中 (画像): capture.png", "en"), "Staged (Image): capture.png");
  assert.equal(i18n.translateText("待機中 (本文 Markdown): 設定ガイド", "zh-CN"), "待发送 (正文 Markdown): 設定ガイド");
  assert.equal(i18n.translateText("外側フレーム: 未検出（公式サイドパネルを開くと更新）", "en"), "Outer frame: Not detected (open the official side panel to refresh)");
  assert.equal(i18n.translateText("入力フレーム: 会話の入力欄を検出 (入力欄 1/2)", "zh-CN"), "输入框架: 已检测到对话输入框 (输入框 1/2)");
  assert.equal(i18n.translateText("外側フレーム: 通信を確認", "en"), "Outer frame: Connected");
  assert.equal(i18n.translateText("タスク名: 会話の入力欄を検出 (入力欄 1/2)", "en"), "タスク名: 会話の入力欄を検出 (入力欄 1/2)");
  assert.equal(i18n.translateText("SQLite Worker 利用不可のため標準検索モードで稼働中 (Worker failed)", "en"), "SQLite Worker unavailable; using standard search (Worker failed)");
  assert.equal(i18n.translateText("SQLite Worker 利用不可のため標準検索モードで稼働中 (Worker failed)", "zh-CN"), "SQLite Worker 不可用，已切换为标准搜索模式 (Worker failed)");
  assert.equal(i18n.translateText("SQLite Worker 利用不可のため標準検索モードで稼働中 (line 1\nline 2)", "en"), "SQLite Worker unavailable; using standard search (line 1\nline 2)");
  assert.equal(i18n.translateText("SQLite 3.45.0 · 会話 12件（本文済 8件 / 140ターン）· 12,345文字 · 1.2 MB · 最終同期 未同期", "en"), "SQLite 3.45.0 · 12 chats (8 indexed / 140 turns) · 12,345 chars · 1.2 MB · Last synced Not synced");
  assert.equal(i18n.translateText("SQLite 3.45.0 · 会話 12件（本文済 8件 / 140ターン）· 12,345文字 · 1.2 MB · 最終同期 14:20", "zh-CN"), "SQLite 3.45.0 · 对话 12 个（已索引正文 8 个 / 140 轮）· 12,345 字 · 1.2 MB · 最近同步 14:20");
  assert.equal(i18n.translateText("5分前", "ja"), "5分前");

  // Full live round-trip on fake DOM: en -> zh-CN -> ja -> en
  const { doc, tabLabel, btn, userTitle, convChip, projFallback, projNamed, langBtn } = createFakeDom();
  i18n.applyToDocument(doc, "en");
  assert.equal(doc.documentElement.lang, "en");
  assert.equal(tabLabel.textContent, "Tasks");
  assert.equal(btn.textContent, "Save");
  assert.equal(btn.getAttribute("title"), "Check for updates now");
  assert.equal(btn.getAttribute("data-tip-title"), "Settings");
  assert.equal(userTitle.textContent, "保存", "must skip user task titles");
  assert.equal(convChip.textContent, "設定", "must skip user conversation chip titles");
  assert.equal(projFallback.textContent, "Uncategorized", "must translate fallback label when not skipped");
  assert.equal(projNamed.textContent, "設定", "must skip user-defined project names marked data-i18n-skip");
  assert.equal(langBtn.textContent, "简体中文", "must keep native language button labels");

  i18n.applyToDocument(doc, "zh-CN");
  assert.equal(doc.documentElement.lang, "zh-CN");
  assert.equal(tabLabel.textContent, "任务");
  assert.equal(btn.textContent, "保存");
  assert.equal(btn.getAttribute("title"), "立即检查更新");
  assert.equal(btn.getAttribute("data-tip-title"), "设置");
  assert.equal(userTitle.textContent, "保存");
  assert.equal(convChip.textContent, "設定");
  assert.equal(projFallback.textContent, "未分类");
  assert.equal(projNamed.textContent, "設定");

  i18n.applyToDocument(doc, "ja");
  assert.equal(doc.documentElement.lang, "ja");
  assert.equal(tabLabel.textContent, "タスク");
  assert.equal(btn.textContent, "保存");
  assert.equal(btn.getAttribute("title"), "今すぐ更新を確認");
  assert.equal(btn.getAttribute("data-tip-title"), "設定");
  assert.equal(projFallback.textContent, "未分類");
  assert.equal(projNamed.textContent, "設定");

  i18n.applyToDocument(doc, "en");
  assert.equal(tabLabel.textContent, "Tasks");
  assert.equal(btn.textContent, "Save");
  assert.equal(projFallback.textContent, "Uncategorized");
});

test("popup.html, attachment-settings.html, and publish-build.mjs wire split i18n/ modules cleanly", () => {
  const popupHtml = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const settingsHtml = fs.readFileSync(new URL("../agy/attachment-settings.html", import.meta.url), "utf8");
  const pub = fs.readFileSync(new URL("../publish-build.mjs", import.meta.url), "utf8");
  const manifest = readJson("../manifest.json");

  assert.ok(!fs.existsSync(new URL("../i18n.js", import.meta.url)), "monolithic i18n.js must be removed");
  assert.ok(popupHtml.indexOf('src="i18n/patterns.js"') > 0);
  assert.ok(popupHtml.indexOf('src="i18n/runtime.js"') > popupHtml.indexOf('src="i18n/patterns.js"'));
  assert.ok(popupHtml.indexOf('src="popup.js"') > popupHtml.indexOf('src="i18n/runtime.js"'));
  assert.ok(popupHtml.includes('id="language-settings-card"'));
  for (const mode of ["auto", "en", "zh-CN", "ja"]) {
    assert.ok(popupHtml.includes(`data-ui-lang="${mode}"`), `missing language option: ${mode}`);
  }
  assert.ok(settingsHtml.includes('src="../i18n/patterns.js"') && settingsHtml.includes('src="../i18n/runtime.js"'));
  for (const file of ["i18n/patterns.js", "i18n/runtime.js", "i18n/dicts/en.json", "i18n/dicts/zh-CN.json"]) {
    assert.ok(pub.includes(`"${file}"`), `publish-build.mjs must bundle ${file}`);
  }
  assert.match(manifest.version, /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/);
  assert.deepEqual(manifest.permissions, [
    "sidePanel", "alarms", "scripting", "storage", "tabGroups", "activeTab", "contextMenus", "clipboardWrite"
  ]);
});

test("i18n sequence guard drops stale setMode, load, and onChanged updates without overwriting storage", async () => {
  const deferred = () => {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    return { promise, resolve };
  };

  const zhDictGate = deferred();
  const storageGetGate = deferred();
  const localStore = { gravityUiLanguage: "ja" };
  const setCalls = [];
  const storageListeners = [];
  const assetMap = {
    "i18n/dicts/en.json": readJson("../i18n/dicts/en.json"),
    "i18n/dicts/zh-CN.json": readJson("../i18n/dicts/zh-CN.json"),
    "_locales/en/messages.json": readJson("../_locales/en/messages.json"),
    "_locales/zh_CN/messages.json": readJson("../_locales/zh_CN/messages.json"),
    "_locales/ja/messages.json": readJson("../_locales/ja/messages.json")
  };

  const ctx = {
    navigator: { language: "en-US" },
    fetch: async (url) => {
      const rel = String(url).replace(/^chrome-extension:\/\/test-id\//, "");
      if (rel === "i18n/dicts/zh-CN.json") {
        await zhDictGate.promise;
      }
      return { ok: true, json: async () => assetMap[rel] };
    },
    chrome: {
      runtime: { getURL: (p) => `chrome-extension://test-id/${p}` },
      i18n: { getUILanguage: () => "en-US", getMessage: () => "" },
      storage: {
        local: {
          get: async (key) => {
            await storageGetGate.promise;
            return { [key]: localStore[key] };
          },
          set: async (obj) => {
            setCalls.push(obj.gravityUiLanguage);
            Object.assign(localStore, obj);
            for (const fn of storageListeners) {
              fn({ gravityUiLanguage: { newValue: obj.gravityUiLanguage } }, "local");
            }
          }
        },
        onChanged: { addListener: (fn) => storageListeners.push(fn) }
      }
    }
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(new URL("../i18n/patterns.js", import.meta.url), "utf8"), ctx);
  vm.runInNewContext(fs.readFileSync(new URL("../i18n/runtime.js", import.meta.url), "utf8"), ctx);
  const i18n = ctx.GravityI18n;
  const events = [];
  i18n.onChange((ev) => events.push({ mode: ev.mode, lang: ev.lang }));

  // Race 1: startup load() resolves AFTER user explicitly picks en
  const loadPromise = i18n.load();
  await i18n.setMode("en");
  storageGetGate.resolve();
  await loadPromise;
  assert.equal(i18n.getMode(), "en");
  assert.equal(i18n.getLanguage(), "en");
  assert.equal(localStore.gravityUiLanguage, "en");
  assert.deepEqual(events, [{ mode: "en", lang: "en" }]);

  // Race 2: slow uncached setMode("zh-CN") finishes AFTER faster cached setMode("en")
  events.length = 0;
  setCalls.length = 0;
  const zhPromise = i18n.setMode("zh-CN");
  await i18n.setMode("en");
  zhDictGate.resolve();
  await zhPromise;
  assert.equal(i18n.getMode(), "en");
  assert.equal(i18n.getLanguage(), "en");
  assert.equal(localStore.gravityUiLanguage, "en");
  assert.deepEqual(setCalls, ["en"], "stale zh-CN setMode must not persist to storage");
  assert.deepEqual(events, [{ mode: "en", lang: "en" }], "stale zh-CN setMode must not notify listeners");

  // Race 3: external onChanged overrides initial load before it finishes
  const storageGetGate2 = deferred();
  ctx.chrome.storage.local.get = async (key) => {
    await storageGetGate2.promise;
    return { [key]: "ja" };
  };
  events.length = 0;
  const loadPromise2 = i18n.load();
  for (const fn of storageListeners) {
    fn({ gravityUiLanguage: { newValue: "zh-CN" } }, "local");
  }
  storageGetGate2.resolve();
  await loadPromise2;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(i18n.getMode(), "zh-CN");
  assert.equal(i18n.getLanguage(), "zh-CN");
  assert.deepEqual(events, [{ mode: "zh-CN", lang: "zh-CN" }]);
});

test("observeDocument translates childList/characterData/attributes, respects data-i18n-skip toggle, tracks orig maps, and guards re-entrancy", () => {
  const observerInstances = [];
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = null;
      this.options = null;
      this.disconnected = false;
      observerInstances.push(this);
    }
    observe(target, options) {
      this.observed = target;
      this.options = options;
    }
    disconnect() {
      this.disconnected = true;
    }
    trigger(mutations) {
      this.callback(mutations);
    }
  }

  function makeText(value, parent, onWrite) {
    let cur = value;
    return {
      nodeType: 3,
      parentElement: parent,
      firstChild: null,
      nextSibling: null,
      get nodeValue() {
        return cur;
      },
      set nodeValue(next) {
        cur = next;
        onWrite?.(next);
      }
    };
  }
  function makeEl(tag, attrs = {}, children = []) {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      childNodes: [],
      firstChild: null,
      nextSibling: null,
      parentElement: null,
      hasAttribute: (k) => attrMap.has(k),
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      removeAttribute: (k) => attrMap.delete(k),
      closest: (selector) => {
        const parts = selector.split(",").map((s) => s.trim());
        let cur = el;
        while (cur) {
          for (const part of parts) {
            if (part.startsWith(".") && (cur.getAttribute("class") || "").split(/\s+/).includes(part.slice(1))) return cur;
            if (part.startsWith("#") && cur.getAttribute("id") === part.slice(1)) return cur;
            if (part.startsWith("[") && part.endsWith("]") && cur.hasAttribute(part.slice(1, -1))) return cur;
            if (/^[a-z]+$/i.test(part) && cur.tagName === part.toUpperCase()) return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      },
      get textContent() {
        return el.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join("");
      },
      set textContent(v) {
        const txt = makeText(String(v), el);
        el.childNodes = [txt];
        el.firstChild = txt;
      }
    };
    let prev = null;
    for (const child of children) {
      const node = typeof child === "string" ? makeText(child, el) : child;
      node.parentElement = el;
      if (!el.firstChild) el.firstChild = node;
      if (prev) prev.nextSibling = node;
      prev = node;
      el.childNodes.push(node);
    }
    return el;
  }

  const assetMap = {
    "i18n/dicts/en.json": readJson("../i18n/dicts/en.json"),
    "_locales/en/messages.json": readJson("../_locales/en/messages.json")
  };
  const ctx = {
    navigator: { language: "en-US" },
    MutationObserver: FakeMutationObserver,
    chrome: { i18n: { getUILanguage: () => "en-US", getMessage: () => "" } }
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(new URL("../i18n/patterns.js", import.meta.url), "utf8"), ctx);
  vm.runInNewContext(fs.readFileSync(new URL("../i18n/runtime.js", import.meta.url), "utf8"), ctx);
  const i18n = ctx.GravityI18n;
  i18n.registerLanguageData("en", { dict: assetMap["i18n/dicts/en.json"], messages: assetMap["_locales/en/messages.json"] });

  const btn = makeEl("button", { title: "今すぐ更新を確認" }, ["保存"]);
  const projDropdown = makeEl("span", { id: "dock-proj-dropdown-name", class: "g-p2-proj-name" }, ["未分類"]);
  let nestedCalls = 0;
  const reentrantText = makeText("保存", makeEl("span"), () => {
    if (nestedCalls < 2) {
      nestedCalls += 1;
      observerInstances[0].trigger([{ type: "characterData", target: reentrantText }]);
    }
  });
  const body = makeEl("body", {}, [btn, projDropdown]);
  const doc = { nodeType: 9, documentElement: { lang: "ja" }, body, title: "Gemini Gravity in Chrome" };

  i18n.applyToDocument(doc, "en");
  i18n.observeDocument(body);
  assert.equal(observerInstances.length, 1);
  const obs = observerInstances[0];
  assert.equal(obs.observed, body);
  assert.equal(btn.textContent, "Save");
  assert.equal(btn.getAttribute("title"), "Check for updates now");
  assert.equal(projDropdown.textContent, "Uncategorized");

  // Re-calling observeDocument on same root reuses existing observer
  i18n.observeDocument(body);
  assert.equal(observerInstances.length, 1);

  // childList mutation translates newly added subtree
  const added = makeEl("div", { title: "設定" }, ["保存"]);
  obs.trigger([{ type: "childList", addedNodes: [added] }]);
  assert.equal(added.textContent, "Save");
  assert.equal(added.getAttribute("title"), "Settings");

  // characterData mutation updates textOrigMap when app overwrites an already-translated node
  btn.firstChild.nodeValue = "設定";
  obs.trigger([{ type: "characterData", target: btn.firstChild }]);
  assert.equal(btn.textContent, "Settings");

  // attributes mutation updates attrOrigMap when app overwrites an already-translated attribute
  btn.setAttribute("title", "設定");
  obs.trigger([{ type: "attributes", target: btn, attributeName: "title" }]);
  assert.equal(btn.getAttribute("title"), "Settings");

  // Switching back to ja restores the updated originals (not the initial "保存" / "今すぐ更新を確認")
  i18n.applyToDocument(doc, "ja");
  assert.equal(btn.textContent, "設定");
  assert.equal(btn.getAttribute("title"), "設定");
  assert.equal(projDropdown.textContent, "未分類");

  // Toggle data-i18n-skip BEFORE replacing textContent (matching popup.js #dock-proj-dropdown-name)
  i18n.applyToDocument(doc, "en");
  assert.equal(projDropdown.textContent, "Uncategorized");
  projDropdown.setAttribute("data-i18n-skip", "1");
  projDropdown.textContent = "設定";
  obs.trigger([{ type: "childList", addedNodes: [projDropdown.firstChild] }]);
  assert.equal(projDropdown.textContent, "設定", "user-defined project name must stay untranslated");
  projDropdown.removeAttribute("data-i18n-skip");
  projDropdown.textContent = "未分類";
  obs.trigger([{ type: "childList", addedNodes: [projDropdown.firstChild] }]);
  assert.equal(projDropdown.textContent, "Uncategorized", "fallback label must translate once skip attribute is removed");

  // applying re-entrancy guard prevents infinite recursion on synchronous nested mutations
  obs.trigger([{ type: "characterData", target: reentrantText }]);
  assert.equal(reentrantText.nodeValue, "Save");
  assert.equal(nestedCalls, 1, "nested mutation callback must be ignored while applying");
});

test("ensureLanguageLoaded tolerates non-OK responses and rejected fetches, clearing loadPromises for retries", async () => {
  const enDict = readJson("../i18n/dicts/en.json");
  const enMessages = readJson("../_locales/en/messages.json");
  let phase = "non-ok";
  const calls = [];

  const ctx = {
    navigator: { language: "en-US" },
    fetch: async (url) => {
      const rel = String(url).replace(/^chrome-extension:\/\/test-id\//, "");
      calls.push(`${phase}:${rel}`);
      if (phase === "non-ok") return { ok: false, json: async () => null };
      if (phase === "reject") throw new Error("network down");
      const data = rel === "i18n/dicts/en.json" ? enDict : enMessages;
      return { ok: true, json: async () => data };
    },
    chrome: {
      runtime: { getURL: (p) => `chrome-extension://test-id/${p}` },
      i18n: { getUILanguage: () => "en-US", getMessage: () => "" }
    }
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(new URL("../i18n/patterns.js", import.meta.url), "utf8"), ctx);
  vm.runInNewContext(fs.readFileSync(new URL("../i18n/runtime.js", import.meta.url), "utf8"), ctx);
  const i18n = ctx.GravityI18n;

  // Attempt 1: non-OK responses do not throw and keep fallback text
  await i18n.ensureLanguageLoaded("en");
  assert.equal(i18n.t("tabSettings", "Fallback"), "Fallback");
  assert.equal(i18n.translateText("保存", "en"), "保存");
  assert.deepEqual(calls, ["non-ok:i18n/dicts/en.json", "non-ok:_locales/en/messages.json"]);

  // Attempt 2: rejected fetches retry (loadPromises was cleared) and do not throw
  phase = "reject";
  await i18n.ensureLanguageLoaded("en");
  assert.equal(i18n.t("tabSettings", "Fallback"), "Fallback");
  assert.equal(i18n.translateText("保存", "en"), "保存");
  assert.equal(calls.filter((c) => c.startsWith("reject:")).length, 2);

  // Attempt 3: subsequent successful retry loads assets properly
  phase = "ok";
  await i18n.ensureLanguageLoaded("en");
  assert.equal(i18n.t("tabSettings", "Fallback"), "Settings");
  assert.equal(i18n.translateText("保存", "en"), "Save");
  assert.equal(calls.filter((c) => c.startsWith("ok:")).length, 2);
});

test("attachment-settings static labels, dynamic templates, and i18n/patterns.js attachment rules are covered", () => {
  const { i18n, assetMap } = loadI18nInSandbox({ browserLang: "en-US", enableFetch: false });
  const enDict = assetMap["i18n/dicts/en.json"];
  const zhDict = assetMap["i18n/dicts/zh-CN.json"];
  i18n.registerLanguageData("en", { dict: enDict, messages: assetMap["_locales/en/messages.json"] });
  i18n.registerLanguageData("zh-CN", { dict: zhDict, messages: assetMap["_locales/zh_CN/messages.json"] });

  // Verify attachment-settings rules (i18n/patterns.js:97-100) for both en and zh-CN
  assert.equal(i18n.translateText("現在のタブを識別する許可 — あり", "en"), "Active tab identification — Granted");
  assert.equal(i18n.translateText("現在のタブを識別する許可 — 未許可", "zh-CN"), "识别当前标签页权限 — 未授权");
  assert.equal(i18n.translateText("公式パネルの許可 — あり", "en"), "Official panel permission — Granted");
  assert.equal(i18n.translateText("公式入力フレームの許可 — 未許可", "zh-CN"), "官方输入框架权限 — 未授权");
  assert.equal(i18n.translateText("拡張スクリプト登録 — 登録済み", "en"), "Content script registration — Registered");
  assert.equal(i18n.translateText("拡張スクリプト登録 — 未登録", "zh-CN"), "扩展脚本注册 — 未注册");
  assert.equal(i18n.translateText("公式パネル — まだ検出していません", "en"), "Official panel — Not detected yet");
  assert.equal(i18n.translateText("公式入力フレーム — まだ検出していません", "zh-CN"), "官方输入框架 — 尚未检测到");
  assert.equal(i18n.translateText("資料を選んだときだけ、https://example.com の内容を読み取ります。", "en"), "Only reads https://example.com when you choose to attach context.");
  assert.equal(i18n.translateText("資料を選んだときだけ、https://example.com の内容を読み取ります。", "zh-CN"), "仅在您选择附加资料时读取 https://example.com 的内容。");
  assert.equal(i18n.translateText("、編集欄 3 件、会話入力欄に一致 1 件", "en"), ", 3 editor(s), 1 matched");
  assert.equal(i18n.translateText("、編集欄 3 件、会話入力欄に一致 1 件", "zh-CN"), "，可见输入框 3 个，匹配对话输入框 1 个");

  // Every static Japanese string in agy/attachment-settings.html must exist in both dicts
  const settingsHtml = fs.readFileSync(new URL("../agy/attachment-settings.html", import.meta.url), "utf8");
  const jp = /[\u3040-\u30ff\u3400-\u9fff]/;
  const missingHtml = [];
  for (const m of settingsHtml.matchAll(/>([^<]+)</g)) {
    const s = m[1].replace(/\s+/g, " ").trim();
    if (s && jp.test(s) && (!(s in enDict) || !(s in zhDict))) missingHtml.push(s);
  }
  assert.deepEqual(missingHtml, [], "agy/attachment-settings.html contains untranslated Japanese strings");

  // Standalone Japanese strings in agy/attachment-settings.mjs must exist in both dicts;
  // dynamic prefix/suffix fragments must be covered by i18n/patterns.js
  const settingsMjs = fs.readFileSync(new URL("../agy/attachment-settings.mjs", import.meta.url), "utf8");
  const dynamicFragments = new Set([
    "、編集欄",
    "件、会話入力欄に一致",
    "現在のタブを識別する許可 —",
    "公式パネルの許可 —",
    "公式入力フレームの許可 —",
    "拡張スクリプト登録 —",
    "資料を選んだときだけ、",
    "の内容を読み取ります。"
  ]);
  const missingMjs = [];
  for (const m of settingsMjs.matchAll(/'([^']*[\u3040-\u30ff\u3400-\u9fff][^']*)'/g)) {
    const s = m[1].trim();
    if (!s || dynamicFragments.has(s)) continue;
    if (!(s in enDict) || !(s in zhDict)) missingMjs.push(s);
  }
  assert.deepEqual(missingMjs, [], "agy/attachment-settings.mjs contains untranslated Japanese strings");
});

test("v4.20.0 theme switcher, row2 count/sort, and filter summary patterns translate cleanly", () => {
  const { i18n, assetMap } = loadI18nInSandbox({ browserLang: "en-US", enableFetch: false });
  i18n.registerLanguageData("en", { dict: assetMap["i18n/dicts/en.json"], messages: assetMap["_locales/en/messages.json"] });
  i18n.registerLanguageData("zh-CN", { dict: assetMap["i18n/dicts/zh-CN.json"], messages: assetMap["_locales/zh_CN/messages.json"] });

  assert.equal(i18n.translateText("1/2件 · 最新順", "en"), "1/2 · Recent");
  assert.equal(i18n.translateText("1/2件 · 最新順", "zh-CN"), "1/2 项 · 最新");
  assert.equal(i18n.translateText("2件 · 標準順", "en"), "2 · Default");
  assert.equal(i18n.translateText("2件 · 標準順", "zh-CN"), "2 项 · 默认");
  assert.equal(i18n.translateText("アーカイブ 3件", "en"), "Archive 3");
  assert.equal(i18n.translateText("アーカイブ 3件", "zh-CN"), "归档 3 项");
  assert.equal(i18n.translateText("カラーテーマ: OS自動", "en"), "Color theme: System");
  assert.equal(i18n.translateText("カラーテーマ: OS自動", "zh-CN"), "配色主题: 跟随系统");
  assert.equal(i18n.translateText("カラーテーマ: Gemini Light", "en"), "Color theme: Gemini Light");
  assert.equal(i18n.translateText("タグ一覧 (#bug で絞込中)", "en"), "Tags (filtering #bug)");
  assert.equal(i18n.translateText("タグ一覧 (#bug で絞込中)", "zh-CN"), "标签列表（正在筛选 #bug）");
  assert.equal(i18n.translateText("他2件のフィルタを含む全条件を解除", "en"), "Clear all filters (including 2 more)");
  assert.equal(i18n.translateText("他2件のフィルタを含む全条件を解除", "zh-CN"), "清除全部筛选条件（含另外 2 项）");
});

test("popup.js clears translated transient autoFeedback errors in en and zh-CN without wiping unrelated messages", () => {
  const { i18n, assetMap } = loadI18nInSandbox({ browserLang: "en-US", enableFetch: false });
  i18n.registerLanguageData("en", { dict: assetMap["i18n/dicts/en.json"], messages: assetMap["_locales/en/messages.json"] });
  i18n.registerLanguageData("zh-CN", { dict: assetMap["i18n/dicts/zh-CN.json"], messages: assetMap["_locales/zh_CN/messages.json"] });

  const popupSrc = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const showTextMatch = popupSrc.match(/function showText\(element, text\) \{[\s\S]*?^\}/m);
  const showUndoMatch = popupSrc.match(/function showUndoableFeedback\(text, onUndo, autoHideMs = 7000\) \{[\s\S]*?^\}/m);
  const errConstsMatch = popupSrc.match(/const SW_UNRESPONSIVE_ERROR_MSG = [\s\S]*?function clearTransientAutoFeedbackError\(\) \{[\s\S]*?^\}/m);
  assert.ok(popupSrc.includes("const rawElementText = new WeakMap();"), "popup.js must declare rawElementText WeakMap");
  assert.ok(showTextMatch && showUndoMatch && errConstsMatch, "popup.js transient error helpers must exist");

  // All 3 recovery sites in autoApprovalAction must use clearTransientAutoFeedbackError()
  const actionStart = popupSrc.indexOf("async function autoApprovalAction(");
  const actionEnd = popupSrc.indexOf("function closeModeMenu()");
  assert.ok(actionStart >= 0 && actionEnd > actionStart);
  const actionBody = popupSrc.slice(actionStart, actionEnd);
  assert.equal((actionBody.match(/clearTransientAutoFeedbackError\(\)/g) || []).length, 3, "autoApprovalAction must clear transient errors at all 3 recovery sites");
  assert.ok(!actionBody.includes('autoFeedback?.textContent === SW_UNRESPONSIVE_ERROR_MSG'), "autoApprovalAction must not compare translated textContent against raw Japanese");

  for (const lang of ["en", "zh-CN"]) {
    let translatedContent = "";
    const autoFeedback = {
      childElementCount: 0,
      get textContent() { return translatedContent; },
      set textContent(v) {
        const next = String(v ?? "");
        // Simulate i18n/runtime.js MutationObserver translating the written Japanese text in place.
        translatedContent = next ? i18n.translateText(next, lang) : "";
      },
      replaceChildren(...nodes) {
        this.childElementCount = nodes.length;
        const raw = nodes.map((n) => n?.textContent ?? "").join("");
        translatedContent = raw ? i18n.translateText(raw, lang) : "";
      }
    };
    const ctx = {
      autoFeedback,
      feedbackAutoClearTimer: null,
      feedbackAutoClearTarget: null,
      clearFeedbackAutoClearTimer: () => {},
      document: {
        createTextNode: (t) => ({ textContent: String(t) }),
        createElement: () => ({ type: "", className: "", textContent: "", addEventListener() {} })
      },
      setTimeout: () => 0,
      WeakMap,
      Set
    };
    const helperCode = [
      "const rawElementText = new WeakMap();",
      showTextMatch[0],
      showUndoMatch[0],
      errConstsMatch[0]
    ].join("\n");
    vm.runInNewContext(helperCode, ctx);

    // 1) SW_UNRESPONSIVE_ERROR_MSG translated to en/zh-CN clears on recovery
    ctx.showText(autoFeedback, ctx.SW_UNRESPONSIVE_ERROR_MSG);
    assert.notEqual(autoFeedback.textContent, ctx.SW_UNRESPONSIVE_ERROR_MSG, `${lang} should translate SW_UNRESPONSIVE_ERROR_MSG`);
    ctx.clearTransientAutoFeedbackError();
    assert.equal(autoFeedback.textContent, "", `${lang} SW_UNRESPONSIVE_ERROR_MSG must clear on recovery`);

    // 2) AUTO_APPROVAL_STATUS_ERROR_MSG translated to en/zh-CN clears on recovery
    ctx.showText(autoFeedback, ctx.AUTO_APPROVAL_STATUS_ERROR_MSG);
    assert.notEqual(autoFeedback.textContent, ctx.AUTO_APPROVAL_STATUS_ERROR_MSG, `${lang} should translate AUTO_APPROVAL_STATUS_ERROR_MSG`);
    ctx.clearTransientAutoFeedbackError();
    assert.equal(autoFeedback.textContent, "", `${lang} AUTO_APPROVAL_STATUS_ERROR_MSG must clear on recovery`);

    // 3) Negative: unrelated error must NOT be cleared on recovery
    ctx.showText(autoFeedback, "テーマの保存に失敗しました。");
    const unrelated = autoFeedback.textContent;
    ctx.clearTransientAutoFeedbackError();
    assert.equal(autoFeedback.textContent, unrelated, `${lang} unrelated error must be preserved`);

    // 4) Symmetric: showUndoableFeedback resets tracked raw error so recovery does not wipe it
    ctx.showText(autoFeedback, ctx.SW_UNRESPONSIVE_ERROR_MSG);
    ctx.showUndoableFeedback("「demo」をアーカイブしました", () => {}, 0);
    const undoMsg = autoFeedback.textContent;
    ctx.clearTransientAutoFeedbackError();
    assert.equal(autoFeedback.textContent, undoMsg, `${lang} undoable feedback must be preserved`);
  }
});
