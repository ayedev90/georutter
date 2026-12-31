const requestGuide = "https://github.com/ayedev90/georutter/issues/new?title=Request%20a%20source%20guide";
const trackedPath = /^\/v1\/(?:index\.json|topics\.json|countries\/[a-z0-9-]+\.json|[a-z0-9-]+\/[a-z0-9-]+(?:\/detail)?\.json)$/;
// HTML pages by kind. Country codes have two letters, so /topics/, /notes/ and /docs/ never match them.
const pagePaths = [
  ["record", /^\/[a-z]{2}\/[a-z0-9-]{4,}\/$/],
  ["country", /^\/[a-z]{2}\/$/],
  ["topic", /^\/topics\/(?:[a-z0-9-]+\/)?$/],
  ["note", /^\/notes\/(?:[a-z0-9-]+\/)?$/],
  ["docs", /^\/docs\/api\/$/],
];
const localizedPath = /^\/[a-z]{2}\/([a-z]{2,3})\/(?:([a-z0-9-]{4,})\/)?$/;
// Well-formed addresses of guides and countries: a 404 on one of them is unmet demand.
const demandPaths = [
  /^\/v1\/countries\/([a-z]{2})\.json$/,
  /^\/v1\/([a-z]{2})\/([a-z0-9-]{1,100})(?:\/detail)?\.json$/,
  /^\/([a-z]{2})\/(?:[a-z]{2,3}\/)?([a-z0-9-]{4,100})\/$/,
  /^\/([a-z]{2})\/$/,
];
const missingTopicPage = /^\/topics\/([a-z0-9-]{4,100})\/$/;
// These are self-declared User-Agent names; verification() checks the address of some of them.
const knownClient = /\b(ChatGPT-User|Claude-User|Claude-Agent|Perplexity-User|MistralAI-User|DuckAssistBot|Google-Agent|Google-GeminiNotebook|OAI-SearchBot|Claude-SearchBot|PerplexityBot|Googlebot|Bingbot|Applebot|DuckDuckBot|Baiduspider|YandexBot|GPTBot|ClaudeBot|Google-CloudVertexBot|Google-InspectionTool|GoogleOther|Bytespider|CCBot|Meta-ExternalAgent|Meta-ExternalFetcher|FacebookBot|Amazonbot|SemrushBot|AhrefsBot|PetalBot|BLEXBot|DotBot|MJ12bot)\b/i;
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

function pageKind(pathname) {
  if (trackedPath.test(pathname)) return { format: "json", language: "en", kind: "record" };
  const localized = pathname.match(localizedPath);
  if (localized) return { format: "html", language: localized[1], kind: localized[2] ? "record" : "index" };
  const page = pagePaths.find(([, pattern]) => pattern.test(pathname));
  return page ? { format: "html", language: "en", kind: page[0] } : null;
}

// "country/topic", "country" or "*/topic".
function demandKey(pathname) {
  const topic = pathname.match(missingTopicPage);
  if (topic) return `*/${topic[1]}`;
  for (const pattern of demandPaths) {
    const match = pathname.match(pattern);
    if (match) return match.slice(1).join("/");
  }
  return "";
}

// Operators publish the addresses their agents use. The visitor's IP is compared in memory
// and never stored: a row keeps only "verified", "unverified" or "" (nothing to compare with).
const anthropicRanges = "https://claude.com/crawling/bots.json";
const googleRanges = "https://developers.google.com/static/crawling/ipranges/common-crawlers.json";
const rangeLists = {
  "chatgpt-user": "https://openai.com/chatgpt-user.json",
  "oai-searchbot": "https://openai.com/searchbot.json",
  gptbot: "https://openai.com/gptbot.json",
  "claude-user": anthropicRanges,
  "claude-searchbot": anthropicRanges,
  claudebot: anthropicRanges,
  "perplexity-user": "https://www.perplexity.com/perplexity-user.json",
  perplexitybot: "https://www.perplexity.com/perplexitybot.json",
  googlebot: googleRanges,
  googleother: googleRanges,
  "google-inspectiontool": googleRanges,
  "google-cloudvertexbot": googleRanges,
  "google-agent": "https://developers.google.com/static/crawling/ipranges/user-triggered-agents.json",
  "google-gemininotebook": "https://developers.google.com/static/crawling/ipranges/user-triggered-fetchers-google.json",
  bingbot: "https://www.bing.com/toolbox/bingbot.json",
  "mistralai-user": "https://mistral.ai/mistralai-user-ips.json",
  duckassistbot: "https://duckduckgo.com/duckassistbot.json",
};
const rangeCache = new Map();

