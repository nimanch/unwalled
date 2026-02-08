# Unwalled — Edge Browser Extension

## Overview

A Microsoft Edge browser extension that **dynamically detects paywalls** on any webpage and seamlessly redirects through **archive.is** to the final archived snapshot — no static domain list required.

### User Flow

1. User navigates to any article (e.g. `https://www.nytimes.com/2026/02/06/some-article`)
2. Page loads → content script scans the DOM for paywall signals
3. Paywall detected → extension redirects to `https://archive.is/https://www.nytimes.com/2026/02/06/some-article`
4. On the archive.is results page, extension automatically finds the **newest snapshot URL** (e.g. `https://archive.is/26O8l`)
5. Extension redirects to that snapshot URL
6. User reads the full article — paywall bypassed ✅

---

## Architecture

### Components

| File                 | Purpose                                                                            |
| -------------------- | ---------------------------------------------------------------------------------- |
| `manifest.json`      | Extension manifest (Manifest V3)                                                   |
| `background.js`      | Service worker — coordinates messaging, manages state, handles redirects           |
| `content-detect.js`  | Content script (all pages) — detects paywalls using multi-signal scoring           |
| `content-archive.js` | Content script (archive.is only) — extracts newest snapshot URL and auto-redirects |
| `popup.html`         | Toggle UI — on/off switch for the extension                                        |
| `popup.js`           | Logic for the toggle popup                                                         |
| `popup.css`          | Styling for the popup                                                              |
| `icons/`             | Extension icons (16, 48, 128 px)                                                   |

### Key Design Decisions

- **Manifest V3** — required for modern Edge extensions
- **Dynamic paywall detection** — no static domain list; instead, a content script runs on every page and uses a **weighted scoring system** across multiple detection strategies
- **Two content scripts** — one for paywall detection (runs on all pages), one for archive.is auto-redirect
- **Content script on archive.is** — parses the results page DOM to find the newest snapshot link and redirects
- **Toggle state** — stored in `chrome.storage.local` so it persists across sessions
- **Always-on score display** — paywall detection runs on every page regardless of toggle state; the confidence score is always shown in the extension badge and popup. The toggle only controls whether auto-redirect happens.
- **User-initiated redirect option** — in addition to auto-detect, provide a right-click context menu "Redirect" for manual use

---

## Paywall Detection Strategy (Weighted Scoring)

The extension uses a **multi-signal scoring system** to detect paywalls dynamically. Each signal contributes points; a combined threshold triggers the redirect.

### Signal 1: Schema.org / JSON-LD (50 points) ⭐ Highest confidence

Google **requires** publishers to declare paywalled content via structured data. We parse `<script type="application/ld+json">` blocks for:

- `"isAccessibleForFree": false` → **paywall confirmed** (50 pts)
- `"hasPart"` with `"isAccessibleForFree": false` → partial paywall (40 pts)

**Why it's reliable:** Major publishers (NYT, WSJ, WaPo, Bloomberg) must comply with Google's structured data requirements for search indexing.

### Signal 2: Meta Tags (30 points)

Check for Open Graph and custom paywall meta tags:

- `<meta property="article:content_tier" content="locked">` → 30 pts
- `<meta property="article:content_tier" content="metered">` → 20 pts
- `<meta name="cXenseParse:paywall" content="true">` → 25 pts
- `<meta name="premium" content="true">` → 20 pts

### Signal 3: CSS/DOM Paywall Overlay Detection (25 points)

Scan for common paywall UI patterns:

- **Overlay selectors**: `.paywall`, `.paywall-overlay`, `.subscription-wall`, `[data-paywall]`, `.piano-template-modal`, `.tp-modal`, `.gate-overlay`, `.meter-wall`, `#gateway-content`, `.article-barrier`, `.css-gate`
- **Fixed position overlays** covering > 30% of viewport with high z-index
- **Blur filters** (`filter: blur(...)`) applied to article content
- **Scroll locks** (`overflow: hidden` on `<body>`)

