export function initNav(): void {
  initStickyHeader();
  initMobileMenu();
}

function initStickyHeader(): void {
  const sentinel = document.querySelector<HTMLElement>(".header-sentinel");
  const stickyHeader = document.querySelector<HTMLElement>(".site-header-sticky");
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

function initMobileMenu(): void {
  const toggleBtn = document.querySelector<HTMLButtonElement>(".nav-toggle");
  const menu = document.getElementById("site-menu");
  if (!toggleBtn || !menu) return;

  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");
  const desktopQuery = window.matchMedia("(min-width: 768px)");

  const setExpanded = (open: boolean): void => {
    toggleBtn.setAttribute("aria-expanded", String(open));
    toggleBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };

  const closeMenu = (): void => {
    if (supportsPopover && menu.hasAttribute("popover")) {
      try {
        if (menu.matches(":popover-open")) {
          menu.hidePopover();
        }
      } catch {
        // Ignore if element is not currently in popover state
      }
    } else {
      menu.classList.remove("is-open");
    }
    setExpanded(false);
  };

  const syncViewportMode = (): void => {
    if (desktopQuery.matches) {
      closeMenu();
      menu.removeAttribute("popover");
    } else {
      menu.setAttribute("popover", "auto");
    }
  };

  syncViewportMode();
  desktopQuery.addEventListener("change", syncViewportMode);

  if (supportsPopover) {
    menu.addEventListener("toggle", (event) => {
      const toggleEvent = event as ToggleEvent;
      setExpanded(toggleEvent.newState === "open");
    });
  } else {
    toggleBtn.addEventListener("click", () => {
      const nextOpen = !menu.classList.contains("is-open");
      menu.classList.toggle("is-open", nextOpen);
      setExpanded(nextOpen);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menu.classList.contains("is-open")) {
        closeMenu();
        toggleBtn.focus();
      }
    });

    document.addEventListener("click", (event) => {
      if (!menu.classList.contains("is-open")) return;
      const target = event.target as Node | null;
      if (target && !menu.contains(target) && !toggleBtn.contains(target)) {
        closeMenu();
      }
    });
  }

  menu.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a[href]")) {
      closeMenu();
    }
  });
}
