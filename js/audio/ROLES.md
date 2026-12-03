# Audio frame roles — contract for Visual Engine & Scene Director

Every `AudioAnalyzer.update()` frame exposes **instrument-role proxies** (heuristic band/onset estimates, not ML stems). Prefer `audio.roles`. `audio.instruments` is the same object (back-compat).


## Role → persistent agents (ROLE-AGENTS)

`audio.roles.*` intensity drives **named persistent agents** in the world (not anonymous particles). Full map + persistence rules:

→ [`/workspace/light-show-versions/ROLE-AGENTS-20260924-2133.md`](/workspace/light-show-versions/ROLE-AGENTS-20260924-2133.md)

| Role | Agent (summary) | Envelope bias |
|------|-----------------|---------------|
| `lead` / `vocalish` | Lyric figure (hub) | Phrase-smooth |
| `kick` | Ground / footfalls (or drum-warden) | Sharp transient |
| `snare` | Companion clap / mid gesture | Sharp transient |
| `hats` | Spark accents / fauna mites | Clear ticks |
| `bass` | Weight / shadow (or low beast) | Slow smooth |
| `pads` | Sky / fog / aura spirit | Silk smooth |
| `harsh` | Glitch/ash on chaos figures only | Gate etch |

Spoken clamps keep kick/snare/harsh near floor so muted agents don’t false-act.

## Frame shape (audio-relevant)

| Field | Range | Meaning |
|-------|-------|---------|
| `rms`, `peak` | 0..1 | Waveform level |
| `centroid` | Hz | Spectral center |
| `flux` | ≥0 | Spectral change (onset fuel) |
| `bass`, `mid`, `treble` | 0..1 | Band averages (scenic modulation only — **not** bar heights) |
| `energy` | 0..1 | RMS + bass blend |
| `beat` | bool | Quantized beat tick |
| `onset` | 0..1 | Onset strength |
| `bpm` | ~60–180 | Running tempo estimate |
| `build` | 0..1 | Rising energy envelope |
| `drop` | 0..1 | Falling / impact envelope |
| `silence` | bool | Near-zero energy |
| **`roles`** | object | Instrument proxies below |
| `spectrum` | `null` | **Analysis-only.** Live frames expose `null` so nothing can draw an EQ/visualizer bar layer. Opt-in via `analyzer.setDebugSpectrum(true)` for HUD debug only. |

## Ban: spectrum / EQ bar layer (Quality gap 4)

- Do **not** draw `spectrum`, frequency bins, or band values as bars/columns/equalizer texture on the phone show.
- Do **not** pump skyline / LED column **height** from `audio.bass` or bin energy (that reads as an EQ).
- Instrument energy → **scenic verbs** only:

| Role | Scenic verb (stable) |
|------|----------------------|
| `kick` | Ground / horizon settle + short punch (not strobe) |
| `bass` | World weight / scale / vignette |
| `snare` | Mid-frame punctuation flash |
| `hats` | Densify *existing* rain / sparks (texture, not a new bar row) |
| `pads` | Sky grade / fog wash |
| `lead` / `vocalish` | Center beams + lyric emphasis |
| `harsh` | Short glitch / ash at gates — decay fast |

Roles are soft-clipped when many punch roles peak together (concert stack), and sparkle/harsh are floored on `silence`.

## `roles` (and `instruments`) — 0..1 each

| Key | Visual mapping (stable, readable) |
|-----|-----------------------------------|
| `kick` | Ground / horizon punch, camera shake |
| `bass` | World weight / scale, vignette |
| `snare` | Mid punch flash |
| `hats` | Sparks / rain needles |
| `pads` | Sky / fog wash |
| `lead` | Center beams + lyric emphasis |
| `vocalish` | Same as `lead` (band proxy); refine with `VocalEstimate` |
| `harsh` | Glitch / ash (short) |

## VocalEstimate (separate, stays useful)

`VocalEstimate.update(audioFrame)` → `{ activity, intensity, likelyVocal }`.

Use for lyric alignment nudges and extra lead/lyric emphasis. Do **not** replace `roles.lead` / `roles.vocalish` with it alone — blend.

## Ownership

- **Lyrics / concepts** → WHAT world (Scene Director / Lyrics Brain)
- **`roles` + beat/build/drop** → HOW it hits (Audio Pulse → Visual Engine)
- **Worlds Presets** → no bass→building-height EQ look

## Psych budgets (MUSIC-BRIEF psych addendum)

