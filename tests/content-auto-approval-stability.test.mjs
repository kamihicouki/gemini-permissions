import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const contentSource = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');

function makeElement(tagName, textContent = '', children = [], opts = {}) {
  const classes = new Set(opts.classes || []);
  const attributes = new Map(Object.entries(opts.attrs || {}));
  let rect = {
    left: opts.left ?? 100,
    top: opts.top ?? 200,
    width: opts.width ?? 420,
    height: opts.height ?? 140
  };
  const el = {
    tagName: tagName.toUpperCase(),
    id: opts.id || '',
    isConnected: opts.isConnected !== false,
    get className() {
      return Array.from(classes).join(' ');
    },
    classList: {
      contains: (c) => classes.has(c),
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c)
    },
    attributes,
    children: [],
    parentElement: null,
    get childElementCount() {
      return this.children.length;
    },
    get firstElementChild() {
      return this.children[0] ?? null;
    },
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    },
    get textContent() {
      if (this.children.length === 0) return textContent;
      return [textContent, ...this.children.map((c) => c.textContent)].filter(Boolean).join(' ');
    },
    set textContent(val) {
      textContent = String(val ?? '');
      this.children = [];
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
    setAttribute(name, val) {
      attributes.set(name, String(val));
    },
    hasAttribute(name) {
      return attributes.has(name);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    matches(sel) {
      return sel.split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s === '*') return true;
        if (s === ':disabled') return this.attributes.has('disabled') || Boolean(this.disabled);
        const attrMatch = s.match(/^\[([^=\*~\]$]+)(?:([\*\^]?)=['"]?([^'"\]]+)['"]?)?(?:\s+i)?\]$/i);
        if (attrMatch) {
          const actual = this.getAttribute(attrMatch[1]);
          if (actual === null) return false;
          if (attrMatch[3] === undefined) return true;
          const op = attrMatch[2] || '';
          const caseInsensitive = /\si\]$/i.test(s);
          const a = caseInsensitive ? actual.toLowerCase() : actual;
          const b = caseInsensitive ? attrMatch[3].toLowerCase() : attrMatch[3];
          if (op === '*') return a.includes(b);
          if (op === '^') return a.startsWith(b);
          return a === b;
        }
        const tagAttrMatch = s.match(/^([a-z0-9-]+)\[(.+)\]$/i);
        if (tagAttrMatch) {
          return this.tagName === tagAttrMatch[1].toUpperCase() && this.matches(`[${tagAttrMatch[2]}]`);
        }
        if (s.startsWith('.')) {
          return this.classList.contains(s.slice(1));
        }
        const dotIdx = s.indexOf('.');
        if (dotIdx > 0) {
          const tag = s.slice(0, dotIdx).toUpperCase();
          const cls = s.slice(dotIdx + 1);
          return this.tagName === tag && this.classList.contains(cls);
        }
        return s.toUpperCase() === this.tagName;
      });
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    contains(other) {
      if (other === this) return true;
      return this.children.some((c) => c.contains(other));
    },
    checkVisibility() {
      return this.isConnected !== false && opts.visible !== false;
    },
    getBoundingClientRect() {
      return { ...rect };
    },
    setRect(nextRect) {
      rect = { ...rect, ...nextRect };
    },
    querySelectorAll(sel) {
      const selectors = sel.split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (selectors.some((s) => {
            if (s === '*') return true;
            if (s.includes(' ')) {
              const parts = s.split(/\s+/);
              const last = parts[parts.length - 1];
              return child.matches(last);
            }
            return child.matches(s);
          })) {
            out.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] ?? null;
    },
    cloneNode() {
      const clonedChildren = this.children.map((c) => c.cloneNode());
      const clone = makeElement(tagName, textContent, clonedChildren, {
        ...opts,
        classes: Array.from(classes),
        attrs: Object.fromEntries(attributes.entries())
      });
      clone.remove = () => {
        if (clone.parentElement) {
          clone.parentElement.children = clone.parentElement.children.filter((c) => c !== clone);
        }
      };
      return clone;
    },
    dispatchEvent() {},
    focus() {},
    appendChild(child) {
      child.parentElement = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      el.children = el.children.filter((c) => c !== child);
      child.parentElement = null;
      return child;
    },
    remove() {
      if (el.parentElement) {
        el.parentElement.children = el.parentElement.children.filter((c) => c !== el);
      }
      el.isConnected = false;
    },
    click() {
      this.clicked = (this.clicked ?? 0) + 1;
    }
  };
  for (const child of children) {
    child.parentElement = el;
    el.children.push(child);
  }
  return el;
}

