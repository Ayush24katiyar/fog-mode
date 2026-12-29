"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

/** Brand mark: an amber signal lamp glowing over three ice-blue fog bars. */
export function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" width="32" height="32" focusable="false" role="presentation" aria-hidden="true">
      <defs>
        <radialGradient id="fog-lamp-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffd79a" stopOpacity="1" />
          <stop offset="45%" stopColor="#ffb45e" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ffb45e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="#0e1826" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="none" stroke="#a0c2e8" strokeOpacity="0.28" />
      <path
        d="M8 20.5h16M6 24h20M10 27.5h12"
        stroke="#7fd1ff"
        strokeOpacity="0.4"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="16" cy="11" r="7.5" fill="url(#fog-lamp-glow)" />
      <circle cx="16" cy="11" r="2.2" fill="#ffc978" />
    </svg>
  );
}

/** Global site header: transparent over the hero, glass once the page scrolls. */
export function SiteHeader() {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onScroll = () => {
      node.classList.toggle("night-header--scrolled", window.scrollY > 12);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header ref={ref} className="night-header">
      <div className="night-header__wrap">
        <div className="night-header__top">
          <Link href="/" className="night-brand" aria-label="Fog Mode — home">
            <span className="night-brand__mark" aria-hidden="true">
              <BrandMark />
            </span>
            <span className="night-brand__name">Fog Mode</span>
          </Link>
          <nav className="night-nav" aria-label="Primary">
            <Link href="/how-it-works/">How it works</Link>
            <Link href="/#check" className="night-nav__cta">
              Check a connection <span aria-hidden="true">→</span>
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}
