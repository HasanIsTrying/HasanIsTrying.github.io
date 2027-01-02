// The Suggested playlist: 30 songs the person may like, found by their song server from what they
// play most. It renews itself every week. The songs play from the server and aren't saved here,
// until the person keeps one. Skipping one early, or "No", takes it out, and it never comes back.
import { lib } from './library.js';
import * as pi from './server.js';
import { player, log } from './player.js';
import { addFetched, covers, TYPES } from './importer.js';
import { readTags } from './tags.js';
import { plain } from './lang.js';

export const SUGGESTED = 'suggested', NAME = 'Suggested';
const KNOWN = 10, NEW = 20, SEEDS = 10, WEEK = 7 * 24 * 3600e3, RETRY = 3 * 3600e3;
export const finding = { now: false, share: 0, known: 0, note: '' };
export const hooks = { changed() {}, kept() {} };
const keeping = new Set();
export const isKeeping = id => keeping.has(id);

/* ---------- comparing songs ---------- */
// "Song (feat. X) [Radio Edit]" and "Song" are the same song
const core = title => plain(title.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s(feat|ft)\b.*$/i, ' ')) || plain(title);
const people = artist => (artist ?? '').split(/,|&|\||;|\/|\b(?:feat|ft|featuring|x|and)\b\.?/i).map(plain).filter(x => x && x !== 'unknown artist');
const mark = s => `${core(s.title)}|${people(s.artist)[0] ?? ''}`;

// Everything on this phone, and everything suggested before
function memory() {
  const titles = new Map(), artists = new Map(), tried = new Set(lib.data.tried);
  const add = s => {
    const who = people(s.artist), c = core(s.title);
    titles.set(c, [...(titles.get(c) ?? []), who]);
    for (const a of who) artists.set(a, [...(artists.get(a) ?? []), s.duration || 0]);
  };
  for (const s of [...lib.data.songs, ...lib.data.tries]) add(s);
  return {
    add,
    knows: s => people(s.names ?? s.artist).some(a => artists.has(a)),
    has(s) {
      if (tried.has(s.id) || tried.has(mark(s))) return true;
      const who = people(s.names ?? s.artist);
      if ((titles.get(core(s.title)) ?? []).some(t => !t.length || t.some(a => who.includes(a)))) return true;
      // The same title can be spelled two ways, like "Ayami Beek" and "Ayami Bik". The length gives it away
      return who.some(a => (artists.get(a) ?? []).some(d => d && Math.abs(d - s.duration) < 1));
    }
  };
}

/* ---------- finding them ---------- */
const shuffle = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

// The most played songs, at most two by one artist. A few come from further down, so that each
// week starts somewhere else. Until enough was played, other songs fill in.
function seeds() {
  const songs = lib.data.songs.filter(s => !s.sample), worth = s => (s.plays ?? 0) + (s.finished ?? 0) - 2 * (s.skips ?? 0);
  const liked = songs.filter(s => worth(s) > 0).sort((a, b) => worth(b) - worth(a)), picked = [], times = {};
  const take = (list, most) => {
    for (const s of list) {
      if (picked.length >= most) return;
      const who = people(s.artist)[0] ?? '';
      if (picked.includes(s) || times[who] >= 2) continue;
      times[who] = (times[who] ?? 0) + 1;
      picked.push(s);
    }
  };
  take(liked, 7);
  take(shuffle(liked.slice(7, 30)), SEEDS);
  take(shuffle(songs.filter(s => worth(s) === 0)), SEEDS);
  return picked;
}
async function several(list, atOnce, work) {
  const waiting = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (waiting.length) await work(waiting.shift()); }));
}

