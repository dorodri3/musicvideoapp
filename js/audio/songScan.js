import { resolveExplicitGenre } from './genreFamily.js?v=beta5c';

/**
 * Full-song PRE-SCAN (Audio Pulse, mood3).
 * Runs once at Generate on the decoded file so Scene can lock a style at 0s
 * instead of guessing from a quiet intro. Contract: ./ROLES.md § "Song pre-scan".
 *
 * Same code path in browser and node harness: analyzePCM(channels, sampleRate).
 * Coarse: mono 22.05 kHz → 1024-pt FFT, hop 512 (~23 ms).
 * beta5: browsers decode at 22.05 kHz (OfflineAudioContext) and analyse the WHOLE song in a Web Worker
 * (scanSong). Only if the projected analysis exceeds budgetMs (worker 24 s / main thread 9 s) does it analyse
 * 12 evenly spread 5 s slices → scan.mode = 'sampled' (sections then come from a coarse whole-song RMS pass).
 * World evidence (heavy / power / ember / soft) is gain-invariant: see ROLES.md § beta5.
 */

export const SONGSCAN_VERSION = 'songscan-beta5c-1';

const TARGET_SR = 22050;
const WIN = 1024;
const HOP = 512;
const CHUNK_FRAMES = 192;
/** beta5 phone path: the full song is the default everywhere. Sampled only if the projected analysis exceeds these. */
export const MAIN_BUDGET_MS = 9000;     // main-thread fallback (chunked, yields every ~192 frames)
export const WORKER_BUDGET_MS = 24000;  // Web Worker (UI thread untouched; progress shown)
export const SAMPLED_SLICES = 12;       // fallback: 12 evenly spread 5 s slices (60 s)

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

/** Minimum p90−p10 span so a flat/mastered song doesn't explode relative loudness. */
export const LOUDNESS_MIN_SPAN = 0.025; // beta5: ≈1.75 dB on the −70..0 dB songLoudness scale (was 0.06 ≈ 1.3 dB on the old 22 dB scale)

/** beta5 sound-only world lines (calibrated scale; see ROLES.md § beta5 routing). */
export const EMBER_ON = 0.5;      // scan.ember >= this: Heavy (ember_wasteland), always, whatever tags/lyrics say
export const EMBER_CLOSE = 0.4;   // [0.4, 0.5): too close to call on sound; only an explicit metal TAG may break the tie (beta5c: lyrics no longer do)
const HEAVY_RAW_LINE = 0.40; // beta5c (was 0.37 with the beta5 heavyRaw mix)
const POWER_GM_LINE = 0.66; // beta5c (was 0.45, slope 1 -> 2)

/**
 * RMS loudness 0..1 (dB-mapped: −30 dBFS → 0, −8 dBFS → 1).
 * Canonical scale for energyP10/P50/P90, section.loudness, and live sectionLoudness.
 * (energyMean / energyPeak also blend in spectral flux; do not mix those with p10..p90.)
 */
export function perceivedLoudness(rms) {
  const db = 20 * Math.log10(Math.max(0, rms) + 1e-6);
  return clamp01((db + 30) / 22);
}

/**
 * beta5 SONG-LOUDNESS scale 0..1 = linear dBFS over −70..0 (no −30 dB floor any more: a quiet piano or a file
 * turned down 14 dB used to clamp to 0 and read flat). Canonical scale for energyP10/P50/P90, sections[].loudness
 * and live sectionLoudness. Only ratios to the song's own p10..p90 are meaningful, so the result is gain-invariant.
 */
export function songLoudness(rms) {
  const db = 20 * Math.log10(Math.max(0, rms) + 1e-6);
  return clamp01((db + 70) / 70);
}

/** Perceived 1s energy used by energyMean (loudness + spectral activity). */
export function perceivedEnergy(rms, fluxNorm = 0) {
  const fluxTerm = clamp01(((fluxNorm || 0) - 0.1) / 0.2);
  return clamp01(perceivedLoudness(rms) * 0.6 + fluxTerm * 0.4);
}

/** Map an energy value through a song's p10..p90 → 0..1, clamped. */
export function relativeLoudness(energy, p10, p90, minSpan = LOUDNESS_MIN_SPAN) {
  const lo = Number(p10) || 0;
  const hi = Number(p90) || 0;
  const span = Math.max(minSpan, hi - lo);
  return clamp01(((Number(energy) || 0) - lo) / span);
}

/** beta5b: soft-knee cap. Values <= 0.5 are unchanged (so cozy quiet/mid builds stay intact).
 * Values above 0.5 are compressed so the peak lands at `ceil` (0.62 for clearly soft songs),
 * which stays under Scene's loud line (0.75). A straight multiply was flattening the whole curve ~38%. */
export function applyLoudnessCeiling(L, ceil = 1) {
  const v = clamp01(+L || 0);
  const c = clamp01(Number.isFinite(+ceil) ? +ceil : 1);
  if (c >= 1) return v;
  return v <= 0.5 ? v : 0.5 + (v - 0.5) * (c - 0.5) / 0.5;
}

const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
// Yield to the event loop between chunks (MessageChannel: no 4 ms timer clamp)
const yieldTick = (() => {
  if (typeof MessageChannel === 'function' && typeof window !== 'undefined') {
    const ch = new MessageChannel();
    const q = [];
    ch.port1.onmessage = () => { const r = q.shift(); if (r) r(); };
    return () => new Promise((r) => { q.push(r); ch.port2.postMessage(0); });
  }
  return () => new Promise((r) => setTimeout(r, 0));
})();

/* ---------- FFT (radix-2, in place) ---------- */
function makeFFT(n) {
  const levels = Math.log2(n) | 0;
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r |= ((i >>> b) & 1) << (levels - 1 - b);
    rev[i] = r;
  }
  const cos = new Float32Array(n / 2);
  const sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  return function fft(re, im) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cos[k] + im[l] * sin[k];
          const tim = -re[l] * sin[k] + im[l] * cos[k];
          re[l] = re[j] - tre; im[l] = im[j] - tim;
          re[j] += tre; im[j] += tim;
        }
      }
    }
  };
}

/** Mono downmix + box-filter decimation by an integer factor (chunked, yields). */
async function downmix(channels, sampleRate) {
  // beta5c: ALWAYS land on exactly TARGET_SR. beta5 decimated by round(sr/22050), so a 48 kHz decode (the app-ctx
  // fallback when the 22.05k OfflineAudioContext decode fails) was analysed at 24 kHz: every FFT bin shifted ~9% and
  // power read differently (Trap Beat power 0.05 -> 0.45 at 48k). Now: mono downmix at the source rate, then a
  // band-limited (windowed-sinc, cutoff 0.47*22050) fractional resample to exactly 22050 Hz (44.1k, 48k, 32k, 96k...).
  const len = channels[0].length;
  const nc = channels.length;
  const CH = 1 << 18;
  let mono;
  if (nc === 1) mono = channels[0];
  else {
    mono = new Float32Array(len);
    const g = 1 / nc;
    for (let i0 = 0; i0 < len; i0 += CH) {
      const i1 = Math.min(len, i0 + CH);
      for (let i = i0; i < i1; i++) { let s = 0; for (let c = 0; c < nc; c++) s += channels[c][i]; mono[i] = s * g; }
      if (i1 < len) await yieldTick();
    }
  }
  if (Math.abs(sampleRate - TARGET_SR) < 1) return { pcm: nc === 1 ? Float32Array.from(mono) : mono, sr: TARGET_SR };
  return { pcm: await resampleTo(mono, sampleRate, TARGET_SR), sr: TARGET_SR };
}

