interface SearchIndexEntry {
  title: string;
  section: string;
  url: string;
  headings: string[];
  excerpt: string;
}

const THEME_STORAGE_KEY = "bowl-docs-theme";

function isZhLocale(): boolean {
  return (
    document.documentElement.dataset.docsLocale === "zh" ||
    document.documentElement.lang.toLowerCase().startsWith("zh")
  );
}

export function initDocsUi(): void {
  initHeaderMenus();
  initThemeMenu();
  initZhCopyLocalization();
  initStickyHeader();
  initSidebarScrollCues();
  initScrollspy();
  initDialogsAndSheets();
  initDocsSearch();
}

function initZhCopyLocalization(): void {
  if (!isZhLocale()) return;
  const statuses = document.querySelectorAll<HTMLElement>(".docs-code__copy .copy-status");
  if (statuses.length === 0) return;

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target instanceof HTMLElement ? m.target : null;
      if (!el) continue;
      const text = el.textContent ?? "";
      const trailing = text.endsWith("\u00A0") ? "\u00A0" : "";
      const trimmed = text.trim();
      if (trimmed === "Copied") {
        el.textContent = `已复制${trailing}`;
      } else if (trimmed === "Copy failed") {
        el.textContent = `复制失败${trailing}`;
      }
    }
  });

  for (const status of statuses) {
    observer.observe(status, { childList: true });
  }
}

function positionMenuFallback(
  trigger: HTMLButtonElement,
  popover: HTMLElement
): void {
  if (CSS.supports("position-area: block-end")) return;
  const triggerRect = trigger.getBoundingClientRect();
  const menuRect = popover.getBoundingClientRect();
  const margin = 8;

  let left = triggerRect.right - menuRect.width;
  left = Math.max(margin, Math.min(left, window.innerWidth - menuRect.width - margin));

  let top = triggerRect.bottom + 6;
  if (top + menuRect.height > window.innerHeight - margin) {
    top = Math.max(margin, triggerRect.top - menuRect.height - 6);
  }

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function initHeaderMenus(): void {
  const triggers = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      'button[popovertarget][aria-haspopup="menu"]'
    )
  );
  if (triggers.length === 0) return;

  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");
  const enterOnOpen = new WeakSet<HTMLElement>();

  const getItems = (popover: HTMLElement): HTMLElement[] =>
    Array.from(
      popover.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'
      )
    );

  const hidePopoverSafe = (popover: HTMLElement, trigger?: HTMLButtonElement): void => {
    if (supportsPopover) {
      try {
        if (popover.matches(":popover-open")) {
          popover.hidePopover();
        }
      } catch {
        // Ignore if already closed
      }
    } else {
      popover.classList.remove("is-open");
      trigger?.setAttribute("aria-expanded", "false");
    }
  };

  for (const trigger of triggers) {
    const targetId = trigger.getAttribute("popovertarget");
    const popover = targetId ? document.getElementById(targetId) : null;
    if (!popover) continue;

    let pointerPressed = false;

    trigger.addEventListener("pointerdown", () => {
      pointerPressed = true;
    });

    trigger.addEventListener("click", () => {
      if (!pointerPressed) {
        enterOnOpen.add(popover);
      }
      pointerPressed = false;

      if (!supportsPopover) {
        const nextOpen = !popover.classList.contains("is-open");
        popover.classList.toggle("is-open", nextOpen);
        trigger.setAttribute("aria-expanded", String(nextOpen));
        if (nextOpen) {
          positionMenuFallback(trigger, popover);
          if (enterOnOpen.has(popover)) {
            enterOnOpen.delete(popover);
            getItems(popover)[0]?.focus({ preventScroll: true });
          }
        }
      }
    });

    trigger.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const isOpen = supportsPopover
        ? popover.matches(":popover-open")
        : popover.classList.contains("is-open");
      const items = getItems(popover);
      if (isOpen) {
        const idx = event.key === "ArrowUp" ? items.length - 1 : 0;
        items[idx]?.focus({ preventScroll: true });
      } else {
        enterOnOpen.add(popover);
        if (supportsPopover) {
          popover.showPopover();
        } else {
          popover.classList.add("is-open");
          trigger.setAttribute("aria-expanded", "true");
          positionMenuFallback(trigger, popover);
          items[0]?.focus({ preventScroll: true });
        }
      }
    });

    if (supportsPopover) {
      popover.addEventListener("toggle", (event) => {
        const toggleEvent = event as ToggleEvent;
        const isOpen = toggleEvent.newState === "open";
        trigger.setAttribute("aria-expanded", String(isOpen));
        if (isOpen) {
          positionMenuFallback(trigger, popover);
          if (enterOnOpen.has(popover)) {
            enterOnOpen.delete(popover);
            const items = getItems(popover);
            const activeItem =
              items.find((el) => el.getAttribute("aria-checked") === "true") ??
              items[0];
            activeItem?.focus({ preventScroll: true });
          }
        }
      });
    }

    popover.addEventListener("keydown", (event) => {
      const items = getItems(popover);
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLElement);

      if (event.key === "ArrowDown") {
        event.preventDefault();
        items[(current + 1 + items.length) % items.length]?.focus({
          preventScroll: true,
        });
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        items[(current - 1 + items.length) % items.length]?.focus({
          preventScroll: true,
        });
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0]?.focus({ preventScroll: true });
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1]?.focus({ preventScroll: true });
      } else if (event.key === "Tab") {
        hidePopoverSafe(popover, trigger);
      } else if (event.key === "Escape" && !supportsPopover) {
        event.preventDefault();
        hidePopoverSafe(popover, trigger);
        trigger.focus({ preventScroll: true });
      }
    });

    if (popover.id === "docs-lang-menu") {
      popover.addEventListener("click", (event) => {
        const el = event.target as HTMLElement | null;
        const link = el?.closest<HTMLAnchorElement>("a.docs-menu__item");
        if (link && link.getAttribute("aria-checked") === "true") {
          event.preventDefault();
          hidePopoverSafe(popover, trigger);
        }
      });
    }
  }

  if (!supportsPopover) {
    document.addEventListener("click", (event) => {
      const target = event.target as Node | null;
      for (const trigger of triggers) {
        const targetId = trigger.getAttribute("popovertarget");
        const popover = targetId ? document.getElementById(targetId) : null;
        if (
          popover &&
          popover.classList.contains("is-open") &&
          target &&
          !popover.contains(target) &&
          !trigger.contains(target)
        ) {
          hidePopoverSafe(popover, trigger);
        }
      }
    });
  }
}

