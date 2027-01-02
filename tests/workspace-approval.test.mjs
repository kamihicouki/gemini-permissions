import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

function makeElement(tagName, textContent = '', children = [], opts = {}) {
  const classes = new Set(opts.classes || []);
  const el = {
    tagName: tagName.toUpperCase(),
    id: opts.id || '',
    isConnected: true,
    classList: {
      contains: (c) => classes.has(c),
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c)
    },
    attributes: new Map(Object.entries(opts.attrs || {})),
    children: [],
    parentElement: null,
    get previousElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
    },
    get textContent() {
      if (this.children.length === 0) return textContent;
      return [textContent, ...this.children.map((c) => c.textContent)].filter(Boolean).join(' ');
    },
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    },
    setAttribute(name, val) {
      this.attributes.set(name, String(val));
    },
    matches(sel) {
      return sel.split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        if (s.startsWith('[') && s.endsWith(']')) {
          const m = s.match(/^\[([^=\]]+)(?:=['"]?([^'"\]]+)['"]?)?\]$/);
          if (!m) return false;
          const actual = this.getAttribute(m[1]);
          return m[2] !== undefined ? actual === m[2] : actual !== null;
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
      return { width: opts.width ?? 420, height: opts.height ?? 140 };
    },
    querySelectorAll(sel) {
      const selectors = sel.split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (selectors.some((s) => {
            if (s.endsWith(' button') || s.endsWith(' BUTTON')) return child.tagName === 'BUTTON';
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
        attrs: Object.fromEntries(this.attributes.entries())
      });
      clone.remove = () => {
        if (clone.parentElement) {
          clone.parentElement.children = clone.parentElement.children.filter((c) => c !== clone);
        }
      };
      return clone;
    },
    dispatchEvent() {},
    appendChild(child) {
      child.parentElement = el;
      el.children.push(child);
      return child;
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

function runContentApprovalTest({
  buttons,
  bodyText,
  mode = 'turbo',
  masterPaused = false,
  visibilityState = 'visible',
  buildBody = null,
  onRuntimeMessage = null,
  onSendMessage = null,
  waitMs = 140
}) {
  const clickedLabels = [];
  let body;
  if (typeof buildBody === 'function') {
    body = buildBody({ makeElement, clickedLabels });
  } else {
    const btnEls = buttons.map((label) => {
      const b = makeElement('button', label);
      b.click = () => {
        b.clicked = (b.clicked ?? 0) + 1;
        clickedLabels.push(label);
      };
      return b;
    });
    const buttonRow = makeElement('div', '', btnEls);
    const card = makeElement('div', bodyText, [buttonRow]);
    body = makeElement('body', '', [card]);
  }
  const docEl = makeElement('html', '', [body]);

  const messages = [];
  const code = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');

  let onMessageListener = null;
  const config = {
    masterPaused,
    targets: [{ id: 'e629e33826fe78a7', mode, watching: mode === 'turbo' }]
  };
  const claimedKeys = new Set();
  const sandbox = {
    URL,
    WeakMap,
    WeakSet,
    Map,
    Set,
    Promise,
    Date,
    Math,
    Number,
    Array,
    JSON,
    crypto: { randomUUID: () => 'test-uuid-1234' },
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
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
    PointerEvent: class PointerEvent {},
    MouseEvent: class MouseEvent {},
    CustomEvent: class CustomEvent {},
    Element: class Element {},
    MutationObserver: class MutationObserver {
      observe() {}
      disconnect() {}
    },
    location: {
      origin: 'https://gemini.google.com',
      href: 'https://gemini.google.com/app/e629e33826fe78a7',
      pathname: '/app/e629e33826fe78a7'
    },
    window: null,
    document: {
      documentElement: docEl,
      head: makeElement('head'),
      body,
      visibilityState,
      createElement: (tag) => makeElement(tag),
      getElementById: (id) => {
        if (!id) return null;
        let found = null;
        const walk = (n) => {
          if (found || !n) return;
          if (n.id === id || n.getAttribute?.('id') === id) {
            found = n;
            return;
          }
          for (const c of n.children || []) walk(c);
        };
        walk(body);
        return found;
      },
      querySelector: (sel) => body.querySelector(sel),
      querySelectorAll: (sel) => body.querySelectorAll(sel),
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    chrome: {
      runtime: {
        id: 'test-ext-id',
        getManifest: () => ({ version: '4.19.6' }),
        getURL: (p) => `chrome-extension://test-ext-id/${p}`,
        onMessage: {
          addListener: (fn) => { onMessageListener = fn; }
        },
        sendMessage: async (msg) => {
          messages.push(msg);
          if (typeof onSendMessage === 'function') {
            const custom = await onSendMessage(msg, { sandbox, messages, claimedKeys, config, clickedLabels, makeElement });
            if (custom !== undefined) return custom;
          }
          if (msg?.type === 'get-state' || msg?.type === 'get-auto-approval-config' || msg?.type === 'get-config') {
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
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.window.dispatchEvent = () => {};
  sandbox.window.addEventListener = () => {};

  vm.runInNewContext(code, sandbox);

  if (onMessageListener) {
    onMessageListener(
      {
        source: 'gemini-auto-approval',
        type: 'config',
        config
      },
      { id: 'test-ext-id' },
      () => {}
    );
  }

  let extraResponse;
  if (typeof onRuntimeMessage === 'function' && onMessageListener) {
    extraResponse = onRuntimeMessage(onMessageListener);
  }

  return new Promise((resolve) => {
    setTimeout(() => {
      const attrsBeforeDispose = {
        gravityActive: docEl.getAttribute('data-gemini-gravity-active'),
        legacyActive: docEl.getAttribute('data-gemini-permissions-active')
      };
      try {
        sandbox.__geminiCommandApproval?.dispose?.();
      } catch {}
      resolve({ clickedLabels, messages, extraResponse, docEl, attrsBeforeDispose });
    }, waitMs);
  });
}

function makeDraftCard({ makeElement, clickedLabels, command = 'npm test', bodyPrefix = '', allowEl = null, rejectEl = null, extraButtons = [], draftApproval = true, tag = '許可する' }) {
  const rejectBtn = rejectEl || makeElement('button', '拒否');
  const allowBtn = allowEl || makeElement('button', '許可する');
  const origClick = allowBtn.click;
  allowBtn.click = () => {
    origClick?.call(allowBtn);
    allowBtn.isConnected = false;
    clickedLabels.push(tag);
  };
  const group = makeElement('div', '', [...extraButtons, rejectBtn, allowBtn], { classes: ['button-group'] });
  const detail = makeElement('div', command, [], { classes: ['detail-body'] });
  const section = makeElement('section', bodyPrefix, [detail, group], { classes: ['gem-banner-container'] });
  return makeElement('remy-confirmation-card-v2', '', [section], {
    classes: draftApproval ? ['draft-approval'] : [],
    height: 160
  });
}

// ==================== 回帰テスト（既知の安全な承認カード・不具合修正） ====================

test('auto-approves remy-confirmation-card-v2.draft-approval with mat-icon ligature and shortcut hint, sending url in claim', async () => {
  const { clickedLabels, messages } = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const rejectBtn = makeElement('button', '', [
        makeElement('mat-icon', 'close'),
        makeElement('span', '拒否')
      ]);
      const allowBtn = makeElement('button', '', [
        makeElement('mat-icon', 'check'),
        makeElement('span', '許可する'),
        makeElement('kbd', '⌘↵')
      ]);
      const card = makeDraftCard({ makeElement, clickedLabels, command: 'npm test', allowEl: allowBtn, rejectEl: rejectBtn });
      return makeElement('body', '', [card]);
    }
  });
  assert.deepEqual(clickedLabels, ['許可する']);
  const claimMsg = messages.find((m) => m?.type === 'claim');
  assert.equal(claimMsg?.url, 'https://gemini.google.com/app/e629e33826fe78a7');
});

test('auto-approves Backup limit alert card with 停止 / 続行 (Japanese UI + English alert)', async () => {
  const { clickedLabels } = await runContentApprovalTest({
    buttons: ['停止', '続行'],
    bodyText: `Backup can't be completed "d" is over the 100,000-file backup limit To back up files, connect a smaller folder with just the files Gemini needs. You can also continue without a backup. Manage alerts for failed backups in Settings`
  });
  assert.deepEqual(clickedLabels, ['続行']);
});

test('auto-approves Backup limit alert card with Stop / Continue (English UI)', async () => {
  const { clickedLabels } = await runContentApprovalTest({
    buttons: ['Stop', 'Continue'],
    bodyText: `Backup can't be completed. Folder is over the 100,000-file backup limit. You can also continue without a backup.`
  });
  assert.deepEqual(clickedLabels, ['Continue']);
});

test('auto-approves localized Japanese backup failure card with 停止 / 続行', async () => {
  const { clickedLabels } = await runContentApprovalTest({
    buttons: ['停止', '続行'],
    bodyText: 'バックアップを完了できません。バックアップの上限を超えています。バックアップなしで続行できます。'
  });
  assert.deepEqual(clickedLabels, ['続行']);
});

test('assigns distinct cardKey for consecutive identical draft-approval cards in same turn', async () => {
  const { clickedLabels, messages } = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const c1 = makeDraftCard({ makeElement, clickedLabels, command: 'git status', tag: 'card-1' });
      const c2 = makeDraftCard({ makeElement, clickedLabels, command: 'git status', tag: 'card-2' });
      const turn = makeElement('model-response', '', [c1, c2], {
        attrs: { 'data-response-id': 'resp-1' }
      });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(clickedLabels, ['card-1', 'card-2']);
  const claimKeys = messages.filter((m) => m?.type === 'claim').map((m) => m.cardKey);
  assert.equal(claimKeys.length, 2);
  assert.notEqual(claimKeys[0], claimKeys[1]);
});

test('patrol-can-leave responds without ReferenceError and reports busy accurately', async () => {
  let patrolReply = null;
  await runContentApprovalTest({
    mode: 'review',
    buildBody: ({ makeElement, clickedLabels }) => {
      const card = makeDraftCard({ makeElement, clickedLabels, command: 'git status' });
      return makeElement('body', '', [card]);
    },
    onRuntimeMessage: (listener) => {
      listener(
        { source: 'gemini-auto-approval', type: 'patrol-can-leave' },
        { id: 'test-ext-id' },
        (res) => { patrolReply = res; }
      );
    }
  });
  assert.equal(patrolReply?.ok, true);
  assert.equal(patrolReply?.busy, true);
});

// ==================== ターボモード前向き自動承認テスト（回帰テスト） ====================

test('turbo: auto-approves Japanese & English Workspace 3-button permission cards (prefers 常に許可 / Always allow)', async () => {
  const ja3 = await runContentApprovalTest({
    buttons: ['許可しない', '今回のみ許可', '常に許可'],
    bodyText: 'Gemini Workspace Gemini に read file の使用を許可しますか？ Geminiにこのアプリでの操作を許可し、次回以降は確認しないようにします。'
  });
  assert.deepEqual(ja3.clickedLabels, ['常に許可']);

  const en3 = await runContentApprovalTest({
    buttons: ["Don't allow", 'Allow once', 'Always allow'],
    bodyText: 'Gemini Workspace Allow Gemini to use read file? Allow Gemini to perform actions in this app.'
  });
  assert.deepEqual(en3.clickedLabels, ['Always allow']);

  const jaOnceAndAlways = await runContentApprovalTest({
    buttons: ['許可しない', '一度許可する', '常に許可'],
    bodyText: 'Gemini にツール実行を許可しますか？'
  });
  assert.deepEqual(jaOnceAndAlways.clickedLabels, ['常に許可']);
});

test('turbo: auto-approves 一度許可する / 今回のみ許可 / 許可 / Allow / Allow once cards in conversation messages', async () => {
  const cases = [
    { buttons: ['許可しない', '一度許可する'], expected: '一度許可する' },
    { buttons: ['キャンセル', '一度許可する'], expected: '一度許可する' },
    { buttons: ['許可しない', '今回のみ許可'], expected: '今回のみ許可' },
    { buttons: ['拒否', '許可'], expected: '許可' },
    { buttons: ['拒否', '許可する'], expected: '許可する' },
    { buttons: ["Don't allow", 'Allow once'], expected: 'Allow once' },
    { buttons: ['Cancel', 'Allow'], expected: 'Allow' },
    { buttons: ['Stop', 'Continue'], expected: 'Continue' },
    { buttons: ['停止', '続行'], expected: '続行' }
  ];

  for (const tc of cases) {
    const res = await runContentApprovalTest({
      buildBody: ({ makeElement, clickedLabels }) => {
        const btns = tc.buttons.map((label) => {
          const b = makeElement('button', label);
          b.click = () => {
            b.isConnected = false;
            clickedLabels.push(label);
          };
          return b;
        });
        const card = makeElement('div', 'この操作を実行してもよろしいですか？', [
          makeElement('div', '', btns)
        ]);
        const turn = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-msg' } });
        return makeElement('body', '', [turn]);
      }
    });
    assert.deepEqual(res.clickedLabels, [tc.expected], `expected ${tc.expected} for [${tc.buttons.join(', ')}]`);
  }
});

test('turbo: auto-approves standalone explicit permission button and custom element card inside conversation message', async () => {
  const standaloneOnce = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const btn = makeElement('button', '一度許可する');
      btn.click = () => {
        btn.isConnected = false;
        clickedLabels.push('一度許可する');
      };
      const prompt = makeElement('div', 'ファイル読み込みの許可が必要です', [btn]);
      const turn = makeElement('model-response', '', [prompt], { attrs: { 'data-response-id': 'resp-single' } });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(standaloneOnce.clickedLabels, ['一度許可する']);

  const roleButtonAllow = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const deny = makeElement('div', '許可しない', [], { attrs: { role: 'button' } });
      const allow = makeElement('div', '許可', [], { attrs: { role: 'button' } });
      allow.click = () => {
        allow.isConnected = false;
        clickedLabels.push('許可');
      };
      const card = makeElement('tool-permission-card', 'ツールを実行しますか？', [deny, allow]);
      const turn = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-role' } });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(roleButtonAllow.clickedLabels, ['許可']);

  const unknownCustom = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const rejectBtn = makeElement('button', '許可しない');
      const allowBtn = makeElement('button', '許可する');
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('許可する');
      };
      const card = makeElement('unknown-confirm-card', '次の操作を確認してください。', [rejectBtn, allowBtn], { height: 140 });
      const turn = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-custom' } });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(unknownCustom.clickedLabels, ['許可する']);
});

test('turbo: prefers 許可する over 続行 when multiple allow buttons coexist, and approves flagged/network cards forward', async () => {
  const multiAllow = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const continueBtn = makeElement('button', '続行');
      continueBtn.click = () => { clickedLabels.push('続行'); };
      const card = makeDraftCard({
        makeElement,
        clickedLabels,
        command: 'npm test',
        extraButtons: [continueBtn]
      });
      return makeElement('body', '', [card]);
    }
  });
  assert.deepEqual(multiAllow.clickedLabels, ['許可する']);

  for (const warning of [
    'This command was flagged as potentially unsafe.',
    'このコマンドは安全でない可能性があります。',
    'センシティブと思われる操作を確認してください。',
    'ネットワーク アクセスが必要なコマンドです。'
  ]) {
    const res = await runContentApprovalTest({
      buildBody: ({ makeElement, clickedLabels }) => {
        const card = makeDraftCard({ makeElement, clickedLabels, command: 'curl https://example.com', bodyPrefix: warning });
        return makeElement('body', '', [card]);
      }
    });
    assert.deepEqual(res.clickedLabels, ['許可する'], `turbo must advance flagged card: ${warning}`);
  }
});

// ==================== 陰性テスト（安全ガード: モード・領域・拒否ボタンの誤押下を防止） ====================

test('negative: does NOT auto-click in review mode or when masterPaused is true', async () => {
  const reviewRes = await runContentApprovalTest({
    mode: 'review',
    buildBody: ({ makeElement, clickedLabels }) => makeElement('body', '', [makeDraftCard({ makeElement, clickedLabels })])
  });
  assert.deepEqual(reviewRes.clickedLabels, []);

  const pausedRes = await runContentApprovalTest({
    mode: 'turbo',
    masterPaused: true,
    buildBody: ({ makeElement, clickedLabels }) => makeElement('body', '', [makeDraftCard({ makeElement, clickedLabels })])
  });
  assert.deepEqual(pausedRes.clickedLabels, []);
});

test('negative: does NOT auto-click inside sidebar, prompt input, user query, external dialogs, code blocks, or non-draft remy cards', async () => {
  const makePair = (makeElement, clickedLabels, tag) => {
    const cancelBtn = makeElement('button', 'キャンセル');
    cancelBtn.click = () => { clickedLabels.push(`${tag}:キャンセル`); };
    const allowBtn = makeElement('button', '許可する');
    allowBtn.click = () => { clickedLabels.push(`${tag}:許可する`); };
    return makeElement('div', '操作を許可しますか？', [cancelBtn, allowBtn], { height: 140 });
  };

  const guardedAreas = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const sidebar = makeElement('nav', '', [makePair(makeElement, clickedLabels, 'nav')]);
      const sidenav = makeElement('bard-sidenav', '', [makePair(makeElement, clickedLabels, 'sidenav')]);
      const inputArea = makeElement('input-area-v2', '', [makePair(makeElement, clickedLabels, 'input')]);
      const userQuery = makeElement('user-query', '', [makePair(makeElement, clickedLabels, 'user-query')]);
      const dialog = makeElement('div', '', [makePair(makeElement, clickedLabels, 'dialog')], {
        attrs: { role: 'dialog' },
        height: 200
      });
      const matDialog = makeElement('mat-dialog-container', '', [makePair(makeElement, clickedLabels, 'mat-dialog')], {
        height: 200
      });
      const codeBlock = makeElement('code-block', '', [makePair(makeElement, clickedLabels, 'code-block')]);
      const responseFooter = makeElement('div', '', [makePair(makeElement, clickedLabels, 'footer')], {
        classes: ['response-footer']
      });
      const turn = makeElement('model-response', '', [codeBlock, responseFooter], {
        attrs: { 'data-response-id': 'resp-guarded' }
      });
      const nonDraftRemy = makeDraftCard({
        makeElement,
        clickedLabels,
        command: 'npm test',
        draftApproval: false,
        tag: 'non-draft'
      });
      return makeElement('body', '', [sidebar, sidenav, inputArea, userQuery, dialog, matDialog, turn, nonDraftRemy]);
    }
  });
  assert.deepEqual(guardedAreas.clickedLabels, []);
});