/** beta5c: polyphase windowed-sinc resampler (Blackman, 6 zero crossings each side at the output rate). Chunked. */
export async function resampleTo(x, src, dst) {
  const ratio = src / dst;              // input samples per output sample
  const fc = 0.47;                      // cutoff, cycles per OUTPUT sample (0.47*22050 = 10.4 kHz)
  const H = 6;                          // half-width in output samples
  const RES = 256;                      // table resolution per output sample
  const N = 2 * H * RES + 1;
  const tab = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const u = i / RES - H;
    const w = 0.42 + 0.5 * Math.cos(Math.PI * u / H) + 0.08 * Math.cos(2 * Math.PI * u / H);
    tab[i] = (u === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * u) / (Math.PI * u)) * w;
  }
  const scale = Math.max(1, ratio);     // stretch the kernel when downsampling
  const reach = H * scale;
  const invScale = 1 / scale, dk = RES * invScale;
  const n = x.length;
  const outLen = Math.max(0, Math.floor((n - 1) / ratio));
  const out = new Float32Array(outLen);
  const CH = 1 << 16;
  for (let o0 = 0; o0 < outLen; o0 += CH) {
    const o1 = Math.min(outLen, o0 + CH);
    for (let o = o0; o < o1; o++) {
      const t = o * ratio;
      const j0 = Math.max(0, Math.ceil(t - reach)), j1 = Math.min(n - 1, Math.floor(t + reach));
      let s = 0, ws = 0;
      let kf = ((j0 - t) * invScale + H) * RES + 0.5;
      for (let j = j0; j <= j1; j++, kf += dk) {
        const w = tab[kf | 0];
        s += x[j] * w; ws += w;
      }
      out[o] = ws ? s / ws : 0;
    }
    if (o1 < outLen) await yieldTick();
  }
  return out;
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const a = Array.from(arr).sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
}
const mean = (a, s = 0, e = a.length) => {
  let t = 0; for (let i = s; i < e; i++) t += a[i];
  return e > s ? t / (e - s) : 0;
};

/**
 * Analyze decoded PCM.
 * @param {Float32Array[]} channels
 * @param {number} sampleRate
 * @param {{ genre?: string, fantasy?: string, styles?: string[], onProgress?: (p:number)=>void,
 *   budgetMs?: number, forceWindow?: boolean, startedAt?: number }} [opts]
 */
