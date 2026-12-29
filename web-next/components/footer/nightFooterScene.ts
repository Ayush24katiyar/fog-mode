/**
 * Canvas2D "Night Platform" scene for the footer band.
 *
 * drawScene only touches the 2D context it is handed and the sprites passed
 * in; sprites and the sky gradient are rebuilt by the component on resize.
 */

export const LOOP_SECONDS = 36;
export const STATIC_TIME = 4.6;

const TRAIN_START = 0.8;
const TRAIN_DUR = 7.6;
const SIGNAL_PERIOD = 18;
const TAU = Math.PI * 2;

const GLOW_COLORS = [
  "#ffb45e",
  "#fff0cc",
  "#ffe7c0",
  "#45e0a4",
  "#ffc95c",
  "#ff5a70",
  "#cfe3ff",
] as const;

export type GlowKey = (typeof GLOW_COLORS)[number];

interface Star {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
}

type RidgePoint = [number, number];

export interface FooterSprites {
  W: number;
  H: number;
  glow: Record<GlowKey, HTMLCanvasElement>;
  fog: HTMLCanvasElement;
  sky: CanvasGradient;
  stars: Star[];
  ridges: RidgePoint[][];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const v = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return v * v * (3 - 2 * v);
}

function layerAlpha(t: number, k: number): number {
  return smoothstep(k * 0.1, k * 0.1 + 0.5, t);
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function makeGlow(color: string): HTMLCanvasElement {
  const c = makeCanvas(64, 64);
  const g = c.getContext("2d");
  if (!g) return c;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, hexToRgba(color, 1));
  grad.addColorStop(0.22, hexToRgba(color, 0.62));
  grad.addColorStop(0.5, hexToRgba(color, 0.2));
  grad.addColorStop(1, hexToRgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

function makeFog(): HTMLCanvasElement {
  const c = makeCanvas(256, 64);
  const g = c.getContext("2d");
  if (!g) return c;
  const puffs: Array<[number, number, number, number, number]> = [
    [64, 36, 68, 30, 0.55],
    [136, 28, 92, 34, 0.5],
    [202, 38, 60, 26, 0.45],
  ];
  for (const [cx, cy, rx, ry, a] of puffs) {
    g.save();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    grad.addColorStop(0, hexToRgba("#9cb9d8", a));
    grad.addColorStop(0.55, hexToRgba("#9cb9d8", a * 0.45));
    grad.addColorStop(1, hexToRgba("#9cb9d8", 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, rx, 0, TAU);
    g.fill();
    g.restore();
  }
  return c;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStars(W: number, H: number): Star[] {
  const rng = mulberry32(0x5eed);
  const count = W < 640 ? 24 : 56;
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      x: rng() * W,
      y: 0.04 * H + rng() * 0.46 * H,
      size: 1 + rng() * 0.5,
      phase: rng() * TAU,
      speed: 0.6 + rng() * 1.4,
    });
  }
  return stars;
}

function makeRidge(rng: () => number, W: number, H: number, base: number, amp: number): RidgePoint[] {
  const pts: RidgePoint[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const x = -24 + ((W + 48) * i) / steps;
    const bump = (rng() - 0.5) * 2 * amp;
    const wave = Math.sin(i * 1.7 + base * 40) * amp * 0.4;
    pts.push([x, base * H + bump + wave]);
  }
  return pts;
}

/** Builds the offscreen sprites and cached sky gradient for a given size. */
export function buildSprites(ctx: CanvasRenderingContext2D, W: number, H: number): FooterSprites {
  const glow = {} as Record<GlowKey, HTMLCanvasElement>;
  for (const color of GLOW_COLORS) glow[color] = makeGlow(color);

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#040912");
  sky.addColorStop(0.48, "#0b1728");
  sky.addColorStop(0.66, "#132a44");
  sky.addColorStop(0.82, "#0a1424");
  sky.addColorStop(1, "#050a12");

  const ridgeRng = mulberry32(0x0f06);
  return {
    W,
    H,
    glow,
    fog: makeFog(),
    sky,
    stars: makeStars(W, H),
    ridges: [
      makeRidge(ridgeRng, W, H, 0.6, 0.03 * H),
      makeRidge(ridgeRng, W, H, 0.65, 0.026 * H),
    ],
  };
}

function wrapX(x: number, w: number, W: number): number {
  const span = W + 2 * w;
  let v = (x + w) % span;
  if (v < 0) v += span;
  return v - w;
}

function drawStarsAndMoon(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  s: number,
  A: number,
  sprites: FooterSprites
): void {
  ctx.fillStyle = "#cfe3ff";
  for (const star of sprites.stars) {
    const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * star.speed + star.phase));
    ctx.globalAlpha = clamp01(a * A);
    ctx.fillRect(star.x, star.y, star.size, star.size);
  }

  const mx = 0.76 * W;
  const my = 0.2 * H;
  ctx.globalAlpha = clamp01(0.85 * A);
  ctx.drawImage(sprites.glow["#cfe3ff"], mx - 27 * s, my - 27 * s, 54 * s, 54 * s);
  ctx.fillStyle = "#cfe3ff";
  ctx.beginPath();
  ctx.arc(mx, my, 7 * s, 0, TAU);
  ctx.fill();
}

