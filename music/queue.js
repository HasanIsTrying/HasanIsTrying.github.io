// What plays now and next. Songs the person queued come first, then the rest of the playlist.
export const OFF = 0, ALL = 1, ONE = 2;
const item = song => ({ id: crypto.randomUUID(), song });
export const moveItem = (list, from, to) => { list.splice(to, 0, list.splice(from, 1)[0]); };

export class PlayQueue {
  static artist = () => '';   // tells shuffle which artist a song is by
  static dislike = () => 0;   // 0 to 1: how often the person skips a song

  constructor(saved) {
    Object.assign(this, {
      current: null, user: [], context: [], source: 'Songs', shuffled: false, repeat: OFF,
      base: [], history: [], anchor: null, recent: []
    }, saved);
  }

  // Starts a list. With no song given, starts at the top, or anywhere when shuffled.
  start(song, list, source, shuffle) {
    if (shuffle !== undefined) this.shuffled = shuffle;
    const first = song ?? (this.shuffled ? this.#mixed(list, this.current) : list)[0];
    if (!first) return;
    this.base = [...list];
    this.source = source;
    this.history = [];
    this.current = this.anchor = first;
    this.#heard(first);
    this.#rebuild();
  }

  peek(auto) {
    return auto && this.repeat === ONE ? this.current : (this.user[0] ?? this.context[0])?.song;
  }

  // Moves to the next song. Returns false when there is nothing left to play.
  advance(auto) {
    if (auto && this.repeat === ONE) return this.current !== null;
    let next;
    if (this.user.length) next = this.user.shift().song;
    else if (this.context.length) next = this.anchor = this.context.shift().song;
    else return false;
    if (this.current) this.history.push(this.current);
    if (this.history.length > 200) this.history.shift();
    this.current = next;
    this.#heard(next);
    this.#refill();
    return true;
  }

  // Plays a song further down the queue. Songs queued by hand before it stay queued;
  // in the rest of the playlist it carries on from there.
  jump(which, id) {
    const at = this[which].findIndex(x => x.id === id);
    if (at < 0) return false;
    const { song } = this[which][at];
    if (which === 'user') this.user.splice(at, 1);
    else { this.context.splice(0, at + 1); this.anchor = song; }
    if (this.current) this.history.push(this.current);
    if (this.history.length > 200) this.history.shift();
    this.current = song;
    this.#heard(song);
    this.#refill();
    return true;
  }

  // The list that is playing was changed: after this song comes the whole new one
  renew(list) {
    this.base = [this.current, ...list.filter(x => x !== this.current)].filter(Boolean);
    this.anchor = this.current;
    this.#rebuild();
  }

  back() {
    const previous = this.history.pop();
    if (!previous) return false;
    if (this.current) this.context.unshift(item(this.current));
    this.current = previous;
    if (this.base.includes(previous)) this.anchor = previous;
    return true;
  }

  playNext(song) { if (this.current === null) this.current = song; else this.user.unshift(item(song)); }
  enqueue(song) { if (this.current === null) this.current = song; else this.user.push(item(song)); }
  toggleShuffle() { this.shuffled = !this.shuffled; this.#rebuild(); }
  cycleRepeat() { this.repeat = (this.repeat + 1) % 3; this.#refill(); }
  clearUser() { this.user = []; }
  move(which, from, to) { moveItem(this[which], from, to); }

  removeItem(id) {
    this.user = this.user.filter(x => x.id !== id);
    this.context = this.context.filter(x => x.id !== id);
    this.#refill();
  }

  // Drops deleted songs. If the current one goes, the next one takes its place.
  removeSongs(ids) {
    const gone = new Set(ids);
    for (const w of ['user', 'context']) this[w] = this[w].filter(x => !gone.has(x.song));
    for (const w of ['base', 'history']) this[w] = this[w].filter(x => !gone.has(x));
    if (gone.has(this.current)) {
      this.current = null;
      this.advance(false);
    }
    this.#refill();
  }

  #rebuild() {
    let rest;
    if (this.shuffled) rest = this.#mixed(this.base.filter(x => x !== this.anchor && x !== this.current), this.current);
    else {
      const at = this.base.indexOf(this.anchor);
      rest = at < 0 ? this.base : this.base.slice(at + 1);
    }
    this.context = rest.map(item);
    this.#refill();
  }

  #heard(song) {
    this.recent = this.recent.filter(x => x !== song);
    this.recent.push(song);
    if (this.recent.length > 2000) this.recent.shift();
  }

  // Random order in three waves: songs not heard lately, then those heard a while ago, then the latest.
  // The more a song gets skipped, the further back it goes: up to three waves.
  // The same artist doesn't come twice in a row when another choice is left.
  #mixed(list, previous) {
    const members = new Set(list), known = this.recent.filter(x => members.has(x));
    const cut = known.length - Math.floor((known.length + 1) / 2);
    const older = new Set(known.slice(0, cut)), latest = new Set(known.slice(cut));
    const left = list.map(x => [(latest.has(x) ? 2 : older.has(x) ? 1 : 0) + Math.random() + 3 * PlayQueue.dislike(x), x])
      .sort((a, b) => a[0] - b[0]).map(x => x[1]);
    let last = previous ? PlayQueue.artist(previous) : '';
    for (let i = 0; i < left.length; i++) {
      if (last && PlayQueue.artist(left[i]) === last) {
        for (let j = i; j < Math.min(left.length, i + 40); j++) {
          if (PlayQueue.artist(left[j]) !== last) { moveItem(left, j, i); break; }
        }
      }
      last = PlayQueue.artist(left[i]);
    }
    return left;
  }

  #refill() {
    if (this.repeat !== ALL || this.context.length) return;
    this.context = (this.shuffled ? this.#mixed(this.base, this.current) : this.base).map(item);
  }
}
