// Plays the queue, also with the phone locked. The rules here come from the lock screen test:
//  1. One audio element for everything, and it never reaches a real end. iOS closes the sound
//     when a song ends on a locked phone, so the next song starts just before that.
//  2. The next song is always loaded beforehand, so the change needs no waiting.
//  3. The lock screen buttons are set again each time a song starts, or iOS shows its own.
import { lib } from './library.js';
import { PlayQueue, ONE } from './queue.js';

const audio = new Audio();
audio.loop = true;
audio.preload = 'auto';
const session = navigator.audioSession;
try { if (session) session.type = 'playback'; } catch {}
const media = navigator.mediaSession;
const SILENCE = 'data:audio/wav;base64,' + btoa('RIFF\x44\x03\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x20\x03\0\0' + '\x80'.repeat(800));
const EARLY = 0.7;

const store = (k, v) => { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch {} };
const stored = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

/* ---------- report, in case the music ever stops ---------- */
let lines = stored('mp.log') ?? [];
export function log(text) {
  const now = new Date();
  lines.push(`${now.getMonth() + 1}/${now.getDate()} ${now.toLocaleTimeString([], { hour12: false })} ${document.hidden ? '[locked] ' : ''}${text}`);
  lines = lines.slice(-300);
  store('mp.log', lines);
}
export const report = () => lines.join('\n');

export const player = {
  queue: new PlayQueue(),
  playing: false,
  sleep: null,                 // null, 'end', or the time it stops
  onChange() {}, onTick() {}, say() {},
  // For songs that are played without being saved here
  stream() { throw new Error('No server'); }, prepareStream() {}, skipStream() {},

  get song() { return lib.song(this.queue.current); },
  get position() { return waitingAt ?? (loaded === this.queue.current ? audio.currentTime : 0) ?? 0; },
  get duration() { return (loaded === this.queue.current && isFinite(audio.duration) && audio.duration) || this.song?.duration || 0; },

  // Waiting for a song that comes from the server
  get loading() { return switching && loaded !== this.queue.current && !!this.song?.stream; },

  start() {
    PlayQueue.artist = id => lib.song(id)?.artist ?? '';
    PlayQueue.dislike = id => lib.dislike(id);
    const q = new PlayQueue(stored('mp.queue') ?? {});
    q.removeSongs([...q.base, ...q.history, q.current, ...q.user.map(x => x.song), ...q.context.map(x => x.song)].filter(x => x && !lib.song(x)));
    this.queue = q;
    if (!q.current) q.start(null, lib.sorted().map(s => s.id), 'Songs', false);
    if (q.current) show(q.current, false, Number(stored('mp.position')) || 0);
    changed();
  },

  play(song, list, source, shuffle) {
    if (!list.length) return;
    this.queue.start(song, list, source, shuffle);
    show(this.queue.current, true);
    changed();
  },
  toggle() { this.playing || want ? this.pause() : this.resume(); },
  resume() {
    cutOff = false;
    if (!this.queue.current) return;
    if (loaded !== this.queue.current) show(this.queue.current, true, waitingAt ?? 0);
    else { want = true; begin(); }
    changed();
  },
  pause() { want = false; cutOff = false; turn++; audio.pause(); switching = false; changed(); },
  next() {
    // Going on before a listen counts is a skip, unless the song had hardly begun
    const id = this.queue.current, skipped = loaded === id && heard !== null && heard >= 1;
    if (skipped && lib.song(id)?.stream && this.skipStream(id)) return;
    if (skipped && this.queue.peek(false)) tally(id, 'skips');
    if (!this.queue.advance(false)) return this.say('That was the last song');
    show(this.queue.current, want);
    changed();
  },
  jump(which, id) {
    if (!this.queue.jump(which, id)) return;
    show(this.queue.current, true);
    changed();
  },
  previous() {
    if (this.position > 3 || !this.queue.back()) return this.seek(0);
    show(this.queue.current, want);
    changed();
  },
  seek(to) {
    to = Math.max(0, Math.min(to, this.duration - 1));
    last = 0;                  // so jumping back to the start isn't taken for the end of the song
    if (audio.readyState && loaded === this.queue.current) { waitingAt = null; audio.currentTime = to; } else waitingAt = to;
    changed();
  },
  // Changes the queue without interrupting the song that is playing.
  edit(change) {
    const empty = !this.queue.current;
    change(this.queue);
    if (empty && this.queue.current) show(this.queue.current, false);
    changed();
  },
  setSleep(when) { this.sleep = when; this.onChange(); },
  async delete(ids) {
    const affected = ids.includes(this.queue.current);
    this.queue.removeSongs(ids);
    if (affected) {
      if (this.queue.current) show(this.queue.current, want);
      else { this.pause(); loaded = null; audio.removeAttribute('src'); audio.load(); }
    }
    await lib.remove(ids);
    changed();
  },
  detailsChanged() { lockScreen(); this.onChange(); },
  // The song's file, from memory when it is there
  bytes: id => fetchSong(id).then(url => fetch(url)).then(r => r.arrayBuffer())
};
const tally = (id, what) => lib.tally(id, what)?.catch(e => log(`Couldn't save a listen: ${e?.message}`));

