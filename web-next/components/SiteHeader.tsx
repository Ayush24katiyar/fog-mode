"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";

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
