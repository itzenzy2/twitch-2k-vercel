// ============================================================
// Twitch 2K Quality Unlocker — Popup Script
// ============================================================

const toggle = document.getElementById("toggle");
const proxyInput = document.getElementById("proxy-url");
const testBtn = document.getElementById("test-btn");
const feedbackEl = document.getElementById("url-feedback");
const statusEl = document.getElementById("status");
const setupLink = document.getElementById("setup-link");

const REPO_GUIDE_URL = "https://github.com/itzenzy2/twitch-2k-vercel#setup-guide";

function showFeedback(text, kind) {
    if (!text) {
        feedbackEl.hidden = true;
        feedbackEl.textContent = "";
        feedbackEl.className = "feedback";
        return;
    }
    feedbackEl.hidden = false;
    feedbackEl.textContent = text;
    feedbackEl.className = `feedback ${kind}`;
}

function normalizeEndpoint(rawUrl) {
    const trimmed = (rawUrl || "").trim();
    if (!trimmed) return "";
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
        if (parsed.pathname === "/" || parsed.pathname === "") {
            parsed.pathname = "/api/relay";
        }
        return parsed.toString().replace(/\/+$/, "");
    } catch {
        return "";
    }
}

function checkDeploymentUrlHint(rawUrl) {
    const trimmed = (rawUrl || "").trim();
    if (/-projects\.vercel\.app/i.test(trimmed)) {
        showFeedback(
            "This looks like a protected deployment URL. Use your short Production URL (https://your-project.vercel.app) instead.",
            "warn"
        );
        return true;
    }
    return false;
}

// ---- Load saved state ----

chrome.runtime.sendMessage({ action: "getStatus" }, (res) => {
    if (!res) return;
    toggle.checked = res.enabled;
    proxyInput.value = res.proxyUrl || "";
    updateStatusText(res.enabled);
    checkDeploymentUrlHint(proxyInput.value);
});

// ---- Toggle handler ----

toggle.addEventListener("change", () => {
    const enabled = toggle.checked;
    const proxyUrl = proxyInput.value.trim();

    if (enabled && !normalizeEndpoint(proxyUrl)) {
        toggle.checked = false;
        proxyInput.focus();
        proxyInput.style.borderColor = "#ff6b6b";
        showFeedback("Enter a valid https:// relay URL before enabling.", "err");
        setTimeout(() => (proxyInput.style.borderColor = ""), 1500);
        return;
    }

    const action = enabled ? "enable" : "disable";
    chrome.runtime.sendMessage({ action, proxyUrl }, () => {
        updateStatusText(enabled);
        if (!checkDeploymentUrlHint(proxyUrl)) {
            showFeedback("", "");
        }
    });
});

// ---- Save proxy URL on blur / Enter ----

function saveProxyUrl() {
    const proxyUrl = proxyInput.value.trim();
    chrome.storage.local.set({ proxyUrl });
    if (!checkDeploymentUrlHint(proxyUrl)) {
        showFeedback("", "");
    }
}

proxyInput.addEventListener("blur", saveProxyUrl);
proxyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        saveProxyUrl();
        testBtn.click();
    }
});

// ---- Test relay connectivity ----

testBtn.addEventListener("click", async () => {
    const rawUrl = proxyInput.value.trim();
    const endpoint = normalizeEndpoint(rawUrl);
    if (!endpoint) {
        showFeedback("Enter a valid https:// URL first.", "err");
        return;
    }

    saveProxyUrl();
    testBtn.disabled = true;
    testBtn.textContent = "...";
    showFeedback("Checking relay...", "warn");

    try {
        const res = await fetch(endpoint, { method: "GET", cache: "no-store" });
        if (!res.ok) {
            showFeedback(`Relay returned HTTP ${res.status}. Check your Production URL.`, "err");
            return;
        }
        const data = await res.json();
        if (data && data.status === "running") {
            const region = data.region || res.headers.get("X-Relay-Region") || "unknown";
            showFeedback(`Connected (region: ${region})`, "ok");
        } else {
            showFeedback("Unexpected response — make sure this points to your relay.", "warn");
        }
    } catch {
        showFeedback(
            "Blocked by CORS or unreachable. Use your short Production URL (https://your-project.vercel.app), not a deployment URL.",
            "err"
        );
    } finally {
        testBtn.disabled = false;
        testBtn.textContent = "Test";
    }
});

// ---- Status text ----

function updateStatusText(enabled) {
    statusEl.classList.remove("active", "inactive");
    if (enabled) {
        statusEl.textContent = "Active — 1440p relay enabled";
        statusEl.classList.add("active");
    } else {
        statusEl.textContent = "Disabled";
        statusEl.classList.add("inactive");
    }
}

// ---- Setup link ----

setupLink.addEventListener("click", (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: REPO_GUIDE_URL });
});
