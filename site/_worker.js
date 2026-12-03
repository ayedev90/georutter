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

const mcpPath = "/v1/mcp";
const modernMcp = "2026-07-28";
const legacyMcp = ["2025-11-25", "2025-06-18", "2025-03-26"];
const serverInfo = { name: "georutter", title: "GeoRutter", version: "1.0.0", websiteUrl: "https://georutter.org/" };
const mcpInstructions = "GeoRutter is a directory of external data sources, not an inventory of facilities. Check coverage, dates, caveats and original sources before using a guide.";
const territoryProperty = { type: "string", pattern: "^[A-Za-z]{2}$", description: "Two-letter country code, for example us or gb." };
const topicProperty = { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 100, description: "Stable English topic ID from list_topics or search_guides." };
const mcpTools = [
  { name: "search_guides", description: "Find published source guides by keyword, country and/or topic. Results contain card, detail and citation URLs; they are not facility records.",
    inputSchema: { type: "object", properties: { query: { type: "string", maxLength: 160, description: "Optional English search terms." }, country: territoryProperty, topic: topicProperty, limit: { type: "integer", minimum: 1, maximum: 50, default: 10 } }, additionalProperties: false } },
  { name: "get_guide_card", description: "Read the concise published guide for a country and topic, including coverage, caveats and primary sources.",
    inputSchema: { type: "object", properties: { country: territoryProperty, topic: topicProperty }, required: ["country", "topic"], additionalProperties: false } },
  { name: "get_guide_detail", description: "Read the detailed published guide, including source members, methods, evidence and research history.",
    inputSchema: { type: "object", properties: { country: territoryProperty, topic: topicProperty }, required: ["country", "topic"], additionalProperties: false } },
  { name: "get_country_context", description: "Read shared public source context for a country, such as its data portal, gazette and cadastre.",
    inputSchema: { type: "object", properties: { country: territoryProperty }, required: ["country"], additionalProperties: false } },
  { name: "list_topics", description: "List the canonical topics, questions and attribute definitions and the countries with published guides.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false } },
].map(tool => ({ ...tool, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }));

function mcpResponse(body, status = 200, extra = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

function mcpError(id, code, message, status = 200, data = undefined) {
  return mcpResponse({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } }, status);
}

async function mcpJson(request) {
  const maximum = 32768;
  const declared = request.headers.get("Content-Length");
  if (declared && Number(declared) > maximum) throw new RangeError("Request body too large");
  if (!request.body) throw new SyntaxError("Empty request");
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximum) { await reader.cancel(); throw new RangeError("Request body too large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function mcpHeaderValue(value) {
  if (!value) return value;
  const encoded = value.match(/^=\?base64\?([A-Za-z0-9+/=]+)\?=$/);
  if (!encoded) return value;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(encoded[1]), c => c.charCodeAt(0))); }
  catch { return null; }
}

class PublicDataUnavailable extends Error {}

async function publicAssetJson(request, env, path) {
  let response;
  try { response = await env.ASSETS.fetch(new Request(new URL(path, request.url), { method: "GET" })); }
  catch { throw new PublicDataUnavailable(); }
  if (response.status === 404) return null;
  if (!response.ok) throw new PublicDataUnavailable();
  try { return await response.json(); } catch { throw new PublicDataUnavailable(); }
}

function normalizedSearch(value) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