- **Low-arousal / verse-like energy:** higher kick & onset hysteresis — protect storytelling (no false shake).
- **`build`:** ramps steadily for pre→chorus anticipation; do not spend climax early.
- **`drop`:** short impulse (`_dropImpulse` decay); `harsh` peaks at that gate only.
- **Silence floors:** soothe / appraisal space (hats/harsh/kick/snare collapse).
- **VocalEstimate → lead:** blend for attention windows; never replace `roles.lead`.
- **Concert stack soft-clip:** medium groove density (spend climax once).

## `vibe` (live frame — CEO + VIBE-TAXONOMY-20260924-2125)

0..1 axes from roles + flux/onset density + vocalish vs kick/bass. **No spectrum.**

| Key | Taxonomy alias | Heuristic |
|-----|----------------|-----------|
| `peaceful` | `peace`, `calm` | Soft pads, low harsh, low onset rate |
| `chaotic` | `chaos` | High harsh + flux + onset density (earned peaks) |
| `scary` | — | Low energy + sparse harsh / tension |
| `tense` | — | Build anticipation without peaceful bed |
| `speechLike` | `spoken`, `intimateSpeech` | High vocalish, weak kick/bass groove, steady RMS |
| `nonGroove` | — | Sibling of speechLike |
| `dominant` | string | `peace` \| `chaos` \| `scary` \| `spoken` \| `tense` |

### Spoken / non-groove mode (Audio Pulse clamps)

When `vibe.spoken` / `speechLike` is high:
- **Clamp** `roles.kick`, `roles.snare`, `roles.harsh`, and frame `drop` near floor — no sticky chorus / fake drop.
- Keep pads/lead for intimate lyric-world.
- Silence/noise → soft ambient pads floor, harsh≈0 (never invent party).

Prefer `audio.vibe.dominant` for mood routing; `audio.roles` for HOW it hits.

## `texture` / `genreHint` (all-genre — CEO)

Soft tags so Scene/Worlds aren’t stuck in a rock/EDM profile. **Heuristics, not classifiers.** Spoken clamps still win over any texture.

| `texture.*` (0..1) | Feels like | Typical look hook |
|--------------------|------------|-------------------|
| `swell` | Classical / orchestral rise | Pads + build, sparse kick |
| `swing` | Jazz irregular pocket | Snare/hats chatter, uneven beats |
| `harshWall` | Metal aggression | Harsh + kick energy |
| `ambient` | Drone / soft bed | Pads, low onset, silence-friendly |
| `pocketKick` | Hip-hop | Kick+bass focus, spaced hits |
| `sparseAcoustic` | Folk / singer-songwriter | Mid lead, sparse rhythm |
| `fourOnFloor` | EDM | Regular beats + steady kick |

`genreHint` sticky string: `classical` | `jazz` | `metal` | `ambient` | `hiphop` | `folk` | `edm` | `spoken` | `unknown`

Prefer `vibe.dominant` for emotion congruence; use `texture` / `genreHint` only as a soft world-family bias.

## `genreFamily` (GENRE-MAP-20260924-2139)

| Field | Meaning |
|-------|---------|
| `genreFamily` | Soft family: pop, hiphop, rnb, rock, folk, jazz, classical, electronic, latin, afro, kpop, gospel, indie, soundtrack, spoken, noise, unknown |
| `genreSource` | `id3` \| `fantasy` \| `styles` \| `audio` \| `none` |
| `genreHint` | Finer texture lean (edm/metal/hiphop/…) |

**Rules:** Explicit ID3/user/fantasy tag wins. Protected families (gospel, pop, kpop, rnb, folk, classical, latin, afro) **cannot** be flipped to metal by a harsh spike. Spoken clamps still floor kick/snare/drop. EDM keeps short drop impulse; ambient keeps silence→pads; noise may run harsh **without** inventing a kick groove.

Call `analyzer.setGenreContext({ genre, fantasy, styles })` after identity/generate.

## Pleasure lean (GENRE-MAP-PLEASURE-20260924-2140)

After `genreFamily` resolves, roles are softly shaped toward fan pleasure, then **spoken clamps always apply last**:

| Family | Pleasure bias on roles |
|--------|------------------------|
| hiphop | 808/kick+bass weight |
| electronic (EDM) | four-on-floor kick; short drop only |
| electronic (ambient texture) | pads/silence; no forced drop |
| classical / gospel | pads swell; sparse kick |
| spoken | pads + kick/snare/harsh floor |
| rock / noise | harsh budget allowed |
| latin / afro | dembow/afro kick+hats pocket |
| jazz / rnb | pads + soft snare; low harsh |
| folk / indie | lead story; sparse kick |
| pop / kpop | hats/lead sparkle; harsh demoted |

