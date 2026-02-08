# Unwalled — Edge Browser Extension

Automatically detects paywalled articles and seamlessly redirects you to the archived version on [archive.is](https://archive.is) — no multi-hop, no static domain list.

## Features

- **Dynamic paywall detection** — multi-signal scoring system (Schema.org JSON-LD, meta tags, DOM overlays, truncation keywords, paywall SDKs) runs on every page
- **Always-visible confidence score** — color-coded badge shows paywall likelihood at a glance (🔴 high / 🟡 medium / 🟢 green)
- **Direct-to-snapshot redirect** — silently resolves the archive.is snapshot in the background and jumps straight to it (no visible intermediate page)
- **Auto-follow** — if the direct lookup isn't possible, archive.is results pages are automatically followed to the newest snapshot
- **Toggle on/off** — one-click toggle in the popup; detection always runs (badge stays visible), but auto-redirect only fires when ON
- **Manual override** — prominent "Archive This Page" button in the popup for when detection misses a paywall, plus right-click context menu
- **Smart fallback** — if no archived version exists, shows a non-intrusive banner with option to submit the page for archiving (stays on current page)
- **Medium-confidence notification** — in-page banner for borderline detections with one-click archive option

## Installation (Desktop — Edge)

1. Open Microsoft Edge and navigate to `edge://extensions/`
2. Enable **Developer mode** (toggle in the bottom-left)
3. Click **Load unpacked**
4. Select the `archiveext` folder
5. The Unwalled icon (brick wall) will appear in the toolbar

## Installation (Mobile — Edge for Android/iOS)

Edge mobile does **not** support sideloading unpacked extensions. There are two paths:

### Option A: Publish to the Edge Add-ons Store (recommended)

Once published, the extension becomes available on Edge mobile (Android) which supports add-ons:

1. **Package**: Zip the extension files (see [Packaging](#packaging) below)
2. **Submit**: Upload to [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/public/login) ($19 one-time registration)
3. **Wait for approval** (2–7 business days)
4. **On your phone**: Open Edge → **Settings** → **Extensions** → Search for "Unwalled" → **Get**

> **Note**: Edge for iOS has limited extension support as of 2026. Android has full add-on support.

### Option B: Use Edge Canary / Dev channel (Android)

Edge Canary on Android allows installing extensions from the Edge Add-ons store and, in some builds, supports developer mode:

1. Install **Microsoft Edge Canary** from Google Play
2. Navigate to `edge://extensions`
3. If developer mode is available, you can load from a URL or the store
4. Otherwise, publish to the store first (Option A)

### Option C: Sync via Microsoft Account

If the extension is installed on desktop Edge and published to the store:

1. Sign into the **same Microsoft account** on desktop and mobile Edge
2. Enable **extension sync** in Edge settings → Profiles → Sync
3. Extensions installed on desktop will appear on mobile Edge (Android)

## Packaging

To create a `.zip` for store submission or sharing:

```powershell
cd archiveext
Compress-Archive -Path manifest.json, background.js, content-detect.js, content-archive.js, popup.html, popup.css, popup.js, icons -DestinationPath unwalled.zip -Force
```

## Usage

| Action                      | How                                                                  |
| --------------------------- | -------------------------------------------------------------------- |
| **View paywall score**      | Check the badge on the extension icon (🔴 high / 🟡 medium / 🟢 low) |
| **See score breakdown**     | Click the extension icon to open the popup                           |
| **Toggle auto-redirect**    | Use the ON/OFF switch in the popup                                   |
| **Manual override**         | Click "Archive This Page" in the popup (orange button)               |
| **Manually archive a page** | Right-click → "Redirect" context menu                                |

## How Detection Works

The extension uses a weighted scoring system across 5 signals:

| Signal               | Max Points | What It Checks                                                                         |
| -------------------- | ---------- | -------------------------------------------------------------------------------------- |
| Schema.org / JSON-LD | 50         | `isAccessibleForFree: false` in structured data                                        |
| Meta Tags            | 30         | `article:content_tier`, `cXenseParse:paywall`, `premium`                               |
| DOM / CSS Overlays   | 25         | 60+ paywall selectors, fullscreen overlays, blur filters, scroll locks, subscribe CTAs |
| Content Truncation   | 20         | 40+ subscribe/paywall keywords, truncated article bodies, gradient masks               |
| SDK / Cookies        | 10         | Piano, Tinypass, Chargebee, Connext, metering cookies, 20+ SDK patterns                |

**Thresholds:** Score ≥ 50 → auto-redirect | 30–49 → notification | < 30 → no action

> The badge and score are **always visible** regardless of toggle state. The toggle only controls whether auto-redirect fires.

## How Redirect Works

1. Paywall detected → background worker **silently fetches** `archive.is/<url>`
2. Parses the response HTML for the newest snapshot link
3. **Redirects directly** to the final snapshot page (single hop)
4. If no snapshot exists → stays on current page, shows "No archived version" banner with submit option

## Files

```
archiveext/
├── manifest.json        # Extension manifest (MV3)
├── background.js        # Service worker
├── content-detect.js    # Paywall detection (all pages)
├── content-archive.js   # Archive.is auto-follow
├── popup.html           # Popup UI
├── popup.js             # Popup logic
├── popup.css            # Popup styles
├── icons/               # Extension icons
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── PLAN.md              # Project plan & task tracking
└── README.md            # This file
```

## Permissions

| Permission     | Reason                           |
| -------------- | -------------------------------- |
| `storage`      | Persist toggle state             |
| `activeTab`    | Access current tab               |
| `tabs`         | Read tab URLs for redirect logic |
| `scripting`    | Inject notification banner       |
| `contextMenus` | Right-click "Redirect"           |
| `<all_urls>`   | Detect paywalls on any page      |
