import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
  description: "That page is not part of Fog Mode. Head back to the connection check or read how it works.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className="night-page notfound" id="main">
      <section className="notfound__card" aria-labelledby="notfound-title">
        <p className="eyebrow">404</p>
        <h1 id="notfound-title" className="notfound__title">
          Page not found
        </h1>
        <p className="notfound__text">That page is not part of Fog Mode.</p>
        <div className="notfound__actions">
          <Link className="primary-button" href="/">
            Back to home
          </Link>
          <Link className="secondary-button" href="/how-it-works/">
            How it works
          </Link>
        </div>
      </section>
    </main>
  );
}
