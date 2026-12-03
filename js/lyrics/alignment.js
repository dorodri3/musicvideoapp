/**
 * Line + optional word timing; sync to vocal-ish activity when possible.
 * Highlight active word WITHIN intact phrase.
 * timingSource: 'lrc' | 'estimated' | 'none'
 *
 * Sticky holds last-good briefly between phrases / after last line,
 * but EXPIRES on section TYPE change and after max hold past phrase.end
 * so verse lines never glue into chorus.
 *
 * Lyrics Brain idgate: setPhrases drops gate-rejected text (never re-spread / shown);
 * noteVocal()/vocalVerdict() = rule 5 live vocal check → lyric-free scenic mode mid-play.
 */
import { isRejectedLyrics } from './parser.js?v=beta5c';

/** Rule 5 tuning: window after first timed line, min observed coverage, "almost no vocal". */
export const VOCAL_CHECK = {
  windowSec: 60,
  minCoverageSec: 40,
  voicedLevel: 0.25,
  maxVoicedFrac: 0.08,
  maxMean: 0.12,
  maxStepSec: 0.5
};

/**
 * Vocal presence 0..1 from whatever the frame exposes. Accepts a number, a VocalEstimate
 * result ({likelyVocal, intensity, activity}), and/or the analyzer frame (vibe.speechLike).
 */
export function vocalPresence(vocal, audio = null) {
  if (typeof vocal === 'number') return Math.max(0, Math.min(1, vocal));
  let p = 0;
  if (vocal && typeof vocal === 'object') {
    if (vocal.likelyVocal) p = Math.max(p, vocal.intensity || 0, vocal.activity || 0);
    if (typeof vocal.vocalPresence === 'number') p = Math.max(p, vocal.vocalPresence);
  }
  const sp = audio?.vibe?.speechLike ?? audio?.vibe?.spoken ?? 0;
  // speechLike also rises on beat-less ambient beds; only trust it when strong
  if (sp > 0.6) p = Math.max(p, sp);
  return Math.max(0, Math.min(1, p));
}

export class LyricsAlignment {
  constructor() {
    this.phrases = [];
    this.activeIndex = -1;
    this.activeWordIndex = -1;
    this.duration = 0;
    /** @type {'lrc'|'estimated'|'none'} */
    this.timingSource = 'none';
    /** @type {object|null} last non-null phrase fed downstream */
    this._lastGood = null;
    this._lastGoodIndex = -1;
    /** Section type when last-good was captured */
    this._stickySectionType = null;
    /** Label when last-good was captured (chorus vs chorus 2) */
    this._stickySectionLabel = null;
    /** Absolute time when sticky was captured (phrase.end reference) */
    this._stickyCapturedAtEnd = null;
    /** Last seen sectionChangeId from director/main */
    this._lastSectionChangeId = null;
  }

  /**
   * @param {Array} phrases from parser
   * @param {number} duration song duration seconds
   */
  setPhrases(phrases, duration = 0) {
    this.phrases = (phrases || []).map(p => ({ ...p }));
    this.duration = duration;
    // Lyrics Brain idgate: gate-rejected text (e.g. borrowed Night Owl sheet restored from a
    // profile) → lyric-free; never art5 re-spread it.
    this.gateDropped = null;
    if (this.phrases.length && isRejectedLyrics(this.phrases)) {
      this.phrases = [];
      this.gateDropped = 'rejected-text';
    }
    const hadLrc = this.phrases.some(p => p.start != null);
    this.timingRepaired = hadLrc ? this._repairCollapsedLrc() : false;
    this._ensureTiming();
    this._ensureWords();
    this.timingSource = !this.phrases.length
      ? 'none'
      : hadLrc
        ? 'lrc'
        : 'estimated';
    this.activeIndex = -1;
    this.activeWordIndex = -1;
    this.clearSticky();
    this._resetVocalCheck();
  }

  // ── Lyrics Brain idgate: rule 5 live vocal check ──────────────────────────
  _resetVocalCheck() {
    const first = this.phrases.length ? this.phrases[0].start : null;
    this._vox = { first, lastT: null, covered: 0, sum: 0, voiced: 0, frames: 0, verdict: first == null ? 'n/a' : 'pending' };
  }