function drawRidges(ctx: CanvasRenderingContext2D, H: number, A: number, sprites: FooterSprites): void {
  for (let i = 0; i < sprites.ridges.length; i++) {
    const pts = sprites.ridges[i];
    ctx.globalAlpha = A;
    ctx.fillStyle = i === 0 ? "#0a1626" : "#0c1a2c";
    ctx.beginPath();
    ctx.moveTo(pts[0][0], H + 24);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(pts[pts.length - 1][0], H + 24);
    ctx.closePath();
    ctx.fill();
  }
}

function drawFarStation(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, A: number): void {
  // Catenary wires first so the masts read in front of them.
  ctx.globalAlpha = A;
  ctx.strokeStyle = "rgba(160,194,232,0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-24, 0.29 * H);
  ctx.lineTo(W + 24, 0.29 * H);
  ctx.moveTo(-24, 0.315 * H);
  ctx.lineTo(W + 24, 0.315 * H);
  ctx.stroke();

  ctx.fillStyle = "#0e1b2e";

  // Two catenary masts.
  for (const mx of [0.2 * W, 0.55 * W]) {
    ctx.fillRect(mx - 1.5, 0.3 * H, 3, 0.4 * H);
    ctx.fillRect(mx - 9 * s, 0.3 * H, 18 * s, 2.5 * s);
    ctx.fillRect(mx - 5 * s, 0.33 * H, 10 * s, 2 * s);
  }

  // Water tower.
  const wx = 0.33 * W;
  ctx.fillRect(wx - 10 * s, 0.6 * H, 2.5 * s, 0.1 * H);
  ctx.fillRect(wx + 7.5 * s, 0.6 * H, 2.5 * s, 0.1 * H);
  ctx.fillRect(wx - 16 * s, 0.52 * H, 32 * s, 0.085 * H);
  ctx.beginPath();
  ctx.moveTo(wx - 19 * s, 0.52 * H);
  ctx.lineTo(wx, 0.48 * H);
  ctx.lineTo(wx + 19 * s, 0.52 * H);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(wx - 10 * s, 0.6 * H, 20 * s, 2.5 * s);

  // Footbridge.
  const fx0 = 0.63 * W;
  const fx1 = 0.71 * W;
  ctx.fillRect(fx0, 0.59 * H, fx1 - fx0, 0.022 * H);
  ctx.fillRect(fx0, 0.575 * H, fx1 - fx0, 2 * s);
  for (let i = 0; i <= 6; i++) {
    const px = fx0 + ((fx1 - fx0) * i) / 6;
    ctx.fillRect(px - 1, 0.575 * H, 2, 0.037 * H);
  }
  ctx.fillRect(fx0, 0.59 * H, 3 * s, 0.11 * H);
  ctx.fillRect(fx1 - 3 * s, 0.59 * H, 3 * s, 0.11 * H);

  // Hut roofs.
  const hut = (hx: number, hw: number, top: number) => {
    ctx.fillRect(hx - hw / 2, top + 6 * s, hw, 0.7 * H - (top + 6 * s));
    ctx.beginPath();
    ctx.moveTo(hx - hw / 2 - 3 * s, top + 6 * s);
    ctx.lineTo(hx, top);
    ctx.lineTo(hx + hw / 2 + 3 * s, top + 6 * s);
    ctx.closePath();
    ctx.fill();
  };
  hut(0.45 * W, 30 * s, 0.635 * H);
  hut(0.51 * W, 22 * s, 0.65 * H);

  // Four trees.
  for (const [tx, th] of [
    [0.06 * W, 0.11 * H],
    [0.115 * W, 0.085 * H],
    [0.88 * W, 0.1 * H],
    [0.935 * W, 0.12 * H],
  ] as Array<[number, number]>) {
    ctx.fillRect(tx - 1.5 * s, 0.7 * H - th * 0.35, 3 * s, th * 0.35);
    ctx.beginPath();
    ctx.moveTo(tx, 0.7 * H - th);
    ctx.lineTo(tx + 12 * s, 0.7 * H - th * 0.3);
    ctx.lineTo(tx - 12 * s, 0.7 * H - th * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tx, 0.7 * H - th * 0.7);
    ctx.lineTo(tx + 15 * s, 0.7 * H - th * 0.05);
    ctx.lineTo(tx - 15 * s, 0.7 * H - th * 0.05);
    ctx.closePath();
    ctx.fill();
  }
}

