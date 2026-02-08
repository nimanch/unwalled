/**
 * content-archive.js — Archive.is Auto-Follow
 *
 * Runs only on archive.is / archive.today / archive.ph pages.
 * Detects whether the current page is a **search results** page
 * (URL contains the original article URL) and auto-redirects to
 * the newest snapshot.
 */

(() => {
  "use strict";

  if (window.__archiveRedirectFollowed) return;
  window.__archiveRedirectFollowed = true;

  const currentUrl = window.location.href;
  const currentPath = window.location.pathname;

  // ─── Guard: only act on search/results pages ──────────────────────
  // Results pages look like: archive.is/https://example.com/article
  // Snapshot pages look like: archive.is/AbC1d  (short alphanumeric hash)
  const isResultsPage =
    currentPath.startsWith("/http://") ||
    currentPath.startsWith("/https://") ||
    currentPath.startsWith("/http%3A") ||
    currentPath.startsWith("/https%3A");

  if (!isResultsPage) {
    // This is likely a snapshot page — do nothing
    return;
  }

  // ─── Find the newest snapshot link ─────────────────────────────────
  // archive.is results pages list snapshots newest-first.
  // Each snapshot link is an <a> with href matching archive.is/<hash>
  // where <hash> is a short alphanumeric string (typically 5 chars).

  function findNewestSnapshot() {
    const archiveHosts = ["archive.is", "archive.today", "archive.ph"];
    const currentHost = window.location.hostname;
    const links = document.querySelectorAll("a[href]");

    for (const link of links) {
      try {
        const url = new URL(link.href);
        // Must be on the same archive host
        if (!archiveHosts.includes(url.hostname)) continue;

        // Path should be a short hash (not a full URL path)
        const path = url.pathname.replace(/^\//, "");

        // Snapshot hashes are typically 5 alphanumeric chars
        // Exclude paths that look like full URLs or known non-snapshot paths
        if (
          /^[a-zA-Z0-9]{4,6}$/.test(path) &&
          !path.startsWith("http") &&
          path !== "about" &&
          path !== "faq" &&
          link.href !== currentUrl
        ) {
          return link.href;
        }
      } catch {
        continue;
      }
    }

    return null;
  }

  // Wait a moment for the page to fully render, then find the snapshot
  function attemptRedirect(retriesLeft = 3) {
    const snapshotUrl = findNewestSnapshot();

    if (snapshotUrl) {
      // Auto-redirect to the newest snapshot
      window.location.href = snapshotUrl;
      return;
    }

    if (retriesLeft > 0) {
      // Page may still be loading — retry
      setTimeout(() => attemptRedirect(retriesLeft - 1), 1000);
      return;
    }

    // No snapshot found — show a message
    showNoResultsBanner();
  }

  function showNoResultsBanner() {
    const banner = document.createElement("div");
    banner.id = "__archive-no-results";
    banner.innerHTML = `
      <div style="
        position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
        z-index: 999999; background: #1a1a2e; color: #e0e0e0;
        border: 1px solid #3a3a5e; border-radius: 12px; padding: 16px 24px;
        font-family: -apple-system, system-ui, sans-serif; font-size: 14px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.4); text-align: center;
        max-width: 500px;
      ">
        <div style="font-weight: 600; margin-bottom: 8px;">
          📭 No archived version found
        </div>
        <div style="opacity: 0.7; font-size: 13px; margin-bottom: 12px;">
          This page hasn't been archived yet. You can submit it for archiving.
        </div>
        <button id="__archive-submit-btn" style="
          background: #4fc3f7; color: #000; border: none; border-radius: 8px;
          padding: 8px 18px; font-weight: 600; cursor: pointer; font-size: 13px;
        ">Submit for Archiving</button>
        <button id="__archive-no-dismiss" style="
          background: none; border: none; color: #888; cursor: pointer;
          font-size: 13px; margin-left: 12px;
        ">Dismiss</button>
      </div>
    `;

    document.body.appendChild(banner);

    document.getElementById("__archive-submit-btn")?.addEventListener("click", () => {
      // archive.is submission URL
      const originalUrl = currentPath.replace(/^\//, "");
      window.location.href = `https://archive.is/?run=1&url=${encodeURIComponent(originalUrl)}`;
    });

    document.getElementById("__archive-no-dismiss")?.addEventListener("click", () => {
      banner.remove();
    });
  }

  // Start after a short delay to let the page render
  setTimeout(() => attemptRedirect(), 500);
})();