function createHarness({
  pathname = '/app/e629e33826fe78a7',
  mode = 'turbo',
  visibilityState = 'visible',
  hasFocus = true,
  buildBody,
  onSendMessage = null,
  initialConfigExtra = {},
  clock = null
} = {}) {
  const clickedLabels = [];
  const dispatchedEvents = [];
  const focusedElements = [];
  const listeners = { window: new Map(), document: new Map() };
  const body = buildBody({ makeElement, clickedLabels, dispatchedEvents, focusedElements });
  const docEl = makeElement('html', '', [body]);
  const messages = [];
  const config = {
    masterPaused: false,
    targets: [{ id: 'e629e33826fe78a7', mode, watching: mode === 'turbo' }],
    ...initialConfigExtra
  };
  const claimedKeys = new Set();
  let onMessageListener = null;

  class FakeElement {}
  const origMakeEl = makeElement;
  void origMakeEl;

  const trackAdd = (map) => (type, fn, opts) => {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push({ fn, opts });
  };
  const trackRemove = (map) => (type, fn) => {
    const arr = map.get(type);
    if (!arr) return;
    map.set(type, arr.filter((entry) => entry.fn !== fn));
  };

  let fakeNow = clock?.start ?? Date.now();
  const FakeDate = clock
    ? class FakeDate extends Date {
        static now() { return fakeNow; }
      }
    : Date;

  const runtimeObj = {
    id: 'test-ext-id',
    getManifest: () => ({ version: '4.20.4' }),
    getURL: (p) => `chrome-extension://test-ext-id/${p}`,
    onMessage: {
      addListener: (fn) => { onMessageListener = fn; },
      removeListener: (fn) => { if (onMessageListener === fn) onMessageListener = null; }
    },
    sendMessage: async (msg) => {
      messages.push(msg);
      if (typeof onSendMessage === 'function') {
        const custom = await onSendMessage(msg, { sandbox, messages, claimedKeys, config, clickedLabels, runtimeObj });
        if (custom !== undefined) return custom;
      }
      if (msg?.type === 'get-config' || msg?.type === 'get-state' || msg?.type === 'get-auto-approval-config') {
        return config;
      }
      if (msg?.type === 'claim') {
        if (claimedKeys.has(msg.cardKey)) {
          return { granted: false, reason: 'already-processed' };
        }
        claimedKeys.add(msg.cardKey);
        return { granted: true };
      }
      return { ok: true };
    }
  };

  const sandbox = {
    URL,
    WeakMap,
    WeakSet,
    Map,
    Set,
    Promise,
    Date: FakeDate,
    Math,
    Number,
    Array,
    JSON,
    crypto: { randomUUID: () => 'test-uuid-1234' },
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    getComputedStyle: (el) => {
      const st = String(el?.getAttribute?.('style') || '');
      const mDisp = st.match(/display\s*:\s*([^;]+)/i);
      const mVis = st.match(/visibility\s*:\s*([^;]+)/i);
      const mOp = st.match(/opacity\s*:\s*([^;]+)/i);
      return {
        display: mDisp ? mDisp[1].trim() : 'inline-block',
        visibility: mVis ? mVis[1].trim() : 'visible',
        opacity: mOp ? mOp[1].trim() : '1'
      };
    },
    PointerEvent: class PointerEvent {
      constructor(type, init = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    },
    MouseEvent: class MouseEvent {
      constructor(type, init = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    },
    Element: FakeElement,
    MutationObserver: class MutationObserver {
      observe() {}
      disconnect() {}
    },
    location: {
      origin: 'https://gemini.google.com',
      href: `https://gemini.google.com${pathname}`,
      pathname
    },
    document: {
      documentElement: docEl,
      head: makeElement('head'),
      body,
      title: 'テスト会話',
      visibilityState,
      hasFocus: () => hasFocus,
      createElement: (tag) => makeElement(tag),
      getElementById: (id) => {
        if (!id) return null;
        let found = null;
        const walk = (n) => {
          if (found || !n) return;
          if (n.id === id || n.getAttribute?.('id') === id) { found = n; return; }
          for (const c of n.children || []) walk(c);
        };
        walk(body);
        return found;
      },
      querySelector: (sel) => body.querySelector(sel),
      querySelectorAll: (sel) => body.querySelectorAll(sel),
      addEventListener: trackAdd(listeners.document),
      removeEventListener: trackRemove(listeners.document)
    },
    chrome: { runtime: runtimeObj },
    advanceNow(ms) {
      fakeNow += ms;
    },
    sendRuntimeMsg(msg) {
      let reply = null;
      if (onMessageListener) {
        onMessageListener(msg, { id: 'test-ext-id' }, (res) => { reply = res; });
      }
      return reply;
    },
    sendRuntimeMsgAsync(msg) {
      return new Promise((resolve) => {
        if (!onMessageListener) { resolve(null); return; }
        const ret = onMessageListener(msg, { id: 'test-ext-id' }, (res) => resolve(res));
        if (ret !== true) setTimeout(() => resolve(null), 10);
      });
    },
    dispose() {
      try { sandbox.__geminiCommandApproval?.dispose?.(); } catch {}
    }
  };
  // Node.js 終了をブロックしないよう setInterval を unref する
  sandbox.setInterval = (...args) => {
    const id = setInterval(...args);
    id?.unref?.();
    return id;
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.window.dispatchEvent = () => {};
  sandbox.window.addEventListener = trackAdd(listeners.window);
  sandbox.window.removeEventListener = trackRemove(listeners.window);

  vm.runInNewContext(contentSource, sandbox);

  sandbox.sendRuntimeMsg({
    source: 'gemini-auto-approval',
    type: 'config',
    config
  });

  return { sandbox, docEl, body, messages, clickedLabels, dispatchedEvents, focusedElements, listeners, runtimeObj, config, claimedKeys, dispose: sandbox.dispose };
}

test('要件1a: 長文コマンド (高さ 2400px / 15,000文字超・40,000文字コードブロック) 付き承認カードを自動承認する', async () => {
  const longCode = 'echo "long"\n'.repeat(3500); // > 40,000 chars inside <code>
  const h = createHarness({
    buildBody: ({ makeElement, clickedLabels }) => {
      const code = makeElement('code', longCode);
      const pre = makeElement('pre', '', [code]);
      const allowBtn = makeElement('button', '許可する', [], { width: 110, height: 36 });
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('long:許可する');
      };
      const rejectBtn = makeElement('button', '拒否', [], { width: 90, height: 36 });
      const card = makeElement('div', 'このコマンドを実行しますか？', [pre, rejectBtn, allowBtn], { height: 2400 });
      const resp = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-long' } });
      return makeElement('body', '', [makeElement('main', '', [resp])]);
    }
  });
  await new Promise((r) => setTimeout(r, 140));
  h.dispose();
  assert.deepEqual(h.clickedLabels, ['long:許可する']);
});

test('要件1b: 複合承認ラベル全15種が正しくマッチし、実際のカードが承認される', async () => {
  const expectedAll = [
    'バックアップなしに続行',
    'このまま続行',
    'Continue without backup',
    'Google Driveへのアクセスを許可',
    'アクセスを許可',
    '接続を許可',
    '実行を許可',
    'この会話では常に許可',
    'このタスクでは常に許可',
    '常に承認',
    'すべて承認',
    'Allow access',
    'Grant access',
    'Authorize',
    'Always approve'
  ];
  const allowMatch = contentSource.match(/const allowLabelPattern = (\/.*\/i);/);
  const explicitMatch = contentSource.match(/const explicitPermissionLabelPattern = (\/.*\/i);/);
  const alwaysMatch = contentSource.match(/const alwaysAllowLabelPattern = (\/.*\/i);/);
  const proceedMatch = contentSource.match(/const proceedAllowLabelPattern = (\/.*\/i);/);
  assert.ok(allowMatch && explicitMatch && alwaysMatch && proceedMatch);

  const allowRe = new RegExp(allowMatch[1].slice(1, -2), 'i');
  const explicitRe = new RegExp(explicitMatch[1].slice(1, -2), 'i');
  const alwaysRe = new RegExp(alwaysMatch[1].slice(1, -2), 'i');
  const proceedRe = new RegExp(proceedMatch[1].slice(1, -2), 'i');

  for (const label of expectedAll) {
    assert.equal(allowRe.test(label), true, `allowLabelPattern must match "${label}"`);
  }
  for (const label of ['Google Driveへのアクセスを許可', 'アクセスを許可', '接続を許可', '実行を許可', 'この会話では常に許可', 'このタスクでは常に許可', '常に承認', 'すべて承認', 'Allow access', 'Grant access', 'Authorize', 'Always approve']) {
    assert.equal(explicitRe.test(label), true, `explicitPermissionLabelPattern must match "${label}"`);
  }
  for (const label of ['この会話では常に許可', 'このタスクでは常に許可', '常に承認', 'すべて承認', 'Always approve']) {
    assert.equal(alwaysRe.test(label), true, `alwaysAllowLabelPattern must match "${label}"`);
  }
  for (const label of ['バックアップなしに続行', 'このまま続行', 'Continue without backup']) {
    assert.equal(proceedRe.test(label), true, `proceedAllowLabelPattern must match "${label}"`);
  }

  const h = createHarness({
    buildBody: ({ makeElement, clickedLabels }) => {
      const rejectBtn = makeElement('button', 'キャンセル');
      const onceBtn = makeElement('button', '一度許可');
      const alwaysBtn = makeElement('button', 'この会話では常に許可');
      alwaysBtn.click = () => {
        alwaysBtn.isConnected = false;
        clickedLabels.push('この会話では常に許可');
      };
      const card = makeElement('div', 'Google Driveへのアクセスを許可しますか？', [rejectBtn, onceBtn, alwaysBtn]);
      const resp = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-comp' } });
      return makeElement('body', '', [makeElement('main', '', [resp])]);
    }
  });
  await new Promise((r) => setTimeout(r, 140));
  h.dispose();
  assert.deepEqual(h.clickedLabels, ['この会話では常に許可']);
});

test('要件1c: CDK Overlay の自己完結確認ペインを承認し、削除・一般設定モーダルは除外する', async () => {
  const h = createHarness({
    buildBody: ({ makeElement, clickedLabels }) => {
      const main = makeElement('main', '作業中...');

      // 承認対象: 明確な許可＋拒否ペア＋ツール確認コンテキスト
      const okCancel = makeElement('button', 'Cancel');
      const okAllow = makeElement('button', 'Allow access');
      okAllow.click = () => {
        okAllow.isConnected = false;
        clickedLabels.push('overlay:Allow access');
      };
      const validPane = makeElement('div', 'Allow Gemini to access Google Drive', [okCancel, okAllow], { classes: ['cdk-overlay-pane'] });

      // 除外対象1: 削除モーダル
      const delCancel = makeElement('button', 'キャンセル');
      const delAllow = makeElement('button', '許可する');
      delAllow.click = () => clickedLabels.push('delete:許可する');
      const deletePane = makeElement('div', 'このチャットを削除しますか？', [delCancel, delAllow], { classes: ['cdk-overlay-pane'] });

      // 除外対象2: 一般設定モーダル
      const setTitle = makeElement('h2', '設定');
      const setCancel = makeElement('button', 'キャンセル');
      const setAllow = makeElement('button', '許可する');
      setAllow.click = () => clickedLabels.push('settings:許可する');
      const settingsPane = makeElement('div', '許可しますか？', [setTitle, setCancel, setAllow], { classes: ['cdk-overlay-pane'] });

      const overlayContainer = makeElement('div', '', [validPane, deletePane, settingsPane], { classes: ['cdk-overlay-container'] });
      return makeElement('body', '', [main, overlayContainer]);
    }
  });
  await new Promise((r) => setTimeout(r, 140));
  h.dispose();
  assert.deepEqual(h.clickedLabels, ['overlay:Allow access']);
});

test('要件1d: buttonLabelCache が子要素の aria-hidden 後付け変化で陳腐化しない', () => {
  assert.match(contentSource, /function computeButtonChildSignature\(button\)/);
  assert.match(contentSource, /cached\.childCount === childCount/);
  assert.match(contentSource, /cached\.childSig === childSig/);
});

test('要件2: triggerRealisticApprovalClick が中心座標 (clientX, clientY) と focus({ preventScroll: true }) を使い、デッドロック3種が解消される', async () => {
  const focusCalls = [];
  const events = [];
  const h = createHarness({
    clock: { start: 1_000_000 },
    buildBody: ({ makeElement, clickedLabels }) => {
      const allowBtn = makeElement('button', '許可する', [], { left: 100, top: 200, width: 120, height: 40 });
      allowBtn.focus = (opts) => focusCalls.push(opts);
      allowBtn.dispatchEvent = (ev) => events.push(ev);
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('許可する');
      };
      const rejectBtn = makeElement('button', '拒否');
      const card = makeElement('div', 'このアプリでの操作を許可しますか？', [rejectBtn, allowBtn]);
      const resp = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-click' } });
      return makeElement('body', '', [makeElement('main', '', [resp])]);
    }
  });
  await new Promise((r) => setTimeout(r, 140));
  h.dispose();

  assert.deepEqual(h.clickedLabels, ['許可する']);
  assert.equal(focusCalls[0]?.preventScroll, true);
  const down = events.find((e) => e.type === 'pointerdown');
  assert.equal(down?.clientX, 160);
  assert.equal(down?.clientY, 220);

  // 構造的検証: 3大永久デッドロック解消と wakeRetryDelays
  assert.match(contentSource, /const approvedButtons = new WeakMap\(\);/);
  assert.match(contentSource, /const approvedRelockReleaseMs = 5000;/);
  assert.match(contentSource, /const unconfirmedResetAfterMs = 12000;/);
  assert.match(contentSource, /const stateUnavailableResetAfterMs = 10000;/);
  assert.match(contentSource, /const wakeRetryDelays = \[140, 360, 850\];/);
  assert.match(contentSource, /await reportDecisionWithWakeRetry\(/);
});

test('要件2b: approvedButtons の 5000ms 自動解除が実動作し、一時的に disabled 後再有効化したカードが再承認される', async () => {
  let clickCount = 0;
  let allowBtnRef = null;
  const h = createHarness({
    clock: { start: 3_000_000 },
    buildBody: ({ makeElement }) => {
      allowBtnRef = makeElement('button', '許可する', [], { width: 110, height: 36 });
      allowBtnRef.click = () => {
        clickCount += 1;
        // 1回目クリック時は一瞬 disabled にして transition を成立させ、その直後に RPC 失敗を模擬して再有効化
        allowBtnRef.disabled = true;
        allowBtnRef.setAttribute('disabled', '');
        setTimeout(() => {
          allowBtnRef.disabled = false;
          allowBtnRef.removeAttribute('disabled');
        }, 15);
      };
      const rejectBtn = makeElement('button', '拒否');
      const card = makeElement('div', '操作を許可しますか？', [rejectBtn, allowBtnRef]);
      const resp = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-relock' } });
      return makeElement('body', '', [makeElement('main', '', [resp])]);
    },
    onSendMessage: async (msg) => {
      if (msg?.type === 'claim') return { granted: true };
      return undefined;
    }
  });
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(clickCount, 1, '初回クリックが実行されること');

  // 5000ms 未満ではロック維持され再クリックされない
  h.sandbox.advanceNow(3000);
  h.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'heartbeat', config: h.config });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(clickCount, 1, '5000ms 未満はロック維持');

  // 5000ms 経過＆再有効化後はロック解除され再承認される
  h.sandbox.advanceNow(2500);
  h.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'heartbeat', config: h.config });
  await new Promise((r) => setTimeout(r, 140));
  h.dispose();
  assert.equal(clickCount, 2, '5000ms 経過＆再有効化で再承認されること');
});

