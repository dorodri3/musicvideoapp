# LIGHT SHOW — Beta notes (beta2)

Phone "dream visualizer": pick a song, the app reads the audio (and lyrics if it can find them), locks ONE visual
style for the whole song, and plays a head-movie — calm in the quiet parts, chaotic in the loud parts.

## What a beta tester does
1. Open the link on a phone (Chrome on Android, Safari on iPhone). Hard-refresh once after an update.
2. **Upload song** (any mp3 / m4a / wav you own) — or **Microphone** for music playing nearby.
3. Wait for "Lyrics found" / "Instrumental" (a few seconds), optionally type what you imagine, tap **Generate show**.
4. Tap the screen if the phone asks before playback starts. **Fullscreen** / rotate for the LED-wall feel. **Exit** to stop.

There is no mood/style picker on purpose: the style is chosen automatically from the song (Auto only).

## How it runs (hosting facts)
- **Fully static.** `index.html` + `js/` + `css/` + `assets/` — no server code, no database, no accounts, no API keys.
  `scripts/serve.py` is only a local dev server (adds `Cache-Control: no-cache` so `?v=` bumps never strand a phone on old
  modules). Any static HTTPS host works.
- **HTTPS is required** for the Microphone mode (browsers block the mic on plain http) — every hosting option below is HTTPS.
- **Third-party calls from the browser** (no proxy needed — both send CORS headers):
  - `https://lrclib.net/api/search` — lyrics lookup (sends artist + title only).
  - `https://cdnjs.cloudflare.com` — `jsmediatags` to read the song's ID3 tags.
  If either is down the app still runs (paste lyrics / type artist + title).
- **Cache-busting:** every module import and the `index.html` script/link tags carry `?v=<tag>`
  (`python3 scripts/tag-imports.py <tag>`). Painted plates carry `VER` in `js/viz/artPlates.js`.

## Privacy (what leaves the phone)
- The song file **never leaves the device**: decoding, the pre-scan and the visuals all run locally in the browser.
- Only **artist + title** go to LRCLIB to look up lyrics. Nothing is sent to us. There is no analytics.
- `localStorage` on the device keeps: per-song lyrics/fantasy text you entered (`lightshow_profile_*`) and the
  device's settled render quality (`lightshow.quality.v1`). No cookies.

## Public beta (planned)
- Planned address (not live until after Works Tester sign-off and a GitHub Pages enable): `https://dorodri3.github.io/musicvideoapp/`
- A small LRCLIB credit and disclaimer sit at the bottom of the setup screen (not over the show).
- **Send feedback** appears on that same footer once a Google Form URL is pasted into `FEEDBACK_URL` in `js/config.js`. Until then the link is hidden.

## Known limits (beta)
- Song ID is ID3 tags / filename only (no audio fingerprinting). Lyrics depend on LRCLIB having the song.
- Instrument/vocal detection is heuristic (no stem separation).
- No video export / sharing (by design for now — also keeps us clear of redistributing music).
- Landscape works but crops the floor of some worlds; portrait is the primary layout.
- Render quality auto-adapts: heavy styles start at a device-remembered quality (first run 0.6) and climb if the phone
  has headroom, so the first loud seconds stay smooth.

## If something breaks
- A banner appears if the app can't start (old browser / blocked network). Reload; use recent Chrome or Safari.
- Status line under **Generate** shows upload / lyrics / scan problems in plain words.
- Testers: note phone model + browser + song + what you saw (screenshot/video) and when (mm:ss into the song).

## beta1 changes (from signed-off mood4)
- Cozy porch is alive: swaying, softly flickering lantern; curtains drifting in a breeze; steam from the mug;
  breathing string lights. The dreamer now **sits in the armchair under the blanket** (never walks, never stands on a bench).
- Heavy (Clash / NIN) intros no longer start at ~20fps: faster quality governor + device-remembered start quality + plate
  pre-decode.
- Loud choruses are song-relative: a scan section that is strong and loud on the song's own scale (Cullah's middle chorus)
  now goes loud; quiet sections still need the live level to earn it.
- Boot guard banner, privacy line on setup, this file.

## beta2 changes
- Setup footer: LRCLIB credit + personal/non-commercial disclaimer (privacy line unchanged).
- "Send feedback" link, driven from `FEEDBACK_URL` in `js/config.js` — hidden until that URL is set.
- No analytics.
- GitHub Pages prep: `.nojekyll`, trailing-slash redirect for the `/musicvideoapp/` subpath, `APP_BASE` for offline lyrics, `scripts/sync-to-push.py` exclude list. Not deployed from this tag.
