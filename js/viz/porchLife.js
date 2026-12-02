/**
 * beta1 — living motion for the Cozy porch plate (country_porch / cozy_autumn), QA-20261125-0456 watch item 1:
 * "Cozy is nearly one static frame for the whole song." Everything here is slow, warm and low-contrast:
 *   - hanging lantern: a gentle pendulum sway (~3°, 3.8s) with a soft warm flicker (bounded 0.82..1.0, no flashes)
 *   - sheer curtains in the window: hems drift in a slow breeze with occasional soft gusts
 *   - steam: three thin wisps curling up from the mug on the side table
 *   - festoon bulbs: a slow, out-of-phase breathing twinkle (±8%)
 * Drawn in PLATE coordinates (1280x720 painting, see scripts/paint_cozy_porch.py) through the ArtPlates
 * plate→screen map, right after the painting, so it pans/zooms with it. No shadowBlur, no readbacks;
 * glows are cached radial sprites. Cost ≈ 40 drawImage/path ops per frame.
 * Positions are published on globalThis.__LS_PORCH__ (screen px) so the cast gaze / kit can target the lantern.
 */
const PW = 1280, PH = 720;
// geometry in plate pixels — must match scripts/paint_cozy_porch.py (beta1 layout)
export const PORCH_GEO = {
  hook: [790, 176],             // eave hook the lantern hangs from (u .617, above the armchair's left shoulder)
  chairArms: [[765, 443, 787, 558], [845, 443, 867, 558]], // armchair arms l,t,r,b — redrawn IN FRONT of the seated dreamer
  cord: 92,                     // cord length (plate px) to the lantern cap
  win: [640, 241, 739, 428],    // window opening l,t,r,b
  rodY: 218,                    // curtain rod
  mug: [889, 450],              // top centre of the mug on the side table
  lamp: [918, 441],             // table-lamp shade centre
  bulbs: Array.from({ length: 18 }, (_, i) => { const t = (i + 0.5) / 18; return [PW * (0.2 + 0.6 * t), PH * (0.235 + 0.042 * Math.sin(t * Math.PI))]; })
};
const TAU = Math.PI * 2;
const sprites = {};
function glow(rgb) {
  if (sprites[rgb]) return sprites[rgb];
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, `rgba(${rgb},1)`); rg.addColorStop(0.35, `rgba(${rgb},0.45)`); rg.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  return (sprites[rgb] = c);
}
/** smooth value-noise-ish sum of sines in [-1,1] (deterministic, no flashes) */
const wob = (t, a, b, c) => (Math.sin(t * a) * 0.5 + Math.sin(t * b + 1.3) * 0.3 + Math.sin(t * c + 2.1) * 0.2);

/**
 * @param ctx  2D context (screen space; plate transform already applied by the caller if any)
 * @param m    ArtPlates map for the porch plate: {x,y,dw,dh}
 * @param t    seconds (song clock)
 * @param o    { alpha, reduceMotion, vocals 0..1, pads 0..1 }
 */
