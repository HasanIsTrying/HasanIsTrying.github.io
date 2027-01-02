// Works out which language a song is in, and keeps one playlist per language.
//  1. The letters of the title and artist: Arabic or Hebrew letters settle it.
//  2. The lyrics from lrclib.net, a free public lyrics database. Only the artist and title are sent.
//  3. Lyrics in more than one language, or none found: the language of most of the artist's songs.
// What the person chooses by hand always wins.
import { lib } from './library.js';
import { log } from './player.js';

export const LANGUAGES = { ar: 'Arabic', en: 'English', es: 'Spanish', he: 'Hebrew', de: 'German' };
const SITE = 'https://lrclib.net/api/search?', GAP = 1000;

// Everyday words that turn up in nearly every lyric of a language. The last four are here so
// those songs aren't mistaken for one of the others.
const WORDS = Object.fromEntries(Object.entries({
  en: "the you i and to a me my in it of your on that is we don't i'm be all with for know so what no can but like just this now when love it's",
  de: 'ich und du die der das nicht ist es ein in mich dich mir wir so auf zu was den mit wenn wie nur dir auch bin hab noch eine aber im sie war',
  es: 'que de no y la el en me te tu mi yo es se un lo con por una los como si para quiero más amor pero cuando las esta sin ti soy',
  fr: "je de la le tu et les pas que un des est dans en moi mon pour on toi qui ne une me ma sur j'ai c'est plus mais",
  it: 'che di non e la il un mi ti per sei è una con io se ma come le tu più del questo amore sono ho nel',
  pt: 'que não eu de você o e a me um é se meu pra no com na por mais do uma minha te vai tudo quando',
  tr: 'bir ve bu ben sen beni seni ne de da için gibi yok var her çok aşk benim senin mi ama kadar'
}).map(([k, v]) => [k, new Set(v.split(' '))]));
const LETTERS = { he: /[\u0590-\u05ff]/g, ar: /[\u0600-\u06ff\u0750-\u077f]/g, ru: /[\u0400-\u04ff]/g, el: /[\u0370-\u03ff]/g, ko: /[\uac00-\ud7af]/g, ja: /[\u3040-\u30ff]/g, hi: /[\u0900-\u097f]/g };

// The language when the letters alone give it away
export function alphabet(text) {
  const all = (text.match(/\p{L}/gu) ?? []).length;
  for (const [code, letters] of Object.entries(LETTERS)) {
    const n = (text.match(letters) ?? []).length;
    if (!n || n < 0.6 * all) continue;
    return code === 'ar' && (text.match(/[پچژگ]/g) ?? []).length >= Math.max(2, 0.02 * n) ? 'fa' : code;
  }
  return null;
}
const wordsOf = text => text.toLowerCase().replace(/’/g, "'").match(/\p{L}+(?:'\p{L}+)?/gu) ?? [];

// Returns { code, mixed }. "code" is the main language, or null when the text is too short or unfamiliar.
export function ofLyrics(text) {
  const lines = text.split('\n').map(l => ({ letters: alphabet(l), words: wordsOf(l) })).filter(l => l.words.length);
  const latin = lines.filter(l => !l.letters), hits = (words, code) => words.filter(w => WORDS[code].has(w)).length;
  const all = latin.flatMap(l => l.words), ranked = Object.keys(WORDS).map(c => [hits(all, c), c]).sort((a, b) => b[0] - a[0]);
  const known = all.length && ranked[0][0] >= 0.15 * all.length ? ranked[0][1] : null;
  const count = {};
  for (const l of lines) {
    let code = l.letters;
    if (!code && known) {
      // A line counts for another language only when that one clearly fits better
      const best = Object.keys(WORDS).map(c => [hits(l.words, c), c]).sort((a, b) => b[0] - a[0])[0];
      if (best[0] >= 2) code = hits(l.words, known) >= 0.6 * best[0] ? known : best[1];
    }
    if (code) count[code] = (count[code] ?? 0) + l.words.length;
  }
  const order = Object.entries(count).sort((a, b) => b[1] - a[1]), total = order.reduce((n, x) => n + x[1], 0);
  if (total < 15) return { code: null, mixed: false };
  return { code: order[0][0], mixed: order[0][1] < 0.75 * total };
}

/* ---------- comparing names ---------- */
const FEATURE = /\s*[([]?\b(?:feat|ft|featuring)\b\.?\s+[^)\]-]*[)\]]?/gi;
export const plain = s => (s ?? '').replace(FEATURE, ' ').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function alike(a, b) {
  a = plain(a); b = plain(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length);
}
const names = s => (s ?? '').replace(/\b(?:feat|ft|featuring)\b\.?/gi, ',').split(/,|&|;|\/|\s+x\s+|\band\b/i).map(x => x.trim()).filter(Boolean);
const sameArtist = (a, b) => Math.max(alike(a, b), ...names(a).slice(0, 1).flatMap(x => names(b).map(y => alike(x, y))));
const mainArtist = song => song.artist === 'Unknown artist' ? '' : names(song.artist)[0] ?? '';