  /**
   * Feed one frame of vocal evidence. Watches the first 60s after the first timed line;
   * if there is almost no vocal energy there, drops lyrics (lyric-free scenic mode).
   * @param {number} t playback time (s)
   * @param {number|object} vocal number 0..1 or VocalEstimate result
   * @param {object} [audio] analyzer frame (vibe.speechLike)
   * @returns {boolean} true exactly once, on the frame lyrics were dropped
   */
  noteVocal(t, vocal, audio = null) {
    const v = this._vox;
    if (!v || v.verdict !== 'pending' || !Number.isFinite(t)) return false;
    if (t < v.first) { v.lastT = t; return false; }
    const C = VOCAL_CHECK;
    const end = v.first + C.windowSec;
    if (t <= end) {
      const p = vocalPresence(vocal, audio);
      const dt = v.lastT == null ? 0 : t - v.lastT;
      if (dt > 0 && dt <= C.maxStepSec) v.covered += dt; // ignore seeks / stalls
      v.lastT = t;
      v.frames++;
      v.sum += p;
      if (p >= C.voicedLevel) v.voiced++;
      return false;
    }
    // window done → verdict (fail-open: too little coverage, e.g. user seeked past → keep)
    const mean = v.frames ? v.sum / v.frames : 0;
    const voicedFrac = v.frames ? v.voiced / v.frames : 0;
    if (v.covered >= C.minCoverageSec && voicedFrac < C.maxVoicedFrac && mean < C.maxMean) {
      v.verdict = 'drop';
      this.phrases = [];
      this.timingSource = 'none';
      this.gateDropped = 'no-vocal';
      this.activeIndex = -1;
      this.activeWordIndex = -1;
      this.clearSticky();
      return true;
    }
    v.verdict = 'keep';
    return false;
  }

  /** @returns {{verdict:'n/a'|'pending'|'keep'|'drop', mean:number, voicedFrac:number, covered:number, frames:number}} */
  vocalVerdict() {
    const v = this._vox || { verdict: 'n/a', frames: 0, sum: 0, voiced: 0, covered: 0 };
    return {
      verdict: v.verdict,
      mean: v.frames ? v.sum / v.frames : 0,
      voicedFrac: v.frames ? v.voiced / v.frames : 0,
      covered: v.covered || 0,
      frames: v.frames || 0
    };
  }

  /** Whether phrase times came from LRC timestamps or even distribution. */
  getTimingSource() {
    return this.timingSource;
  }

  isTimedFromLrc() {
    return this.timingSource === 'lrc';
  }

  /** Wipe sticky state — section change / director force-expire. */
  clearSticky() {
    this._lastGood = null;
    this._lastGoodIndex = -1;
    this._stickySectionType = null;
    this._stickySectionLabel = null;
    this._stickyCapturedAtEnd = null;
  }

  /** Alias for clearSticky — director may call expireSticky(). */
  expireSticky() {
    this.clearSticky();
  }

  /**
   * art5: some LRCLIB records carry broken sync — e.g. "Broke For Free – Night Owl" has all 25
   * stamps inside 39–51s (22 lines in ~4s), which flashed the whole lyric sheet in a few seconds
   * and left 60–194s as a single 'outro'. Detect a collapsed run and re-spread the lines from the
   * collapse point to near the end of the song (word-weighted). Healthy LRC is untouched.
   * @returns {boolean} true if timing was repaired
   */
  _repairCollapsedLrc() {
    const P = this.phrases.filter(p => p.start != null).sort((x, y) => x.start - y.start);
    const n = P.length;
    if (n < 5) return false;
    const words = p => Math.max(1, (p.text || '').split(/\s+/).filter(Boolean).length);
    const tooShort = i => {
      const next = i + 1 < n ? P[i + 1].start : null;
      if (next == null) return false;
      return next - P[i].start < Math.max(0.9, words(P[i]) * 0.17);
    };
    const flags = P.map((_, i) => tooShort(i));
    const bad = flags.filter(Boolean).length;
    const dur = this.duration > 0 ? this.duration : 0;
    const span = P[n - 1].start - P[0].start;
    const crammed = dur > 0 && span < dur * 0.2 && n >= 10;
    if (bad < Math.max(3, Math.ceil(n * 0.25)) && !crammed) return false;
    // first index that starts a collapsed run (≥2 of the next 3 lines too short)
    let c = flags.findIndex((f, i) => f && (flags.slice(i, i + 3).filter(Boolean).length >= 2));
    if (c < 0) c = 0;
    const t0 = P[c].start;
    const outroPad = dur > 0 ? Math.min(8, dur * 0.05) : 4;
    const t1 = dur > 0 ? dur - outroPad : t0 + (n - c) * 4;
    if (t1 - t0 < (n - c) * 1.5) return false;
    const W = P.slice(c).map(p => words(p) + 3); // +3: a base hold so short lines still read
    const total = W.reduce((x, y) => x + y, 0);
    let t = t0;
    for (let i = c; i < n; i++) {
      const slot = (t1 - t0) * W[i - c] / total;
      P[i].start = t;
      P[i].end = t + slot * 0.9;
      P[i].words = undefined;
      t += slot;
    }
    if (c > 0) P[c - 1].end = Math.min(P[c - 1].end ?? t0, t0);
    return true;
  }

