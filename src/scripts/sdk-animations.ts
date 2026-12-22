export interface SdkAnimationsController {
  setActivePanel(panelId: string, options?: { triggerCascade?: boolean }): void;
}

export interface SdkAnimationsOptions {
  onAdvance?: (nextPanelId: string) => void;
}

type PanelId = "panel-coding" | "panel-parallel" | "panel-security" | "panel-financial";

const PANEL_ORDER: readonly PanelId[] = [
  "panel-coding",
  "panel-parallel",
  "panel-security",
  "panel-financial",
];

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

const MOTION_SPEED = 0.85;

const CYCLE_DURATION_MS: Record<PanelId, number> = {
  "panel-coding": 5500,
  "panel-parallel": 5500,
  "panel-security": 6000,
  "panel-financial": 6000,
};

// Stepped equity curve segments matching showcase.html SVG path (starts cleanly on 0% baseline at JAN)
const EQUITY_STEPS: Array<{ x0: number; x1: number; y: number }> = [
  { x0: 36, x1: 62, y: 220 },
  { x0: 62, x1: 96, y: 200 },
  { x0: 96, x1: 132, y: 208 },
  { x0: 132, x1: 172, y: 174 },
  { x0: 172, x1: 210, y: 186 },
  { x0: 210, x1: 252, y: 142 },
  { x0: 252, x1: 292, y: 152 },
  { x0: 292, x1: 336, y: 106 },
  { x0: 336, x1: 376, y: 80 },
  { x0: 376, x1: 410, y: 52 },
  { x0: 410, x1: 434, y: 28 },
];

const SVG_NS = "http://www.w3.org/2000/svg";

const getEquityYAtX = (x: number): number => {
  for (const seg of EQUITY_STEPS) {
    if (x >= seg.x0 && x < seg.x1) {
      return seg.y;
    }
  }
  return x >= 434 ? 28 : 220;
};

/**
 * Populates an ordered-Bayer vertical halftone dot-matrix fill under the stepped equity curve:
 * dense luminous emerald right beneath each step's top edge, tapering sparser toward the 0% baseline.
 */