function drawBackFog(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  fx: number,
  A: number,
  sprites: FooterSprites
): void {
  const defs = [
    { w: 0.92 * W, y: 0.54 * H, speed: 5, phase: 0.4, alpha: 0.12, x0: -0.15 * W },
    { w: 1.1 * W, y: 0.62 * H, speed: -9, phase: 2.1, alpha: 0.11, x0: 0.35 * W },
  ];
  for (const f of defs) {
    const h = f.w * 0.18;
    const x = wrapX(f.x0 + t * f.speed + fx * 12, f.w, W);
    const a = f.alpha + 0.02 * Math.sin(t * 0.13 + f.phase);
    ctx.globalAlpha = clamp01(a * A);
    ctx.drawImage(sprites.fog, x, f.y - h / 2, f.w, h);
  }
}

function lampState(t: number, index: number): number {
  const breathe = 0.88 + 0.12 * Math.sin(t * 1.2 + index * 1.3);
  if (index !== 1) return breathe;
  const cyc = t % 13;
  const env = cyc < 0.55 ? Math.sin((Math.PI * cyc) / 0.55) : 0;
  const k = 1 - 0.35 * (0.5 + 0.5 * Math.sin(t * 55)) * env;
  return breathe * k;
}

const LAMP_XS = [0.14, 0.48, 0.84];