test('要件3a: patrol-navigate が事前アクティブ属性をセットし、patrol-can-leave が前会話 DOM 残留中は hydrating-turn-swap で busy:true を返す', async () => {
  // URL を直接変更するシミュレーション用: dispatchFastSpaClick は MouseEvent で呼ばれる
  const h = createHarness({
    pathname: '/app/old_conv_1111',
    clock: { start: 2_000_000 },
    buildBody: ({ makeElement }) => {
      const oldResp = makeElement('model-response', '旧会話の本文', [], { attrs: { 'data-response-id': 'old-resp-1' } });
      const sidebarLink = makeElement('a', '新会話', [], { attrs: { href: '/app/e629e33826fe78a7' } });
      sidebarLink.dispatchEvent = (ev) => {
        if (ev?.type === 'click') {
          h.sandbox.location.href = 'https://gemini.google.com/app/e629e33826fe78a7';
          h.sandbox.location.pathname = '/app/e629e33826fe78a7';
        }
      };
      const nav = makeElement('nav', '', [sidebarLink]);
      const main = makeElement('main', '', [oldResp]);
      return makeElement('body', '', [nav, main]);
    }
  });
  // nav 内の sidebarLink が Element 判定を通過できるようモックに prototype を付与
  const sidebarLinkEl = h.body.querySelector('a');
  Object.setPrototypeOf(sidebarLinkEl, h.sandbox.Element.prototype);
  const navEl = h.body.querySelector('nav');
  Object.setPrototypeOf(navEl, h.sandbox.Element.prototype);

  const navReply = await h.sandbox.sendRuntimeMsgAsync({
    source: 'gemini-auto-approval',
    type: 'patrol-navigate',
    id: 'e629e33826fe78a7',
    url: 'https://gemini.google.com/app/e629e33826fe78a7',
    config: h.config,
    isPatrolWorker: true
  });
  assert.equal(navReply?.ok, true, `patrol-navigate failed: ${JSON.stringify(navReply)}`);
  assert.equal(h.docEl.getAttribute('data-gemini-gravity-active'), 'true');
  assert.equal(h.docEl.getAttribute('data-gemini-permissions-active'), 'true');

  // URL は遷移したが前会話の model-response が残留していて 5500ms 未満
  const leaveBusy = h.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'patrol-can-leave' });
  assert.equal(leaveBusy?.busy, true);
  assert.equal(leaveBusy?.reason, 'hydrating-turn-swap');

  // 5500ms 経過後は hydrating-turn-swap が解除される
  h.sandbox.advanceNow(5600);
  const leaveReady = h.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'patrol-can-leave' });
  assert.equal(leaveReady?.busy, false);
  assert.equal(leaveReady?.reason, undefined);

  h.dispose();
});