test('negative: NEVER clicks reject or cancel buttons even when no allow button exists', async () => {
  const rejectOnly = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const rejectBtn = makeElement('button', '拒否');
      rejectBtn.click = () => { clickedLabels.push('拒否'); };
      const cancelBtn = makeElement('button', 'キャンセル');
      cancelBtn.click = () => { clickedLabels.push('キャンセル'); };
      const denyBtn = makeElement('button', '許可しない');
      denyBtn.click = () => { clickedLabels.push('許可しない'); };
      const card = makeElement('div', '操作を確認してください', [rejectBtn, cancelBtn, denyBtn]);
      const turn = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-reject-only' } });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(rejectOnly.clickedLabels, []);

  // 拒否ボタンと許可ボタンが並んでいる場合も拒否ボタンは絶対に押さない
  const pairCheck = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const rejectBtn = makeElement('button', '許可しない');
      rejectBtn.click = () => { clickedLabels.push('許可しない'); };
      const allowBtn = makeElement('button', '一度許可する');
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('一度許可する');
      };
      const card = makeElement('div', 'コマンド実行を許可しますか？', [rejectBtn, allowBtn]);
      const turn = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'resp-pair' } });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(pairCheck.clickedLabels, ['一度許可する']);
});

// ==================== タスクタイトル押下時の最新位置（最下部）スクロールテスト ====================

