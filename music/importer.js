// Brings songs in: single files, any .zip with songs in it, or the one that Music Sync makes on the PC.
//
// The Music Sync .zip also has the playlists:
//   library.json        { app: "local-music-player", version: 1,
//                         songs: [{ id, title, artist, album, ext, revision, duration }],
//                         playlists: [{ key, name, songs: [id] }] }
//   songs/<id>.<ext>
//   covers/<id>.jpg
import { lib } from './library.js';
import { LANGUAGES } from './lang.js';
import { readTags, fromName } from './tags.js';

export const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav' };
const extension = name => (name.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();

function picture(blob, side, square) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight, cut = Math.min(w, h), size = Math.min(side, cut);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      c.getContext('2d').drawImage(img, (w - cut) / 2, (h - cut) / 2, cut, cut, 0, 0, size, size);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? ok(b) : no(new Error('No picture')), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('Bad picture')); };
    img.src = url;
  });
}
export async function covers(blob) {
  if (!blob) return [];
  try { return [await picture(blob, 800), await picture(blob, 160)]; } catch { return []; }
}

// How long the song is. Fails when the phone can't play the file. 0 means it wouldn't say yet.
function length(blob) {
  return new Promise((ok, no) => {
    const a = new Audio(), url = URL.createObjectURL(blob);
    const done = f => { clearTimeout(timer); a.onloadedmetadata = a.onerror = null; a.removeAttribute('src'); URL.revokeObjectURL(url); f(); };
    const timer = setTimeout(() => done(() => ok(0)), 5000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => { const d = a.duration; done(() => ok(isFinite(d) ? d : 0)); };
    a.onerror = () => done(() => no(new Error("This phone can't play it")));
    a.src = url;
  });
}

// One song that came from the person's own server. "tried" is its entry, if it was tried out before:
// it keeps its id, so that it plays on while it is saved
export const addFetched = (match, buffer, tried) => {
  if (!TYPES[match.ext]) throw new Error("This phone can't play that kind of file");
  return addFile(`${match.artist} - ${match.title}.${match.ext}`.replace(/\//g, '-'), buffer, tried);
};
async function addFile(path, buffer, tried) {
  const ext = extension(path), bytes = new Uint8Array(buffer);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const id = tried?.id ?? [...hash.subarray(0, 16)].map(x => x.toString(16).padStart(2, '0')).join('');
  if (!tried && lib.song(id)) return { id, isNew: false };
  const blob = new Blob([bytes], { type: TYPES[ext] }), tags = readTags(bytes), name = fromName(path.split('/').pop());
  const [cover, thumb] = await covers(tags.picture && new Blob([tags.picture]));
  await lib.put({
    id, ext, title: tags.title || name.title, artist: tags.artist || name.artist || 'Unknown artist',
    album: tags.album || '', duration: await length(blob), size: blob.size,
    ...(tried && { title: tried.title, artist: tried.artist, plays: tried.plays ?? 0, finished: tried.finished ?? 0, played: tried.played ?? 0 })
  }, blob, cover, thumb);
  return { id, isNew: true };
}

// Finds the entries of a .zip by its table at the end, without reading the whole file.
export async function unzip(file) {
  const part = async (from, to) => new DataView(await file.slice(from, to).arrayBuffer());
  const from = Math.max(0, file.size - 66000), tail = await part(from, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("This .zip is damaged or didn't finish copying");
  let count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) {     // larger than 4 GB
    const at = Number(tail.getBigUint64(e - 20 + 8, true)), big = await part(at, at + 56);
    count = Number(big.getBigUint64(32, true)); size = Number(big.getBigUint64(40, true)); start = Number(big.getBigUint64(48, true));
  }
  const table = await part(start, start + size), found = new Map(), text = new TextDecoder();
  for (let at = 0; count-- && at + 46 <= table.byteLength;) {
    const n = table.getUint16(at + 28, true), x = table.getUint16(at + 30, true), c = table.getUint16(at + 32, true);
    const name = text.decode(new Uint8Array(table.buffer, at + 46, n));
    const entry = { locked: table.getUint16(at + 8, true) & 1, method: table.getUint16(at + 10, true), size: table.getUint32(at + 20, true), at: table.getUint32(at + 42, true) };
    if (entry.at === 0xffffffff || entry.size === 0xffffffff) {
      for (let i = at + 46 + n, end = i + x; i + 4 <= end; i += 4 + table.getUint16(i + 2, true)) {
        if (table.getUint16(i, true) !== 1) continue;
        let p = i + 4;
        if (table.getUint32(at + 24, true) === 0xffffffff) p += 8;
        if (entry.size === 0xffffffff) { entry.size = Number(table.getBigUint64(p, true)); p += 8; }
        if (entry.at === 0xffffffff) entry.at = Number(table.getBigUint64(p, true));
      }
    }
    found.set(name, entry);
    at += 46 + n + x + c;
  }
  return {
    names: [...found.keys()],
    async read(name) {
      const f = found.get(name);
      if (!f) return null;
      if (f.locked) throw new Error('This .zip has a password');
      if (f.method !== 0 && f.method !== 8) throw new Error('This kind of .zip compression is not supported');
      const head = await part(f.at, f.at + 30), begin = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const packed = file.slice(begin, begin + f.size);
      if (f.method === 0) return packed.arrayBuffer();
      return new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    }
  };
}

// Any .zip with songs in it, also inside folders
async function addPlainZip(zipName, zip, count, tell) {
  const songs = zip.names.filter(n => TYPES[extension(n)] && !n.startsWith('__MACOSX/') && !n.split('/').pop().startsWith('.'));
  if (!songs.length) throw new Error('No MP3, M4A, FLAC, AAC or WAV files in this .zip');
  const ids = [];
  const finish = async () => {
    if (ids.length) count.playlists.push((await lib.zipPlaylist(zipName.replace(/\.zip$/i, '').replace(/_/g, ' ').trim() || 'Zip', [...new Set(ids)])).name);
  };
  for (const [i, n] of songs.entries()) {
    tell(`Adding ${i + 1} of ${songs.length}`, i / songs.length);
    try {
      const { id, isNew } = await addFile(n, await zip.read(n));
      ids.push(id);
      if (isNew) count.added++; else count.same++;
    } catch (e) {
      if (e?.name === 'QuotaExceededError') { await finish().catch(() => {}); throw e; }
      count.failed.push(`${n.split('/').pop()}: ${e?.message ?? e}`);
    }
  }
  await finish();
}

async function addBundle(file, count, tell) {
  const zip = await unzip(file), raw = await zip.read('library.json');
  if (!raw) return addPlainZip(file.name, zip, count, tell);
  const info = JSON.parse(new TextDecoder().decode(raw));
  if (info.app !== 'local-music-player' || info.version !== 1) throw new Error("This .zip isn't from Music Sync");
  const skip = new Set(lib.data.deleted);
  // Songs that were added by hand before are the same songs, so they aren't added twice
  const key = s => `${s.title}|${s.artist || 'Unknown artist'}`.toLowerCase();
  const byHand = new Map(lib.data.songs.filter(s => !s.revision).map(s => [key(s), s.id]));
  const same = new Map(info.songs.filter(s => !lib.song(s.id) && byHand.has(key(s))).map(s => [s.id, byHand.get(key(s))]));
  const waiting = info.songs.filter(s => /^[0-9a-z]{16,64}$/.test(s.id) && TYPES[s.ext] && !skip.has(s.id) && !same.has(s.id) && !(lib.song(s.id) && lib.song(s.id).revision === s.revision));
  count.same += info.songs.length - waiting.length;
  for (const [i, s] of waiting.entries()) {
    tell(`Adding ${i + 1} of ${waiting.length}`, i / waiting.length);
    try {
      const known = lib.song(s.id), bytes = known ? null : await zip.read(`songs/${s.id}.${s.ext}`);
      if (!known && !bytes) throw new Error('Missing in the .zip');
      const blob = bytes && new Blob([bytes], { type: TYPES[s.ext] }), art = await zip.read(`covers/${s.id}.jpg`);
      const [cover, thumb] = await covers(art && new Blob([art], { type: 'image/jpeg' }));
      const song = { id: s.id, ext: s.ext, title: s.title, artist: s.artist || 'Unknown artist', album: s.album || '', revision: s.revision };
      if (blob) Object.assign(song, { size: blob.size, duration: s.duration || await length(blob) });
      await lib.put(song, blob, cover, thumb);
      count.added++;
    } catch (e) {
      if (e?.name === 'QuotaExceededError') throw e;
      count.failed.push(`${s.title}: ${e?.message ?? e}`);
    }
  }
  const lists = (info.playlists ?? []).map(p => ({ ...p, songs: p.songs.map(x => same.get(x) ?? x) }));
  // The PC has already listened for the language, so take its word unless the person chose one
  for (const p of lists) {
    const code = p.key.match(/^language:(\w+)$/)?.[1];
    if (code) for (const id of p.songs) { const s = lib.song(id); if (s && s.languageBy !== 'you') { s.language = code; s.languageBy = 'pc'; } }
  }
  await lib.receive(lists.filter(p => !LANGUAGES[p.key.replace('language:', '')]));
}

export async function addAll(files, tell) {
  const count = { added: 0, same: 0, failed: [], playlists: [] };
  for (const [i, f] of files.entries()) {
    tell(files.length > 1 ? `Adding ${i + 1} of ${files.length}` : 'Adding', i / files.length);
    try {
      if (extension(f.name) === 'zip') await addBundle(f, count, tell);
      else if (!TYPES[extension(f.name)]) throw new Error('Not a song or .zip file');
      else if ((await addFile(f.name, await f.arrayBuffer())).isNew) count.added++;
      else count.same++;
    } catch (e) {
      if (e?.name === 'QuotaExceededError') { count.full = true; break; }
      count.failed.push(`${f.name}: ${e?.message ?? e}`);
    }
  }
  return count;
}

export async function addSamples(tell) {
  const list = [['fluffing-a-duck', 'Fluffing a Duck', 'art1', 67.4], ['impact-moderato', 'Impact Moderato', 'art5', 75.7], ['newer-wave', 'Newer Wave', 'art7', 174.6]];
  const get = async p => { const r = await fetch(`samples/${p}`); if (!r.ok) throw new Error('No connection'); return r.blob(); };
  for (const [i, [file, title, art, duration]] of list.entries()) {
    tell(`Adding ${i + 1} of ${list.length}`, i / list.length);
    const song = await get(`${file}.mp3`), [cover, thumb] = await covers(await get(`${art}.png`));
    await lib.put({ id: `sample${file.replace(/-/g, '')}`.padEnd(16, '0'), ext: 'mp3', title, artist: 'Kevin MacLeod', album: '', duration, size: song.size, sample: true },
      new Blob([await song.arrayBuffer()], { type: TYPES.mp3 }), cover, thumb);
  }
}