Never invent a kick pocket that kills ambient/spoken immersion.

## Vibe match / aggression (WAVE-20260929-vibe-match)

Live `audio.vibe` now exposes clear aggression so aggressive songs steer chaos imagery:

| Field | Meaning |
|-------|---------|
| `aggression` / `aggressive` | 0..1 from energy + harsh + onsetDensity + kick (+ genre deepen) |
| `arousal` | Energy/punch (separate from peace/chaos label) |
| `chaos` / `chaotic` | Amplified when aggression rises |
| `dominant` | Prefers `chaos` when aggression > ~0.58; spoken/peace still win when soft |

Soft bias: spoken / ambient / silence keep aggression low. Rock/noise families deepen envelopes after `genreFamily`. Soft-clip bleach guard: brief harsh spikes OK; sustained harsh soft-caps so Visual isn’t forced into white-out.

## Aggression ladder (MUSIC-BRIEF-vibe-match-20260929)

`audio.vibe.ladder` ∈ `peaceful` → `warm` → `tense` → `aggressive` (+ `scary` sibling) | `spoken`

| Rung | Ear cues (Audio) |
|------|------------------|
| peaceful | soft pads, sparse kick, low harsh/arousal |
| warm | steady pocket, mid kick, low harsh (groove ≠ aggression) |
| tense | build / snare chatter, mid arousal |
| aggressive | high harsh+kick+energy → high `aggression`/`chaos` |
| scary | cold sparse + rare spikes (≠ festival chaos) |
| spoken | speechLike clamps win |

Anti (Audio side): soft folk/ambient never leave aggression high enough to invite warzone; metal/rock deepen aggression so neon meadow is not the signal.

## Ladder hysteresis (CEO: barely coherent)

`vibe.ladder` is **sticky** for Scene:
- Min dwell ~1.8s on current rung
- Candidate must win ~0.9–1.2s with score margin before switch
- Harder to drop aggression than to escalate into it
- Axis envelopes (aggression/chaos/warm/…) use longer lerp windows (~0.7–1.2s)

Prefer `vibe.ladder` over frame-to-frame `dominant` for pack/cast routing.

## Aggression pin (HOLD QA-20261001-0255 · QA-0306)

When martial / harsh+energy storm is earned:

| Field | Contract for Scene / Worlds |
|-------|------------------------------|
| `vibe.ladder` | Sticky `aggressive` ≥ **20s** once pinned |
| `vibe.aggressionLock` | `true` while pin active |
| `vibe.forbidPastoral` | `true` for whole pin — **ban** pastoral/soft packs |
| `vibe.aggression` | **Never drops** while locked (held floor ≥ ~0.78) |
| `vibe.warm` | **0** while locked — no pale/copper soft afterglow |

Soft/spoken/ambient clear the pin (Night Owl must stay soft).

## Realtime NOW (CEO: understand the song *now*)

| Signal | Use |
|--------|-----|
| `frame.moment` / `vibe.moment` | Live kick/snare/vocalish/drop/build/onsetFast + lock — **prefer for hit timing** |
| `roles.kick/snare/vocalish` | Already fast attack envelopes |
| Aggression escalate | Fast attack (≈0.65/frame up); slow release; ladder escalates to `aggressive` with **0 dwell** |
| Sticky hold | Once aggressive / `aggressionLock`, pin ≥15s; warm crushed |

Don’t wait on slow vibe axes for a drop — use `moment.drop` / `moment.onsetFast` + `aggressionLock`.

## softBed / classical (DIAG-HOLD-0306 Path A)

`classical` / `gospel` / `jazz` **genre labels do NOT clear** `aggressionLock`.
Clash Defiant is orchestral-martial often tagged classical — pin stays.

Only **softImmersion** clears the pin: spoken, ambient texture, or sparse+quiet acoustic (Night Owl).
Martial/storm still fires under classical labels.

## Orchestral-martial pin (QA-20261001-0314)

Clash Defiant is classical-tagged + high energy — pin must arm without metal harsh.

| Signal | Behavior |
|--------|----------|
| `vibe.orchestralMartial` | classical/gospel/jazz/swell + energy + kick/onset/bass |
| `vibe.martial` / `storm` | arms pin (≥20s) — **not** gated by ambient pads |
| `vibe.softClear` | **Night Owl only**: low energy + low harsh + calm bed |
| `vibe.pinArmed` / `aggressionLock` / `hardOnly` | proof fields for QA (also on `moment` + frame root) |
| `vibe.martial` / `orchestralMartial` / `softClear` | martial heat; Soundtrack ID3 counts as orchestral bed |
| softClear (QA-0338) | peaceful/ambient/low-energy wins even if kick meter false-high; Night Owl must not pin |
| `globalThis.__LS_AUDIO_PIN__` | live console proof object when analyzer runs |