async function search() {
  const from = seeds(), pool = new Map();
  if (!from.length) throw new Error('Add some songs first.');
  let asked = 0, problem = null;
  await several(from, 3, async seed => {
    try {
      const songs = await pi.similar({ title: seed.title, artist: people(seed.artist).length ? seed.artist : '' });
      songs.forEach((s, n) => {
        const key = mark(s), old = pool.get(key), points = 1.5 - n / songs.length;
        if (old) { old.points += points; if (s.fromAlbum && !old.song.fromAlbum) old.song = s; }
        else pool.set(key, { song: s, points: points + Math.random() * 0.3 });
      });
    } catch (e) { problem = e; }
    step(++asked / from.length * 0.7);
  });
  if (!pool.size) throw problem ?? new Error('Nothing new was found.');

  const mind = memory(), ranked = [...pool.values()].sort((a, b) => b.points - a.points).map(x => x.song).filter(s => !mind.has(s));
  const known = ranked.filter(s => mind.knows(s)), fresh = ranked.filter(s => !mind.knows(s)), chosen = [], times = {};
  const first = s => people(s.names ?? s.artist)[0] ?? '';
  // Takes songs from the top of a list. Music videos are swapped for the album version, without talking in it
  const take = async (list, many, each) => {
    const goal = Math.min(KNOWN + NEW, chosen.length + many);
    while (chosen.length < goal && list.length) {
      const few = [];
      for (let n = 0; n < list.length && few.length < 4;) if ((times[first(list[n])] ?? 0) < each) few.push(...list.splice(n, 1)); else n++;
      if (!few.length) return;
      const songs = await Promise.all(few.map(s => s.fromAlbum ? s : pi.track(s).catch(() => null)));
      for (const s of songs) {
        if (!s || chosen.length >= goal || mind.has(s) || (times[first(s)] ?? 0) >= each) continue;
        times[first(s)] = (times[first(s)] ?? 0) + 1;
        mind.add(s);
        chosen.push(s);
      }
      step(0.7 + 0.3 * chosen.length / (KNOWN + NEW));
    }
  };
  await take(known, KNOWN, 2);
  await take(fresh, NEW, 2);
  // Not enough of one kind: fill up with what there is
  await take(fresh, KNOWN + NEW - chosen.length, 4);
  await take(known, KNOWN + NEW - chosen.length, 6);
  if (!chosen.length) throw new Error('Nothing new was found.');
  return shuffle(chosen);
}
function step(share) { finding.share = Math.max(finding.share, share); finding.known = share; hooks.changed(); }
// Between two steps the bar creeps on a little, so that it never seems stuck
function creep() { finding.share += Math.max(0, Math.min(1, finding.known + 0.15) - finding.share) * 0.05; hooks.changed(); }
const record = ({ id, title, artist, names, duration, ext, album }) => ({ id, title, artist, names, duration, ext, album: album ?? '', stream: true });

// Puts 30 new songs in the playlist. Ones that were listened to stay until the person decides;
// the rest of the old ones go.
export async function suggest() {
  if (finding.now) return 0;
  Object.assign(finding, { now: true, share: 0, known: 0, note: '' });
  hooks.changed();
  const timer = setInterval(creep, 500);
  try {
    const songs = (await search()).map(record), now = player.queue.current;
    const old = lib.data.tries.filter(s => !s.plays && !s.asked && s.id !== now && !keeping.has(s.id)).map(s => s.id);
    lib.data.tries = [...songs, ...lib.data.tries];
    lib.data.tried = [...lib.data.tried, ...songs.flatMap(s => [s.id, mark(s)])].slice(-6000);
    lib.data.suggested = Date.now();
    await lib.save();
    if (old.length) await player.delete(old);
    if (player.queue.source === NAME) player.edit(q => q.renew(lib.data.tries.map(s => s.id)));
    log(`Suggested ${songs.length} songs`);
    loadPictures();
    loadAhead(true).catch(() => {});
    return songs.length;
  } catch (e) {
    finding.note = e.message;
    log(`Suggestions failed: ${e.message}`);
    throw e;
  } finally { clearInterval(timer); finding.now = false; hooks.changed(); }
}

