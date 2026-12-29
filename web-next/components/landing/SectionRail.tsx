"use client";

import { useEffect, useState } from "react";

const ITEMS = [
  { n: "01", label: "Check", href: "#check", id: "check" },
  { n: "02", label: "Signals", href: "#signals", id: "signals" },
  { n: "03", label: "How", href: "#how", id: "how" },
  { n: "04", label: "FAQ", href: "#faq", id: "faq" },
] as const;

/** Fixed desktop section index: marks the section crossing the middle of the viewport. */
export function SectionRail() {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const sections = ITEMS.map((item) => document.getElementById(item.id)).filter(
      (node): node is HTMLElement => Boolean(node)
    );
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setCurrent(entry.target.id);
            break;
          }
        }
      },
      { rootMargin: "-45% 0px -45% 0px", threshold: 0 }
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return (
    <nav className="section-rail" aria-label="On this page">
      {ITEMS.map((item) => (
        <a
          key={item.id}
          href={item.href}
          className={`section-rail__link${current === item.id ? " is-current" : ""}`}
          aria-current={current === item.id ? "location" : undefined}
        >
          <span className="section-rail__num">{item.n}</span>
          <span className="section-rail__label">{item.label}</span>
          <span className="section-rail__tick" aria-hidden="true" />
        </a>
      ))}
    </nav>
  );
}
