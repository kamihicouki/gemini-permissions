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
      closest: (selector) => {
        const parts = selector.split(",").map((s) => s.trim());
        let cur = el;
        while (cur) {
          for (const part of parts) {
            if (part.startsWith(".") && (cur.getAttribute("class") || "").split(/\s+/).includes(part.slice(1))) return cur;
            if (part.startsWith("#") && cur.getAttribute("id") === part.slice(1)) return cur;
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
  const langBtn = makeEl("button", { class: "g-lang-option", "data-ui-lang": "zh-CN" }, ["简体中文"]);
  const body = makeEl("body", {}, [tabLabel, btn, userTitle, langBtn]);
  const docEl = { lang: "ja" };
  const doc = { nodeType: 9, documentElement: docEl, body, title: initialTitle };
  return { doc, tabLabel, btn, userTitle, langBtn };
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
  assert.equal(i18n.translateText("5分前", "ja"), "5分前");

  // Full live round-trip on fake DOM: en -> zh-CN -> ja -> en
  const { doc, tabLabel, btn, userTitle, langBtn } = createFakeDom();
  i18n.applyToDocument(doc, "en");
  assert.equal(doc.documentElement.lang, "en");
  assert.equal(tabLabel.textContent, "Tasks");
  assert.equal(btn.textContent, "Save");
  assert.equal(btn.getAttribute("title"), "Check for updates now");
  assert.equal(btn.getAttribute("data-tip-title"), "Settings");
  assert.equal(userTitle.textContent, "保存", "must skip user task titles");
  assert.equal(langBtn.textContent, "简体中文", "must keep native language button labels");

  i18n.applyToDocument(doc, "zh-CN");
  assert.equal(doc.documentElement.lang, "zh-CN");
  assert.equal(tabLabel.textContent, "任务");
  assert.equal(btn.textContent, "保存");
  assert.equal(btn.getAttribute("title"), "立即检查更新");
  assert.equal(btn.getAttribute("data-tip-title"), "设置");
  assert.equal(userTitle.textContent, "保存");

  i18n.applyToDocument(doc, "ja");
  assert.equal(doc.documentElement.lang, "ja");
  assert.equal(tabLabel.textContent, "タスク");
  assert.equal(btn.textContent, "保存");
  assert.equal(btn.getAttribute("title"), "今すぐ更新を確認");
  assert.equal(btn.getAttribute("data-tip-title"), "設定");

  i18n.applyToDocument(doc, "en");
  assert.equal(tabLabel.textContent, "Tasks");
  assert.equal(btn.textContent, "Save");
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
  assert.equal(manifest.version, "4.19.18");
  assert.deepEqual(manifest.permissions, [
    "sidePanel", "alarms", "scripting", "storage", "tabGroups", "activeTab", "contextMenus", "clipboardWrite"
  ]);
});
