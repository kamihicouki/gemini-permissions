(() => {
  if (window !== window.top) return;
  if (location.origin !== 'https://antigravity.google.com') return;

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
      const text = controlText(btn).toLowerCase();
      if (text.includes('toggle sidebar') || text.includes('hide sidebar') || text.includes('サイドバー')) {
        return btn;
      }
      // Fallback: Antigravity header places the sidebar toggle icon immediately next to the "Antigravity" brand text.
      const rect = btn.getBoundingClientRect();
      if (rect.top < 56 && rect.left >= 70 && rect.left <= 240 && rect.width <= 36 && rect.height <= 36) {
        const hasSidebarSvg = Boolean(btn.querySelector('svg rect, svg path'));
        if (hasSidebarSvg && !btn.closest('.gravity-return-bar')) {
          return btn;
        }
      }
    }
    return null;
  }

  function isSidebarCurrentlyOpen() {
    // Detect left-docked Antigravity sidebar (contains "New Conversation" / "Automations" / "Remote Control" / "Projects")
    const candidates = document.querySelectorAll('aside, nav, [class*="sidebar"], [data-sidebar], div');
    for (const el of candidates) {
      if (!(el instanceof HTMLElement)) continue;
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
    // Collapse Antigravity's wide internal sidebar automatically when opened in a narrow Chrome Side Panel
    if (window.innerWidth > 760) return;
    if (!isSidebarCurrentlyOpen()) return;
    const toggleBtn = findSidebarToggleButton();
    if (!toggleBtn) return;
    autoCollapsed = true;
    toggleBtn.click();
  }

  function ensureReturnBar() {
    if (!document.body) return;
    let bar = document.getElementById('gravity-return-bar');
    if (bar && bar.isConnected) return;

    bar = document.createElement('div');
    bar.id = 'gravity-return-bar';
    bar.className = 'gravity-return-bar';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gravity-return-btn';
    btn.title = 'Gemini Gravity 管理パネル（Permissions / タスク）へ戻る';
    btn.setAttribute('aria-label', 'Gemini Gravity 管理パネルへ戻る');

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z');
    svg.append(path);

    const label = document.createElement('span');
    label.textContent = '← Gravity';

    btn.append(svg, label);
    btn.addEventListener('click', async (event) => {
      if (!event.isTrusted) return;
      btn.disabled = true;
      try {
        await chrome.runtime.sendMessage({
          type: 'agy-context',
          action: 'switch-to-gravity',
          targetTab: 'watch'
        });
      } catch {
        btn.disabled = false;
      }
    });

    bar.append(btn);
    document.body.append(bar);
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
      tryAutoCollapseSidebar();
      attempts += 1;
      if (autoCollapsed || attempts >= 20) clearInterval(timer);
    }, 350);

    const observer = new MutationObserver(() => {
      ensureReturnBar();
      if (!autoCollapsed) tryAutoCollapseSidebar();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  chrome.runtime.sendMessage({ type: 'agy-context', action: 'is-sidepanel' })
    .then((res) => {
      if (res?.ok && res.sidePanel) {
        activateSidePanelMode();
      }
    })
    .catch(() => {});
})();