/* ---------- loading ---------- */
let loaded = null;             // the song the audio element holds
let turn = 0;                  // goes up with every change, so a slow load can't overrule a newer one
let want = false;              // the person wants music
let switching = false;
let waitingAt = null;          // where to begin once the song is open
let last = 0, lastAt = 0;      // last known position, to notice the end of a song
let heard = 0;                 // seconds really listened to, or null once this listen is counted
let failed = 0;
let allowed = false;           // iOS has let this element play once
let cutOff = false;            // a call or another app stopped the music
const ready = new Map(), coming = new Map();   // id -> address of the song in memory
const missed = new Map();      // id -> when a song from the server couldn't be prepared

function fetchSong(id) {
  if (ready.has(id)) return Promise.resolve(ready.get(id));
  if (!coming.has(id)) coming.set(id, (async () => {
    try {
      const song = lib.song(id), file = song?.stream ? await player.stream(song) : await lib.file(id);
      if (!file) throw new Error('The file is missing');
      const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: file.type }));
      ready.set(id, url);
      return url;
    } finally { coming.delete(id); }
  })());
  return coming.get(id);
}
function prepare() {
  const q = player.queue, keep = new Set([q.current, loaded, q.peek(false), q.peek(true)].filter(Boolean));
  // Songs from the server take a while, so those are asked for earlier. Only while music plays, to save data
  const streams = [...q.user, ...q.context].slice(0, 5).map(x => x.song).filter(x => lib.song(x)?.stream);
  for (const id of streams.slice(0, 2)) keep.add(id);
  for (const [id, url] of ready) if (!keep.has(id)) { URL.revokeObjectURL(url); ready.delete(id); }
  const first = [];
  for (const id of keep) {
    const stream = lib.song(id)?.stream;
    if (stream && (!want || Date.now() - (missed.get(id) ?? 0) < 60000)) continue;
    const song = fetchSong(id).catch(e => { if (stream) missed.set(id, Date.now()); log(`Couldn't prepare ${lib.song(id)?.title}: ${e.message}`); });
    if (stream) first.push(song);
  }
  // The ones after that are only for the server to get ready, once it is done with these
  if (want && streams.length > 2) Promise.all(first).then(() => player.prepareStream(streams.slice(2)));
}

function show(id, play, at = 0) {
  const mine = ++turn;
  want = play;
  waitingAt = at || null;
  switching = play;
  const url = ready.get(id);
  if (url) return swap(id, url, play);
  const stream = lib.song(id)?.stream;
  // A song from the server isn't loaded before it has to play
  if (stream && !play) { audio.pause(); loaded = null; lockScreen(); return; }
  // iOS only allows sound that starts inside a tap. This keeps the permission while the file opens.
  // A song from the server can take long, so the last one mustn't play on, and a locked phone needs some sound.
  if (play && (!allowed || stream)) { loaded = null; audio.src = SILENCE; audio.play().catch(() => {}); if (stream) lockScreen(); }
  fetchSong(id).then(u => { if (mine === turn) swap(id, u, want); }, e => { if (mine === turn) problem(e.message); });
}
function swap(id, url, play) {
  switching = play;
  audio.pause();               // a pause keeps the sound open, a real end closes it
  loaded = id;
  last = 0; lastAt = Date.now(); heard = 0;
  audio.src = url;
  if (play) begin();
  lockScreen();
}
function begin() {
  audio.play().catch(e => {
    if (e.name === 'AbortError') return;
    switching = false;
    log(`Play refused: ${e.name}`);
    if (e.name === 'NotAllowedError') { want = false; player.say('Tap play to start the sound'); }
    changed();
  });
}
function problem(why) {
  const title = player.song?.title ?? 'the song';
  log(`Couldn't play ${title}: ${why}`);
  player.say(`Couldn't play ${title}`);
  switching = false;
  if (want && ++failed <= 5 && player.queue.advance(false)) show(player.queue.current, true);
  else { want = false; failed = 0; }
  changed();
}

/* ---------- changing songs ---------- */
function finish(how) {
  if (switching) return;
  const q = player.queue, ended = player.sleep === 'end', title = player.song?.title;
  if (q.current) tally(q.current, 'finished');
  const more = q.advance(true);
  if (ended || !more) {
    if (ended) player.sleep = null;
    want = false;
    audio.pause();
    if (more && q.current !== loaded) show(q.current, false); else { audio.currentTime = 0; last = 0; }
    player.say(ended ? 'Sleep timer finished' : `End of ${q.source}`);
    log(`${title} finished (${how}), stopped`);
  } else {
    log(`${title} finished (${how})`);
    show(q.current, true);
  }
  changed();
}
const repeats = () => player.queue.repeat === ONE && player.sleep !== 'end';

