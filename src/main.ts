import { initCopyButtons } from "./scripts/copy";
import { initHeroRibbon } from "./scripts/hero-ribbon";
import { initIntroGsap } from "./scripts/intro-gsap";
import { initNav } from "./scripts/nav";
import { initPricingDialog } from "./scripts/pricing-dialog";
import { initTabs } from "./scripts/tabs";

const introActive = document.documentElement.classList.contains("is-intro-active");
const heroRibbon = initHeroRibbon({ startPaused: introActive });

initIntroGsap({ heroRibbon });
initNav();
initCopyButtons();
initTabs();
initPricingDialog();
