# Twitch 2K (1440p) Quality Unlocker — Vercel Relay + Extension

Unlock **1440p60 (2K)** on Twitch **live streams and VODs** in region-restricted countries **without a VPN** and with **zero video slowdown**.

## Why Vercel Instead of Cloudflare Workers?

Twitch restricts 1440p playback (`AUTHZ_GEO` / *"The disabled quality settings are not currently supported in your location"*) based on the IP region that fetches your playback token and HLS playlist.

- **Fixed supported region (free):** Cloudflare Workers runs on the edge PoP closest to you — so in countries like Sri Lanka (Colombo PoP), India, or parts of Asia/Eastern Europe, a default Cloudflare Worker still runs in an unsupported region. Vercel's Free Hobby plan lets you **pin your relay to a fixed supported region** (default: **`iad1` US East**, or **`dxb1` Dubai**, **`fra1` Frankfurt**, **`lhr1` London**, **`hnd1` Tokyo**, **`syd1` Sydney**) with **no credit card required**.
- **Works on live streams & VODs:** Hooks Twitch's `amazon-ivs-wasmworker` **Blob Web Worker** (`window.Worker`), main-thread `fetch`, and `XMLHttpRequest` synchronously at `document_start` in `MAIN` world — eliminating async injection races and missed Usher playlist fetches.
- **No VPN lag:** Only the tiny ~2 KB `PlaybackAccessToken` (GQL) and `usher.ttvnw.net` playlist requests pass through your personal relay. All actual video segments download directly from Twitch's nearest CDN.
- **Private & safe:** Because Twitch requires a logged-in account for 1440p, your `Authorization` header is sent **only to your own Vercel deployment** — never to a third-party public proxy. The relay also strictly allowlists `https://usher.ttvnw.net` and `https://gql.twitch.tv/gql` so nobody can abuse it as an open proxy.

```text
Browser (MAIN world + Patched IVS Web Worker)        Your Vercel Relay (iad1)            Twitch
  │                                                         │                              │
  ├─ POST PlaybackAccessToken (GQL, live & VOD) ───────────►├─ forward to gql.twitch.tv ──►│
  │◄─ US-region PlaybackAccessToken ────────────────────────┤◄─ token response ────────────┤
  │                                                         │                              │
  ├─ GET ?usher=https://usher.ttvnw.net/... (in Worker) ───►├─ forward to usher.ttvnw.net ►│
  │◄─ .m3u8 playlist with 1440p60 unlocked ─────────────────┤◄─ playlist response ─────────┤
  │                                                         │                              │
  ├─ 1440p video segments (direct, zero proxy/VPN overhead) ──────────────────────────────►│
```

---

## Setup Guide

### Step 1 — Deploy Your Free Personal Relay on Vercel

#### Option A: One-Click Deploy (Easiest)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fitzenzy2%2Ftwitch-2k-vercel&root-directory=relay&project-name=my-twitch-relay)

1. Click **Deploy with Vercel** above and sign in with GitHub (Free Hobby plan, no credit card needed).
2. Click **Create** and wait ~15 seconds for deployment to finish.
3. Open your **short Production domain** (e.g. `https://your-relay.vercel.app`) — you should see:
   ```json
   {"name":"Twitch 2K Quality Unlocker Relay (Vercel)","status":"running","region":"iad1",...}
   ```

> **Important:** Always copy your **short Production domain** (`https://<your-project>.vercel.app`), **not** a deployment-specific URL containing a random hash (e.g. `https://your-relay-abc123-user-projects.vercel.app`). Vercel enables login protection on deployment-specific URLs, which blocks browser CORS requests from Twitch.

#### Option B: Deploy via Vercel CLI

```bash
git clone https://github.com/itzenzy2/twitch-2k-vercel.git
cd twitch-2k-vercel/relay
npx vercel login
npx vercel --prod
```

Copy the **Production** URL printed at the end (`https://<your-project>.vercel.app`).

---

### Step 2 — Install the Browser Extension (Chrome / Edge / Brave)