export function drawPorchLife(ctx, m, t, o = {}) {
  if (!m || !(m.dw > 0)) return null;
  const a = Math.max(0, Math.min(1, o.alpha ?? 1)); if (a < 0.02) return null;
  const k = m.dw / PW;                       // screen px per plate px
  const S = (px, py) => [m.x + px * k, m.y + py * (m.dh / PH)];
  const calm = o.reduceMotion ? 0.35 : 1;
  const voc = Math.max(0, Math.min(1, o.vocals || 0)), pads = Math.max(0, Math.min(1, o.pads || 0));
  const G = PORCH_GEO;
  ctx.save();
  // ---- breeze (shared by curtains + lantern): slow base drift + rare soft gusts ----
  const gust = Math.max(0, Math.sin(t * 0.21 + 0.7)) ** 3 * 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * 0.47));
  const breeze = (0.45 + 0.55 * gust) * calm;

  // ---- festoon bulbs: slow breathing twinkle (painted bulbs stay; this adds ±8% warmth) ----
  ctx.globalCompositeOperation = 'screen';
  const bs = glow('255,196,110'), br = 26 * k;
  for (let i = 0; i < G.bulbs.length; i++) {
    const [bx, by] = S(G.bulbs[i][0], G.bulbs[i][1]);
    ctx.globalAlpha = a * (0.10 + 0.08 * (0.5 + 0.5 * Math.sin(t * (0.6 + (i % 5) * 0.07) + i * 1.7)) + 0.06 * voc);
    ctx.drawImage(bs, bx - br, by - br, br * 2, br * 2);
  }

  // ---- window: sheer curtains moving in the breeze ----
  {
    const [l, tp, r, b] = G.win, hem = b + 10, rod = G.rodY;
    const [sxL] = S(l, 0), [sxR] = S(r, 0), syRod = S(0, rod)[1], syHem = S(0, hem)[1];
    const ww = sxR - sxL;
    ctx.globalCompositeOperation = 'source-over';
    for (const side of [-1, 1]) {
      const outer = side < 0 ? sxL - 0.22 * ww : sxR + 0.22 * ww;   // gathered at the window edge
      const inner0 = side < 0 ? sxL + 0.24 * ww : sxR - 0.24 * ww;  // inner edge at the rod
      const ph = t * 0.55 + (side < 0 ? 0 : 1.9);
      const sway = (Math.sin(ph) * 0.6 + Math.sin(ph * 1.7 + 0.4) * 0.4) * breeze;
      const innerHem = inner0 + side * 0.03 * ww + (-side) * 0.16 * ww * (0.35 + 0.65 * Math.max(0, sway)) + 0.05 * ww * sway; // gusts lift the hem into the room
      const outerHem = outer + 0.04 * ww * sway;
      const midY = syRod + (syHem - syRod) * 0.55;
      const belly = (-side) * 0.06 * ww * sway;
      ctx.beginPath();
      ctx.moveTo(outer, syRod);
      ctx.lineTo(inner0, syRod);
      ctx.quadraticCurveTo(inner0 + belly, midY, innerHem, syHem + 3 * k * Math.sin(ph * 1.3));
      // wavy hem
      const n = 5;
      for (let i = 1; i <= n; i++) { const f = i / n; const hx = innerHem + (outerHem - innerHem) * f; ctx.lineTo(hx, syHem + 4 * k * Math.sin(ph * 1.1 + f * 5)); }
      ctx.quadraticCurveTo(outer + belly * 0.3, midY, outer, syRod);
      ctx.closePath();
      // warm rust fabric, backlit: a little of the window glow shows through
      ctx.globalAlpha = a * 0.78; ctx.fillStyle = 'rgb(150,70,38)'; ctx.fill();
      ctx.globalAlpha = a * 0.22; ctx.fillStyle = 'rgb(255,196,120)'; ctx.fill();
      // two soft folds following the sway
      ctx.globalAlpha = a * 0.28; ctx.strokeStyle = 'rgb(84,36,18)'; ctx.lineWidth = Math.max(1, 2.2 * k);
      for (const f of [0.33, 0.66]) {
        const x0 = outer + (inner0 - outer) * f, x1 = outerHem + (innerHem - outerHem) * f;
        ctx.beginPath(); ctx.moveTo(x0, syRod + 4 * k); ctx.quadraticCurveTo(x0 + belly * f, midY, x1, syHem - 2 * k); ctx.stroke();
      }
    }
  }

  // ---- hanging lantern: pendulum sway + warm flicker ----
  const [hx, hy] = S(G.hook[0], G.hook[1]);
  const th = (0.052 * Math.sin(t * TAU / 3.8) + 0.018 * Math.sin(t * TAU / 2.3 + 0.8) * breeze) * calm;
  const L = G.cord * k;
  const lx = hx + Math.sin(th) * L, ly = hy + Math.cos(th) * L;
  const flick = 0.91 + 0.06 * wob(t, 2.3, 5.1, 8.7) + 0.03 * wob(t, 11.3, 13.7, 17.9) * calm; // 0.82..1.0, never a flash
  const warm = Math.min(1, flick * (0.9 + 0.12 * voc));
  // warm light pool on the wall behind (drawn first, moves with the lantern)
  ctx.globalCompositeOperation = 'screen';
  const pr = 150 * k;
  ctx.globalAlpha = a * 0.30 * warm; ctx.drawImage(glow('255,170,90'), lx - pr, ly + 10 * k - pr, pr * 2, pr * 2);
  ctx.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.translate(hx, hy); ctx.rotate(-th);
  ctx.globalAlpha = a; ctx.strokeStyle = 'rgb(26,15,9)'; ctx.lineWidth = Math.max(1, 2.4 * k);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, L); ctx.stroke();
  // cap, frame, glass
  const bw = 26 * k, bh = 34 * k;
  ctx.fillStyle = 'rgb(34,20,12)';
  ctx.beginPath(); ctx.moveTo(-bw * 0.32, L); ctx.lineTo(bw * 0.32, L); ctx.lineTo(bw * 0.6, L + 7 * k); ctx.lineTo(-bw * 0.6, L + 7 * k); ctx.closePath(); ctx.fill();
  ctx.fillRect(-bw / 2, L + 7 * k, bw, bh);
  ctx.fillRect(-bw * 0.58, L + 7 * k + bh, bw * 1.16, 5 * k);
  const gl = ctx.createLinearGradient(0, L + 10 * k, 0, L + 7 * k + bh);
  gl.addColorStop(0, `rgba(255,${Math.round(214 + 20 * (warm - 0.9))},140,1)`); gl.addColorStop(1, 'rgba(240,150,70,1)');
  ctx.globalAlpha = a * (0.78 + 0.22 * warm); ctx.fillStyle = gl; ctx.fillRect(-bw / 2 + 4 * k, L + 11 * k, bw - 8 * k, bh - 8 * k);
  ctx.globalAlpha = a; ctx.fillStyle = 'rgb(34,20,12)'; ctx.fillRect(-1.2 * k, L + 11 * k, 2.4 * k, bh - 8 * k); // mullion
  ctx.restore();
  const cx = lx, cy = ly + (7 + 17) * k;
  ctx.globalCompositeOperation = 'screen';
  const gr = 70 * k;
  ctx.globalAlpha = a * 0.55 * warm; ctx.drawImage(glow('255,190,110'), cx - gr, cy - gr, gr * 2, gr * 2);

  // ---- table lamp: steady soft halo (no flicker; the lantern carries the life) ----
  const [lpx, lpy] = S(G.lamp[0], G.lamp[1]); const lr = 60 * k;
  ctx.globalAlpha = a * 0.22; ctx.drawImage(glow('255,200,130'), lpx - lr, lpy - lr, lr * 2, lr * 2);

  // ---- steam from the mug: three thin wisps curling up and thinning out ----
  const [mx, my] = S(G.mug[0], G.mug[1]);
  ctx.lineCap = 'round'; ctx.strokeStyle = 'rgb(255,238,218)';
  const len = 64 * k * (0.9 + 0.2 * pads);
  for (let i = 0; i < 3; i++) {
    const ph2 = t * (0.8 + i * 0.13) + i * 2.1;
    const x0 = mx + (i - 1) * 4 * k;
    const seg = 8;
    for (let s = 0; s < seg; s++) {
      const f0 = s / seg, f1 = (s + 1) / seg;
      // rising phase: each wisp slowly "travels" upward (loop 3.2s) so it reads as steam, not a wiggling line
      const rise = ((t * 0.31 + i * 0.33) % 1);
      const fade = Math.sin(Math.PI * Math.min(1, Math.max(0, f0 * 0.8 + rise * 0.2)));
      const px0 = x0 + Math.sin(ph2 + f0 * 5.2) * 5 * k * (0.25 + f0) * calm, py0 = my - f0 * len;
      const px1 = x0 + Math.sin(ph2 + f1 * 5.2) * 5 * k * (0.25 + f1) * calm, py1 = my - f1 * len;
      ctx.globalAlpha = a * 0.34 * (1 - f0) * (0.55 + 0.45 * fade) * (0.75 + 0.25 * Math.sin(t * 0.9 + i));
      ctx.lineWidth = Math.max(0.8, (1.4 + f0 * 3.2) * k);
      ctx.beginPath(); ctx.moveTo(px0, py0); ctx.lineTo(px1, py1); ctx.stroke();
    }
  }
  ctx.restore();
  const out = { lantern: [cx, cy], window: S((G.win[0] + G.win[2]) / 2, (G.win[1] + G.win[3]) / 2), mug: [mx, my], lamp: [lpx, lpy], theta: +th.toFixed(3), flick: +flick.toFixed(3), t };
  globalThis.__LS_PORCH__ = out;
  return out;
}

/** beta1: the armchair's two arms drawn over the seated dreamer, so they read as sitting IN the chair (not in front of it). */
export function drawPorchChairFront(ctx, m, alpha = 1) {
  if (!m || !(m.dw > 0) || alpha < 0.02) return;
  const kx = m.dw / PW, ky = m.dh / PH;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  for (const [l, t, r, b] of PORCH_GEO.chairArms) {
    const x = m.x + l * kx, y = m.y + t * ky, w = (r - l) * kx, h = (b - t) * ky, rr = Math.min(w, h) * 0.42;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgb(124,78,52)'; // ≈ the painted arm (92,36,22) after the Cozy grade (the cast layer draws after the grade)
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, rr); else ctx.rect(x, y, w, h);
    ctx.fill();
    // rolled top catches the warm lamp light; soft inner shadow toward the sitter
    ctx.globalAlpha = alpha * 0.6; ctx.fillStyle = 'rgb(168,118,82)';
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x + w * 0.12, y + h * 0.03, w * 0.76, h * 0.12, rr * 0.6); else ctx.rect(x + w * 0.12, y + h * 0.03, w * 0.76, h * 0.12); ctx.fill();
  }
  ctx.restore();
}