Ambient pads alone never softClear and never block martial.

## beta5c: ember needs HEAVY sound evidence (Audio Pulse, Dec 2 2026 PT)
Copy of `/workspace/light-show-versions/AUDIO-SONGSCAN-CONTRACT-beta5c.md` §0. Where this disagrees with the beta5 section below, this wins.

**Why:** on live beta5b, 18 of 54 non-metal phone x6 runs (27 CC tracks × 0 dB / −7 LUFS limited) went ember_wasteland. Causes:
1. Lyrics: a violent/war story read (`lyricMood 'violent'`) routed CLEAR-band songs (ember 0.05) to ember through the SPLIT_GENRES branch (`lm === 'violent'`), and broke close-band ties to Heavy (Josh Woodward 'Fight the Sea', ProleteR 'April Showers').
2. Heavy on bright/synth non-metal: the hi-band share (`dHi`) term and a weak distortion floor let trance supersaws (quiz050 'Dance Quest' heavy 1.0), cold wave (Tigerberry 'Get Out' 1.0) and bright indie (Silence Is Sexy 'Holiday' 0.68–0.71) read as distortion.
3. Power on limited masters: brick-walled pop/trap gets pCrest = pSus = 1 → power 0.52–0.57 (Starfrosch 'Hands Up' / 'Trap Beat' at −7 LUFS).
4. Genre word `rock_metal` (genreAudio) was not stripped on non-heavy songs (Dropit −7 LUFS: ember 0.106 → ember via genre table; 'Hip Hop Instrumental' close band 0.43).
5. Decode rate: when the 22.05 kHz OfflineAudioContext decode fails, or the worker dies after the PCM transfer (re-decode via the app context at 44.1/48 kHz), `downmix` decimated 48 k → 24 kHz, so every FFT bin shifted ~9% (Trap Beat power 0.05 → 0.45, Trap Beat −7 LUFS 0.52 → 0.77). That fallback WAS biased toward ember.

**Fixes (songScan.js):**
- `downmix` always lands on exactly 22050 Hz: mono at the source rate, then a polyphase Blackman-windowed-sinc resampler (`resampleTo`, cutoff 0.47 × 22050, 6 zero crossings). 44.1 k / 48 k vs native 22.05 k: ember/power within 0.01, heavy within 0.02.
- `heavyRaw = .35·dWin + .5·dFloor + .15·dFlat` (hi-band no longer adds), then × bright-thin penalty `1 − .35·c((dHi−.8)/.2)·(1 − c(dFlat/.3))` × pop-grid penalty `1 − grid·(1 − c((dFloor−.2)/.5))` with `grid = c((pulseLow−.3)/.15)·c((clarityLow−.4)/.15)` × wide-span penalty `1 − .8·c((spanDb−11)/5)` × floor gate `c((flatBp10−.44)/.04)`. Line 0.37 → 0.40.
- `power = c(0.5 + (powerGm·c((pGrid−.6)/.2) − 0.66)·2)` (was line 0.45, slope 1, no grid gate). Clash 0.87–0.89, Volatile 0.85–0.92; limited pop/trap 0.
- Floors: `heavy`/`power`/`ember` can now read 0 (were floored at 0.05 by the old power offset).
- New provenance field `redecode` (e.g. `'appctx@48000'`): set when the worker died after the PCM transfer and the file was re-decoded on the app AudioContext (`decodePath` still names the first decode).

**Routing (autoLook.js / styleFamilies.js):**
- Close band (0.4–0.5): **only an explicit metal/hard TAG** breaks the tie to Heavy. Lyrics no longer do.
- Not heavy: also strips `rock_metal, metal_industrial, hard_rock, hardcore, experimental` genre words.
- New input `inputs.emberBlocked = scanned && !heavyForce`. `pickStyleFamily`: if the raw pick is ember_wasteland and `emberBlocked`: a violent/war lyric → **Cinematic**; otherwise re-pick with ember-ish genre/vibe/pack/preset-home removed and aggression ≤ 0.55; still ember → Cinematic. Mic/no-scan path unchanged.
- `pickStyleFamilyRaw`: scanned, not heavy, upbeat/groove, energy ≥ 0.45, no lyric mood → **Happy pop** (loud masters carry aggression ≥ 0.4, which used to drop them through groove → city_night → Sad). `candyOk` still vetoes.
- Judgment call: Kai Engel 'Flames of Rome' (orchestral-martial, martialScore 0.93, power 0.85–0.89, heavy 0.82–0.89) stays ember — it is Clash-class on every feature.

