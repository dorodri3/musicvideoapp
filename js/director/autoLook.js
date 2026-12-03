/**
 * CEO Nov24 / bot 1 decision: ONE Auto picker — Worlds' pickStyleFamily decides.
 * This module only COLLECTS the inputs (lyricMood, genre, energy, aggression, vibe, hardOnly)
 * and returns whatever pickStyleFamily returns. No scoring here, so the two can't disagree.
 * beta5 (Audio Pulse): the inputs are GATED by the whole-song sound scan first (scan.ember / soft):
 * heavy sound -> Heavy always; close -> identity tiebreak or neutral; clear -> identity can't force Heavy.
 * Contract: js/audio/ROLES.md § "Sound-first world routing + phone full scan (beta5)".
 */
import { pickStyle } from '../scene/styleFamilies.js?v=beta5c';

/** beta5: sound-only lines on scan.ember (mirrors songScan EMBER_ON / EMBER_CLOSE). HEAVY_FORCE kept as an alias. */
export const EMBER_ON = 0.5;
export const EMBER_CLOSE = 0.4;
export const HEAVY_FORCE = EMBER_ON;
export const AUTO_LOOKS = ['candy_pop', 'ember_wasteland', 'sad', 'horror', 'cinematic', 'cozy'];

// The intro-time genre/vibe analyzer calls most quiet intros spoken/ambient/peaceful: never a real genre.
const NOT_A_GENRE = /^(|unknown|spoken|ambient|ambient_void|void_dream|peaceful|spoken_word_bed|none)$/;
const AMBIG_GENRE = /^(|indie|folk|folk_pastoral|rock|singer_songwriter|country|acoustic)$/;

/** Lyrics Brain storyRead -> picker hints. Only a confident lyric read steers (mode lyric, overall >= 0.6). */
export function storyHints(story, { energy = 0, aggression = 0 } = {}) {
  if (!story || story.mode !== 'lyric') return null;
  const conf = +(story.confidence?.overall ?? 0);
  if (conf < 0.6) return null;
  const type = story.situation?.type || 'none';
  const arcNeg = (story.emotionalArc || []).some(a => /anguish|crisis|rage|anger|fury/.test(a.emotion || '') && (a.intensity ?? 0.6) >= 0.5);
  const loud = energy >= 0.4 || aggression >= 0.6;
  switch (type) {
    case 'breakup': return { lyricMood: 'breakup', why: 'story:breakup' };
    case 'longing_nostalgia': return { lyricMood: 'longing', why: 'story:longing' };
    case 'betrayal_anger': case 'war_conflict': return { lyricMood: 'violent', vibe: loud ? 'aggressive' : null, why: 'story:' + type };
    case 'alienation_crisis': // NIN: crisis on a loud track is Heavy, on a quiet one it is Sad
      return loud || arcNeg ? { lyricMood: '', vibe: aggression >= 0.6 ? 'chaotic' : null, pack: 'chaos', why: 'story:crisis_loud' } : { lyricMood: 'lonely', why: 'story:crisis_quiet' };
    case 'groove_celebration': return { lyricMood: '', vibe: 'groove', genre: 'pop', why: 'story:celebration' };
    case 'love_devotion': return energy >= 0.38 ? { lyricMood: '', genre: 'pop', vibe: 'groove', why: 'story:love_upbeat' } : { lyricMood: 'love', why: 'story:love_quiet' };
    default: return { lyricMood: '', why: 'story:' + type };
  }
}

