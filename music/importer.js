// Brings songs in: single files, or the one big file that Music Sync makes on the PC.
//
// That file is a plain .zip without compression:
//   library.json        { app: "local-music-player", version: 1,
//                         songs: [{ id, title, artist, album, ext, revision, duration }],
//                         playlists: [{ key, name, songs: [id] }] }
//   songs/<id>.<ext>
//   covers/<id>.jpg
import { lib } from './library.js';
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
async function covers(blob) {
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

async function addFile(file) {
  const ext = extension(file.name);
  if (!TYPES[ext]) throw new Error('Not a song file');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const id = [...hash.subarray(0, 16)].map(x => x.toString(16).padStart(2, '0')).join('');
  if (lib.song(id)) return false;
  const blob = new Blob([bytes], { type: TYPES[ext] }), tags = readTags(bytes), name = fromName(file.name);
  const [cover, thumb] = await covers(tags.picture && new Blob([tags.picture]));
  await lib.put({
    id, ext, title: tags.title || name.title, artist: tags.artist || name.artist || 'Unknown artist',
    album: tags.album || '', duration: await length(blob), size: blob.size
  }, blob, cover, thumb);
  return true;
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
    const entry = { packed: table.getUint16(at + 10, true) !== 0, size: table.getUint32(at + 20, true), at: table.getUint32(at + 42, true) };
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
      if (f.packed) throw new Error('This .zip is compressed. Use the one Music Sync makes.');
      const head = await part(f.at, f.at + 30), begin = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      return file.slice(begin, begin + f.size).arrayBuffer();
    }
  };
}

async function addBundle(file, count, tell) {
  const zip = await unzip(file), raw = await zip.read('library.json');
  if (!raw) throw new Error("This .zip isn't from Music Sync");
  const info = JSON.parse(new TextDecoder().decode(raw));
  if (info.app !== 'local-music-player' || info.version !== 1) throw new Error("This .zip isn't from Music Sync");
  const skip = new Set(lib.data.deleted);
  const waiting = info.songs.filter(s => /^[0-9a-z]{16,64}$/.test(s.id) && TYPES[s.ext] && !skip.has(s.id) && !(lib.song(s.id) && lib.song(s.id).revision === s.revision));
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
  await lib.receive(info.playlists ?? []);
}

export async function addAll(files, tell) {
  const count = { added: 0, same: 0, failed: [] };
  for (const [i, f] of files.entries()) {
    tell(files.length > 1 ? `Adding ${i + 1} of ${files.length}` : 'Adding', i / files.length);
    try {
      if (extension(f.name) === 'zip') await addBundle(f, count, tell);
      else if (await addFile(f)) count.added++;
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