### Signal 4: Content Truncation Patterns (20 points)

Detect text-based paywall indicators:

- Keyword scan of visible text: `"subscribe to read"`, `"subscribe to continue"`, `"premium members only"`, `"to continue reading"`, `"create a free account"`, `"exclusive to subscribers"`, `"this article is for subscribers"`
- Article container with `max-height` + `overflow: hidden` or gradient fade-out mask

### Signal 5: Cookie/Metering Hints (10 points)

- Check for metering-related cookies: `meter_count`, `article_count`, `paywall_viewed`
- Presence of `piano` or `tinypass` script tags (common paywall SDK)

### Scoring Thresholds

| Score     | Action (when toggle ON)                                             | Badge Display (always)       |
| --------- | ------------------------------------------------------------------- | ---------------------------- |
| **50+**   | High confidence — auto-redirect to archive.is                       | 🔴 Red badge with score      |
| **30–49** | Medium confidence — show notification with "Read on Archive" button | 🟡 Yellow badge with score   |
| **< 30**  | No action — page is likely free                                     | 🟢 Green badge (or no badge) |

> **Note:** The badge score and color are always visible regardless of toggle state. This lets the user see at a glance whether the current page has a paywall, even if auto-redirect is off.

---

## Task Breakdown

### Phase 1: Project Scaffolding

- [x] **1.1** Create `manifest.json` with Manifest V3 structure, permissions (`storage`, `activeTab`, `tabs`, `scripting`, `contextMenus`), host permissions for `<all_urls>` and `*://archive.is/*`
- [x] **1.2** Create SVG-based extension icons (16×16, 48×48, 128×128)

### Phase 2: Paywall Detection Engine (Content Script — all pages)

- [x] **2.1** Create `content-detect.js` scaffold with scoring system
- [x] **2.2** Implement **Signal 1**: Schema.org / JSON-LD parser — scan `<script type="application/ld+json">` for `isAccessibleForFree`
- [x] **2.3** Implement **Signal 2**: Meta tag scanner — check `article:content_tier`, `cXenseParse:paywall`, `premium` meta tags
- [x] **2.4** Implement **Signal 3**: DOM/CSS overlay detector — match known paywall selectors (60+ patterns), detect fullscreen overlays, blur filters, scroll locks, subscribe CTA buttons
- [x] **2.5** Implement **Signal 4**: Content truncation detector — keyword scan for subscribe prompts, truncated article bodies
- [x] **2.6** Implement **Signal 5**: Cookie/SDK detection — check for paywall SDK scripts (`piano`, `tinypass`) and metering cookies
- [x] **2.7** Implement score aggregation and threshold logic — **always** send score to background script (not just when paywall detected)

### Phase 3: Background Service Worker

- [x] **3.1** Create `background.js` service worker
- [x] **3.2** Listen for paywall-detected messages from `content-detect.js`
- [x] **3.3** Handle redirect to `https://archive.is/<original_url>` when score ≥ 50
- [x] **3.4** Show notification with "Read on Archive" button when score is 30–49
- [x] **3.5** Store and check toggle state (`enabled`/`disabled`) from `chrome.storage.local` — toggle controls redirect only, not detection
- [x] **3.6** Implement context menu: "Redirect" for manual redirect
- [x] **3.7** **Always** update extension icon badge with paywall confidence score and color (🔴 red ≥50, 🟡 yellow 30–49, 🟢 green <30) — runs regardless of toggle state
- [x] **3.8** Store per-tab detection results so popup can display detailed score breakdown

### Phase 4: Auto-Follow to Snapshot (Content Script — archive.is)

