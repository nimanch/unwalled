/**
 * popup.js — Popup UI Logic
 *
 * Reads/writes toggle state to chrome.storage.local.
 * Fetches detection results from the background worker and
 * displays the paywall confidence score with signal breakdown.
 */

document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.getElementById("toggle");
  const toggleLabel = document.getElementById("toggle-label");
  const scoreCircle = document.getElementById("score-circle");
  const scoreNumber = document.getElementById("score-number");
  const confidenceLabel = document.getElementById("confidence-label");
  const pageUrl = document.getElementById("page-url");
  const archiveBtn = document.getElementById("archive-btn");

  const sigJsonLd = document.getElementById("sig-jsonld");
  const sigMeta = document.getElementById("sig-meta");
  const sigDom = document.getElementById("sig-dom");
  const sigTruncation = document.getElementById("sig-truncation");
  const sigSdk = document.getElementById("sig-sdk");

  // ─── Toggle State ────────────────────────────────────────────────
  chrome.storage.local.get("enabled", (data) => {
    const isEnabled = data.enabled !== false;
    toggle.checked = isEnabled;
    updateToggleLabel(isEnabled);
  });

  toggle.addEventListener("change", () => {
    const isEnabled = toggle.checked;
    chrome.storage.local.set({ enabled: isEnabled });
    updateToggleLabel(isEnabled);
  });

  function updateToggleLabel(isEnabled) {
    toggleLabel.textContent = isEnabled ? "ON" : "OFF";
    toggleLabel.classList.toggle("off", !isEnabled);
  }

  // ─── Fetch Detection Results ─────────────────────────────────────
  chrome.runtime.sendMessage({ type: "GET_TAB_RESULT" }, (result) => {
    if (chrome.runtime.lastError || !result) {
      setScore(0, "low", {});
      pageUrl.textContent = "No page detected";
      return;
    }

    setScore(result.score, result.confidence, result.signals || {});

    if (result.url) {
      try {
        const u = new URL(result.url);
        pageUrl.textContent = u.hostname + u.pathname.slice(0, 40);
        pageUrl.title = result.url;
      } catch {
        pageUrl.textContent = result.url.slice(0, 50);
      }
    }
  });

  function setScore(score, confidence, signals) {
    scoreNumber.textContent = score;

    // Circle color
    scoreCircle.className = "score-circle";
    confidenceLabel.className = "confidence-label";

    if (confidence === "high") {
      scoreCircle.classList.add("red");
      confidenceLabel.classList.add("high");
      confidenceLabel.textContent = "High Confidence — Paywall Detected";
    } else if (confidence === "medium") {
      scoreCircle.classList.add("yellow");
      confidenceLabel.classList.add("medium");
      confidenceLabel.textContent = "Medium Confidence — Possible Paywall";
    } else {
      scoreCircle.classList.add("green");
      confidenceLabel.classList.add("low");
      confidenceLabel.textContent = "Low Confidence — Likely Free";
    }

    // Signal breakdown
    setSignalValue(sigJsonLd, signals.jsonLd || 0);
    setSignalValue(sigMeta, signals.metaTags || 0);
    setSignalValue(sigDom, signals.domOverlay || 0);
    setSignalValue(sigTruncation, signals.truncation || 0);
    setSignalValue(sigSdk, signals.sdkCookies || 0);
  }

  function setSignalValue(el, value) {
    el.textContent = value;
    el.classList.toggle("active", value > 0);
  }

  // ─── Manual Archive Button ──────────────────────────────────────
  archiveBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "MANUAL_ARCHIVE" });
    window.close();
  });
});
