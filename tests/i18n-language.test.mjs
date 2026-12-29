import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

function loadI18nInSandbox({ browserLang = "en-US", storedMode } = {}) {
  const localStore = storedMode !== undefined ? { gravityUiLanguage: storedMode } : {};
  const storageListeners = [];
  const ctx = {
    navigator: { language: browserLang },
    chrome: {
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
  const code = fs.readFileSync(new URL("../i18n.js", import.meta.url), "utf8");
  vm.runInNewContext(code, ctx, { filename: "i18n.js" });
  return { i18n: ctx.GravityI18n, localStore };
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

test("_locales/zh_CN/messages.json matches all keys in en and ja", () => {
  const en = JSON.parse(fs.readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));
  const ja = JSON.parse(fs.readFileSync(new URL("../_locales/ja/messages.json", import.meta.url), "utf8"));
  const zh = JSON.parse(fs.readFileSync(new URL("../_locales/zh_CN/messages.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(ja).sort());
  for (const [key, entry] of Object.entries(zh)) {
    assert.ok(typeof entry.message === "string" && entry.message.trim().length > 0, `empty zh_CN message for ${key}`);
  }
});

test("i18n resolves auto/en/zh-CN/ja modes and persists selection", async () => {
  const enEnv = loadI18nInSandbox({ browserLang: "en-US" });
  assert.equal(enEnv.i18n.resolveLanguage("auto", "zh-CN"), "zh-CN");
  assert.equal(enEnv.i18n.resolveLanguage("auto", "zh-TW"), "zh-CN");
  assert.equal(enEnv.i18n.resolveLanguage("auto", "ja-JP"), "ja");
  assert.equal(enEnv.i18n.resolveLanguage("auto", "en-GB"), "en");
  assert.equal(enEnv.i18n.resolveLanguage("auto", "fr-FR"), "en");
  assert.equal(enEnv.i18n.normalizeLanguageMode("zh_CN"), "zh-CN");
  assert.equal(enEnv.i18n.normalizeLanguageMode("unknown"), "auto");

  await enEnv.i18n.setMode("zh-CN");
  assert.equal(enEnv.localStore.gravityUiLanguage, "zh-CN");
  assert.equal(enEnv.i18n.getLanguage(), "zh-CN");
  assert.equal(enEnv.i18n.getIntlLocale(), "zh-CN");
  assert.equal(enEnv.i18n.t("tabSettings"), "设置");

  await enEnv.i18n.setMode("en");
  assert.equal(enEnv.localStore.gravityUiLanguage, "en");
  assert.equal(enEnv.i18n.getLanguage(), "en");
  assert.equal(enEnv.i18n.t("tabSettings"), "Settings");

  const reloaded = loadI18nInSandbox({ browserLang: "ja-JP", storedMode: "zh-CN" });
  await reloaded.i18n.load();
  assert.equal(reloaded.i18n.getMode(), "zh-CN");
  assert.equal(reloaded.i18n.getLanguage(), "zh-CN");
});

test("i18n translates static text and dynamic patterns without double-translation or mutating user titles", () => {
  const { i18n } = loadI18nInSandbox({ browserLang: "en-US" });

  // Dynamic patterns
  assert.equal(i18n.translateText("5分前", "en"), "5m ago");
  assert.equal(i18n.translateText("5分前", "zh-CN"), "5 分钟前");
  assert.equal(i18n.translateText("稼働中 · 本日 3回", "en"), "Active · 3 today");
  assert.equal(i18n.translateText("稼働中 · 本日 3回", "zh-CN"), "运行中 · 今日 3 次");
  assert.equal(i18n.translateText("自動承認累計: 本日 4回 / 直近7日 19回", "zh-CN"), "累计自动批准: 今日 4 次 / 近 7 天 19 次");
  assert.equal(i18n.translateText("アーカイブ済み (2)", "en"), "Archived (2)");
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

test("popup.html, attachment-settings.html, and publish-build.mjs wire i18n language selector cleanly", () => {
  const popupHtml = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const settingsHtml = fs.readFileSync(new URL("../agy/attachment-settings.html", import.meta.url), "utf8");
  const pub = fs.readFileSync(new URL("../publish-build.mjs", import.meta.url), "utf8");
  const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

  assert.ok(popupHtml.indexOf('src="i18n.js"') > 0 && popupHtml.indexOf('src="i18n.js"') < popupHtml.indexOf('src="popup.js"'), "i18n.js must load before popup.js");
  assert.ok(popupHtml.includes('id="language-settings-card"'));
  for (const mode of ["auto", "en", "zh-CN", "ja"]) {
    assert.ok(popupHtml.includes(`data-ui-lang="${mode}"`), `missing language option: ${mode}`);
  }
  assert.ok(settingsHtml.includes('src="../i18n.js"'), "attachment-settings.html must load ../i18n.js");
  assert.ok(pub.includes('"i18n.js"'), "publish-build.mjs must bundle i18n.js");
  assert.deepEqual(manifest.permissions, [
    "sidePanel", "alarms", "scripting", "storage", "tabGroups", "activeTab", "contextMenus", "clipboardWrite"
  ]);
});
