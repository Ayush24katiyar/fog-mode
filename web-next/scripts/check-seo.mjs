#!/usr/bin/env node
// Dependency-free verifier for the Fog Mode static export (web-next/out).
//
// Usage:
//   npm run build && npm run check:seo
// If you built with a custom NEXT_PUBLIC_SITE_URL, run this with the same value
// in the environment; canonical / OG / sitemap checks compare against it.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "out");
const PUBLIC = join(ROOT, "public");
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://fogmode.example").trim().replace(/\/+$/, "");

const EXPECTED_PAGES = [
  { rel: "index.html", path: "/", kind: "indexable" },
  { rel: "how-it-works/index.html", path: "/how-it-works/", kind: "indexable" },
  { rel: "trip/index.html", path: "/trip/", kind: "trip" },
  { rel: "404.html", path: "/404/", kind: "404" },
];

const SITEMAP_URLS = [`${SITE_URL}/`, `${SITE_URL}/how-it-works/`];
const BANNED_RE = /\b0\.75\b|\b0\.90\b/;
const FULL_HTML_MARKER = /^(?:<!doctype html|<html)/i;

// ---------------------------------------------------------------- reporting

const failures = [];
let checksRun = 0;

function check(condition, message) {
  checksRun += 1;
  if (!condition) failures.push(message);
  return Boolean(condition);
}

function section(title) {
  console.log(`\n== ${title} ==`);
}

function truncate(value, max) {
  return value.length > max ? `${value.slice(0, max - 1)}...` : value;
}

// ---------------------------------------------------------------- parsing helpers