  _ensureTiming() {
    const hasAny = this.phrases.some(p => p.start != null);
    if (hasAny) {
      for (let i = 0; i < this.phrases.length; i++) {
        const p = this.phrases[i];
        if (p.start == null) {
          p.start = i > 0 ? (this.phrases[i - 1].end || this.phrases[i - 1].start + 3) : 0;
        }
        if (p.end == null) {
          p.end = i + 1 < this.phrases.length && this.phrases[i + 1].start != null
            ? this.phrases[i + 1].start
            : p.start + Math.max(2.5, p.text.split(/\s+/).length * 0.4);
        }
      }
      // Gap policy: abut short gaps (karaoke continuity); leave long gaps
      // so sticky can engage then expire rather than gluing text across silence.
      const ABUT_GAP = 1.8;
      for (let i = 0; i < this.phrases.length - 1; i++) {
        const cur = this.phrases[i];
        const nextStart = this.phrases[i + 1].start;
        if (nextStart == null) continue;
        const gap = nextStart - cur.end;
        if (gap <= 0) continue;
        if (gap <= ABUT_GAP) {
          cur.end = nextStart;
        } else {
          // Readable hold, but do not extend all the way across long silence
          const words = (cur.text || '').split(/\s+/).filter(Boolean).length;
          const readable = cur.start + Math.max(2.8, words * 0.45);
          cur.end = Math.min(nextStart, Math.max(cur.end, readable));
          // If still abutting somehow, leave at least a small sticky gap
          if (cur.end >= nextStart - 0.05) {
            cur.end = Math.min(nextStart - 0.15, readable);
          }
        }
      }
      return;
    }
    const n = this.phrases.length;
    if (!n) return;
    const dur = this.duration > 0 ? this.duration : Math.max(30, n * 4);
    // Shorter intro so phone testers see lyrics sooner
    const introPad = Math.min(4, dur * 0.05);
    const outroPad = Math.min(4, dur * 0.04);
    const usable = Math.max(10, dur - introPad - outroPad);
    const slot = usable / n;
    // Use ~0.92 of slot as hold — small gaps sticky covers then expires
    const holdFrac = 0.92;
    for (let i = 0; i < n; i++) {
      const start = introPad + i * slot;
      const slotEnd = i + 1 < n ? introPad + (i + 1) * slot : start + slot;
      const end = start + (slotEnd - start) * holdFrac;
      this.phrases[i].start = start;
      this.phrases[i].end = end;
    }
  }

  _ensureWords() {
    for (const p of this.phrases) {
      const tokens = p.text.split(/\s+/).filter(Boolean);
      if (!tokens.length) {
        p.words = [];
        continue;
      }
      if (p.words && p.words.length === tokens.length) continue;
      const span = Math.max(0.5, (p.end ?? p.start + 3) - p.start);
      const wDur = span / tokens.length;
      p.words = tokens.map((t, i) => ({
        text: t,
        start: p.start + i * wDur,
        end: p.start + (i + 1) * wDur
      }));
    }
  }

  /**
   * Max sticky hold past phrase.end (seconds).
   * Estimated timing expires sooner so lines feel part of the video.
   */
  _stickyMaxHold() {
    return this.timingSource === 'estimated' ? 3.2 : 4.5;
  }

