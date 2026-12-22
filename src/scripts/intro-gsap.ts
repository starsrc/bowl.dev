import gsap from "gsap";
import type { HeroRibbonController, NodeId } from "./hero-ribbon";

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_VIEWBOX_W = 1408;
const FAILSAFE_TIMEOUT_MS = 11_000;
const INTRO_SEEN_KEY = "bowl_intro_seen";

const COMET_WAKE_STROKE = "color-mix(in oklab, #FFFFFD 80%, #9FD8AE 20%)";
const COMET_SHEEN_STROKE = "color-mix(in oklab, #FFFFFD 55%, #8FD0A0 45%)";

export interface IntroGsapOptions {
  heroRibbon: HeroRibbonController | null;
}

interface IntroPose {
  x: number;
  y: number;
  scale: number;
}

interface CardClipTarget {
  top: number;
  right: number;
  bottom: number;
  left: number;
  radius: number;
}

interface MeasuredLayout {
  pose: IntroPose;
  clip: CardClipTarget;
  vw: number;
  vh: number;
  restRect: DOMRect;
}

interface LeadStrandSpec {
  idx: number;
  start: number;
  duration: number;
  ease: string;
  leadOpacity: number;
  restOpacity: number;
  isOuter: boolean;
  coreLen: number;
  coreWidth: number;
  coreOpacity: number;
  wakeLen: number;
  wakeWidth: number;
  wakeOpacity: number;
}

interface CometTipLayers {
  core: SVGPathElement;
  wake: SVGPathElement;
  sheen: SVGPathElement | null;
  totalLen: number;
}

// Tier 1 Lead Quartet: central spine horizon (8, 9) + sculptural 4-lobe outer arches (0, 17)
const LEAD_SPECS: ReadonlyArray<LeadStrandSpec> = [
  {
    idx: 8,
    start: 0.16,
    duration: 2.38,
    ease: "sine.inOut",
    leadOpacity: 0.54,
    restOpacity: 0.38,
    isOuter: false,
    coreLen: 62,
    coreWidth: 1.5,
    coreOpacity: 0.82,
    wakeLen: 150,
    wakeWidth: 1.05,
    wakeOpacity: 0.28,
  },
  {
    idx: 9,
    start: 0.24,
    duration: 2.34,
    ease: "sine.inOut",
    leadOpacity: 0.5,
    restOpacity: 0.36,
    isOuter: false,
    coreLen: 58,
    coreWidth: 1.45,
    coreOpacity: 0.78,
    wakeLen: 142,
    wakeWidth: 1.0,
    wakeOpacity: 0.26,
  },
  {
    idx: 0,
    start: 0.3,
    duration: 2.56,
    ease: "sine.inOut",
    leadOpacity: 0.94,
    restOpacity: 0.8,
    isOuter: true,
    coreLen: 74,
    coreWidth: 2.05,
    coreOpacity: 0.98,
    wakeLen: 185,
    wakeWidth: 1.45,
    wakeOpacity: 0.42,
  },
  {
    idx: 17,
    start: 0.36,
    duration: 2.5,
    ease: "sine.inOut",
    leadOpacity: 0.94,
    restOpacity: 0.8,
    isOuter: true,
    coreLen: 74,
    coreWidth: 2.05,
    coreOpacity: 0.98,
    wakeLen: 185,
    wakeWidth: 1.45,
    wakeOpacity: 0.42,
  },
];

// Tier 2 Contour Echoes: trunk rails (4, 13) + inner arch echoes (1, 16)
const TIER2_SPECS: ReadonlyArray<{ idx: number; start: number; duration: number }> = [
  { idx: 4, start: 1.45, duration: 1.65 },
  { idx: 13, start: 1.53, duration: 1.65 },
  { idx: 1, start: 1.62, duration: 1.72 },
  { idx: 16, start: 1.7, duration: 1.72 },
];

