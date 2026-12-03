import test from "node:test";
import assert from "node:assert/strict";
import { GET, OPTIONS, POST } from "../api/relay.js";

test("OPTIONS returns 204 with CORS headers", async () => {
    const res = await OPTIONS();
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(res.headers.get("Access-Control-Allow-Methods") || "", /POST/);
    assert.match(res.headers.get("Access-Control-Expose-Headers") || "", /X-Relay-Region/);
});

test("GET without query returns running health JSON with region and no-store", async () => {
    const prevRegion = process.env.VERCEL_REGION;
    process.env.VERCEL_REGION = "iad1";
    try {
        const req = new Request("https://example.vercel.app/api/relay");
        const res = await GET(req);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("Cache-Control"), "no-store");
        assert.equal(res.headers.get("X-Relay-Region"), "iad1");
        assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
        const json = await res.json();
        assert.equal(json.status, "running");
        assert.equal(json.region, "iad1");
    } finally {
        if (prevRegion === undefined) delete process.env.VERCEL_REGION;
        else process.env.VERCEL_REGION = prevRegion;
    }
});

test("GET ?usher=... proxies valid live and VOD usher.ttvnw.net URLs", async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = null;

    globalThis.fetch = async (url) => {
        capturedUrl = url;
        return new Response("#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=2560x1440\n", {
            status: 200,
            headers: { "Content-Type": "application/vnd.apple.mpegurl" },
        });
    };

    try {
        const vodUsherUrl =
            "https://usher.ttvnw.net/vod/2654321.m3u8?nauthsig=abc&nauth=%7B%22country%22%3A%22US%22%7D&supported_codecs=av1,h265,h264";
        const req = new Request(
            `https://example.vercel.app/api/relay?usher=${encodeURIComponent(vodUsherUrl)}`
        );
        const res = await GET(req);
        assert.equal(res.status, 200);
        assert.equal(capturedUrl, vodUsherUrl);
        assert.equal(res.headers.get("Cache-Control"), "no-store");
        assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
        const text = await res.text();
        assert.match(text, /2560x1440/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("GET ?usher=... blocks non-usher SSRF URLs strictly", async () => {
    const badUrls = [
        "https://evil.example/?x=usher.ttvnw.net",
        "http://usher.ttvnw.net/vod/123.m3u8",
        "https://usher.ttvnw.net.evil.example/vod/123.m3u8",
        "",
    ];

    for (const url of badUrls) {
        const req = new Request(
            `https://example.vercel.app/api/relay?usher=${encodeURIComponent(url)}`
        );
        const res = await GET(req);
        assert.equal(res.status, 400, `Expected 400 for GET usher URL: ${url}`);
    }
});

test("POST rejects malformed JSON with 400", async () => {
    const req = new Request("https://example.vercel.app/api/relay", {
        method: "POST",
        body: "{not-json",
    });
    const res = await POST(req);
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.match(json.error, /Invalid JSON/i);
});

test("POST forwards GQL requests sent as text/plain including Client-Integrity & X-Device-Id", async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = null;
    let capturedInit = null;

    globalThis.fetch = async (url, init) => {
        capturedUrl = url;
        capturedInit = init;
        return new Response(JSON.stringify({ data: { videoPlaybackAccessToken: { value: "ok" } } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        });
    };

    try {
        const gqlBody = JSON.stringify({ operationName: "PlaybackAccessToken" });
        const req = new Request("https://example.vercel.app/api/relay", {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=UTF-8" },
            body: JSON.stringify({
                type: "gql",
                body: gqlBody,
                clientId: "test-client-id",
                auth: "OAuth test-token",
                deviceId: "test-device",
                clientIntegrity: "v4.public.integrity",
                clientSessionId: "sess-123",
                clientVersion: "abc-ver",
            }),
        });

        const res = await POST(req);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("Cache-Control"), "no-store");
        assert.equal(capturedUrl, "https://gql.twitch.tv/gql");
        assert.equal(capturedInit.method, "POST");
        assert.equal(capturedInit.body, gqlBody);
        assert.equal(capturedInit.headers["Client-ID"], "test-client-id");
        assert.equal(capturedInit.headers["Authorization"], "OAuth test-token");
        assert.equal(capturedInit.headers["Device-ID"], "test-device");
        assert.equal(capturedInit.headers["X-Device-Id"], "test-device");
        assert.equal(capturedInit.headers["Client-Integrity"], "v4.public.integrity");
        assert.equal(capturedInit.headers["Client-Session-Id"], "sess-123");
        assert.equal(capturedInit.headers["Client-Version"], "abc-ver");
        const json = await res.json();
        assert.equal(json.data.videoPlaybackAccessToken.value, "ok");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("POST forwards valid HTTPS usher.ttvnw.net playlist URLs", async () => {
    const originalFetch = globalThis.fetch;
    let capturedUrl = null;

    globalThis.fetch = async (url) => {
        capturedUrl = url;
        return new Response("#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=2560x1440\n", {
            status: 200,
            headers: { "Content-Type": "application/vnd.apple.mpegurl" },
        });
    };

    try {
        const usherUrl = "https://usher.ttvnw.net/api/v2/channel/hls/example.m3u8?token=abc";
        const req = new Request("https://example.vercel.app/api/relay", {
            method: "POST",
            body: JSON.stringify({ type: "usher", url: usherUrl }),
        });

        const res = await POST(req);
        assert.equal(res.status, 200);
        assert.equal(capturedUrl, usherUrl);
        assert.equal(res.headers.get("Content-Type"), "application/vnd.apple.mpegurl");
        assert.equal(res.headers.get("Cache-Control"), "no-store");
        const text = await res.text();
        assert.match(text, /2560x1440/);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("POST blocks SSRF / non-usher URLs strictly", async () => {
    const badUrls = [
        "https://evil.example/?x=usher.ttvnw.net",
        "http://usher.ttvnw.net/api/channel/hls/test.m3u8",
        "https://usher.ttvnw.net.evil.example/test.m3u8",
        "not-a-url",
        "",
    ];

    for (const url of badUrls) {
        const req = new Request("https://example.vercel.app/api/relay", {
            method: "POST",
            body: JSON.stringify({ type: "usher", url }),
        });
        const res = await POST(req);
        assert.equal(res.status, 400, `Expected 400 for URL: ${url}`);
    }
});

test("POST rejects unknown relay type with 400", async () => {
    const req = new Request("https://example.vercel.app/api/relay", {
        method: "POST",
        body: JSON.stringify({ type: "other" }),
    });
    const res = await POST(req);
    assert.equal(res.status, 400);
});
