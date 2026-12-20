// Single source of truth for the public site origin and shared copy.
// NEXT_PUBLIC_SITE_URL is inlined at build time; the default keeps local
// builds, static export and `npm run check:seo` deterministic.

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://fogmode.example").trim().replace(/\/+$/, "");

export const SITE_NAME = "Fog Mode";
export const SITE_LANG = "en-IN";
export const SITE_LOCALE = "en_IN";

export const SITE_TAGLINE = "Two trains. One connection. No fog.";
export const SITE_POSITIONING =
  "Fog Mode is the only trip companion that tells you when it does not know whether your connection is safe.";

export const SITE_DEFAULT_TITLE = "Fog Mode — know before the platform sprint";
export const SITE_DEFAULT_DESCRIPTION =
  "Fog Mode is a connection-risk companion for two-leg Indian Railways journeys in winter fog: probability you make it, 90% worst case, platform-change estimates, the next services you could catch, and an honest stale-data rule.";

export const SITE_KEYWORDS = [
  "Fog Mode",
  "Indian Railways connection risk",
  "two-leg train journey",
  "winter fog trains",
  "platform change time",
  "connecting train",
  "train delay probability",
  "next train service",
  "stale data rule",
  "decision aid",
];

export const SITE_DISCLAIMER =
  "Fog Mode is a decision aid, not a guarantee. Data can be late or missing; platforms change. Always check station displays.";

export const SITE_AFFILIATION =
  "Not affiliated with Indian Railways / IRCTC / NTES.";

export const INVARIANTS = [
  "Stale feed data never raises AT_RISK",
  "AT_RISK clears only on fresh evidence",
  "Screen colour is never the only signal",
  "Every number in this text comes from the engine",
] as const;

/** The invariant footer, rendered verbatim on every page. */
export const INVARIANT_FOOTER = INVARIANTS.join(" · ");

/** Resolves a site-relative path against SITE_URL. */
export function absoluteUrl(path = "/"): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${SITE_URL}${normalized}`;
}

/** Every route uses a trailing slash so static export (out/**\/index.html) serves it directly. */
export function withTrailingSlash(path: string): string {
  if (path === "/" || path.endsWith("/")) return path;
  return `${path}/`;
}