export async function analyzePCM(channels, sampleRate, opts = {}) {
  const t0 = opts.startedAt ?? nowMs();
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
  const budgetMs = opts.budgetMs ?? MAIN_BUDGET_MS; // analysis-only projection (beta5)
  let scanProjectedMs = null;
  const { pcm, sr } = await downmix(channels, sampleRate);
  const duration = pcm.length / sr;
  if (!(duration >= 3)) {
    onProgress(1);
    return { version: SONGSCAN_VERSION, ok: false, reason: 'too-short', duration: +(duration || 0).toFixed(2), genreConf: 0, vibeConf: 0, energyP10: 0, energyP50: 0, energyP90: 0, sections: [] };
  }

  // Coarse RMS pass (1 s blocks) — whole-song sections in sampled fallback
  const blk = Math.floor(sr);
  const nBlk = Math.max(1, Math.floor(pcm.length / blk));
  const blockRms = new Float32Array(nBlk);
  for (let b = 0; b < nBlk; b++) {
    let s = 0;
    for (let i = b * blk, e = i + blk; i < e; i += 4) s += pcm[i] * pcm[i];
    blockRms[b] = Math.sqrt(s / (blk / 4));
  }
  onProgress(0.02);

  const totalFrames = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const fft = makeFFT(WIN);
  const hann = new Float32Array(WIN);
  for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  const re = new Float32Array(WIN);
  const im = new Float32Array(WIN);
  const nb = WIN / 2;
  const binHz = sr / WIN;
  const bin = (f) => Math.min(nb - 1, Math.max(1, Math.round(f / binHz)));
  const B = { sub: bin(30), low: bin(150), lowMid: bin(400), mid: bin(2000), hiMid: bin(5000), top: bin(Math.min(10500, sr / 2 - 50)) };
  const prevLog = new Float32Array(nb);

  // Frame plan: full song, or (fallback) ~30 s of evenly spread 5 s slices.
  // Measured: a single "loudest 30 s" window biases loudness/crest (Night Owl
  // read upbeat, Cullah aggressive) — spread slices keep the song's real shape.
  const sliceFrames = Math.floor((5 * sr) / HOP);
  const sampledPlan = () => {
    const out = [];
    const nS = SAMPLED_SLICES; // beta5: 12 x 5 s (was 6): sectional metal needs more of the song
    const lo = Math.floor(totalFrames * 0.05), hi = Math.floor(totalFrames * 0.95) - sliceFrames;
    for (let i = 0; i < nS; i++) {
      const st = Math.max(0, Math.round(lo + ((hi - lo) * i) / (nS - 1)));
      out.push([st, Math.min(totalFrames, st + sliceFrames)]);
    }
    return out;
  };
  let mode = opts.forceWindow ? 'sampled' : 'full';
  let plan = mode === 'full' ? [[0, totalFrames]] : sampledPlan();
  const flat = (pl) => {
    let len = 0; for (const [a0, b0] of pl) len += Math.max(0, b0 - a0);
    const idx = new Int32Array(len), start = new Uint8Array(len);
    let j = 0;
    for (const [a0, b0] of pl) for (let f0 = a0; f0 < b0; f0++, j++) { idx[j] = f0; start[j] = f0 === a0 ? 1 : 0; }
    return { idx, start, len };
  };
  let P = flat(plan);

  const F = {
    rms: new Float32Array(totalFrames), flux: new Float32Array(totalFrames), lowFlux: new Float32Array(totalFrames),
    centroid: new Float32Array(totalFrames), flat: new Float32Array(totalFrames), hiRatio: new Float32Array(totalFrames),
    lowRatio: new Float32Array(totalFrames),
    // beta4: band shares + sub-band flatness (guitar-wall signature)
    rA: new Float32Array(totalFrames), rB: new Float32Array(totalFrames), rC: new Float32Array(totalFrames), rD: new Float32Array(totalFrames),
    flatB: new Float32Array(totalFrames), flatC: new Float32Array(totalFrames)
  };
  const magA = new Float32Array(nb), magB = new Float32Array(nb);
  // beta5 gain-invariance: spectral flux is a log-magnitude difference and log1p() is linear near zero, so a file turned
  // down 10-14 dB read 'less active' (Clegg -10 dB -> calm -> electronic -> wrong world). Normalise the SPECTRAL path to the
  // song's own level (p90 of the coarse 1 s RMS -> -11 dBFS). RMS / loudness stay absolute (energy, loudDense, percentiles).
  const refDb = (() => { const a = Array.from(blockRms, (r) => 20 * Math.log10(r + 1e-6)).sort((x, y) => x - y); return a.length ? a[Math.floor(0.9 * (a.length - 1))] : -11; })();
  const specGain = Math.min(300, Math.max(1 / 30, Math.pow(10, (-11 - refDb) / 20)));
  const scale = specGain / (WIN / 4);
  let n = 0;
  const frameFeatures = (mags, ss, isStart) => {
    let flux = 0, lowFlux = 0, wsum = 0, msum = 0, lowE = 0, hiE = 0, totE = 0;
    let logSum = 0, linSum = 0, flatN = 0;
    let eA = 0, eB = 0, eC = 0, eD = 0, lgB = 0, lnB = 0, nB = 0, lgC = 0, lnC = 0, nC = 0;
    for (let k = 1; k < B.top; k++) {
      const m = mags[k];
      const lg = Math.log1p(1000 * m);
      const d = lg - prevLog[k];
      prevLog[k] = lg;
      if (d > 0) { flux += d; if (k < B.low) lowFlux += d; }
      const e = m * m;
      totE += e;
      if (k >= B.sub && k < B.low) lowE += e;
      if (k >= B.mid) hiE += e;
      wsum += k * m; msum += m;
      if (k >= B.low && k < B.lowMid) eA += e;
      else if (k >= B.lowMid && k < B.mid) { eB += e; lgB += Math.log(m + 1e-9); lnB += m; nB++; }
      else if (k >= B.mid && k < B.hiMid) { eC += e; lgC += Math.log(m + 1e-9); lnC += m; nC++; }
      else if (k >= B.hiMid) eD += e;
      if (k >= B.lowMid && k < B.hiMid) { logSum += Math.log(m + 1e-9); linSum += m; flatN++; }
    }
    F.rms[n] = Math.sqrt(ss / WIN);
    F.flux[n] = isStart ? (n > 0 ? F.flux[n - 1] : 0) : flux / B.top;
    F.lowFlux[n] = isStart ? (n > 0 ? F.lowFlux[n - 1] : 0) : lowFlux / Math.max(1, B.low);
    F.centroid[n] = msum > 1e-9 ? (wsum / msum) * binHz : 0;
    F.flat[n] = flatN && linSum > 1e-9 ? Math.exp(logSum / flatN) / (linSum / flatN) : 0;
    F.hiRatio[n] = totE > 1e-12 ? hiE / totE : 0;
    F.lowRatio[n] = totE > 1e-12 ? lowE / totE : 0;
    const tz = totE > 1e-12 ? 1 / totE : 0;
    F.rA[n] = eA * tz; F.rB[n] = eB * tz; F.rC[n] = eC * tz; F.rD[n] = eD * tz;
    F.flatB[n] = nB && lnB > 1e-9 ? Math.exp(lgB / nB) / (lnB / nB) : 0;
    F.flatC[n] = nC && lnC > 1e-9 ? Math.exp(lgC / nC) / (lnC / nC) : 0;
    n++;
  };

  const loopStart = nowMs();
  let j = 0;
  let checked = false;
  while (j < P.len) {
    const stop = Math.min(P.len, j + CHUNK_FRAMES);
    // Two real frames per complex FFT (A in re, B in im) — halves FFT cost
    while (j < stop) {
      const fa = P.idx[j];
      const hasB = j + 1 < stop;
      const fb = hasB ? P.idx[j + 1] : fa;
      const offA = fa * HOP, offB = fb * HOP;
      let ssA = 0, ssB = 0;
      for (let i = 0; i < WIN; i++) {
        const xa = pcm[offA + i], xb = pcm[offB + i];
        ssA += xa * xa; ssB += xb * xb;
        re[i] = xa * hann[i];
        im[i] = hasB ? xb * hann[i] : 0;
      }
      fft(re, im);
      for (let k = 1; k < B.top; k++) {
        const nk = WIN - k;
        const ar = (re[k] + re[nk]) * 0.5, ai = (im[k] - im[nk]) * 0.5;
        const br = (im[k] + im[nk]) * 0.5, bi = (re[nk] - re[k]) * 0.5;
        magA[k] = Math.sqrt(ar * ar + ai * ai) * scale;
        magB[k] = Math.sqrt(br * br + bi * bi) * scale;
      }
      frameFeatures(magA, ssA, P.start[j] === 1);
      if (hasB) frameFeatures(magB, ssB, P.start[j + 1] === 1);
      j += hasB ? 2 : 1;
    }
    // Budget check after the first chunks: project the ANALYSIS time; fall back to sampled only if it would blow budgetMs.
    // beta5: budget is analysis-only (decode is not ours to shorten) and much longer (phones should do the full song).
    if (!checked && mode === 'full' && n >= CHUNK_FRAMES * 2) {
      checked = true;
      const spent = nowMs() - loopStart;
      const projected = (spent / Math.max(1, n)) * (P.len - n);
      scanProjectedMs = Math.round(spent + projected);
      if (spent + projected * 1.15 > budgetMs && totalFrames > sliceFrames * SAMPLED_SLICES * 1.5) {
        mode = 'sampled';
        plan = sampledPlan();
        P = flat(plan);
        n = 0; j = 0; prevLog.fill(0);
      }
    }
    onProgress(0.05 + 0.88 * (j / Math.max(1, P.len)));
    if (!opts.noYield) await yieldTick();
  }

  const fps = sr / HOP;
  const scan = summarize(F, n, fps, { duration, mode, blockRms, opts });
  scan.elapsedMs = Math.round(nowMs() - t0);
  scan.analyzedSeconds = +(n / fps).toFixed(1);
  scan.decodeMs = opts.decodeMs != null ? Math.round(opts.decodeMs) : null;
  scan.analysisMs = Math.round(nowMs() - loopStart);
  scan.projectedFullMs = scanProjectedMs;
  scan.budgetMs = budgetMs;
  scan.sampleRate = sr;
  scan.specGainDb = Math.round(20 * Math.log10(specGain) * 10) / 10;
  onProgress(1);
  return scan;
}

