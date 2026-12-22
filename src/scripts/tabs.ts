import { initSdkAnimations } from "./sdk-animations";

const MOTION_SPEED = 0.85;
const scaleMs = (ms: number): number => Math.round(ms / MOTION_SPEED);

export function initTabs(): void {
  const root = document.querySelector<HTMLElement>("[data-sdk-tabs]");
  if (!root) return;

  const tablist = root.querySelector<HTMLElement>('[role="tablist"]');
  const panelsContainer = root.querySelector<HTMLElement>(".sdk-panels");
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
  const heading = document.getElementById("sdk-heading");

  if (!tablist || !panelsContainer || tabs.length === 0 || panels.length === 0) return;

  const reducedMotionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const supportsFocusgroup = Object.hasOwn(HTMLElement.prototype, "focusGroup");

  const syncRovingTabindex = (activeTab: HTMLButtonElement): void => {
    if (supportsFocusgroup) return;
    for (const tab of tabs) {
      tab.tabIndex = tab === activeTab ? 0 : -1;
    }
  };

  const initialTab = tabs.find((tab) => tab.getAttribute("aria-selected") === "true") ?? tabs[0];
  let currentPanelId = initialTab?.dataset.panel ?? panels[0].id;
  if (initialTab) {
    syncRovingTabindex(initialTab);
  }

  let sdkAnimations: ReturnType<typeof initSdkAnimations> | null = null;

  // Transition cleanup state (prevents overlapping/stuck panels on rapid tab switching)
  let transitionTimers: number[] = [];
  let activeFlipClone: HTMLElement | null = null;
  let activeFlipAnim: Animation | null = null;
  let hiddenFlipSource: HTMLElement | null = null;
  let activeCollapseAnims: Animation[] = [];
  let collapseStyledTiles: HTMLElement[] = [];
  let activeExpandFrame: HTMLElement | null = null;
  let activeExpandAnim: Animation | null = null;
  let detachedSecVm: HTMLElement | null = null;

  const scheduleTimer = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(fn, ms);
    transitionTimers.push(id);
  };

  const clearActiveTransition = (keepVisibleId: string): void => {
    for (const id of transitionTimers) {
      window.clearTimeout(id);
    }
    transitionTimers = [];

    if (activeFlipAnim) {
      activeFlipAnim.cancel();
      activeFlipAnim = null;
    }
    if (activeFlipClone) {
      activeFlipClone.remove();
      activeFlipClone = null;
    }
    if (hiddenFlipSource) {
      hiddenFlipSource.style.visibility = "";
      hiddenFlipSource = null;
    }

    for (const anim of activeCollapseAnims) {
      anim.cancel();
    }
    activeCollapseAnims = [];

    for (const tile of collapseStyledTiles) {
      tile.style.transform = "";
      tile.style.opacity = "";
      tile.style.transition = "";
      tile.style.willChange = "";
    }
    collapseStyledTiles = [];

    if (activeExpandAnim) {
      activeExpandAnim.cancel();
      activeExpandAnim = null;
    }
    if (activeExpandFrame) {
      activeExpandFrame.remove();
      activeExpandFrame = null;
    }
    if (detachedSecVm) {
      detachedSecVm.classList.remove("is-frame-detached");
      detachedSecVm = null;
    }

    for (const panel of panels) {
      panel.classList.remove(
        "is-exiting",
        "is-entering",
        "is-flip-exiting",
        "is-flip-entering",
        "is-collapse-exiting",
        "is-collapse-entering",
        "is-expand-exiting",
        "is-expand-entering",
      );
      const tile0 = panel.querySelector<HTMLElement>('[data-worker-tile="0"]');
      tile0?.classList.remove("is-flip-landed");
      if (panel.id !== keepVisibleId) {
        panel.setAttribute("hidden", "until-found");
        panel.classList.remove("is-cascading");
      }
    }
  };

  const runCodingToParallelFlip = (
    codingPanel: HTMLElement,
    parallelPanel: HTMLElement,
  ): boolean => {
    const srcCard = codingPanel.querySelector<HTMLElement>("[data-coding-card]");
    const dstTile = parallelPanel.querySelector<HTMLElement>('[data-worker-tile="0"]');
    if (!srcCard || !dstTile) return false;

    const containerRect = panelsContainer.getBoundingClientRect();
    const srcRect = srcCard.getBoundingClientRect();
    if (srcRect.width <= 0 || srcRect.height <= 0 || containerRect.width <= 0) {
      return false;
    }

    // Create lightweight flying clone of the Checkout card
    const clone = srcCard.cloneNode(true) as HTMLElement;
    clone.removeAttribute("data-coding-card");
    clone.querySelectorAll("[data-coding-dither]").forEach((el) => el.remove());
    const cloneContent = clone.querySelector<HTMLElement>("[data-coding-card-content]");
    if (cloneContent) {
      cloneContent.removeAttribute("data-coding-card-content");
      cloneContent.style.setProperty("--reveal", "1");
    }
    clone.classList.add("sdk-flip-card");
    clone.style.left = `${srcRect.left - containerRect.left}px`;
    clone.style.top = `${srcRect.top - containerRect.top}px`;
    clone.style.width = `${srcRect.width}px`;
    clone.style.height = `${srcRect.height}px`;
    clone.style.transform = "translate3d(0, 0, 0) scale(1, 1)";

    // Reveal target panel to measure exact destination bounding box of B7F2Q
    codingPanel.classList.add("is-flip-exiting");
    parallelPanel.removeAttribute("hidden");
    parallelPanel.classList.add("is-flip-entering");

    const dstRect = dstTile.getBoundingClientRect();
    if (dstRect.width <= 0 || dstRect.height <= 0) {
      codingPanel.classList.remove("is-flip-exiting");
      parallelPanel.classList.remove("is-flip-entering");
      return false;
    }

    const dx = dstRect.left - srcRect.left;
    const dy = dstRect.top - srcRect.top;
    const sx = dstRect.width / srcRect.width;
    const sy = dstRect.height / srcRect.height;

    panelsContainer.appendChild(clone);
    srcCard.style.visibility = "hidden";
    activeFlipClone = clone;
    hiddenFlipSource = srcCard;

    // Step B (141ms -> 753ms at 0.85x): Single-arc GPU flight directly into B7F2Q bounding box
    if (typeof clone.animate === "function") {
      activeFlipAnim = clone.animate(
        [
          {
            transform: "translate3d(0, 0, 0) scale(1, 1)",
          },
          {
            transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
          },
        ],
        {
          delay: scaleMs(120),
          duration: scaleMs(520),
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards",
        },
      );
    } else {
      scheduleTimer(() => {
        clone.style.transition = `transform ${scaleMs(520)}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${scaleMs(120)}ms ease-out`;
        clone.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      }, scaleMs(120));
    }

    // Final landing handoff (588ms..753ms at 0.85x): reveal B7F2Q underneath, then lift off clone
    scheduleTimer(() => {
      dstTile.classList.add("is-flip-landed");
    }, scaleMs(500));

    scheduleTimer(() => {
      clone.classList.add("is-landing");
    }, scaleMs(520));

    // Final cleanup once tiles + handoff have settled cleanly
    scheduleTimer(() => {
      clearActiveTransition(parallelPanel.id);
    }, scaleMs(700));

    return true;
  };

  const runParallelToSecurityCollapse = (
    parallelPanel: HTMLElement,
    securityPanel: HTMLElement,
  ): boolean => {
    const fleetGrid = parallelPanel.querySelector<HTMLElement>("[data-fleet-grid]");
    const tiles = Array.from(parallelPanel.querySelectorAll<HTMLElement>("[data-worker-tile]"));
    const secVm = securityPanel.querySelector<HTMLElement>("[data-sec-vm]");
    if (!fleetGrid || tiles.length === 0 || !secVm) return false;

    const gridRect = fleetGrid.getBoundingClientRect();
    if (gridRect.width <= 0 || gridRect.height <= 0) return false;

    const centerX = gridRect.left + gridRect.width * 0.5;
    const centerY = gridRect.top + gridRect.height * 0.5;

    const measurements = tiles.map((tile) => {
      const rect = tile.getBoundingClientRect();
      const dx = centerX - (rect.left + rect.width * 0.5);
      const dy = centerY - (rect.top + rect.height * 0.5);
      const dist = Math.hypot(dx, dy);
      return { tile, dx, dy, dist };
    });

    const maxDist = Math.max(...measurements.map((m) => m.dist), 1);

    // Keep PARALLEL visible underneath during the converging collapse (518ms at 0.85x)
    parallelPanel.classList.add("is-collapse-exiting");
    securityPanel.removeAttribute("hidden");
    securityPanel.classList.add("is-collapse-entering");

    for (const { tile, dx, dy, dist } of measurements) {
      const normDist = dist / maxDist;
      const isOuter = normDist > 0.72;
      const moveX = (dx * 0.72).toFixed(2);
      const moveY = (dy * 0.72).toFixed(2);
      const moveDelay = isOuter ? 0 : scaleMs(20);
      const opacityDelay = isOuter ? 0 : scaleMs(40);
      const opacityDuration = isOuter ? scaleMs(310) : scaleMs(390);
      const moveDuration = scaleMs(420);

      tile.style.willChange = "transform, opacity";
      collapseStyledTiles.push(tile);

      if (typeof tile.animate === "function") {
        const moveAnim = tile.animate(
          [
            { transform: "translate3d(0, 0, 0) scale(1)" },
            { transform: `translate3d(${moveX}px, ${moveY}px, 0) scale(0.78)` },
          ],
          {
            delay: moveDelay,
            duration: moveDuration,
            easing: "cubic-bezier(0.32, 0, 0.2, 1)",
            fill: "forwards",
          },
        );
        const fadeAnim = tile.animate([{ opacity: 1 }, { opacity: 0 }], {
          delay: opacityDelay,
          duration: opacityDuration,
          easing: "cubic-bezier(0.4, 0, 1, 1)",
          fill: "forwards",
        });
        activeCollapseAnims.push(moveAnim, fadeAnim);
      } else {
        tile.style.transition = `transform ${moveDuration}ms cubic-bezier(0.32, 0, 0.2, 1) ${moveDelay}ms, opacity ${opacityDuration}ms cubic-bezier(0.4, 0, 1, 1) ${opacityDelay}ms`;
        tile.style.transform = `translate3d(${moveX}px, ${moveY}px, 0) scale(0.78)`;
        tile.style.opacity = "0";
      }
    }

    // Keep PARALLEL mounted until SEALED · MICROVM materialization finishes (706ms at 0.85x),
    // then hide PARALLEL and remove .is-collapse-entering in the same synchronous tick (zero white flash)
    scheduleTimer(() => {
      clearActiveTransition(securityPanel.id);
    }, scaleMs(600));

    return true;
  };

  const runSecurityToFinancialExpand = (
    securityPanel: HTMLElement,
    financialPanel: HTMLElement,
  ): boolean => {
    const srcVm = securityPanel.querySelector<HTMLElement>("[data-sec-vm]");
    const dstPlot =
      financialPanel.querySelector<HTMLElement>("[data-fin-chart-svg]") ??
      financialPanel.querySelector<HTMLElement>(".fin-chart");
    if (!srcVm || !dstPlot) return false;

    const containerRect = panelsContainer.getBoundingClientRect();
    const srcRect = srcVm.getBoundingClientRect();
    if (srcRect.width <= 0 || srcRect.height <= 0 || containerRect.width <= 0) {
      return false;
    }

    // Reveal FINANCIAL panel to measure exact destination chart rect while keeping it transparent until Step C
    securityPanel.classList.add("is-expand-exiting");
    financialPanel.removeAttribute("hidden");
    financialPanel.classList.add("is-expand-entering");

    const dstRect = dstPlot.getBoundingClientRect();
    if (dstRect.width <= 0 || dstRect.height <= 0) {
      securityPanel.classList.remove("is-expand-exiting");
      financialPanel.classList.remove("is-expand-entering");
      return false;
    }

    const fromLeft = srcRect.left - containerRect.left;
    const fromTop = srcRect.top - containerRect.top;
    const toLeft = dstRect.left - containerRect.left;
    const toTop = dstRect.top - containerRect.top;

    // Step A (0ms..189ms at 0.85x): Security contents & surrounding elements fade cleanly to #111317
    // Step B (115ms..593ms at 0.85x): Spawn crisp expanding frame over .sec-vm and expand smoothly to chart plot rect
    const expandDuration = scaleMs(406);
    const dissolveDuration = scaleMs(154);
    scheduleTimer(() => {
      const frame = document.createElement("div");
      frame.className = "sdk-sec-frame";
      frame.setAttribute("aria-hidden", "true");
      frame.style.left = `${fromLeft.toFixed(2)}px`;
      frame.style.top = `${fromTop.toFixed(2)}px`;
      frame.style.width = `${srcRect.width.toFixed(2)}px`;
      frame.style.height = `${srcRect.height.toFixed(2)}px`;

      panelsContainer.appendChild(frame);
      srcVm.classList.add("is-frame-detached");
      activeExpandFrame = frame;
      detachedSecVm = srcVm;

      if (typeof frame.animate === "function") {
        activeExpandAnim = frame.animate(
          [
            {
              left: `${fromLeft.toFixed(2)}px`,
              top: `${fromTop.toFixed(2)}px`,
              width: `${srcRect.width.toFixed(2)}px`,
              height: `${srcRect.height.toFixed(2)}px`,
            },
            {
              left: `${toLeft.toFixed(2)}px`,
              top: `${toTop.toFixed(2)}px`,
              width: `${dstRect.width.toFixed(2)}px`,
              height: `${dstRect.height.toFixed(2)}px`,
            },
          ],
          {
            duration: expandDuration,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "forwards",
          },
        );
      } else {
        frame.style.transition =
          `left ${expandDuration}ms cubic-bezier(0.22, 1, 0.36, 1), top ${expandDuration}ms cubic-bezier(0.22, 1, 0.36, 1), width ${expandDuration}ms cubic-bezier(0.22, 1, 0.36, 1), height ${expandDuration}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${dissolveDuration}ms ease-out`;
        void frame.offsetWidth;
        frame.style.left = `${toLeft.toFixed(2)}px`;
        frame.style.top = `${toTop.toFixed(2)}px`;
        frame.style.width = `${dstRect.width.toFixed(2)}px`;
        frame.style.height = `${dstRect.height.toFixed(2)}px`;
      }
    }, scaleMs(98));

    // Step C (346ms..675ms at 0.85x): Financial axes/header fade in via CSS, then dissolve the expanding frame border softly
    scheduleTimer(() => {
      activeExpandFrame?.classList.add("is-dissolving");
    }, scaleMs(462));

    // Final synchronous cleanup once frame dissolve + Financial stage fade-in complete
    scheduleTimer(() => {
      clearActiveTransition(financialPanel.id);
    }, scaleMs(630));

    return true;
  };

  const activateTab = (
    nextTab: HTMLButtonElement,
    options?: { focus?: boolean; scroll?: boolean; fromAuto?: boolean; instant?: boolean },
  ): void => {
    const panelId = nextTab.dataset.panel;
    if (!panelId) return;

    const isSamePanel = panelId === currentPanelId;

    for (const tab of tabs) {
      const isSelected = tab === nextTab;
      tab.setAttribute("aria-selected", String(isSelected));
      if (isSelected) {
        tab.setAttribute("focusgroupstart", "");
      } else {
        tab.removeAttribute("focusgroupstart");
      }
    }

    syncRovingTabindex(nextTab);

    if (!isSamePanel) {
      // Cancel any in-flight transition while preserving the current panel as outgoing
      clearActiveTransition(currentPanelId);

      const prevPanel = panels.find((p) => p.id === currentPanelId) ?? null;
      const nextPanel = panels.find((p) => p.id === panelId) ?? null;
      currentPanelId = panelId;

      if (nextPanel) {
        const nextHeading = nextPanel.dataset.heading;
        if (heading && nextHeading) {
          heading.textContent = nextHeading;
        }

        const shouldAnimate = !reducedMotionMq.matches && !options?.instant && prevPanel !== null;

        if (!shouldAnimate || !prevPanel) {
          for (const panel of panels) {
            if (panel === nextPanel) {
              panel.removeAttribute("hidden");
            } else {
              panel.setAttribute("hidden", "until-found");
              panel.classList.remove("is-cascading");
            }
          }
        } else if (prevPanel.id === "panel-coding" && nextPanel.id === "panel-parallel") {
          const startedFlip = runCodingToParallelFlip(prevPanel, nextPanel);
          if (!startedFlip) {
            prevPanel.classList.add("is-exiting");
            nextPanel.removeAttribute("hidden");
            nextPanel.classList.add("is-entering");
            scheduleTimer(() => {
              clearActiveTransition(nextPanel.id);
            }, scaleMs(340));
          }
        } else if (prevPanel.id === "panel-parallel" && nextPanel.id === "panel-security") {
          const startedCollapse = runParallelToSecurityCollapse(prevPanel, nextPanel);
          if (!startedCollapse) {
            prevPanel.classList.add("is-exiting");
            nextPanel.removeAttribute("hidden");
            nextPanel.classList.add("is-entering");
            scheduleTimer(() => {
              clearActiveTransition(nextPanel.id);
            }, scaleMs(340));
          }
        } else if (prevPanel.id === "panel-security" && nextPanel.id === "panel-financial") {
          const startedExpand = runSecurityToFinancialExpand(prevPanel, nextPanel);
          if (!startedExpand) {
            prevPanel.classList.add("is-exiting");
            nextPanel.removeAttribute("hidden");
            nextPanel.classList.add("is-entering");
            scheduleTimer(() => {
              clearActiveTransition(nextPanel.id);
            }, scaleMs(340));
          }
        } else {
          // Smooth cross-dissolve on all other transitions (no 1-frame snap)
          prevPanel.classList.add("is-exiting");
          nextPanel.removeAttribute("hidden");
          nextPanel.classList.add("is-entering");
          scheduleTimer(() => {
            clearActiveTransition(nextPanel.id);
          }, scaleMs(340));
        }
      }

      sdkAnimations?.setActivePanel(panelId, { triggerCascade: !options?.instant });
    }

    if (options?.focus) {
      nextTab.focus();
    }

    if (options?.scroll !== false && !options?.fromAuto) {
      nextTab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  sdkAnimations = initSdkAnimations(root, {
    onAdvance: (nextPanelId) => {
      const targetTab = tabs.find((tab) => tab.dataset.panel === nextPanelId);
      if (targetTab) {
        activateTab(targetTab, { focus: false, scroll: false, fromAuto: true });
      }
    },
  });

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      activateTab(tab, { focus: false, scroll: true });
    });

    // Selection follows focus when native focusgroup moves focus
    tab.addEventListener("focus", () => {
      if (tab.getAttribute("aria-selected") !== "true") {
        activateTab(tab, { focus: false, scroll: true });
      }
    });
  }

  // Always handle Home/End; handle ArrowLeft/ArrowRight when native focusgroup is absent
  tablist.addEventListener("keydown", (event) => {
    const current = document.activeElement;
    if (!(current instanceof HTMLButtonElement)) return;
    const index = tabs.indexOf(current);
    if (index === -1) return;

    let nextIndex: number | null = null;
    if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    } else if (!supportsFocusgroup && event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (!supportsFocusgroup && event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else {
      return;
    }

    event.preventDefault();
    const targetTab = tabs[nextIndex];
    if (targetTab) {
      activateTab(targetTab, { focus: true, scroll: true });
    }
  });

  // Sync tab state when browser Find-in-Page reveals a hidden="until-found" panel
  for (const panel of panels) {
    panel.addEventListener("beforematch", () => {
      const matchingTab = tabs.find((tab) => tab.dataset.panel === panel.id);
      if (matchingTab) {
        activateTab(matchingTab, { focus: false, scroll: false, instant: true });
      }
    });
  }
}
