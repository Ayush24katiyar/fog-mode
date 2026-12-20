import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { JsonLd } from "@/components/JsonLd";
import { DemoApp } from "@/components/demo/DemoApp";
import { SCENARIO_SUMMARIES, scenarioPath } from "@/lib/scenarios";
import { breadcrumbJsonLd, pageMetadata, webApplicationJsonLd } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Interactive demo — replay a two-leg connection",
  description:
    "Play five Fog Mode scenarios tick by tick: probability you make it, 90% worst case, next services, stale-feed caps and the audit strip. Public, no sign-in.",
  path: "/demo/",
});

/**
 * Static HTML rendered into out/demo/index.html: real, crawlable content (one
 * h1, preset descriptions, links) that the interactive client app replaces
 * once JavaScript loads. Public, no sign-in.
 */
function DemoFallback() {
  return (
    <div className="home">
      <section className="hero card" aria-labelledby="hero-title">
        <p className="eyebrow">Interactive demo · public, no sign-in</p>
        <h1 id="hero-title" className="hero__title">
          Know before the platform sprint.
        </h1>
        <p className="hero__lead">
          Enter both trains. Fog Mode watches patchy updates and warns you before your change is at risk — with the
          next train you could take. When the data goes stale, it says so instead of guessing.
        </p>
        <p className="mode-note" role="status">
          Loading the interactive demo…
        </p>
        <noscript>
          <p className="mode-note">
            The interactive replay needs JavaScript. Every scenario is also a static page with the full arithmetic.
          </p>
        </noscript>
      </section>

      <section className="section" aria-labelledby="fallback-presets-title">
        <div className="section__head">
          <h2 id="fallback-presets-title" className="section__title">
            Scenarios
          </h2>
          <p className="section__sub">
            Each scenario page explains what happens and why, and links straight into its replay.
          </p>
        </div>
        <ul className="fallback-list">
          {SCENARIO_SUMMARIES.map((scenario) => (
            <li key={scenario.id}>
              <Link href={scenarioPath(scenario.id)}>
                <span className="fallback-list__title">{scenario.title}</span>
                <span className="fallback-list__blurb">{scenario.blurb}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default function DemoPage() {
  return (
    <main className="app-main" id="main">
      <JsonLd
        data={webApplicationJsonLd({
          name: "Fog Mode — interactive trip demo",
          description:
            "Public, no-sign-in demo of Fog Mode: replay five two-leg connection scenarios tick by tick, with probability you make it, 90% worst case, next services and provenance.",
          path: "/demo/",
        })}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Interactive demo", path: "/demo/" },
        ])}
      />
      <Suspense fallback={<DemoFallback />}>
        <DemoApp />
      </Suspense>
    </main>
  );
}
