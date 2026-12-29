#!/usr/bin/env node
// Generates web-next/public/stations.json for the station autocomplete.
//
// Source: DataMeet railways station GeoJSON (properties: code, name, state).
// Keep only plausible station codes (2-5 chars, uppercase letters/digits,
// leading letter, not an XX-* placeholder), dedupe by code, sort by name and
// emit compact [code, name, state] arrays. Fails if the payload exceeds 350 KB.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = "https://raw.githubusercontent.com/datameet/railways/master/stations.json";
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "public", "stations.json");
const MAX_BYTES = 350 * 1024;
const CODE_RE = /^[A-Z][A-Z0-9]{1,4}$/;

/** "NEW DELHI" -> "New Delhi"; mixed-case names are left untouched. */
function tidyName(raw) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name !== name.toUpperCase()) return name;
  return name
    .split(" ")
    .map((word) => (word ? word[0] + word.slice(1).toLowerCase() : word))
    .join(" ");
}

const response = await fetch(SOURCE);
if (!response.ok) {
  console.error(`Failed to fetch ${SOURCE}: HTTP ${response.status}`);
  process.exit(1);
}
const geojson = await response.json();
const features = Array.isArray(geojson.features) ? geojson.features : [];

const seen = new Set();
const rows = [];
for (const feature of features) {
  const props = feature?.properties ?? {};
  const code = String(props.code ?? "").trim().toUpperCase();
  if (!CODE_RE.test(code)) continue;
  if (code.startsWith("XX")) continue;
  if (seen.has(code)) continue;
  const name = tidyName(String(props.name ?? ""));
  if (!name) continue;
  const state = String(props.state ?? "").trim().replace(/\s+/g, " ");
  seen.add(code);
  rows.push([code, name, state]);
}

rows.sort((a, b) => a[1].localeCompare(b[1], "en", { sensitivity: "base" }) || a[0].localeCompare(b[0]));
const json = JSON.stringify(rows);
const bytes = Buffer.byteLength(json, "utf8");
if (bytes > MAX_BYTES) {
  console.error(`stations.json is ${bytes} bytes, over the ${MAX_BYTES} byte limit`);
  process.exit(1);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, json);
console.log(`Wrote ${rows.length} stations to ${OUT} (${bytes} bytes)`);
