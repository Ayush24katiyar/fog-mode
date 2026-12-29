// Single source of truth for the public site origin and shared copy.
// NEXT_PUBLIC_SITE_URL is inlined at build time; the default keeps local
// builds, static export and `npm run check:seo` deterministic.

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://fogmode.example").trim().replace(/\/+$/, "");

export const SITE_NAME = "Fog Mode";
export const SITE_LANG = "en-IN";
export const SITE_LOCALE = "en_IN";

export const SITE_TAGLINE = "Two trains. One connection. No fog.";
export const SITE_POSITIONING =
  "Enter both legs of your journey. Fog Mode watches your first train, works out whether you'll make the change, and shows the trains you can still catch.";

export const SITE_DEFAULT_TITLE = "Fog Mode — Will you make your connecting train?";
export const SITE_DEFAULT_DESCRIPTION =
  "Enter both legs of a two-train journey. Fog Mode watches your first train, estimates whether you'll make the connection, and shows the trains you can still catch.";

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

export const SITE_AFFILIATION = "Independent project. Not affiliated with Indian Railways, CRIS, IRCTC or NTES.";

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
