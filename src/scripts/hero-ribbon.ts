const SVG_NS = "http://www.w3.org/2000/svg";

export type NodeId = "fork" | "checkpoint" | "merge" | "isolate";

export interface HeroRibbonOptions {
  /** Hold ambient filament loop paused until `start()` is called (used during first-load intro). */
  startPaused?: boolean;
}

export interface HeroRibbonController {
  /** Starts ambient filament playback, optionally fading `<g class="hero__pulses">` in smoothly. */
  start: (options?: { fadeInMs?: number }) => void;
  /** Synchronously re-applies current frame or resting state (used right after GSAP revert to avoid 1-frame blink). */
  sync: () => void;
  /** Cached SVG user-unit lengths for all 18 `path[data-strand]` elements. */
  strandLengths: ReadonlyMap<number, number>;
  /** Cached normalized arc position (0..1) of each apex node along its parent strand. */
  nodeArcFractions: ReadonlyMap<NodeId, { strandIndex: number; frac: number }>;
}

interface FilamentLayers {
  tail: SVGPathElement;
  head: SVGPathElement;
  totalLen: number;
}

interface FilamentTrack {
  strandIndex: number;
  layers: FilamentLayers;
  period: number;
  travelDuration: number;
  phaseOffset: number;
  pulseLen: number;
  opacityScale: number;
}

interface ApexNode {
  id: NodeId;
  strandIndex: number;
  apexDist: number;
  ringEl: SVGCircleElement;
  dotEl: SVGCircleElement;
  labelEl: HTMLElement | null;
}

const MOTION_SPEED = 0.85;
const BLOOM_DURATION = 1.25; // seconds for hairline halo ring bloom + dissipation
const PRE_ARRIVAL_WINDOW = 0.14; // seconds before filament head reaches apex dot

