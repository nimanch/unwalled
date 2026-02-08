/**
 * background.js — Service Worker
 *
 * Coordinates extension state, listens for paywall detection messages,
 * manages badge display, handles redirects, and provides the context menu.
 */

// ─── State ────────────────────────────────────────────────────────────
// Per-tab detection results  { tabId: { score, confidence, signals, url } }
const tabResults = {};

// ─── Initialization ───────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(() => {
  // Default toggle state: enabled
  chrome.storage.local.get("enabled", (data) => {
    if (data.enabled === undefined) {
      chrome.storage.local.set({ enabled: true });
    }
  });

  // Context menu
  chrome.contextMenus.create({
    id: "archive-this-page",
    title: "Redirect",
    contexts: ["page", "link"],
  });
});

// ─── Context Menu Handler ─────────────────────────────────────────────
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "archive-this-page") {
    const url = info.linkUrl || info.pageUrl || tab?.url;
    if (url) {
      redirectToArchive(url, tab?.id);
    }
  }
});

// ─── Message Listener (from content-detect.js) ───────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "PAYWALL_SCORE" && sender.tab) {
    const tabId = sender.tab.id;
    tabResults[tabId] = {
      score: msg.score,
      confidence: msg.confidence,
      signals: msg.signals,
      url: msg.url,
    };

    // Always update badge (regardless of toggle)
    updateBadge(tabId, msg.score, msg.confidence);

    // Only act on score if toggle is enabled
    chrome.storage.local.get("enabled", (data) => {
      if (data.enabled) {
        if (msg.confidence === "high") {
          // Auto-redirect
          redirectToArchive(msg.url, tabId);
        } else if (msg.confidence === "medium") {
          // Show notification
          showArchiveNotification(msg.url, tabId);
        }
      }
    });
  }

  // Popup requesting current tab's detection data
  if (msg.type === "GET_TAB_RESULT") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs[0]?.id;
      const result = tabId ? tabResults[tabId] : null;
      sendResponse(result || { score: 0, confidence: "low", signals: {} });
    });
    return true; // keep sendResponse alive for async
  }

  // Popup requesting manual redirect
  if (msg.type === "MANUAL_ARCHIVE") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (tab?.url) {
        redirectToArchive(tab.url, tab.id);
      }
    });
  }
});

// ─── Badge Update ─────────────────────────────────────────────────────
function updateBadge(tabId, score, confidence) {
  let color, text;

  if (confidence === "high") {
    color = "#e53935"; // red
    text = String(score);
  } else if (confidence === "medium") {
    color = "#fbc02d"; // yellow
    text = String(score);
  } else {
    color = "#43a047"; // green
    text = score > 0 ? String(score) : "";
  }

  chrome.action.setBadgeBackgroundColor({ tabId, color });
  chrome.action.setBadgeText({ tabId, text });
  chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
}

// ─── Redirect Logic ──────────────────────────────────────────────────

/**
 * Silently fetch the archive.is search page, parse it for the newest
 * snapshot URL, and redirect directly to it — skipping the visible
 * intermediate hop through the archive.is results page.
 *
 * Flow:  Paywall page  →  (background fetch)  →  final snapshot page
 *
 * Falls back to the archive.is search page if:
 *   - The fetch fails (network error, CORS, timeout)
 *   - No snapshot is found (page hasn't been archived yet)
 */
async function redirectToArchive(url, tabId) {
  // Guard: don't redirect if already on archive.is
  if (isArchiveUrl(url)) return;

  const archiveSearchUrl = `https://archive.is/${url}`;

  // Show a loading badge while we look up the snapshot
  if (tabId) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#1a73e8" });
    chrome.action.setBadgeText({ tabId, text: "..." });
    chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
  }

  try {
    const snapshotUrl = await findSnapshotUrl(archiveSearchUrl);
    if (snapshotUrl && tabId) {
      // Direct jump to the final archived page — no multi-hop
      chrome.tabs.update(tabId, { url: snapshotUrl });
      return;
    }
  } catch (err) {
    console.warn("[Unwalled] Silent lookup failed:", err);
  }

  // No snapshot found or fetch failed — show an in-page notification
  if (tabId) {
    // Restore the previous badge
    const result = tabResults[tabId];
    if (result) {
      updateBadge(tabId, result.score, result.confidence);
    } else {
      chrome.action.setBadgeText({ tabId, text: "" });
    }

    chrome.scripting.executeScript({
      target: { tabId },
      func: injectNoSnapshotBanner,
      args: [url],
    });
  }
}

/**
 * Fetch the archive.is results page in the background and extract the
 * newest snapshot URL from the HTML.
 *
 * @param {string} archiveSearchUrl  e.g. "https://archive.is/https://example.com/article"
 * @returns {Promise<string|null>}   Direct snapshot URL or null
 */