function ipNumber(address) {
  if (address.includes(":")) {
    const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return ipNumber(mapped[1]);
    const halves = address.toLowerCase().split("::");
    if (halves.length > 2) return null;
    const [head, tail] = [halves[0], halves[1] ?? ""].map(half => half ? half.split(":") : []);
    const fill = 8 - head.length - tail.length;
    if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
    const groups = [...head, ...Array(fill).fill("0"), ...tail];
    if (!groups.every(group => /^[0-9a-f]{1,4}$/.test(group))) return null;
    return { bits: 128, value: groups.reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n) };
  }
  const octets = address.split(".");
  if (octets.length !== 4 || !octets.every(octet => /^\d{1,3}$/.test(octet) && Number(octet) < 256)) return null;
  return { bits: 32, value: octets.reduce((value, octet) => (value << 8n) | BigInt(octet), 0n) };
}

function parseNetworks(data) {
  return (Array.isArray(data?.prefixes) ? data.prefixes : []).flatMap(item => {
    const [address, length] = String(item?.ipv4Prefix ?? item?.ipv6Prefix ?? "").split("/");
    const ip = ipNumber(address);
    const size = length === undefined ? ip?.bits : Number(length);
    if (!ip || !Number.isInteger(size) || size < 8 || size > ip.bits) return [];
    const shift = BigInt(ip.bits - size);
    return [{ bits: ip.bits, shift, prefix: ip.value >> shift }];
  });
}

// Only resolved lists are cached: a pending request cannot be shared between Workers requests.
async function publishedNetworks(url) {
  const cached = rangeCache.get(url);
  if (cached && cached.expires > Date.now()) return cached.networks;
  let loaded = [];
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), cf: { cacheTtlByStatus: { "200-299": 86400, "300-599": 0 } } });
    if (response.ok) loaded = parseNetworks(await response.json());
  } catch { /* Keep the last good copy. */ }
  const networks = loaded.length ? loaded : cached?.networks ?? null;
  rangeCache.set(url, { networks, expires: Date.now() + (loaded.length ? 86_400_000 : 300_000) });
  return networks;
}

async function verification(request, client) {
  const url = rangeLists[client];
  const ip = ipNumber(request.headers.get("CF-Connecting-IP") ?? "");
  if (!url || !ip) return "";
  const networks = await publishedNetworks(url);
  if (!networks) return "";
  return networks.some(network => network.bits === ip.bits && (ip.value >> network.shift) === network.prefix)
    ? "verified" : "unverified";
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
const serverInfo = { name: "georutter", title: "GeoRutter", version: "1.1.0", websiteUrl: "https://georutter.org/" };
const mcpInstructions = "GeoRutter is a directory of external data sources, not an inventory of facilities. Check coverage, dates, caveats and original sources before using a guide.";
const territoryProperty = { type: "string", description: "Country: two-letter code, ISO3 code or name, for example es, DEU, uk or Spain." };
const topicProperty = { type: "string", description: "Topic ID from list_topics or search_guides, for example grid-hosting-capacity or electrical-substations." };
const mcpTools = [
  { name: "search_guides", description: "Find published source guides by keyword, country and/or topic. Keywords may be in English, Spanish, German or French. Results contain card, detail and citation URLs; they are not facility records.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Optional search words, for example 'grid connection capacity Spain'." }, country: territoryProperty, topic: topicProperty, limit: { type: "integer", minimum: 1, maximum: 50, default: 10 } } } },
  { name: "get_guide_card", description: "Read the concise published guide for a country and topic, including coverage, caveats and primary sources.",
    inputSchema: { type: "object", properties: { country: territoryProperty, topic: topicProperty }, required: ["country", "topic"] } },
  { name: "get_guide_detail", description: "Read the detailed published guide, including source members, methods, evidence and research history.",
    inputSchema: { type: "object", properties: { country: territoryProperty, topic: topicProperty }, required: ["country", "topic"] } },
  { name: "get_country_context", description: "Read shared public source context for a country, such as its data portal, gazette and cadastre.",
    inputSchema: { type: "object", properties: { country: territoryProperty }, required: ["country"] } },
  { name: "list_topics", description: "List the canonical topics, questions and attribute definitions and the countries with published guides.",
    inputSchema: { type: "object", properties: {} } },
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

