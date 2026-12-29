"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

/** Brand mark: a flat amber signal lamp over three ice-blue fog bars. */
export function BrandMark() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" focusable="false" role="presentation" aria-hidden="true">
      <rect x="0.5" y="0.5" width="27" height="27" fill="#060b14" stroke="currentColor" strokeOpacity="0.35" />
      <circle cx="14" cy="10.5" r="3.4" fill="#ffb45e" />
      <path
        d="M7 18.5h14M9.5 21.5h9M6 24.5h16"
        stroke="#7fd1ff"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinecap="square"
        fill="none"
      />
    </svg>
  );
}

/** Global masthead: transparent over the hero, solid once the page scrolls. */
export function SiteHeader() {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onScroll = () => {
      node.classList.toggle("masthead--scrolled", window.scrollY > 12);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header ref={ref} className="masthead">
      <div className="shell">
        <div className="masthead__inner">
          <Link href="/" className="masthead__brand" aria-label="Fog Mode — home">
            <span className="masthead__mark" aria-hidden="true">
              <BrandMark />
            </span>
            <span className="masthead__name">Fog Mode</span>
          </Link>
          <nav className="masthead__nav" aria-label="Primary">
            <Link href="/#check">The check</Link>
            <Link href="/#signals">Signals</Link>
            <Link href="/how-it-works/">Method</Link>
          </nav>
          <Link href="/#check" className="masthead__cta">
            Check a connection <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
