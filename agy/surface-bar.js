(() => {
  if (window !== window.top) return;
  if (location.origin !== 'https://antigravity.google.com') return;

  const STORAGE_KEY = 'gravity_surface_dock_pos_v1';
  const DEFAULT_POS = { side: 'right', topPct: 58 };
  const TAB_HALF_H = 23;
  const TOP_MIN_PX = 58;
  const BOTTOM_MIN_PX = 46;
  const DRAG_THRESHOLD_PX = 5;

  let installed = false;
  let autoCollapsed = false;
  let storageSyncBound = false;
  let resizeBound = false;
  let currentPos = { ...DEFAULT_POS };
  let isDragging = false;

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
      if (btn.id === 'gravity-edge-dock' || btn.closest('#gravity-edge-dock')) continue;
      const text = controlText(btn).toLowerCase();
      if (text.includes('toggle sidebar') || text.includes('hide sidebar') || text.includes('サイドバー')) {
        return btn;
      }
      const rect = btn.getBoundingClientRect();
      if (rect.top < 56 && rect.left >= 70 && rect.left <= 240 && rect.width <= 36 && rect.height <= 36) {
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
      if (el.id === 'gravity-edge-dock' || el.id === 'gravity-edge-drop-guide' || el.closest('#gravity-edge-dock')) continue;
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

  function clampTopPct(pct) {
    const vh = Math.max(window.innerHeight || 0, 1);
    const minCenter = TOP_MIN_PX + TAB_HALF_H;
    const maxCenter = vh - BOTTOM_MIN_PX - TAB_HALF_H;
    const rawY = (Number.isFinite(pct) ? pct : DEFAULT_POS.topPct) / 100 * vh;
    const clampedY = minCenter <= maxCenter
      ? Math.max(minCenter, Math.min(maxCenter, rawY))
      : vh / 2;
    return Math.round((clampedY / vh) * 1000) / 10;
  }

  function sanitizePos(raw) {
    const side = raw?.side === 'left' ? 'left' : 'right';
    const topPct = clampTopPct(Number(raw?.topPct));
    return { side, topPct };
  }

  function applyPos(pos) {
    currentPos = sanitizePos(pos);
    const dockBtn = document.getElementById('gravity-edge-dock');
    const guideEl = document.getElementById('gravity-edge-drop-guide');
    if (dockBtn) {
      dockBtn.dataset.side = currentPos.side;
      dockBtn.style.top = `${currentPos.topPct}%`;
    }
    if (guideEl) {
      guideEl.dataset.side = currentPos.side;
      guideEl.style.top = `${currentPos.topPct}%`;
    }
  }

  function persistPos(pos) {
    try {
      chrome.storage?.local?.set?.({ [STORAGE_KEY]: pos });
    } catch {
      // ignore storage errors
    }
  }

  function loadStoredPos() {
    try {
      chrome.storage?.local?.get?.(STORAGE_KEY, (data) => {
        if (chrome.runtime?.lastError) return;
        if (data && data[STORAGE_KEY]) {
          applyPos(data[STORAGE_KEY]);
        }
      });
    } catch {
      // ignore storage errors
    }
  }

  function bindGlobalSync() {
    if (!storageSyncBound) {
      storageSyncBound = true;
      try {
        chrome.storage?.onChanged?.addListener?.((changes, areaName) => {
          if (areaName !== 'local' || isDragging) return;
          const next = changes?.[STORAGE_KEY]?.newValue;
          if (next) applyPos(next);
        });
      } catch {
        // ignore storage listener errors
      }
    }
    if (!resizeBound) {
      resizeBound = true;
      window.addEventListener('resize', () => {
        if (!isDragging) applyPos(currentPos);
      });
    }
  }

  function ensureEdgeDock() {
    if (!document.body) return;

    let guideEl = document.getElementById('gravity-edge-drop-guide');
    if (!guideEl || !guideEl.isConnected) {
      guideEl = document.createElement('div');
      guideEl.id = 'gravity-edge-drop-guide';
      guideEl.className = 'gravity-edge-drop-guide';
      guideEl.dataset.side = currentPos.side;
      guideEl.hidden = true;
      guideEl.setAttribute('aria-hidden', 'true');
      document.body.append(guideEl);
    }

    let dockBtn = document.getElementById('gravity-edge-dock');
    if (dockBtn && dockBtn.isConnected) return;

    dockBtn = document.createElement('button');
    dockBtn.type = 'button';
    dockBtn.id = 'gravity-edge-dock';
    dockBtn.className = 'gravity-edge-dock';
    dockBtn.dataset.side = currentPos.side;
    dockBtn.setAttribute('aria-label', 'Gemini Gravity 管理パネルへ戻る (⌥⇧G)');
    dockBtn.title = 'Gemini Gravity 管理パネルへ戻る (⌥⇧G) — ドラッグで上下・左右エッジへ移動';

    const bar = document.createElement('span');
    bar.className = 'gravity-edge-dock-bar';
    bar.setAttribute('aria-hidden', 'true');

    const content = document.createElement('span');
    content.className = 'gravity-edge-dock-content';
    content.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'gravity-edge-dock-label';
    label.textContent = '✦ Gemini へ';

    const grip = document.createElement('span');
    grip.className = 'gravity-edge-dock-grip';
    grip.textContent = '⋮';

    content.append(label, grip);
    dockBtn.append(bar, content);

    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let justDragged = false;

    dockBtn.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      activePointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      isDragging = false;
      justDragged = false;
      try {
        dockBtn.setPointerCapture(event.pointerId);
      } catch {
        // ignore capture failure
      }
    });

    dockBtn.addEventListener('pointermove', (event) => {
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!isDragging && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        isDragging = true;
        dockBtn.classList.add('is-dragging');
        const g = document.getElementById('gravity-edge-drop-guide');
        if (g) g.hidden = false;
      }
      if (!isDragging) return;
      const vw = Math.max(window.innerWidth || 0, 1);
      const vh = Math.max(window.innerHeight || 0, 1);
      const nextSide = event.clientX < vw / 2 ? 'left' : 'right';
      const nextTopPct = clampTopPct((event.clientY / vh) * 100);
      applyPos({ side: nextSide, topPct: nextTopPct });
    });

    function finishPointer(event, canceled) {
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      try {
        if (dockBtn.hasPointerCapture?.(event.pointerId)) {
          dockBtn.releasePointerCapture(event.pointerId);
        }
      } catch {
        // ignore release failure
      }
      activePointerId = null;
      if (isDragging) {
        isDragging = false;
        justDragged = true;
        dockBtn.classList.remove('is-dragging');
        const g = document.getElementById('gravity-edge-drop-guide');
        if (g) g.hidden = true;
        if (!canceled) {
          persistPos(currentPos);
        }
      }
    }

    dockBtn.addEventListener('pointerup', (event) => finishPointer(event, false));
    dockBtn.addEventListener('pointercancel', (event) => finishPointer(event, true));

    dockBtn.addEventListener('click', async (event) => {
      if (justDragged) {
        justDragged = false;
        event.preventDefault();
        return;
      }
      if (!event.isTrusted) return;
      dockBtn.disabled = true;
      try {
        await chrome.runtime.sendMessage({
          type: 'agy-context',
          action: 'switch-to-gravity',
          targetTab: 'watch'
        });
      } catch {
        dockBtn.disabled = false;
      }
    });

    document.body.append(dockBtn);
    applyPos(currentPos);
  }

  function activateSidePanelMode() {
    if (installed) return;
    installed = true;
    document.documentElement.dataset.gravitySidepanel = 'true';
    bindGlobalSync();
    loadStoredPos();
    ensureEdgeDock();
    tryAutoCollapseSidebar();

    let attempts = 0;
    const timer = setInterval(() => {
      ensureEdgeDock();
      tryAutoCollapseSidebar();
      attempts += 1;
      if (attempts >= 20) clearInterval(timer);
    }, 350);

    const observer = new MutationObserver(() => {
      ensureEdgeDock();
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
