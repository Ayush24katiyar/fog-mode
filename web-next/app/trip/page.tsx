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
      <noscript>
        <p className="trip-noscript">Fog Mode needs JavaScript to check live train status.</p>
      </noscript>

      <div className="trip-shell trip-boot" id="trip-shell">
        <div className="trip-boot__inner">
          <h1 id="trip-title" className="trip-boot__title">
            Your connection
          </h1>
          <p className="trip-boot__text trip-boot__loading">Loading your connection…</p>
          <div className="trip-boot__progress" aria-hidden="true">
            <span />
          </div>
          <p className="trip-boot__status">Checking live running status…</p>
          <p className="trip-boot__note">
            Your two trains and change station are in the address bar, so this page can be
            refreshed or shared.
          </p>
          <p className="trip-boot__links">
            <Link className="text-link" href="/how-it-works/">
              How it works
            </Link>
          </p>
        </div>
      </div>

      <TripApp />
    </main>
  );
}