audio.addEventListener('timeupdate', () => {
  if (typeof player.sleep === 'number' && Date.now() >= player.sleep) {
    player.sleep = null;
    player.pause();
    player.say('Sleep timer finished');
    return;
  }
  if (!switching && !audio.paused && loaded) {
    const t = audio.currentTime, d = audio.duration;
    if (d > 5 && t > 3 && d - t < EARLY && !repeats()) return finish('switched early');
    // A listen counts after 30 seconds, or half of a short song. Jumping ahead doesn't add to it
    if (last > 3 && t < 3) heard = 0;            // on repeat, each round is a new listen
    else if (heard !== null && t > last && t - last < 5) heard += t - last;
    if (heard !== null && d > 0 && heard >= Math.min(30, d / 2)) { heard = null; tally(loaded, 'plays'); }
    last = t; lastAt = Date.now();
    if (Math.abs(t - savedAt) > 5) savePosition();
  }
  if (!document.hidden) player.onTick();
});
// Backup: the song looped back to the start before the change
audio.addEventListener('seeking', () => {
  if (switching || !want || !loaded || repeats() || !(audio.duration > 5)) return;
  if (last > 3 && audio.currentTime < 1.5 && last + (Date.now() - lastAt) / 1000 > audio.duration - 1.5) finish('looped');
});
audio.addEventListener('ended', () => { if (loaded) finish('real end'); });
audio.addEventListener('loadedmetadata', () => {
  if (audio.src.startsWith('data:')) return;
  if (waitingAt !== null) { audio.currentTime = waitingAt; waitingAt = null; }
  const song = lib.song(loaded);
  if (song && isFinite(audio.duration) && Math.abs((song.duration || 0) - audio.duration) > 1) { song.duration = audio.duration; lib.save(); }
  player.onTick();
});
audio.addEventListener('playing', () => {
  if (audio.src.startsWith('data:')) return;
  switching = false; cutOff = false; failed = 0; allowed = true;
  player.playing = true;
  lockButtons();
  log(`${player.song?.title} playing`);
  changed();
});
audio.addEventListener('pause', () => {
  if (!audio.paused || switching) return;
  player.playing = false;
  if (want) {
    want = false; cutOff = true;
    log(`Stopped by iOS or another app at ${Math.round(audio.currentTime)}s (sound: ${session?.state ?? 'unknown'})`);
  }
  savePosition();
  changed();
});
audio.addEventListener('error', () => { if (loaded && audio.getAttribute('src') && !audio.src.startsWith('data:')) problem(`error ${audio.error?.code}`); });
// After a call or an alarm, carry on if iOS gives the sound back
let sound = session?.state;
if (session && 'onstatechange' in session) session.addEventListener('statechange', () => {
  log(`Sound: ${sound} to ${session.state}`);
  if (sound === 'interrupted' && session.state === 'active' && cutOff) player.resume();
  sound = session.state;
});

/* ---------- saving and the lock screen ---------- */
let savedAt = 0;
function savePosition() { savedAt = player.position; store('mp.position', savedAt); }
function changed() {
  player.playing = !audio.paused && !!loaded || switching;
  store('mp.queue', player.queue);
  savePosition();
  prepare();
  tellPosition();
  if (media) media.playbackState = player.playing ? 'playing' : 'paused';
  player.onChange();
}
let art = null;
async function lockScreen() {
  const song = player.song;
  if (!media || !song) return;
  const about = { title: song.title, artist: song.artist, album: song.album || '' };
  media.metadata = new MediaMetadata(about);
  const cover = await lib.cover(song.id).catch(() => null);
  if (player.song?.id !== song.id || !cover) return;
  const old = art;
  art = URL.createObjectURL(cover);
  media.metadata = new MediaMetadata({ ...about, artwork: [{ src: art, sizes: '800x800', type: 'image/jpeg' }] });
  if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
}
function tellPosition() {
  const d = audio.duration;
  if (!media?.setPositionState || !(d > 0) || !isFinite(d) || switching) return;
  try { media.setPositionState({ duration: d, playbackRate: 1, position: Math.min(audio.currentTime, d) }); } catch {}
}
audio.addEventListener('seeked', tellPosition);
function lockButtons() {
  if (!media) return;
  const set = (name, f) => { try { media.setActionHandler(name, f); } catch {} };
  set('seekbackward', null); set('seekforward', null);
  set('play', () => player.resume()); set('pause', () => player.pause());
  set('nexttrack', () => player.next()); set('previoustrack', () => player.previous());
  set('seekto', e => player.seek(e.seekTime));
}
lockButtons();

let left = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    savePosition();
    left = player.playing ? Date.now() : null;
    if (left) log('Phone locked or app left');
  } else {
    if (left) log(`Back after ${Math.round((Date.now() - left) / 60000)} min, ${player.playing ? 'still playing' : 'not playing'}`);
    left = null;
    player.onChange();
  }
});