// Tier 3 Companion Hairlines ordered symmetrically so stagger: { from: "center" }
// unfurls outward from central core (7, 10 -> 6, 11 -> 5, 12 -> 3, 14 -> 2, 15).
const TIER3_SYMMETRIC_ORDER: ReadonlyArray<number> = [2, 3, 5, 6, 7, 10, 11, 12, 14, 15];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Inverts a monotonic GSAP ease to find exact normalized time p where ease(p) === targetProgress. */
function solveEaseTime(easeName: string, targetProgress: number): number {
  const easeFn = gsap.parseEase(easeName);
  const target = clamp01(targetProgress);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    if (easeFn(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

/** Finds exact normalized arc-length fraction (0..1) of the closest point to (tx, ty) on a path. */
function findClosestArcFraction(
  path: SVGPathElement,
  totalLen: number,
  targetX: number,
  targetY: number
): number {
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
  for (let iter = 0; iter < 10; iter++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const p1 = path.getPointAtLength(m1);
    const p2 = path.getPointAtLength(m2);
    const sq1 = (p1.x - targetX) ** 2 + (p1.y - targetY) ** 2;
    const sq2 = (p2.x - targetX) ** 2 + (p2.y - targetY) ** 2;
    if (sq1 < sq2) hi = m2;
    else lo = m1;
  }

  return clamp01(((lo + hi) * 0.5) / Math.max(1, totalLen));
}

function measureScrollbarWidth(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:-9999px;width:100px;height:100px;overflow-y:scroll;visibility:hidden;pointer-events:none;";
  document.body.appendChild(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return Math.max(0, width);
}

function measureLayout(heroCard: HTMLElement, heroVisual: HTMLElement): MeasuredLayout {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const restRect = heroVisual.getBoundingClientRect();
  const cardRect = heroCard.getBoundingClientRect();
  const radius = parseFloat(getComputedStyle(heroCard).borderTopLeftRadius) || 18;

  const isMobile = vw <= 767;
  const scaleToWidth = vw / Math.max(1, restRect.width);
  const scaleToHeightCap = (vh * 0.78) / Math.max(1, restRect.height);

  // Mobile boosts ribbon presence (1.16-1.22x) while keeping all 4 apexes (24%-76%) safely inside bezels;
  // Desktop/Tablet spans edge-to-edge (capped at 1.32x on ultra-wide monitors).
  const rawScale = isMobile
    ? Math.min(Math.max(1.16, scaleToWidth), 1.22)
    : Math.min(scaleToWidth, 1.32);
  const scale = Math.min(rawScale, scaleToHeightCap);

  const restCx = restRect.left + restRect.width * 0.5;
  const restCy = restRect.top + restRect.height * 0.5;
  const opticalCenterY = vh * (isMobile ? 0.47 : 0.485);

  return {
    pose: {
      x: vw * 0.5 - restCx,
      y: opticalCenterY - restCy,
      scale,
    },
    clip: {
      top: Math.max(0, cardRect.top),
      right: Math.max(0, vw - cardRect.right),
      bottom: vh - cardRect.bottom,
      left: Math.max(0, cardRect.left),
      radius,
    },
    vw,
    vh,
    restRect,
  };
}

function setTipSegment(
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

function createCometTip(
  container: SVGGElement,
  d: string,
  totalLen: number,
  spec: LeadStrandSpec
): CometTipLayers {
  const makePath = (stroke: string, strokeWidth: number): SVGPathElement => {
    const el = document.createElementNS(SVG_NS, "path");
    el.setAttribute("d", d);
    el.setAttribute("fill", "none");
    el.setAttribute("stroke", stroke);
    el.setAttribute("stroke-width", String(strokeWidth));
    el.setAttribute("stroke-linecap", "round");
    el.style.opacity = "0";
    el.style.pointerEvents = "none";
    container.appendChild(el);
    return el;
  };

  // Paint order: whisper specular sheen -> mint-paper wake -> razor-crisp paper core
  const sheen = spec.isOuter ? makePath(COMET_SHEEN_STROKE, 5.5) : null;
  const wake = makePath(COMET_WAKE_STROKE, spec.wakeWidth);
  const core = makePath("var(--color-paper)", spec.coreWidth);

  return { core, wake, sheen, totalLen };
}

function renderCometTip(
  tip: CometTipLayers,
  spec: LeadStrandSpec,
  progress: number,
  intensityScale = 1
): void {
  const headPos = progress * tip.totalLen;
  const entryFade = smoothstep(0, 56, headPos);
  const exitFade = smoothstep(1.0, 0.87, progress);
  const fade = entryFade * exitFade * intensityScale;

  if (fade <= 0.004 || headPos <= 0.8) {
    tip.core.style.opacity = "0";
    tip.wake.style.opacity = "0";
    if (tip.sheen) tip.sheen.style.opacity = "0";
    return;
  }

  if (tip.sheen) {
    setTipSegment(tip.sheen, tip.totalLen, headPos - 56, headPos, 0.14 * fade);
  }
  setTipSegment(tip.wake, tip.totalLen, headPos - spec.wakeLen, headPos, spec.wakeOpacity * fade);
  setTipSegment(tip.core, tip.totalLen, headPos - spec.coreLen, headPos, spec.coreOpacity * fade);
}

function renderBridgeSheen(
  tip: CometTipLayers,
  progress: number,
  peakOpacity: number
): void {
  const pulseLen = 148;
  const headPos = progress * (tip.totalLen + pulseLen);
  const tailPos = headPos - pulseLen;

  if (headPos <= 0 || tailPos >= tip.totalLen) {
    tip.core.style.opacity = "0";
    tip.wake.style.opacity = "0";
    if (tip.sheen) tip.sheen.style.opacity = "0";
    return;
  }

  const entryFade = smoothstep(0, pulseLen * 0.45, headPos);
  const exitFade = smoothstep(0, pulseLen * 0.45, tip.totalLen - tailPos);
  const fade = Math.min(entryFade, exitFade) * peakOpacity;

  if (tip.sheen) {
    setTipSegment(tip.sheen, tip.totalLen, headPos - 64, headPos, 0.11 * fade);
  }
  setTipSegment(tip.wake, tip.totalLen, tailPos, headPos, 0.42 * fade);
  setTipSegment(tip.core, tip.totalLen, headPos - pulseLen * 0.52, headPos, 0.92 * fade);
}

export function initIntroGsap(options: IntroGsapOptions): void {
  const html = document.documentElement;
  const overlay = document.getElementById("intro-overlay");
  const introStage = overlay?.querySelector<HTMLElement>(".intro-stage");
  const atmosphereEl = overlay?.querySelector<HTMLElement>(".intro-atmosphere");
  const heroCard = document.querySelector<HTMLElement>(".hero__card");
  const heroVisual = heroCard?.querySelector<HTMLElement>(".hero__visual");
  const heroRibbon = heroVisual?.querySelector<SVGSVGElement>(".hero__ribbon");
  const pulsesGroup = heroRibbon?.querySelector<SVGGElement>(".hero__pulses");

  const { heroRibbon: ribbonController } = options;

  let handedOff = false;
  const handoff = (fadeInMs = 800): void => {
    if (handedOff) return;
    handedOff = true;
    ribbonController?.start({ fadeInMs });
  };

  const abortImmediately = (): void => {
    html.classList.remove(
      "is-intro-active",
      "is-intro-ready",
      "is-intro-interactive",
      "is-intro-unlocked"
    );
    html.style.paddingRight = "";
    overlay?.remove();
    handoff(0);
  };

  let seen = false;
  try {
    seen = localStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    // Ignore storage errors (e.g., restricted/private browsing)
  }

  if (
    seen ||
    !html.classList.contains("is-intro-active") ||
    !overlay ||
    !introStage ||
    !heroCard ||
    !heroVisual ||
    !heroRibbon ||
    !pulsesGroup
  ) {
    abortImmediately();
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion || window.location.hash || document.hidden) {
    abortImmediately();
    return;
  }

  // Compensate classic non-overlay scrollbars BEFORE measuring DOM rects (0.0px layout shift on unlock)
  const sbw = measureScrollbarWidth();
  if (sbw > 0) {
    html.style.paddingRight = `${sbw}px`;
  }

  // Guard against browser-restored scroll positions far down the page
  const initialCardRect = heroCard.getBoundingClientRect();
  if (window.scrollY > 40 || initialCardRect.bottom < 120) {
    abortImmediately();
    return;
  }

  // Gather real 18 strands and cached lengths from hero-ribbon.ts (fallback to getTotalLength)
  const strandMap = new Map<
    number,
    { el: SVGPathElement; len: number; dashLen: number; restOpacity: number; d: string }
  >();
  heroRibbon.querySelectorAll<SVGPathElement>("path[data-strand]").forEach((el) => {
    const idx = Number(el.dataset.strand);
    const d = el.getAttribute("d");
    if (!Number.isFinite(idx) || !d) return;
    const len = ribbonController?.strandLengths.get(idx) ?? el.getTotalLength();
    if (!Number.isFinite(len) || len <= 0) return;
    const restOpacity = parseFloat(el.getAttribute("stroke-opacity") ?? "0.45") || 0.45;
    strandMap.set(idx, {
      el,
      len,
      dashLen: Math.ceil(len) + 2, // +2px Safari/WebKit start-dot guard
      restOpacity,
      d,
    });
  });

  if (strandMap.size === 0) {
    abortImmediately();
    return;
  }

  const microDots = Array.from(
    heroRibbon.querySelectorAll<SVGCircleElement>(":scope > circle[cx][cy]")
  )
    .map((el) => {
      const cx = parseFloat(el.getAttribute("cx") ?? "0") || 0;
      const cy = parseFloat(el.getAttribute("cy") ?? "0") || 0;
      // Top inflection micro-dots (cy < 220) sit on outer strand 0; bottom ones sit on outer strand 17.
      const strandIndex = cy < 220 ? 0 : 17;
      const parentStrand = strandMap.get(strandIndex);
      const frac = parentStrand
        ? findClosestArcFraction(parentStrand.el, parentStrand.len, cx, cy)
        : clamp01(cx / SVG_VIEWBOX_W);
      return { el, cx, cy, strandIndex, frac };
    })
    .sort((a, b) => a.cx - b.cx);

  const apexNodes = Array.from(
    heroRibbon.querySelectorAll<SVGGElement>(".hero__node[data-node]")
  )
    .map((group) => {
      const id = group.dataset.node as NodeId | undefined;
      const strandIndex = Number(group.dataset.strandIndex);
      const ringEl = group.querySelector<SVGCircleElement>(".hero__node-ring");
      const glowEl = group.querySelector<SVGCircleElement>(".hero__node-glow");
      const dotEl = group.querySelector<SVGCircleElement>(".hero__node-dot");
      if (!id || !ringEl || !dotEl) return null;
      const cached = ribbonController?.nodeArcFractions.get(id);
      const cx = Number(group.dataset.cx) || 0;
      const frac = cached ? cached.frac : clamp01(cx / SVG_VIEWBOX_W);
      return { id, strandIndex: cached ? cached.strandIndex : strandIndex, frac, ringEl, glowEl, dotEl };
    })
    .filter((n): n is NonNullable<typeof n> => n !== null);

  const siteHeader = document.querySelector<HTMLElement>(".site-header");
  const navListItems = Array.from(
    document.querySelectorAll<HTMLElement>(".site-header .nav-list > li")
  );
  const headerActions = document.querySelector<HTMLElement>(".site-header__actions");
  const pillRow = heroCard.querySelector<HTMLElement>(".hero__pill-row");
  const pillDot = heroCard.querySelector<HTMLElement>(".hero__pill-dot");
  const heroTitle = heroCard.querySelector<HTMLElement>(".hero__title");
  const titleLines = Array.from(heroCard.querySelectorAll<HTMLElement>(".hero__title-line"));
  const heroSubtitle = heroCard.querySelector<HTMLElement>(".hero__subtitle");
  const heroActions = heroCard.querySelector<HTMLElement>(".hero__actions");
  const motionToggle = heroCard.querySelector<HTMLElement>(".hero__motion-toggle");
  const labelFork = heroCard.querySelector<HTMLElement>(".checkpoint-label--fork");
  const labelCheckpoint = heroCard.querySelector<HTMLElement>(".checkpoint-label--checkpoint");
  const labelMerge = heroCard.querySelector<HTMLElement>(".checkpoint-label--merge");
  const labelIsolate = heroCard.querySelector<HTMLElement>(".checkpoint-label--isolate");

  const mm = gsap.matchMedia();

  mm.add("(prefers-reduced-motion: no-preference)", (context) => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      // Ignore storage errors (e.g., restricted/private browsing)
    }

    gsap.ticker.lagSmoothing(500, 33);

    let finished = false;
    let skipping = false;
    let scrollUnlocked = false;
    let resizeRaf: number | null = null;
    let failsafeTimer: number | null = null;
    let tipsGroup: SVGGElement | null = null;

    const removeTipsGroup = (): void => {
      if (tipsGroup) {
        tipsGroup.remove();
        tipsGroup = null;
      }
    };

    const unlockScrollAndStacking = (): void => {
      if (scrollUnlocked) return;
      scrollUnlocked = true;
      overlay.style.display = "none";
      heroVisual.style.clipPath = "";
      html.classList.add("is-intro-unlocked");
      html.style.paddingRight = "";
    };

    // Single normalized proxy scalar driving BOTH .intro-stage clip-path & .hero__ribbon FLIP glide
    const isMobileInit = window.innerWidth <= 767;
    const stageState = {
      shrink: 0,
      breathX: isMobileInit ? -8 : -16,
      breathScaleY: 0.955,
    };

    let layout = measureLayout(heroCard, heroVisual);

    gsap.set(heroRibbon, { transformOrigin: "50% 52%" });
    const setRibbonX = gsap.quickSetter(heroRibbon, "x", "px");
    const setRibbonY = gsap.quickSetter(heroRibbon, "y", "px");
    const setRibbonScaleX = gsap.quickSetter(heroRibbon, "scaleX");
    const setRibbonScaleY = gsap.quickSetter(heroRibbon, "scaleY");

    const applyStageFrame = (): void => {
      const p = stageState.shrink;
      const inv = 1 - p;

      const top = layout.clip.top * p;
      const right = layout.clip.right * p;
      const bottom = layout.clip.bottom * p;
      const left = layout.clip.left * p;
      const radius = layout.clip.radius * p;
      introStage.style.clipPath = `inset(${top.toFixed(2)}px ${right.toFixed(2)}px ${bottom.toFixed(2)}px ${left.toFixed(2)}px round ${radius.toFixed(2)}px)`;

      // Clip .hero__visual to the exact same shrinking viewport rect (converted to .hero__visual's local restRect)
      // so strands never bleed outside the emerald card onto the white page gutters on any viewport.
      if (!scrollUnlocked) {
        const { restRect, vw, vh } = layout;
        const vTop = top - restRect.top;
        const vRight = restRect.right - vw + right;
        const vBottom = restRect.bottom - vh + bottom;
        const vLeft = left - restRect.left;
        heroVisual.style.clipPath = `inset(${vTop.toFixed(2)}px ${vRight.toFixed(2)}px ${vBottom.toFixed(2)}px ${vLeft.toFixed(2)}px round ${radius.toFixed(2)}px)`;
      }

      const baseScale = 1 + (layout.pose.scale - 1) * inv;
      const breathScaleY = 1 + (stageState.breathScaleY - 1) * inv;
      setRibbonX(layout.pose.x * inv + stageState.breathX * inv);
      setRibbonY(layout.pose.y * inv);
      setRibbonScaleX(baseScale);
      setRibbonScaleY(baseScale * breathScaleY);
    };

    // Prepare initial hidden vector state before flipping is-intro-ready (zero 1-frame flash)
    const leadSpecByIndex = new Map<number, LeadStrandSpec>();
    for (const spec of LEAD_SPECS) {
      leadSpecByIndex.set(spec.idx, spec);
    }

    strandMap.forEach((strand, idx) => {
      const leadSpec = leadSpecByIndex.get(idx);
      gsap.set(strand.el, {
        strokeDasharray: `${strand.dashLen} ${strand.dashLen}`,
        strokeDashoffset: strand.dashLen,
        opacity: leadSpec ? 1 : 0,
        strokeOpacity: leadSpec ? leadSpec.leadOpacity : strand.restOpacity,
      });
    });

    for (const dot of microDots) {
      gsap.set(dot.el, { attr: { r: 0.3 }, opacity: 0 });
    }

    for (const node of apexNodes) {
      gsap.set(node.dotEl, { attr: { r: 0 }, fillOpacity: 0 });
      gsap.set(node.ringEl, { attr: { r: 4.2, "stroke-width": 1.2 }, opacity: 0 });
      if (node.glowEl) {
        gsap.set(node.glowEl, { attr: { r: 2 }, opacity: 0 });
      }
    }

    // Prepare editorial typography masks & pre-reveal states
    if (heroTitle && titleLines.length > 0) {
      gsap.set(heroTitle, { opacity: 1 });
      gsap.set(titleLines, { yPercent: 108, opacity: 0 });
    }
    if (labelFork) gsap.set(labelFork, { "--intro-ty": "8px" });
    if (labelCheckpoint) gsap.set(labelCheckpoint, { "--intro-ty": "-8px" });
    if (labelMerge) gsap.set(labelMerge, { "--intro-ty": "8px" });
    if (labelIsolate) gsap.set(labelIsolate, { "--intro-ty": "-8px" });

    // Inject temporary pure-stroke comet tip group right before .hero__pulses
    tipsGroup = document.createElementNS(SVG_NS, "g");
    tipsGroup.setAttribute("class", "hero__intro-tips");
    tipsGroup.setAttribute("aria-hidden", "true");
    heroRibbon.insertBefore(tipsGroup, pulsesGroup);

    const cometTips = new Map<number, CometTipLayers>();
    for (const spec of LEAD_SPECS) {
      const strand = strandMap.get(spec.idx);
      if (strand && tipsGroup) {
        cometTips.set(spec.idx, createCometTip(tipsGroup, strand.d, strand.len, spec));
      }
    }

    applyStageFrame();
    html.classList.add("is-intro-ready");

    const onResize = (): void => {
      if (finished || resizeRaf !== null) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        if (finished) return;
        layout = measureLayout(heroCard, heroVisual);
        applyStageFrame();
      });
    };

    window.addEventListener("resize", onResize, { passive: true });
    document.fonts?.ready.then(() => {
      if (!finished) {
        layout = measureLayout(heroCard, heroVisual);
        applyStageFrame();
      }
    });

    const detachListeners = (): void => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      overlay.removeEventListener("click", onOverlayClick);
    };

    const cleanupResources = (): void => {
      if (failsafeTimer !== null) {
        window.clearTimeout(failsafeTimer);
        failsafeTimer = null;
      }
      if (resizeRaf !== null) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = null;
      }
      detachListeners();
      removeTipsGroup();
    };

    const completeAndTeardown = (): void => {
      if (finished) return;
      finished = true;
      cleanupResources();
      handoff(800);
      mm.revert();
      heroVisual.style.clipPath = "";
      overlay.remove();
      html.classList.remove(
        "is-intro-active",
        "is-intro-ready",
        "is-intro-interactive",
        "is-intro-unlocked"
      );
      html.style.paddingRight = "";
      ribbonController?.sync();
    };

    // =========================================================================
    // Unified ~6.50s Single-Breath Organic GSAP Master Timeline
    // =========================================================================
    const tl = gsap.timeline({
      defaults: { overwrite: "auto" },
      onComplete: completeAndTeardown,
    });

    // 0.00s → 5.35s: Ambient velvety emerald canopy light inhale & exhale
    if (atmosphereEl) {
      tl.fromTo(
        atmosphereEl,
        { xPercent: -6, yPercent: 2, scale: 0.96, opacity: 0.5 },
        {
          xPercent: 4,
          yPercent: -1.5,
          scale: 1.05,
          opacity: 1.0,
          duration: 3.65,
          ease: "sine.inOut",
        },
        0
      ).to(
        atmosphereEl,
        {
          xPercent: 0,
          yPercent: 0,
          scale: 1.0,
          opacity: 0,
          duration: 1.2,
          ease: "sine.inOut",
        },
        4.15
      );
    }

    // 0.16s → 2.86s: Beat 1 — Tier 1 Lead Quartet (8, 9, 0, 17) left-to-right + tapered comet heads
    for (const spec of LEAD_SPECS) {
      const strand = strandMap.get(spec.idx);
      if (!strand) continue;

      tl.to(
        strand.el,
        {
          strokeDashoffset: 0,
          duration: spec.duration,
          ease: spec.ease,
        },
        spec.start
      );

      // Relax temporary luminous lead sheen smoothly back to native resting stroke-opacity
      tl.to(
        strand.el,
        {
          strokeOpacity: spec.restOpacity,
          duration: 1.05,
          ease: "sine.inOut",
        },
        spec.start + spec.duration - 0.25
      );

      const tip = cometTips.get(spec.idx);
      if (tip) {
        const proxy = { p: 0 };
        tl.to(
          proxy,
          {
            p: 1,
            duration: spec.duration,
            ease: spec.ease,
            onUpdate: () => renderCometTip(tip, spec, proxy.p),
          },
          spec.start
        );
      }
    }

    // 0.18s → 4.45s: Organic macro silk breath (x-drift + scaleY inhale/exhale)
    tl.to(
      stageState,
      {
        breathX: 0,
        breathScaleY: 1.024,
        duration: 2.75,
        ease: "sine.inOut",
        onUpdate: applyStageFrame,
      },
      0.18
    ).to(
      stageState,
      {
        breathScaleY: 1.0,
        duration: 1.5,
        ease: "sine.inOut",
        onUpdate: applyStageFrame,
      },
      2.95
    );

    // 1.65s → 4.30s: Subtle counter-phase branch harmonic unfurl (elastic silk feel, settles cleanly at y=0)
    const topBranchEls = [0, 1, 2, 3]
      .map((i) => strandMap.get(i)?.el)
      .filter((el): el is SVGPathElement => Boolean(el));
    const bottomBranchEls = [14, 15, 16, 17]
      .map((i) => strandMap.get(i)?.el)
      .filter((el): el is SVGPathElement => Boolean(el));

    if (topBranchEls.length > 0) {
      tl.to(topBranchEls, { y: -3, duration: 1.35, ease: "sine.inOut" }, 1.65).to(
        topBranchEls,
        { y: 0, duration: 1.3, ease: "sine.inOut" },
        3.0
      );
    }
    if (bottomBranchEls.length > 0) {
      tl.to(bottomBranchEls, { y: 3, duration: 1.35, ease: "sine.inOut" }, 1.7).to(
        bottomBranchEls,
        { y: 0, duration: 1.25, ease: "sine.inOut" },
        3.05
      );
    }

    // Physically-synced 4 Apex Blooms (Fork → Checkpoint → Merge → Isolate)
    // Computed directly via inverse ease against exact cached arc fraction.
    for (const node of apexNodes) {
      const parentSpec = leadSpecByIndex.get(node.strandIndex) ?? LEAD_SPECS[2];
      const normTime = solveEaseTime(parentSpec.ease, node.frac);
      const tApex = parentSpec.start + normTime * parentSpec.duration;

      // 1. Core dot catch & settle
      tl.to(
        node.dotEl,
        { attr: { r: 4.15 }, fillOpacity: 1.0, duration: 0.24, ease: "power3.out" },
        Math.max(0, tApex - 0.05)
      ).to(
        node.dotEl,
        { attr: { r: 3.1 }, fillOpacity: 0.86, duration: 0.68, ease: "sine.inOut" },
        tApex + 0.2
      );

      // 2. Tapered hairline halo ring bloom & clean resting reset
      tl.to(
        node.ringEl,
        { attr: { r: 16.8, "stroke-width": 0.72 }, duration: 1.3, ease: "power3.out" },
        tApex
      )
        .to(node.ringEl, { opacity: 0.9, duration: 0.2, ease: "power2.out" }, tApex)
        .to(node.ringEl, { opacity: 0, duration: 1.1, ease: "power2.inOut" }, tApex + 0.2)
        .set(node.ringEl, { attr: { r: 5.5, "stroke-width": 1.05 } }, tApex + 1.32);

      // 3. Soft photonic core glint (radialGradient disc, zero blur filter)
      if (node.glowEl) {
        tl.to(
          node.glowEl,
          { attr: { r: 11.5 }, duration: 0.56, ease: "power2.out" },
          Math.max(0, tApex - 0.03)
        )
          .to(
            node.glowEl,
            { opacity: 0.85, duration: 0.16, ease: "power2.out" },
            Math.max(0, tApex - 0.03)
          )
          .to(node.glowEl, { opacity: 0, duration: 0.4, ease: "power2.inOut" }, tApex + 0.13);
      }
    }

    // 5 Inflection Micro-Dots crystallizing right as their actual parent outer strand (0 or 17) sweeps through them
    for (const dot of microDots) {
      const parentSpec = leadSpecByIndex.get(dot.strandIndex) ?? LEAD_SPECS[2];
      const tArrive =
        parentSpec.start + solveEaseTime(parentSpec.ease, dot.frac) * parentSpec.duration;
      tl.to(
        dot.el,
        { attr: { r: 1.4 }, opacity: 1, duration: 0.48, ease: "power2.out" },
        tArrive
      );
    }

    // 1.45s → 3.42s: Beat 2a — Tier 2 Contour Echoes (4, 13, 1, 16)
    for (const t2 of TIER2_SPECS) {
      const strand = strandMap.get(t2.idx);
      if (!strand) continue;
      tl.to(
        strand.el,
        { strokeDashoffset: 0, duration: t2.duration, ease: "sine.inOut" },
        t2.start
      ).to(strand.el, { opacity: 1, duration: 0.72, ease: "sine.out" }, t2.start);
    }

    // 2.05s → 4.22s: Beat 2b — Tier 3 Companion Hairlines symmetric center-out unfurl
    const tier3Els = TIER3_SYMMETRIC_ORDER.map((idx) => strandMap.get(idx)?.el).filter(
      (el): el is SVGPathElement => Boolean(el)
    );
    if (tier3Els.length > 0) {
      tl.to(
        tier3Els,
        {
          strokeDashoffset: 0,
          duration: 1.45,
          ease: "sine.inOut",
          stagger: { amount: 0.72, from: "center", ease: "sine.inOut" },
        },
        2.05
      ).to(
        tier3Els,
        {
          opacity: 1,
          duration: 0.72,
          ease: "sine.out",
          stagger: { amount: 0.72, from: "center", ease: "sine.inOut" },
        },
        2.05
      );
    }

    // 3.15s → 4.85s: Beat 2c — Two whisper-soft bridge silk sheen waves prevent any visual stall before shrink
    const outerTopTip = cometTips.get(0);
    if (outerTopTip) {
      const sheenA = { p: 0 };
      tl.to(
        sheenA,
        {
          p: 1,
          duration: 1.5,
          ease: "sine.inOut",
          onUpdate: () => renderBridgeSheen(outerTopTip, sheenA.p, 0.56),
        },
        3.15
      );
    }
    const outerBottomTip = cometTips.get(17);
    if (outerBottomTip) {
      const sheenB = { p: 0 };
      tl.to(
        sheenB,
        {
          p: 1,
          duration: 1.5,
          ease: "sine.inOut",
          onUpdate: () => renderBridgeSheen(outerBottomTip, sheenB.p, 0.52),
        },
        3.35
      );
    }
    tl.call(removeTipsGroup, [], 4.92);

    // 4.15s → 5.50s: Beat 3a — Single normalized shrink (0 → 1) driving clipPath + FLIP ribbon glide
    tl.call(
      () => {
        overlay.style.pointerEvents = "none";
        html.classList.add("is-intro-interactive");
      },
      [],
      4.15
    );
    tl.to(
      stageState,
      {
        shrink: 1,
        duration: 1.35,
        ease: "power3.inOut",
        onUpdate: applyStageFrame,
      },
      4.15
    );

    // 4.82s → 6.42s: Beat 3b — Overlapping editorial UI reveal (all power3.out)
    if (siteHeader) {
      tl.fromTo(
        siteHeader,
        { opacity: 0, y: -10 },
        { opacity: 1, y: 0, duration: 0.78, ease: "power3.out" },
        4.82
      );
    }
    if (!isMobileInit && navListItems.length > 0) {
      tl.fromTo(
        navListItems,
        { opacity: 0, y: -5 },
        { opacity: 1, y: 0, duration: 0.56, stagger: 0.045, ease: "power3.out" },
        4.9
      );
    }
    if (!isMobileInit && headerActions) {
      tl.fromTo(
        headerActions,
        { opacity: 0, y: -5 },
        { opacity: 1, y: 0, duration: 0.58, ease: "power3.out" },
        5.04
      );
    }
    if (pillRow) {
      tl.fromTo(
        pillRow,
        { opacity: 0, y: 12, scale: 0.98, transformOrigin: "left center" },
        { opacity: 1, y: 0, scale: 1, duration: 0.68, ease: "power3.out" },
        5.02
      );
    }
    if (pillDot) {
      tl.fromTo(
        pillDot,
        { scale: 0.35 },
        { scale: 1, duration: 0.42, ease: "power2.out" },
        5.12
      );
    }
    if (titleLines.length > 0) {
      tl.to(
        titleLines,
        { yPercent: 0, opacity: 1, duration: 0.8, stagger: 0.11, ease: "power3.out" },
        5.12
      );
    } else if (heroTitle) {
      tl.fromTo(
        heroTitle,
        { opacity: 0, y: 18 },
        { opacity: 1, y: 0, duration: 0.8, ease: "power3.out" },
        5.12
      );
    }
    if (heroSubtitle) {
      tl.fromTo(
        heroSubtitle,
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.74, ease: "power3.out" },
        5.26
      );
    }
    if (heroActions) {
      tl.fromTo(
        heroActions,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" },
        5.38
      );
    }

    // Direction-aware checkpoint labels (animates ONLY --intro-ty + opacity; preserves CSS centering transform)
    const labelSequence: ReadonlyArray<{ el: HTMLElement | null; fromY: string; at: number }> = [
      { el: labelFork, fromY: "8px", at: 5.36 },
      { el: labelCheckpoint, fromY: "-8px", at: 5.46 },
      { el: labelMerge, fromY: "8px", at: 5.56 },
      { el: labelIsolate, fromY: "-8px", at: 5.66 },
    ];
    for (const item of labelSequence) {
      if (!item.el) continue;
      tl.fromTo(
        item.el,
        { opacity: 0, "--intro-ty": item.fromY },
        { opacity: 1, "--intro-ty": "0px", duration: 0.72, ease: "power3.out" },
        item.at
      );
    }

    if (motionToggle) {
      tl.fromTo(
        motionToggle,
        { opacity: 0 },
        { opacity: 1, duration: 0.52, ease: "power2.out" },
        5.82
      );
    }

    // 5.35s → 6.50s: Beat 4 — Seamless live filament warm-up, identity overlay dissolve & early scroll unlock
    tl.call(() => handoff(800), [], 5.35);
    tl.to(introStage, { opacity: 0, duration: 0.18, ease: "power1.out" }, 5.52);
    tl.call(unlockScrollAndStacking, [], 5.7);
    // Anchor full timeline cleanly at 6.50s before teardown
    tl.to({}, { duration: 0.1 }, 6.4);

    // =========================================================================
    // Smooth 0.32s Click / Escape Fast-Finish Skip
    // =========================================================================
    const triggerSkip = (): void => {
      if (finished || skipping) return;
      skipping = true;
      overlay.style.pointerEvents = "none";
      html.classList.add("is-intro-interactive");

      tl.kill();
      removeTipsGroup();

      context.add(() => {
        // Ensure all 18 strands, micro-dots & apex nodes reach crisp resting state during fast-finish
        const skipTl = gsap.timeline({
          defaults: { overwrite: "auto" },
          onComplete: completeAndTeardown,
        });

        strandMap.forEach((strand) => {
          skipTl.to(
            strand.el,
            {
              strokeDashoffset: 0,
              opacity: 1,
              strokeOpacity: strand.restOpacity,
              y: 0,
              duration: 0.24,
              ease: "power2.out",
            },
            0
          );
        });

        for (const dot of microDots) {
          skipTl.to(dot.el, { attr: { r: 1.4 }, opacity: 1, duration: 0.2, ease: "power2.out" }, 0);
        }

        for (const node of apexNodes) {
          skipTl.to(
            node.dotEl,
            { attr: { r: 3.1 }, fillOpacity: 0.86, duration: 0.2, ease: "power2.out" },
            0
          );
          skipTl.to(node.ringEl, { opacity: 0, duration: 0.18, ease: "power2.out" }, 0);
          if (node.glowEl) {
            skipTl.to(node.glowEl, { opacity: 0, duration: 0.16, ease: "power2.out" }, 0);
          }
        }

        // Start live ribbon right after apex dots finish settling (zero contention)
        skipTl.call(() => handoff(400), [], 0.22);

        skipTl.to(
          stageState,
          {
            shrink: 1,
            breathX: 0,
            breathScaleY: 1,
            duration: 0.32,
            ease: "power3.out",
            onUpdate: applyStageFrame,
          },
          0
        );

        if (atmosphereEl) {
          skipTl.to(atmosphereEl, { opacity: 0, duration: 0.24, ease: "power2.out" }, 0);
        }
        skipTl.to(introStage, { opacity: 0, duration: 0.28, ease: "power2.out" }, 0.04);

        if (siteHeader) {
          skipTl.to(siteHeader, { opacity: 1, y: 0, duration: 0.28, ease: "power3.out" }, 0);
        }
        if (!isMobileInit && navListItems.length > 0) {
          skipTl.to(navListItems, { opacity: 1, y: 0, duration: 0.26, ease: "power3.out" }, 0);
        }
        if (!isMobileInit && headerActions) {
          skipTl.to(headerActions, { opacity: 1, y: 0, duration: 0.26, ease: "power3.out" }, 0);
        }
        if (pillRow) {
          skipTl.to(
            pillRow,
            { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: "power3.out" },
            0
          );
        }
        if (pillDot) {
          skipTl.to(pillDot, { scale: 1, duration: 0.22, ease: "power2.out" }, 0);
        }
        if (titleLines.length > 0) {
          skipTl.to(
            titleLines,
            { yPercent: 0, opacity: 1, duration: 0.3, ease: "power3.out" },
            0
          );
        } else if (heroTitle) {
          skipTl.to(heroTitle, { opacity: 1, y: 0, duration: 0.3, ease: "power3.out" }, 0);
        }
        if (heroSubtitle) {
          skipTl.to(heroSubtitle, { opacity: 1, y: 0, duration: 0.28, ease: "power3.out" }, 0);
        }
        if (heroActions) {
          skipTl.to(heroActions, { opacity: 1, y: 0, duration: 0.28, ease: "power3.out" }, 0);
        }
        for (const item of labelSequence) {
          if (item.el) {
            skipTl.to(
              item.el,
              { opacity: 1, "--intro-ty": "0px", duration: 0.28, ease: "power3.out" },
              0
            );
          }
        }
        if (motionToggle) {
          skipTl.to(motionToggle, { opacity: 1, duration: 0.26, ease: "power2.out" }, 0);
        }
      });
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        triggerSkip();
      }
    };

    const onOverlayClick = (): void => {
      triggerSkip();
    };

    window.addEventListener("keydown", onKeyDown);
    overlay.addEventListener("click", onOverlayClick);

    // 11,000ms fail-safe ceiling timer so overlay can never trap the page
    failsafeTimer = window.setTimeout(() => {
      if (!finished) {
        completeAndTeardown();
      }
    }, FAILSAFE_TIMEOUT_MS);

    // Cleanup returned for gsap.matchMedia() if user toggles OS Reduce Motion mid-intro
    return () => {
      cleanupResources();
      heroVisual.style.clipPath = "";
      if (!finished) {
        finished = true;
        overlay.remove();
        html.classList.remove(
          "is-intro-active",
          "is-intro-ready",
          "is-intro-interactive",
          "is-intro-unlocked"
        );
        html.style.paddingRight = "";
        handoff(0);
        ribbonController?.sync();
      }
    };
  });
}