type ThemeMode = "light" | "dark" | "system";

function initThemeMenu(): void {
  const menuPopover = document.getElementById("docs-theme-menu");
  const trigger = document.getElementById("docs-theme-trigger");
  const optionButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-theme-option]")
  );
  if (!menuPopover || optionButtons.length === 0) return;

  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const colorSchemeMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");

  const readMode = (): ThemeMode => {
    try {
      const value = localStorage.getItem(THEME_STORAGE_KEY);
      return value === "dark" || value === "light" ? value : "system";
    } catch {
      return "system";
    }
  };

  const applyMode = (mode: ThemeMode): void => {
    const resolved: "light" | "dark" =
      mode === "system" ? (darkQuery.matches ? "dark" : "light") : mode;

    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themeMode = mode;
    if (colorSchemeMeta) {
      colorSchemeMeta.content = mode === "system" ? "light dark" : mode;
    }

    for (const btn of optionButtons) {
      const isSelected = btn.dataset.themeOption === mode;
      btn.setAttribute("aria-checked", String(isSelected));
    }
  };

  applyMode(readMode());

  for (const btn of optionButtons) {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.themeOption;
      const mode: ThemeMode =
        raw === "light" || raw === "dark" ? raw : "system";

      try {
        if (mode === "system") {
          localStorage.removeItem(THEME_STORAGE_KEY);
        } else {
          localStorage.setItem(THEME_STORAGE_KEY, mode);
        }
      } catch {
        // Still apply visually even if storage is unavailable
      }

      applyMode(mode);

      if (supportsPopover) {
        try {
          if (menuPopover.matches(":popover-open")) {
            menuPopover.hidePopover();
          }
        } catch {
          // Ignore if already closed
        }
      } else {
        menuPopover.classList.remove("is-open");
        trigger?.setAttribute("aria-expanded", "false");
      }
    });
  }

  darkQuery.addEventListener("change", () => {
    if (readMode() === "system") {
      applyMode("system");
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_STORAGE_KEY) {
      applyMode(readMode());
    }
  });
}

