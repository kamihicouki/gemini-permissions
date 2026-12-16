// Semantic Compact DOM Observer & Ref Resolver for Gemini Gravity Agent Bridge.
// Runs serialized expressions inside target tabs via CDP Runtime.evaluate to reduce
// multi-megabyte DOM trees into ~2-4KB interactive element maps (@e1, @e2, ...).

export function buildObserveExpression(options = {}) {
  const maxElements = Math.max(10, Math.min(400, Number(options.maxElements) || 120));
  const includeText = options.includeText !== false;
  const maxTextChars = Math.max(200, Math.min(8000, Number(options.maxTextChars) || 1800));
  const rootSelector = typeof options.selector === "string" ? options.selector.trim() : "";

  const serialized = JSON.stringify({ maxElements, includeText, maxTextChars, rootSelector });
  return `(() => {
    const opts = ${serialized};
    const root = opts.rootSelector ? document.querySelector(opts.rootSelector) : document.body || document.documentElement;
    if (!root) {
      return {
        url: location.href,
        title: document.title || "",
        error: opts.rootSelector ? "ROOT_SELECTOR_NOT_FOUND" : "NO_DOCUMENT_ROOT",
        elements: []
      };
    }

    const INTERACTIVE_SELECTOR = [
      "a[href]",
      "button",
      "input:not([type='hidden'])",
      "textarea",
      "select",
      "summary",
      "[role='button']",
      "[role='link']",
      "[role='tab']",
      "[role='menuitem']",
      "[role='menuitemcheckbox']",
      "[role='menuitemradio']",
      "[role='option']",
      "[role='checkbox']",
      "[role='radio']",
      "[role='switch']",
      "[role='textbox']",
      "[role='searchbox']",
      "[role='combobox']",
      "[contenteditable='true']",
      "[contenteditable='plaintext-only']"
    ].join(",");

    let seq = Number(window.__gravityRefSeq || 0);
    const ensureRef = (el) => {
      const existing = el.getAttribute("data-gravity-ref");
      if (existing && /^e\\d+$/.test(existing)) return "@" + existing;
      seq += 1;
      const next = "e" + seq;
      try { el.setAttribute("data-gravity-ref", next); } catch {}
      return "@" + next;
    };

    const isVisible = (el, rect) => {
      if (!rect || rect.width < 2 || rect.height < 2) return false;
      const style = window.getComputedStyle(el);
      if (!style || style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
        return false;
      }
      return true;
    };

    const clean = (str, max = 96) => String(str || "").replace(/\\s+/g, " ").trim().slice(0, max);

    const accessibleName = (el) => {
      const ariaLabel = el.getAttribute("aria-label");
      if (ariaLabel) return clean(ariaLabel);
      const labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        const text = labelledBy
          .split(/\\s+/)
          .map((id) => document.getElementById(id)?.innerText || "")
          .join(" ");
        if (clean(text)) return clean(text);
      }
      if (el.id) {
        try {
          const label = document.querySelector("label[for=" + JSON.stringify(el.id) + "]");
          if (label && clean(label.innerText)) return clean(label.innerText);
        } catch {}
      }
      const placeholder = el.getAttribute("placeholder");
      const title = el.getAttribute("title");
      const alt = el.getAttribute("alt");
      const inner = clean(el.innerText || el.textContent || "");
      return inner || clean(placeholder) || clean(title) || clean(alt) || "";
    };

    const candidates = Array.from(root.querySelectorAll(INTERACTIVE_SELECTOR));
    const elements = [];
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;

    for (const el of candidates) {
      if (elements.length >= opts.maxElements) break;
      const rect = el.getBoundingClientRect();
      if (!isVisible(el, rect)) continue;
      const inViewport = rect.bottom >= 0 && rect.right >= 0 && rect.top <= vh && rect.left <= vw;
      const ref = ensureRef(el);
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute("role") || (
        tag === "a" ? "link"
        : tag === "button" ? "button"
        : tag === "input" ? (el.getAttribute("type") || "text")
        : tag === "textarea" ? "textbox"
        : tag === "select" ? "combobox"
        : el.isContentEditable ? "textbox"
        : tag
      );
      const item = {
        ref,
        tag,
        role,
        name: accessibleName(el),
        inViewport,
        rect: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          w: Math.round(rect.width),
          h: Math.round(rect.height)
        }
      };
      if (el.disabled || el.getAttribute("aria-disabled") === "true") item.disabled = true;
      if (typeof el.checked === "boolean" && (el.type === "checkbox" || el.type === "radio")) {
        item.checked = el.checked;
      } else if (el.getAttribute("aria-checked") != null) {
        item.checked = el.getAttribute("aria-checked") === "true";
      }
      if (tag === "input" || tag === "textarea" || tag === "select") {
        if (el.type !== "password") {
          const val = clean(el.value, 80);
          if (val) item.value = val;
        }
      } else if (el.isContentEditable) {
        const val = clean(el.innerText || el.textContent, 80);
        if (val) item.value = val;
      }
      if (tag === "a" && el.href) {
        item.href = String(el.href).slice(0, 160);
      }
      elements.push(item);
    }

    window.__gravityRefSeq = seq;
    let focusedRef = null;
    if (document.activeElement && document.activeElement !== document.body) {
      const fAttr = document.activeElement.getAttribute?.("data-gravity-ref");
      if (fAttr) focusedRef = "@" + fAttr;
    }

    const output = {
      url: location.href,
      title: document.title || "",
      viewport: {
        width: vw,
        height: vh,
        scrollX: Math.round(window.scrollX || 0),
        scrollY: Math.round(window.scrollY || 0)
      },
      focusedRef,
      elementCount: elements.length,
      elements
    };

    if (opts.includeText) {
      output.textExcerpt = clean(root.innerText || "", opts.maxTextChars);
    }
    return output;
  })()`;
}

