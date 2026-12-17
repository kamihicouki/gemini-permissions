(() => {
  if (window !== window.top) return;
  if (location.origin !== 'https://antigravity.google.com') return;

  const BAR_HEIGHT = 28;
  let installed = false;
  let autoCollapsed = false;

  function isVisible(el) {
    if (!(el instanceof HTMLElement)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }

  function controlText(el) {
    return (
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      el.textContent ||
      ''
    ).trim().replace(/\s+/g, ' ');
  }

  function findSidebarToggleButton() {
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      if (btn.closest('#gravity-return-bar')) continue;
      const text = controlText(btn).toLowerCase();
      if (text.includes('toggle sidebar') || text.includes('hide sidebar') || text.includes('サイドバー')) {
        return btn;
      }
      const rect = btn.getBoundingClientRect();
      if (rect.top < 56 + BAR_HEIGHT && rect.left >= 70 && rect.left <= 240 && rect.width <= 36 && rect.height <= 36) {
        const hasSidebarSvg = Boolean(btn.querySelector('svg rect, svg path'));
        if (hasSidebarSvg) return btn;
      }
    }
    return null;
  }

  function isSidebarCurrentlyOpen() {
    const candidates = document.querySelectorAll('aside, nav, [class*="sidebar"], [data-sidebar], div');
    for (const el of candidates) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.id === 'gravity-return-bar' || el.closest('#gravity-return-bar')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.left > 24 || rect.width < 150 || rect.width > 360 || rect.height < 260) continue;
      const text = (el.textContent || '').slice(0, 400);
      if (
        (text.includes('New Conversation') || text.includes('Automations') || text.includes('Remote Control')) &&
        (text.includes('Projects') || text.includes('Settings') || text.includes('Conversations'))
      ) {
        return true;
      }
    }
    return false;
  }

  function tryAutoCollapseSidebar() {
    if (autoCollapsed) return;
    if (window.innerWidth > 760) return;
    if (!isSidebarCurrentlyOpen()) return;
    const toggleBtn = findSidebarToggleButton();
    if (!toggleBtn) return;
    autoCollapsed = true;
    toggleBtn.click();
  }

  function offsetFixedTopBars() {
    if (!document.body) return;
    const candidates = document.querySelectorAll('header, nav, [role="banner"], body > div');
    for (const el of candidates) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.id === 'gravity-return-bar' || el.closest('#gravity-return-bar')) continue;
      if (el.dataset.gravityTopOffsetApplied === 'true') continue;
      const style = getComputedStyle(el);
      if (style.position === 'fixed') {
        const topVal = parseFloat(style.top);
        if (Number.isFinite(topVal) && topVal >= 0 && topVal < BAR_HEIGHT) {
          el.style.top = `${topVal + BAR_HEIGHT}px`;
          el.dataset.gravityTopOffsetApplied = 'true';
        }
      }
    }
  }

  function createSvg(viewBox, paths, strokeMode = false) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('aria-hidden', 'true');
    if (strokeMode) {
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
    } else {
      svg.setAttribute('fill', 'currentColor');
    }
    for (const [tag, attrs] of paths) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.append(node);
    }
    return svg;
  }

  function ensureReturnBar() {
    if (!document.body) return;
    let bar = document.getElementById('gravity-return-bar');
    if (bar && bar.isConnected) return;

    bar = document.createElement('nav');
    bar.id = 'gravity-return-bar';
    bar.className = 'gravity-return-bar gravity-surface-bar';
    bar.setAttribute('aria-label', 'サーフェス切替');

    const seg = document.createElement('div');
    seg.className = 'gravity-surface-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', '表示サーフェス');

    const geminiBtn = document.createElement('button');
    geminiBtn.type = 'button';
    geminiBtn.id = 'surface-switch-to-gemini';
    geminiBtn.className = 'gravity-return-btn gravity-surface-pill';
    geminiBtn.setAttribute('aria-label', 'Gemini Gravity 管理パネルへ戻る (⌥⇧G)');
    geminiBtn.title = 'Gemini 画面へ戻る (⌥⇧G)';
    geminiBtn.append(
      createSvg('0 0 24 24', [
        ['path', { d: 'M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z' }]
      ], false),
      Object.assign(document.createElement('span'), { textContent: 'Gemini' })
    );

    geminiBtn.addEventListener('click', async (event) => {
      if (!event.isTrusted) return;
      geminiBtn.disabled = true;
      try {
        await chrome.runtime.sendMessage({
          type: 'agy-context',
          action: 'switch-to-gravity',
          targetTab: 'watch'
        });
      } catch {
        geminiBtn.disabled = false;
      }
    });

    const agyBtn = document.createElement('button');
    agyBtn.type = 'button';
    agyBtn.id = 'surface-switch-to-agy';
    agyBtn.className = 'gravity-surface-pill is-active';
    agyBtn.setAttribute('aria-current', 'page');
    agyBtn.append(
      createSvg('0 0 24 24', [
        ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '3' }],
        ['line', { x1: '14', y1: '3', x2: '14', y2: '21' }],
        ['polyline', { points: '7.5 9 10.5 12 7.5 15' }]
      ], true),
      Object.assign(document.createElement('span'), { textContent: 'Antigravity' })
    );

    const kbd = document.createElement('span');
    kbd.className = 'gravity-surface-kbd';
    kbd.title = 'ショートカット ⌥⇧G で往復切替';
    kbd.textContent = '⌥⇧G';

    seg.append(geminiBtn, agyBtn);
    bar.append(seg, kbd);
    document.body.prepend(bar);
    offsetFixedTopBars();
  }

  function activateSidePanelMode() {
    if (installed) return;
    installed = true;
    document.documentElement.dataset.gravitySidepanel = 'true';
    ensureReturnBar();
    tryAutoCollapseSidebar();

    let attempts = 0;
    const timer = setInterval(() => {
      ensureReturnBar();
      offsetFixedTopBars();
      tryAutoCollapseSidebar();
      attempts += 1;
      if (attempts >= 20) clearInterval(timer);
    }, 350);

    const observer = new MutationObserver(() => {
      ensureReturnBar();
      offsetFixedTopBars();
      if (!autoCollapsed) tryAutoCollapseSidebar();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  async function checkAndActivate(retry = 0) {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'agy-context', action: 'is-sidepanel' });
      if (res?.ok && res.sidePanel) {
        activateSidePanelMode();
        return;
      }
    } catch {
      // Service worker may still be waking up
    }
    if (retry < 2) {
      setTimeout(() => { void checkAndActivate(retry + 1); }, 450);
    }
  }

  void checkAndActivate(0);
})();
