/**
 * content-detect.js — Paywall Detection Engine
 * 
 * Runs on every page (except archive.is). Scans the DOM using a
 * multi-signal weighted scoring system and reports the result to the
 * background service worker.  Detection runs regardless of the
 * extension's on/off toggle — the toggle only controls whether the
 * background worker acts on the score (redirect vs. notification).
 */

(() => {
  "use strict";

  // Prevent double-injection
  if (window.__archiveRedirectDetected) return;
  window.__archiveRedirectDetected = true;

  // ─── Scoring accumulators ───────────────────────────────────────────
  const signals = {
    jsonLd: 0,
    metaTags: 0,
    domOverlay: 0,
    truncation: 0,
    sdkCookies: 0,
  };

  // ─── Signal 1: Schema.org / JSON-LD (max 50 pts) ───────────────────
  function checkJsonLd() {
    let score = 0;
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');

    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        score = Math.max(score, walkJsonLd(data));
      } catch { /* malformed JSON — skip */ }
    }
    return score;
  }

  function walkJsonLd(obj) {
    if (!obj || typeof obj !== "object") return 0;

    // Handle arrays (e.g. @graph)
    if (Array.isArray(obj)) {
      return obj.reduce((max, item) => Math.max(max, walkJsonLd(item)), 0);
    }

    let score = 0;

    // Direct check
    if (obj.isAccessibleForFree === false || obj.isAccessibleForFree === "False") {
      score = 50;
    }

    // hasPart check
    if (obj.hasPart) {
      const parts = Array.isArray(obj.hasPart) ? obj.hasPart : [obj.hasPart];
      for (const part of parts) {
        if (part.isAccessibleForFree === false || part.isAccessibleForFree === "False") {
          score = Math.max(score, 40);
        }
      }
    }

    // Recurse into @graph
    if (obj["@graph"]) {
      score = Math.max(score, walkJsonLd(obj["@graph"]));
    }

    return score;
  }

  // ─── Signal 2: Meta Tags (max 30 pts) ──────────────────────────────
  function checkMetaTags() {
    let score = 0;

    const tier = document.querySelector('meta[property="article:content_tier"]');
    if (tier) {
      const val = (tier.getAttribute("content") || "").toLowerCase();
      if (val === "locked") score = Math.max(score, 30);
      else if (val === "metered") score = Math.max(score, 20);
    }

    const cxense = document.querySelector('meta[name="cXenseParse:paywall"]');
    if (cxense && (cxense.getAttribute("content") || "").toLowerCase() === "true") {
      score = Math.max(score, 25);
    }

    const premium = document.querySelector('meta[name="premium"]');
    if (premium && (premium.getAttribute("content") || "").toLowerCase() === "true") {
      score = Math.max(score, 20);
    }

    // Additional common meta patterns
    const paywallMeta = document.querySelector(
      'meta[name="is-paywall"], meta[name="isPremium"], meta[property="article:premium"]'
    );
    if (paywallMeta) {
      const val = (paywallMeta.getAttribute("content") || "").toLowerCase();
      if (val === "true" || val === "1" || val === "yes") {
        score = Math.max(score, 20);
      }
    }

    return score;
  }

  // ─── Signal 3: CSS/DOM Paywall Overlay (max 25 pts) ────────────────
  const PAYWALL_SELECTORS = [
    ".paywall",
    ".paywall-overlay",
    ".subscription-wall",
    ".subscribe-wall",
    "[data-paywall]",
    "[data-paywall-overlay]",
    ".piano-template-modal",
    ".tp-modal",
    ".tp-backdrop",
    ".gate-overlay",
    ".meter-wall",
    "#gateway-content",
    ".article-barrier",
    ".css-gate",
    ".pw-overlay",
    ".regwall",
    ".registration-wall",
    ".hard-paywall",
    ".soft-paywall",
    ".premium-wall",
    ".subscriber-only",
    '[class*="paywall"]',
    '[class*="Paywall"]',
    '[id*="paywall"]',
    '[id*="Paywall"]',
    '[class*="subscribe-wall"]',
    '[class*="regwall"]',
    ".c-gate",
    ".met-flyover",
    ".pf-background-overlay",
    ".leaky-paywall-message",
    // Regional / local newspaper paywall patterns
    ".modal-gate",
    ".meter-gate",
    ".article-gate",
    '[data-gate-type]',
    '[data-testid*="paywall"]',
    '[data-testid*="gate"]',
    '[data-testid*="meter"]',
    '[data-testid*="regwall"]',
    '[class*="gate-"]',
    '[class*="-gate"]',
    '[class*="MeterGate"]',
    '[class*="SubscribeGate"]',
    '[class*="ContentGate"]',
    '[class*="content-gate"]',
    '[id*="gate"]',
    '[id*="meter"]',
    // Newspaper-specific systems
    ".fyre-editor",
    ".nag-container",  
    ".subscribe-banner",
    ".subscription-prompt",
    ".subscribe-dialog",
    ".modal-paywall",
    ".subscription-overlay",
    ".access-wall",
    ".content-lock",
    ".locked-content",
    ".restricted-overlay",
    ".meter-message",
    ".metered-content",
    // Seattle Times / McClatchy / Tribune patterns
    '[class*="subscriber"]',
    '[class*="Subscriber"]',
    '[class*="subscription"]',
    '[class*="Subscription"]',
    '[data-subscriber-status]',
    '.paygate',
    '#reg-overlay',
  ];

  function checkDomOverlay() {
    let score = 0;

    // Check known selectors
    for (const sel of PAYWALL_SELECTORS) {
      try {
        const el = document.querySelector(sel);
        if (el && isVisible(el)) {
          score = Math.max(score, 25);
          break;
        }
      } catch { /* invalid selector — skip */ }
    }

    // Check for fullscreen fixed overlays with high z-index
    if (score < 25) {
      const allFixed = document.querySelectorAll("*");
      for (const el of allFixed) {
        const style = window.getComputedStyle(el);
        if (
          (style.position === "fixed" || style.position === "sticky") &&
          parseInt(style.zIndex, 10) > 9000
        ) {
          const rect = el.getBoundingClientRect();
          const coverage =
            (rect.width * rect.height) /
            (window.innerWidth * window.innerHeight);
          if (coverage > 0.3 && isVisible(el)) {
            score = Math.max(score, 20);
            break;
          }
        }
      }
    }

    // Check for blur filters on article content
    if (score < 15) {
      const articleContainers = document.querySelectorAll(
        "article, [role='article'], .article-body, .article-content, .story-body, .post-content, main"
      );
      for (const el of articleContainers) {
        const style = window.getComputedStyle(el);
        if (style.filter && style.filter.includes("blur")) {
          score = Math.max(score, 15);
          break;
        }
      }
    }

    // Check for scroll lock on body
    if (score < 10) {
      const bodyStyle = window.getComputedStyle(document.body);
      if (
        bodyStyle.overflow === "hidden" &&
        (bodyStyle.position === "fixed" || bodyStyle.position === "relative")
      ) {
        // Only count this if there's also a high z-index overlay
        score = Math.max(score, 10);
      }
    }

    // Check for subscribe/paywall call-to-action buttons
    if (score < 15) {
      const ctaSelectors = [
        'a[href*="subscribe"]',
        'a[href*="subscription"]',
        'a[href*="/join"]',
        'a[href*="/membership"]',
        'button[class*="subscribe"]',
        'a[class*="subscribe"]',
        '[data-cta*="subscribe"]',
      ];
      let ctaCount = 0;
      for (const sel of ctaSelectors) {
        try {
          const els = document.querySelectorAll(sel);
          for (const el of els) {
            if (isVisible(el)) {
              const text = (el.textContent || "").toLowerCase();
              if (
                text.includes("subscribe") ||
                text.includes("membership") ||
                text.includes("join") ||
                text.includes("get access")
              ) {
                ctaCount++;
              }
            }
          }
        } catch { /* skip */ }
      }
      // Multiple subscribe CTAs visible on page is a strong hint
      if (ctaCount >= 3) score = Math.max(score, 15);
      else if (ctaCount >= 2) score = Math.max(score, 10);
    }

    return score;
  }

  function isVisible(el) {
    const style = window.getComputedStyle(el);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0" &&
      el.offsetWidth > 0 &&
      el.offsetHeight > 0
    );
  }

  // ─── Signal 4: Content Truncation (max 20 pts) ─────────────────────
  const PAYWALL_KEYWORDS = [
    "subscribe to read",
    "subscribe to continue",
    "subscription required",
    "premium members only",
    "to continue reading",
    "to read the full article",
    "create a free account",
    "exclusive to subscribers",
    "this article is for subscribers",
    "already a subscriber",
    "sign in to read",
    "log in to read",
    "become a member",
    "unlock this article",
    "get unlimited access",
    "start your free trial",
    "read the full story",
    "subscribers only",
    "member-only content",
    "premium article",
    // Regional / local newspaper patterns
    "support local journalism",
    "keep reading",
    "subscribe for full access",
    "digital access",
    "subscribe now",
    "subscribe today",
    "get digital access",
    "unlimited digital access",
    "you've reached your limit",
    "you have reached your limit",
    "article limit",
    "articles remaining",
    "free articles",
    "subscriber exclusive",
    "for subscribers",
    "members only",
    "to keep reading",
    "subscribe or sign in",
    "subscribe or log in",
    "limited access",
    "you're out of free articles",
    "out of free articles",
    "register for free",
    "this content is only available",
  ];

  function checkTruncation() {
    let score = 0;

    // Keyword scan — check the body text (limit search to avoid perf issues)
    const bodyText = (document.body?.innerText || "").toLowerCase().slice(0, 15000);
    let keywordHits = 0;
    for (const kw of PAYWALL_KEYWORDS) {
      if (bodyText.includes(kw)) {
        keywordHits++;
      }
    }
    if (keywordHits >= 3) score = Math.max(score, 20);
    else if (keywordHits >= 2) score = Math.max(score, 15);
    else if (keywordHits >= 1) score = Math.max(score, 10);

    // Check for gradient fade-out on article containers
    if (score < 15) {
      const articleContainers = document.querySelectorAll(
        "article, [role='article'], .article-body, .article-content, .story-body, .post-content"
      );
      for (const el of articleContainers) {
        const style = window.getComputedStyle(el);
        const hasMaxHeight = style.maxHeight && style.maxHeight !== "none";
        const hasOverflowHidden = style.overflow === "hidden";
        if (hasMaxHeight && hasOverflowHidden) {
          score = Math.max(score, 15);
          break;
        }
        // Check for mask-image gradient (content fade-out)
        if (style.maskImage || style.webkitMaskImage) {
          const mask = style.maskImage || style.webkitMaskImage;
          if (mask.includes("gradient")) {
            score = Math.max(score, 15);
            break;
          }
        }
      }
    }

    return score;
  }

  // ─── Signal 5: Paywall SDKs & Metering Cookies (max 10 pts) ────────
  function checkSdkAndCookies() {
    let score = 0;

    // Check for common paywall SDK scripts
    const sdkPatterns = [
      'script[src*="piano.io"]',
      'script[src*="tinypass"]',
      'script[src*="piano"]',
      'script[src*="pelcro"]',
      'script[src*="leaky-paywall"]',
      'script[src*="pf-"]',              // press+ / PageFair
      'script[src*="evolok"]',
      'script[src*="zephr"]',
      'script[src*="poool"]',
      'script[src*="laterpay"]',
      // Additional newspaper/media subscription SDKs
      'script[src*="cxense"]',
      'script[src*="chargebee"]',
      'script[src*="zuora"]',
      'script[src*="recurly"]',
      'script[src*="nativo"]',
      'script[src*="connext"]',         // Mather Economics
      'script[src*="mather"]',
      'script[src*="metered"]',
      'script[src*="sailthru"]',
      'script[src*="newsmemory"]',
      'script[src*="blueconic"]',
      'script[src*="subscriber"]',
    ];

    for (const sel of sdkPatterns) {
      try {
        if (document.querySelector(sel)) {
          score = Math.max(score, 10);
          break;
        }
      } catch { /* skip */ }
    }

    // Check metering cookies
    if (score < 10) {
      const cookies = document.cookie || "";
      const meterPatterns = [
        "meter_count",
        "article_count",
        "paywall_viewed",
        "pw_count",
        "meter-",
        "articleViews",
        "tp_refer",
      ];
      for (const pat of meterPatterns) {
        if (cookies.includes(pat)) {
          score = Math.max(score, 5);
          break;
        }
      }
    }

    return score;
  }

  // ─── Main detection flow ────────────────────────────────────────────
  function runDetection() {
    signals.jsonLd = checkJsonLd();
    signals.metaTags = checkMetaTags();
    signals.domOverlay = checkDomOverlay();
    signals.truncation = checkTruncation();
    signals.sdkCookies = checkSdkAndCookies();

    const totalScore = Object.values(signals).reduce((a, b) => a + b, 0);

    // Determine confidence level
    let confidence;
    if (totalScore >= 50) confidence = "high";
    else if (totalScore >= 30) confidence = "medium";
    else confidence = "low";

    // Always send result to background
    chrome.runtime.sendMessage({
      type: "PAYWALL_SCORE",
      score: totalScore,
      confidence,
      signals: { ...signals },
      url: window.location.href,
    });
  }

  // ─── Run on load + watch for dynamic paywall injection ──────────────
  // Initial detection after page settles
  runDetection();

  // MutationObserver for SPAs / dynamically injected paywalls
  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runDetection();
    }, 1500);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style"],
  });

  // Stop observing after 30 seconds to avoid perf drain
  setTimeout(() => {
    observer.disconnect();
  }, 30000);
})();
