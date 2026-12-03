/**
 * Song identity: ID3 tags via jsmediatags CDN + filename "Artist - Title" fallback.
 * Cleans YouTube/streaming junk from titles before lyrics search.
 */
const JSMEDIATAGS_CDN =
  'https://cdnjs.cloudflare.com/ajax/libs/jsmediatags/3.9.5/jsmediatags.min.js';

let _tagsScriptPromise = null;

/** Junk suffixes / parentheticals common on downloads & YT rips */
const TITLE_JUNK_RE = /\s*[\(\[\{]\s*(?:official\s*(?:music\s*)?(?:audio|video|mv|lyric\s*video|lyrics?|visuali[sz]er|audio\s*video)?|lyrics?|lyric\s*video|audio|video|mv|hd|hq|4k|8k|remaster(?:ed)?|explicit|clean\s*version|radio\s*edit|live(?:\s*\d{4})?|visuali[sz]er|with\s*lyrics?|karaoke|instrumental|slowed(?:\s*&\s*reverb)?|sped\s*up|nightcore|topic|full\s*(?:song|version)|original\s*(?:mix|version))\s*[\)\]\}]\s*/gi;

const TITLE_JUNK_DASH_RE = /\s*[-–—|]\s*(?:official\s*(?:music\s*)?(?:audio|video|mv|lyric\s*video|lyrics?)|lyrics?|lyric\s*video|audio\s*only|visuali[sz]er|hd|hq|4k|remaster(?:ed)?)\s*$/gi;

const FEAT_RE = /\s*[\(\[\{]?\s*(?:feat\.?|ft\.?|featuring)\s+([^\)\]\}]+)\s*[\)\]\}]?\s*/gi;

/**
 * Strip streaming/YouTube junk from a track title.
 * Keeps meaningful feat. artists when present.
 * @param {string} title
 * @returns {string}
 */
export function cleanTitle(title = '') {
  let t = String(title || '').trim();
  if (!t) return '';
  t = t.replace(TITLE_JUNK_RE, ' ');
  t = t.replace(TITLE_JUNK_DASH_RE, '');
  // Normalize feat. — drop the parenthetical for search (LRCLIB often omits it)
  t = t.replace(FEAT_RE, ' ');
  t = t
    .replace(/[_\.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|]+|[\s\-–—|]+$/g, '')
    .trim();
  return t;
}

/**
 * Clean artist name: collapse feat. chains, strip junk.
 * @param {string} artist
 * @returns {string}
 */
export function cleanArtist(artist = '') {
  let a = String(artist || '').trim();
  if (!a) return '';
  a = a.replace(TITLE_JUNK_RE, ' ');
  // Keep primary artist before feat./ft./&
  const featSplit = a.split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i);
  a = featSplit[0] || a;
  // "Artist1, Artist2" → keep first for search (still searchable)
  if (/,/.test(a) && a.split(',').length > 2) {
    a = a.split(',')[0];
  }
  a = a
    .replace(/[_\.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|]+|[\s\-–—|]+$/g, '')
    .trim();
  return a;
}

function loadJsMediaTags() {
  if (typeof window !== 'undefined' && window.jsmediatags) {
    return Promise.resolve(window.jsmediatags);
  }
  if (_tagsScriptPromise) return _tagsScriptPromise;
  _tagsScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-jsmediatags]');
    if (existing && window.jsmediatags) {
      resolve(window.jsmediatags);
      return;
    }
    const s = document.createElement('script');
    s.src = JSMEDIATAGS_CDN;
    s.async = true;
    s.dataset.jsmediatags = '1';
    s.onload = () => {
      if (window.jsmediatags) resolve(window.jsmediatags);
      else reject(new Error('jsmediatags failed to load'));
    };
    s.onerror = () => reject(new Error('jsmediatags CDN blocked'));
    document.head.appendChild(s);
  });
  return _tagsScriptPromise;
}

/**
 * Parse "Artist - Title" / "Artist – Title" / "Artist — Title" from a filename.
 */
export function parseFilename(name = '') {
  const base = String(name)
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^\d{1,3}[\s._-]+/, '')
    .replace(/[_\.]+/g, ' ')
    .trim();
  const parts = base.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    return {
      artist: cleanArtist(parts[0]),
      title: cleanTitle(parts.slice(1).join(' - '))
    };
  }
  return { artist: '', title: cleanTitle(base) };
}