/* ---------- lrclib.net ---------- */
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
class Offline extends Error {}
let asked = 0, named = true;
async function ask(query) {
  for (let tries = 0; tries < 3; tries++) {
    await sleep(Math.max(0, asked + GAP - Date.now()));
    asked = Date.now();
    let reply;
    try {
      reply = await fetch(SITE + new URLSearchParams(query), named ? { headers: { 'Lrclib-Client': 'MusicPlayer (https://hasanistrying.github.io/music/)' } } : {});
    } catch (e) {
      if (!named || !navigator.onLine) throw new Offline(e.message);
      named = false;            // the browser may refuse the extra header
      continue;
    }
    if (reply.status === 429 || reply.status === 503) {
      const wait = Number(reply.headers.get('Retry-After')) || (reply.status === 429 ? 60 : 2);
      await sleep(wait * 1000 * (1 + Math.random() * 0.3));
      continue;
    }
    if (reply.status === 400) return [];
    if (!reply.ok) throw new Offline(`lrclib.net answered ${reply.status}`);
    return reply.json();
  }
  throw new Offline('lrclib.net is busy');
}

async function lyricsOf(song) {
  const artist = mainArtist(song), title = song.title.replace(FEATURE, ' ').replace(/[([].*?[)\]]/g, '').trim() || song.title;
  if (!artist) return null;
  let best = null, top = 0.8;
  for (const r of await ask({ artist_name: artist, track_name: title })) {
    let score = Math.min(sameArtist(artist, r.artistName), alike(title, (r.trackName ?? '').replace(/[([].*?[)\]]/g, '')));
    if (song.duration && Math.abs((r.duration ?? 0) - song.duration) > 12) score -= 0.1;
    if ((r.plainLyrics || r.instrumental) && score >= top && (!best || score > top)) { best = r; top = score; }
  }
  return best;
}

// The language of most of the artist's songs: first by the lyrics database, else by the songs on this phone
async function ofArtist(song) {
  const artist = mainArtist(song), key = plain(artist);
  if (!key) return null;
  const letters = alphabet(artist);
  if (letters) return letters;
  const most = (votes, least) => {
    const order = Object.entries(votes).sort((a, b) => b[1] - a[1]), total = order.reduce((n, x) => n + x[1], 0);
    return order.length && order[0][1] >= least && order[0][1] > total / 2 ? order[0][0] : null;
  };
  const cache = lib.data.artists ??= {};
  if (!(key in cache)) {
    const seen = new Set(), votes = {};
    for (const r of await ask({ q: artist })) {
      const title = plain(r.trackName);
      if (!r.plainLyrics || seen.has(title) || sameArtist(artist, r.artistName) < 0.85) continue;
      seen.add(title);
      const { code, mixed } = ofLyrics(r.plainLyrics);
      if (code && !mixed) votes[code] = (votes[code] ?? 0) + 1;
    }
    cache[key] = most(votes, 2);
  }
  if (cache[key]) return cache[key];
  const here = {};
  for (const s of lib.data.songs) if (s !== song && s.language && !['check', 'none'].includes(s.language) && s.languageBy !== 'artist' && plain(mainArtist(s)) === key) here[s.language] = (here[s.language] ?? 0) + 1;
  return most(here, 1);
}

async function detect(song) {
  const letters = alphabet(`${song.title} ${song.artist}`) ?? alphabet(song.title);
  if (letters) return [letters, 'letters'];
  const found = await lyricsOf(song);
  if (found?.instrumental) return ['none', 'instrumental'];
  const { code, mixed } = ofLyrics(found?.plainLyrics ?? '');
  if (code && !mixed) return [code, 'lyrics'];
  const artist = await ofArtist(song);
  if (artist) return [artist, 'artist'];
  return code ? [code, 'lyrics'] : ['check', ''];
}

/* ---------- the playlists ---------- */
export const sorting = { left: 0, running: false, offline: false, onChange() {} };
export const unsorted = () => lib.data.songs.filter(s => s.language === 'check');

export function updatePlaylists() {
  return lib.receive(Object.entries(LANGUAGES).map(([code, name]) => ({ key: `language:${code}`, name, songs: lib.data.songs.filter(s => s.language === code).map(s => s.id) })));
}

let paused = () => false;
export const pauseWhile = f => { paused = f; };
export async function sortSongs() {
  if (sorting.running) return;
  sorting.running = true; sorting.offline = false;
  let done = 0;
  try {
    for (;;) {
      const waiting = lib.data.songs.filter(s => !s.language);
      sorting.left = waiting.length;
      if (!waiting.length) break;
      if (paused()) { await sleep(500); continue; }
      const song = waiting[0], before = `${song.title}|${song.artist}`;
      const [code, by] = await detect(song);
      // The person may have deleted, renamed or labelled it meanwhile
      if (lib.song(song.id) !== song || song.language || `${song.title}|${song.artist}` !== before) continue;
      song.language = code; song.languageBy = by;
      if (++done % 10 === 0 && !paused()) await updatePlaylists();
      sorting.left--;
      sorting.onChange();
    }
  } catch (e) {
    sorting.offline = true;
    log(`Languages stopped: ${e.message}`);
  }
  // Songs that stayed unclear can follow what is now known about their artist
  for (const s of unsorted()) { const code = await ofArtist(s).catch(() => null); if (code) { s.language = code; s.languageBy = 'artist'; } }
  if (done) { await updatePlaylists(); log(`Languages: ${done} checked, ${unsorted().length} unclear`); }
  sorting.running = false;
  sorting.onChange(done);
}

export async function choose(id, code) {
  const song = lib.song(id), key = plain(mainArtist(song));
  song.language = code; song.languageBy = 'you';
  let more = 0;
  if (code !== 'none' && key) for (const s of unsorted()) if (plain(mainArtist(s)) === key) { s.language = code; s.languageBy = 'artist'; more++; }
  await updatePlaylists();
  return more;
}
export function tryAgain() {
  for (const s of unsorted()) delete s.language;
  lib.data.artists = {};
  return sortSongs();
}