  /**
   * Update active phrase/word from playback time + optional vocal estimate.
   * Sticky holds last-good briefly, but clears on section TYPE/label change,
   * max-hold expiry, or forceExpire / lyricStickExpire.
   * @param {number} currentTime
   * @param {object|null} [vocal]
   * @param {object|null} [section] { type, label, lyricStickExpire?, forceExpire?, sectionChangeId? }
   * @param {boolean|object} [forceExpire] truthy 4th arg OR section.lyricStickExpire / section.forceExpire
   * @returns {{ phrase: object|null, wordIndex: number, phraseIndex: number, timingSource: string, sticky: boolean, expired?: boolean, sectionType: string|null }}
   */
  update(currentTime, vocal = null, section = null, forceExpire = false) {
    const sectionType = section?.type ?? null;
    const sectionLabel = section?.label ?? null;
    if (!this.phrases.length) {
      this.activeIndex = -1;
      this.activeWordIndex = -1;
      this.clearSticky();
      return {
        phrase: null,
        wordIndex: -1,
        phraseIndex: -1,
        timingSource: this.timingSource,
        sticky: false,
        expired: false,
        sectionType
      };
    }

    let expired = false;

    // Primary: section TYPE change clears sticky (verse→chorus, chorus→drop, …)
    if (this._lastGood && this._stickySectionType != null && sectionType != null) {
      if (sectionType !== this._stickySectionType) {
        this.clearSticky();
        expired = true;
      } else if (
        sectionLabel != null &&
        this._stickySectionLabel != null &&
        sectionLabel !== this._stickySectionLabel
      ) {
        // Soft label-only change (chorus → chorus 2 / final chorus): clear so hooks refresh
        this.clearSticky();
        expired = true;
      }
    }

    // Director may stamp lyricStickExpire / forceExpire / new sectionChangeId
    const shouldForce =
      !!forceExpire ||
      !!(section && (section.lyricStickExpire || section.forceExpire));
    if (shouldForce && this._lastGood) {
      this.clearSticky();
      expired = true;
    }
    if (section && section.sectionChangeId != null) {
      if (
        this._lastSectionChangeId != null &&
        section.sectionChangeId !== this._lastSectionChangeId &&
        this._lastGood
      ) {
        this.clearSticky();
        expired = true;
      }
      this._lastSectionChangeId = section.sectionChangeId;
    }

    // Max sticky hold past phrase.end
    if (this._lastGood && this._stickyCapturedAtEnd != null) {
      const hold = this._stickyMaxHold();
      if (currentTime > this._stickyCapturedAtEnd + hold) {
        this.clearSticky();
        expired = true;
      }
    }

    let idx = -1;
    let inActiveWindow = false;
    for (let i = 0; i < this.phrases.length; i++) {
      const p = this.phrases[i];
      if (currentTime >= p.start && currentTime < p.end) {
        idx = i;
        inActiveWindow = true;
        break;
      }
      if (currentTime >= p.start) idx = i;
    }

    // If we landed past a phrase.end (gap / post-last), idx may point at last
    // finished phrase — treat as not-in-window so sticky/expiry logic applies.
    if (idx >= 0 && !inActiveWindow) {
      const p = this.phrases[idx];
      if (currentTime >= p.end) {
        idx = -1;
      }
    }

    const estimated = this.timingSource === 'estimated';

    // Lead-in: show first phrase slightly early so intro isn't blank on phone
    if (idx < 0 && this.phrases[0]) {
      const first = this.phrases[0];
      if (currentTime >= Math.max(0, first.start - 0.75) && currentTime < first.end) {
        idx = 0;
        inActiveWindow = true;
      }
    }

    if (vocal && vocal.likelyVocal && vocal.intensity > 0.55 && idx + 1 < this.phrases.length) {
      const next = this.phrases[idx + 1];
      const window = estimated ? 0.65 : 0.45;
      if (next && next.start - currentTime < window && next.start - currentTime > -0.1) {
        idx = idx + 1;
        inActiveWindow = currentTime >= next.start && currentTime < next.end;
      }
    }

    let sticky = false;
    if (idx < 0 && this._lastGood) {
      // Hold last good line — Visual Engine / typography cannot invent text
      idx = this._lastGoodIndex;
      sticky = true;
    }

    // When sticky expired and no active window → null phrase
    if (idx < 0 && !this._lastGood) {
      this.activeIndex = -1;
      this.activeWordIndex = -1;
      return {
        phrase: null,
        wordIndex: -1,
        phraseIndex: -1,
        timingSource: this.timingSource,
        sticky: false,
        expired,
        sectionType
      };
    }

    this.activeIndex = idx;
    let wordIndex = -1;
    let phrase = null;
    if (idx >= 0 && this.phrases[idx]) {
      phrase = this.phrases[idx];
      if (!sticky) {
        this._lastGood = phrase;
        this._lastGoodIndex = idx;
        this._stickySectionType = sectionType;
        this._stickySectionLabel = sectionLabel;
        this._stickyCapturedAtEnd = phrase.end;
      } else {
        phrase = this._lastGood || phrase;
      }
      // Actively inside phrase window: never null that phrase
      if (phrase.words) {
        const words = phrase.words;
        for (let w = 0; w < words.length; w++) {
          if (currentTime >= words[w].start && currentTime < words[w].end) {
            wordIndex = w;
            break;
          }
          if (currentTime >= words[w].start) wordIndex = w;
        }
        // Sticky: keep last word highlighted rather than -1
        if (sticky && wordIndex < 0 && words.length) {
          wordIndex = words.length - 1;
        }
      }
    }
    this.activeWordIndex = wordIndex;
    return {
      phrase,
      wordIndex,
      phraseIndex: sticky ? this._lastGoodIndex : idx,
      timingSource: this.timingSource,
      sticky,
      expired,
      sectionType
    };
  }

  getPhrases() {
    return this.phrases;
  }

  /** Last phrase successfully fed downstream (may be null before first hit). */
  getLastGoodPhrase() {
    return this._lastGood;
  }
}