function fold(value) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const slug = value => fold(value).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// Other names for the countries with guides. Index entries add their own English names.
const countryAliases = {
  au: ["aus", "australia"], br: ["bra", "brazil", "brasil"], cl: ["chl", "chile"],
  de: ["deu", "ger", "germany", "deutschland", "alemania", "allemagne"],
  es: ["esp", "spain", "espana", "espagne", "spanien"],
  fr: ["fra", "france", "francia", "frankreich"],
  gb: ["gbr", "uk", "united-kingdom", "great-britain", "britain", "england", "reino-unido"],
  in: ["ind", "india"], it: ["ita", "italy", "italia", "italie", "italien"],
  us: ["usa", "united-states", "united-states-of-america", "america", "estados-unidos", "etats-unis"],
};
// Countries without guides, so that a request for one is counted as unmet demand.
const otherCountries = { austria: "at", belgium: "be", canada: "ca", china: "cn", colombia: "co", denmark: "dk",
  finland: "fi", greece: "gr", ireland: "ie", japan: "jp", mexico: "mx", netherlands: "nl", "new-zealand": "nz",
  norway: "no", peru: "pe", poland: "pl", portugal: "pt", romania: "ro", "south-africa": "za", "south-korea": "kr",
  sweden: "se", switzerland: "ch", argentina: "ar", "saudi-arabia": "sa", turkey: "tr" };