/* beta4: native ID3 genre reader. jsmediatags (CDN) drops the genre on ID3v2.2 files (3-char frames: TCO),
 * returns "(17)" style numerics, and is skipped entirely when the CDN is blocked/offline. Those files then carry
 * no genre and a metal tag never reached the style picker. This reads TCON/TCO (v2.2/2.3/2.4) and the ID3v1 byte. */
const ID3V1_GENRES = ['Blues','Classic Rock','Country','Dance','Disco','Funk','Grunge','Hip-Hop','Jazz','Metal','New Age','Oldies','Other','Pop','R&B','Rap','Reggae','Rock','Techno','Industrial','Alternative','Ska','Death Metal','Pranks','Soundtrack','Euro-Techno','Ambient','Trip-Hop','Vocal','Jazz+Funk','Fusion','Trance','Classical','Instrumental','Acid','House','Game','Sound Clip','Gospel','Noise','AlternRock','Bass','Soul','Punk','Space','Meditative','Instrumental Pop','Instrumental Rock','Ethnic','Gothic','Darkwave','Techno-Industrial','Electronic','Pop-Folk','Eurodance','Dream','Southern Rock','Comedy','Cult','Gangsta','Top 40','Christian Rap','Pop/Funk','Jungle','Native American','Cabaret','New Wave','Psychedelic','Rave','Showtunes','Trailer','Lo-Fi','Tribal','Acid Punk','Acid Jazz','Polka','Retro','Musical','Rock & Roll','Hard Rock','Folk','Folk-Rock','National Folk','Swing','Fast Fusion','Bebob','Latin','Revival','Celtic','Bluegrass','Avantgarde','Gothic Rock','Progressive Rock','Psychedelic Rock','Symphonic Rock','Slow Rock','Big Band','Chorus','Easy Listening','Acoustic','Humour','Speech','Chanson','Opera','Chamber Music','Sonata','Symphony','Booty Bass','Primus','Porn Groove','Satire','Slow Jam','Club','Tango','Samba','Folklore','Ballad','Power Ballad','Rhythmic Soul','Freestyle','Duet','Punk Rock','Drum Solo','A capella','Euro-House','Dance Hall','Goa','Drum & Bass','Club-House','Hardcore Techno','Terror','Indie','BritPop','Negerpunk','Polsk Punk','Beat','Christian Gangsta Rap','Heavy Metal','Black Metal','Crossover','Contemporary Christian','Christian Rock','Merengue','Salsa','Thrash Metal','Anime','JPop','Synthpop'];
function id3Text(bytes, enc) {
  try {
    if (enc === 1 || enc === 2) {
      let b = bytes, le = enc === 1;
      if (enc === 1 && b.length >= 2) { if (b[0] === 0xff && b[1] === 0xfe) { b = b.subarray(2); le = true; } else if (b[0] === 0xfe && b[1] === 0xff) { b = b.subarray(2); le = false; } }
      return new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(b).replace(/\0+$/g, '').trim();
    }
    return new TextDecoder(enc === 3 ? 'utf-8' : 'latin1').decode(bytes).replace(/\0+$/g, '').trim();
  } catch (_) { return ''; }
}
export function normalizeGenre(raw) {
  let g = String(raw || '').replace(/\0/g, ' ').trim();
  if (!g) return '';
  // "(17)", "(17)Rock", "(9)(131)", "17"
  const names = [];
  g = g.replace(/\((\d{1,3})\)/g, (_, d) => { const n = ID3V1_GENRES[+d]; if (n) names.push(n); return ' '; }).trim();
  if (/^\d{1,3}$/.test(g)) { const n = ID3V1_GENRES[+g]; return n || ''; }
  g = g.replace(/\s+/g, ' ').trim();
  return (g ? [g, ...names.filter((x) => x.toLowerCase() !== g.toLowerCase())] : names).join(' / ');
}
export async function readNativeGenre(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    let genre = '';
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) { // "ID3"
      const ver = head[3];
      const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
      const len = Math.min(size, 4 * 1024 * 1024);
      const buf = new Uint8Array(await file.slice(10, 10 + len).arrayBuffer());
      let o = 0;
      if (ver >= 3 && (head[5] & 0x40) && buf.length > 4) { // extended header
        const es = ver === 4 ? (((buf[0] & 0x7f) << 21) | ((buf[1] & 0x7f) << 14) | ((buf[2] & 0x7f) << 7) | (buf[3] & 0x7f)) : ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) + 4;
        o = Math.min(buf.length, es);
      }
      const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
      while (o + hdr <= buf.length) {
        const id = String.fromCharCode(...buf.subarray(o, o + idLen));
        if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
        let fs;
        if (ver === 2) fs = (buf[o + 3] << 16) | (buf[o + 4] << 8) | buf[o + 5];
        else if (ver === 4) fs = ((buf[o + 4] & 0x7f) << 21) | ((buf[o + 5] & 0x7f) << 14) | ((buf[o + 6] & 0x7f) << 7) | (buf[o + 7] & 0x7f);
        else fs = ((buf[o + 4] << 24) | (buf[o + 5] << 16) | (buf[o + 6] << 8) | buf[o + 7]) >>> 0;
        if (!fs || o + hdr + fs > buf.length) break;
        if (id === 'TCON' || id === 'TCO') {
          const body = buf.subarray(o + hdr, o + hdr + fs);
          genre = id3Text(body.subarray(1), body[0]);
          break;
        }
        o += hdr + fs;
      }
    }
    if (!genre && file.size > 128) { // ID3v1 tail
      const tail = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
      if (tail[0] === 0x54 && tail[1] === 0x41 && tail[2] === 0x47 && tail[127] < ID3V1_GENRES.length) genre = ID3V1_GENRES[tail[127]];
    }
    return normalizeGenre(genre);
  } catch (_) { return ''; }
}

