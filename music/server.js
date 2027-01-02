// Asks the person's own song server (a Raspberry Pi, reached through Tailscale) for a song.
//   GET /hello                    -> { app: "song-server", songs }
//   GET /find?title=..&artist=..  -> { matches: [{ id, score, title, artist, album, duration, ext, size }] }, best first
//   GET /song/<id>                -> the file
//   GET /picture/<id>             -> its cover, or 404 when it has none
//   GET /progress/<id>            -> { share, size }: how far the server's own download of it is
//   GET /prepare/<id>             -> the server starts downloading it, for later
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
    throw new Error(old ? 'Your server needs its new version for this.' : 'The server no longer has that song.');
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
export const prepare = id => ask(`/prepare/${encodeURIComponent(id)}`, 10000);

// "tell" hears how far it is, 0 to 1, and whether the song is on its way to the phone yet
export async function download(match, tell = null) {
  const bar = tell && match.id.startsWith('yt-') ? follow(match, tell) : null;
  try {
    const song = await receive(match, bar ? bar.received : tell ?? (() => {}));
    tell?.(1, true);
    return song;
  } catch (e) {
    // A download that broke off halfway can't say why, so ask
    if (match.id.startsWith('yt-') && e.message !== LOGIN) { await hello().catch(() => {}); if (server.login) throw new Error(LOGIN); }
    throw e;
  } finally { bar?.stop(); }
}
// First the server opens the song on YouTube, which takes longest and can't be measured: the bar creeps
// towards 45%. Then it follows the server's download up to 75%, and the way to the phone after that.
const OPEN = 0.45, HERE = 0.75;
function follow(match, tell) {
  let share = 0, goal = 0, sending = false, stopped = false, asked = 0;
  const timer = setInterval(async () => {
    share = Math.max(share, share + (goal - share) * 0.5, share < OPEN ? share + (OPEN - share) * 0.04 : 0);
    tell(share, sending);
    if (sending || asked) return;
    asked = 1;
    try {
      const { share: done, size } = await (await ask(`/progress/${encodeURIComponent(match.id)}`, 5000)).json();
      if (size) match.size = size;
      if (done > 0) goal = Math.max(goal, OPEN + (HERE - OPEN) * done);
      asked = 0;
    } catch { setTimeout(() => { asked = 0; }, 3000); }      // an older server: then it only creeps
  }, 400);
  return {
    received(part) { if (stopped) return; sending = true; goal = HERE + (1 - HERE) * part; },
    stop() { stopped = true; clearInterval(timer); }
  };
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