async function findSnapshotUrl(archiveSearchUrl) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s timeout

  try {
    const resp = await fetch(archiveSearchUrl, {
      signal: controller.signal,
      headers: {
        // Mimic a normal browser request so archive.is doesn't block us
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html",
      },
      redirect: "follow",
    });

    clearTimeout(timeoutId);

    if (!resp.ok) return null;

    const html = await resp.text();
    return parseSnapshotFromHtml(html, archiveSearchUrl);
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

/**
 * Parse archive.is results HTML and return the newest snapshot URL.
 * Looks for <a> links whose path is a 4-6 character alphanumeric hash.
 */
function parseSnapshotFromHtml(html, archiveSearchUrl) {
  const archiveHosts = ["archive.is", "archive.today", "archive.ph"];

  // Use regex to find all href links — service worker has no DOM parser
  const hrefRegex = /href=["'](https?:\/\/(?:archive\.is|archive\.today|archive\.ph)\/([a-zA-Z0-9]{4,6}))["']/g;

  let match;
  while ((match = hrefRegex.exec(html)) !== null) {
    const fullUrl = match[1];
    const hash = match[2];

    // Exclude known non-snapshot paths
    if (
      hash === "about" ||
      hash === "faq" ||
      hash === "forum" ||
      hash.startsWith("http")
    ) {
      continue;
    }

    // Found the first (newest) snapshot
    return fullUrl;
  }

  return null;
}

/**
 * Injected into the page when no archived snapshot is available.
 * Shows a non-intrusive banner with an option to submit for archiving.
 */
function injectNoSnapshotBanner(articleUrl) {
  if (document.getElementById("__unwall-no-snapshot")) return;

  const banner = document.createElement("div");
  banner.id = "__unwall-no-snapshot";
  banner.innerHTML = `
    <div style="
      position: fixed; bottom: 20px; right: 20px; z-index: 999999;
      background: #1a1a2e; color: #e0e0e0; border: 1px solid #3a3a5e;
      border-radius: 12px; padding: 16px 20px; font-family: -apple-system, system-ui, sans-serif;
      font-size: 14px; box-shadow: 0 8px 32px rgba(0,0,0,0.4);
      display: flex; align-items: center; gap: 12px; max-width: 420px;
    ">
      <span style="font-size: 20px;">📭</span>
      <div style="flex:1;">
        <div style="font-weight: 600; margin-bottom: 4px;">No archived version found</div>
        <div style="opacity: 0.7; font-size: 12px;">This page hasn't been archived yet.</div>
      </div>
      <button id="__unwall-submit-btn" style="
        background: #4fc3f7; color: #000; border: none; border-radius: 8px;
        padding: 8px 14px; font-weight: 600; cursor: pointer; white-space: nowrap;
        font-size: 13px;
      ">Submit to Archive</button>
      <button id="__unwall-dismiss" style="
        background: none; border: none; color: #888; cursor: pointer;
        font-size: 18px; padding: 0 4px;
      ">✕</button>
    </div>
  `;

  document.body.appendChild(banner);

  document.getElementById("__unwall-submit-btn").addEventListener("click", () => {
    window.open("https://archive.is/?run=1&url=" + encodeURIComponent(articleUrl), "_blank");
    banner.remove();
  });
  document.getElementById("__unwall-dismiss").addEventListener("click", () => {
    banner.remove();
  });

  setTimeout(() => banner.remove(), 12000);
}

function isArchiveUrl(url) {
  try {
    const u = new URL(url);
    return (
      u.hostname === "archive.is" ||
      u.hostname === "archive.today" ||
      u.hostname === "archive.ph"
    );
  } catch {
    return false;
  }
}

// ─── Notification for Medium Confidence ──────────────────────────────
function showArchiveNotification(url, tabId) {
  // Inject a small banner via scripting API
  // When clicked, sends a message back to the background worker to do the
  // silent archive lookup (same direct-redirect flow as auto-redirect)
  chrome.scripting.executeScript({
    target: { tabId },
    func: injectArchiveBanner,
    args: [url],
  });
}

function injectArchiveBanner(articleUrl) {
  // Don't inject twice
  if (document.getElementById("__archive-redirect-banner")) return;

  const banner = document.createElement("div");
  banner.id = "__archive-redirect-banner";
  banner.innerHTML = `
    <div style="
      position: fixed; bottom: 20px; right: 20px; z-index: 999999;
      background: #1a1a2e; color: #e0e0e0; border: 1px solid #3a3a5e;
      border-radius: 12px; padding: 16px 20px; font-family: -apple-system, system-ui, sans-serif;
      font-size: 14px; box-shadow: 0 8px 32px rgba(0,0,0,0.4);
      display: flex; align-items: center; gap: 12px; max-width: 400px;
    ">
      <span style="font-size: 20px;">📰</span>
      <div style="flex:1;">
        <div style="font-weight: 600; margin-bottom: 4px;">Possible paywall detected</div>
        <div style="opacity: 0.7; font-size: 12px;">This article may be behind a paywall.</div>
      </div>
      <button id="__archive-btn" style="
        background: #4fc3f7; color: #000; border: none; border-radius: 8px;
        padding: 8px 14px; font-weight: 600; cursor: pointer; white-space: nowrap;
        font-size: 13px;
      ">Read on Archive</button>
      <button id="__archive-dismiss" style="
        background: none; border: none; color: #888; cursor: pointer;
        font-size: 18px; padding: 0 4px;
      ">✕</button>
    </div>
  `;

  document.body.appendChild(banner);

  document.getElementById("__archive-btn").addEventListener("click", () => {
    // Ask the background worker to do the silent lookup + direct redirect
    chrome.runtime.sendMessage({ type: "MANUAL_ARCHIVE" });
    banner.remove();
  });
  document.getElementById("__archive-dismiss").addEventListener("click", () => {
    banner.remove();
  });

  // Auto-dismiss after 15 seconds
  setTimeout(() => banner.remove(), 15000);
}

// ─── Cleanup on tab close ─────────────────────────────────────────────
chrome.tabs.onRemoved.addListener((tabId) => {
  delete tabResults[tabId];
});

// Clear badge when navigating to a new page
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    chrome.action.setBadgeText({ tabId, text: "" });
    delete tabResults[tabId];
  }
});