function initStickyHeader(): void {
  const sentinel = document.querySelector<HTMLElement>(".header-sentinel");
  const stickyHeader = document.querySelector<HTMLElement>(".docs-header-sticky");
  if (!sentinel || !stickyHeader || !("IntersectionObserver" in window)) {
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (!entry) return;
      stickyHeader.classList.toggle("is-stuck", !entry.isIntersecting);
    },
    { threshold: 0 }
  );

  observer.observe(sentinel);
}

function initSidebarScrollCues(): void {
  const wrap = document.querySelector<HTMLElement>(".docs-sidebar-wrap");
  const sidebar = document.querySelector<HTMLElement>(".docs-sidebar");
  if (!wrap || !sidebar) return;

  const activeLink = sidebar.querySelector<HTMLElement>('[aria-current="page"]');
  if (activeLink) {
    const linkRect = activeLink.getBoundingClientRect();
    const boxRect = sidebar.getBoundingClientRect();
    if (linkRect.top < boxRect.top + 48 || linkRect.bottom > boxRect.bottom - 72) {
      activeLink.scrollIntoView({
        block: "center",
        behavior: "instant" as ScrollBehavior,
      });
    }
  }

  const updateCues = (): void => {
    const canUp = sidebar.scrollTop > 4;
    const canDown =
      sidebar.scrollTop + sidebar.clientHeight < sidebar.scrollHeight - 4;
    wrap.dataset.canScrollUp = String(canUp);
    wrap.dataset.canScrollDown = String(canDown);
  };

  updateCues();
  sidebar.addEventListener("scroll", updateCues, { passive: true });

  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(updateCues);
    ro.observe(sidebar);
  }

  wrap.querySelectorAll<HTMLButtonElement>("[data-sidebar-scroll]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dir = btn.dataset.sidebarScroll === "up" ? -1 : 1;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sidebar.scrollBy({
        top: dir * 240,
        behavior: reduced ? "instant" : "smooth",
      });
    });
  });
}

