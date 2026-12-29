// Single source of truth for the public site origin and shared copy.
// NEXT_PUBLIC_SITE_URL is inlined at build time; the default keeps local
// builds, static export and `npm run check:seo` deterministic.

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://fogmode.example").trim().replace(/\/+$/, "");

export const SITE_NAME = "Fog Mode";
export const SITE_LANG = "en-IN";
export const SITE_LOCALE = "en_IN";

export const SITE_TAGLINE = "Will you make the connection?";
export const SITE_POSITIONING =
  "Fog Mode reads your first train's live running status, the winter fog and the walk between platforms — then tells you to relax, keep an eye out, or take the next one.";

export const SITE_DEFAULT_TITLE = "Fog Mode — Will you make the connection?";
export const SITE_DEFAULT_DESCRIPTION =
  "Check whether you'll make a two-train connection in winter fog. Live running status, visibility and the platform walk become one clear verdict.";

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