- [x] **4.1** Create `content-archive.js` content script that runs on `archive.is` result pages
- [x] **4.2** Parse the archive.is search results page — the newest snapshot appears first as a link like `https://archive.is/XXXXX` (short hash URL)
- [x] **4.3** Auto-redirect to the newest snapshot URL
- [x] **4.4** Add guards: only redirect on **search/results** pages (URL contains the original URL path), NOT on actual snapshot pages (URL is `archive.is/<hash>`)
- [x] **4.5** Handle "no results" case — show notification and offer to submit the page for archiving

### Phase 5: Popup UI (Toggle On/Off)

- [x] **5.1** Create `popup.html` with a toggle switch UI
- [x] **5.2** Create `popup.css` with styling (clean dark theme)
- [x] **5.3** Create `popup.js` — read/write toggle state to `chrome.storage.local`
- [x] **5.4** Show **paywall confidence score** in popup with breakdown by signal (JSON-LD, meta tags, DOM overlays, truncation, SDK) — always visible regardless of toggle
- [x] **5.5** Show color-coded confidence level label (High / Medium / Low) and the overall score number
- [x] **5.6** Show toggle status and a manual "Redirect" button in popup\n- [x] **5.7** Prominent "Manual Override" section in popup — allows user to force archive.is redirect regardless of detection score

### Phase 6: Polish & Edge Compatibility

- [ ] **6.1** Test full detection → redirect → snapshot flow end-to-end in Microsoft Edge
- [ ] **6.2** Handle edge cases (archive.is is down, no archived version, slow page loads)
- [x] **6.3** Add debouncing / `MutationObserver` for SPAs that load paywall overlays after initial render
- [x] **6.4** Add a brief README with installation and usage instructions
- [x] **6.5** Update README with full feature docs, redirect flow explanation, and mobile Edge installation instructions

---

## Permissions Rationale

| Permission                           | Why                                                    |
| ------------------------------------ | ------------------------------------------------------ |
| `storage`                            | Persist on/off toggle state                            |
| `activeTab`                          | Access current tab URL and contents                    |
| `tabs`                               | Read tab URL for redirect logic                        |
| `scripting`                          | Inject content scripts dynamically if needed           |
| `contextMenus`                       | Right-click "Redirect" option                          |
| `host_permissions: <all_urls>`       | Content script must run on any page to detect paywalls |
| `host_permissions: *://archive.is/*` | Content script injection on archive.is for auto-follow |

---

## archive.is Results Page Structure

The search results page at `https://archive.is/<url>` shows snapshots ordered **newest first**. Key DOM structure:

- Each snapshot is a link in the results list with href like `https://archive.is/XXXXX` (5-char hash)
- The **first link** in the results that matches `archive.is/<short_hash>` pattern is the newest snapshot
- Snapshot pages themselves have a different URL structure and contain the archived content directly

**Detection logic for content-archive.js:**

- If the current URL matches `archive.is/http` or `archive.is/https` → this is a **results page** → extract first snapshot link
- If the current URL matches `archive.is/<5-char-hash>` → this is a **snapshot page** → do nothing (user is reading the article)

---

## Risk & Mitigations

| Risk                                  | Mitigation                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| False positive paywall detection      | Weighted scoring system with conservative threshold; medium-confidence shows notification instead of auto-redirect |
| False negative (paywall not detected) | Multiple detection signals + right-click manual "Redirect" fallback                                                |
| archive.is changes DOM structure      | Content script uses multiple selector strategies; fallback to first `<a>` with `/` + 5-char path                   |
| Infinite redirect loops               | Guard clauses: skip if already on `archive.is`; skip if on snapshot page; skip if page was already checked         |
| archive.is blocks automated requests  | Uses normal browser navigation (not fetch); natural page load timing                                               |
| No archived version exists            | Show notification offering to submit page for archiving                                                            |
| SPA paywall loads after page render   | `MutationObserver` watches for dynamically injected paywall overlays                                               |
| Performance on every page load        | Detection script is lightweight (~5KB); exits early if no article-like content is found                            |

---

## Status: 🚧 Implementation Complete — Ready for Testing