function initScrollspy(): void {
  const desktopLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>(".docs-toc__link")
  );
  const mobileLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>(".docs-outline-link")
  );
  const headingDisplay = document.querySelector<HTMLElement>("[data-current-heading]");

  if (desktopLinks.length === 0 && mobileLinks.length === 0) return;

  const ids = desktopLinks
    .map((link) => link.getAttribute("href")?.slice(1) ?? "")
    .filter(Boolean);

  const headings = ids
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => el !== null);

  if (headings.length === 0) return;

  const supportsNativeScrollspy = CSS.supports("scroll-target-group: auto");

  const setDesktopActive = (activeId: string): void => {
    for (const link of desktopLinks) {
      const isCurrent = link.getAttribute("href") === `#${activeId}`;
      if (!supportsNativeScrollspy) {
        link.classList.toggle("target-current", isCurrent);
      }
      link.setAttribute("aria-current", isCurrent ? "true" : "false");
    }
  };

  const setMobileActive = (activeId: string): void => {
    let activeText = "";
    for (const link of mobileLinks) {
      const isCurrent = link.getAttribute("href") === `#${activeId}`;
      link.classList.toggle("target-current", isCurrent);
      link.setAttribute("aria-current", isCurrent ? "true" : "false");
      if (isCurrent) {
        activeText = link.textContent?.trim() ?? "";
      }
    }
    if (headingDisplay && activeText) {
      headingDisplay.textContent = activeText;
    }
  };

  if (supportsNativeScrollspy) {
    const syncNativeAria = (): void => {
      const current = document.querySelector<HTMLAnchorElement>(
        ".docs-toc__link:target-current"
      );
      const id = current?.getAttribute("href")?.slice(1);
      if (id) {
        setDesktopActive(id);
      }
    };
    syncNativeAria();
    document.addEventListener("scrollend", syncNativeAria, { passive: true });
    window.addEventListener("hashchange", syncNativeAria);
  }

  if ("IntersectionObserver" in window) {
    const visible = new Set<string>();

    const pickActive = (): void => {
      let activeId = headings[0].id;
      if (visible.size > 0) {
        for (const h of headings) {
          if (visible.has(h.id)) {
            activeId = h.id;
            break;
          }
        }
      } else {
        const thresholdY = 140;
        for (const h of headings) {
          if (h.getBoundingClientRect().top <= thresholdY) {
            activeId = h.id;
          } else {
            break;
          }
        }
      }

      if (!supportsNativeScrollspy) {
        setDesktopActive(activeId);
      }
      setMobileActive(activeId);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.add(entry.target.id);
          } else {
            visible.delete(entry.target.id);
          }
        }
        pickActive();
      },
      { rootMargin: "-112px 0px -65% 0px", threshold: 0 }
    );

    for (const h of headings) {
      observer.observe(h);
    }
    pickActive();
  }
}

function initDialogsAndSheets(): void {
  if (!("commandForElement" in HTMLButtonElement.prototype)) {
    document.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[command="show-modal"]');
      if (!btn) return;
      const dialogId = btn.getAttribute("commandfor");
      const dialog = dialogId ? document.getElementById(dialogId) : null;
      if (dialog instanceof HTMLDialogElement && !dialog.open) {
        dialog.showModal();
      }
    });
  }

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e: PointerEvent, dialog: HTMLDialogElement): boolean => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    document
      .querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')
      .forEach((dialog) => {
        let pressedOutside = false;
        dialog.addEventListener("pointerdown", (e) => {
          pressedOutside = isOutside(e, dialog);
        });
        dialog.addEventListener("pointerup", (e) => {
          if (pressedOutside && isOutside(e, dialog)) {
            dialog.close();
          }
          pressedOutside = false;
        });
      });
  }

  const outlineSheet = document.getElementById("docs-outline-sheet");
  if (outlineSheet instanceof HTMLDialogElement) {
    outlineSheet.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("a[href^='#']")) {
        outlineSheet.close();
      }
    });
  }
}