async function callMcpTool(request, env, name, args) {
  const tool = mcpTools.find(item => item.name === name);
  if (!tool) return { error: "Unknown tool. Call tools/list for the available tools.", errorKind: "invalid_arguments" };
  if (!args || typeof args !== "object" || Array.isArray(args)) return { error: "Arguments must be an object.", errorKind: "invalid_arguments" };
  const schema = tool.inputSchema;
  if (Object.keys(args).some(key => !Object.hasOwn(schema.properties, key))) return { error: "Unexpected argument.", errorKind: "invalid_arguments" };
  if ((schema.required ?? []).some(key => !Object.hasOwn(args, key))) return { error: "A required argument is missing.", errorKind: "invalid_arguments" };
  if ("country" in args && (typeof args.country !== "string" || !/^[a-z]{2}$/i.test(args.country))) return { error: "Country must be a two-letter code.", errorKind: "invalid_arguments" };
  if ("topic" in args && (typeof args.topic !== "string" || args.topic.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(args.topic))) return { error: "Topic must be a valid English topic ID.", errorKind: "invalid_arguments" };
  if ("query" in args && (typeof args.query !== "string" || args.query.length > 160)) return { error: "Query must be a string of at most 160 characters.", errorKind: "invalid_arguments" };
  if ("limit" in args && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 50)) return { error: "Limit must be an integer between 1 and 50.", errorKind: "invalid_arguments" };
  const country = args.country?.toLowerCase();
  if (name === "list_topics") {
    const data = await publicAssetJson(request, env, "/v1/topics.json");
    if (!data) throw new PublicDataUnavailable();
    return { data };
  }
  if (name === "get_country_context") {
    const data = await publicAssetJson(request, env, `/v1/countries/${country}.json`);
    return data ? { data } : { error: "No published context for this country. Use search_guides or list_topics.", errorKind: "not_found" };
  }
  if (name === "get_guide_card" || name === "get_guide_detail") {
    const suffix = name === "get_guide_detail" ? "/detail.json" : ".json";
    const data = await publicAssetJson(request, env, `/v1/${country}/${args.topic}${suffix}`);
    return data ? { data } : { error: "No published guide for this country and topic. Use search_guides or list_topics.", errorKind: "not_found" };
  }
  const index = await publicAssetJson(request, env, "/v1/index.json");
  if (!index || !Array.isArray(index.entries)) throw new PublicDataUnavailable();
  const words = normalizedSearch(args.query ?? "").match(/[a-z0-9]+/g) ?? [];
  const matches = index.entries.filter(entry => (!country || entry.country === country) && (!args.topic || entry.topic === args.topic))
    .map(entry => {
      const text = normalizedSearch([entry.country, entry.country_name, entry.topic, entry.question, entry.summary].join(" "));
      return { entry, score: words.filter(word => text.includes(word)).length };
    }).filter(row => !words.length || row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.country.localeCompare(b.entry.country) || a.entry.topic.localeCompare(b.entry.topic));
  return { data: { count: matches.length, returned: Math.min(matches.length, args.limit ?? 10), entries: matches.slice(0, args.limit ?? 10).map(row => row.entry) } };
}

const mcpErrorKinds = new Set(["invalid_arguments", "not_found", "rate_limited", "limiter_unavailable", "data_unavailable", "internal_error"]);

async function recordMcpCall(request, env, name, outcome, errorKind = "") {
  const userAgent = request.headers.get("User-Agent") ?? "";
  const isSmokeTest = userAgent === "GeoRutter-Metrics-Smoke";
  if (new URL(request.url).hostname !== (env.GEORUTTER_PREVIEW_HOST ?? "georutter.org")
      || (env.GEORUTTER_PREVIEW_HOST && !isSmokeTest) || !env.GEORUTTER_ANALYTICS) return;
  const client = isSmokeTest ? "smoke-test" : clientName(userAgent, request.cf?.botManagement?.verifiedBot === true);
  const country = typeof request.cf?.country === "string" && /^[A-Z]{2}$/.test(request.cf.country) ? request.cf.country : "";
  let clientId = "";
  try { clientId = await dailyClientId(request, env.GEORUTTER_CLIENT_ID_SECRET); } catch { /* Optional. */ }
  const safeKind = outcome === "error" && mcpErrorKinds.has(errorKind) ? errorKind : "";
  try { env.GEORUTTER_ANALYTICS.writeDataPoint({ indexes: [mcpPath], blobs: [mcpPath, client, "mcp", country, clientId, "", name, outcome, safeKind] }); }
  catch { /* Measurement must not interrupt the tool. */ }
}