**Scene Director notes:** loud non-metal now lands in candy_pop (dance/pop/hip-hop/trap) or cinematic (orchestral, soundtrack, violent-lyric drama, cold wave → horror via tense vibe). No new worlds; ember_wasteland is reserved for heavy SOUND (or a metal tag in the close band). Edits in styleFamilies.js are surgical (marked `beta5c`); please review.

Audio Pulse, Dec 2 2026 (PT). Supersedes the routing parts of AUDIO-SONGSCAN-CONTRACT-mood3.md; all mood3 fields still exist.
Darrell (relayed by bot 1, 5:48 PM PT): "the app needs to scan the audio itself". The world is chosen from the SOUND.
Identity (ID3 genre, title, filename, lyrics) can only break a tie.


## Sound-first world routing + phone full scan (beta5)

Copy of `/workspace/light-show-versions/AUDIO-SONGSCAN-CONTRACT-beta5.md` (Audio Pulse, Dec 2 2026). Where this disagrees with the mood3 section below, this wins.

Darrell (relayed by bot 1, 5:48 PM PT): "the app needs to scan the audio itself". The world is chosen from the SOUND.
Identity (ID3 genre, title, filename, lyrics) can only break a tie.

### 1. New scan fields (`app.getSongScan()`, `director.songScan`, `globalThis.__LS_SONGSCAN__`)
All gain-invariant (ratios / spectral shape / dB spans relative to the song's own level). Turning a file down 6, 10 or 14 dB
does not change them (measured on 27 tracks × 0/−6/−10/−14 dB: `ember` drift ≤ 0.03 for 51 of 54 track×mode pairs, worst 0.10 = Cullah sampled, which stays far below the line).

| Field | Range | Meaning |
|---|---|---|
| `ember` | 0..1, **0.5 = decision line** | `max(heavy, power)`. The single number that decides Heavy (ember_wasteland). |
| `emberBand` | `'heavy'` \| `'close'` \| `'clear'` | `ember >= 0.5` / `0.4 <= ember < 0.5` / `< 0.4` |
| `heavy` | 0..1 (0.5 line) | DISTORTION: median distortion of the song's loud 4 s windows (broadband flatness, 400 Hz–2 kHz flatness, brightness, hi-band share) + low-mid distortion floor (`ext.flatBp10`) + flatness + hi-band density. Continuous, no gates. |
| `power` | 0..1 (0.5 line) | ORCHESTRAL-MARTIAL / dark action: heavy low end × sustained loudness over the whole song (coarse 1 s dB span) × compression (crest) × no pop kick grid, scaled by low-band hit density and darkness. Clash Defiant 0.89, Volatile Reaction 0.91; every other non-metal file ≤ 0.24. |
| `soft` | 0..1 | soft timbre (unchanged formula; sampled mode now uses the real crest). Cozy needs `soft >= 0.75`. |
| `heavyLegacy` | 0..1 | the beta4 `heavy` (diagnostic only — it had the hwFrac cliff that flipped JT Bruce 0.61 ↔ 0.32) |
| `world` | object | components: `heavyRaw, dWin, dFloor, dFlat, dHi, powerGm, spanDb, pLow, pKick, pSus, pCrest, pDark, pGrid` |
| `metalTag` | bool | identity only (ID3/styles text). **Tiebreak inside the close band, never a force.** |
| `mode` | `'full'` \| `'sampled'` | **renamed from `'sampled30'`.** sampled = 12 evenly spread 5 s slices (60 s) |
| `thread` | `'worker'` \| `'main'` | where the analysis ran |
| `decodePath` | `'offline22k'` \| `'appctx'` | decoded at 22.05 kHz through an OfflineAudioContext, or the app context fallback |
| `decodeMs, analysisMs, totalMs, projectedFullMs, budgetMs, sampleRate, specGainDb, workerErr, decodeErr` | | timing / provenance |
| `energyP10/P50/P90` | 0..1 | **scale changed**: now `songLoudness` = linear dBFS over −70..0 (old scale floored at −30 dBFS so quiet or turned-down files read flat). Still only meaningful relative to each other; `sections[].loudness` and live `sectionLoudness` are unchanged in meaning (0 = this song's quiet floor, 1 = its loud ceiling) and are now gain-invariant (Gymnopedie 0 dB vs −10 dB median 0.70 vs 0.72). |

Failed scan (decode error): `app.getSongScan()` returns `{ ok: false, failed: true, reason }` (was `null`, which looked like a mic).

### 2. Routing rule (autoLook.collectAutoInputs, applied by Worlds' pickStyleFamily)
1. `ember >= 0.5` → **Heavy (ember_wasteland), always.** A sad/longing lyric no longer beats heavy sound; a metal tag is not needed.
2. `0.4 <= ember < 0.5` (close) → explicit metal/hard-rock/industrial/punk tag breaks the tie to Heavy (**beta5c: lyrics no longer do**); otherwise `inputs.neutral = true` → **Cinematic** (a sad/horror lyric may still pick Sad/Horror). Never Cozy, never Happy pop.
3. `ember < 0.4` → not Heavy. Nothing may route to Heavy: hardOnly is cleared, aggression capped at 0.55, `aggressive` vibe → `tense`, rock/metal genre words dropped.
   Cozy needs `soft >= 0.75 && ember < 0.3 && !loudDense && aggression < 0.4`. Happy pop needs `ember < 0.4 && soft >= 0.25`.
4. Genre for routing = `scan.genreAudio` (what the scan heard). The ID3/identity genre only fills in when the audio genre is ambiguous, and can never be a Heavy word.
5. Scan failed → `cozyOk = candyOk = false`, `neutral` path → Cinematic (live pin may still earn Heavy from sound).
6. No scan (mic): unchanged live path.

New autoLook outputs: `inputs.emberBand`, `inputs.neutral`, `inputs.scanFailed`, `inputs.scan.{ember, power, genreAudio}`. `HEAVY_FORCE` kept as an alias of `EMBER_ON = 0.5`.

### 3. Scene/Worlds edits made by Audio (surgical, please review — Scene Director)
- `js/scene/styleFamilies.js` `pickStyleFamily`: `if (o.neutral && look not in {sad, horror, ember_wasteland}) return NEUTRAL_STYLE`.
- `js/scene/styleFamilies.js` `ember_wasteland.pin = ['metal_hall']` — one location per Heavy song (Works Tester beta4 #6: 4–5-sample storm flickers inside metal_hall runs). Same world-pin pattern as sad/cinematic/cozy; `renderer.pinnedWorld()` already honours it. Remove the pin if mid-song world changes are wanted.
- `js/director/autoLook.js`: routing above. `js/main.js`: failed-scan marker only.

### 4. Live analyzer (Audio)
With a scan, a song whose sound is clearly not heavy (`scan.ember < 0.4`) can no longer arm the live martial/storm pin
(Gymnopedie armed it from ID3 'Classical' → chaos 0.63); if it is also soft (`soft >= 0.6`) it soft-clears. Heavy/close songs
(Clash, NIN, all metal) keep the pin exactly as before. No scan (mic): unchanged. Night Owl still soft-clears.

### 5. Phone path
Decode at 22.05 kHz via `OfflineAudioContext(1, 1, 22050).decodeAudioData` (5-min stereo ≈ 53 MB float instead of ≈ 115 MB at
48 kHz; every device analyses the same rate), downmix to mono on the main thread (chunked), analyse the WHOLE song in a module
Web Worker (`js/audio/songScanWorker.js`), progress in the existing `#status-line` ("Scanning song… N%"). Main-thread fallback
(chunked + yields) if Workers fail. Sampled fallback only when the projected analysis exceeds 24 s (worker) / 9 s (main).
QA switches: `?scanmode=sampled` (force sampled), `?scanworker=0` (force main thread).

## Song pre-scan + live listening + relative loudness (mood3)

Full contract (verbatim copy kept in /workspace/light-show-versions/AUDIO-SONGSCAN-CONTRACT-mood3.md):

### Audio → Scene contract: song pre-scan + live listening + relative loudness (mood3)

Owner: Audio Pulse · Module: `js/audio/songScan.js` (+ `js/audio/analyzer.js`) · Imports on `?v=mood3`

Supersedes `AUDIO-SONGSCAN-CONTRACT-mood1.md` (listening/confidence unchanged; this adds per-song relative loudness). Scene owns `compMode`. Audio owns the loudness signal.

#### 1. Song pre-scan — available at 0 s, before prePlan

Where to read it (same object everywhere, `null` for mic or if decode failed):
- `app.getSongScan()` (`window.__lightShow.getSongScan()`)
- `director.prePlan(opts)` → `opts.songScan`; also `director.songScan`
- `globalThis.__LS_SONGSCAN__` (debug/HUD)

`scan.ok === false` (file < 3 s) → treat as `null`.

| Field | Type | Meaning |
|---|---|---|
| `ok` | bool | true when the scan is usable |
| `mode` | `'full'` \| `'sampled'` | beta5: whole song (default everywhere, Web Worker), or 12×5 s evenly spread slices if the projected analysis exceeds 24 s worker / 9 s main thread (was `'sampled30'`, 6×5 s, 2.8 s budget) |
| `duration` | s | track length |
| `energyMean` | 0..1 | mean perceived energy (loudness + spectral activity) over audible seconds — **song character, not a relative level** |
| `energyPeak` | 0..1 | 95th-percentile 1 s perceived energy (same flux-blended scale as `energyMean`) |
| `energyP10`, `energyP50`, `energyP90` | 0..1 | **canonical relative-loudness anchors.** Percentiles of audible 1 s RMS loudness. Scale (beta5): `songLoudness` = −70 dBFS → 0, 0 dBFS → 1 (was −30..−8 `perceivedLoudness`, which floored quiet files). Full mode uses analysis 1 s RMS; sampled30 uses the whole-song coarse 1 s RMS pass. **Not the same number as energyMean** (that one also blends spectral flux). |
| `dynamics` | 0..1 | loud vs quiet spread (0 = flat/brickwalled, 1 = wide) |
| `aggression` | 0..1 | distortion/noisiness + brightness + loudness + compression + flux; orchestral-martial floor 0.58+ |
| `danceability` | 0..1 | pulse clarity (full + low band), onset rate, tempo fit |
| `tempo` | BPM | autocorrelation tempo, folded to 70–180 |
| `genre` | GenreFamily | `explicit ID3/styles/fantasy` family if any, else audio lean (`rock`,`noise`,`soundtrack`,`electronic`,`folk`,`hiphop`,`pop`,`indie`) |
| `genreConf` | 0..1 | 0.9 ID3, 0.75 styles/fantasy, ~0.38–0.6 audio-only |
| `genreSource` | `'id3'`\|`'styles'`\|`'fantasy'`\|`'scan'` | |
| `genreAudio` | GenreFamily | audio-only lean (cross-check) |
| `vibe` | `'aggressive'`\|`'upbeat'`\|`'peaceful'`\|`'tense'`\|`'warm'` | **song character — lock style from this** |
| `vibeConf` | 0..1 | margin between top two vibe scores |
| `vibeScores` | `{aggressive, upbeat, peaceful, tense}` 0..1 | raw scores |
| `ladder` | live ladder name | `aggressive→aggressive`, `upbeat→warm`, `warm→warm`, `peaceful→peaceful`, `tense→tense` |
| `orchestralMartial` | bool | Clash-class: heavy low end, dense mids, no regular kick grid |
| `calm`, `pulse`, `pulseLow`, `brightness`, `noisiness`, `onsetRate`, `martialScore` | 0..1 / per s | diagnostics |
| `firstStrongAt` | s \| null | start of first `strong` section |
| `sections[]` | `{start, end, energy, label, strong, loudness}` | start/end in s; `label` ∈ `intro`\|`mid`\|`peak`\|`quiet`\|`outro`; `strong` = energy ≥ max(0.42, 0.82×peak) (0.9× in sampled mode); **`loudness`** = that section's mean RMS loudness mapped through `energyP10..energyP90` → 0..1 |
| `elapsedMs`, `decodeMs`, `analyzedSeconds`, `version` | | timing / provenance (`songscan-mood3-1`) |

There is no `scan.loudness` object — use `energyP10` / `energyP50` / `energyP90`.

Suggested Scene use: `vibe` + `storyRead` pick the style at 0 s. `sections[].loudness` and live `sectionLoudness` drive quiet vs loud `compMode` (0 ≈ this song's quiet floor, 1 ≈ this song's loud ceiling). `genre` feeds the genre packs.

#### 2. Live frame — listening + confidence + section loudness

Frame root (also mirrored on `frame.moment` / `vibe.moment` as `listening`, `listenProgress`, `genreConfidence`, `vibeConfidence`, `genreFamily`, **`sectionLoudness`**, **`sectionLoudnessSource`**):

| Field | Type | Meaning |
|---|---|---|
| `listening` | bool | **true = don't commit a style from live genre/vibe yet.** Always `false` when a song scan is loaded (`scanReady`). |
| `liveListening` | bool | live analyzer's own state, regardless of scan |
| `listenProgress` | 0..1 | live listening progress (1 when done) |
| `listenReason` | `null`\|`'time'`\|`'strong-section'` | why live listening ended: 18 s of non-silent audio, or ≥1.5 s sustained strong section |
| `scanReady` | bool | a song scan seeded this analyzer |
| `scanVibe` | string\|null | `scan.vibe` |
| `genreConfidence` | 0..1 | max(scan.genreConf, explicit 0.9/0.75, live 0.15→1 ramp) |
| `vibeConfidence` = `vibe.confidence` | 0..1 | max(scan.vibeConf, live ramp) |
| `genreFamily` | GenreFamily | explicit > sustained spoken > scan.genre > live lean. **`'unknown'` while `listening` with no explicit tag** |
| `genreFamilyProvisional` | GenreFamily | the internal live family (what drives roles/pin), even while listening |
| `genreHint` / `genreHintProvisional` | hint | `'unknown'` while `listening`; scan-derived while live is listening but scan present |
| `genreSource` | `'id3'`\|`'styles'`\|`'fantasy'`\|`'scan'`\|`'audio'`\|`'listening'`\|`'none'` | |
| `vibe.listening`, `vibe.provisional` | bool | = `listening` |
| `vibe.speechLikeRaw` | 0..1 | speech-likeness before the spoken gate (HUD) |
| **`sectionLoudness`** | 0..1 | **per-song relative loudness.** 1.5 s mean-square-smoothed RMS, dB-mapped (−30→0, −8→1), then `clamp01((E − p10) / max(0.06, p90 − p10))`. With a scan, p10/p90 are `scan.energyP10` / `scan.energyP90`. |
| **`sectionLoudnessSource`** | `'scan'`\|`'live'` | `'scan'` when energyP10/P90 are present; otherwise a rolling 60 s of 1 s live energies (mic / scan-failed). Prefer `'scan'` for `compMode`. |

Rules:
- **Spoken gate:** `spoken` needs speech-like > 0.48 held ≥ 5 s (≥ 8 s if the scan says the song isn't spoken). Until then `vibe.speechLike/spoken` are capped at 0.40.
- **Scan prior while live listening:** the ladder can't drop below `scan.ladder`; `vibe.dominant` is lifted to the scan's character. Escalation is free. `softClear` and the pin still win.
- Unchanged: `pinArmed / martial / orchestralMartial / softClear / hardOnly` (frame root + vibe + moment), `frame.spectrum === null`. Relative loudness does not feed the pin.
- `resetHardState()` (called on Generate) resets listening and the loudness smoothers (not the scan), and seeds the ladder from `scan.ladder` when a scan is loaded.

Mapping helper (shared): `relativeLoudness(energy, p10, p90)` in `js/audio/songScan.js`.

Harnesses: /workspace/light-show-qa/harness/{songscan-harness.mjs, live-analyzer-harness.mjs, scan-browser-run.mjs}.

### `loudnessCeiling` (beta5 must-fix #5, Gymnopedie 0 dB was going loud; **beta5b soft knee**)
- Scan field `loudnessCeiling` (0.62..1). It's 1 unless the song is clearly soft and not heavy: `ember < 0.4` → `1 - 0.38*clamp01((soft-0.6)/0.3)`. Both inputs are gain-invariant, so the ceiling doesn't change with file level.
- Applied in BOTH `sections[].loudness` (`songScan.js`) and live `sectionLoudness` (`analyzer.js`, scan source only) via `applyLoudnessCeiling(L, ceil)`:
  - **beta5 (wrong):** `L * ceil`, which dropped quiet/mid values ~38% on Night Owl, Gymnopedie and Carefree and flattened cozy builds (Scene quiet-side intensity is `rel/0.66`).
  - **beta5b:** soft knee `L <= 0.5 ? L : 0.5 + (L - 0.5) * (ceil - 0.5) / 0.5`. Values at or below 0.5 are unchanged; peaks still land at the ceiling (0.62), under Scene's loud line (0.75).
- Effect: Gymnopedie / Carefree / Night Owl never reach a loud `compMode`. Chaos stays on the quiet-side formula (max ~0.09; measured Gymnopedie chaos <= 0.1). Clegg and other songs with `ceil=1` are unchanged and keep their peaks. Riley (~0.77–0.83) and Josh (~0.97–1) can still touch loud. Heavy/close/pop/funk stay at 1.
- **Scene Director note:** composition.js is untouched. Only the loudness signal it reads is kneed, not multiplied, for soft songs.