// A web app can't do anything while it is closed, so the week is checked each time it opens
export async function suggestWeekly() {
  const last = Number(localStorage.getItem('mp.suggesttry')) || 0;
  if (!pi.server.address || document.hidden || !navigator.onLine || finding.now || Date.now() - lib.data.suggested < WEEK || Date.now() - last < RETRY) return 0;
  if (lib.data.songs.filter(s => !s.sample).length < 5) return 0;
  try { localStorage.setItem('mp.suggesttry', Date.now()); } catch {}
  return suggest().catch(() => 0);
}

/* ---------- pictures ---------- */
let painting = false;
export async function loadPictures() {
  if (painting || !pi.server.address) return;
  painting = true;
  try {
    await several(lib.data.tries.filter(s => !lib.thumbs.has(s.id)), 3, async s => {
      const [cover, thumb] = await covers(await pi.picture(s).catch(() => null));
      await lib.paint(s.id, cover, thumb).catch(() => {});
      if (thumb) hooks.changed();
    });
  } finally { painting = false; }
}

/* ---------- loading ahead ---------- */
// The server gets all songs of the list ready, so that each starts soon after a tap
export const loads = new Map();        // id -> { state, share, why }, as the server says
const coming = new Map();              // id -> how far a song is that this phone is loading now
export const share = id => coming.get(id) ?? null;
export async function loadAhead(start) {
  const ids = lib.data.tries.map(s => s.id).filter(id => id.startsWith('yt-'));
  if (!ids.length || !pi.server.address) return;
  const states = await pi.states(ids, start ? { start: 1 } : {});
  for (const [id, state] of Object.entries(states)) loads.set(id, state);
}

/* ---------- playing without saving ---------- */
player.stream = async song => {
  const buffer = await pi.download({ ...song, size: 0 }, share => { coming.set(song.id, share); }, player.queue.current === song.id ? 'now' : 'soon').finally(() => coming.delete(song.id));
  // The picture inside the song is larger than the first one
  if (!song.painted) {
    const inside = readTags(new Uint8Array(buffer)).picture;
    if (inside) covers(new Blob([inside])).then(([cover, thumb]) => lib.paint(song.id, cover, thumb)).then(() => { song.painted = true; if (player.queue.current === song.id) player.detailsChanged(); hooks.changed(); }).catch(() => {});
  }
  return new Blob([buffer], { type: TYPES[song.ext] });
};
player.hurryStream = id => { pi.states([id], { now: 1 }).catch(() => {}); };
player.skipStream = id => {
  if (keeping.has(id)) return false;
  refuse(id);
  return true;
};

// Plays a song that was searched for, without saving it
export async function listen(match) {
  if (!lib.song(match.id)) {
    lib.data.tries.push({ ...record(match), asked: true });
    lib.index();
    lib.save().catch(e => log(`Couldn't save the list: ${e?.message}`));
    loadPictures();
  }
  if (player.queue.current === match.id) return player.resume();
  // In front of what was playing, which goes on afterwards
  if (player.queue.current) { player.edit(q => q.playNext(match.id)); player.jump('user', player.queue.user[0].id); }
  else player.play(match.id, [match.id], NAME);
}

/* ---------- deciding ---------- */
export function refuse(id) {
  const song = lib.song(id);
  if (!song?.stream) return;
  player.say(`Removed ${song.title}`);
  return player.delete([id]).then(hooks.changed, e => log(`Couldn't remove a song: ${e?.message}`));
}
export async function keep(id) {
  const song = lib.song(id);
  if (!song?.stream || keeping.has(id)) return !song?.stream;
  keeping.add(id);
  hooks.changed();
  try {
    player.say(`Saving ${song.title}`);
    const buffer = await player.bytes(id).catch(() => pi.download({ ...song, size: 0 }));
    await addFetched(song, buffer, song);
    log(`Kept ${song.title}`);
    player.say(`${song.title} is in your songs now`);
    return true;
  } catch (e) {
    log(`Couldn't keep ${song.title}: ${e.message}`);
    player.say(e.name === 'QuotaExceededError' ? 'This phone is out of space' : `Couldn't save it. ${e.message}`);
    return false;
  } finally { keeping.delete(id); player.onChange(); hooks.kept(); }
}