async function serveMcp(request, env, ctx) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return mcpError(null, -32600, "Origin not allowed", 403);
  const cors = origin ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {};
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name" } });
  if (request.method !== "POST") return mcpResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Use POST for MCP requests" } }, 405, { ...cors, "Allow": "POST, OPTIONS" });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "")) return mcpError(null, -32600, "Content-Type must be application/json", 415);
  let message;
  try { message = await mcpJson(request); }
  catch (error) { return mcpError(null, -32700, error instanceof RangeError ? "Request body too large" : "Invalid JSON", error instanceof RangeError ? 413 : 400); }
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string" || ("id" in message && !(typeof message.id === "string" || Number.isSafeInteger(message.id)))) return mcpError(null, -32600, "Invalid request", 400);
  if (!("id" in message)) return new Response(null, { status: 202, headers: cors });
  const id = message.id;
  const params = message.params ?? {};
  if (!params || typeof params !== "object" || Array.isArray(params)) return mcpError(id, -32602, "Invalid params", 400);
  const meta = params._meta;
  const declaredVersion = meta?.["io.modelcontextprotocol/protocolVersion"];
  const headerVersion = request.headers.get("MCP-Protocol-Version");
  const modern = declaredVersion !== undefined || headerVersion === modernMcp;
  if (modern) {
    if (typeof declaredVersion !== "string" || !meta?.["io.modelcontextprotocol/clientCapabilities"] || typeof meta["io.modelcontextprotocol/clientCapabilities"] !== "object" || Array.isArray(meta["io.modelcontextprotocol/clientCapabilities"])) return mcpError(id, -32602, "Missing required request metadata", 400);
    if (headerVersion !== declaredVersion || request.headers.get("Mcp-Method") !== message.method || (message.method === "tools/call" && mcpHeaderValue(request.headers.get("Mcp-Name")) !== params.name)) return mcpError(id, -32020, "MCP headers do not match request", 400);
    if (declaredVersion !== modernMcp) return mcpError(id, -32022, "Unsupported protocol version", 400, { supported: [modernMcp, ...legacyMcp], requested: declaredVersion });
  } else if (headerVersion && !legacyMcp.includes(headerVersion)) {
    return mcpError(id, -32022, "Unsupported protocol version", 400, { supported: [modernMcp, ...legacyMcp], requested: headerVersion });
  }
  const complete = (result, extra = {}) => mcpResponse({ jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...result, _meta: { "io.modelcontextprotocol/serverInfo": serverInfo } } : result }, 200, { ...cors, ...extra });
  if (modern && message.method === "server/discover") return complete({ supportedVersions: [modernMcp, ...legacyMcp], capabilities: { tools: { listChanged: false } }, instructions: mcpInstructions });
  if (!modern && message.method === "initialize") return complete({ protocolVersion: legacyMcp.includes(params.protocolVersion) ? params.protocolVersion : legacyMcp[0], capabilities: { tools: { listChanged: false } }, serverInfo, instructions: mcpInstructions });
  if (message.method === "ping") return complete({});
  if (message.method === "tools/list") return complete({ tools: mcpTools });
  if (message.method !== "tools/call") return mcpError(id, -32601, "Method not found", modern ? 404 : 200);
  if (typeof params.name !== "string" || !mcpTools.some(tool => tool.name === params.name)) return mcpError(id, -32602, "Unknown tool", 200);
  // The key is daily and pseudonymous. Requests without an IP or secret share a
  // conservative bucket rather than silently bypassing the limiter.
  try {
    if (!env.GEORUTTER_MCP_RATE_LIMITER) throw new Error("Rate limiter unavailable");
    const key = await dailyClientId(request, env.GEORUTTER_CLIENT_ID_SECRET);
    const { success } = await env.GEORUTTER_MCP_RATE_LIMITER.limit({ key: key || "unknown" });
    if (!success) {
      ctx.waitUntil(recordMcpCall(request, env, params.name, "error", "rate_limited"));
      return mcpResponse({ jsonrpc: "2.0", id, error: { code: -32000, message: "Rate limit exceeded; retry shortly." } }, 429, { ...cors, "Retry-After": "60" });
    }
  } catch {
    ctx.waitUntil(recordMcpCall(request, env, params.name, "error", "limiter_unavailable"));
    return mcpResponse({ jsonrpc: "2.0", id, error: { code: -32000, message: "Service temporarily unavailable; retry shortly." } }, 503, { ...cors, "Retry-After": "60" });
  }
  const probe = request.headers.get("User-Agent") === "GeoRutter-Metrics-Smoke" ? { "X-GeoRutter-MCP-Rate-Limit": "active" } : {};
  try {
    const result = await callMcpTool(request, env, params.name, params.arguments ?? {});
    ctx.waitUntil(recordMcpCall(request, env, params.name, result.error ? "error" : "ok", result.errorKind));
    return complete({ content: [{ type: "text", text: result.error ?? JSON.stringify(result.data) }], ...(result.error ? { isError: true } : {}) }, probe);
  } catch (error) {
    ctx.waitUntil(recordMcpCall(request, env, params.name, "error", error instanceof PublicDataUnavailable ? "data_unavailable" : "internal_error"));
    return complete({ content: [{ type: "text", text: "Public data temporarily unavailable. Please retry." }], isError: true });
  }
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
    if (path === mcpPath) return pagesNoindex(await serveMcp(request, env, ctx), hostname);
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
