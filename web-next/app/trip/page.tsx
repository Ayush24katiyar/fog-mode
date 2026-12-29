import type { Metadata } from "next";
import Link from "next/link";
import { TripApp } from "@/components/trip/TripApp";

export const metadata: Metadata = {
  title: { absolute: "Your connection — Fog Mode" },
  description: "Live connection verdict, probability and next trains for your two-train journey.",
  robots: { index: false, follow: false },
};

export default function TripPage() {
  return (
    <main className="trip" id="main">
      <div className="trip__grain" aria-hidden="true" />

      <noscript>
        <p className="trip-noscript">Fog Mode needs JavaScript to check live train status.</p>
      </noscript>

      <div className="trip-shell" id="trip-shell">
        <section className="trip-shell__card" aria-labelledby="trip-title">
          <p className="eyebrow">YOUR CONNECTION</p>
          <h1 id="trip-title" className="trip-shell__title">
            Your <em className="serif">connection</em>
          </h1>
          <p className="trip-shell__text">Loading your connection…</p>
          <p className="trip-shell__text">
            Your two trains and change station are in the address. The live verdict and the trains you can still catch
            will appear here.
          </p>
          <p className="trip-shell__text">
            <Link className="text-link" href="/#check">
              Check another connection
            </Link>{" "}
            <span aria-hidden="true">·</span>{" "}
            <Link className="text-link" href="/how-it-works/">
              How it works
            </Link>
          </p>
        </section>
      </div>

      <TripApp />
    </main>
  );
}
