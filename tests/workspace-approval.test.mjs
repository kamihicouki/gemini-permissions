import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

function makeElement(tagName, textContent = '', children = []) {
  const el = {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    classList: { contains: () => false },
    attributes: new Map(),
    children: [],
    parentElement: null,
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
      return sel.split(',').some((s) => s.trim().toUpperCase() === this.tagName);
    },
    closest() {
      return null;
    },
    contains(other) {
      if (other === this) return true;
      return this.children.some((c) => c.contains(other));
    },
    checkVisibility() {
      return true;
    },
    getBoundingClientRect() {
      return { width: 420, height: 140 };
    },
    querySelectorAll(sel) {
      const want = sel.split(',').map((s) => s.trim().toUpperCase());
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (want.some((w) => w === child.tagName || (w.endsWith(' BUTTON') && child.tagName === 'BUTTON'))) {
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
      const clone = makeElement(tagName, textContent, clonedChildren);
      clone.remove = () => {
        if (clone.parentElement) {
          clone.parentElement.children = clone.parentElement.children.filter((c) => c !== clone);
        }
      };
      return clone;
    },
    dispatchEvent() {},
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

function runContentApprovalTest({ buttons, bodyText }) {
  const clickedLabels = [];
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
  const body = makeElement('body', '', [card]);
  const docEl = makeElement('html', '', [body]);

  const messages = [];
  const code = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');

  let onMessageListener = null;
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
      href: 'https://gemini.google.com/app/e629e33826fe78a7',
      pathname: '/app/e629e33826fe78a7'
    },
    window: null,
    document: {
      documentElement: docEl,
      body,
      visibilityState: 'visible',
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: (sel) => body.querySelectorAll(sel),
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    chrome: {
      runtime: {
        id: 'test-ext-id',
        getManifest: () => ({ version: '4.1.1' }),
        onMessage: {
          addListener: (fn) => { onMessageListener = fn; }
        },
        sendMessage: async (msg) => {
          messages.push(msg);
          if (msg?.type === 'get-state' || msg?.type === 'get-auto-approval-config') {
            return {
              masterPaused: false,
              targets: [{ id: 'e629e33826fe78a7', mode: 'turbo', watching: true }]
            };
          }
          if (msg?.type === 'claim') {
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
        config: {
          masterPaused: false,
          targets: [{ id: 'e629e33826fe78a7', mode: 'turbo', watching: true }]
        }
      },
      { id: 'test-ext-id' },
      () => {}
    );
  }

  return new Promise((resolve) => {
    setTimeout(() => {
      try {
        sandbox.__geminiCommandApproval?.dispose?.();
      } catch {}
      resolve({ clickedLabels, messages });
    }, 120);
  });
}

test('auto-approves Japanese Gemini Workspace permission card with 常に許可', async () => {
  const { clickedLabels } = await runContentApprovalTest({
    buttons: ['許可しない', '今回のみ許可', '常に許可'],
    bodyText: 'Gemini Workspace Gemini に read file の使用を許可しますか？ Geminiにこのアプリでの操作を許可し、次回以降は確認しないようにします。詳細を確認します'
  });
  assert.deepEqual(clickedLabels, ['常に許可']);
});

test('auto-approves English Workspace permission card with Always allow', async () => {
  const { clickedLabels } = await runContentApprovalTest({
    buttons: ["Don't allow", 'Allow once', 'Always allow'],
    bodyText: 'Gemini Workspace Allow Gemini to use read file? Allow Gemini to perform actions in this app.'
  });
  assert.deepEqual(clickedLabels, ['Always allow']);
});

test('auto-approves single-option 今回のみ許可 card', async () => {
  const { clickedLabels } = await runContentApprovalTest({
    buttons: ['許可しない', '今回のみ許可'],
    bodyText: 'Gemini Workspace Gemini に read file の使用を許可しますか？'
  });
  assert.deepEqual(clickedLabels, ['今回のみ許可']);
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