export function buildResolveTargetExpression(targetSpec, options = {}) {
  const raw = String(targetSpec || "").trim();
  const scrollIntoView = options.scrollIntoView !== false;
  const focus = Boolean(options.focus);
  const selectValue = typeof options.selectValue === "string" ? options.selectValue : null;
  const clearValue = Boolean(options.clear);

  const serialized = JSON.stringify({ raw, scrollIntoView, focus, selectValue, clearValue });
  return `(() => {
    const opts = ${serialized};
    let el = null;
    if (opts.raw.startsWith("@e")) {
      const id = opts.raw.slice(1);
      el = document.querySelector("[data-gravity-ref=" + JSON.stringify(id) + "]");
    } else if (opts.raw.startsWith("css:")) {
      el = document.querySelector(opts.raw.slice(4).trim());
    } else if (opts.raw) {
      el = document.querySelector(opts.raw);
    }

    if (!el) {
      return { found: false, error: "TARGET_NOT_FOUND", target: opts.raw };
    }

    if (opts.scrollIntoView && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    }

    if (opts.focus && typeof el.focus === "function") {
      el.focus();
    }

    if (opts.clearValue) {
      if (el.isContentEditable) {
        el.focus?.();
        const selection = window.getSelection?.();
        if (selection) {
          selection.selectAllChildren(el);
          selection.deleteFromDocument();
        } else {
          el.textContent = "";
        }
        el.dispatchEvent(new InputEvent("input", { bubbles: true }));
      } else if ("value" in el) {
        el.focus?.();
        el.value = "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }

    if (opts.selectValue !== null && el.tagName?.toLowerCase() === "select") {
      el.value = opts.selectValue;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    const rect = el.getBoundingClientRect();
    const x = Math.round(rect.left + rect.width / 2);
    const y = Math.round(rect.top + rect.height / 2);
    return {
      found: true,
      tag: el.tagName.toLowerCase(),
      isContentEditable: Boolean(el.isContentEditable),
      disabled: Boolean(el.disabled || el.getAttribute("aria-disabled") === "true"),
      x,
      y,
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width),
        h: Math.round(rect.height)
      }
    };
  })()`;
}