/* ---------- summary ---------- */
function summarize(F, n, fps, ctx) {
  const { duration, mode, blockRms, opts } = ctx;
  const sl = (a) => a.subarray(0, n);
  const rms = sl(F.rms);

  // Energy 0..1 from dBFS (−42 dB → 0, −8 dB → 1), smoothed to 1 s
  const perSec = Math.max(1, Math.floor(fps));
  const nSec = Math.max(1, Math.floor(n / perSec));
  const secE = new Float32Array(nSec);
  const secFlux = new Float32Array(nSec);
  const secDb = new Float32Array(nSec);
  for (let s = 0; s < nSec; s++) {
    let ss = 0, fx = 0;
    for (let i = s * perSec; i < (s + 1) * perSec; i++) { ss += rms[i] * rms[i]; fx += F.flux[i]; }
    const r = Math.sqrt(ss / perSec);
    const db = 20 * Math.log10(r + 1e-6);
    secDb[s] = db;
    secFlux[s] = fx / perSec;
    // perceived energy: loudness + spectral activity
    secE[s] = clamp01(clamp01((db + 30) / 22) * 0.6 + clamp01((secFlux[s] - 0.1) / 0.2) * 0.4);
  }
  const dbMean = mean(Array.from(secDb).filter((d) => d > -38));
  let crestDb = 0;
  { let pk = 0, ss = 0; for (let i = 0; i < n; i++) { pk = Math.max(pk, rms[i]); ss += rms[i] * rms[i]; } crestDb = 20 * Math.log10((pk + 1e-6) / (Math.sqrt(ss / Math.max(1, n)) + 1e-6)); }
  const loudSecs = Array.from(secE).filter((e, i) => secDb[i] > -38);
  const energyPool = loudSecs.length ? loudSecs : Array.from(secE);
  const energyMean = mean(energyPool);
  const energyPeak = percentile(secE, 0.95);
  const energyLow = percentile(energyPool, 0.15);
  // mood3: relative-loudness percentiles over audible 1s RMS loudness (dB-mapped).
  // Not flux-blended: live sectionLoudness can only see RMS, and must share this scale.
  const secLoud = Float32Array.from(secDb, (d) => clamp01((d + 70) / 70)); // = songLoudness
  const secTop = percentile(secDb, 0.95);
  const loudPool = Array.from(secLoud).filter((_, i) => secDb[i] > secTop - 40); // audible relative to the song's own top (gain-invariant)
  const pPool = loudPool.length ? loudPool : Array.from(secLoud);
  let energyP10 = percentile(pPool, 0.10);
  let energyP50 = percentile(pPool, 0.50);
  let energyP90 = percentile(pPool, 0.90);
  if (energyP90 - energyP10 < LOUDNESS_MIN_SPAN) {
    const mid = energyP50;
    energyP10 = clamp01(mid - LOUDNESS_MIN_SPAN / 2);
    energyP90 = clamp01(mid + LOUDNESS_MIN_SPAN / 2);
  }
  const dynamics = clamp01((secTop - percentile(Array.from(secDb).filter((d) => d > secTop - 30), 0.15)) / 12); // 0 = flat/compressed, 1 = wide (beta5: relative gate)

  // Weighted (loud-frame) averages of timbre
  const gate = percentile(rms, 0.3);
  let wN = 0, flatM = 0, hiM = 0, cenM = 0, lowM = 0, fluxM = 0;
  for (let i = 0; i < n; i++) {
    if (rms[i] < gate) continue;
    wN++; flatM += F.flat[i]; hiM += F.hiRatio[i]; cenM += F.centroid[i]; lowM += F.lowRatio[i]; fluxM += F.flux[i];
  }
  wN = Math.max(1, wN);
  flatM /= wN; hiM /= wN; cenM /= wN; lowM /= wN; fluxM /= wN;

  // Tempo + pulse clarity: autocorrelation of onset envelope (flux, mean-removed, half-wave)
  const tempoInfo = (env) => {
    const L = env.length;
    const m = mean(env);
    const x = new Float32Array(L);
    for (let i = 0; i < L; i++) x[i] = Math.max(0, env[i] - m);
    let e0 = 0; for (let i = 0; i < L; i++) e0 += x[i] * x[i];
    const minLag = Math.max(2, Math.floor((60 / 200) * fps));
    const maxLag = Math.ceil((60 / 55) * fps);
    const acf = new Float32Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let s = 0;
      for (let i = lag; i < L; i++) s += x[i] * x[i - lag];
      acf[lag] = e0 > 0 ? s / e0 : 0;
    }
    let best = minLag, bestScore = -1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const bpm = (60 * fps) / lag;
      const w = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2); // gentle prior
      // reward lags whose double also correlates (metrical support)
      const dbl = 2 * lag <= maxLag + 1 ? acf[2 * lag] || 0 : acf[lag];
      const sc = (acf[lag] + 0.5 * dbl) * w;
      if (sc > bestScore) { bestScore = sc; best = lag; }
    }
    // parabolic refine
    const a = acf[best - 1] || 0, b = acf[best], c = acf[best + 1] || 0;
    const den = a - 2 * b + c;
    const shift = den !== 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
    let bpm = (60 * fps) / (best + shift);
    // Local contrast: periodic peak vs neighborhood valley
    let valley = Infinity;
    for (let lag = Math.max(minLag - 1, Math.round(best * 0.6)); lag <= Math.round(best * 0.8); lag++) valley = Math.min(valley, acf[lag] || 0);
    if (!Number.isFinite(valley)) valley = 0;
    return { bpm, clarity: clamp01(b), contrast: clamp01(b - valley) };
  };
  const tFull = tempoInfo(sl(F.flux));
  const tLow = tempoInfo(sl(F.lowFlux));
  let tempo = tFull.bpm;
  if (tempo < 70) tempo *= 2;
  if (tempo > 180) tempo /= 2;

  // Onset density: peaks per second above adaptive threshold
  let peaks = 0;
  {
    const fx = sl(F.flux);
    const W = Math.round(fps * 0.5);
    for (let i = 1; i < n - 1; i++) {
      if (fx[i] <= fx[i - 1] || fx[i] < fx[i + 1]) continue;
      const lo = Math.max(0, i - W), hi = Math.min(n, i + W);
      const loc = mean(fx, lo, hi);
      if (fx[i] > loc * 1.4 && fx[i] > fluxM * 0.6) peaks++;
    }
  }
  const onsetRate = peaks / Math.max(1, n / fps);

  const r3 = (v) => Math.round(v * 1000) / 1000;
  // beta4: loud-frame band descriptors + WINDOWED heaviness (a song is heavy if its loud passages are, not only its average)
  const ext = (() => {
    const sel = []; for (let i = 0; i < n; i++) if (rms[i] >= gate) sel.push(i);
    const pick = (a) => Float32Array.from(sel, (i) => a[i]);
    const pc = (a, p) => percentile(a, p);
    const hi = pick(F.hiRatio), lo = pick(F.lowRatio), fB = pick(F.flatB), fC = pick(F.flatC);
    // kick density: low-band flux peaks per second (relative to local mean: gain-invariant)
    const lf = sl(F.lowFlux); let kp = 0;
    { const W = Math.round(fps * 0.4); let fm = 0; for (let i = 0; i < n; i++) fm += lf[i]; fm /= Math.max(1, n);
      for (let i = 1; i < n - 1; i++) { if (lf[i] <= lf[i - 1] || lf[i] < lf[i + 1]) continue; let a = 0, c = 0; for (let q = Math.max(0, i - W); q < Math.min(n, i + W); q++) { a += lf[q]; c++; } if (lf[i] > 1.5 * a / c && lf[i] > fm * 0.8) kp++; } }
    // 4 s windows -> per-window heaviness (same axes as the song-level score, on that window's own frames)
    const WS = Math.max(8, Math.round(fps * 4)); const wr = [], wh = [], wd = []; let dbgW = null;
    for (let a = 0; a + WS <= n; a += WS) {
      let fl = 0, ce = 0, hh = 0, rm = 0, fbw = 0;
      for (let i = a; i < a + WS; i++) { fl += F.flat[i]; ce += F.centroid[i]; hh += F.hiRatio[i]; rm += rms[i]; fbw += F.flatB[i]; }
      fl /= WS; ce /= WS; hh /= WS; rm /= WS; fbw /= WS;
      wr.push(rm);
      // beta5 window DISTORTION (gain-invariant shape only): broadband flatness + low-mid (400-2k) flatness
      // (guitar wall / fuzz fills the gaps between harmonics) + brightness + hi-band share, on this window's own frames.
      wd.push(clamp01((fl - 0.5) / 0.2) * 0.35 + clamp01((fbw - 0.45) / 0.2) * 0.35 + clamp01((ce - 1300) / 1200) * 0.15 + clamp01((hh - 0.03) / 0.1) * 0.15);
      if (opts.debugWindows) { let fb = 0, lw = 0; for (let i = a; i < a + WS; i++) { fb += F.flatB[i]; lw += F.lowRatio[i]; } (dbgW || (dbgW = [])).push([r3(fl), r3(fb / WS), Math.round(ce), r3(hh), r3(20 * Math.log10(rm + 1e-6)), r3(lw / WS)]); }
      wh.push(clamp01((fl - 0.5) / 0.2) * 0.5 + clamp01((ce - 1000) / 1400) * 0.3 + clamp01((hh - 0.03) / 0.1) * 0.2);
    }
    const cutW = wr.length ? percentile(Float32Array.from(wr), 0.3) : 0;
    const hs = wh.filter((_, i) => wr[i] >= cutW);
    const hw70 = hs.length ? percentile(Float32Array.from(hs), 0.7) : 0;
    const hwFrac = hs.length ? hs.filter((x) => x >= 0.55).length / hs.length : 0;
    // beta5: distortion over the song's LOUD windows (top 70% by RMS): median + share of clearly distorted windows.
    const ds = Float32Array.from(wd.filter((_, i) => wr[i] >= cutW));
    const wd50 = ds.length ? percentile(ds, 0.5) : 0, wd75 = ds.length ? percentile(ds, 0.75) : 0;
    const wdFrac = ds.length ? Array.from(ds).filter((x) => x >= 0.5).length / ds.length : 0;
    // inter-quartile mean: a median jumps across the gap when loud windows are bimodal (Hitman 0.40 <-> 0.48 between levels)
    let wdIq = 0;
    if (ds.length) { const so = Array.from(ds).sort((x, y) => x - y); const a0 = Math.floor(0.25 * (so.length - 1)), b0 = Math.floor(0.75 * (so.length - 1)); wdIq = mean(so, a0, b0 + 1); }
    return { flatBp10: r3(pc(fB, 0.1)), flatCp10: r3(pc(fC, 0.1)), hiP50: r3(pc(hi, 0.5)), loP50: r3(pc(lo, 0.5)), kick: r3(kp / Math.max(1, n / fps)), hw70: r3(hw70), hwFrac: r3(hwFrac), wd50: r3(wd50), wdIq: r3(wdIq), wd75: r3(wd75), wdFrac: r3(wdFrac), nWin: hs.length, win: dbgW || undefined };
  })();
  // ---- Derived axes (calibrated on light-show-qa/internet set; see ROLES.md) ----
  const loudN = clamp01((dbMean + 16) / 6);          // −16 dBFS → 0, −10 → 1
  const fluxN = clamp01((fluxM - 0.15) / 0.13);
  const brightness = clamp01((cenM - 1000) / 1400);
  const noisiness = clamp01((flatM - 0.38) / 0.3);   // dense/distorted mids
  const compress = clamp01((8.5 - crestDb) / 3.5);   // brickwalled = low crest
  let aggression = clamp01(noisiness * 0.35 + brightness * 0.2 + loudN * 0.15 + compress * 0.15 + fluxN * 0.15);

  const pulse = clamp01(tFull.contrast / 0.5);
  const pulseLow = clamp01(tLow.contrast / 0.35);
  const tempoFit = Math.exp(-0.5 * ((tempo - 112) / 30) ** 2);
  const danceability = clamp01(
    pulseLow * 0.4 + pulse * 0.25 + clamp01((onsetRate - 2) / 3) * 0.2 + tempoFit * 0.15
  );
  // beta5: no absolute-loudness term (a quiet master is not calmer music); timbre + activity + crest only
  const calm = clamp01(
    (1 - brightness) * 0.35 + (1 - fluxN) * 0.35 + clamp01((crestDb - 6) / 3) * 0.3
  );
  // Orchestral-martial bed (Clash Defiant class): heavy low end, dense mids, no regular kick grid
  // beta4: loudness term is crest-based (gain-invariant) instead of absolute dBFS: Clash must stay Heavy when the file is turned down.
  const martialScore = clamp01((lowM - 0.5) / 0.25) * clamp01((flatM - 0.45) / 0.15) * clamp01((9 - crestDb) / 3);
  // beta4 hardAction: dark percussive action score (Clash class, Volatile Reaction): compressed, kick-dense, low-centred, low-end heavy
  const hardAction = crestDb <= 6.9 && ext.kick >= 8 && cenM <= 1400 && lowM >= 0.55;
  const orchestralMartial = (martialScore > 0.35 && tLow.contrast < 0.2) || hardAction;
  if (orchestralMartial) aggression = Math.max(aggression, clamp01(0.58 + Math.max(martialScore, 0.3) * 0.25));

  // Sections: full mode → analyzed 1 s energy; sampled mode → coarse RMS pass over the whole song
  let sections;
  let ce, audible, ceL;
  if (mode === 'full') {
    sections = buildSections(secE, energyMean, energyPeak, mode);
  } else {
    // Coarse whole-song 1s RMS — already on the perceivedLoudness scale; also becomes energyP*.
    ce = Float32Array.from(blockRms, (r) => perceivedLoudness(r));
    audible = Array.from(ce).filter((e) => e > 0.05);
    ceL = Float32Array.from(blockRms, (r) => songLoudness(r));
    const cTop = percentile(ceL, 0.95);
    const cAud = Array.from(ceL).filter((e) => e > cTop - 40 / 70);
    const cPool = cAud.length ? cAud : Array.from(ceL);
    energyP10 = percentile(cPool, 0.10);
    energyP50 = percentile(cPool, 0.50);
    energyP90 = percentile(cPool, 0.90);
    if (energyP90 - energyP10 < LOUDNESS_MIN_SPAN) {
      const mid = energyP50;
      energyP10 = clamp01(mid - LOUDNESS_MIN_SPAN / 2);
      energyP90 = clamp01(mid + LOUDNESS_MIN_SPAN / 2);
    }
    sections = buildSections(ce, audible.length ? mean(audible) : mean(ce), percentile(ce, 0.95), mode);
  }
  for (const sec of sections) {
    const lo = Math.max(0, Math.round(sec.start));
    const hi = Math.max(lo + 1, Math.round(sec.end));
    const e = (mode === 'full')
      ? mean(secLoud, Math.min(lo, secLoud.length - 1), Math.min(hi, secLoud.length))
      : mean(ceL, Math.min(lo, ceL.length - 1), Math.min(hi, ceL.length));
    sec.loudness = Math.round(relativeLoudness(e, energyP10, energyP90) * 1000) / 1000;
  }
  const firstStrong = sections.find((s) => s.strong);

  // beta3 (Darrell 3:20 PM Dec 2: "metal song ... showed cozy"): GAIN-INVARIANT heavy/soft evidence.
  // calm/aggression above lean on absolute dBFS, so a quieter-mastered or dynamic metal file read as
  // calm/warm and fell through to Cozy. These axes use only timbre/shape (flatness, centroid, hi-band
  // share, crest, onset rate) so turning a file down never changes them. Loudness may BLOCK cozy, never force it.
  const gateHi = percentile(rms, 0.75);
  let pN = 0, flatP = 0, cenP = 0;
  for (let i = 0; i < n; i++) { if (rms[i] < gateHi) continue; pN++; flatP += F.flat[i]; cenP += F.centroid[i]; }
  pN = Math.max(1, pN); flatP /= pN; cenP /= pN;
  const evDist = clamp01((Math.max(flatM, flatP * 0.97) - 0.5) / 0.2);     // distortion / dense high-mids
  const evBright = clamp01((Math.max(cenM, cenP * 0.95) - 1000) / 1400);   // bright, saturated top end
  const evComp = clamp01((8 - crestDb) / 3.5);                            // wall-of-sound (low crest)
  const evHi = clamp01((hiM - 0.03) / 0.1);                               // hi-band density (cymbals, fuzz)
  const evOnset = clamp01((onsetRate - 2.5) / 3);                         // busy attacks
  const heavyAvg = clamp01(evDist * 0.4 + evBright * 0.2 + evComp * 0.15 + evHi * 0.15 + evOnset * 0.1);
  // ---- beta5 SOUND-ONLY world evidence (Darrell Dec 2: "the app needs to scan the audio itself") ----
  // Every input is a ratio/shape of the song's own signal (flatness, band shares, centroid, crest, dB spans
  // relative to the song's own p95), so turning a file down never changes it. See ROLES.md § beta5 routing.
  // (a) DISTORTION: inter-quartile mean distortion of the loud windows + low-mid distortion floor + broadband flatness + hi-band share.
  const dWin = clamp01((ext.wdIq - 0.3) / 0.5);
  const dFloor = clamp01((ext.flatBp10 - 0.38) / 0.25);
  const dFlat = clamp01((Math.max(flatM, flatP * 0.97) - 0.48) / 0.22);
  // beta5c (Darrell Dec 2 "soft songs get evil ember too"): heavy must be DISTORTION evidence, not brightness/synths/limiting.
  //   - hi-band share (evHi) no longer adds: cymbal/synth sheen on a bright pop/indie mix (Silence Is Sexy 'Holiday' dHi=1) is not distortion;
  //     a saturated hi band WITHOUT broadband flatness is penalised instead.
  //   - the low-mid distortion floor (dFloor) carries more weight (it is what separates guitar walls from bright mixes).
  //   - a clean pop kick GRID (strong, clear low-band pulse) with a weak distortion floor = EDM/trance supersaws, not metal (quiz050 'Dance Quest').
  //   - very WIDE in-song dynamics (> 11 dB span p15..p95) = cold wave / post-rock builds, not a sustained guitar wall (Tigerberry 'Get Out' 18.8 dB).
  //   - broadband low-mid floor below metal's minimum (flatBp10 < ~0.44; metal >= 0.489) = not distorted.
  const bDb = Array.from(blockRms, (r) => 20 * Math.log10(r + 1e-6));
  const bTop = percentile(bDb, 0.95);
  const bAud = bDb.filter((d) => d > bTop - 30);
  const spanDb = bTop - percentile(bAud.length ? bAud : bDb, 0.15);
  const gridPop = clamp01((tLow.contrast - 0.3) / 0.15) * clamp01((tLow.clarity - 0.4) / 0.15);
  let heavyRaw = dWin * 0.35 + dFloor * 0.5 + dFlat * 0.15;
  heavyRaw *= 1 - 0.35 * clamp01((evHi - 0.8) / 0.2) * (1 - clamp01(dFlat / 0.3));
  heavyRaw *= 1 - gridPop * (1 - clamp01((dFloor - 0.2) / 0.5));
  heavyRaw *= 1 - 0.8 * clamp01((spanDb - 11) / 5);
  heavyRaw *= clamp01((ext.flatBp10 - 0.44) / 0.04);
  // (b) POWER: orchestral-martial / dark action (Clash Defiant, Volatile Reaction): heavy low end, dense low-band hits,
  // SUSTAINED loudness over the WHOLE song (coarse 1 s pass, both modes), compressed, no pop kick grid, dark.
  const pLowW = clamp01((lowM - 0.45) / 0.25);
  const pKick = clamp01((ext.kick - 6.5) / 2);
  const pSus = clamp01((9 - spanDb) / 5);
  const pCrest = clamp01((8.2 - crestDb) / 2.5);
  const pDark = clamp01((1700 - cenM) / 500);
  const pGrid = clamp01((0.5 - clamp01(tLow.contrast / 0.35)) / 0.25);
  const powerGm = Math.pow(pLowW * pSus * pCrest * pGrid, 0.25) * (0.6 + 0.4 * pKick) * (0.6 + 0.4 * pDark);
  // beta5c: power ALONE may only give ember when the song is truly orchestral-martial (Clash/Volatile powerGm 0.83-0.86,
  // pGrid ~1). Limited pop/trap masters reach 0.45-0.54 (pCrest = pSus = 1), so the line moves 0.45 -> 0.66 with a steeper
  // slope, and any audible kick grid (pGrid < 0.8) fades it out.
  // beta4: whole-song averages dilute songs whose guitars come in sections (JT Bruce prog metal: quiet intro + heavy body).
  // If most loud windows are guitar-wall heavy (and the master is not a very dynamic acoustic/jazz one), take the window read.
  // (beta4 note) sampled mode sees 5 s slices and reads sectional metal lower (JT Bruce hw70 .55-.64); every control
  // stays <= .29 there, so the sampled threshold is lower. Full mode keeps .62 (Cullah/Morning Blue reach .50).
  // beta4 window rule kept only as a diagnostic (its hwFrac >= 0.5 gate was a cliff: JT Bruce sampled flipped 0.61 <-> 0.32).
  const hwThr = mode === 'full' ? 0.62 : 0.5; // diagnostic only
  const heavyWinOn = ext.nWin >= 4 && ext.hw70 >= hwThr && ext.hwFrac >= 0.5 && crestDb <= 9.5;
  const heavyWin = heavyWinOn ? clamp01(0.58 + (ext.hw70 - hwThr) * 0.6) : 0;
  const heavyLegacy = Math.max(heavyAvg, heavyWin);
  // beta5 calibrated scores: 0.5 = the decision line, continuous (no gates), same scale in full + sampled mode.
  // Calibration (light-show-qa/beta5, 117 files x full/sampled): distorted metal raw >= 0.46, pop/funk/cozy controls <= 0.28.
  const heavy = clamp01(0.5 + (heavyRaw - HEAVY_RAW_LINE) * 2.5);
  const power = clamp01(0.5 + (powerGm * clamp01((pGrid - 0.6) / 0.2) - POWER_GM_LINE) * 2.0);
  const ember = Math.max(heavy, power);
  const soft = clamp01((1 - clamp01((flatM - 0.38) / 0.2)) * 0.3 + (1 - brightness) * 0.25 + clamp01((crestDb - 6.5) / 3) * 0.25 + (1 - evHi) * 0.2); // beta5: 12 slices keep crest honest (Carefree 10.62 full / 10.48 sampled), so the real crest is used in both modes
  // beta5 must-fix #5 / beta5b: clearly soft, non-heavy songs get a ceiling so peaks stay under Scene's
  // loud line (0.75) — Gymnopedie never goes loud, chaos stays on the quiet formula (<= ~0.09).
  // beta5 multiplied the WHOLE curve by the ceiling (~0.62), which flattened quiet/mid values ~38% and
  // made cozy builds / warm-brighten unreachable (intensity uses rel/0.66). beta5b uses a soft knee:
  // L <= 0.5 is unchanged; above 0.5 is compressed so L=1 lands at the ceiling. Heavy/close songs keep 1.
  const loudnessCeiling = ember < EMBER_CLOSE ? +(1 - 0.38 * clamp01((soft - 0.6) / 0.3)).toFixed(3) : 1;
  if (loudnessCeiling < 1) for (const sec of sections) sec.loudness = Math.round(applyLoudnessCeiling(sec.loudness, loudnessCeiling) * 1000) / 1000;
  const loudDense = dbMean > -12.5 && crestDb < 6.5;                      // brickwalled + loud: never Cozy
  const genreText = [opts.genre, opts.fantasy, ...(opts.styles || [])].filter(Boolean).join(' ');
  const metalTag = /metal|thrash|grind|djent|screamo|sludge|deathcore|hardcore|black.?metal|doom|hard.?rock|industrial/i.test(genreText);
  const emberBand = ember >= EMBER_ON ? 'heavy' : ember >= EMBER_CLOSE ? 'close' : 'clear';

  // Vibe (scan-level). Ladder mirrors live vibe.ladder names.
  const scores = {
    aggressive: aggression,
    upbeat: clamp01(danceability * (1 - Math.max(0, calm - 0.6)) * (1 - Math.max(0, aggression - 0.55))),
    peaceful: clamp01(calm * (1 - aggression * 0.5)),
    tense: clamp01(dynamics * 0.6 + (1 - pulse) * 0.4) * clamp01(1 - calm * 0.5)
  };
  let vibe = 'warm';
  // beta5: 'aggressive' only from the gain-invariant sound evidence (aggression above also reads absolute dBFS).
  if (emberBand === 'heavy' || (emberBand === 'close' && (aggression >= 0.6 || orchestralMartial))) vibe = 'aggressive';
  else if (calm >= 0.75 && soft >= 0.6) vibe = 'peaceful'; // beta3: 'calm' from a quiet master is not peaceful unless the timbre is soft too
  else if (danceability >= 0.6) vibe = 'upbeat';
  else if (scores.tense > 0.55) vibe = 'tense';
  const ladder = { aggressive: 'aggressive', upbeat: 'warm', warm: 'warm', peaceful: 'peaceful', tense: 'tense' }[vibe];
  const ordered = Object.values(scores).sort((x, y) => y - x);
  const vibeConf = clamp01(0.5 + (ordered[0] - ordered[1]) * 1.2 - (mode === 'full' ? 0 : 0.1));

  // Genre: explicit ID3/styles/fantasy wins; audio lean is a cross-check / fallback
  const explicit = resolveExplicitGenre({ genre: opts.genre || '', fantasy: opts.fantasy || '', styles: opts.styles || [] });
  let genreAudio = 'indie', gaConf = 0.38;
  if (aggression >= 0.6 && noisiness > 0.6) { genreAudio = noisiness > 0.95 && pulse < 0.3 ? 'noise' : 'rock'; gaConf = 0.5 + (aggression - 0.6) * 0.8; }
  else if (orchestralMartial || (dynamics > 0.6 && pulseLow < 0.3)) { genreAudio = 'soundtrack'; gaConf = 0.45; }
  else if (calm >= 0.75 && pulseLow >= 0.5) { genreAudio = 'electronic'; gaConf = 0.45; }
  else if (calm >= 0.75) { genreAudio = 'folk'; gaConf = 0.4; }
  else if (danceability >= 0.6 && tempo < 100) { genreAudio = 'hiphop'; gaConf = 0.42; }
  else if (danceability >= 0.6) { genreAudio = 'pop'; gaConf = 0.45; }
  gaConf = clamp01(gaConf);
  const genre = explicit.family || genreAudio;
  const genreSource = explicit.family ? explicit.source : 'scan';
  const genreConf = explicit.family ? (explicit.source === 'id3' ? 0.9 : 0.75) : gaConf;

  return {
    ext,
    version: SONGSCAN_VERSION,
    ok: true,
    mode,
    duration: +duration.toFixed(2),
    energyMean: r3(energyMean),
    energyPeak: r3(energyPeak),
    energyP10: r3(energyP10),
    energyP50: r3(energyP50),
    energyP90: r3(energyP90),
    dynamics: r3(dynamics),
    aggression: r3(aggression),
    danceability: r3(danceability),
    tempo: Math.round(tempo * 10) / 10,
    pulse: r3(pulse),
    pulseLow: r3(pulseLow),
    calm: r3(calm),
    orchestralMartial,
    martialScore: r3(martialScore),
    brightness: r3(brightness),
    noisiness: r3(noisiness),
    onsetRate: r3(onsetRate),
    heavy: r3(heavy),
    power: r3(power),
    ember: r3(ember),
    emberBand,
    soft: r3(soft),
    loudnessCeiling,
    heavyLegacy: r3(heavyLegacy),
    loudDense,
    metalTag,
    world: { heavyRaw: r3(heavyRaw), dWin: r3(dWin), dFloor: r3(dFloor), dFlat: r3(dFlat), dHi: r3(evHi), powerGm: r3(powerGm), spanDb: r3(spanDb), pLow: r3(pLowW), pKick: r3(pKick), pSus: r3(pSus), pCrest: r3(pCrest), pDark: r3(pDark), pGrid: r3(pGrid) },
    heavyWhy: { avg: r3(heavyAvg), win: r3(heavyWin), hw70: ext.hw70, hwFrac: ext.hwFrac, hardAction, dist: r3(evDist), bright: r3(evBright), comp: r3(evComp), hi: r3(evHi), onset: r3(evOnset), flatP: r3(flatP), cenP: Math.round(cenP) },
    genre,
    genreConf: r3(genreConf),
    genreSource,
    genreAudio,
    vibe,
    vibeConf: r3(vibeConf),
    vibeScores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, r3(v)])),
    ladder,
    firstStrongAt: firstStrong ? firstStrong.start : null,
    sections,
    raw: {
      dbMean: r3(dbMean), flat: r3(flatM), centroid: Math.round(cenM), hiRatio: r3(hiM), lowRatio: r3(lowM),
      flux: r3(fluxM), pulseFull: r3(tFull.contrast), clarityFull: r3(tFull.clarity),
      pulseLow: r3(tLow.contrast), clarityLow: r3(tLow.clarity), bpmLow: Math.round(tLow.bpm), crestDb: r3(crestDb)
    }
  };
}

