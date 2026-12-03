// ============================================================
// Twitch 2K Quality Unlocker — MAIN-World Interceptor
// ============================================================
// Runs synchronously in the page MAIN world at document_start,
// BEFORE Twitch creates its player Web Worker or requests
// PlaybackAccessToken.
//
// Intercepts:
//   1. gql.twitch.tv/gql PlaybackAccessToken (live + VOD)
//      -> POST to personal relay
//   2. usher.ttvnw.net playlists inside Twitch's Blob Web Worker
//      (amazon-ivs-wasmworker) AND on the main thread (fetch + XHR)
//      -> GET ?usher=... via personal relay
//
// Actual video chunks (cloudfront/ttvnw) stream directly.
// ============================================================

(function () {
    "use strict";

    const TAG = "[Twitch 2K]";
    const KEY_ENABLED = "t2k_enabled";
    const KEY_PROXY_URL = "t2k_proxy_url";
    const USHER_PREFIX = "https://usher.ttvnw.net/";

    const config = {
        enabled: false,
        relayEndpoint: "",
    };

    function normalizeRelayEndpoint(rawUrl) {
        if (typeof rawUrl !== "string") return "";
        const trimmed = rawUrl.trim();
        if (!trimmed) return "";
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
                return "";
            }
            // If user entered root Vercel URL (e.g. https://app.vercel.app),
            // target /api/relay directly to avoid rewrite ambiguity with ?usher=...
            if (parsed.pathname === "/" || parsed.pathname === "") {
                parsed.pathname = "/api/relay";
            }
            return parsed.toString().replace(/\/+$/, "");
        } catch {
            return "";
        }
    }

    function applyConfig(enabled, proxyUrl) {
        config.enabled = !!enabled;
        config.relayEndpoint = normalizeRelayEndpoint(proxyUrl);
    }

    // 1. Read synchronously from localStorage at t=0ms (zero race condition)
    try {
        applyConfig(
            localStorage.getItem(KEY_ENABLED) === "true",
            localStorage.getItem(KEY_PROXY_URL) || ""
        );
    } catch {
        // Ignore if localStorage unavailable
    }

    // 2. Receive immediate updates from isolated content.js
    window.addEventListener("t2k-config", (event) => {
        const detail = event?.detail;
        if (!detail) return;
        applyConfig(detail.enabled, detail.proxyUrl);
        console.log(
            TAG,
            "Config synced:",
            config.enabled ? `ON (${config.relayEndpoint})` : "OFF"
        );
    });

    function buildUsherProxyUrl(usherUrl) {
        if (
            !config.enabled ||
            !config.relayEndpoint ||
            typeof usherUrl !== "string" ||
            !usherUrl.startsWith(USHER_PREFIX)
        ) {
            return null;
        }
        return `${config.relayEndpoint}?usher=${encodeURIComponent(usherUrl)}`;
    }

    const NATIVE_FETCH = window.fetch.bind(window);
    const NATIVE_XHR = window.XMLHttpRequest;
    const NATIVE_XHR_OPEN = NATIVE_XHR.prototype.open;
    const NATIVE_WORKER = window.Worker;

    // ---- Helper: Code injected into Twitch's player Web Worker ----
    function buildWorkerHookCode(relayEndpoint) {
        return `
(function () {
    "use strict";
    var RELAY = ${JSON.stringify(relayEndpoint)};
    var USHER_PREFIX = "https://usher.ttvnw.net/";

    function rewriteUsher(url) {
        if (typeof url === "string" && url.indexOf(USHER_PREFIX) === 0) {
            return RELAY + "?usher=" + encodeURIComponent(url);
        }
        return null;
    }

    if (typeof self.fetch === "function") {
        var nativeFetch = self.fetch.bind(self);
        self.fetch = function (input, init) {
            try {
                var rawUrl =
                    typeof input === "string"
                        ? input
                        : input instanceof URL
                            ? input.href
                            : input instanceof Request
                                ? input.url
                                : "";
                var proxied = rewriteUsher(rawUrl);
                if (proxied) {
                    console.log("[Twitch 2K Worker] Proxying Usher fetch:", rawUrl.slice(0, 70));
                    var safeInit = init && init.signal ? { signal: init.signal } : undefined;
                    return nativeFetch(proxied, safeInit).then(
                        function (res) {
                            if (res.ok) {
                                console.log("[Twitch 2K Worker] Usher proxied OK (region:", res.headers.get("X-Relay-Region") || "?", ")");
                                return res;
                            }
                            console.warn("[Twitch 2K Worker] Relay returned", res.status, "- falling back to direct");
                            return nativeFetch(input, init);
                        },
                        function (err) {
                            console.warn("[Twitch 2K Worker] Relay failed - falling back to direct:", err);
                            return nativeFetch(input, init);
                        }
                    );
                }
            } catch (err) {
                console.warn("[Twitch 2K Worker] fetch hook error:", err);
            }
            return nativeFetch(input, init);
        };
    }

    if (typeof XMLHttpRequest !== "undefined" && XMLHttpRequest.prototype) {
        var nativeOpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (method, url) {
            try {
                var rawUrl = typeof url === "string" ? url : url instanceof URL ? url.href : "";
                var proxied = rewriteUsher(rawUrl);
                if (proxied) {
                    console.log("[Twitch 2K Worker] Proxying Usher XHR:", rawUrl.slice(0, 70));
                    var args = Array.prototype.slice.call(arguments);
                    args[1] = proxied;
                    return nativeOpen.apply(this, args);
                }
            } catch (err) {
                console.warn("[Twitch 2K Worker] XHR hook error:", err);
            }
            return nativeOpen.apply(this, arguments);
        };
    }

    console.log("[Twitch 2K Worker] Hooks installed ->", RELAY);
})();
`;
    }

    // ---- 1. Hook window.Worker (CRITICAL: Twitch fetches Usher inside a Blob Worker) ----
    if (typeof NATIVE_WORKER === "function") {
        const PatchedWorker = function (scriptURL, options) {
            if (config.enabled && config.relayEndpoint) {
                const urlStr =
                    typeof scriptURL === "string"
                        ? scriptURL
                        : scriptURL instanceof URL
                            ? scriptURL.href
                            : "";

                try {
                    if (urlStr.startsWith("blob:")) {
                        const xhr = new NATIVE_XHR();
                        xhr.open("GET", urlStr, false);
                        xhr.send();

                        if (xhr.status === 200 || xhr.status === 0) {
                            const patchedCode =
                                buildWorkerHookCode(config.relayEndpoint) +
                                "\n" +
                                xhr.responseText;
                            const blob = new Blob([patchedCode], {
                                type: "application/javascript",
                            });
                            const newUrl = URL.createObjectURL(blob);
                            console.log(TAG, "Patched blob Web Worker");
                            return new NATIVE_WORKER(newUrl, options);
                        }
                    } else if (
                        urlStr.includes("amazon-ivs-wasmworker") &&
                        options?.type !== "module"
                    ) {
                        const patchedCode =
                            buildWorkerHookCode(config.relayEndpoint) +
                            `\nimportScripts(${JSON.stringify(urlStr)});\n`;
                        const blob = new Blob([patchedCode], {
                            type: "application/javascript",
                        });
                        const newUrl = URL.createObjectURL(blob);
                        console.log(TAG, "Patched IVS script Web Worker");
                        return new NATIVE_WORKER(newUrl, options);
                    }
                } catch (err) {
                    console.warn(TAG, "Failed to patch Web Worker, using original:", err);
                }
            }

            return new NATIVE_WORKER(scriptURL, options);
        };

        PatchedWorker.prototype = NATIVE_WORKER.prototype;
        Object.setPrototypeOf(PatchedWorker, NATIVE_WORKER);
        window.Worker = PatchedWorker;
    }

    // ---- 2. Hook window.fetch (PlaybackAccessToken GQL + main-thread Usher) ----
    function extractHeadersLower(input, init) {
        const result = {};
        let headers = init?.headers;
        if (!headers && input instanceof Request) {
            headers = input.headers;
        }
        if (headers instanceof Headers) {
            headers.forEach((value, key) => {
                result[key.toLowerCase()] = value;
            });
        } else if (Array.isArray(headers)) {
            for (const pair of headers) {
                if (Array.isArray(pair) && pair.length >= 2) {
                    result[String(pair[0]).toLowerCase()] = String(pair[1]);
                }
            }
        } else if (typeof headers === "object" && headers !== null) {
            for (const [key, value] of Object.entries(headers)) {
                result[key.toLowerCase()] = String(value);
            }
        }
        return result;
    }

    window.fetch = async function (input, init) {
        if (config.enabled && config.relayEndpoint) {
            try {
                const url =
                    typeof input === "string"
                        ? input
                        : input instanceof URL
                            ? input.href
                            : input instanceof Request
                                ? input.url
                                : "";

                // (a) GQL PlaybackAccessToken (live + VOD)
                if (url.includes("gql.twitch.tv/gql")) {
                    let bodyText = null;
                    if (init?.body) {
                        if (typeof init.body === "string") {
                            bodyText = init.body;
                        } else if (
                            init.body instanceof ArrayBuffer ||
                            ArrayBuffer.isView(init.body)
                        ) {
                            bodyText = new TextDecoder().decode(init.body);
                        }
                    } else if (input instanceof Request) {
                        bodyText = await input.clone().text();
                    }

                    if (bodyText && /PlaybackAccessToken/i.test(bodyText)) {
                        const headers = extractHeadersLower(input, init);
                        const proxyPayload = JSON.stringify({
                            type: "gql",
                            body: bodyText,
                            contentType: headers["content-type"] || "text/plain; charset=UTF-8",
                            clientId: headers["client-id"] || "kimne78kx3ncx6brgo4mv6wki5h1ko",
                            auth: headers["authorization"] || "",
                            deviceId: headers["device-id"] || headers["x-device-id"] || "",
                            clientIntegrity: headers["client-integrity"] || "",
                            clientSessionId: headers["client-session-id"] || "",
                            clientVersion: headers["client-version"] || "",
                        });

                        try {
                            const proxyResponse = await NATIVE_FETCH(config.relayEndpoint, {
                                method: "POST",
                                body: proxyPayload,
                                signal: init?.signal,
                            });

                            if (proxyResponse.ok) {
                                console.log(
                                    TAG,
                                    "GQL PlaybackAccessToken proxied OK (region:",
                                    proxyResponse.headers.get("X-Relay-Region") || "?",
                                    ")"
                                );
                                return proxyResponse;
                            }
                            console.warn(TAG, "GQL relay returned", proxyResponse.status);
                        } catch (err) {
                            console.warn(TAG, "GQL relay failed, falling back to direct:", err);
                        }
                    }
                }

                // (b) Main-thread Usher fallback
                const proxiedUsher = buildUsherProxyUrl(url);
                if (proxiedUsher) {
                    try {
                        const safeInit = init?.signal ? { signal: init.signal } : undefined;
                        const proxyResponse = await NATIVE_FETCH(proxiedUsher, safeInit);
                        if (proxyResponse.ok) {
                            console.log(
                                TAG,
                                "Main-thread Usher proxied OK (region:",
                                proxyResponse.headers.get("X-Relay-Region") || "?",
                                ")"
                            );
                            return proxyResponse;
                        }
                        console.warn(TAG, "Usher relay returned", proxyResponse.status);
                    } catch (err) {
                        console.warn(TAG, "Usher relay failed, falling back to direct:", err);
                    }
                }
            } catch (err) {
                console.error(TAG, "Fetch interceptor error:", err);
            }
        }

        return NATIVE_FETCH(input, init);
    };

    // ---- 3. Hook main-thread XMLHttpRequest.prototype.open ----
    NATIVE_XHR.prototype.open = function (method, url, ...rest) {
        try {
            const urlStr = typeof url === "string" ? url : url instanceof URL ? url.href : "";
            const proxied = buildUsherProxyUrl(urlStr);
            if (proxied) {
                console.log(TAG, "Main-thread XHR Usher proxied");
                return NATIVE_XHR_OPEN.call(this, method, proxied, ...rest);
            }
        } catch (err) {
            console.warn(TAG, "XHR hook error:", err);
        }
        return NATIVE_XHR_OPEN.call(this, method, url, ...rest);
    };

    console.log(
        TAG,
        "MAIN-world hooks installed:",
        config.enabled ? `ON (${config.relayEndpoint})` : "waiting for config / OFF"
    );
})();
