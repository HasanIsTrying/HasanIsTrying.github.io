// Songs and playlists, saved on this phone (IndexedDB).
let base;
const open = () => base ??= new Promise((ok, no) => {
  const r = indexedDB.open('music-player', 1);
  r.onupgradeneeded = () => { for (const s of ['files', 'covers', 'thumbs', 'kv']) r.result.createObjectStore(s); };
  r.onsuccess = () => { r.result.onclose = () => { base = null; }; ok(r.result); };
  r.onerror = () => { base = null; no(r.error); };
});
async function run(stores, mode, work) {
  const d = await open();
  return new Promise((ok, no) => {
    const tx = d.transaction(stores, mode), result = work(...stores.map(s => tx.objectStore(s)));
    tx.oncomplete = () => ok(result?.result);
    tx.onerror = tx.onabort = () => no(tx.error ?? new Error('Storage stopped'));
  });
}

// Applies the PC's version of a playlist without undoing songs the person added, removed or moved.
function merge(list, songs) {
  const before = new Set(list.received ?? []), now = new Set(songs);
  list.songs = list.songs.filter(x => !before.has(x) || now.has(x));
  list.songs.push(...songs.filter(x => !before.has(x) && !list.songs.includes(x)));
  list.received = songs;
}

const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byTitle = (a, b) => compare(a.title, b.title);
// The saved list is in the order the songs were added, so that needs no dates
export const ORDERS = {
  title: ['Title, A to Z', byTitle],
  artist: ['Artist, A to Z', (a, b) => compare(a.artist, b.artist) || byTitle(a, b)],
  newest: ['Newest first', (a, b, at) => at.get(b) - at.get(a)],
  oldest: ['Oldest first', (a, b, at) => at.get(a) - at.get(b)],
  plays: ['Most played', (a, b) => (b.plays ?? 0) - (a.plays ?? 0) || byTitle(a, b)],
  recent: ['Recently played', (a, b) => (b.played ?? 0) - (a.played ?? 0) || byTitle(a, b)],
  skips: ['Most skipped', (a, b) => (b.skips ?? 0) - (a.skips ?? 0) || byTitle(a, b)]
};