function readId3(file) {
  return loadJsMediaTags()
    .then(
      (jsmediatags) =>
        new Promise((resolve) => {
          const timer = setTimeout(() => resolve(null), 6000);
          try {
            jsmediatags.read(file, {
              onSuccess(tag) {
                clearTimeout(timer);
                const t = tag?.tags || {};
                resolve({
                  artist: (t.artist || t.albumartist || '').trim(),
                  title: (t.title || '').trim(),
                  album: (t.album || '').trim(),
                  genre: normalizeGenre(t.genre || '')
                });
              },
              onError() {
                clearTimeout(timer);
                resolve(null);
              }
            });
          } catch {
            clearTimeout(timer);
            resolve(null);
          }
        })
    )
    .catch(() => null);
}

export class SongIdentity {
  constructor() {
    this.artist = '';
    this.title = '';
    this.album = '';
    this.genre = '';
    this.source = 'none'; // id3 | filename | manual | none
    this.status = 'idle'; // idle | identifying | ready | needs_manual
    this.fileName = '';
  }

  reset() {
    this.artist = '';
    this.title = '';
    this.album = '';
    this.genre = '';
    this.source = 'none';
    this.status = 'idle';
    this.fileName = '';
  }

  setManual(artist, title) {
    this.artist = cleanArtist(artist);
    this.title = cleanTitle(title);
    this.source = 'manual';
    this.status = this.artist || this.title ? 'ready' : 'needs_manual';
    return this.get();
  }

  /**
   * Identify from uploaded File. Prefers ID3; falls back to filename.
   * @param {File} file
   */
  async identifyFromFile(file) {
    this.reset();
    if (!file) return this.get();
    this.fileName = file.name || '';
    this.status = 'identifying';

    const fromName = parseFilename(file.name || '');
    let fromTags = null;
    try {
      fromTags = await readId3(file);
    } catch {
      fromTags = null;
    }

    // beta4: genre must survive a jsmediatags miss (v2.2 TCO, CDN blocked) and tag-less title/artist files
    let nativeGenre = '';
    try { nativeGenre = await readNativeGenre(file); } catch { nativeGenre = ''; }
    if (fromTags?.title || fromTags?.artist) {
      this.artist = cleanArtist(fromTags.artist || fromName.artist || '');
      this.title = cleanTitle(fromTags.title || fromName.title || '');
      this.album = (fromTags.album || '').trim();
      this.genre = (fromTags.genre || nativeGenre || '').trim();
      this.source = 'id3';
    } else {
      this.artist = fromName.artist || '';
      this.title = fromName.title || '';
      this.genre = (fromTags?.genre || nativeGenre || '').trim();
      this.source = fromName.artist || fromName.title ? 'filename' : 'none';
    }

    if (!this.artist || !this.title) {
      this.status = 'needs_manual';
    } else {
      this.status = 'ready';
    }
    return this.get();
  }

  get() {
    return {
      artist: this.artist,
      title: this.title,
      album: this.album,
      genre: this.genre,
      source: this.source,
      status: this.status,
      fileName: this.fileName,
      label: this.artist && this.title
        ? `${this.artist} — ${this.title}`
        : this.title || this.artist || this.fileName || ''
    };
  }
}