export function collectAutoInputs(s = {}) {
  const scary = Math.max(+s.scary || 0, (+s.tense || 0) * 0.7);
  let vibeFamily = s.vibeFamily || null;
  if (scary >= 0.5 && !/chaotic|aggressive/.test(String(vibeFamily))) vibeFamily = 'scary';
  let genre = String(s.genre || '').toLowerCase();
  if (NOT_A_GENRE.test(genre)) genre = '';
  let pack = s.packFamily || null;
  if (pack && NOT_A_GENRE.test(String(pack))) pack = null;
  let lyricMood = String(s.lyricMood || '');
  if (lyricMood === 'neutral') lyricMood = '';
  let energy = +s.energy || 0;
  let aggression = Math.max(+s.aggression || 0, +s.harsh || 0);
  let hardOnly = !!s.hardOnly && !s.softClear;
  // Audio Pulse whole-song scan (0s): song character beats the live ladder (which over-arms on groove songs).
  const sc = s.songScan && s.songScan.ok !== false ? s.songScan : null;
  // beta5: a file whose scan FAILED (decode error etc.) is not a mic: never quietly default to Cozy/pop — neutral look.
  const scanG = typeof globalThis !== 'undefined' ? globalThis.__LS_SONGSCAN__ : null;
  const scanFailed = !sc && (!!s.scanFailed || !!(scanG && scanG.ok === false && scanG.failed));
  // ---- beta5 SOUND-FIRST routing (Darrell Dec 2 "the app needs to scan the audio itself") ----
  // scan.ember = max(heavy distortion, orchestral-martial power), gain-invariant, 0.5 = decision line.
  //   ember >= EMBER_ON            -> Heavy (ember_wasteland). ALWAYS: no lyric, tag or title can move it.
  //   EMBER_CLOSE <= ember < ON    -> too close on sound: only an explicit metal/hard tag breaks the tie (beta5c: lyrics no longer do)
  //                                   to Heavy; otherwise the neutral look (never cozy, never pop).
  //   ember < EMBER_CLOSE          -> not Heavy; identity can NOT force Heavy. Cozy still needs soft audio, pop needs pop audio.
  // Identity (ID3 genre / title / lyrics) only picks among the looks the sound allows.
  let heavyForce = false, heavyWhy = null, emberBand = null, neutral = false, ember = null;
  if (sc) {
    energy = +sc.energyMean || 0;
    aggression = +sc.aggression || 0;
    ember = Number.isFinite(+sc.ember) ? +sc.ember : Math.max(+sc.heavy || 0, 0);
    emberBand = ember >= EMBER_ON ? 'heavy' : ember >= EMBER_CLOSE ? 'close' : 'clear';
    // genre for routing = what the scan HEARD (genreAudio); an ID3/identity genre only fills in when the sound is ambiguous
    const ga = String(sc.genreAudio || '').toLowerCase();
    const idg = String(sc.genre || '').toLowerCase();
    genre = ga && !AMBIG_GENRE.test(ga) && !NOT_A_GENRE.test(ga) ? ga
      : (idg && !NOT_A_GENRE.test(idg) && !/^(rock|metal|noise|industrial|punk|heavy|soundtrack|epic|epic_score)$/.test(idg) ? idg : (AMBIG_GENRE.test(genre) || !genre ? '' : genre));
    vibeFamily = { aggressive: 'aggressive', tense: 'tense', peaceful: 'peaceful', warm: 'warm', upbeat: 'groove' }[sc.vibe] || vibeFamily;
    // beta4: 'soundtrack' is a catalogue label. A clear upbeat dance read beats it (Hitman).
    if (sc.vibe === 'upbeat' && genre === 'soundtrack' && ember < EMBER_CLOSE && (+sc.danceability || 0) >= 0.6) genre = '';
    if (sc.vibe === 'upbeat' && AMBIG_GENRE.test(genre)) genre = 'pop';
    const metalId = !!sc.metalTag || /metal|thrash|grind|djent|hardcore|doom|hard.?rock|industrial|punk/.test(String(s.genre || '').toLowerCase());
    if (emberBand === 'heavy') { heavyForce = true; heavyWhy = `sound: ember=${ember} (heavy=${sc.heavy} power=${sc.power ?? '-'})`; }
    else if (emberBand === 'close') {
      // beta5c: only an explicit metal/hard TAG breaks a close call to Heavy. A violent/war lyric is not heavy evidence
      // (Josh Woodward 'Fight the Sea', ProleteR 'April Showers' went ember on lyrics alone).
      if (metalId) { heavyForce = true; heavyWhy = `tiebreak(tag): ember=${ember} close`; }
      else { neutral = true; heavyWhy = `close ember=${ember}: neutral`; }
    }
    // Not Heavy on sound: nothing downstream may route to Heavy (live pin, loud-dBFS aggression, genre tables).
    if (!heavyForce) { hardOnly = false; aggression = Math.min(aggression, 0.55); if (vibeFamily === 'aggressive') vibeFamily = 'tense'; if (genre && /^(rock|noise|metal|punk|industrial|heavy|epic|rock_metal|metal_industrial|hard_rock|hardcore|experimental)$/.test(genre)) genre = ''; }
  }
  const h = storyHints(s.storyRead, { energy, aggression });
  if (h) {
    lyricMood = h.lyricMood ?? lyricMood;
    if (h.vibe && vibeFamily !== 'scary' && (heavyForce || !/aggressive|chaotic/.test(h.vibe))) vibeFamily = h.vibe;
    if (h.genre && AMBIG_GENRE.test(genre)) genre = h.genre;
    if (h.pack && !pack) pack = h.pack;
  }
  const sadLyric = /breakup|heartbreak|grief|loss|lonely|longing/.test(lyricMood);
  if (sc) {
    // beta5: heavy SOUND always wins over a sad/longing lyric (it is a tiebreaker, not a veto)
    if (heavyForce) { hardOnly = true; vibeFamily = 'aggressive'; aggression = Math.max(aggression, 0.6); lyricMood = ''; }
  } else if (sadLyric) hardOnly = false; // no scan (mic): Darrell's "loud sad = strained SAD" rule stays for the live path
  if (neutral && !sadLyric && !/dread|haunt|fear|horror/.test(lyricMood)) { vibeFamily = null; genre = ''; pack = null; }
  // Cozy needs POSITIVE soft evidence: soft timbre, nothing heavy, not brickwalled-loud, low aggression.
  const cozyOk = !hardOnly && !neutral && !scanFailed && (sc
    ? ((sc.soft == null ? 0 : +sc.soft) >= 0.75 && ember < 0.3 && !sc.loudDense && aggression < 0.4)
    : (energy < 0.35 && aggression < 0.3));
  // Happy pop needs POP evidence: clearly not heavy on sound, not a muddy/dark bed.
  const candyOk = !neutral && !scanFailed && (!sc || (ember < EMBER_CLOSE && !((+sc.soft) < 0.25)));
  // beta5c: which Cinematic world this song gets (used only when the style lands on cinematic). Darrell Dec 2 "it only does
  // evil scenery": cinematic must be bright/dreamy/epic by default. 'storm' (lightning sea) only when the song EARNS dark:
  // the scan heard tense (or aggressive + hard-hitting), or a violent/dread lyric/story AND the sound is hard (aggression >= 0.6).
  const aggRaw = sc ? (+sc.aggression || 0) : aggression;
  const lmFinal = String(lyricMood || '');
  const darkSound = sc ? (sc.vibe === 'tense' || (sc.vibe === 'aggressive' && aggRaw >= 0.6)) : scary >= 0.5;
  const darkLyric = /dread|haunt|fear|horror|violent|rage|anger/.test(lmFinal) && (sc ? aggRaw >= 0.6 : scary >= 0.3);
  const epicHeard = sc && (/^(soundtrack|classical|orchestral|epic_score|electronic|ambient)$/.test(String(sc.genreAudio || '').toLowerCase())
    || /soundtrack|classical|score|epic|orchestral|electronic|trance|synth/.test(String(sc.genre || s.genre || '').toLowerCase()));
  const cinWorld = darkSound || darkLyric ? 'storm' : epicHeard ? 'space' : 'dream_clouds';
  const cinWhy = cinWorld === 'storm' ? (darkSound ? 'dark:sound(' + (sc ? sc.vibe : 'scary') + ')' : 'dark:lyric+hard') : cinWorld === 'space' ? 'epic:genre' : 'bright';
  return {
    cinWorld, cinWhy,
    candyOk, neutral, scanFailed,
    genreFamily: genre || null, vibeFamily, packFamily: pack, preset: s.preset || null,
    lyricMood: lyricMood || null, energy, aggression,
    hardOnly, cozyOk, heavyForce, heavyWhy, emberBand, story: h ? h.why : null,
    // beta5c: a scanned song that is NOT Heavy on sound may never land in ember_wasteland (styleFamilies enforces it).
    emberBlocked: !!sc && !heavyForce,
    scan: sc ? { vibe: sc.vibe, danceability: sc.danceability ?? null, vibeConf: sc.vibeConf, genre: sc.genre, genreAudio: sc.genreAudio ?? null, genreConf: sc.genreConf, energyMean: sc.energyMean, aggression: sc.aggression, ember, heavy: sc.heavy ?? null, power: sc.power ?? null, soft: sc.soft ?? null, loudDense: !!sc.loudDense, metalTag: !!sc.metalTag, mode: sc.mode || null } : null
  };
}

export function autoLook(s = {}) {
  const inputs = collectAutoInputs(s);
  const r = pickStyle(inputs) || {};
  const look = r.look;
  // cozy may arrive as a variant on a host style, or (older Worlds) as look 'cozy' — normalise both
  const variant = r.variant || (look === 'cozy' ? 'cozy' : null);
  return { look, variant, inputs };
}