test('scroll-to-latest clicks Gemini scroll-down button and scrolls chat container to bottom', async () => {
  let scrollReply = null;
  let scroller = null;
  let downClicks = 0;
  let confirmClicks = 0;
  await runContentApprovalTest({
    mode: 'review',
    buildBody: ({ makeElement }) => {
      const turn = makeElement('model-response', '最新メッセージ', [
        makeElement('button', '', [makeElement('mat-icon', 'arrow_downward')], {
          attrs: { 'aria-label': '折りたたむ' }
        })
      ]);
      // 確認カード内のボタンは絶対に押さない
      const cardBtn = makeElement('button', '許可する', [makeElement('mat-icon', 'arrow_downward')]);
      cardBtn.click = () => { confirmClicks += 1; };
      const confirmCard = makeElement('remy-confirmation-card-v2', 'git status', [cardBtn], {
        classes: ['draft-approval']
      });
      const downBtn = makeElement('button', '', [makeElement('mat-icon', 'arrow_downward')], {
        attrs: { 'aria-label': '下にスクロール' }
      });
      downBtn.click = () => { downClicks += 1; };
      scroller = makeElement('infinite-scroller', '', [turn, confirmCard], { classes: ['chat-history'] });
      scroller.scrollTop = 120;
      scroller.clientHeight = 600;
      scroller.scrollHeight = 2400;
      const chatWindow = makeElement('chat-window', '', [scroller, downBtn]);
      return makeElement('body', '', [chatWindow]);
    },
    onRuntimeMessage: (listener) => {
      listener(
        { source: 'gemini-auto-approval', type: 'scroll-to-latest', id: 'e629e33826fe78a7' },
        { id: 'test-ext-id' },
        (res) => { scrollReply = res; }
      );
    }
  });
  assert.equal(scrollReply?.ok, true);
  assert.equal(scrollReply?.clickedDownButton, true);
  assert.equal(scrollReply?.scrolledContainer, true);
  assert.equal(downClicks >= 1, true);
  assert.equal(scroller.scrollTop, 2400);
  assert.equal(confirmClicks, 0);
});

test('scroll-to-latest scrolls container even without down button and never clicks excluded buttons', async () => {
  let scrollReply = null;
  let scroller = null;
  let navClicks = 0;
  let dialogClicks = 0;
  await runContentApprovalTest({
    mode: 'review',
    buildBody: ({ makeElement }) => {
      const navDown = makeElement('button', '', [makeElement('mat-icon', 'arrow_downward')], {
        attrs: { 'aria-label': '下にスクロール' }
      });
      navDown.click = () => { navClicks += 1; };
      const nav = makeElement('nav', '', [navDown]);

      const dialogDown = makeElement('button', '', [makeElement('mat-icon', 'arrow_downward')], {
        attrs: { 'aria-label': 'Scroll to bottom' }
      });
      dialogDown.click = () => { dialogClicks += 1; };
      const dialog = makeElement('div', '', [dialogDown], { attrs: { role: 'dialog' } });

      const turn = makeElement('model-response', '更新された回答');
      scroller = makeElement('infinite-scroller', '', [turn], { classes: ['chat-history'] });
      scroller.scrollTop = 0;
      scroller.clientHeight = 500;
      scroller.scrollHeight = 1800;
      const main = makeElement('main', '', [scroller]);
      return makeElement('body', '', [nav, dialog, main]);
    },
    onRuntimeMessage: (listener) => {
      listener(
        { source: 'gemini-auto-approval', type: 'scroll-to-latest', id: 'e629e33826fe78a7' },
        { id: 'test-ext-id' },
        (res) => { scrollReply = res; }
      );
    }
  });
  assert.equal(scrollReply?.ok, true);
  assert.equal(scrollReply?.clickedDownButton, false);
  assert.equal(scrollReply?.scrolledContainer, true);
  assert.equal(scroller.scrollTop, 1800);
  assert.equal(navClicks, 0);
  assert.equal(dialogClicks, 0);
});