function drawPlatformFurniture(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  s: number,
  A: number,
  sprites: FooterSprites
): void {
  // Canopy slab and its four posts.
  ctx.globalAlpha = A;
  ctx.fillStyle = "#0c1728";
  ctx.fillRect(0.6 * W, 0.42 * H, 0.37 * W, 0.03 * H);
  ctx.fillStyle = "rgba(160,194,232,0.18)";
  ctx.fillRect(0.6 * W, 0.42 * H, 0.37 * W, 1);
  ctx.fillStyle = "#081120";
  for (let i = 0; i < 4; i++) {
    const px = (0.61 + i * (0.345 / 3)) * W;
    ctx.fillRect(px - 1.5, 0.45 * H, 3, 0.8 * H - 0.45 * H);
  }

  // Three sodium lamp posts.
  const headY = 0.4 * H;
  const glow = sprites.glow["#ffb45e"];
  for (let i = 0; i < LAMP_XS.length; i++) {
    const lx = LAMP_XS[i] * W;
    const k = lampState(t, i) * A;
    ctx.globalAlpha = clamp01(0.6 * k);
    ctx.fillStyle = "#ffe0ad";
    ctx.fillRect(lx - 1, headY, 2, 0.8 * H - headY);
    ctx.globalAlpha = clamp01(k);
    ctx.fillStyle = "#ffe0ad";
    ctx.beginPath();
    ctx.arc(lx, headY, 2.2 * s, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = clamp01(0.9 * k);
    ctx.drawImage(glow, lx - 17 * s, headY - 17 * s, 34 * s, 34 * s);
  }
}

function drawSignal(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  s: number,
  A: number,
  sprites: FooterSprites
): void {
  const gx = 0.76 * W;
  const cy = 0.32 * H;
  ctx.globalAlpha = A;
  ctx.fillStyle = "#05090f";
  ctx.fillRect(gx - 1.5, cy, 3, 0.84 * H - cy);
  ctx.fillRect(gx - 8, cy - 23 * s, 16, 46 * s);

  const sp = t % SIGNAL_PERIOD;
  const g = 1 - smoothstep(9.2, 9.8, sp);
  const r = smoothstep(12.2, 12.8, sp);
  const a = Math.max(0, 1 - g - r);
  const pulse = 0.92 + 0.1 * Math.sin(t * 1.7);
  const lenses: Array<[GlowKey, number]> = [
    ["#45e0a4", g],
    ["#ffc95c", a],
    ["#ff5a70", r],
  ];

  for (let i = 0; i < lenses.length; i++) {
    const [color, lit] = lenses[i];
    const ly = cy + (i - 1) * 13 * s;
    ctx.globalAlpha = 0.9 * A;
    ctx.fillStyle = "#070d16";
    ctx.beginPath();
    ctx.arc(gx, ly, 5.6 * s, 0, TAU);
    ctx.fill();

    ctx.globalAlpha = 0.18 * A;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(gx, ly, 5 * s, 0, TAU);
    ctx.fill();

    if (lit > 0.001) {
      ctx.globalAlpha = clamp01(lit * pulse * 0.95 * A);
      ctx.drawImage(sprites.glow[color], gx - 21 * s, ly - 21 * s, 42 * s, 42 * s);
      ctx.globalAlpha = clamp01(lit * A);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(gx, ly, 5 * s, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = clamp01(lit * 0.55 * A);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(gx, ly, 1.8 * s, 0, TAU);
      ctx.fill();
    }
  }
}

function drawTrack(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, A: number): void {
  ctx.globalAlpha = A;
  ctx.fillStyle = "#0b1422";
  ctx.fillRect(-24, 0.8 * H, W + 48, 0.09 * H);

  const railY = 0.835 * H;
  ctx.fillStyle = "#1c2635";
  const step = 18 * s;
  for (let x = -24; x < W + 24; x += step) {
    ctx.fillRect(x, railY, 2 * s, 5 * s);
  }
  ctx.fillStyle = "#5d6e84";
  ctx.fillRect(-24, railY - 0.72 * s, W + 48, 1.5 * s);
  ctx.fillStyle = "rgba(255,180,94,0.18)";
  ctx.fillRect(-24, railY + 1.2 * s, W + 48, 0.8 * s);
}

function drawTrain(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  s: number,
  A: number,
  sprites: FooterSprites
): void {
  const tMod = t % LOOP_SECONDS;
  const u = (tMod - TRAIN_START) / TRAIN_DUR;
  if (u < 0 || u > 1) return;

  const locoW = 100 * s;
  const locoH = 40 * s;
  const coachW = 92 * s;
  const coachH = 38 * s;
  const gap = 6 * s;
  const trainLen = locoW + 4 * (coachW + gap);
  const xFront = -trainLen - 24 + (W + trainLen + 48) * u;
  const railY = 0.835 * H;
  const bodyBottom = railY - 4 * s;
  const hx = xFront + trainLen;
  const locoX = hx - locoW;
  const locoTop = bodyBottom - locoH;
  const hy = locoTop + 28 * s;

  // Forward beam wedge ahead of the nose.
  const beamLen = 140 * s;
  const beam = ctx.createLinearGradient(hx, hy, hx + beamLen, hy);
  beam.addColorStop(0, "rgba(255,224,173,0.12)");
  beam.addColorStop(1, "rgba(255,224,173,0)");
  ctx.globalAlpha = A;
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(hx, hy - 3 * s);
  ctx.lineTo(hx + beamLen, hy - 26 * s);
  ctx.lineTo(hx + beamLen, hy + 26 * s);
  ctx.lineTo(hx, hy + 3 * s);
  ctx.closePath();
  ctx.fill();

  // Amber streak on the rail ahead of the headlight.
  const streak = ctx.createLinearGradient(hx, railY, hx + 120 * s, railY);
  streak.addColorStop(0, "rgba(255,180,94,0.3)");
  streak.addColorStop(1, "rgba(255,180,94,0)");
  ctx.globalAlpha = A;
  ctx.fillStyle = streak;
  ctx.fillRect(hx - 40 * s, railY - 1 * s, 160 * s, 3 * s);

  // Four coaches, front coach nearest the loco.
  for (let i = 0; i < 4; i++) {
    const x = xFront + (3 - i) * (coachW + gap);
    const yTop = bodyBottom - coachH;
    ctx.globalAlpha = A;
    ctx.fillStyle = "#2b405d";
    ctx.fillRect(x, yTop, coachW, coachH);
    ctx.fillStyle = "#0c1420";
    ctx.fillRect(x - 1 * s, yTop, coachW + 2 * s, 5 * s);
    ctx.fillStyle = "#9a7640";
    ctx.fillRect(x, yTop + coachH * 0.68, coachW, 2 * s);

    const winW = 10 * s;
    const winH = 12 * s;
    const winGap = (coachW - 24 * s - winW) / 3;
    const dim = i % 4;
    for (let w = 0; w < 4; w++) {
      const wx = x + 12 * s + w * (winW + winGap);
      ctx.fillStyle = w === dim ? "#c2935a" : "#ffd090";
      ctx.fillRect(wx, yTop + 12 * s, winW, winH);
    }

    ctx.fillStyle = "#070d16";
    ctx.fillRect(x + 4 * s, yTop + coachH, coachW - 8 * s, 5 * s);
    ctx.fillRect(x + 14 * s, yTop + coachH + 2 * s, 18 * s, 4 * s);
    ctx.fillRect(x + coachW - 32 * s, yTop + coachH + 2 * s, 18 * s, 4 * s);
  }

  // Locomotive at the leading (right) end.
  ctx.globalAlpha = A;
  ctx.fillStyle = "#2b405d";
  ctx.fillRect(locoX, locoTop, locoW, locoH);
  ctx.fillStyle = "#0c1420";
  ctx.fillRect(locoX - 1 * s, locoTop, locoW + 1 * s, 5 * s);
  ctx.fillStyle = "#9a7640";
  ctx.fillRect(locoX, locoTop + locoH * 0.66, locoW, 2.5 * s);

  ctx.fillStyle = "#ffd090";
  ctx.fillRect(locoX + 22 * s, locoTop + 12 * s, 12 * s, 12 * s);
  ctx.fillRect(locoX + 42 * s, locoTop + 12 * s, 12 * s, 12 * s);
  ctx.fillRect(locoX + 78 * s, locoTop + 9 * s, 10 * s, 13 * s);

  ctx.fillStyle = "#070d16";
  ctx.fillRect(locoX + 6 * s, locoTop + locoH, locoW - 12 * s, 5 * s);
  ctx.fillRect(locoX + 16 * s, locoTop + locoH + 2 * s, 20 * s, 4 * s);
  ctx.fillRect(locoX + locoW - 36 * s, locoTop + locoH + 2 * s, 20 * s, 4 * s);

  // Headlight glow cluster.
  ctx.globalAlpha = clamp01(0.9 * A);
  ctx.drawImage(sprites.glow["#fff0cc"], hx - 11 * s, hy - 11 * s, 22 * s, 22 * s);
  ctx.globalAlpha = clamp01(0.35 * A);
  ctx.drawImage(sprites.glow["#ffb45e"], hx - 35 * s, hy - 35 * s, 70 * s, 70 * s);
  ctx.globalAlpha = A;
  ctx.fillStyle = "#fff0cc";
  ctx.beginPath();
  ctx.arc(hx, hy, 2.2 * s, 0, TAU);
  ctx.fill();
}

function drawNearFog(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  fx: number,
  A: number,
  sprites: FooterSprites
): void {
  const w = 1.05 * W;
  const h = w * 0.16;
  const x = wrapX(0.15 * W + t * 14 + fx * 20, w, W);
  const a = 0.07 + 0.02 * Math.sin(t * 0.13 + 4);
  ctx.globalAlpha = clamp01(a * A);
  ctx.drawImage(sprites.fog, x, 0.86 * H - h / 2, w, h);
}

function drawForeground(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  s: number,
  A: number,
  sprites: FooterSprites
): void {
  ctx.globalAlpha = A;
  ctx.fillStyle = "#0a121e";
  ctx.fillRect(-24, 0.89 * H, W + 48, H - 0.89 * H + 24);
  ctx.fillStyle = "rgba(160,194,232,0.22)";
  ctx.fillRect(-24, 0.89 * H, W + 48, 1);
  ctx.globalAlpha = 0.72 * A;
  ctx.fillStyle = "#d9a54a";
  ctx.fillRect(-24, 0.905 * H, W + 48, 2);

  // Warm pools on the platform surface under each sodium lamp.
  const glow = sprites.glow["#ffb45e"];
  for (let i = 0; i < LAMP_XS.length; i++) {
    const lx = LAMP_XS[i] * W;
    ctx.globalAlpha = clamp01(0.12 * lampState(t, i) * A);
    ctx.drawImage(glow, lx - 64 * s, 0.9 * H - 15 * s, 128 * s, 30 * s);
  }

  // Bench (left) and pillar (right) silhouettes at the edges.
  ctx.globalAlpha = A;
  ctx.fillStyle = "#050a12";
  ctx.fillRect(W - 20 * s, 0.78 * H, 14 * s, H - 0.78 * H + 24);
  ctx.fillRect(W - 26 * s, 0.79 * H, 26 * s, 3 * s);
  const bx = 20 * s;
  ctx.fillRect(bx, 0.895 * H, 64 * s, 5 * s);
  ctx.fillRect(bx, 0.855 * H, 6 * s, 22 * s);
  ctx.fillRect(bx + 8 * s, 0.925 * H, 4 * s, 30 * s);
  ctx.fillRect(bx + 50 * s, 0.925 * H, 4 * s, 30 * s);
}

/**
 * Renders one frame of the night platform at time `t` (seconds) with parallax
 * offset `fx`/`fy` (roughly -1..1, scaled per layer).
 */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  fx: number,
  fy: number,
  sprites: FooterSprites
): void {
  const s = H / 200;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = sprites.sky;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  const layer = (depth: number, alpha: number, draw: () => void) => {
    if (alpha <= 0) return;
    ctx.save();
    ctx.translate(fx * depth, fy * depth * 0.35);
    ctx.globalAlpha = alpha;
    draw();
    ctx.restore();
  };

  const a2 = layerAlpha(t, 2);
  layer(3, a2, () => drawStarsAndMoon(ctx, W, H, t, s, a2, sprites));

  const a3 = layerAlpha(t, 3);
  layer(5, a3, () => drawRidges(ctx, H, a3, sprites));

  const a4 = layerAlpha(t, 4);
  layer(7, a4, () => drawFarStation(ctx, W, H, s, a4));

  const a5 = layerAlpha(t, 5);
  layer(8, a5, () => drawBackFog(ctx, W, H, t, fx, a5, sprites));

  const a6 = layerAlpha(t, 6);
  layer(10, a6, () => drawPlatformFurniture(ctx, W, H, t, s, a6, sprites));

  const a7 = layerAlpha(t, 7);
  layer(10, a7, () => drawSignal(ctx, W, H, t, s, a7, sprites));

  const a8 = layerAlpha(t, 8);
  layer(10, a8, () => drawTrack(ctx, W, H, s, a8));

  const a9 = layerAlpha(t, 9);
  layer(12, a9, () => drawTrain(ctx, W, H, t, s, a9, sprites));

  const a10 = layerAlpha(t, 10);
  layer(14, a10, () => drawNearFog(ctx, W, H, t, fx, a10, sprites));

  const a11 = layerAlpha(t, 11);
  layer(16, a11, () => drawForeground(ctx, W, H, t, s, a11, sprites));
}