function buildFinancialHalftoneDots(group: SVGGElement): void {
  group.replaceChildren();
  const stepX = 5.5;
  const stepY = 5.5;
  const baseY = 219;
  const tiers: Array<{ fill: string; opacity: string; size: number; cmds: string[] }> = [
    { fill: "#6FD082", opacity: "0.94", size: 2.2, cmds: [] },
    { fill: "#54965F", opacity: "0.84", size: 1.95, cmds: [] },
    { fill: "#54965F", opacity: "0.6", size: 1.65, cmds: [] },
    { fill: "#54965F", opacity: "0.36", size: 1.35, cmds: [] },
  ];

  for (let col = 0; col <= 72; col++) {
    const x = 38 + col * stepX;
    if (x > 432) break;
    const topY = getEquityYAtX(x);
    const span = baseY - topY;
    if (span <= 3) continue;

    for (let row = 0; row <= 36; row++) {
      const y = topY + 3.5 + row * stepY;
      if (y >= baseY) break;

      const distFromTop = y - topY;
      const depthNorm = clamp01(distFromTop / Math.max(22, span));
      const bayer = BAYER_4X4[(row & 3) * 4 + (col & 3)] / 16;
      const density = 0.96 * Math.pow(1 - depthNorm, 0.72) + 0.1;

      if (density <= bayer) continue;

      const tierIdx =
        distFromTop < 17 ? 0 : depthNorm < 0.44 ? 1 : depthNorm < 0.74 ? 2 : 3;
      const tier = tiers[tierIdx];
      const half = tier.size * 0.5;
      tier.cmds.push(
        `M${(x - half).toFixed(1)} ${(y - half).toFixed(1)}h${tier.size}v${tier.size}h-${tier.size}Z`,
      );
    }
  }

  for (const tier of tiers) {
    if (tier.cmds.length === 0) continue;
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", tier.cmds.join(""));
    path.setAttribute("fill", tier.fill);
    path.setAttribute("fill-opacity", tier.opacity);
    group.appendChild(path);
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

const easeOutCubic = (t: number): number => {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
};

const formatUptime = (totalSeconds: number): string => {
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hrs = Math.floor(totalSeconds / 3600) % 24;
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `UPTIME ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
};

const formatTrades = (n: number): string => {
  const rounded = Math.round(n);
  if (rounded >= 1000) {
    const k = Math.floor(rounded / 1000);
    const rem = String(rounded % 1000).padStart(3, "0");
    return `${k} ${rem}`;
  }
  return String(rounded);
};

interface CanvasContextInfo {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
}

function syncCanvas(canvas: HTMLCanvasElement): CanvasContextInfo | null {
  const w = Math.round(canvas.clientWidth);
  const h = Math.round(canvas.clientHeight);
  if (w <= 0 || h <= 0) return null;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/**
 * Draws an ordered Bayer 4x4 halftone dither sweep across a canvas.
 * Progress 0..1 sweeps the frontier smoothly left-to-right, unveiling the underlying UI.
 */
function drawHalftoneSweep(
  canvas: HTMLCanvasElement,
  progress: number,
  timeSec: number,
  cellSize = 5,
): void {
  const info = syncCanvas(canvas);
  if (!info) return;
  const { ctx, w, h } = info;
  ctx.clearRect(0, 0, w, h);

  if (progress >= 1) return;

  const cols = Math.ceil(w / cellSize);
  const rows = Math.ceil(h / cellSize);
  // Frontier travels from -0.22 to +1.18 so entry and exit are smooth
  const frontier = -0.22 + progress * 1.4;
  const veilEdge = Math.max(0, Math.min(w, (frontier + 0.04) * w));

  // Dark veil covering the unrevealed right portion
  if (veilEdge < w) {
    ctx.fillStyle = "#111317";
    ctx.fillRect(veilEdge, 0, w - veilEdge, h);
  }

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = (col + 0.5) / cols;
      const dx = u - frontier;

      // Fully revealed behind the frontier
      if (dx < -0.05) continue;

      const bayer = BAYER_4X4[(row & 3) * 4 + (col & 3)] / 16;
      const shimmer = 0.06 * Math.sin(timeSec * 5.2 + row * 0.45 + col * 0.3);

      let density = 0;
      if (dx < 0.04) {
        // Crisp trailing dissolve edge
        const k = clamp01((dx + 0.05) / 0.09);
        density = k * 0.92;
      } else if (dx < 0.34) {
        // Dense halftone wave band tapering into sparse matrix
        const k = clamp01((dx - 0.04) / 0.3);
        density = 0.94 - k * 0.72;
      } else {
        // Sparse evenly spaced matrix ahead of the wave
        density = 0.16;
      }

      if (density + shimmer > bayer) {
        const isBrightEdge = dx >= -0.02 && dx <= 0.14;
        const dotSize = isBrightEdge ? cellSize * 0.62 : cellSize * 0.46;
        const offset = (cellSize - dotSize) * 0.5;
        ctx.fillStyle = isBrightEdge
          ? "rgba(108, 184, 120, 0.95)"
          : dx < 0.34
            ? "rgba(84, 150, 95, 0.88)"
            : "rgba(84, 150, 95, 0.52)";
        ctx.fillRect(col * cellSize + offset, row * cellSize + offset, dotSize, dotSize);
      }
    }
  }
}

/**
 * Draws a crisp, regular left-to-right sweeping dot-matrix grid inside SEALED · MICROVM.
 * sweepProgress: 0 = completely empty, 0..1 = column-by-column sweep left-to-right, 1 = 100% filled.
 */
function drawSecurityGrid(
  canvas: HTMLCanvasElement,
  sweepProgress: number,
  timeSec: number,
): void {
  const info = syncCanvas(canvas);
  if (!info) return;
  const { ctx, w, h } = info;
  ctx.clearRect(0, 0, w, h);

  if (sweepProgress <= 0.001) return;

  const step = 8;
  const padX = 6;
  const padY = 6;
  const cols = Math.max(1, Math.floor((w - padX * 2) / step) + 1);
  const rows = Math.max(1, Math.floor((h - padY * 2) / step) + 1);
  const startX = (w - (cols - 1) * step) * 0.5;
  const startY = (h - (rows - 1) * step) * 0.5;

  const isSettled = sweepProgress >= 0.999;
  const frontierCol = sweepProgress * (cols + 2.2) - 0.6;

  for (let c = 0; c < cols; c++) {
    const distFromFront = frontierCol - c;
    if (!isSettled && distFromFront < -0.8) continue;

    const reveal = isSettled ? 1 : clamp01((distFromFront + 0.8) / 1.35);
    const frontBand = isSettled
      ? 0
      : Math.max(0, 1 - Math.abs(distFromFront - 0.7) / 3.0);

    const x = startX + c * step;

    for (let r = 0; r < rows; r++) {
      const shimmer = isSettled
        ? 0.045 * Math.sin(timeSec * 2.1 - c * 0.22 - r * 0.14)
        : 0;

      const baseAlpha = 0.36 + shimmer;
      const alpha = (baseAlpha + frontBand * 0.32) * reveal;
      const size = frontBand > 0.25 ? 2.15 + frontBand * 0.55 : 2.1;

      const red = Math.round(118 + frontBand * 30);
      const green = Math.round(198 + frontBand * 26);
      const blue = Math.round(134 + frontBand * 28);

      ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)})`;
      ctx.fillRect(x - size * 0.5, startY + r * step - size * 0.5, size, size);
    }
  }
}

