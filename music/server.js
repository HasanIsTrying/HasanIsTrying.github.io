// Asks the person's own song server (a Raspberry Pi, reached through Tailscale) for a song.
//   GET /hello                    -> { app: "song-server", songs }
//   GET /find?title=..&artist=..  -> { matches: [{ id, score, title, artist, album, duration, ext, size }] }, best first
//   GET /song/<id>                -> the file
//   GET /picture/<id>             -> its cover, or 404 when it has none
//   GET /songs?ids=<id>,<id>      -> { songs: { <id>: { state, share, size, why } } }, how far the server's own
//                                    downloads are: none, waiting, loading, here or failed
//           &start=1 loads them ahead, &soon=1 before those, &now=1 before all others, &wait=<seconds> answers as soon as the first is done
//   GET /similar?title=..&artist= -> { songs } that go well with this one, for suggestions
//   GET /track?title=..&artist=   -> { song }: the album version, or null
// The answers also carry youtube: 'ok', or 'login' when YouTube wants the server to sign in again.
// Every request carries the key:  Authorization: Bearer <key>
const read = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
export const server = { address: read('mp.server'), key: read('mp.serverkey'), login: false };
const LOGIN = 'YouTube wants your server to sign in again.';
const heard = answer => { if (answer?.youtube) server.login = answer.youtube === 'login'; return answer; };

export function remember(address, key) {
  address = address.trim().replace(/\/+$/, '');
  if (address && !/^https?:\/\//i.test(address)) address = `https://${address}`;
  Object.assign(server, { address, key: key.trim(), login: false });
  try { localStorage.setItem('mp.server', server.address); localStorage.setItem('mp.serverkey', server.key); } catch {}
}

async function ask(path, wait) {
  let reply;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait);
  try {
    reply = await fetch(server.address + path, { headers: { Authorization: `Bearer ${server.key}` }, cache: 'no-store', signal: stop.signal });
  } catch {
    throw new Error("Can't reach your server. Check that the Pi is on and Tailscale is connected on this phone.");
  } finally { clearTimeout(timer); }
  if (reply.status === 401) throw new Error('The server says the key is wrong.');
  if (reply.status === 404) {
    const old = (await reply.json().catch(() => null))?.error === 'Not here';
    throw Object.assign(new Error(old ? 'Your server needs its new version for this.' : 'The server no longer has that song.'), { old });
  }
  if (!reply.ok) {
    const why = heard(await reply.json().catch(() => null));
    throw new Error(why?.youtube === 'login' ? LOGIN : why?.error ? `${why.error}.` : `The server answered with error ${reply.status}.`);
  }
  return reply;
}
export async function hello() {
  const r = await (await ask('/hello', 10000)).json().catch(() => null);
  if (r?.app !== 'song-server') throw new Error("Something answered, but it isn't the song server.");
  heard(r);
  return r.songs;
}
export async function find(title, artist) {
  return heard(await (await ask(`/find?${new URLSearchParams({ title, artist })}`, 30000)).json()).matches;
}
export const picture = async match => (await ask(`/picture/${encodeURIComponent(match.id)}`, 12000)).blob();
const about = async (path, song, wait) => heard(await (await ask(`${path}?${new URLSearchParams({ title: song.title, artist: song.artist })}`, wait)).json());
export const similar = async song => (await about('/similar', song, 45000)).songs;
export const track = async song => (await about('/track', song, 30000)).song;
export const states = async (ids, more = {}) =>
  heard(await (await ask(`/songs?${new URLSearchParams({ ids: ids.join(','), ...more })}`, 30000)).json()).songs;

// "tell" hears how far it is, 0 to 1, and whether the song is on its way to the phone yet
export async function download(match, tell = () => {}, level = 'now') {
  const bar = creep(tell);
  try {
    if (match.id.startsWith('yt-')) await fromYouTube(match, bar, level);
    const song = await receive(match, part => bar.reach(HERE + (1 - HERE) * part, true));
    tell(1, true);
    return song;
  } finally { bar.stop(); }
}
// First the server opens the song on YouTube, which takes longest and can't be measured: the bar creeps
// towards 45%. Then it follows the server's download up to 75%, and the way to the phone after that.
const OPEN = 0.45, HERE = 0.75;
function creep(tell) {
  let share = 0, goal = 0, sending = false;
  const timer = setInterval(() => {
    share = Math.max(share, share + (goal - share) * 0.5, share < OPEN ? share + (OPEN - share) * 0.04 : 0);
    tell(share, sending);
  }, 400);
  return { reach(to, way = false) { goal = Math.max(goal, to); sending ||= way; }, stop() { clearInterval(timer); } };
}
// Waits until the server has the song. It asks again and again, so a slow download can't time out
async function fromYouTube(match, bar, level) {
  const end = Date.now() + 6 * 60000;
  let begin = true, missed = 0;
  while (Date.now() < end) {
    let song;
    try { song = (await states([match.id], begin ? { [level]: 1, wait: 2 } : { wait: 2 }))[match.id]; missed = 0; } catch (e) {
      if (e.old) return;                          // an older server: it downloads while the app waits
      if (++missed > 4) throw e;
      await new Promise(ok => setTimeout(ok, 2000));
      continue;
    }
    if (song.state === 'here') { match.size = song.size; return; }
    if (song.state === 'failed') throw new Error(server.login ? LOGIN : `${song.why}.`);
    begin = song.state === 'none';                // the server was restarted
    if (song.share > 0) bar.reach(OPEN + (HERE - OPEN) * song.share);
  }
  throw new Error('The server took too long.');
}
async function receive(match, tell) {
  const reply = await ask(`/song/${encodeURIComponent(match.id)}`, 30000), parts = [], reader = reply.body.getReader();
  const length = Number(reply.headers.get('Content-Length'));
  if (length) match.size = length;
  let have = 0;
  for (;;) {
    // A connection that goes quiet must not leave the app waiting forever
    let timer;
    const quiet = new Promise((_, no) => { timer = setTimeout(() => no(new Error('The connection to your server stopped.')), 30000); });
    const { done, value } = await Promise.race([reader.read(), quiet]).catch(e => { reader.cancel().catch(() => {}); throw new Error(e.message.startsWith('The conn') ? e.message : 'The connection to your server broke.'); }).finally(() => clearTimeout(timer));
    if (done) break;
    parts.push(value);
    have += value.length;
    tell(match.size ? Math.min(1, have / match.size) : 0);
  }
  if (match.size && have !== match.size) throw new Error("The song didn't arrive whole. Try again.");
  return new Blob(parts).arrayBuffer();
}
// Clearly the song that was asked for, so there is no need to choose. Only when the artist was
// given too: many songs share a title
export const clear = matches => matches.length > 0 && matches[0].score >= 0.85 && matches[0].score - (matches[1]?.score ?? 0) >= 0.05;
