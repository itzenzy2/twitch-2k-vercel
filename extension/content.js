// ============================================================
// Twitch 2K Quality Unlocker — Isolated Content Script
// ============================================================
// Syncs extension settings from chrome.storage.local into
// window.localStorage and notifies the MAIN-world page.js
// immediately (eliminating async script-injection races).
// ============================================================

(function () {
    "use strict";

    const KEY_ENABLED = "t2k_enabled";
    const KEY_PROXY_URL = "t2k_proxy_url";

    function syncToPage(enabled, proxyUrl) {
        const cleanEnabled = !!enabled;
        const cleanUrl = typeof proxyUrl === "string" ? proxyUrl.trim() : "";

        try {
            localStorage.setItem(KEY_ENABLED, cleanEnabled ? "true" : "false");
            localStorage.setItem(KEY_PROXY_URL, cleanUrl);
        } catch {
            // Ignore storage restrictions on sandboxed frames
        }

        window.dispatchEvent(
            new CustomEvent("t2k-config", {
                detail: { enabled: cleanEnabled, proxyUrl: cleanUrl },
            })
        );
    }

    chrome.storage.local.get(["enabled", "proxyUrl"], (data) => {
        if (chrome.runtime.lastError || !data) return;
        syncToPage(data.enabled, data.proxyUrl);
    });

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (!changes.enabled && !changes.proxyUrl) return;
        chrome.storage.local.get(["enabled", "proxyUrl"], (data) => {
            if (chrome.runtime.lastError || !data) return;
            syncToPage(data.enabled, data.proxyUrl);
        });
    });
})();