function decodeEntities(text) {
  return text
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x2F;/g, "/")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Parses attributes out of a single opening tag (quoted values may contain ">"). */
function parseAttrs(tag) {
  const attrs = {};
  const inner = tag.replace(/^<\s*[a-zA-Z0-9-]+/, "").replace(/\/?>$/, "");
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = re.exec(inner)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function collectTags(html, tagName) {
  const re = new RegExp(`<${tagName}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, "gi");
  return (html.match(re) ?? []).map(parseAttrs);
}

function visibleText(html) {
  const body = html.replace(/^[\s\S]*?<body[^>]*>/i, "").replace(/<\/body>[\s\S]*$/i, "");
  return decodeEntities(
    body
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<template\b[\s\S]*?<\/template>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function parsePage(rel, html) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";
  const metas = collectTags(html, "meta");
  const links = collectTags(html, "link");
  const metaContent = (attr, key) => (metas.find((m) => m[attr] === key) ?? {}).content ?? "";
  const description = metaContent("name", "description");
  const robots = metaContent("name", "robots");
  const ogTitle = metaContent("property", "og:title");
  const ogDescription = metaContent("property", "og:description");
  const ogImage = metaContent("property", "og:image");
  const twitterCard = metaContent("name", "twitter:card");
  const canonicalLink = links.find((l) => (l.rel ?? "").split(/\s+/).includes("canonical"));
  const canonical = canonicalLink ? canonicalLink.href ?? "" : "";
  const iconLinks = links.filter((l) => (l.rel ?? "").split(/\s+/).includes("icon"));
  const manifestLink = links.find((l) => (l.rel ?? "").split(/\s+/).includes("manifest"));
  const langMatch = /<html\b[^>]*\blang="([^"]+)"/i.exec(html);
  const lang = langMatch ? langMatch[1] : "";
  const h1Count = (html.match(/<h1[\s>]/gi) ?? []).length;

  const jsonLdBlocks = [];
  const jsonLdErrors = [];
  const ldRe = /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch;
  while ((ldMatch = ldRe.exec(html)) !== null) {
    try {
      jsonLdBlocks.push(JSON.parse(ldMatch[1]));
    } catch (error) {
      jsonLdErrors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    rel,
    html,
    text: visibleText(html),
    title,
    description,
    robots,
    ogTitle,
    ogDescription,
    ogImage,
    twitterCard,
    canonical,
    iconLinks,
    manifestLink,
    lang,
    h1Count,
    jsonLdBlocks,
    jsonLdErrors,
  };
}

function walkAll(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkAll(full, acc);
    else acc.push(full);
  }
  return acc;
}

// ---------------------------------------------------------------- run

if (!existsSync(OUT)) {
  console.error("out/ not found - run `npm run build` first.");
  process.exit(1);
}

console.log("Fog Mode - SEO check");
console.log(`out:      ${OUT}`);
console.log(`site URL: ${SITE_URL}`);

const EXPECTED_RELS = new Set(EXPECTED_PAGES.map((page) => page.rel));
const pages = new Map();
const htmlFiles = walkAll(OUT).filter((file) => extname(file).toLowerCase() === ".html");
for (const file of htmlFiles) {
  const rel = relative(OUT, file).split(sep).join("/");
  if (!EXPECTED_RELS.has(rel)) continue;
  const html = readFileSync(file, "utf8");
  if (!FULL_HTML_MARKER.test(html)) continue;
  pages.set(rel, parsePage(rel, html));
}

// ---- 1. expected pages exist ---------------------------------------------

section("Pages");
for (const page of EXPECTED_PAGES) {
  check(pages.has(page.rel), `missing expected page: out/${page.rel}`);
}

// ---- 2. per-page metadata -------------------------------------------------

section("Page metadata");
const rows = [];
for (const page of pages.values()) {
  const rel = page.rel;
  check(page.title.length > 0, `${rel}: missing <title>`);
  check(page.description.length > 0, `${rel}: missing <meta name="description">`);
  check(page.lang === "en-IN", `${rel}: <html lang> is "${page.lang}", expected "en-IN"`);
  check(page.h1Count === 1, `${rel}: expected exactly one <h1>, found ${page.h1Count}`);
  rows.push({
    rel,
    title: page.title,
    desc: page.description.length,
    h1: page.h1Count,
    jsonLd: page.jsonLdBlocks.length,
  });
}

for (const expected of EXPECTED_PAGES) {
  const page = pages.get(expected.rel);
  if (!page) continue;
  if (expected.kind === "indexable") {
    const canonical = `${SITE_URL}${expected.path}`;
    check(page.canonical === canonical, `${expected.rel}: canonical "${page.canonical}" != "${canonical}"`);
    check(page.ogTitle.length > 0, `${expected.rel}: missing og:title`);
    check(page.ogDescription.length > 0, `${expected.rel}: missing og:description`);
    check(page.ogImage === `${SITE_URL}/og.png`, `${expected.rel}: og:image "${page.ogImage}" != "${SITE_URL}/og.png"`);
    check(page.twitterCard.length > 0, `${expected.rel}: missing twitter:card`);
    check(page.jsonLdBlocks.length >= 1, `${expected.rel}: expected at least one JSON-LD block`);
    check(page.jsonLdErrors.length === 0, `${expected.rel}: JSON-LD parse error: ${page.jsonLdErrors.join("; ")}`);
    check(
      page.jsonLdBlocks.every(
        (block) => typeof block === "object" && block !== null && "@context" in block && "@type" in block
      ),
      `${expected.rel}: every JSON-LD block needs @context and @type`
    );
    check(
      page.iconLinks.some((link) => (link.href ?? "").includes("/icon.svg")),
      `${expected.rel}: icon link to /icon.svg missing`
    );
    check(Boolean(page.manifestLink), `${expected.rel}: manifest link missing`);
  } else if (expected.kind === "trip") {
    check(/noindex/i.test(page.robots), `${expected.rel}: trip page must be noindex`);
    check(page.title.includes("Your connection"), `${expected.rel}: title should start with "Your connection"`);
  } else if (expected.kind === "404") {
    check(/noindex/i.test(page.robots), `${expected.rel}: 404 page must be noindex`);
  }
}

// Unique titles and descriptions across all HTML pages.
const seenTitles = new Map();
const seenDescriptions = new Map();
for (const page of pages.values()) {
  const titleKey = page.title.toLowerCase();
  const descKey = page.description.toLowerCase();
  check(!seenTitles.has(titleKey), `duplicate <title>: "${page.title}" in ${seenTitles.get(titleKey)} and ${page.rel}`);
  check(
    !seenDescriptions.has(descKey),
    `duplicate meta description in ${seenDescriptions.get(descKey)} and ${page.rel}`
  );
  seenTitles.set(titleKey, page.rel);
  seenDescriptions.set(descKey, page.rel);
}

const header = ["PAGE".padEnd(28), "TITLE".padEnd(44), "DESC".padEnd(5), "H1".padEnd(3), "JSON-LD"].join(" ");
console.log(header);
console.log("-".repeat(header.length + 16));
for (const row of rows) {
  console.log(
    [
      row.rel.padEnd(28),
      truncate(row.title, 43).padEnd(44),
      String(row.desc).padEnd(5),
      String(row.h1).padEnd(3),
      String(row.jsonLd),
    ].join(" ")
  );
}

// ---- 3. crawlable no-JS content -------------------------------------------

section("Crawlable content (visible text in static HTML)");
const home = pages.get("index.html");
if (home) {
  const homePhrases = [
    "Will you make the connection",
    "Check your connection",
    "Check my connection",
    "Train 01",
    "Train 02",
    "From",
    "Change at",
    "change station",
    "To",
    "Date",
    "SAFE",
    "WATCH",
    "AT_RISK",
    "MISSED",
    "FOUR SIGNALS",
    "The answer, before you sprint.",
    "HOW IT WORKS",
    "Live rails, winter fog,",
    "Say it honestly",
    "Data sources",
    "Questions, answered straight.",
    "Pick the date you board each train. No account needed.",
  ];
  for (const phrase of homePhrases) {
    check(home.text.includes(phrase), `home: visible text is missing "${truncate(phrase, 70)}"`);
  }
  console.log(`home: ${homePhrases.length} visible phrases present (h1 "Will you make the connection?")`);
}

const how = pages.get("how-it-works/index.html");
if (how) {
  const howTerms = ["slack", "probability", "RailRadar", "Open-Meteo", "not affiliated", "STALE_CAP_WATCH", "pLow"];
  for (const term of howTerms) {
    check(how.text.includes(term), `how-it-works: visible text is missing "${term}"`);
  }
  console.log(`how-it-works: ${howTerms.length} key terms present`);
}

const trip = pages.get("trip/index.html");
if (trip) {
  check(trip.text.includes("Loading your connection"), "trip: static shell text missing 'Loading your connection'");
}

// ---- 4. sitemap, robots, manifest, public assets --------------------------

section("Sitemap, robots, manifest, assets");
const sitemapPath = join(OUT, "sitemap.xml");
if (check(existsSync(sitemapPath), "out/sitemap.xml is missing")) {
  const sitemap = readFileSync(sitemapPath, "utf8");
  const locs = [...sitemap.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((match) => match[1].trim());
  check(locs.length === SITEMAP_URLS.length, `sitemap.xml: expected ${SITEMAP_URLS.length} URLs, found ${locs.length}`);
  for (const url of SITEMAP_URLS) {
    check(locs.includes(url), `sitemap.xml: missing <loc>${url}</loc>`);
  }
  check(locs.every((loc) => SITEMAP_URLS.includes(loc)), "sitemap.xml: contains an unexpected URL");
  console.log(`sitemap.xml: ${locs.length} URL(s) - ${locs.join(", ")}`);
}

const robotsPath = join(OUT, "robots.txt");
if (check(existsSync(robotsPath), "out/robots.txt is missing")) {
  const robots = readFileSync(robotsPath, "utf8");
  check(robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`), `robots.txt: missing Sitemap: ${SITE_URL}/sitemap.xml`);
  console.log(`robots.txt: ${robots.replace(/\s+/g, " ").trim()}`);
}