test('要件3b: /gem/ パス維持・非表示スピナー除外の赤旗優先検出・ライブ状態通知・初期 isPatrolWorker 反映', () => {
  assert.match(contentSource, /const gemMatch = u\.pathname\.match\(/);
  assert.match(contentSource, /const candidates = navRoot\.querySelectorAll\(sidebarConvItemSelector\);/);
  assert.match(contentSource, /function isElementHiddenForSidebarStatus\(/);
  // attention が running スピナーより先に判定される順序を確認
  const statusFnIdx = contentSource.indexOf('function detectSidebarNativeStatus(');
  const statusFnBlock = contentSource.slice(statusFnIdx, statusFnIdx + 2600);
  const attentionIdx = statusFnBlock.indexOf('return "attention";');
  const spinnerIdx = statusFnBlock.indexOf('mat-progress-spinner');
  assert.ok(attentionIdx > 0 && spinnerIdx > attentionIdx, 'attention must be evaluated before running spinners');
  assert.match(contentSource, /type: "conversation-live-status"/);
  assert.match(contentSource, /if \(typeof config\.isPatrolWorker === "boolean"\)/);
});

test('要件3c: conversation-live-status が状態変化時に軽量通知される', async () => {
  const h = createHarness({
    buildBody: ({ makeElement }) => {
      const rejectBtn = makeElement('button', '拒否');
      const allowBtn = makeElement('button', '許可する');
      const card = makeElement('div', '操作を許可しますか？', [rejectBtn, allowBtn]);
      const resp = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-live' } });
      return makeElement('body', '', [makeElement('main', '', [resp])]);
    },
    onSendMessage: async (msg) => {
      if (msg?.type === 'claim') return { granted: false, reason: 'not-target' };
      return undefined;
    }
  });
  await new Promise((r) => setTimeout(r, 240));
  h.dispose();
  const liveMsg = h.messages.find((m) => m?.type === 'conversation-live-status');
  assert.ok(liveMsg, 'conversation-live-status message must be emitted');
  assert.equal(liveMsg.source, 'gemini-auto-approval');
  assert.equal(liveMsg.id, 'e629e33826fe78a7');
  assert.equal(liveMsg.liveState, 'pending');
  assert.equal(liveMsg.pendingCount, 1);
});

test('要件4: dispose() が名前付きリスナー・全タイマーを完全に解除し、chrome.runtime.id 喪失後に自動停止する', () => {
  const h = createHarness({
    buildBody: ({ makeElement }) => makeElement('body', '', [makeElement('main', '')])
  });

  // 名前付きリスナーが登録されている
  assert.ok((h.listeners.document.get('visibilitychange') || []).some((e) => e.fn.name === 'onVisibilityChangeForSidebar'));
  assert.ok((h.listeners.window.get('focus') || []).some((e) => e.fn.name === 'onWindowFocusForSidebar'));
  assert.ok((h.listeners.window.get('popstate') || []).some((e) => e.fn.name === 'onPopStateForHistoryNav'));

  // dispose() 後は全解除される
  h.dispose();
  assert.equal((h.listeners.document.get('visibilitychange') || []).length, 0);
  assert.equal((h.listeners.window.get('focus') || []).length, 0);
  assert.equal((h.listeners.window.get('popstate') || []).length, 0);
  assert.equal(h.sandbox.__geminiCommandApproval.isAlive(), false);

  // コンテキスト無効化 (runtime.id 喪失) でも自動 dispose して例外を出さない
  const h2 = createHarness({
    buildBody: ({ makeElement }) => makeElement('body', '', [makeElement('main', '')])
  });
  h2.runtimeObj.id = undefined;
  assert.equal(h2.sandbox.__geminiCommandApproval.isAlive(), false);
  const focusListeners = h2.listeners.window.get('focus') || [];
  assert.doesNotThrow(() => focusListeners.forEach((e) => e.fn()));
  assert.equal((h2.listeners.window.get('focus') || []).length, 0);
  assert.match(contentSource, /clearTimeout\(heartbeatFollowupTimer\)/);
  assert.match(contentSource, /clearTimeout\(immediateEvalTimer\)/);
  assert.match(contentSource, /clearTimeout\(deleteModalCheckTimer\)/);
  assert.match(contentSource, /clearPatrolNavigateTimers\(\)/);
  assert.equal((h.listeners.window.get('wheel') || []).length, 0);
  assert.equal((h.listeners.window.get('touchmove') || []).length, 0);
});

test('レビュー対応: 可視・非フォーカス通常タブではスクロールを奪わず、hidden / patrol タブでは追従する', async () => {
  // 1) 可視・非フォーカス・通常タブ・過去ログ閲覧中（最下部から 1200px 離れている）
  let scrollerVisible;
  const hVis = createHarness({
    visibilityState: 'visible',
    hasFocus: false,
    buildBody: ({ makeElement }) => {
      const resp = makeElement('model-response', '過去ログ本文', [], { attrs: { 'data-response-id': 'r1' } });
      scrollerVisible = makeElement('infinite-scroller', '', [resp], { classes: ['chat-history'] });
      scrollerVisible.scrollHeight = 3000;
      scrollerVisible.clientHeight = 800;
      scrollerVisible.scrollTop = 1000; // 最下部まで 1200px (>= 400px)
      return makeElement('body', '', [makeElement('main', '', [scrollerVisible])]);
    }
  });
  hVis.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'heartbeat', config: hVis.config, isPatrolWorker: false });
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(scrollerVisible.scrollTop, 1000, '可視・非フォーカス通常タブの過去ログ閲覧スクロール位置は変更しない');
  hVis.dispose();

  // 2) hidden 裏タブでは追従する
  let scrollerHidden;
  const hHidden = createHarness({
    visibilityState: 'hidden',
    hasFocus: false,
    buildBody: ({ makeElement }) => {
      const resp = makeElement('model-response', '裏タブ本文', [], { attrs: { 'data-response-id': 'r2' } });
      scrollerHidden = makeElement('infinite-scroller', '', [resp], { classes: ['chat-history'] });
      scrollerHidden.scrollHeight = 3000;
      scrollerHidden.clientHeight = 800;
      scrollerHidden.scrollTop = 1000;
      return makeElement('body', '', [makeElement('main', '', [scrollerHidden])]);
    }
  });
  hHidden.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'heartbeat', config: hHidden.config, isPatrolWorker: false });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(scrollerHidden.scrollTop, 3000, 'hidden 裏タブでは最下部へ追従する');
  hHidden.dispose();

  // 3) 可視でも isPatrolWorkerTab: true なら追従する
  let scrollerPatrol;
  const hPatrol = createHarness({
    visibilityState: 'visible',
    hasFocus: false,
    buildBody: ({ makeElement }) => {
      const resp = makeElement('model-response', '巡回タブ本文', [], { attrs: { 'data-response-id': 'r3' } });
      scrollerPatrol = makeElement('infinite-scroller', '', [resp], { classes: ['chat-history'] });
      scrollerPatrol.scrollHeight = 3000;
      scrollerPatrol.clientHeight = 800;
      scrollerPatrol.scrollTop = 1000;
      return makeElement('body', '', [makeElement('main', '', [scrollerPatrol])]);
    }
  });
  hPatrol.sandbox.sendRuntimeMsg({ source: 'gemini-auto-approval', type: 'heartbeat', config: hPatrol.config, isPatrolWorker: true });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(scrollerPatrol.scrollTop, 3000, 'patrol ワーカータブでは最下部へ追従する');
  hPatrol.dispose();
});

test('レビュー対応: ハイドレーション中 (!hasRenderedTurnsInMain) は conversation-live-status: idle を送信しない', async () => {
  const h = createHarness({
    buildBody: ({ makeElement }) => makeElement('body', '', [makeElement('main', '')])
  });
  await new Promise((r) => setTimeout(r, 240));
  h.dispose();
  const idleMsg = h.messages.find((m) => m?.type === 'conversation-live-status' && m.liveState === 'idle');
  assert.equal(idleMsg, undefined, 'ターン未描画のハイドレーション中に idle を送信して赤旗を消してはならない');
});