1. Download and extract the latest extension ZIP from [**Releases**](https://github.com/itzenzy2/twitch-2k-vercel/releases) (or use the `extension/` folder from this repo).
2. Open `chrome://extensions/` (or `edge://extensions/`).
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the extracted `extension` folder.

---

### Step 3 — Connect & Unlock 1440p

1. Click the **Twitch 2K Unlocker** icon in your browser toolbar.
2. Paste your **Production** Vercel URL (e.g. `https://your-relay.vercel.app`) into **Relay URL**.
3. Click **Test** — it should confirm `Connected (region: iad1)`.
4. Toggle **Enable bypass** to **ON**.
5. Make sure you are **logged into Twitch**, open a live stream or VOD broadcasting in 1440p, and hard-refresh (`Ctrl + Shift + R`).
6. Open **⚙️ → Quality** — **1440p60** should now be selectable.

---

## Changing the Relay Region (Optional)

By default, [`relay/vercel.json`](relay/vercel.json) pins the function to **`iad1` (US East)** because Twitch's own APIs run in AWS US and US 1440p support is universally enabled.

You can switch `"iad1"` to any other Twitch-supported region and redeploy:
- `iad1` — Washington, D.C., USA (default)
- `dxb1` — Dubai, UAE
- `fra1` — Frankfurt, Germany
- `lhr1` — London, UK
- `hnd1` — Tokyo, Japan
- `syd1` — Sydney, Australia

---

## Requirements & Troubleshooting

| Problem | Fix |
|---|---|
| **1440p still greyed out (Windows)** | Twitch uses **HEVC (H.265)** for 1440p. Use **Chrome**, **Edge**, or **Brave** (Firefox on Windows often reports no HEVC support), turn on **Graphics/Hardware Acceleration** in browser settings, and install **HEVC Video Extensions** from the Microsoft Store if missing. |
| **CORS / `Failed to fetch` in DevTools (`F12`)** | You likely pasted a protected deployment URL (`-...-projects.vercel.app`) instead of your short Production URL (`https://<project>.vercel.app`). Click **Test** in the popup to verify. |
| **No 1440p option at all** | Make sure you're **logged into Twitch** (logged-out viewers are capped at 1080p) and that the streamer actually broadcasts in 1440p via Enhanced Broadcasting. |
| **Conflicting extensions** | Disable other Twitch proxy extensions while using this one so hooks don't collide. |
| **Verify it's active** | Press `F12` → **Console** on Twitch and filter for `Twitch 2K`. You should see `GQL PlaybackAccessToken proxied OK (region: iad1)` and `Usher proxied OK (region: iad1)`. |

---

## Local Testing

```bash
cd relay
npm test
```

## Project Structure

```text
├── extension/              Chrome / Edge / Brave Manifest V3 extension
│   ├── manifest.json       MAIN-world + ISOLATED document_start scripts
│   ├── page.js             Hooks window.Worker, window.fetch, and XMLHttpRequest
│   ├── content.js          Syncs chrome.storage.local <-> localStorage
│   ├── background.js       Service worker state & badge
│   ├── popup.html/css/js   Popup UI with live relay connectivity test
│   └── icons/              Extension icons
└── relay/                  Deployable Vercel Function (Free Hobby tier)
    ├── api/relay.js        GET ?usher=... and POST {type:"gql"|"usher"} handler
    ├── vercel.json         Fixed region (iad1) + root rewrite
    ├── package.json        ESM config + node:test script
    └── test/relay.test.mjs Unit tests (CORS, GQL headers, Usher, SSRF protection)
```

## Credits & Disclaimer

- Originally inspired by and adapted from [**ddaccu/twitch-2k-unlocker**](https://github.com/ddaccu/twitch-2k-unlocker) (MIT License), with Web Worker interception patterns informed by [**ReYohoho/twitch_quality_proxy**](https://github.com/reyohoho/twitch_quality_proxy) and [**TTV LOL PRO**](https://github.com/younesaassila/ttv-lol-pro).
- Use at your own discretion; Twitch may change its playback endpoints or regional policies at any time.

## License

MIT