// Continuous full-width razor-crisp white filaments across outer arches, inner arches & central trunk
const FILAMENT_CONFIGS: ReadonlyArray<{
  strandIndex: number;
  period: number;
  travelDuration: number;
  phaseOffset: number;
  pulseLen: number;
  headWidth: number;
  tailWidth: number;
  opacityScale: number;
}> = [
  // Primary top outer strand (0): rides seamlessly left->right over Fork AND Merge apexes
  {
    strandIndex: 0,
    period: 10.0,
    travelDuration: 9.4,
    phaseOffset: 1.55,
    pulseLen: 118,
    headWidth: 1.8,
    tailWidth: 1.25,
    opacityScale: 1.0,
  },
  // Primary bottom outer strand (17): rides seamlessly left->right through Checkpoint AND Isolate apexes
  {
    strandIndex: 17,
    period: 10.0,
    travelDuration: 9.4,
    phaseOffset: 0.95,
    pulseLen: 118,
    headWidth: 1.8,
    tailWidth: 1.25,
    opacityScale: 1.0,
  },
  // Nested inner top arch filament (strand 3)
  {
    strandIndex: 3,
    period: 8.8,
    travelDuration: 7.7,
    phaseOffset: 5.1,
    pulseLen: 104,
    headWidth: 1.55,
    tailWidth: 1.1,
    opacityScale: 0.92,
  },
  // Nested inner bottom arch filament (strand 15)
  {
    strandIndex: 15,
    period: 9.5,
    travelDuration: 8.2,
    phaseOffset: 2.3,
    pulseLen: 104,
    headWidth: 1.55,
    tailWidth: 1.1,
    opacityScale: 0.9,
  },
  // Central trunk filaments (strands 5, 9, 12)
  {
    strandIndex: 5,
    period: 7.1,
    travelDuration: 5.6,
    phaseOffset: 2.9,
    pulseLen: 124,
    headWidth: 1.45,
    tailWidth: 1.0,
    opacityScale: 0.88,
  },
  {
    strandIndex: 9,
    period: 8.3,
    travelDuration: 6.4,
    phaseOffset: 6.1,
    pulseLen: 136,
    headWidth: 1.5,
    tailWidth: 1.05,
    opacityScale: 0.92,
  },
  {
    strandIndex: 12,
    period: 6.7,
    travelDuration: 5.2,
    phaseOffset: 0.8,
    pulseLen: 116,
    headWidth: 1.45,
    tailWidth: 1.0,
    opacityScale: 0.86,
  },
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function easeOutQuad(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv;
}

function positiveMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

function findClosestLength(path: SVGPathElement, totalLen: number, targetX: number, targetY: number): number {
  const steps = 64;
  let bestDist = totalLen * 0.5;
  let bestSq = Number.POSITIVE_INFINITY;

  for (let i = 0; i <= steps; i++) {
    const d = (i / steps) * totalLen;
    const pt = path.getPointAtLength(d);
    const dx = pt.x - targetX;
    const dy = pt.y - targetY;
    const sq = dx * dx + dy * dy;
    if (sq < bestSq) {
      bestSq = sq;
      bestDist = d;
    }
  }

  let lo = Math.max(0, bestDist - totalLen / steps);
  let hi = Math.min(totalLen, bestDist + totalLen / steps);
  for (let iter = 0; iter < 12; iter++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const p1 = path.getPointAtLength(m1);
    const p2 = path.getPointAtLength(m2);
    const sq1 = (p1.x - targetX) ** 2 + (p1.y - targetY) ** 2;
    const sq2 = (p2.x - targetX) ** 2 + (p2.y - targetY) ** 2;
    if (sq1 < sq2) {
      hi = m2;
    } else {
      lo = m1;
    }
  }

  return (lo + hi) * 0.5;
}

function createFilamentLayers(
  container: SVGGElement,
  d: string,
  totalLen: number,
  headWidth: number,
  tailWidth: number
): FilamentLayers {
  const makePath = (className: string, strokeWidth: number): SVGPathElement => {
    const el = document.createElementNS(SVG_NS, "path");
    el.setAttribute("d", d);
    el.setAttribute("class", className);
    el.setAttribute("stroke-width", String(strokeWidth));
    container.appendChild(el);
    return el;
  };

  return {
    tail: makePath("hero__pulse-tail", tailWidth),
    head: makePath("hero__pulse-head", headWidth),
    totalLen,
  };
}

function setSegment(
  el: SVGPathElement,
  totalLen: number,
  segStart: number,
  segEnd: number,
  opacity: number
): void {
  const start = Math.max(0, segStart);
  const end = Math.min(totalLen, segEnd);
  const len = end - start;

  if (len <= 0.6 || opacity <= 0.004) {
    el.style.opacity = "0";
    return;
  }

  el.setAttribute("stroke-dasharray", `${len.toFixed(1)} ${(totalLen + 80).toFixed(1)}`);
  el.setAttribute("stroke-dashoffset", `${(-start).toFixed(1)}`);
  el.style.opacity = opacity.toFixed(3);
}

function hideFilament(layers: FilamentLayers): void {
  layers.tail.style.opacity = "0";
  layers.head.style.opacity = "0";
}

function renderFilament(
  layers: FilamentLayers,
  headPos: number,
  pulseLen: number,
  opacityScale: number
): void {
  const tailPos = headPos - pulseLen;
  if (headPos <= 0 || tailPos >= layers.totalLen) {
    hideFilament(layers);
    return;
  }

  const entryFade = smoothstep(0, pulseLen * 0.4, headPos);
  const exitFade = smoothstep(0, pulseLen * 0.4, layers.totalLen - tailPos);
  const fade = Math.min(entryFade, exitFade) * opacityScale;

  // Razor-crisp bright filament core + subtle tapered wake (no blurry blobs)
  setSegment(layers.tail, layers.totalLen, tailPos, headPos, 0.44 * fade);
  setSegment(layers.head, layers.totalLen, headPos - pulseLen * 0.56, headPos, 0.98 * fade);
}

export function initHeroRibbon(options: HeroRibbonOptions = {}): HeroRibbonController | null {
  const heroCard = document.querySelector<HTMLElement>(".hero__card");
  const svg = heroCard?.querySelector<SVGSVGElement>(".hero__ribbon");
  const pulsesGroup = svg?.querySelector<SVGGElement>(".hero__pulses");
  const toggleBtn = heroCard?.querySelector<HTMLButtonElement>(".hero__motion-toggle");

  if (!heroCard || !svg || !pulsesGroup) return null;

  const strandPaths = new Map<number, { el: SVGPathElement; d: string; totalLen: number }>();
  const strandLengths = new Map<number, number>();
  svg.querySelectorAll<SVGPathElement>("path[data-strand]").forEach((el) => {
    const idx = Number(el.dataset.strand);
    const d = el.getAttribute("d");
    if (!Number.isFinite(idx) || !d) return;
    const totalLen = el.getTotalLength();
    if (!Number.isFinite(totalLen) || totalLen <= 0) return;
    strandPaths.set(idx, { el, d, totalLen });
    strandLengths.set(idx, totalLen);
  });

  const filaments: FilamentTrack[] = [];
  const filamentsByStrand = new Map<number, FilamentTrack[]>();

  for (const cfg of FILAMENT_CONFIGS) {
    const strand = strandPaths.get(cfg.strandIndex);
    if (!strand) continue;

    const track: FilamentTrack = {
      strandIndex: cfg.strandIndex,
      layers: createFilamentLayers(
        pulsesGroup,
        strand.d,
        strand.totalLen,
        cfg.headWidth,
        cfg.tailWidth
      ),
      period: cfg.period,
      travelDuration: cfg.travelDuration,
      phaseOffset: cfg.phaseOffset,
      pulseLen: cfg.pulseLen,
      opacityScale: cfg.opacityScale,
    };

    filaments.push(track);
    const list = filamentsByStrand.get(cfg.strandIndex) ?? [];
    list.push(track);
    filamentsByStrand.set(cfg.strandIndex, list);
  }

  const nodes: ApexNode[] = [];
  const nodeArcFractions = new Map<NodeId, { strandIndex: number; frac: number }>();
  svg.querySelectorAll<SVGGElement>(".hero__node[data-node]").forEach((nodeGroup) => {
    const id = nodeGroup.dataset.node as NodeId | undefined;
    const strandIndex = Number(nodeGroup.dataset.strandIndex);
    const cx = Number(nodeGroup.dataset.cx);
    const cy = Number(nodeGroup.dataset.cy);
    const ringEl = nodeGroup.querySelector<SVGCircleElement>(".hero__node-ring");
    const dotEl = nodeGroup.querySelector<SVGCircleElement>(".hero__node-dot");
    const labelEl = id ? heroCard.querySelector<HTMLElement>(`[data-node-label="${id}"]`) : null;
    const strand = strandPaths.get(strandIndex);

    if (!id || !strand || !ringEl || !dotEl || !Number.isFinite(cx) || !Number.isFinite(cy)) {
      return;
    }

    const apexDist = findClosestLength(strand.el, strand.totalLen, cx, cy);
    nodes.push({ id, strandIndex, apexDist, ringEl, dotEl, labelEl });
    nodeArcFractions.set(id, {
      strandIndex,
      frac: clamp01(apexDist / strand.totalLen),
    });
  });

  if (filaments.length === 0) return null;

  const setNodeRest = (node: ApexNode): void => {
    node.ringEl.setAttribute("r", "5.5");
    node.ringEl.style.opacity = "0";
    node.dotEl.setAttribute("r", "3.1");
    node.dotEl.style.fillOpacity = "0.86";
    if (node.labelEl) {
      node.labelEl.style.setProperty("--node-active", "0");
      node.labelEl.removeAttribute("data-active");
    }
  };

  const renderRestingState = (): void => {
    for (const f of filaments) hideFilament(f.layers);
    for (const node of nodes) setNodeRest(node);
  };

  const renderFrame = (simTime: number): void => {
    // Render all 7 continuous full-width filaments
    for (const f of filaments) {
      const localTime = positiveMod(simTime + f.phaseOffset, f.period);
      if (localTime > f.travelDuration) {
        hideFilament(f.layers);
        continue;
      }
      const progress = localTime / f.travelDuration;
      const headPos = progress * (f.layers.totalLen + f.pulseLen);
      renderFilament(f.layers, headPos, f.pulseLen, f.opacityScale);
    }

    // Trigger each apex node directly when its strand's filament reaches that exact apex
    for (const node of nodes) {
      const strandFilaments = filamentsByStrand.get(node.strandIndex);
      if (!strandFilaments || strandFilaments.length === 0) {
        setNodeRest(node);
        continue;
      }

      let bestRingRadius = 5.5;
      let bestRingOpacity = 0;
      let bestDotBoost = 0;
      let bestLabelActive = 0;

      for (const f of strandFilaments) {
        const localTime = positiveMod(simTime + f.phaseOffset, f.period);
        const totalTravelLen = f.layers.totalLen + f.pulseLen;
        const apexTime = (node.apexDist / totalTravelLen) * f.travelDuration;
        const sinceApex = positiveMod(localTime - apexTime, f.period);
        const untilApex = f.period - sinceApex;

        if (sinceApex <= BLOOM_DURATION) {
          const u = sinceApex / BLOOM_DURATION;

          // Delicate crisp circular halo blooming to ~14.5px radius (~29px dia) & fading smoothly
          const ringRadius = 5.5 + 9.0 * easeOutCubic(u);
          const ringOpacity =
            u < 0.16 ? easeOutQuad(u / 0.16) : Math.pow(1 - (u - 0.16) / 0.84, 1.45);

          const dotBoost =
            u < 0.14
              ? 0.35 + 0.65 * easeOutQuad(u / 0.14)
              : Math.pow(Math.max(0, 1 - (u - 0.14) / 0.66), 1.3);

          const labelActive =
            u < 0.12
              ? 0.35 + 0.65 * easeOutQuad(u / 0.12)
              : u < 0.38
                ? 1
                : Math.pow(Math.max(0, 1 - (u - 0.38) / 0.62), 1.25);

          if (ringOpacity > bestRingOpacity) {
            bestRingOpacity = ringOpacity;
            bestRingRadius = ringRadius;
          }
          if (dotBoost > bestDotBoost) bestDotBoost = dotBoost;
          if (labelActive > bestLabelActive) bestLabelActive = labelActive;
        } else if (untilApex <= PRE_ARRIVAL_WINDOW) {
          const pre = easeOutQuad(1 - untilApex / PRE_ARRIVAL_WINDOW);
          bestDotBoost = Math.max(bestDotBoost, 0.35 * pre);
          bestLabelActive = Math.max(bestLabelActive, 0.35 * pre);
        }
      }

      node.ringEl.setAttribute("r", bestRingRadius.toFixed(2));
      node.ringEl.style.opacity = clamp01(bestRingOpacity).toFixed(3);
      node.dotEl.setAttribute("r", (3.1 + 0.8 * bestDotBoost).toFixed(2));
      node.dotEl.style.fillOpacity = (0.86 + 0.14 * bestDotBoost).toFixed(3);

      if (node.labelEl) {
        node.labelEl.style.setProperty("--node-active", clamp01(bestLabelActive).toFixed(3));
        if (bestLabelActive > 0.25) {
          node.labelEl.setAttribute("data-active", "true");
        } else {
          node.labelEl.removeAttribute("data-active");
        }
      }
    }
  };

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  let simTime = 0;
  let rafId: number | null = null;
  let lastTimestamp: number | null = null;
  let isIntroHolding = Boolean(options.startPaused);
  let isUserPaused = reducedMotionQuery.matches;
  let isInView = true;
  let isPageVisible = !document.hidden;
  let handoffFadeStart: number | null = null;
  let handoffFadeDuration = 0;

  if (isIntroHolding) {
    pulsesGroup.style.opacity = "0";
  }

  const syncToggleButton = (): void => {
    if (!toggleBtn) return;
    toggleBtn.setAttribute("aria-pressed", String(isUserPaused));
    toggleBtn.setAttribute(
      "aria-label",
      isUserPaused ? "Play background animation" : "Pause background animation"
    );
  };

  const stopLoop = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTimestamp = null;
  };

  const tick = (timestamp: number): void => {
    if (lastTimestamp !== null) {
      const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.05) * MOTION_SPEED;
      simTime += dt;
    }
    lastTimestamp = timestamp;

    if (handoffFadeStart !== null) {
      const elapsedSec = (timestamp - handoffFadeStart) / 1000;
      const progress = handoffFadeDuration > 0 ? clamp01(elapsedSec / handoffFadeDuration) : 1;
      if (progress >= 1) {
        pulsesGroup.style.opacity = "";
        handoffFadeStart = null;
      } else {
        pulsesGroup.style.opacity = easeOutCubic(progress).toFixed(3);
      }
    }

    renderFrame(simTime);
    rafId = requestAnimationFrame(tick);
  };

  const updatePlayback = (): void => {
    const shouldRun = !isIntroHolding && !isUserPaused && isInView && isPageVisible;
    if (shouldRun) {
      if (rafId === null) {
        lastTimestamp = null;
        rafId = requestAnimationFrame(tick);
      }
    } else {
      stopLoop();
    }
  };

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      isUserPaused = !isUserPaused;
      syncToggleButton();
      if (!isIntroHolding && !isUserPaused) {
        renderFrame(simTime);
      }
      updatePlayback();
    });
  }

  reducedMotionQuery.addEventListener("change", (event) => {
    isUserPaused = event.matches;
    syncToggleButton();
    if (isIntroHolding) return;
    if (isUserPaused) {
      stopLoop();
      handoffFadeStart = null;
      pulsesGroup.style.opacity = "";
      renderRestingState();
    } else {
      renderFrame(simTime);
      updatePlayback();
    }
  });

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        isInView = entry.isIntersecting;
        updatePlayback();
      },
      { rootMargin: "100px 0px" }
    );
    observer.observe(heroCard);
  }

  document.addEventListener("visibilitychange", () => {
    isPageVisible = !document.hidden;
    updatePlayback();
  });

  const start = (startOpts?: { fadeInMs?: number }): void => {
    if (!isIntroHolding) return;
    isIntroHolding = false;

    if (isUserPaused) {
      pulsesGroup.style.opacity = "";
      renderRestingState();
      return;
    }

    const fadeInMs = startOpts?.fadeInMs ?? 0;
    if (fadeInMs > 0) {
      handoffFadeDuration = fadeInMs / 1000;
      handoffFadeStart = performance.now();
      pulsesGroup.style.opacity = "0";
    } else {
      handoffFadeStart = null;
      handoffFadeDuration = 0;
      pulsesGroup.style.opacity = "";
    }

    renderFrame(simTime);
    updatePlayback();
  };

  const sync = (): void => {
    if (isIntroHolding) return;
    if (isUserPaused) {
      renderRestingState();
    } else {
      renderFrame(simTime);
    }
  };

  syncToggleButton();
  if (!isIntroHolding) {
    if (isUserPaused) {
      renderRestingState();
    } else {
      handoffFadeDuration = 0.24;
      handoffFadeStart = performance.now();
      pulsesGroup.style.opacity = "0";
      renderFrame(simTime);
      updatePlayback();
    }
  }

  return {
    start,
    sync,
    strandLengths,
    nodeArcFractions,
  };
}