const topicAliases = {
  substations: "electrical-substations", substation: "electrical-substations", "electric-substations": "electrical-substations",
  bess: "battery-storage", batteries: "battery-storage", "battery-energy-storage": "battery-storage",
  "grid-capacity": "grid-hosting-capacity", "hosting-capacity": "grid-hosting-capacity", "grid-connection-capacity": "grid-hosting-capacity",
  "connection-queue": "grid-connection-queue", "interconnection-queue": "grid-connection-queue", "grid-queue": "grid-connection-queue",
  "grid-plans": "grid-expansion-plans", "expansion-plans": "grid-expansion-plans", "transmission-plans": "grid-expansion-plans",
  curtailment: "curtailment-and-redispatch", redispatch: "curtailment-and-redispatch",
  auctions: "energy-auctions", "renewable-auctions": "energy-auctions", cfd: "energy-auctions",
  tariffs: "network-tariffs", "grid-tariffs": "network-tariffs",
  "ev-charging": "ev-charging-stations", "charging-stations": "ev-charging-stations", "charging-points": "ev-charging-stations",
  wind: "wind-farms", solar: "solar-pv-plants", "solar-farms": "solar-pv-plants", "solar-plants": "solar-pv-plants",
  cadastre: "cadastral-parcels", cadastral: "cadastral-parcels", parcels: "cadastral-parcels",
  flood: "flood-zones", floods: "flood-zones", mines: "mines-and-quarries",
  refineries: "oil-pipelines-and-refineries", "oil-pipelines": "oil-pipelines-and-refineries",
  landfills: "waste-facilities", wastewater: "wastewater-treatment-plants", desalination: "desalination-plants",
  rail: "railways", "transmission-lines": "power-lines", powerlines: "power-lines",
  fiber: "fiber-optic-networks", fibre: "fiber-optic-networks", "fibre-optic-networks": "fiber-optic-networks",
};
// Phrases that name a topic, in the languages of the guides and their local editions.
const topicPhrases = [
  [/(grid|connection|hosting|access|available) capacity|capacidad (de acceso|de la red)|netzanschlusskapazitat|capacite d.accueil/, ["grid-hosting-capacity"]],
  [/(connection|interconnection|grid) queue|connection requests|cola de (acceso|conexion)|netzanschlussbegehren|file d.attente/, ["grid-connection-queue"]],
  [/solar (farm|park|plant|pv|project)|photovoltaic|fotovoltaic|(parques?|plantas?) solar|solarpark|centrales? solaires?/, ["solar-pv-plants", "solar-pv-plants-in-permitting"]],
  [/wind (farm|park|turbine|project)|parques? eolic|windpark|parcs? eolien/, ["wind-farms", "wind-farms-in-permitting"]],
  [/substation|subestacion|umspannwerk|postes? electriques?/, ["electrical-substations"]],
  [/batter|\bbess\b|bateria/, ["battery-storage", "battery-storage-in-permitting"]],
  [/data.?cent(er|re)|centros? de datos|rechenzentr|centres? de donnees/, ["data-centers", "data-centers-in-permitting"]],
  [/auction|subasta|ausschreibung|appels? d.offres|\bcfd\b|contracts? for difference/, ["energy-auctions"]],
  [/(grid|network|transmission) (expansion|development|investment) plan|plan(es)? de (expansion|desarrollo)|netzentwicklung|netzausbau/, ["grid-expansion-plans"]],
  [/curtail|redispatch/, ["curtailment-and-redispatch"]],
  [/tariff|peajes|netzentgelt/, ["network-tariffs"]],
  [/charg(ing|er)|puntos? de recarga|ladestation|bornes? de recharge/, ["ev-charging-stations"]],
  [/cadast|catast|\bparcel|flurstuck|liegenschaft/, ["cadastral-parcels"]],
  [/flood|inundab|hochwasser|inondation/, ["flood-zones"]],
  [/(power|transmission|distribution) lines?|lineas electricas|stromleitung|lignes electriques/, ["power-lines"]],
  [/gas pipeline|gasoducto|gazoduc|gasleitung/, ["gas-pipelines"]],
];
const permittingWords = /permitting|pipeline of projects|planned|proposed|in the queue|tramitacion|tramite|genehmigung|autorisation/;
const stopWords = new Set(("a an and are at by can data do find for from get how i in is list me of on or the to what where which with " +
  "de del el en la las los por un una y donde der die das und les des le du et map mapa karte carte").split(" "));

const stem = word => {
  const value = word === "centres" || word === "centre" ? "center" : word;
  return value.length > 3 && value.endsWith("s") && !value.endsWith("ss") ? value.slice(0, -1) : value;
};
const words = value => (fold(value).match(/[a-z0-9]+/g) ?? []).map(stem);

function countryNames(entries) {
  const names = new Map();
  for (const entry of entries) {
    names.set(entry.country, entry.country);
    names.set(slug(entry.country_name), entry.country);
  }
  for (const [code, aliases] of Object.entries(countryAliases)) {
    if (names.has(code)) for (const alias of aliases) names.set(alias, code);
  }
  return names;
}

function publishedCountries(entries) {
  return [...new Map(entries.map(entry => [entry.country, entry.country_name]))]
    .sort().map(([code, name]) => `${code} (${name})`).join(", ");
}

function resolveTopic(value, topics) {
  const key = slug(value).replace(/data-?cent(er|re)s?/, "data-centers");
  for (const candidate of [key, topicAliases[key], key + "s", key.replace(/s$/, "")]) {
    if (candidate && topics.has(candidate)) return candidate;
  }
  return null;
}

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

function closestTopics(value, topics) {
  const key = slug(value).slice(0, 100);
  const parts = new Set(words(key));
  return [...topics].map(topic => ({ topic, shared: words(topic).filter(word => parts.has(word)).length, distance: editDistance(key, topic) }))
    .sort((a, b) => b.shared - a.shared || a.distance - b.distance || a.topic.localeCompare(b.topic))
    .slice(0, 3).map(row => row.topic);
}

const quoted = value => JSON.stringify(String(value).slice(0, 60));