const manifestPath = join(OUT, "manifest.webmanifest");
if (check(existsSync(manifestPath), "out/manifest.webmanifest is missing")) {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    check(typeof manifest.name === "string" && manifest.name.includes("Fog Mode"), "manifest: name should include Fog Mode");
    check(Array.isArray(manifest.icons) && manifest.icons.length > 0, "manifest: icons missing");
    check(manifest.start_url === "/", "manifest: start_url should be /");
    console.log(`manifest.webmanifest: ${manifest.name} - ${manifest.icons?.length ?? 0} icon(s)`);
  } catch (error) {
    check(false, `manifest.webmanifest: invalid JSON (${error instanceof Error ? error.message : error})`);
  }
}

for (const rel of ["og.png", "icon.svg"]) {
  check(existsSync(join(PUBLIC, rel)), `public/${rel} is missing`);
  check(existsSync(join(OUT, rel)), `out/${rel} is missing`);
}
if (existsSync(join(PUBLIC, "og.png"))) {
  const png = readFileSync(join(PUBLIC, "og.png"));
  check(png.length > 8 && png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", "public/og.png is not a PNG");
}
if (existsSync(join(PUBLIC, "icon.svg"))) {
  const icon = readFileSync(join(PUBLIC, "icon.svg"), "utf8");
  check(icon.includes("<svg"), "public/icon.svg does not contain <svg");
}

const stationsPath = join(PUBLIC, "stations.json");
if (check(existsSync(stationsPath), "public/stations.json is missing")) {
  try {
    const raw = readFileSync(stationsPath, "utf8");
    const stations = JSON.parse(raw);
    check(Array.isArray(stations), "public/stations.json must be an array");
    if (Array.isArray(stations)) {
      check(stations.length >= 1000, `public/stations.json has ${stations.length} entries, expected >= 1000`);
      check(
        stations.every(
          (row) => Array.isArray(row) && typeof row[0] === "string" && typeof row[1] === "string"
        ),
        "public/stations.json entries should be [code, name, state] arrays"
      );
      check(Buffer.byteLength(raw, "utf8") <= 350 * 1024, "public/stations.json exceeds 350 KB");
      console.log(`stations.json: ${stations.length} entries, ${Buffer.byteLength(raw, "utf8")} bytes`);
    }
  } catch (error) {
    check(false, `public/stations.json: invalid JSON (${error instanceof Error ? error.message : error})`);
  }
}

// ---- 5. banned literals ---------------------------------------------------

section("Banned literals (0.75 / 0.90)");
const TEXT_EXTENSIONS = new Set([".html", ".xml", ".txt", ".js", ".json", ".webmanifest", ".svg", ".css", ".ts", ".tsx"]);
const scanFiles = [];
for (const dir of [join(ROOT, "app"), join(ROOT, "components"), join(ROOT, "lib"), OUT]) {
  for (const file of walkAll(dir)) {
    if (TEXT_EXTENSIONS.has(extname(file).toLowerCase())) scanFiles.push(file);
  }
}
let bannedHits = 0;
for (const file of scanFiles) {
  const content = readFileSync(file, "utf8");
  const match = BANNED_RE.exec(content);
  if (match) {
    bannedHits += 1;
    const rel = relative(ROOT, file).split(sep).join("/");
    check(false, `${rel}: banned literal "${match[0]}"`);
  }
}
console.log(`${scanFiles.length} files scanned, ${bannedHits} banned literal hit(s)`);
if (bannedHits === 0) check(true, "banned literals scan");

// ---- 6. visible page text must not say demo/replay ------------------------

section("Visible page text (demo / replay / scenario scan)");
let demoHits = 0;
let scenarioHits = 0;
for (const page of pages.values()) {
  const lower = page.text.toLowerCase();
  const demoMatches = lower.match(/\b(?:demo|replay)\b/g) ?? [];
  const scenarioMatches = lower.match(/\bscenario\b/g) ?? [];
  if (demoMatches.length > 0) {
    demoHits += demoMatches.length;
    check(false, `${page.rel}: visible text contains banned product wording (${demoMatches.join(", ")})`);
  }
  scenarioHits += scenarioMatches.length;
  if (scenarioMatches.length > 0) {
    console.log(`  note: ${page.rel} mentions "scenario" ${scenarioMatches.length} time(s)`);
  }
}
console.log(`visible text: ${demoHits} demo/replay hit(s), ${scenarioHits} scenario mention(s)`);

// ---- 7. summary -----------------------------------------------------------

section("Summary");
if (failures.length === 0) {
  console.log(`PASS - ${checksRun} checks, 0 failures`);
  process.exit(0);
} else {
  console.log(`FAIL - ${checksRun} checks, ${failures.length} failure(s):`);
  for (const failure of failures) console.log(`  - ${failure}`);
  process.exit(1);
}