function buildSections(secE, eMean, ePeak, mode) {
  const offsetSec = 0;
  const N = secE.length;
  if (N < 4) return [{ start: offsetSec, end: offsetSec + N, energy: +mean(secE).toFixed(3), loudness: 0.5, label: 'mid', strong: false }];
  // smooth 3 s
  const sm = new Float32Array(N);
  for (let i = 0; i < N; i++) sm[i] = mean(secE, Math.max(0, i - 1), Math.min(N, i + 2));
  const W = 6;
  const nov = new Float32Array(N);
  for (let i = W; i < N - W; i++) nov[i] = Math.abs(mean(sm, i, i + W) - mean(sm, i - W, i));
  const cuts = [0];
  const MIN = 8;
  const thr = Math.max(0.06, percentile(nov, 0.8));
  for (let i = W; i < N - W; i++) {
    if (nov[i] < thr || nov[i] < nov[i - 1] || nov[i] < nov[i + 1]) continue;
    if (i - cuts[cuts.length - 1] < MIN) {
      // keep the stronger boundary
      const last = cuts[cuts.length - 1];
      if (last > 0 && nov[i] > nov[last]) cuts[cuts.length - 1] = i;
      continue;
    }
    cuts.push(i);
  }
  if (N - cuts[cuts.length - 1] < MIN / 2 && cuts.length > 1) cuts.pop();
  cuts.push(N);
  const out = [];
  for (let c = 0; c < cuts.length - 1; c++) {
    const s = cuts[c], e = cuts[c + 1];
    const en = mean(secE, s, e);
    let label = 'mid';
    const strong = en >= Math.max(0.42, ePeak * (mode === 'full' ? 0.82 : 0.9));
    if (strong) label = 'peak';
    else if (en < eMean * 0.7) label = c === 0 ? 'intro' : (c === cuts.length - 2 ? 'outro' : 'quiet');
    out.push({ start: +(offsetSec + s).toFixed(1), end: +(offsetSec + e).toFixed(1), energy: +en.toFixed(3), label, strong });
  }
  return out;
}