function searchEntries(entries, terms, query, country, topic) {
  const text = fold(query);
  const names = countryNames(entries);
  // Country names written in the query rank that country first. Two-letter codes are
  // skipped because several are ordinary words, except "UK" and an upper-case "US".
  const mentioned = new Set();
  const nameWords = new Set();
  for (const [name, code] of names) {
    if (name.length < 3 && name !== "uk") continue;
    if (new RegExp(`(^|[^a-z0-9])${name.replaceAll("-", "[^a-z0-9]+")}($|[^a-z0-9])`).test(text)) {
      mentioned.add(code);
      for (const word of words(name)) nameWords.add(word);
    }
  }
  if (/(^|[^A-Za-z])US($|[^A-Za-z])/.test(query)) { mentioned.add("us"); nameWords.add("us"); }
  const all = words(query).filter(word => !nameWords.has(word));
  const useful = all.filter(word => !stopWords.has(word));
  const wanted = useful.length ? useful : all;
  const phrased = new Set(topicPhrases.filter(([pattern]) => pattern.test(text)).flatMap(([, topics]) => topics));
  const permitting = permittingWords.test(text);
  return entries.filter(entry => (!country || entry.country === country) && (!topic || entry.topic === topic)).map(entry => {
    const fields = [[words(entry.topic), 5], [words((terms.get(`${entry.country}/${entry.topic}`) ?? []).join(" ")), 3],
      [words(entry.question), 2], [words(entry.summary), 1]].map(([list, weight]) => [new Set(list), weight]);
    let score = 0, matched = 0;
    for (const word of new Set(wanted)) {
      const weight = Math.max(0, ...fields.filter(([set]) => set.has(word)).map(([, value]) => value));
      if (weight) { score += weight; matched += 1; }
    }
    if (phrased.has(entry.topic)) score += 20;
    if (permitting && score && entry.topic.endsWith("-in-permitting")) score += 8;
    const onlyCountry = !wanted.length && mentioned.has(entry.country);
    const keep = !query.trim() || score > 0 || onlyCountry;
    if (keep && mentioned.has(entry.country)) score += 100;
    return { entry, score, matched, keep };
  }).filter(row => row.keep).sort((a, b) => b.score - a.score || b.matched - a.matched
    || a.entry.topic.length - b.entry.topic.length || a.entry.country.localeCompare(b.entry.country)
    || a.entry.topic.localeCompare(b.entry.topic));
}

const keyAliases = { country: ["country_code", "territory"], topic: ["topic_id", "topic_name"], query: ["q", "search", "keywords"] };