export const lib = {
  // "tries" are songs to try out: they play from the server and have no file here. "tried" are the
  // names of all that were ever suggested, so none comes twice. "suggested" is when that last happened
  data: { songs: [], playlists: [], deleted: [], deletedPlaylists: [], tries: [], tried: [], suggested: 0 },
  byId: new Map(),
  thumbs: new Map(),     // id -> address of the small cover

  async load() {
    const saved = await run(['kv'], 'readonly', s => s.get('library'));
    if (saved) this.data = { ...this.data, ...saved };
    this.index();
    const keys = await run(['thumbs'], 'readonly', s => s.getAllKeys());
    const pictures = await run(['thumbs'], 'readonly', s => s.getAll());
    keys.forEach((k, i) => this.thumbs.set(k, URL.createObjectURL(pictures[i])));
  },
  index() { this.byId = new Map([...this.data.tries, ...this.data.songs].map(s => [s.id, s])); },
  save() {
    this.index();
    return run(['kv'], 'readwrite', s => s.put(JSON.parse(JSON.stringify(this.data)), 'library'));
  },

  song(id) { return this.byId.get(id); },
  playlist(id) { return this.data.playlists.find(p => p.id === id); },
  sorted(order = 'title') {
    const at = new Map(this.data.songs.map((s, n) => [s, n]));
    return [...this.data.songs].sort((a, b) => ORDERS[order][1](a, b, at));
  },
  // Counts one listen ("plays"), one that lasted to the end ("finished"), or an early skip ("skips")
  tally(id, what) {
    const s = this.song(id);
    if (!s) return;
    s[what] = (s[what] ?? 0) + 1;
    if (what === 'plays') s.played = Date.now();
    return this.save();
  },
  // 0 to 1. One skip moves a song back a little, three or more to the end. Listening makes up for it
  dislike(id) {
    const { skips = 0, plays = 0, finished = 0 } = this.song(id) ?? {};
    return (skips / (skips + plays + finished + 2)) ** 2;
  },
  file(id) { return run(['files'], 'readonly', s => s.get(id)); },
  cover(id) { return run(['covers'], 'readonly', s => s.get(id)); },

  // Adds a song, or updates one that is already here. "file" may be left out for an update.
  // The file and the list are saved together, so a full phone can't leave half a song.
  async put(song, file, cover, thumb) {
    const old = this.data.songs.find(s => s.id === song.id), next = { ...this.data };
    let fresh = { ...song };
    if (old) {
      fresh = { ...old, ...song };
      if (old.edited) Object.assign(fresh, { title: old.title, artist: old.artist });
      next.songs = this.data.songs.map(s => s.id === song.id ? fresh : s);
    } else next.songs = [...this.data.songs, fresh];
    next.deleted = this.data.deleted.filter(x => x !== song.id);
    next.tries = this.data.tries.filter(s => s.id !== song.id);
    await run(['files', 'covers', 'thumbs', 'kv'], 'readwrite', (files, covers, thumbs, kv) => {
      if (file) files.put(file, song.id);
      if (cover) covers.put(cover, song.id);
      if (thumb) thumbs.put(thumb, song.id);
      kv.put(JSON.parse(JSON.stringify(next)), 'library');
    });
    this.data.songs = next.songs;
    this.data.deleted = next.deleted;
    this.data.tries = next.tries;
    this.index();
    this.showThumb(song.id, thumb);
  },
  showThumb(id, thumb) {
    if (!thumb) return;
    if (this.thumbs.has(id)) URL.revokeObjectURL(this.thumbs.get(id));
    this.thumbs.set(id, URL.createObjectURL(thumb));
  },
  // A picture for a song that is being tried out
  async paint(id, cover, thumb) {
    if (!cover || !thumb || !this.song(id)) return;
    await run(['covers', 'thumbs'], 'readwrite', (covers, thumbs) => { covers.put(cover, id); thumbs.put(thumb, id); });
    if (this.song(id)) this.showThumb(id, thumb);
    else await run(['covers', 'thumbs'], 'readwrite', (...stores) => { for (const s of stores) s.delete(id); });
  },

  async remove(ids) {
    const gone = new Set(ids);
    this.data.deleted.push(...this.data.songs.filter(s => gone.has(s.id) && s.revision).map(s => s.id));
    this.data.songs = this.data.songs.filter(s => !gone.has(s.id));
    this.data.tries = this.data.tries.filter(s => !gone.has(s.id));
    for (const p of this.data.playlists) p.songs = p.songs.filter(x => !gone.has(x));
    await this.save();
    await run(['files', 'covers', 'thumbs'], 'readwrite', (...stores) => { for (const s of stores) for (const id of gone) s.delete(id); });
    for (const id of gone) if (this.thumbs.has(id)) { URL.revokeObjectURL(this.thumbs.get(id)); this.thumbs.delete(id); }
  },

  addPlaylist(name, songs = []) {
    const p = { id: crypto.randomUUID(), name, songs };
    this.data.playlists.push(p);
    this.save();
    return p;
  },
  deletePlaylist(id) {
    const p = this.playlist(id);
    if (p?.key) this.data.deletedPlaylists.push(p.key);
    this.data.playlists = this.data.playlists.filter(x => x.id !== id);
    return this.save();
  },
  // Playlists from the PC: { key, name, songs }
  receive(sent) {
    for (const n of sent) {
      if (this.data.deletedPlaylists.includes(n.key)) continue;
      const here = n.songs.filter(x => this.byId.has(x)), old = this.data.playlists.find(p => p.key === n.key);
      if (old) merge(old, here);
      else if (here.length) this.data.playlists.push({ id: crypto.randomUUID(), name: n.name, songs: here, key: n.key, received: here });
    }
    return this.save();
  },
  // One playlist with the songs of a .zip. The same .zip again adds to its playlist,
  // but another .zip that happens to have the same name gets its own.
  zipPlaylist(name, songs) {
    for (let n = 1; ; n++) {
      const title = n > 1 ? `${name} ${n}` : name, key = `zip:${title}`, old = this.data.playlists.find(p => p.key === key);
      if (old && !old.received.some(x => songs.includes(x))) continue;
      this.data.deletedPlaylists = this.data.deletedPlaylists.filter(x => x !== key);
      return this.receive([{ key, name: title, songs: [...new Set([...(old?.received ?? []), ...songs])] }]).then(() => this.data.playlists.find(p => p.key === key));
    }
  },
  forgetDeleted() { this.data.deleted = []; this.data.deletedPlaylists = []; this.data.tried = []; return this.save(); }
};
