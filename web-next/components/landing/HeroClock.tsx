"use client";

import { useEffect, useState } from "react";

const IST_CLOCK = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * India Standard Time clock for the hero announcement line. Renders a stable
 * placeholder until mounted so the static export and the first client render
 * agree.
 */
export function HeroClock() {
  const [time, setTime] = useState("--:--");

  useEffect(() => {
    const update = () => setTime(IST_CLOCK.format(new Date()));
    update();
    const timer = window.setInterval(update, 20000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <time className="hero-copy__clock" aria-hidden="true">
      {time}
    </time>
  );
}