function toolArguments(tool, input) {
  let args = input;
  if (typeof args === "string") {
    try { args = JSON.parse(args); } catch { return null; }
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  // Unknown keys are ignored; empty optional values count as absent.
  const clean = {};
  for (const key of Object.keys(tool.inputSchema.properties)) {
    const value = [key, ...(keyAliases[key] ?? [])].map(name => Object.hasOwn(args, name) ? args[name] : undefined)
      .find(item => item !== undefined && item !== null && item !== "");
    if (value !== undefined) clean[key] = value;
  }
  return clean;
}

async function publicIndex(request, env) {
  const index = await publicAssetJson(request, env, "/v1/index.json");
  if (!index || !Array.isArray(index.entries)) throw new PublicDataUnavailable();
  return index.entries;
}

const invalid = error => ({ error, errorKind: "invalid_arguments" });
const example = '{"country":"es","topic":"grid-hosting-capacity"}';

async function callMcpTool(request, env, name, input) {
  const tool = mcpTools.find(item => item.name === name);
  if (!tool) return invalid("Unknown tool. Call tools/list for the available tools.");
  const args = toolArguments(tool, input);
  if (!args) return invalid(`Arguments must be a JSON object, for example ${example}.`);
  const missing = (tool.inputSchema.required ?? []).filter(key => !Object.hasOwn(args, key));
  if (missing.length) {
    const result = invalid(`Missing required argument: ${missing.join(", ")}. Example: ${name === "get_country_context" ? '{"country":"es"}' : example}.`);
    // A call with nothing at all is usually a directory checking that the tool answers.
    return Object.keys(args).length ? result : { ...result, errorKind: "no_arguments" };
  }
  for (const key of ["country", "topic", "query"]) {
    if (key in args && typeof args[key] !== "string") return invalid(`The ${key} argument must be a string. Example: ${example}.`);
  }
  if (name === "list_topics") {
    const data = await publicAssetJson(request, env, "/v1/topics.json");
    if (!data) throw new PublicDataUnavailable();
    return { data };
  }
  const suffix = name === "get_guide_detail" ? "/detail.json" : ".json";
  const reading = name === "get_guide_card" || name === "get_guide_detail";
  // Fast path: a two-letter code and a well-formed topic ID need only one read.
  if ((reading || name === "get_country_context") && /^[a-z]{2}$/i.test(args.country)) {
    const code = args.country.toLowerCase();
    const topicId = reading ? slug(args.topic) : "";
    if (!reading || /^[a-z0-9-]{1,100}$/.test(topicId)) {
      const data = await publicAssetJson(request, env, reading ? `/v1/${code}/${topicId}${suffix}` : `/v1/countries/${code}.json`);
      if (data) return { data };
    }
  }
  const entries = await publicIndex(request, env);
  const topics = new Set(entries.map(entry => entry.topic));
  let country = "", wantedCountry = "";
  if ("country" in args) {
    const key = slug(args.country);
    country = countryNames(entries).get(key) ?? "";
    wantedCountry = country || otherCountries[key] || (/^[a-z]{2}$/.test(key) ? key : "");
  }
  const topic = "topic" in args ? resolveTopic(args.topic, topics) : "";
  const demand = wantedCountry && topic ? `${wantedCountry}/${topic}` : "";
  if ("country" in args && !country) {
    return { error: `No guides for country ${quoted(args.country)}. Published countries: ${publishedCountries(entries)}. Use a two-letter code, an ISO3 code or the English name.`,
      errorKind: "unknown_country", demand };
  }
  if ("topic" in args && !topic) {
    return { error: `Unknown topic ${quoted(args.topic)}. Closest topic IDs: ${closestTopics(args.topic, topics).join(", ")}. Call list_topics for all topics or search_guides with keywords.`,
      errorKind: "unknown_topic" };
  }
  if (name === "search_guides") {
    const search = await publicAssetJson(request, env, "/v1/search.json");
    const terms = new Map((search?.guides ?? []).map(item => [`${item.country}/${item.topic}`, item.terms]));
    const matches = searchEntries(entries, terms, (args.query ?? "").slice(0, 300), country, topic);
    const requested = Number.parseInt(args.limit, 10);
    const limit = Number.isNaN(requested) ? 10 : Math.min(50, Math.max(1, requested));
    return { data: { count: matches.length, returned: Math.min(matches.length, limit), entries: matches.slice(0, limit).map(row => row.entry) } };
  }
  if (name === "get_country_context") {
    const data = await publicAssetJson(request, env, `/v1/countries/${country}.json`);
    return data ? { data } : { error: `No published context for ${quoted(args.country)}. Use search_guides or list_topics.`, errorKind: "not_found" };
  }
  if (entries.some(entry => entry.country === country && entry.topic === topic)) {
    const data = await publicAssetJson(request, env, `/v1/${country}/${topic}${suffix}`);
    if (data) return { data };
  }
  const elsewhere = entries.filter(entry => entry.topic === topic).map(entry => entry.country).sort();
  const here = entries.filter(entry => entry.country === country).map(entry => entry.topic).sort();
  return { error: `No published guide for ${topic} in ${country}. Countries with this guide: ${elsewhere.join(", ")}. Guides for ${country}: ${here.join(", ")}.`,
    errorKind: "not_found", demand };
}

const mcpErrorKinds = new Set(["no_arguments", "invalid_arguments", "not_found", "unknown_country", "unknown_topic", "rate_limited", "limiter_unavailable", "data_unavailable", "internal_error"]);

async function recordMcpCall(request, env, name, outcome, errorKind = "", demand = "") {
  const userAgent = request.headers.get("User-Agent") ?? "";
  const isSmokeTest = userAgent === "GeoRutter-Metrics-Smoke";
  if (new URL(request.url).hostname !== (env.GEORUTTER_PREVIEW_HOST ?? "georutter.org")
      || (env.GEORUTTER_PREVIEW_HOST && !isSmokeTest) || !env.GEORUTTER_ANALYTICS) return;
  const client = isSmokeTest ? "smoke-test" : clientName(userAgent, request.cf?.botManagement?.verifiedBot === true);
  const country = typeof request.cf?.country === "string" && /^[A-Z]{2}$/.test(request.cf.country) ? request.cf.country : "";
  let clientId = "";
  try { clientId = await dailyClientId(request, env.GEORUTTER_CLIENT_ID_SECRET); } catch { /* Optional. */ }
  const safeKind = outcome === "error" && mcpErrorKinds.has(errorKind) ? errorKind : "";
  const verified = await verification(request, client);
  try { env.GEORUTTER_ANALYTICS.writeDataPoint({ indexes: [mcpPath], blobs: [mcpPath, client, "mcp", country, clientId, "", name, outcome, safeKind, demand, verified] }); }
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
    ctx.waitUntil(recordMcpCall(request, env, params.name, result.error ? "error" : "ok", result.errorKind, result.demand));
    return complete({ content: [{ type: "text", text: result.error ?? JSON.stringify(result.data) }], ...(result.error ? { isError: true } : {}) }, probe);
  } catch (error) {
    ctx.waitUntil(recordMcpCall(request, env, params.name, "error", error instanceof PublicDataUnavailable ? "data_unavailable" : "internal_error"));
    return complete({ content: [{ type: "text", text: "Public data temporarily unavailable. Please retry." }], isError: true });
  }
}