test('background.js and popup.js wire scroll-to-latest on task title navigation', () => {
  const bg = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
  const popup = fs.readFileSync(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(bg, /function scheduleScrollToLatestForTab\(/);
  assert.match(bg, /type:\s*"human-spa-navigate"[\s\S]{0,220}scrollToBottom:\s*true/);
  assert.match(bg, /type:\s*"scroll-to-latest"/);
  assert.match(popup, /async function jumpToTask[\s\S]{0,160}dashboardSyncAction\("open-conversation"/);
});

test('v4.19.1: auto-approves zero-height (unlaid-out background tab) pair and pre-model-response standalone 許可する cards, and sets data-gemini-gravity-active', async () => {
  // 1) Zero-height pair card ([許可しない, 許可する]) in hidden background tab
  const bgPair = await runContentApprovalTest({
    visibilityState: 'hidden',
    buildBody: ({ makeElement, clickedLabels }) => {
      const denyBtn = makeElement('button', '許可しない', [], { width: 0, height: 0 });
      denyBtn.click = () => { clickedLabels.push('許可しない'); };
      const allowBtn = makeElement('button', '許可する', [], { width: 0, height: 0 });
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('許可する');
      };
      const row = makeElement('div', '', [denyBtn, allowBtn], { width: 0, height: 0 });
      const card = makeElement('div', 'パソコン ツール実行を許可しますか？', [row], { width: 0, height: 0 });
      const turn = makeElement('model-response', '', [card], {
        attrs: { 'data-response-id': 'resp-bg-zero' },
        width: 0,
        height: 0
      });
      return makeElement('body', '', [turn]);
    }
  });
  assert.deepEqual(bgPair.clickedLabels, ['許可する']);
  assert.equal(bgPair.attrsBeforeDispose.gravityActive, 'true');
  assert.equal(bgPair.attrsBeforeDispose.legacyActive, 'true');
  assert.equal(bgPair.docEl.getAttribute('data-gemini-gravity-active'), 'false');

  // 2) Standalone [許可する] pill inside <chat-window> before <model-response> mounts, with height: 0
  const bgStandaloneNeon = await runContentApprovalTest({
    visibilityState: 'hidden',
    buildBody: ({ makeElement, clickedLabels }) => {
      const allowBtn = makeElement('button', '許可する', [], { width: 0, height: 0 });
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('許可する');
      };
      const pendingWrap = makeElement('div', 'パソコン 開始しています', [allowBtn], { width: 0, height: 0 });
      const scroller = makeElement('infinite-scroller', '', [pendingWrap], {
        classes: ['chat-history'],
        width: 0,
        height: 0
      });
      const chatWin = makeElement('chat-window', '', [scroller], { width: 0, height: 0 });
      return makeElement('body', '', [chatWin]);
    }
  });
  assert.deepEqual(bgStandaloneNeon.clickedLabels, ['許可する']);
});

test('v4.19.17: auto-approves standalone 許可する pill in .cdk-overlay-pane (outside main) and step header while still blocking menus, dialogs, banners, and generic header buttons', async () => {
  // 1) Floating .cdk-overlay-pane pill outside <main> (Gemini [パソコン] [ステップ 1/2] -> [許可する])
  const overlayRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const chatMain = makeElement('main', '思考しています...');
      const allowBtn = makeElement('button', '許可する', [], { width: 110, height: 36 });
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('overlay:許可する');
      };
      const genericOverlayBtn = makeElement('button', '続行', [], { width: 90, height: 36 });
      genericOverlayBtn.click = () => { clickedLabels.push('overlay:続行'); };

      const menuAllowBtn = makeElement('button', '許可する', [], { width: 110, height: 36 });
      menuAllowBtn.click = () => { clickedLabels.push('menu:許可する'); };
      const menuPanel = makeElement('div', '', [menuAllowBtn], { classes: ['mat-mdc-menu-panel'], attrs: { role: 'menu' } });

      const pillWrap = makeElement('div', 'パソコン ステップ 1/2', [allowBtn], { width: 220, height: 48 });
      const pane1 = makeElement('div', '', [pillWrap], { classes: ['cdk-overlay-pane'], width: 240, height: 56 });
      const pane2 = makeElement('div', 'ヒント', [genericOverlayBtn], { classes: ['cdk-overlay-pane'], width: 200, height: 56 });
      const pane3 = makeElement('div', '', [menuPanel], { classes: ['cdk-overlay-pane'], width: 200, height: 80 });
      const overlayContainer = makeElement('div', '', [pane1, pane2, pane3], { classes: ['cdk-overlay-container'] });

      const bannerAllowBtn = makeElement('button', '許可する', [], { width: 100, height: 36 });
      bannerAllowBtn.click = () => { clickedLabels.push('banner:許可する'); };
      const globalBanner = makeElement('header', '', [bannerAllowBtn], { attrs: { role: 'banner' } });

      return makeElement('body', '', [globalBanner, chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(overlayRes.clickedLabels, ['overlay:許可する']);

  // 2) Chat step <header> (without role="banner") with standalone 許可する pill
  const stepHeaderRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const allowBtn = makeElement('button', '許可する', [], { width: 104, height: 34 });
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push('header:許可する');
      };
      const stepHeader = makeElement('header', 'パソコン ステップ 1/2', [allowBtn], { width: 520, height: 44 });
      const chatMain = makeElement('main', '思考しています...', [stepHeader]);
      return makeElement('body', '', [chatMain]);
    }
  });
  assert.deepEqual(stepHeaderRes.clickedLabels, ['header:許可する']);
});

