// ============================================================
// Twitch 2K Quality Unlocker — Vercel Function Relay
// ============================================================
// Deploy this folder to Vercel (Free Hobby tier) pinned to a
// Twitch 1440p-supported region (e.g. iad1 / fra1 / dxb1).
// Supports:
//   - GET /api/relay                 -> health + region check
//   - GET /api/relay?usher=<url>     -> proxies https://usher.ttvnw.net/* (live + VOD)
//   - POST /api/relay {type:"gql"}   -> proxies https://gql.twitch.tv/gql
//   - POST /api/relay {type:"usher"} -> proxies https://usher.ttvnw.net/*
// Only small metadata/playlist requests (~2 KB) pass through here.
// Actual video chunks stream directly from Twitch's CDN.
// ============================================================

const TWITCH_GQL = "https://gql.twitch.tv/gql";
const DEFAULT_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";

const CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "X-Relay-Region",
};

function relayRegion() {
    return process.env.VERCEL_REGION || "local";
}

function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "X-Relay-Region": relayRegion(),
            ...CORS_HEADERS,
        },
    });
}

function isValidUsherUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
        const parsed = new URL(rawUrl);
        return parsed.protocol === "https:" && parsed.hostname === "usher.ttvnw.net";
    } catch {
        return false;
    }
}

async function proxyUsher(usherUrl) {
    if (!isValidUsherUrl(usherUrl)) {
        return jsonResponse({ error: "Invalid usher URL" }, 400);
    }

    const resp = await fetch(usherUrl, {
        headers: {
            "User-Agent": "Mozilla/5.0",
            Accept: "application/x-mpegURL, application/vnd.apple.mpegurl, application/json, text/plain, */*",
        },
    });

    const body = await resp.text();
    return new Response(body, {
        status: resp.status,
        headers: {
            "Content-Type":
                resp.headers.get("Content-Type") ||
                "application/vnd.apple.mpegurl",
            "Cache-Control": "no-store",
            "X-Relay-Region": relayRegion(),
            ...CORS_HEADERS,
        },
    });
}

export async function OPTIONS() {
    return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
    });
}

export async function GET(request) {
    try {
        const reqUrl = request?.url ? new URL(request.url) : null;
        const usherUrl = reqUrl?.searchParams.get("usher");

        if (usherUrl !== null && usherUrl !== undefined) {
            return await proxyUsher(usherUrl);
        }

        return jsonResponse({
            name: "Twitch 2K Quality Unlocker Relay (Vercel)",
            status: "running",
            region: relayRegion(),
            usage: "GET ?usher=<encoded-usher-url> or POST {type:'gql'|'usher', ...}",
        });
    } catch (err) {
        return jsonResponse(
            { error: err instanceof Error ? err.message : "Relay error" },
            502
        );
    }
}

export async function POST(request) {
    let payload;
    try {
        // page.js posts JSON as text/plain (to skip CORS preflight),
        // so parse raw text explicitly instead of relying on Content-Type.
        const rawText = await request.text();
        payload = JSON.parse(rawText);
    } catch {
        return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    if (!payload || typeof payload !== "object") {
        return jsonResponse({ error: "Payload must be a JSON object" }, 400);
    }

    try {
        // ---- GQL: Proxy PlaybackAccessToken request (live + VOD) ----
        if (payload.type === "gql") {
            if (typeof payload.body !== "string" || !payload.body) {
                return jsonResponse({ error: "Missing GQL request body" }, 400);
            }

            const headers = {
                "Content-Type":
                    typeof payload.contentType === "string" && payload.contentType
                        ? payload.contentType
                        : "text/plain; charset=UTF-8",
                "Client-ID":
                    typeof payload.clientId === "string" && payload.clientId
                        ? payload.clientId
                        : DEFAULT_CLIENT_ID,
            };

            if (
                typeof payload.auth === "string" &&
                payload.auth !== "" &&
                payload.auth !== "undefined"
            ) {
                headers["Authorization"] = payload.auth;
            }

            if (typeof payload.deviceId === "string" && payload.deviceId) {
                headers["Device-ID"] = payload.deviceId;
                headers["X-Device-Id"] = payload.deviceId;
            }

            if (typeof payload.clientIntegrity === "string" && payload.clientIntegrity) {
                headers["Client-Integrity"] = payload.clientIntegrity;
            }

            if (typeof payload.clientSessionId === "string" && payload.clientSessionId) {
                headers["Client-Session-Id"] = payload.clientSessionId;
            }

            if (typeof payload.clientVersion === "string" && payload.clientVersion) {
                headers["Client-Version"] = payload.clientVersion;
            }

            const resp = await fetch(TWITCH_GQL, {
                method: "POST",
                headers,
                body: payload.body,
            });

            const body = await resp.text();
            return new Response(body, {
                status: resp.status,
                headers: {
                    "Content-Type": "application/json",
                    "Cache-Control": "no-store",
                    "X-Relay-Region": relayRegion(),
                    ...CORS_HEADERS,
                },
            });
        }

        // ---- Usher: Proxy HLS playlist manifest request ----
        if (payload.type === "usher") {
            return await proxyUsher(payload.url);
        }

        return jsonResponse(
            { error: "Unknown type. Use 'gql' or 'usher'." },
            400
        );
    } catch (err) {
        return jsonResponse(
            { error: err instanceof Error ? err.message : "Relay error" },
            502
        );
    }
}