async function recordRead(request, status, env) {
  if (request.method !== "GET" || (status !== 200 && status !== 404)) return "skipped";

  const url = new URL(request.url);
  const userAgent = request.headers.get("User-Agent") ?? "";
  const isSmokeTest = userAgent === "GeoRutter-Metrics-Smoke";
  if (url.hostname !== (env.GEORUTTER_PREVIEW_HOST ?? "georutter.org")
      || userAgent.startsWith("GeoRutter-Deploy-Check")
      || (env.GEORUTTER_PREVIEW_HOST && !isSmokeTest)) return "skipped";

  const page = status === 200 ? pageKind(url.pathname) : null;
  const demand = status === 404 ? demandKey(url.pathname) : "";
  if (!page && !demand) return "skipped";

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
  const verified = await verification(request, client);
  try {
    // Blobs 8 and 9 belong to MCP calls; demand and verification share their position with them.
    env.GEORUTTER_ANALYTICS.writeDataPoint({
      indexes: [url.pathname],
      blobs: [url.pathname, client, page?.format ?? "missing", country, clientId,
        page?.language ?? url.pathname.match(localizedPath)?.[1] ?? "en", page?.kind ?? "", "", "", demand, verified],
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
    let response = asset;
    if (asset.status === 404 && path.startsWith("/v1/")) {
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
      response = new Response(request.method === "HEAD" ? null : body, { status: 404, headers });
    }

    const analytics = recordRead(request, asset.status, env);
    if (request.headers.get("User-Agent") === "GeoRutter-Metrics-Smoke") {
      response = new Response(response.body, response);
      response.headers.set("X-GeoRutter-Analytics", await analytics);
      // Probe classification without recording the supplied test User-Agent as a real visit.
      const probe = request.headers.get("X-GeoRutter-Client-Probe");
      if (probe) {
        const client = clientName(probe, false);
        response.headers.set("X-GeoRutter-Client-Probe", client);
        // "unverified" shows that the operator's list loads; the probe comes from elsewhere.
        response.headers.set("X-GeoRutter-Verification-Probe", await verification(request, client) || "unchecked");
      }
      response.headers.set("Cache-Control", "no-store");
    } else {
      ctx.waitUntil(analytics);
    }
    return pagesNoindex(response, hostname);
  },
};
