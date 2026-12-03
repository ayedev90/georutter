const requestGuide = "https://github.com/ayedev90/georutter/issues/new?title=Request%20a%20source%20guide";
const trackedPath = /^\/v1\/(?:index\.json|topics\.json|countries\/[a-z0-9-]+\.json|[a-z0-9-]+\/[a-z0-9-]+(?:\/detail)?\.json)$/;
const guidePath = /^\/[a-z0-9-]+\/[a-z0-9-]{4,}\/$/;
const localizedPath = /^\/[a-z0-9-]+\/([a-z]{2,3})\/(?:([a-z0-9-]{4,})\/)?$/;
// These are self-declared User-Agent names, not verified bot identities.
const knownClient = /\b(ChatGPT-User|Claude-User|Claude-Agent|Perplexity-User|MistralAI-User|DuckAssistBot|OAI-SearchBot|Claude-SearchBot|PerplexityBot|Googlebot|Bingbot|Applebot|DuckDuckBot|Baiduspider|YandexBot|GPTBot|ClaudeBot|Google-CloudVertexBot|Google-InspectionTool|GoogleOther|Bytespider|CCBot|Meta-ExternalAgent|Meta-ExternalFetcher|FacebookBot|Amazonbot|SemrushBot|AhrefsBot|PetalBot|BLEXBot|DotBot|MJ12bot)\b/i;
const automation = /\b(?:headlesschrome|phantomjs|selenium|playwright|puppeteer|webdriver|python-requests|urllib|curl|wget|scrapy|httpx|aiohttp|okhttp|go-http-client|apache-httpclient|node-fetch|axios|postmanruntime)\b|\b[\w.-]*(?:bot|crawler|spider)(?=\/|[;\s)]|$)/i;
const chromiumOrSafari = /\bAppleWebKit\/[\d.]+/i;
const browserEngine = /\b(?:Chrome|CriOS|Edg|EdgiOS|OPR|Version|FxiOS)\/[\d.]+/i;
const firefox = /\bGecko\/\d+.*\bFirefox\/[\d.]+/i;
const encoder = new TextEncoder();

function clientName(userAgent, verifiedBot) {
  const declared = userAgent.match(knownClient)?.[1];
  if (declared) return declared.toLowerCase();
  if (verifiedBot || automation.test(userAgent)) return "automated-unknown";
  if (/^Mozilla\/5\.0\s/i.test(userAgent)
      && ((chromiumOrSafari.test(userAgent) && browserEngine.test(userAgent) && /\bSafari\/[\d.]+/i.test(userAgent))
          || firefox.test(userAgent))) return "browser-probable";
  return "unknown";
}

function pagesNoindex(response, hostname) {
  if (hostname !== "georutter.pages.dev") return response;
  const result = new Response(response.body, response);
  result.headers.set("X-Robots-Tag", "noindex");
  return result;
}

async function dailyClientId(request, secret) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !secret) return "";
  const day = new Date().toISOString().slice(0, 10);
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(day + "\n" + ip));
  return Array.from(new Uint8Array(signature).slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function recordRead(request, status, env) {
  if (request.method !== "GET" || status !== 200) return "skipped";

  const url = new URL(request.url);
  const userAgent = request.headers.get("User-Agent") ?? "";
  const isSmokeTest = userAgent === "GeoRutter-Metrics-Smoke";
  if (url.hostname !== (env.GEORUTTER_PREVIEW_HOST ?? "georutter.org")
      || userAgent.startsWith("GeoRutter-Deploy-Check")
      || (env.GEORUTTER_PREVIEW_HOST && !isSmokeTest)) return "skipped";

  const localized = url.pathname.match(localizedPath);
  const format = trackedPath.test(url.pathname) ? "json" : (localized || guidePath.test(url.pathname)) ? "html" : null;
  if (!format) return "skipped";

  if (!env.GEORUTTER_ANALYTICS) return "binding-missing";
  const client = isSmokeTest
    ? "smoke-test"
    : clientName(userAgent, request.cf?.botManagement?.verifiedBot === true);
  const detectedCountry = request.cf?.country;
  const country = typeof detectedCountry === "string" && /^[A-Z]{2}$/.test(detectedCountry)
    ? detectedCountry
    : "";
  let clientId = "";
  try {
    clientId = await dailyClientId(request, env.GEORUTTER_CLIENT_ID_SECRET);
  } catch {
    // Keep counting requests even if the pseudonym cannot be generated.
  }
  try {
    env.GEORUTTER_ANALYTICS.writeDataPoint({
      indexes: [url.pathname],
      blobs: [url.pathname, client, format, country, clientId,
        localized?.[1] ?? "en", localized && !localized[2] ? "index" : "record"],
    });
    return clientId ? "submitted-with-client-id" : "submitted";
  } catch {
    // Metrics must not interrupt API responses.
    return "write-failed";
  }
}

export default {
  async fetch(request, env, ctx) {
    const { hostname, pathname: path } = new URL(request.url);
    const asset = await env.ASSETS.fetch(request);
    if (asset.status === 307 && env.GEORUTTER_PERMANENT_ASSET_REDIRECTS === "true") {
      return pagesNoindex(new Response(asset.body, { status: 308, headers: asset.headers }), hostname);
    }
    if (asset.status !== 404 || !path.startsWith("/v1/")) {
      const analytics = recordRead(request, asset.status, env);
      if (request.headers.get("User-Agent") === "GeoRutter-Metrics-Smoke") {
        const response = new Response(asset.body, asset);
        response.headers.set("X-GeoRutter-Analytics", await analytics);
        // Probe classification without recording the supplied test User-Agent as a real visit.
        const probe = request.headers.get("X-GeoRutter-Client-Probe");
        if (probe) response.headers.set("X-GeoRutter-Client-Probe", clientName(probe, false));
        response.headers.set("Cache-Control", "no-store");
        return pagesNoindex(response, hostname);
      }
      ctx.waitUntil(analytics);
      return pagesNoindex(asset, hostname);
    }

    const body = JSON.stringify({
      status: "not_researched",
      path,
      parent_hint: "Territory codes are hierarchical. Remove the last segment to find a parent territory.",
      index: "/v1/index.json",
      topics: "/v1/topics.json",
      request_guide: requestGuide,
    });
    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    });
    if (hostname === env.GEORUTTER_PREVIEW_HOST) {
      headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return pagesNoindex(new Response(request.method === "HEAD" ? null : body, { status: 404, headers }), hostname);
  },
};