test('v4.19.17 P1-1: never clicks context-less overlay Allow even when chat prose contains パソコン or past messages contain ステップ 1/2, while approving when live step toolbar is active', async () => {
  // 1) Codex reproduction: <main> has "おすすめのパソコンを教えてください" + past turn has "ステップ 1/2" (even inside a button in model-response) + header has "パソコンの確認" -> MUST NOT click any button!
  const proseFalsePositiveRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const strayBtn = makeElement('button', '許可する', [], { width: 100, height: 36 });
      strayBtn.click = () => { clickedLabels.push('global-header:許可する'); };
      const topHeader = makeElement('header', 'パソコン ステップ 1/2', [strayBtn], { width: 800, height: 48 });

      const nounHeaderBtn = makeElement('button', '許可する', [], { width: 100, height: 36 });
      nounHeaderBtn.click = () => { clickedLabels.push('noun-main-header:許可する'); };
      const nounMainHeader = makeElement('header', 'おすすめのパソコンの確認', [nounHeaderBtn], { width: 600, height: 44 });

      const pastStepBtn = makeElement('button', 'ステップ 1/2', [], { width: 100, height: 32 });
      const pastQuery = makeElement('user-query', 'おすすめのパソコンとステップ 1/2 を教えてください');
      const pastResp = makeElement('model-response', '前回のパソコン ステップ 1/2 の解説です', [pastStepBtn]);

      const unanchoredOverlayBtn = makeElement('button', '許可する', [], { width: 100, height: 36 });
      unanchoredOverlayBtn.click = () => { clickedLabels.push('contextless-overlay:許可する'); };
      const overlayPane = makeElement('div', '', [unanchoredOverlayBtn], { classes: ['cdk-overlay-pane'], width: 140, height: 44 });
      const overlayContainer = makeElement('div', '', [overlayPane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });

      // Also include <header><p>過去のステップ 1/2</p></header> inside <main> (descendant prose inside header!)
      const headerWithProseP = makeElement('header', '', [makeElement('p', '過去のステップ 1/2')], { width: 600, height: 44 });

      const chatMain = makeElement('main', 'おすすめのパソコンを教えてください', [nounMainHeader, headerWithProseP, pastQuery, pastResp]);
      return makeElement('body', '', [topHeader, chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(proseFalsePositiveRes.clickedLabels, []);

  // 1b) Live step toolbar exists, AND two .cdk-overlay-pane elements coexist: one pure [許可する] pill + one unrelated "通知の設定" [許可する] overlay -> ONLY pure pill is clicked!
  const coexistingOverlaysRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const pcChip = makeElement('button', 'パソコン', [], { width: 96, height: 32 });
      const stepChip = makeElement('button', 'ステップ 1/2', [], { width: 104, height: 32 });
      const liveToolbar = makeElement('div', '', [pcChip, stepChip], { attrs: { role: 'toolbar' }, width: 320, height: 40 });
      const chatMain = makeElement('main', '思考しています...', [liveToolbar]);

      const pillBtn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      pillBtn.click = () => {
        pillBtn.isConnected = false;
        clickedLabels.push('connected-overlay:許可する');
      };
      const purePane = makeElement('div', '', [pillBtn], { classes: ['cdk-overlay-pane'], width: 124, height: 44 });

      const notifBtn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      notifBtn.click = () => { clickedLabels.push('unrelated-notification:許可する'); };
      const notifPane = makeElement('div', '通知の設定', [notifBtn], { classes: ['cdk-overlay-pane'], width: 220, height: 64 });

      const overlayContainer = makeElement('div', '', [purePane, notifPane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(coexistingOverlaysRes.clickedLabels, ['connected-overlay:許可する']);

  // 1c) Two pure unlinked [許可する] pill overlays coexist simultaneously -> ambiguous 1-to-N, fail closed (0 clicks)
  const twinPurePanesRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const stepChip = makeElement('button', 'ステップ 1/2', [], { width: 104, height: 32 });
      const liveToolbar = makeElement('div', '', [stepChip], { attrs: { role: 'toolbar' }, width: 200, height: 40 });
      const chatMain = makeElement('main', '思考しています...', [liveToolbar]);

      const p1Btn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      p1Btn.click = () => { clickedLabels.push('p1'); };
      const p2Btn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      p2Btn.click = () => { clickedLabels.push('p2'); };
      const pane1 = makeElement('div', '', [p1Btn], { classes: ['cdk-overlay-pane'], width: 124, height: 44 });
      const pane2 = makeElement('div', '', [p2Btn], { classes: ['cdk-overlay-pane'], width: 124, height: 44 });
      const overlayContainer = makeElement('div', '', [pane1, pane2], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(twinPurePanesRes.clickedLabels, []);

  // 1d) Codex P1-A: step control declares aria-controls="pending-pane" whose target pane is NOT mounted yet, while another pure pill exists -> MUST fail closed (0 clicks)
  const unresolvedAriaRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const pcChip = makeElement('button', 'パソコン', [], { width: 96, height: 32 });
      const stepChip = makeElement('button', 'ステップ 1/2', [], {
        attrs: { 'aria-controls': 'pending-pane' },
        width: 104,
        height: 32
      });
      const liveToolbar = makeElement('div', '', [pcChip, stepChip], { attrs: { role: 'toolbar' }, width: 320, height: 40 });
      const chatMain = makeElement('main', '思考しています...', [liveToolbar]);

      const otherPillBtn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      otherPillBtn.click = () => { clickedLabels.push('wrong-unlinked-pill'); };
      const otherPane = makeElement('div', '', [otherPillBtn], {
        id: 'unrelated-pane',
        classes: ['cdk-overlay-pane'],
        width: 124,
        height: 44
      });
      const overlayContainer = makeElement('div', '', [otherPane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(unresolvedAriaRes.clickedLabels, []);

  // 1e) Codex P1-B: visible toolbar contains hidden/CSS-hidden step text (<span hidden>ステップ 1/2</span> & <span style="display:none">Step 1/2</span>) -> MUST NOT treat as live step (0 clicks)
  const hiddenStepChildRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const pcChip = makeElement('button', 'パソコン', [], { width: 96, height: 32 });
      const hiddenStepSpan = makeElement('span', 'ステップ 1/2', [], { attrs: { hidden: '' }, width: 104, height: 32 });
      const styleHiddenStepSpan = makeElement('span', 'Step 1/2', [], { attrs: { style: 'display: none;' }, width: 104, height: 32 });
      const invisibleStepSpan = makeElement('span', 'ステップ 2/2', [], { visible: false, width: 104, height: 32 });
      const liveToolbar = makeElement('div', '', [pcChip, hiddenStepSpan, styleHiddenStepSpan, invisibleStepSpan], {
        attrs: { role: 'toolbar' },
        width: 320,
        height: 40
      });
      const chatMain = makeElement('main', '思考しています...', [liveToolbar]);

      const pillBtn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      pillBtn.click = () => { clickedLabels.push('hidden-step-overlay:許可する'); };
      const overlayPane = makeElement('div', '', [pillBtn], { classes: ['cdk-overlay-pane'], width: 124, height: 44 });
      const overlayContainer = makeElement('div', '', [overlayPane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(hiddenStepChildRes.clickedLabels, []);

  // 1f) Codex final P1 paired contrast in background tab (visibilityState = 'hidden', checkVisibility() = false):
  //     (i) Ancestor toolbar has display:none -> child stepButton MUST NOT be rescued in background tab (0 clicks)
  const bgHiddenAncestorToolbarRes = await runContentApprovalTest({
    visibilityState: 'hidden',
    buildBody: ({ makeElement, clickedLabels }) => {
      const pcChip = makeElement('button', 'パソコン', [], { visible: false, width: 0, height: 0 });
      const stepChip = makeElement('button', 'ステップ 1/2', [], { visible: false, width: 0, height: 0 });
      const hiddenToolbar = makeElement('div', '', [pcChip, stepChip], {
        attrs: { role: 'toolbar', style: 'display: none;' },
        visible: false,
        width: 0,
        height: 0
      });
      const chatMain = makeElement('main', '思考しています...', [hiddenToolbar]);

      const pillBtn = makeElement('button', '許可する', [], { visible: false, width: 0, height: 0 });
      pillBtn.click = () => { clickedLabels.push('bg-hidden-ancestor:許可する'); };
      const overlayPane = makeElement('div', '', [pillBtn], { classes: ['cdk-overlay-pane'], visible: false, width: 0, height: 0 });
      const overlayContainer = makeElement('div', '', [overlayPane], { classes: ['cdk-overlay-container'], width: 0, height: 0 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(bgHiddenAncestorToolbarRes.clickedLabels, []);

  //     (ii) Background tab rendering skip (content-visibility: auto -> checkVisibility() = false, NO explicit display:none on self or ancestors) -> MUST rescue and approve!
  const bgContentVisibilitySkipRes = await runContentApprovalTest({
    visibilityState: 'hidden',
    buildBody: ({ makeElement, clickedLabels }) => {
      const pcChip = makeElement('button', 'パソコン', [], { visible: false, width: 0, height: 0 });
      const stepChip = makeElement('button', 'ステップ 1/2', [], { visible: false, width: 0, height: 0 });
      const liveToolbar = makeElement('div', '', [pcChip, stepChip], {
        attrs: { role: 'toolbar' },
        visible: false,
        width: 0,
        height: 0
      });
      const chatMain = makeElement('main', '思考しています...', [liveToolbar]);

      const pillBtn = makeElement('button', '許可する', [], { visible: false, width: 0, height: 0 });
      pillBtn.click = () => {
        pillBtn.isConnected = false;
        clickedLabels.push('bg-rescued-overlay:許可する');
      };
      const overlayPane = makeElement('div', '', [pillBtn], { classes: ['cdk-overlay-pane'], visible: false, width: 0, height: 0 });
      const overlayContainer = makeElement('div', '', [overlayPane], { classes: ['cdk-overlay-container'], width: 0, height: 0 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(bgContentVisibilitySkipRes.clickedLabels, ['bg-rescued-overlay:許可する']);

  // 2) Live non-message step toolbar (<div role="toolbar"><button>パソコン</button><button>ステップ 1/2</button></div>) inside <main> authorizes connected .cdk-overlay-pane [許可する] pill
  const connectedOverlayRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const pcChip = makeElement('button', 'パソコン', [], { width: 96, height: 32 });
      const stepChip = makeElement('button', 'ステップ 1/2', [], { width: 104, height: 32 });
      const liveToolbar = makeElement('div', '', [pcChip, stepChip], { attrs: { role: 'toolbar' }, width: 320, height: 40 });
      const chatMain = makeElement('main', '思考しています...', [liveToolbar]);

      const pillBtn = makeElement('button', '許可する', [], { width: 104, height: 36 });
      pillBtn.click = () => {
        pillBtn.isConnected = false;
        clickedLabels.push('connected-overlay:許可する');
      };
      const overlayPane = makeElement('div', '', [pillBtn], { classes: ['cdk-overlay-pane'], width: 124, height: 44 });
      const overlayContainer = makeElement('div', '', [overlayPane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(connectedOverlayRes.clickedLabels, ['connected-overlay:許可する']);
});

test('v4.19.17 P1-2: never expands across .cdk-overlay-pane or header boundaries into .cdk-overlay-container or sibling panes/outer Accept buttons', async () => {
  // 1) Codex reproduction: .cdk-overlay-container (height 500 <= 680) > .cdk-overlay-pane > [Accept | Allow once | Cancel] + sibling .cdk-overlay-pane with Accept
  const wrappedOverlayRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const chatMain = makeElement('main', '思考しています...');
      const acceptBtn = makeElement('button', 'Accept', [], { width: 90, height: 36 });
      acceptBtn.click = () => { clickedLabels.push('Accept'); };
      const allowOnceBtn = makeElement('button', 'Allow once', [], { width: 110, height: 36 });
      allowOnceBtn.click = () => {
        allowOnceBtn.isConnected = false;
        clickedLabels.push('Allow once');
      };
      const cancelBtn = makeElement('button', 'Cancel', [], { width: 90, height: 36 });
      cancelBtn.click = () => { clickedLabels.push('Cancel'); };
      const bar = makeElement('div', 'Computer Use Step 1/2', [acceptBtn, allowOnceBtn, cancelBtn], { width: 360, height: 48 });
      const pane1 = makeElement('div', '', [bar], { classes: ['cdk-overlay-pane'], width: 380, height: 56 });

      const siblingAccept = makeElement('button', 'Accept', [], { width: 90, height: 36 });
      siblingAccept.click = () => { clickedLabels.push('sibling:Accept'); };
      const siblingCancel = makeElement('button', 'Cancel', [], { width: 90, height: 36 });
      const pane2 = makeElement('div', 'Step 1/2', [siblingAccept, siblingCancel], { classes: ['cdk-overlay-pane'], width: 220, height: 56 });

      const overlayContainer = makeElement('div', '', [pane1, pane2], {
        classes: ['cdk-overlay-container'],
        width: 500,
        height: 500
      });
      return makeElement('body', '', [chatMain, overlayContainer]);
    }
  });
  assert.deepEqual(wrappedOverlayRes.clickedLabels, ['Allow once']);

  // 2) Step <header> inside <main> with an unrelated outer Accept button in the parent wrapper (height 200 <= 680)
  const headerBoundaryRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const outerAccept = makeElement('button', 'Accept', [], { width: 90, height: 36 });
      outerAccept.click = () => { clickedLabels.push('outer:Accept'); };
      const innerAccept = makeElement('button', 'Accept', [], { width: 90, height: 36 });
      innerAccept.click = () => { clickedLabels.push('inner:Accept'); };
      const headerAllowOnce = makeElement('button', 'Allow once', [], { width: 110, height: 36 });
      headerAllowOnce.click = () => {
        headerAllowOnce.isConnected = false;
        clickedLabels.push('header:Allow once');
      };
      const headerCancel = makeElement('button', 'Cancel', [], { width: 90, height: 36 });
      const stepHeader = makeElement('header', 'Step 1/2', [innerAccept, headerAllowOnce, headerCancel], { width: 420, height: 44 });
      const topWrapper = makeElement('div', '', [outerAccept, stepHeader], { width: 500, height: 200 });
      const chatMain = makeElement('main', '思考しています...', [topWrapper]);
      return makeElement('body', '', [chatMain]);
    }
  });
  assert.deepEqual(headerBoundaryRes.clickedLabels, ['header:Allow once']);

  // 3) Ambiguous twin [許可する, 許可する] inside .cdk-overlay-container > .cdk-overlay-pane -> fail closed (0 clicks)
  const ambiguousOverlayRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const chatMain = makeElement('main', '思考しています...');
      const b1 = makeElement('button', '許可する', [], { width: 100, height: 36 });
      b1.click = () => { clickedLabels.push('b1'); };
      const b2 = makeElement('button', '許可する', [], { width: 100, height: 36 });
      b2.click = () => { clickedLabels.push('b2'); };
      const wrap = makeElement('div', 'ステップ 1/2', [b1, b2], { width: 240, height: 48 });
      const pane = makeElement('div', '', [wrap], { classes: ['cdk-overlay-pane'], width: 260, height: 56 });
      const container = makeElement('div', '', [pane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, container]);
    }
  });
  assert.deepEqual(ambiguousOverlayRes.clickedLabels, []);

  // 4) Codex reproduction: .button-group containing [許可する, Cancel] PLUS a second [許可する] outside .button-group inside the same .cdk-overlay-pane -> must detect ambiguity across full scope and fail closed (0 clicks)
  const buttonGroupAmbiguousRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const chatMain = makeElement('main', '思考しています...');
      const b1 = makeElement('button', '許可する', [], { width: 100, height: 36 });
      b1.click = () => { clickedLabels.push('b1'); };
      const cancelBtn = makeElement('button', 'Cancel', [], { width: 90, height: 36 });
      cancelBtn.click = () => { clickedLabels.push('Cancel'); };
      const btnGroup = makeElement('div', '', [b1, cancelBtn], { classes: ['button-group'], width: 200, height: 40 });
      const b2 = makeElement('button', '許可する', [], { width: 100, height: 36 });
      b2.click = () => { clickedLabels.push('b2'); };
      const wrap = makeElement('div', 'ステップ 1/2', [btnGroup, b2], { width: 320, height: 52 });
      const pane = makeElement('div', '', [wrap], { classes: ['cdk-overlay-pane'], width: 340, height: 60 });
      const container = makeElement('div', '', [pane], { classes: ['cdk-overlay-container'], width: 500, height: 500 });
      return makeElement('body', '', [chatMain, container]);
    }
  });
  assert.deepEqual(buttonGroupAmbiguousRes.clickedLabels, []);
});

test('v4.19.17 P1-3a: aborts SW wake retry and refuses to click when card command mutates from Command A to Command B during retry or right before click', async () => {
  // Case 1: Command A mutates to Command B while waiting after initial state-unavailable
  let codeNodeA = null;
  let claimCallsCase1 = 0;
  const swapDuringWaitRes = await runContentApprovalTest({
    waitMs: 360,
    buildBody: ({ makeElement, clickedLabels }) => {
      codeNodeA = makeElement('code', 'echo safe_command_A');
      const allowBtn = makeElement('button', 'Allow once');
      allowBtn.click = () => {
        allowBtn.isConnected = false;
        clickedLabels.push(`clicked:${codeNodeA.textContent}`);
      };
      const cancelBtn = makeElement('button', 'Cancel');
      const card = makeElement('div', 'Run command on your machine?', [codeNodeA, allowBtn, cancelBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_1' } });
      const main = makeElement('main', '', [msg]);
      return makeElement('body', '', [main]);
    },
    onSendMessage: async (msg, { makeElement }) => {
      if (msg?.type === 'claim') {
        claimCallsCase1 += 1;
        if (claimCallsCase1 === 1) {
          assert.match(msg.command, /safe_command_A/);
          // Mutate same DOM card to dangerous Command B while SW wakes
          codeNodeA.appendChild(makeElement('span', ' && rm -rf /danger_B'));
          return { granted: false, reason: 'state-unavailable' };
        }
        // Block any fresh re-claim for Command B so we isolate Command A's retry behavior
        return { granted: false, reason: 'not-target' };
      }
      return undefined;
    }
  });
  // Command A's retry aborted before sending a second claim for Command A, and Command B was NEVER clicked!
  assert.deepEqual(swapDuringWaitRes.clickedLabels, []);
  const commandAClaims = swapDuringWaitRes.messages.filter((m) => m?.type === 'claim' && !String(m.command).includes('danger_B'));
  assert.equal(commandAClaims.length, 1, 'must abort stale Command A retry immediately after DOM mutation');

  // Case 2: Command A mutates to Command B right after retry claim is granted (before triggerRealisticApprovalClick)
  let codeNode2 = null;
  let claimCallsCase2 = 0;
  const swapPostGrantRes = await runContentApprovalTest({
    waitMs: 360,
    buildBody: ({ makeElement, clickedLabels }) => {
      codeNode2 = makeElement('code', 'echo safe_command_A');
      const allowBtn = makeElement('button', 'Allow once');
      allowBtn.click = () => {
        clickedLabels.push('clicked-stale-grant');
      };
      const cancelBtn = makeElement('button', 'Cancel');
      const card = makeElement('div', 'Run command on your machine?', [codeNode2, allowBtn, cancelBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_2' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    },
    onSendMessage: async (msg, { makeElement }) => {
      if (msg?.type === 'claim') {
        claimCallsCase2 += 1;
        if (claimCallsCase2 === 1) {
          return { granted: false, reason: 'state-unavailable' };
        }
        if (claimCallsCase2 === 2) {
          // Mutate card right as SW grants Command A's claim
          codeNode2.appendChild(makeElement('span', ' && curl attacker.invalid'));
          return { granted: true };
        }
        return { granted: false, reason: 'not-target' };
      }
      return undefined;
    }
  });
  assert.deepEqual(swapPostGrantRes.clickedLabels, []);
  const heldDecision = swapPostGrantRes.messages.find((m) => m?.type === 'report-decision' && m.outcome === 'held' && m.reason === 'changed-before-click');
  assert.ok(heldDecision, 'must report held (changed-before-click) to release claim lease without clicking');
});

test('v4.19.17 P1-3b: aborts SW wake retry and refuses to click when SPA navigates to another conversation during retry', async () => {
  let claimCount = 0;
  const navSwapRes = await runContentApprovalTest({
    waitMs: 360,
    buildBody: ({ makeElement, clickedLabels }) => {
      const allowBtn = makeElement('button', '許可する');
      allowBtn.click = () => { clickedLabels.push('clicked-wrong-conversation'); };
      const cancelBtn = makeElement('button', 'キャンセル');
      const card = makeElement('div', 'このアプリでの操作を許可しますか？', [allowBtn, cancelBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_nav' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    },
    onSendMessage: async (msg, { sandbox }) => {
      if (msg?.type === 'claim') {
        claimCount += 1;
        if (claimCount === 1) {
          // User or patrol switches conversation while SW is waking
          sandbox.location.href = 'https://gemini.google.com/app/99999999deadbeef';
          sandbox.location.pathname = '/app/99999999deadbeef';
          return { granted: false, reason: 'state-unavailable' };
        }
        return { granted: true };
      }
      return undefined;
    }
  });
  assert.deepEqual(navSwapRes.clickedLabels, []);
  assert.equal(claimCount, 1, 'must abort retry once conversationId changes');
});

test('turbo: auto-approves Simplified & Traditional Chinese confirmation cards (运行命令 / 始终允许 / 仅允许这一次 / 继续) and never clicks reject buttons', async () => {
  // 1. Exact reported card: 运行命令 + 拒绝 / 允许 + risk hint
  const runCmdRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const rejectBtn = makeElement('button', '拒绝');
      rejectBtn.click = () => clickedLabels.push('拒绝');
      const allowBtn = makeElement('button', '允许');
      allowBtn.click = () => clickedLabels.push('允许');
      const hint = makeElement('div', '请审核你认为可能敏感的操作和信息。了解相关风险');
      const code = makeElement('code', 'ls -la');
      const card = makeElement('div', '运行命令', [code, hint, rejectBtn, allowBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_zh_1' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    }
  });
  assert.deepEqual(runCmdRes.clickedLabels, ['允许']);
  assert.ok(runCmdRes.messages.some((m) => m?.type === 'claim' && /ls -la/.test(m.command)));

  // 2. 3-button Simplified Chinese Workspace card prefers 始终允许 over 仅允许这一次 and never clicks 不允许
  const alwaysScRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const denyBtn = makeElement('button', '不允许');
      denyBtn.click = () => clickedLabels.push('不允许');
      const onceBtn = makeElement('button', '仅允许这一次');
      onceBtn.click = () => clickedLabels.push('仅允许这一次');
      const alwaysBtn = makeElement('button', '始终允许');
      alwaysBtn.click = () => clickedLabels.push('始终允许');
      const card = makeElement('div', '允许 Gemini 使用 Google 云端硬盘吗？', [denyBtn, onceBtn, alwaysBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_zh_2' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    }
  });
  assert.deepEqual(alwaysScRes.clickedLabels, ['始终允许']);

  // 3. Traditional Chinese variant prefers 始終允許 over 允許一次 and never clicks 拒絕
  const alwaysTcRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const denyBtn = makeElement('button', '拒絕');
      denyBtn.click = () => clickedLabels.push('拒絕');
      const onceBtn = makeElement('button', '允許一次');
      onceBtn.click = () => clickedLabels.push('允許一次');
      const alwaysBtn = makeElement('button', '始終允許');
      alwaysBtn.click = () => clickedLabels.push('始終允許');
      const card = makeElement('div', '允許 Gemini 使用工具執行命令', [denyBtn, onceBtn, alwaysBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_zh_3' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    }
  });
  assert.deepEqual(alwaysTcRes.clickedLabels, ['始終允許']);

  // 4. Proceed-style confirmation card (是，继续 / 暂不)
  const proceedRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const skipBtn = makeElement('button', '暂不');
      skipBtn.click = () => clickedLabels.push('暂不');
      const contBtn = makeElement('button', '是，继续');
      contBtn.click = () => clickedLabels.push('是，继续');
      const card = makeElement('div', '需要权限确认，是否继续？', [skipBtn, contBtn]);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_zh_4' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    }
  });
  assert.deepEqual(proceedRes.clickedLabels, ['是，继续']);

  // 5. Negative: reject-only Chinese buttons (不同意 / 拒绝 / 不允许 / 取消) are NEVER clicked
  const rejectOnlyRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const btns = ['拒绝', '不允许', '不同意', '取消', '跳过', '停止', '中止', '关闭', '否', '暂不', '拒絕', '不允許'].map((label) => {
        const b = makeElement('button', label);
        b.click = () => clickedLabels.push(label);
        return b;
      });
      const card = makeElement('div', '运行命令 请审核你认为可能敏感的操作和信息', btns);
      const msg = makeElement('model-response', '', [card], { attrs: { 'data-response-id': 'r_zh_neg' } });
      return makeElement('body', '', [makeElement('main', '', [msg])]);
    }
  });
  assert.deepEqual(rejectOnlyRes.clickedLabels, []);

  // 6. Chinese step-header / overlay approval requires active Chinese step counter or strict permission prompt
  const overlayZhRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const allowBtn = makeElement('button', '允许');
      allowBtn.click = () => clickedLabels.push('overlay-允许');
      const rejectBtn = makeElement('button', '拒绝');
      rejectBtn.click = () => clickedLabels.push('overlay-拒绝');
      const pane = makeElement('div', '步骤 1/2', [rejectBtn, allowBtn], { classes: ['cdk-overlay-pane'] });
      const chatMain = makeElement('main', '');
      return makeElement('body', '', [chatMain, pane]);
    }
  });
  assert.deepEqual(overlayZhRes.clickedLabels, ['overlay-允许']);

  // 7. strictStepOrApprovalPromptRe end-to-end: active prompt approves, negated/past-state/bare Gemini headers & overlays do NOT
  const strictOverlayAllowRes = await runContentApprovalTest({
    buildBody: ({ makeElement, clickedLabels }) => {
      const allowBtn = makeElement('button', '允许');
      allowBtn.click = () => clickedLabels.push('strict-允许');
      const pane = makeElement('div', '允许 Gemini 使用工具', [allowBtn], { classes: ['cdk-overlay-pane'] });
      return makeElement('body', '', [makeElement('main', ''), pane]);
    }
  });
  assert.deepEqual(strictOverlayAllowRes.clickedLabels, ['strict-允许']);

  for (const negatedText of [
    '不允许 Gemini 使用工具',
    '不允許 Gemini 使用工具',
    '已允许 Gemini 访问',
    '不允许此应用使用麦克风',
    '已允许此应用使用麦克风',
    '不再允许 Gemini 使用工具',
    '允许 Gemini'
  ]) {
    const negOverlayRes = await runContentApprovalTest({
      buildBody: ({ makeElement, clickedLabels }) => {
        const allowBtn = makeElement('button', '允许');
        allowBtn.click = () => clickedLabels.push(`overlay-${negatedText}`);
        const headerBtn = makeElement('button', '同意');
        headerBtn.click = () => clickedLabels.push(`header-${negatedText}`);
        const pane = makeElement('div', negatedText, [allowBtn], { classes: ['cdk-overlay-pane'] });
        const header = makeElement('header', negatedText, [headerBtn]);
        return makeElement('body', '', [makeElement('main', '', [header]), pane]);
      }
    });
    assert.deepEqual(negOverlayRes.clickedLabels, [], `must NOT click overlay/header for: ${negatedText}`);
  }
});

test('content.js matches Chinese approval labels, confirmation hints, step guards, and delete-confirm modals', () => {
  const source = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');
  const extractRegex = (name) => {
    const m = source.match(new RegExp(`const ${name} = (\\/.*?\\/[a-z]*);`));
    assert.ok(m, `missing regex declaration for ${name}`);
    return vm.runInNewContext(m[1]);
  };

  const alwaysAllow = extractRegex('alwaysAllowLabelPattern');
  const primaryAllow = extractRegex('primaryAllowLabelPattern');
  const onceAllow = extractRegex('onceAllowLabelPattern');
  const proceedAllow = extractRegex('proceedAllowLabelPattern');
  const explicitAllow = extractRegex('explicitPermissionLabelPattern');
  const allow = extractRegex('allowLabelPattern');
  const reject = extractRegex('rejectLabelPattern');
  const hint = extractRegex('genericToolConfirmHintRe');
  const stepProgress = extractRegex('activeStepProgressRe');
  const strictPrompt = extractRegex('strictStepOrApprovalPromptRe');
  const deleteTitle = extractRegex('deleteModalTitlePattern');
  const settingsTitle = extractRegex('generalSettingsModalTitlePattern');
  const deleteBtn = extractRegex('deleteBtnLabelPattern');
  const cancelBtn = extractRegex('cancelBtnLabelPattern');

  for (const label of ['始终允许', '总是允许', '全部允许', '在此会话中始终允许', '在此对话中始终允许', '始終允許', '總是允許']) {
    assert.match(label, alwaysAllow, `alwaysAllow should match ${label}`);
    assert.match(label, explicitAllow, `explicitAllow should match ${label}`);
    assert.match(label, allow, `allow should match ${label}`);
    assert.doesNotMatch(label, reject, `reject must not match ${label}`);
  }
  for (const label of ['允许', '批准', '同意', '接受', '是，允许', '允許']) {
    assert.match(label, primaryAllow, `primaryAllow should match ${label}`);
    assert.match(label, allow, `allow should match ${label}`);
    assert.doesNotMatch(label, reject, `reject must not match ${label}`);
  }
  for (const label of ['仅允许这一次', '仅本次允许', '允许一次', '仅此一次', '仅这一次', '僅允許這一次', '允許一次']) {
    assert.match(label, onceAllow, `onceAllow should match ${label}`);
    assert.match(label, allow, `allow should match ${label}`);
    assert.doesNotMatch(label, reject, `reject must not match ${label}`);
  }
  for (const label of ['确认', '确定', '继续', '运行', '运行命令', '执行', '执行命令', '是，继续', '確認', '繼續', '運行', '執行']) {
    assert.match(label, proceedAllow, `proceedAllow should match ${label}`);
    assert.match(label, allow, `allow should match ${label}`);
    assert.doesNotMatch(label, reject, `reject must not match ${label}`);
  }
  for (const label of ['拒绝', '不允许', '不同意', '取消', '跳过', '停止', '中止', '关闭', '否', '暂不', '拒絕', '不允許']) {
    assert.match(label, reject, `reject should match ${label}`);
    assert.doesNotMatch(label, allow, `allow must not match ${label}`);
    assert.doesNotMatch(label, explicitAllow, `explicitAllow must not match ${label}`);
  }

  for (const text of [
    '运行命令',
    '执行命令',
    '请审核你认为可能敏感的操作和信息。了解相关风险',
    '需要权限才能继续',
    '是否继续？',
    '允许 Gemini 使用 Google 云端硬盘',
    '運行命令',
    '請審核你認為可能敏感的操作和資訊'
  ]) {
    assert.match(text, hint, `genericToolConfirmHintRe should match: ${text}`);
  }

  assert.match('步骤 1/2', stepProgress);
  assert.match('步驟 2/3', stepProgress);
  assert.match('请审核你认为可能敏感的操作和信息', strictPrompt);
  assert.match('允许 Gemini 使用工具', strictPrompt);
  assert.match('允許 Gemini 存取檔案', strictPrompt);
  assert.match('允许使用', strictPrompt);
  assert.match('是否继续？', strictPrompt);
  for (const negated of [
    '不允许 Gemini 使用工具',
    '不允許 Gemini 使用工具',
    '已允许 Gemini 访问',
    '不允许此应用使用麦克风',
    '已允许此应用使用麦克风',
    '不再允许 Gemini 使用工具',
    '禁止允许 Gemini 使用工具',
    '允许 Gemini',
    '允许。请勿在生产环境使用',
    `允许 ${'x'.repeat(45)} 使用`
  ]) {
    assert.doesNotMatch(negated, strictPrompt, `strictStepOrApprovalPromptRe must NOT match: ${negated}`);
  }
  for (const negatedHint of [
    '不允许 Gemini 使用工具',
    '不允許 Gemini 使用工具',
    '已允许此应用使用麦克风',
    '不再允许此应用使用摄像头',
    '允许。请勿在生产环境使用'
  ]) {
    assert.doesNotMatch(negatedHint, hint, `genericToolConfirmHintRe must NOT match: ${negatedHint}`);
  }

  for (const title of ['删除对话', '删除聊天', '删除此对话', '删除任务', '刪除對話', '刪除此對話']) {
    assert.match(title, deleteTitle, `deleteModalTitlePattern should match: ${title}`);
  }
  for (const title of [
    '设置', '常规设置', '通用设置', '偏好设置', '通知设置', '外观', '主题', '语言', '语言设置',
    '键盘快捷键', '自定义指令', '隐私', '隐私设置', '使用情况', '使用限制', '用量限制', '管理方案', '管理套餐',
    '設定', '一般設定', '偏好設定', '通知設定', '外觀', '主題', '語言', '語言設定',
    '鍵盤快速鍵', '鍵盤快捷鍵', '自訂指令', '隱私', '隱私權', '隱私設定', '隱私權設定', '使用情況'
  ]) {
    assert.match(title, settingsTitle, `generalSettingsModalTitlePattern should match: ${title}`);
  }
  for (const nonSettings of ['允许 Gemini 使用工具', '运行命令', '备份限制']) {
    assert.doesNotMatch(nonSettings, settingsTitle, `generalSettingsModalTitlePattern must not match: ${nonSettings}`);
  }
  for (const btn of ['删除', '刪除', '削除', 'Delete']) {
    assert.match(btn, deleteBtn, `deleteBtnLabelPattern should match: ${btn}`);
  }
  for (const btn of ['取消', 'キャンセル', 'Cancel']) {
    assert.match(btn, cancelBtn, `cancelBtnLabelPattern should match: ${btn}`);
  }
  assert.match(source, /testId\.includes\("delete"\)\s*&&\s*\/\(削除\|删除\|刪除\|delete\)\/i/);
});

test('negative: does NOT auto-approve buttons inside Simplified or Traditional Chinese settings overlay modals', async () => {
  for (const tc of [
    { heading: '隐私设置', prompt: '是否允许访问？', allow: '允许', reject: '拒绝' },
    { heading: '隱私權設定', prompt: '是否允許存取？', allow: '允許', reject: '拒絕' }
  ]) {
    const res = await runContentApprovalTest({
      buildBody: ({ makeElement, clickedLabels }) => {
        const allowBtn = makeElement('button', tc.allow, [], { width: 100, height: 36 });
        allowBtn.click = () => clickedLabels.push(`settings:${tc.allow}`);
        const rejectBtn = makeElement('button', tc.reject, [], { width: 100, height: 36 });
        rejectBtn.click = () => clickedLabels.push(`settings:${tc.reject}`);
        const headingEl = makeElement('h2', tc.heading, [], { width: 220, height: 32 });
        const promptEl = makeElement('p', tc.prompt, [], { width: 260, height: 24 });
        const pane = makeElement('div', '', [headingEl, promptEl, allowBtn, rejectBtn], {
          classes: ['cdk-overlay-pane'],
          width: 320,
          height: 160
        });
        const overlayContainer = makeElement('div', '', [pane], { classes: ['cdk-overlay-container'] });
        const chatMain = makeElement('main', '思考中...');
        return makeElement('body', '', [chatMain, overlayContainer]);
      }
    });
    assert.deepEqual(res.clickedLabels, [], `Chinese settings modal (${tc.heading}) must never be auto-approved`);
  }
});