/**
 * beta5 phone path. Decode at 22.05 kHz through an OfflineAudioContext (the browser resamples while decoding, so a
 * 5-min stereo file is ~53 MB of float instead of ~115 MB at 48 kHz, and every device analyses the same rate),
 * fall back to the app AudioContext if that throws. Downmix to mono on the main thread (chunked), then analyse the
 * WHOLE song in a module Web Worker (UI thread stays free; progress is reported). If Workers are unavailable or the
 * worker fails, analyse on the main thread (chunked, yields). Sampled fallback only when the projected analysis
 * exceeds the budget (worker 24 s, main 9 s).
 * @param {Blob|ArrayBuffer} src
 * @param {BaseAudioContext} ctx
 * @param {{ onProgress?: Function, worker?: boolean, budgetMs?: number, forceWindow?: boolean }} [opts]
 */
export async function scanSong(src, ctx, opts = {}) {
  const t0 = nowMs();
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};
  onProgress(0);
  // QA switches (URL): ?scanmode=sampled forces the sampled fallback, ?scanworker=0 forces the main-thread path
  try {
    const qp = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    if (qp && qp.get('scanmode') === 'sampled') opts = { ...opts, forceWindow: true };
    if (qp && qp.get('scanworker') === '0') opts = { ...opts, worker: false };
  } catch (_) { /* soft */ }
  const getAb = async () => (src instanceof ArrayBuffer ? src.slice(0) : await src.arrayBuffer());
  const decodeWith = (c, ab) => new Promise((resolve, reject) => {
    // callback form for older Safari/Samsung; promise form elsewhere
    const p = c.decodeAudioData(ab, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
  let buf = null, decodePath = null, decodeErr = null;
  const OAC = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext
    : (typeof webkitOfflineAudioContext !== 'undefined' ? webkitOfflineAudioContext : null); // eslint-disable-line no-undef
  if (OAC && opts.offlineDecode !== false) {
    try { buf = await decodeWith(new OAC(1, 1, TARGET_SR), await getAb()); decodePath = 'offline22k'; }
    catch (e) { decodeErr = String(e && e.message || e); buf = null; }
  }
  if (!buf) { buf = await decodeWith(ctx, await getAb()); decodePath = 'appctx'; }
  const decodeMs = nowMs() - t0;
  onProgress(0.04);
  const channels = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(buf.getChannelData(c));
  const srcRate = buf.sampleRate;
  // mono + decimate now, on the main thread (chunked), so only one small buffer crosses to the worker
  const { pcm, sr } = await downmix(channels, srcRate);
  channels.length = 0; buf = null; // let the decoded AudioBuffer go
  const meta = { decodeMs: Math.round(decodeMs), decodePath, decodeErr, decodedRate: srcRate };
  const plain = { genre: opts.genre || '', fantasy: opts.fantasy || '', styles: opts.styles || [], forceWindow: !!opts.forceWindow };
  let scan = null, workerErr = null;
  const useWorker = opts.worker !== false && typeof Worker !== 'undefined';
  if (useWorker) {
    try {
      scan = await runInWorker(pcm, sr, { ...plain, budgetMs: opts.budgetMs ?? WORKER_BUDGET_MS }, onProgress);
      scan.thread = 'worker';
    } catch (e) { workerErr = String(e && e.message || e); scan = null; }
  }
  if (!scan) {
    // worker could not run: pcm may have been transferred (detached) — re-copy is impossible, so re-decode only then
    let mono = pcm;
    if (!mono.length) { const b2 = await decodeWith(ctx, await getAb()); const ch = []; for (let c = 0; c < Math.min(2, b2.numberOfChannels); c++) ch.push(b2.getChannelData(c)); mono = (await downmix(ch, b2.sampleRate)).pcm; meta.redecode = 'appctx@' + b2.sampleRate; } // beta5c: provenance (beta5b re-decoded at 48k and analysed at 24 kHz here)
    scan = await analyzePCM([mono], sr, { ...plain, onProgress, budgetMs: opts.budgetMs ?? MAIN_BUDGET_MS });
    scan.thread = 'main';
  }
  Object.assign(scan, meta, { workerErr, totalMs: Math.round(nowMs() - t0) });
  onProgress(1);
  return scan;
}

function runInWorker(pcm, sr, opts, onProgress) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('./songScanWorker.js?v=beta5c', import.meta.url), { type: 'module' }); }
    catch (e) { reject(e); return; }
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(tm); try { w.terminate(); } catch (_) { /* */ } fn(v); };
    const tm = setTimeout(() => finish(reject, new Error('worker timeout')), 120000);
    w.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'progress') onProgress(0.04 + 0.95 * d.p);
      else if (d.type === 'done') finish(resolve, d.scan);
      else if (d.type === 'error') finish(reject, new Error(d.message));
    };
    w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); finish(reject, new Error('worker error: ' + (e && e.message))); };
    // module workers that fail to load fire onerror before any message; pcm is only transferred after 'ready'
    w.onmessageerror = () => finish(reject, new Error('worker messageerror'));
    const ready = (e) => {
      if (!e.data || e.data.type !== 'ready') return;
      w.removeEventListener('message', ready);
      w.postMessage({ pcm, sr, opts }, [pcm.buffer]);
    };
    w.addEventListener('message', ready);
  });
}