export function initSdkAnimations(
  root: HTMLElement,
  options?: SdkAnimationsOptions,
): SdkAnimationsController {
  const section = document.getElementById("sdk") ?? root;
  const heading = document.getElementById("sdk-heading");
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
  const uptimeEls = Array.from(root.querySelectorAll<HTMLElement>("[data-sdk-uptime]"));
  const toggleBtns = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-sdk-toggle]"));

  // Stamp per-line stagger index once for blur-to-sharp code cascade
  for (const panel of panels) {
    const codeLines = panel.querySelectorAll<HTMLElement>(".code-line");
    codeLines.forEach((line, idx) => {
      line.style.setProperty("--line-idx", String(idx));
    });
  }

  // --- Tab 1: CODING elements ---
  const codingLines = Array.from(root.querySelectorAll<HTMLElement>("[data-coding-line]"));
  const codingCursor = root.querySelector<HTMLElement>("[data-coding-cursor]");
  const codingCardContent = root.querySelector<HTMLElement>("[data-coding-card-content]");
  const codingDitherCanvas = root.querySelector<HTMLCanvasElement>("[data-coding-dither]");
  const codingLineSchedule = [
    0, 200, 460, 680, 940, 1200, 1460, 1740, 2080, 2320, 2660, 2920, 3180, 3420,
  ];

  // --- Tab 2: PARALLEL elements ---
  const workerTiles = Array.from(root.querySelectorAll<HTMLElement>("[data-worker-tile]"));
  const workerDither3 = root.querySelector<HTMLCanvasElement>('[data-worker-dither="3"]');
  const workerDither5 = root.querySelector<HTMLCanvasElement>('[data-worker-dither="5"]');
  const workerSparkPath = root.querySelector<SVGPathElement>("[data-worker-spark-path]");
  const workerSparkDot = root.querySelector<SVGCircleElement>("[data-worker-spark-dot]");
  let workerSparkLen = 0;
  const ensureSparkLen = (): number => {
    if (workerSparkLen > 0) return workerSparkLen;
    if (workerSparkPath) {
      const measured = workerSparkPath.getTotalLength();
      workerSparkLen = measured > 0 ? measured : 210;
      workerSparkPath.style.strokeDasharray = `${workerSparkLen}`;
    } else {
      workerSparkLen = 210;
    }
    return workerSparkLen;
  };

  // --- Tab 3: SECURITY elements ---
  const secBox = root.querySelector<HTMLElement>("[data-sec-box]");
  const secIngress = root.querySelector<HTMLElement>("[data-sec-ingress]");
  const secIngressLabel = root.querySelector<HTMLElement>("[data-sec-ingress-label]");
  const secIngressLine = root.querySelector<HTMLElement>("[data-sec-ingress-line]");
  const secIngressFill = root.querySelector<HTMLElement>("[data-sec-ingress-fill]");
  const secIngressPulse = root.querySelector<HTMLElement>("[data-sec-ingress-pulse]");
  const secGate = root.querySelector<HTMLElement>("[data-sec-gate]");
  const secGateMeta = root.querySelector<HTMLElement>("[data-sec-gate-meta]");
  const secVm = root.querySelector<HTMLElement>("[data-sec-vm]");
  const secGridCanvas = root.querySelector<HTMLCanvasElement>("[data-sec-grid]");
  const secEgress = root.querySelector<HTMLElement>("[data-sec-egress]");
  const secEgressProbe = root.querySelector<HTMLElement>("[data-sec-egress-probe]");
  const secBlockIcon = root.querySelector<HTMLElement>("[data-sec-block-icon]");
  const secAudit = root.querySelector<HTMLElement>("[data-sec-audit]");

  // --- Tab 4: FINANCIAL elements ---
  const finRevealRect = root.querySelector<SVGRectElement>("[data-fin-reveal-rect]");
  const finDotsGroup = root.querySelector<SVGGElement>("[data-fin-dots]");
  const finCursor = root.querySelector<SVGRectElement>("[data-fin-cursor]");
  const finPeak = root.querySelector<SVGGElement>("[data-fin-peak]");
  const finHeadVal = root.querySelector<HTMLElement>("[data-fin-head-val]");
  const finRows = Array.from(root.querySelectorAll<HTMLElement>("[data-fin-row]"));
  const finVals = Array.from(root.querySelectorAll<HTMLElement>("[data-fin-val]"));
  const finBadge = root.querySelector<HTMLElement>("[data-fin-badge]");

  if (finDotsGroup) {
    buildFinancialHalftoneDots(finDotsGroup);
  }

  // --- Shared controller state ---
  const reducedMotionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let activePanelId: PanelId = "panel-coding";
  const initialVisiblePanel = root.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
  if (
    initialVisiblePanel &&
    (initialVisiblePanel.id === "panel-coding" ||
      initialVisiblePanel.id === "panel-parallel" ||
      initialVisiblePanel.id === "panel-security" ||
      initialVisiblePanel.id === "panel-financial")
  ) {
    activePanelId = initialVisiblePanel.id;
  }

  let isInView = false;
  let isDocumentHidden = document.hidden;
  let isUserPaused = reducedMotionMq.matches;
  let userOverrideReducedMotion = false;
  let elapsedMs = 0;
  let lastFrameTs = 0;
  let rafId = 0;

  // Uptime starts at 04:39:52 (matching reference)
  let uptimeSeconds = 4 * 3600 + 39 * 60 + 52;
  let uptimeAccumMs = 0;

  const shouldRun = (): boolean =>
    isInView &&
    !isDocumentHidden &&
    !isUserPaused &&
    (!reducedMotionMq.matches || userOverrideReducedMotion);

  const syncControlUI = (): void => {
    const effectivelyPaused = isUserPaused || (reducedMotionMq.matches && !userOverrideReducedMotion);
    root.dataset.sdkPaused = String(effectivelyPaused);
    root.dataset.sdkInview = String(isInView);
    root.dataset.sdkPlaying = String(shouldRun());

    for (const btn of toggleBtns) {
      btn.setAttribute("aria-pressed", String(effectivelyPaused));
      const label = effectivelyPaused ? "Play animation" : "Pause animation";
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    }
  };

  const renderUptime = (): void => {
    const text = formatUptime(uptimeSeconds);
    for (const el of uptimeEls) {
      el.textContent = text;
    }
  };

  const triggerCodeCascade = (panelId: PanelId): void => {
    for (const p of panels) {
      if (p.id !== panelId) {
        p.classList.remove("is-cascading");
      }
    }
    if (reducedMotionMq.matches) return;
    const panel = panels.find((p) => p.id === panelId);
    if (panel) {
      panel.classList.remove("is-cascading");
      // Force reflow so the CSS stagger cascade replays cleanly on every switch/replay
      void panel.offsetWidth;
      panel.classList.add("is-cascading");
    }
    if (heading) {
      heading.classList.remove("is-heading-swap");
      void heading.offsetWidth;
      heading.classList.add("is-heading-swap");
    }
  };

  // ==================== TAB 1: CODING ====================
  const renderCoding = (ms: number): void => {
    let lastVisibleIndex = -1;
    for (let i = 0; i < codingLines.length; i++) {
      const line = codingLines[i];
      const threshold = codingLineSchedule[i] ?? i * 380;
      const visible = ms >= threshold;
      line.classList.toggle("is-revealed", visible);
      line.classList.toggle("is-hidden", !visible);
      if (visible) lastVisibleIndex = i;
    }

    if (codingCursor) {
      const targetLine = codingLines[Math.max(0, lastVisibleIndex)];
      if (targetLine && codingCursor.parentElement !== targetLine) {
        targetLine.appendChild(codingCursor);
      }
      codingCursor.style.visibility = lastVisibleIndex >= 0 ? "visible" : "hidden";
    }

    // Halftone sweep synchronized with terminal build (250ms -> 3500ms), then 2.0s hold
    const sweepProgress = easeOutCubic((ms - 250) / 3250);
    if (codingCardContent) {
      const revealClip = clamp01((sweepProgress - 0.02) / 0.92);
      codingCardContent.style.setProperty("--reveal", revealClip.toFixed(4));
    }
    if (codingDitherCanvas) {
      drawHalftoneSweep(codingDitherCanvas, sweepProgress, ms / 1000, 5);
    }
  };

  // ==================== TAB 2: PARALLEL ====================
  const setTileMode = (
    tile: HTMLElement | undefined,
    mode: "running" | "merged" | "boot" | "queued",
    stateText: string,
    branchText: string,
  ): void => {
    if (!tile) return;
    tile.classList.toggle("worker-tile--merged", mode === "merged");
    tile.classList.toggle("worker-tile--boot", mode === "boot" || mode === "queued");
    tile.classList.toggle("worker-tile--queued", mode === "queued");
    tile.classList.toggle("worker-tile--running", mode === "running");

    const stateEl = tile.querySelector<HTMLElement>("[data-worker-state]");
    if (stateEl && stateEl.textContent !== stateText) {
      stateEl.textContent = stateText;
    }
    const branchEl = tile.querySelector<HTMLElement>("[data-worker-branch]");
    if (branchEl && branchEl.textContent !== branchText) {
      branchEl.textContent = branchText;
    }
  };

  const renderParallel = (ms: number): void => {
    const tSec = ms / 1000;

    // Tile 0 (B7F2Q · feat/checkout): RUN · 4M -> RUN · 5M -> MERGED at 3.4s
    const tile0 = workerTiles[0];
    if (tile0) {
      const merged0 = ms >= 3400;
      const runLabel0 = ms >= 1700 ? "RUN · 5M" : "RUN · 4M";
      setTileMode(tile0, merged0 ? "merged" : "running", merged0 ? "MERGED" : runLabel0, "feat/checkout");

      const bar0 = tile0.querySelector<HTMLElement>('[data-worker-bar="0"]');
      const bar1 = tile0.querySelector<HTMLElement>('[data-worker-bar="1"]');
      if (bar0 && bar1) {
        const p = clamp01(ms / 3400);
        const w0 = merged0 ? 84 : Math.round(58 + p * 26);
        const w1 = merged0 ? 68 : Math.round(44 + Math.sin(tSec * 2.4) * 5 + p * 22);
        bar0.style.inlineSize = `${w0}%`;
        bar1.style.inlineSize = `${w1}%`;
      }
    }

    // Tile 1 (X3N8D · feat/billing): MERGED steady with subtle active diff cell pulse
    const tile1 = workerTiles[1];
    if (tile1) {
      setTileMode(tile1, "merged", "MERGED", "feat/billing");
      const diff0 = tile1.querySelector<HTMLElement>('[data-worker-diff="0"]');
      const diff1 = tile1.querySelector<HTMLElement>('[data-worker-diff="1"]');
      const pulsePhase = Math.floor(ms / 1100) % 2;
      diff0?.classList.toggle("is-pulsing", pulsePhase === 0);
      diff1?.classList.toggle("is-pulsing", pulsePhase === 1);
    }

    // Tile 2 (K9M1P · feat/refactor): RUN · 8M (code lines step) -> MERGED at 2.0s
    const tile2 = workerTiles[2];
    if (tile2) {
      const merged2 = ms >= 2000;
      setTileMode(tile2, merged2 ? "merged" : "running", merged2 ? "MERGED" : "RUN · 8M", "feat/refactor");
      const codeLines = Array.from(tile2.querySelectorAll<HTMLElement>("[data-worker-code]"));
      const activeLineIdx = merged2 ? -1 : Math.floor(ms / 620) % 3;
      for (let i = 0; i < codeLines.length; i++) {
        codeLines[i].classList.toggle("is-active-step", i === activeLineIdx);
      }
    }

    // Tile 3 (E5V0J · feat/index): BOOT (0..1.5s dither) -> RUN · 0M (1.5..4.0s) -> MERGED (4.0s+)
    const tile3 = workerTiles[3];
    if (tile3) {
      const idxFills = Array.from(tile3.querySelectorAll<HTMLElement>("[data-worker-index]"));
      if (ms < 1500) {
        setTileMode(tile3, "boot", "BOOT", "PROVISIONING...");
        const bootWidths = [28, 22, 18];
        for (let i = 0; i < idxFills.length; i++) {
          idxFills[i].style.inlineSize = `${bootWidths[i] ?? 24}%`;
        }
        if (workerDither3) {
          drawHalftoneSweep(workerDither3, easeOutCubic(ms / 1500), tSec, 4);
        }
      } else {
        const merged3 = ms >= 4000;
        setTileMode(tile3, merged3 ? "merged" : "running", merged3 ? "MERGED" : "RUN · 0M", "feat/index");
        const runP = clamp01((ms - 1500) / 2500);
        const rowOffsets = [0, 0.14, 0.28];
        for (let i = 0; i < idxFills.length; i++) {
          const localP = easeOutCubic(clamp01((runP - (rowOffsets[i] ?? 0)) / 0.72));
          const pct = merged3 ? 100 : Math.round(24 + localP * 76);
          idxFills[i].style.inlineSize = `${pct}%`;
        }
        if (workerDither3) {
          drawHalftoneSweep(workerDither3, 1, tSec, 4);
        }
      }
    }

    // Tile 4 (Q8C4Y · exp/backtest): RUN · 3M -> progressive stepped sparkline draw (0.15s..3.8s)
    const tile4 = workerTiles[4];
    if (tile4) {
      const runLabel4 = ms >= 2800 ? "RUN · 4M" : "RUN · 3M";
      setTileMode(tile4, "running", runLabel4, "exp/backtest");
      const sparkP = easeOutCubic(clamp01((ms - 150) / 3650));
      if (workerSparkPath) {
        const len = ensureSparkLen();
        workerSparkPath.style.strokeDashoffset = `${len * (1 - sparkP)}`;
        if (workerSparkDot) {
          const pt = workerSparkPath.getPointAtLength(len * sparkP);
          workerSparkDot.setAttribute("cx", pt.x.toFixed(1));
          workerSparkDot.setAttribute("cy", pt.y.toFixed(1));
        }
      }
    }

    // Tile 5 (Z1H7S · exp/cache): QUEUED (0..1.3s) -> BOOT + dither (1.3..3.9s) -> RUN · 0M (3.9s+)
    const tile5 = workerTiles[5];
    if (tile5) {
      const idEl = tile5.querySelector<HTMLElement>("[data-worker-id]");
      const awaitingEl = tile5.querySelector<HTMLElement>("[data-worker-awaiting]");
      const cacheBars = tile5.querySelector<HTMLElement>("[data-worker-cache-bars]");

      if (ms < 1300) {
        if (idEl) idEl.textContent = "—";
        setTileMode(tile5, "queued", "QUEUED", "AWAITING TASK");
        awaitingEl?.classList.add("is-visible");
        cacheBars?.classList.remove("is-visible");
        if (workerDither5) drawHalftoneSweep(workerDither5, 1, tSec, 4);
      } else if (ms < 3900) {
        if (idEl) idEl.textContent = "Z1H7S";
        setTileMode(tile5, "boot", "BOOT", "PROVISIONING...");
        awaitingEl?.classList.remove("is-visible");
        cacheBars?.classList.add("is-visible");
        if (workerDither5) {
          drawHalftoneSweep(workerDither5, easeOutCubic((ms - 1300) / 2600), tSec, 4);
        }
      } else {
        if (idEl) idEl.textContent = "Z1H7S";
        setTileMode(tile5, "running", "RUN · 0M", "exp/cache");
        awaitingEl?.classList.remove("is-visible");
        cacheBars?.classList.add("is-visible");
        if (workerDither5) drawHalftoneSweep(workerDither5, 1, tSec, 4);
      }
    }
  };

  // ==================== TAB 3: SECURITY ====================
  const renderSecurity = (ms: number): void => {
    const tSec = ms / 1000;

    // Stage 1 (0.00s..0.45s): ONLY central SEALED · MICROVM box is visible.
    // Stage 2 (0.45s..0.90s): Outer dashed host-isolation VPC frame + header labels fade in.
    const frameOpacity = easeOutCubic(clamp01((ms - 450) / 450));
    if (secBox) {
      secBox.style.setProperty("--sec-frame-opacity", frameOpacity.toFixed(3));
    }

    // Stage 3 (0.90s..1.60s): INGRESS · 443 fades in, emerald line physically draws left-to-right
    // through the HMAC · VSOCK gate into SEALED · MICROVM's left wall.
    const ingressLabelOpacity = easeOutCubic(clamp01((ms - 900) / 220));
    if (secIngressLabel) {
      secIngressLabel.style.opacity = ingressLabelOpacity.toFixed(3);
    }

    const lineTrackOpacity = easeOutCubic(clamp01((ms - 900) / 180));
    if (secIngressLine) {
      secIngressLine.style.opacity = lineTrackOpacity.toFixed(3);
    }

    const rawLineP = clamp01((ms - 900) / 650);
    // Gentle ease-out so the line crosses the 52% gate node right at ~1.18s and touches the VM wall at 1.55s
    const lineDrawP = 0.62 * rawLineP + 0.38 * (1 - (1 - rawLineP) * (1 - rawLineP));
    if (secIngressFill) {
      secIngressFill.style.transform = `translateY(-50%) scaleX(${lineDrawP.toFixed(4)})`;
    }

    // Leading-edge bright square packet during initial draw (0.90s..1.58s) + subtle repeat pulse during Hold (4.15s..4.85s)
    if (secIngressPulse) {
      if (ms >= 900 && ms <= 1600) {
        const fadeOut = ms > 1520 ? clamp01(1 - (ms - 1520) / 80) : 1;
        secIngressPulse.style.opacity = fadeOut.toFixed(3);
        secIngressPulse.style.left = `${(lineDrawP * 100).toFixed(1)}%`;
      } else if (ms >= 4150 && ms <= 4850) {
        const repeatP = clamp01((ms - 4150) / 700);
        const envelope = Math.sin(repeatP * Math.PI);
        secIngressPulse.style.opacity = (envelope * 0.85).toFixed(3);
        secIngressPulse.style.left = `${(repeatP * 100).toFixed(1)}%`;
      } else {
        secIngressPulse.style.opacity = "0";
      }
    }

    // Gate illuminates crisp emerald as the drawing line hits the gate (~1.15s)
    const gateLit = ms >= 1150;
    secGate?.classList.toggle("is-verified", gateLit);
    secIngress?.classList.toggle("is-verified", gateLit);

    const gateMetaOpacity = easeOutCubic(clamp01((ms - 1150) / 260));
    if (secGateMeta) {
      secGateMeta.style.opacity = gateMetaOpacity.toFixed(3);
    }

    // Simultaneously (1.05s..1.45s): right-side × EGRESS BLOCKED fades cleanly in
    const egressOpacity = easeOutCubic(clamp01((ms - 1050) / 400));
    if (secEgress) {
      secEgress.style.opacity = egressOpacity.toFixed(3);
    }

    // Stage 4 (1.55s..2.68s): Crisp column-by-column dot-matrix sweeps 0% -> 100% left-to-right
    // across the entire SEALED · MICROVM interior, then breathes subtly during Hold.
    const rawSweep = clamp01((ms - 1550) / 1130);
    const sweepProgress = 0.55 * rawSweep + 0.45 * (1 - (1 - rawSweep) * (1 - rawSweep));
    secVm?.classList.toggle("is-sealed-active", ms >= 1550);
    if (secGridCanvas) {
      drawSecurityGrid(secGridCanvas, sweepProgress, tSec);
    }

    // Stage 5 (2.35s..3.25s): Outbound egress probe shoots from VM right wall -> hits × barrier -> flashes EGRESS BLOCKED
    const egressStart = 2350;
    const egressHit = 2750;
    const probeTraveling = ms >= egressStart && ms < egressHit;
    const blockedActive = ms >= egressHit;
    const blockedImpact = ms >= egressHit && ms <= 3250;

    if (secEgressProbe) {
      if (probeTraveling) {
        const p = clamp01((ms - egressStart) / (egressHit - egressStart));
        secEgressProbe.style.opacity = "1";
        secEgressProbe.style.left = `${(-8 + p * 51).toFixed(1)}%`;
      } else if (ms >= egressHit && ms < egressHit + 300) {
        const recoil = clamp01((ms - egressHit) / 300);
        secEgressProbe.style.opacity = (1 - recoil).toFixed(3);
        secEgressProbe.style.left = `${(43 - recoil * 18).toFixed(1)}%`;
      } else {
        secEgressProbe.style.opacity = "0";
      }
    }
    secBlockIcon?.classList.toggle("is-blocked", blockedActive);
    secBlockIcon?.classList.toggle("is-impact", blockedImpact);
    secEgress?.classList.toggle("is-blocked", blockedActive);

    // Bottom MITM L7 INJECT audit strip fades/settles cleanly in (2.65s..3.20s)
    const auditP = easeOutCubic(clamp01((ms - 2650) / 550));
    if (secAudit) {
      secAudit.style.opacity = auditP.toFixed(3);
      secAudit.style.transform = `translateY(${((1 - auditP) * 4).toFixed(2)}px)`;
    }
    secAudit?.classList.toggle("is-verified", ms >= 2850);
  };

  // ==================== TAB 4: FINANCIAL ====================
  const renderFinancial = (ms: number): void => {
    // 0..420ms sim (0..494ms real at 0.85x): clean axes + cursor poised at (JAN, 0%) while frame settles
    // 420..2820ms sim: stepped equity curve + vertical halftone dot-matrix draws smoothly left-to-right
    const curveP = easeOutCubic(clamp01((ms - 420) / 2400));
    const headX = 36 + curveP * (434 - 36);
    const headY = getEquityYAtX(headX);
    const revealWidth =
      curveP >= 0.999 ? 402 : curveP > 0 ? Math.max(0, headX - 35 - 1.1) : 0;

    if (finRevealRect) {
      finRevealRect.setAttribute("width", revealWidth.toFixed(1));
    }
    if (finCursor) {
      finCursor.setAttribute("x", (headX - 2.25).toFixed(2));
      finCursor.setAttribute("y", (headY - 2.25).toFixed(2));
      finCursor.style.opacity = "1";
    }

    // Header live return ticks up with curve
    const livePnl = curveP * 12.4;
    if (finHeadVal) {
      finHeadVal.textContent = `+${livePnl.toFixed(1)}%`;
    }

    // Peak callout badge pops in once curve hits peak (~2.65s sim)
    const peakVisible = ms >= 2650;
    finPeak?.classList.toggle("is-visible", peakVisible);

    // Right-side BACKTEST · RESULTS metric rows reveal sequentially + count up
    const rowStarts = [1650, 1970, 2290, 2610, 2930];
    for (let i = 0; i < finRows.length; i++) {
      const row = finRows[i];
      const start = rowStarts[i] ?? 1650 + i * 320;
      const visible = ms >= start;
      row.classList.toggle("is-revealed", visible);
      row.classList.toggle("is-hidden", !visible);

      const valEl = finVals[i];
      if (!valEl) continue;
      const numP = easeOutCubic(clamp01((ms - start) / 620));
      if (i === 0) {
        valEl.textContent = (1.84 * numP).toFixed(2);
      } else if (i === 1) {
        valEl.textContent = `-${(4.2 * numP).toFixed(1)}%`;
      } else if (i === 2) {
        valEl.textContent = `${(61.3 * numP).toFixed(1)}%`;
      } else if (i === 3) {
        valEl.textContent = formatTrades(1204 * numP);
      } else if (i === 4) {
        valEl.textContent = `+${(12.4 * numP).toFixed(1)}%`;
      }
    }

    // COMMIT · VERIFIED badge stamps in cleanly at finale (~3.70s sim), leaving ~2.30s sim readable hold
    const badgeVisible = ms >= 3700;
    finBadge?.classList.toggle("is-stamped", badgeVisible);
    finBadge?.classList.toggle("is-hidden", !badgeVisible);
  };

  // ==================== DISPATCH ====================
  const renderPanel = (panelId: PanelId, ms: number): void => {
    if (panelId === "panel-coding") {
      renderCoding(ms);
    } else if (panelId === "panel-parallel") {
      renderParallel(ms);
    } else if (panelId === "panel-security") {
      renderSecurity(ms);
    } else if (panelId === "panel-financial") {
      renderFinancial(ms);
    }
  };

  const renderFinalState = (panelId: PanelId): void => {
    if (panelId === "panel-coding") {
      renderCoding(4800);
    } else if (panelId === "panel-parallel") {
      renderParallel(4800);
    } else if (panelId === "panel-security") {
      renderSecurity(3600);
      if (secGridCanvas) drawSecurityGrid(secGridCanvas, 1, 0);
    } else if (panelId === "panel-financial") {
      renderFinancial(4800);
    }
  };

  const stopLoop = (): void => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrameTs = 0;
  };

  const tick = (now: number): void => {
    if (!shouldRun()) {
      stopLoop();
      return;
    }

    if (lastFrameTs === 0) {
      lastFrameTs = now;
    }
    const dt = Math.min(now - lastFrameTs, 100);
    lastFrameTs = now;

    elapsedMs += dt * MOTION_SPEED;
    const cycle = CYCLE_DURATION_MS[activePanelId];
    if (elapsedMs >= cycle) {
      // Auto-advance sequentially: CODING -> PARALLEL -> SECURITY -> FINANCIAL -> CODING
      const currentIdx = PANEL_ORDER.indexOf(activePanelId);
      const nextPanelId = PANEL_ORDER[(currentIdx + 1) % PANEL_ORDER.length];
      elapsedMs = 0;
      activePanelId = nextPanelId;

      if (options?.onAdvance) {
        options.onAdvance(nextPanelId);
      } else {
        triggerCodeCascade(nextPanelId);
      }
    }

    uptimeAccumMs += dt;
    if (uptimeAccumMs >= 1000) {
      const steps = Math.floor(uptimeAccumMs / 1000);
      uptimeSeconds += steps;
      uptimeAccumMs -= steps * 1000;
      renderUptime();
    }

    renderPanel(activePanelId, elapsedMs);
    rafId = requestAnimationFrame(tick);
  };

  const syncPlayback = (): void => {
    syncControlUI();
    if (shouldRun()) {
      if (!rafId) {
        lastFrameTs = 0;
        renderPanel(activePanelId, elapsedMs);
        rafId = requestAnimationFrame(tick);
      }
    } else {
      stopLoop();
      if (reducedMotionMq.matches && !userOverrideReducedMotion) {
        renderFinalState(activePanelId);
      }
    }
  };

  // --- Wire Pause/Play button across all 4 panels ---
  for (const btn of toggleBtns) {
    btn.addEventListener("click", () => {
      const currentlyPaused =
        isUserPaused || (reducedMotionMq.matches && !userOverrideReducedMotion);
      if (currentlyPaused) {
        isInView = true;
        isUserPaused = false;
        userOverrideReducedMotion = true;
        if (elapsedMs === 0) {
          renderPanel(activePanelId, 0);
        }
      } else {
        isUserPaused = true;
      }
      syncPlayback();
    });
  }

  // --- Viewport observer ---
  let hasStartedOnce = false;
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextInView = entry.isIntersecting;
        if (nextInView === isInView) return;
        isInView = nextInView;

        if (isInView && !hasStartedOnce) {
          hasStartedOnce = true;
          elapsedMs = 0;
        }
        syncPlayback();
      },
      { threshold: 0.12 },
    );
    io.observe(section);
  } else {
    isInView = true;
  }

  // --- Tab visibility pause/resume ---
  document.addEventListener("visibilitychange", () => {
    isDocumentHidden = document.hidden;
    syncPlayback();
  });

  // --- Reduced motion preference changes ---
  reducedMotionMq.addEventListener("change", () => {
    if (reducedMotionMq.matches) {
      userOverrideReducedMotion = false;
      isUserPaused = true;
    } else {
      isUserPaused = false;
    }
    syncPlayback();
  });

  // --- Keep canvases crisp on resize while paused ---
  if ("ResizeObserver" in window) {
    const panelsContainer = root.querySelector<HTMLElement>(".sdk-panels");
    if (panelsContainer) {
      const ro = new ResizeObserver(() => {
        if (!shouldRun()) {
          if (reducedMotionMq.matches && !userOverrideReducedMotion) {
            renderFinalState(activePanelId);
          } else {
            renderPanel(activePanelId, elapsedMs);
          }
        }
      });
      ro.observe(panelsContainer);
    }
  }

  // Initial render
  renderUptime();
  if (reducedMotionMq.matches) {
    renderFinalState(activePanelId);
  } else {
    renderPanel(activePanelId, 0);
  }
  syncControlUI();

  return {
    setActivePanel(panelId: string, panelOptions?: { triggerCascade?: boolean }): void {
      if (
        panelId !== "panel-coding" &&
        panelId !== "panel-parallel" &&
        panelId !== "panel-security" &&
        panelId !== "panel-financial"
      ) {
        return;
      }

      activePanelId = panelId;
      elapsedMs = 0;

      if (panelOptions?.triggerCascade !== false) {
        triggerCodeCascade(panelId);
      }

      if (shouldRun()) {
        renderPanel(activePanelId, 0);
      } else {
        renderFinalState(activePanelId);
      }
      syncPlayback();
    },
  };
}