function initDocsSearch(): void {
  const dialog = document.getElementById("docs-search-dialog");
  const input = document.getElementById("docs-search-input");
  const resultsEl = document.getElementById("docs-search-results");
  const statusEl = document.getElementById("docs-search-status");

  if (
    !(dialog instanceof HTMLDialogElement) ||
    !(input instanceof HTMLInputElement) ||
    !resultsEl ||
    !statusEl
  ) {
    return;
  }

  const zh = isZhLocale();
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  document.querySelectorAll<HTMLElement>("[data-search-kbd]").forEach((kbd) => {
    kbd.textContent = isMac ? "⌘K" : "Ctrl K";
  });

  const base = document.documentElement.dataset.docsBase || "/";
  const indexUrl =
    document.documentElement.dataset.searchIndex ||
    `${base.endsWith("/") ? base : `${base}/`}docs/search-index.json`;

  let indexPromise: Promise<SearchIndexEntry[]> | null = null;
  let cachedIndex: SearchIndexEntry[] = [];
  let activeIdx = -1;

  const loadIndex = async (): Promise<SearchIndexEntry[]> => {
    if (cachedIndex.length > 0) return cachedIndex;
    if (!indexPromise) {
      statusEl.textContent = zh ? "正在加载搜索索引…" : "Loading search index…";
      indexPromise = fetch(indexUrl)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json() as Promise<SearchIndexEntry[]>;
        })
        .then((data) => {
          cachedIndex = data;
          return data;
        })
        .catch(() => {
          indexPromise = null;
          statusEl.textContent = zh
            ? "搜索索引暂不可用。"
            : "Search index is unavailable.";
          return [];
        });
    }
    return indexPromise;
  };

  const scoreEntry = (entry: SearchIndexEntry, terms: string[]): number => {
    const title = entry.title.toLowerCase();
    const section = entry.section.toLowerCase();
    const headings = entry.headings.join(" ").toLowerCase();
    const excerpt = entry.excerpt.toLowerCase();

    let score = 0;
    for (const term of terms) {
      let matched = false;
      if (title.includes(term)) {
        score += title.startsWith(term) ? 14 : 10;
        matched = true;
      }
      if (headings.includes(term)) {
        score += 6;
        matched = true;
      }
      if (section.includes(term)) {
        score += 4;
        matched = true;
      }
      if (excerpt.includes(term)) {
        score += 2;
        matched = true;
      }
      if (!matched) return 0;
    }
    return score;
  };

  const renderResults = (items: SearchIndexEntry[], query: string): void => {
    resultsEl.innerHTML = "";
    activeIdx = -1;

    if (items.length === 0) {
      statusEl.textContent = query
        ? zh
          ? `未找到与“${query}”匹配的结果。`
          : `No results for "${query}".`
        : zh
          ? "输入关键词搜索 Bowl 文档。"
          : "Type to search Bowl documentation.";
      return;
    }

    statusEl.textContent = "";
    const fragment = document.createDocumentFragment();

    items.slice(0, 12).forEach((item, idx) => {
      const a = document.createElement("a");
      a.className = "docs-search-result";
      a.href = item.url;
      a.setAttribute("role", "option");
      a.setAttribute("aria-selected", idx === 0 ? "true" : "false");

      const sectionSpan = document.createElement("span");
      sectionSpan.className = "docs-search-result__section";
      sectionSpan.textContent = item.section;

      const titleSpan = document.createElement("span");
      titleSpan.className = "docs-search-result__title";
      titleSpan.textContent = item.title;

      const excerptSpan = document.createElement("span");
      excerptSpan.className = "docs-search-result__excerpt";
      excerptSpan.textContent = item.excerpt;

      a.append(sectionSpan, titleSpan, excerptSpan);
      fragment.append(a);
    });

    resultsEl.append(fragment);
    activeIdx = 0;
  };

  const runSearch = async (): Promise<void> => {
    const entries = await loadIndex();
    if (entries.length === 0) return;

    const query = input.value.trim();
    if (!query) {
      renderResults(entries.slice(0, 8), "");
      return;
    }

    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const ranked = entries
      .map((entry) => ({ entry, score: scoreEntry(entry, terms) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.entry);

    renderResults(ranked, query);
  };

  const setSelected = (nextIdx: number): void => {
    const options = resultsEl.querySelectorAll<HTMLAnchorElement>(".docs-search-result");
    if (options.length === 0) return;
    activeIdx = (nextIdx + options.length) % options.length;
    options.forEach((opt, i) => {
      const selected = i === activeIdx;
      opt.setAttribute("aria-selected", String(selected));
      if (selected) {
        opt.scrollIntoView({ block: "nearest" });
      }
    });
  };

  const openSearch = (): void => {
    if (!dialog.open) {
      dialog.showModal();
    }
    input.focus();
    input.select();
    void runSearch();
  };

  const observer = new MutationObserver(() => {
    if (dialog.open) {
      void runSearch();
    }
  });
  observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });

  input.addEventListener("input", () => {
    void runSearch();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected(activeIdx + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected(activeIdx - 1);
    } else if (event.key === "Enter") {
      const selected = resultsEl.querySelector<HTMLAnchorElement>(
        '.docs-search-result[aria-selected="true"]'
      );
      if (selected) {
        event.preventDefault();
        window.location.href = selected.href;
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) {
        dialog.close();
      } else {
        openSearch();
      }
    }
  });
}
