import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";

// Static export: evaluated once at build time into out/sitemap.xml.
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes: Array<{ path: string; changeFrequency: "weekly" | "monthly"; priority: number }> = [
    { path: "/", changeFrequency: "weekly", priority: 1 },
    { path: "/how-it-works/", changeFrequency: "monthly", priority: 0.7 },
  ];
  return routes.map((route) => ({
    url: absoluteUrl(route.path),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
