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
  onRuntimeMessage = null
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
      getElementById: () => null,
      querySelector: (sel) => body.querySelector(sel),
      querySelectorAll: (sel) => body.querySelectorAll(sel),
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    chrome: {
      runtime: {
        id: 'test-ext-id',
        getManifest: () => ({ version: '4.19.5' }),
        getURL: (p) => `chrome-extension://test-ext-id/${p}`,
        onMessage: {
          addListener: (fn) => { onMessageListener = fn; }
        },
        sendMessage: async (msg) => {
          messages.push(msg);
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
    }, 140);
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
