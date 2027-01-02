import { lib, ORDERS } from './library.js';
import { player, log, report } from './player.js';
import { ALL, ONE, OFF, moveItem } from './queue.js';
import { addAll, addFetched } from './importer.js';
import * as pi from './server.js';
import { SUGGESTED, NAME, finding, hooks, isKeeping, suggest, suggestWeekly, loadPictures as suggestedPictures, listen, refuse, keep, loads, loadAhead, share as loadShare } from './discover.js';
import { LANGUAGES, sorting, unsorted, updatePlaylists, sortSongs, choose, tryAgain, pauseWhile } from './lang.js';

export const VERSION = '1.10';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const count = n => `${n} song${n === 1 ? '' : 's'}`;
const mmss = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const home = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------- themes, the same five as the iPhone app ---------- */
const KEYS = ['page', 'header', 'accent', 'onaccent', 'current', 'player', 'surface', 'text', 'soft', 'strong', 'onstrong'];
const THEMES = {
  sunny: ['Sunny', false, 'FFF6DC FFD700 FFD700 000000 FFD700 00ADFF FFFFFF 000000 4A4533 06008B FFFFFF'],
  purple: ['Purple night', true, '08060D 35136B A970FF 000000 35136B 3F1A80 1E1730 FFFFFF C2B8D6 BB90FF 000000'],
  green: ['Green night', true, '121212 1B1B1B 1ED760 000000 173D26 14532D 2A2A2A FFFFFF B8B8B8 1ED760 000000'],
  ember: ['Ember', true, '15100D 5A2A0E FF8A2B 000000 4F260D 6B2F0C 2C211B FFFFFF D1BFB3 FF9F52 000000'],
  rose: ['Rose', false, 'FFF0F3 FF9DB5 8A1035 FFFFFF FFC6D3 FF7D9C FFFFFF 000000 5C3A44 8A1035 FFFFFF']
};
const colors = id => Object.fromEntries(THEMES[id][2].split(' ').map((c, i) => [KEYS[i], `#${c}`]));
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };
let theme = THEMES[recall('mp.theme')] ? recall('mp.theme') : 'sunny';
function paint() {
  const c = colors(theme), style = document.documentElement.style;
  for (const k of KEYS) style.setProperty(`--${k}`, c[k]);
  style.setProperty('--slide', c.strong);
  style.colorScheme = THEMES[theme][1] ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = view === 'player' ? c.player : c.header;
}

/* ---------- icons ---------- */
const solid = (d, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const line = (d, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const P = {
  play: 'M7 3l14 9-14 9z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z', next: 'M4 4l12 8-12 8zM17 4h3v16h-3z', prev: 'M20 4L8 12l12 8zM4 4h3v16H4z',
  shuf: 'M3 6h3l11 12h4M3 18h3l4-4.5M13.5 9.500L17 6h4M18 3l3 3-3 3M18 15l3 3-3 3', rep: 'M4 11V9a3 3 0 013-3h13M17 3l3 3-3 3M20 13v2a3 3 0 01-3 3H4M7 21l-3-3 3-3',
  queue: 'M4 6h16M4 12h16M4 18h9M17 16v5l4-2.500z', moon: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z', down: 'M5 9l7 7 7-7', x: 'M6 6l12 12M18 6L6 18', grip: 'M5 9h14M5 15h14',
  dots: 'M5 10a2 2 0 100 4 2 2 0 000-4zM12 10a2 2 0 100 4 2 2 0 000-4zM19 10a2 2 0 100 4 2 2 0 000-4z',
  note: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z', lists: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  sort: 'M7 4v16M3 16l4 4 4-4M13 6h8M13 12h6M13 18h4',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', plus: 'M12 5v14M5 12h14', pen: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  ok: 'M4 12l6 6L20 6', fetch: 'M7 18a5 5 0 01-.500-9.970A6 6 0 0118 9.500 4.300 4.300 0 0117.500 18M12 11v9M9 17l3 3 3-3', after: 'M4 6h16M4 12h10M4 18h10M18 11v8M14 15h8', back: 'M15 5l-7 7 7 7', world: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', star: 'M12 3l2.200 6.300L21 11l-6.800 2L12 20l-2.200-7L3 11l6.800-1.700z', heart: 'M12 20C5 15 3 12 3 8.500A4.500 4.500 0 0112 7a4.500 4.500 0 019 1.500C21 12 19 15 12 20z', renew: 'M20 11a8 8 0 10-2 6M20 4v7h-7',
  train: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12'
};

/* ---------- pieces ---------- */
let paging = null;             // the page change that is under way
let view = 'songs', openList = null, editing = false, search = '', sheet = null, target = null, menuList = null;
let nowOpen = false, training = false, busy = null, update = false, space = null;
const picture = id => { const u = lib.thumbs.get(id); return u ? `<img src="${u}" alt="" loading="lazy" decoding="async">` : line(P.note, 22); };
let order = ORDERS[recall('mp.sort')] ? recall('mp.sort') : 'title';
const skips = s => s.skips ? `skipped ${s.skips} time${s.skips === 1 ? '' : 's'}` : 'never skipped';
const plays = s => s.plays ? `${s.plays} play${s.plays === 1 ? '' : 's'}` : 'not played yet';
const words = (s, more = '') => `<span class="art">${picture(s.id)}</span><span class="t"><b dir="auto">${esc(s.title)}</b>${more ? `<span><bdi>${esc(s.artist)}</bdi>, ${more}</span>` : `<span dir="auto">${esc(s.artist)}</span>`}</span>`;
const songRow = (s, list = '') => `<div class="sw" data-i="${s.id}"><span class="hint">${line(P.queue)}</span><div class="song${s.id === player.queue.current ? ' on' : ''}"><button class="go" data-a="play" data-i="${s.id}" data-l="${list}">${words(s, list ? '' : order === 'plays' ? plays(s) : order === 'skips' ? skips(s) : '')}</button><button class="ic" data-a="menu" data-i="${s.id}" data-l="${list}" aria-label="More for ${esc(s.title)}">${solid(P.dots)}</button></div></div>`;
// How far the server is with a song that isn't saved
function loadState(id) {
  const now = loadShare(id), { state = 'none', share = 0, why = '' } = loads.get(id) ?? {};
  if (now !== null) return ['loading', now, 'Loading'];
  return { here: ['here', 1, 'Ready'], loading: ['loading', 0.1 + 0.85 * share, 'Loading'], waiting: ['waiting', 0, 'Waiting'], failed: ['failed', 1, why || "Couldn't load"] }[state] ?? ['none', 0, 'Not loaded yet'];
}
const loadBar = id => { const [state, share, text] = loadState(id); return `<span class="load ${state}" data-load="${id}"><i><u style="width:${Math.round(share * 100)}%"></u></i><em>${esc(text)}</em></span>`; };
// A song that isn't saved: keep it, or not
const tryRow = s => `<div class="sw" data-i="${s.id}"><span class="hint">${line(P.queue)}</span><div class="song${s.id === player.queue.current ? ' on' : ''}"><button class="go" data-a="play" data-i="${s.id}" data-l="${SUGGESTED}">${words(s, s.plays ? 'listened' : '').replace(/<\/span>$/, `${loadBar(s.id)}</span>`)}</button>${isKeeping(s.id) ? '<span class="saving" role="status">Saving</span>' : `<button class="ic" data-a="no" data-i="${s.id}" aria-label="No, remove ${esc(s.title)}">${line(P.x, 22)}</button><button class="ic" data-a="keep" data-i="${s.id}" aria-label="Keep ${esc(s.title)}">${line(P.heart)}</button>`}</div></div>`;
// "id" is the place in the queue, for the rows that can be tapped to jump there
const moveRow = (s, w, n, id) => s ? `<div class="song q" data-w="${w}" data-n="${n}"><button class="ic" data-a="drop" data-w="${w}" data-n="${n}" aria-label="Remove ${esc(s.title)}">${line(P.x, 20)}</button>${id ? `<button class="go" data-a="jump" data-w="${w}" data-i="${id}" aria-label="Play ${esc(s.title)} now">${words(s)}</button>` : `<div class="go">${words(s)}</div>`}<button class="ic grip" aria-label="Move ${esc(s.title)}, use arrow keys">${line(P.grip)}</button></div>` : '';
const mosaic = ids => { const l = ids.slice(0, ids.length > 3 ? 4 : 1); return `<span class="quad${l.length > 1 ? '' : ' one'}">${l.map(i => `<span>${picture(i)}</span>`).join('')}</span>`; };
const songsOf = ids => ids.map(i => lib.song(i)).filter(Boolean);
const found = () => { const f = search.toLowerCase().trim(); return lib.sorted(order).filter(s => !f || `${s.title} ${s.artist} ${s.album ?? ''}`.toLowerCase().includes(f)); };
const actions = (a, b) => `<div class="acts"><button class="pill" data-a="${a}">${solid(P.play, 18)}Play</button><button class="pill alt" data-a="${b}">${line(P.shuf, 20)}Shuffle</button></div>`;

let toastTimer;
function say(text, time = 2400) {
  $('toast').textContent = text;
  $('toast').classList.add('open');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('open'), time);
}

/* ---------- screens ---------- */
function drawSongs() {
  const list = found();
  $('install').innerHTML = (isPhone && !home ? `<div class="card tip"><h2>Install it first</h2><p>Tap Share, then Add to Home Screen, and open it from there. Songs you add here in Safari won't show up in the installed app.</p></div>` : '') + loginCard();
  $('songs').innerHTML = progress() + (lib.data.songs.length
    ? (list.length ? actions('all', 'mix') + `<button class="sort" data-a="sort" aria-label="Sort songs, now ${ORDERS[order][0]}">${line(P.sort, 20)}${ORDERS[order][0]}</button>` + list.map(s => songRow(s)).join('') : `<p class="empty">No songs on this phone match that.</p><button class="wide" data-a="fetch">Fetch it from your server</button>`)
    : busy ? '' : `<p class="empty">No songs yet. Add MP3 or M4A files from this phone, or a .zip with songs in it.</p><button class="wide" data-a="add">Add songs</button>`);
}
const progress = () => busy ? `<div class="card" role="status"><h2>${esc(busy.text)}</h2><p>Keep the app open until it's done.</p><div class="work"><i style="width:${Math.round(busy.share * 100)}%"></i></div></div>` : '';
// Moves the bar that is on screen, without drawing the page again
function moveBar(box, text, share) {
  const card = $(box).querySelector('.card[role=status]');
  if (!card) return false;
  if (card.firstElementChild.textContent !== text) card.firstElementChild.textContent = text;
  card.querySelector('.work i').style.width = `${Math.round(share * 100)}%`;
  return true;
}

const daysLeft = () => Math.ceil((lib.data.suggested + 7 * 864e5 - Date.now()) / 864e5);
const suggestedTile = () => `<button class="pl" data-a="list" data-i="${SUGGESTED}">${lib.data.tries.length ? mosaic(lib.data.tries.map(s => s.id)) : `<span class="quad one"><span>${line(P.star, 56)}</span></span>`}<span class="t"><b>${NAME}</b><span>${finding.now ? 'Finding songs' : lib.data.tries.length ? count(lib.data.tries.length) : 'New every week'}</span></span></button>`;
function readyText() {
  const all = lib.data.tries.map(s => loadState(s.id)[0]), n = k => all.filter(x => x === k).length;
  return `${n('here')} of ${all.length} ready to play${n('failed') ? `, ${n('failed')} couldn't load. Tap one to try it again` : n('here') < all.length ? '. The others take longer to start' : ''}.`;
}
// Moves the bars that are on screen. Asks the server every two seconds, while the list is open
let polling = false;
function moveLoads() {
  for (const box of document.querySelectorAll('[data-load]')) {
    const [state, share, text] = loadState(box.dataset.load);
    box.className = `load ${state}`;
    box.querySelector('u').style.width = `${Math.round(share * 100)}%`;
    if (box.lastElementChild.textContent !== text) box.lastElementChild.textContent = text;
  }
  if ($('ready')) $('ready').textContent = readyText();
}
async function pollLoads() {
  if (polling) return;
  polling = true;
  let start = true;
  while (!document.hidden && view === 'list' && openList === SUGGESTED && pi.server.address && lib.data.tries.length) {
    const login = pi.server.login;
    try { await loadAhead(start); start = false; if (login !== pi.server.login && still()) drawSuggested(); } catch (e) { if (e.old) break; }
    for (let n = 0; n < 4; n++) { moveLoads(); await new Promise(ok => setTimeout(ok, 500)); }
  }
  polling = false;
}
function drawSuggested() {
  pollLoads();
  const songs = lib.data.tries, days = daysLeft();
  $('v-list').innerHTML = `<div class="top"><div class="row1"><button class="ic" data-a="back" aria-label="Back to playlists" style="margin-left:-12px">${line(P.back)}</button></div><h1>${NAME}</h1><p>${songs.length ? `${count(songs.length)}. ` : ''}${lib.data.suggested && days > 0 ? `New ones in ${days} day${days === 1 ? '' : 's'}` : 'New ones every week'}</p></div>`
    + (finding.now ? `<div class="card" role="status"><h2>Finding songs for you</h2><p>It takes about a minute. Keep the app open.</p><div class="work"><i style="width:${Math.round(finding.share * 100)}%"></i></div></div>` : finding.note ? `<div class="card"><h2>That didn't work</h2><p>${esc(finding.note)}</p></div>` : '')
    + loginCard()
    + (songs.length ? `<p class="how" id="ready">${readyText()}</p>` : '')
    + (songs.length ? actions('tplay', 'tmix') + `<p class="how">These play from your server and aren't saved on this phone. Tap the heart to keep one. Skip one early or tap the X and it's gone for good.</p>` + songs.map(tryRow).join('')
      : finding.now ? '' : `<p class="empty">${pi.server.address ? 'Songs you may like, picked from what you play most. They play without being saved, and you keep the ones you like.' : 'This needs your song server. Connect it first.'}</p>`)
    + (finding.now ? '' : pi.server.address ? `<button class="wide" data-a="suggest">Find 30 new songs now</button>${songs.length ? '<p class="how">Songs you listened to stay until you decide. The others make room for new ones.</p>' : ''}` : '<button class="wide" data-a="serverset">Set up the song server</button>');
}

function drawLists() {
  $('lists').innerHTML = lib.data.playlists.length || pi.server.address || lib.data.tries.length
    ? `<div class="grid">${suggestedTile()}${lib.data.playlists.map(p => `<button class="pl" data-a="list" data-i="${p.id}">${mosaic(p.songs)}<span class="t"><b dir="auto">${esc(p.name)}</b><span>${count(p.songs.length)}</span></span></button>`).join('')}</div>`
    : '<p class="empty">No playlists yet. Tap the plus to make one.</p>';
}

function drawList() {
  if (openList === SUGGESTED) return drawSuggested();
  const p = lib.playlist(openList);
  if (!p) { $('v-list').innerHTML = ''; if (view === 'list') view = 'lists'; return; }
  const songs = songsOf(p.songs);
  $('v-list').innerHTML = `<div class="top"><div class="row1"><button class="ic" data-a="back" aria-label="Back to playlists" style="margin-left:-12px">${line(P.back)}</button><button class="small" data-a="edit">${editing ? 'Done' : 'Edit'}</button></div>`
    + (editing ? `<input class="name" id="plname" maxlength="60" aria-label="Playlist name" autocomplete="off" value="${esc(p.name)}">` : `<h1 dir="auto">${esc(p.name)}</h1><p>${count(songs.length)}</p>`) + '</div>'
    + (editing ? songs.map((s, n) => moveRow(s, 'list', n)).join('') : songs.length ? actions('plist', 'pmix') + songs.map(s => songRow(s, p.id)).join('')
      : '<p class="empty">Nothing here yet. Add songs below, or hold a song in Songs and drop it on this playlist.</p>')
    + `<button class="wide" data-a="addsongs">Add songs</button>${editing ? '<button class="wide alt" data-a="askdel">Delete playlist</button>' : ''}`;
}

const languageName = s => LANGUAGES[s.language] ?? ({ none: 'None', check: 'Not sure' }[s.language] ?? (s.language ? 'Another language' : 'Not checked yet'));
const serverCard = () => `<div class="card"><h2>Song server</h2><p>${pi.server.address ? `Connected to <span dir="ltr" style="overflow-wrap:anywhere">${esc(pi.server.address.replace('https://', ''))}</span>. Tap the cloud in Songs to fetch a song from it.` : 'Fetch songs from your own Raspberry Pi. The app sends it the title and artist, and it sends back the closest match.'}</p><button class="wide alt" data-a="serverset">${pi.server.address ? 'Change' : 'Set up'}</button></div>`;
// The server's YouTube login ran out. It goes away once the server has a new one
const serverName = () => { try { return new URL(pi.server.address).hostname; } catch { return 'your-pi'; } };
const loginCard = () => pi.server.address && pi.server.login ? `<div class="card tip" role="alert"><h2>YouTube login ran out</h2><p>Your server can't download new songs until you send it a new cookies file. From your PC, with your own user name on the Pi:</p><p dir="ltr" style="overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;font-family:monospace">scp cookies.txt USER@${esc(serverName())}:.song-server-cookies.txt</p><button class="wide" data-a="checklogin">I sent it, check again</button></div>` : '';
async function checkLogin() {
  if (!pi.server.address) return;
  const was = pi.server.login;
  try { await pi.hello(); } catch { return; }
  if (was !== pi.server.login && !sheet && !dragging && !editing && !paging) draw();
}
function languageCard() {
  const total = lib.data.songs.length, unclear = unsorted().length, left = lib.data.songs.filter(s => !s.language).length;
  if (!total) return '';
  const state = sorting.running && left ? `Checking, ${count(left)} to go.` : left ? 'Stopped. It needs a connection and carries on by itself.' : 'All songs are checked.';
  return `<div class="card"><h2>Playlists by language</h2><p>Arabic, English, Spanish, Hebrew and German songs get their own playlists. A song in more than one language goes with most of the artist's songs.</p>${left ? `<div class="work"><i style="width:${Math.round((1 - left / total) * 100)}%"></i></div>` : ''}<p>${state}${unclear ? ` ${count(unclear)} couldn't be sorted.` : ''}</p>`
    + (unclear ? '<button class="wide" data-a="unsorted">Choose for those songs</button><button class="wide alt" data-a="tryagain">Check them again</button>' : '')
    + '<p>To find the language, the artist and title are looked up on lrclib.net, a free lyrics site. To change a song, tap its three dots, then Language.</p></div>';
}
const size = b => b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`;
function drawMore() {
  const bytes = lib.data.songs.reduce((n, s) => n + (s.size || 0), 0), gone = lib.data.deleted.length + lib.data.deletedPlaylists.length + lib.data.tried.length;
  $('more').innerHTML = (update ? `<div class="card tip"><h2>A new version is ready</h2><button class="wide" data-a="restart">Restart the app</button></div>` : '') + progress()
    + `<div class="card"><h2>Your songs</h2><p>${count(lib.data.songs.length)}, ${size(bytes)} on this phone.${space ? ` About ${size(space)} left for the app.` : ''}</p><button class="wide" data-a="add">Add songs</button><p>Pick MP3, M4A or FLAC files, or a .zip with songs in it. Songs are copied into the app, so keep the originals. Deleting the app deletes its copies.</p>`
    + (gone ? `<p>Songs and automatic playlists you deleted don't come back by themselves, and no song is suggested twice.</p><button class="wide alt" data-a="allow">Allow them again</button>` : '') + '</div>'
    + loginCard() + serverCard()
    + languageCard()
    + `<div class="card"><h2>Theme</h2><div class="themes">${Object.entries(THEMES).map(([id, [name]]) => { const c = colors(id); return `<button data-a="theme" data-v="${id}" aria-pressed="${id === theme}"><i style="background:${c.page}"><u style="height:26px;background:${c.header}"></u><u style="margin:10px 10px 0;height:8px;border-radius:4px;background:${c.text}"></u><u style="margin:7px 34px 0 10px;height:8px;border-radius:4px;background:${c.soft}"></u><u style="margin:9px 8px 0;height:18px;border-radius:7px;background:${c.player}"></u></i>${esc(name)}</button>`; }).join('')}</div></div>`
    + (lib.data.songs.some(s => s.sample) ? `<div class="card"><h2>Sample songs</h2><p>Music by Kevin MacLeod (incompetech.com), licensed under Creative Commons By Attribution 4.0.</p><button class="wide alt" data-a="nosamples">Remove sample songs</button></div>` : '')
    + `<div class="card"><h2>Playback report</h2><p>If the music ever stops by itself, copy this and send it to Claude. It lists song names and times.</p><button class="wide alt" data-a="report">Copy report</button></div>`
    + `<p class="empty" style="font-size:14px">Version ${VERSION}</p>`;
}

const sleepText = () => player.sleep === null ? 'Sleep timer' : player.sleep === 'end' ? 'End of song' : `${mmss((player.sleep - Date.now()) / 1000)} left`;
let coverFor = null, coverUrl = null;
async function bigCover(id) {
  if (coverFor === id) return;
  coverFor = id;
  const blob = await lib.cover(id).catch(() => null);
  if (coverFor !== id) return;
  if (coverUrl) URL.revokeObjectURL(coverUrl);
  coverUrl = blob ? URL.createObjectURL(blob) : null;
  const box = $('cover');
  if (box && coverUrl) box.innerHTML = `<img src="${coverUrl}" alt="">`;
}
function drawNow() {
  const s = player.song, q = player.queue;
  $('mini').hidden = !s;
  if (!s) { if (nowOpen) showNow(false); $('now').innerHTML = ''; return; }
  $('miniinfo').innerHTML = words(s);
  $('miniinfo').setAttribute('aria-label', `Now playing: ${s.title}, ${s.artist}`);
  $('now').classList.toggle('train', training);
  const repeat = ['off', 'all songs', 'this song'][q.repeat];
  $('now').innerHTML = `<div class="row1"><button class="ic" data-a="shut" aria-label="Close player">${line(P.down, 28)}</button><p>Playing from<b dir="auto">${esc(q.source)}</b></p><button class="ic" data-a="menu" data-i="${s.id}" data-l="" aria-label="More for this song">${solid(P.dots)}</button></div>
  <div class="big" id="big"><div id="cover">${coverFor === s.id && coverUrl ? `<img src="${coverUrl}" alt="">` : picture(s.id)}</div></div>
  <h2 dir="auto">${esc(s.title)}</h2><p class="by" dir="auto" id="by">${esc(s.artist)}</p>
  ${s.stream ? `<div class="choose">${isKeeping(s.id) ? '<span role="status">Saving</span>' : `<button data-a="no" data-i="${s.id}">${line(P.x, 22)}No</button><button data-a="keep" data-i="${s.id}">${line(P.heart, 22)}Keep</button>`}</div>` : ''}
  <div class="seek"><input type="range" id="seek" min="0" max="1000" step="1" aria-label="Song position"><div class="ends"><span id="el"></span><span id="re"></span></div></div>
  <div class="ctl"><button class="ic tog" data-a="shuf" aria-label="Shuffle" aria-pressed="${q.shuffled}">${line(P.shuf)}</button><button class="ic" data-a="prev" aria-label="Previous song">${solid(P.prev, 32)}</button><button class="play" data-a="toggle" id="bigplay"></button><button class="ic" data-a="next" aria-label="Next song">${solid(P.next, 32)}</button><button class="ic tog" data-a="rep" aria-label="Repeat, ${repeat}" aria-pressed="${q.repeat !== OFF}">${q.repeat === ONE ? '<b>1</b>' : line(P.rep)}</button></div>
  <div class="tools"><button class="more" data-a="queue">${line(P.queue, 22)}Queue</button><button class="more" data-a="sleep">${line(P.moon, 22)}<span id="slt"></span></button><button data-a="train">${line(P.train, 22)}${training ? 'Normal player' : 'Training'}</button></div>`;
  bigCover(s.id);
  tick();
}
let dragSeek = false;
function tick() {
  const d = player.duration, pos = player.position, share = d ? Math.min(1, pos / d) : 0;
  $('minibar').style.width = `${share * 100}%`;
  const s = $('seek');
  if (s && !dragSeek) { s.value = share * 1000; showSeek(share); }
  if ($('slt')) $('slt').textContent = sleepText();
  const by = player.loading ? `Getting it from your server, ${Math.round((loadShare(player.queue.current) ?? 0) * 100)}%` : player.song?.artist;
  if ($('by') && $('by').textContent !== by) $('by').textContent = by;
  for (const [b, z] of [[$('miniplay'), 26], [$('bigplay'), 34]]) if (b && b.dataset.s !== String(player.playing)) {
    b.dataset.s = player.playing;
    b.innerHTML = solid(player.playing ? P.pause : P.play, z);
    b.setAttribute('aria-label', player.playing ? 'Pause' : 'Play');
  }
}
function showSeek(share) {
  const d = player.duration;
  $('seek').style.setProperty('--p', `${share * 100}%`);
  $('seek').setAttribute('aria-valuetext', mmss(share * d));
  $('el').textContent = mmss(share * d);
  $('re').textContent = `-${mmss(d - share * d)}`;
}

function draw() {
  if (paging) return;          // the swipe draws again when it ends
  for (const v of ['songs', 'lists', 'list', 'more']) $(`v-${v}`).hidden = v !== view;
  $('tabs').innerHTML = [['songs', 'Songs', 'note'], ['lists', 'Playlists', 'lists'], ['more', 'Settings', 'gear']].map(([v, n, p]) =>
    `<button data-a="tab" data-v="${v}"${v === view || (v === 'lists' && view === 'list') ? ' aria-current="page"' : ''}>${line(P[p], 22)}${n}</button>`).join('');
  ({ songs: drawSongs, lists: drawLists, list: drawList, more: drawMore })[view]();
  drawNow();
}
// While music plays only the marked row and the player change, so long lists aren't rebuilt.
let shown = '';
player.onChange = () => {
  if (document.hidden) return;
  awake();
  for (const r of document.querySelectorAll('.sw')) r.lastElementChild.classList.toggle('on', r.dataset.i === player.queue.current);
  const s = player.song, now = JSON.stringify([s?.id, s?.title, s?.artist, player.queue.source, player.queue.shuffled, player.queue.repeat, training, s?.stream, s && isKeeping(s.id)]);
  if (now !== shown || !s) { shown = now; drawNow(); } else tick();
  if (sheet === 'queue' && !dragging) openSheet('queue');
};
player.onTick = tick;
player.say = say;

/* ---------- panels ---------- */
function openSheet(kind) {
  $('toast').classList.remove('open');
  const same = sheet === kind, e = $('sheet'), top = same ? e.querySelector('.body')?.scrollTop ?? 0 : 0, s = lib.song(target), q = player.queue;
  sheet = kind;
  let title = '', html = '';
  const option = (a, icon, text, extra = '') => `<button class="opt" data-a="${a}" ${extra}>${line(P[icon])}${text}</button>`;
  if (kind === 'queue') {
    title = 'Queue';
    html = player.song ? `<div class="lab">Now playing</div><div class="song on"><div class="go">${words(player.song)}</div></div>` : '';
    if (q.user.length) html += `<div class="lab">Next in queue<button data-a="clear">Clear queue</button></div>${q.user.map((x, n) => moveRow(lib.song(x.song), 'user', n, x.id)).join('')}`;
    // Long lists: the first 200 are enough to see and change
    if (q.context.length) html += `<div class="lab" dir="auto">Next from: ${esc(q.source)}</div>${q.context.slice(0, 200).map((x, n) => moveRow(lib.song(x.song), 'context', n, x.id)).join('')}`;
    if (q.context.length > 200) html += `<p class="empty">And ${count(q.context.length - 200)} more</p>`;
  } else if (kind === 'sleep') {
    title = 'Sleep timer';
    html = [5, 15, 30, 45, 60].map(m => `<button class="opt" data-a="setsleep" data-m="${m}">${m} minutes</button>`).join('')
      + `<button class="opt${player.sleep === 'end' ? ' on' : ''}" data-a="setsleep" data-m="end">End of this song</button>${player.sleep !== null ? '<button class="opt" data-a="setsleep" data-m="off">Turn off timer</button>' : ''}`;
  } else if (kind === 'menu') {
    title = s.title;
    const list = lib.playlist(menuList);
    html = (s.stream ? option('keep', 'heart', 'Keep this song', `data-i="${s.id}"`) + option('no', 'x', 'No, remove it', `data-i="${s.id}"`) : '') + option('playnext', 'after', 'Play next') + option('addq', 'queue', 'Add to queue') + option('pick', 'plus', s.stream ? 'Keep and add to playlist' : 'Add to playlist');
    if (!s.stream) html += (list ? option('unlist', 'x', `Remove from ${esc(list.name)}`) : '') + option('language', 'world', `Language: ${languageName(s)}`) + option('details', 'pen', 'Edit title and artist') + option('asksong', 'bin', 'Delete song');
  } else if (kind === 'details') {
    title = 'Edit song';
    html = `<form class="form" id="df"><label for="dt">Title</label><input id="dt" dir="auto" maxlength="200" autocomplete="off" value="${esc(s.title)}"><label for="da">Artist</label><input id="da" dir="auto" maxlength="200" autocomplete="off" value="${esc(s.artist)}"><button class="wide">Save changes</button></form>`;
  } else if (kind === 'asksong') {
    title = `Delete ${s.title}?`;
    html = '<p>It leaves this phone, your queue and all playlists. Your original file stays where it is.</p><button class="wide" data-a="delsong">Delete song</button><button class="wide alt" data-a="close">Keep it</button>';
  } else if (kind === 'askdel') {
    title = `Delete ${lib.playlist(openList).name}?`;
    html = '<p>Only the playlist goes. Its songs stay in Songs.</p><button class="wide" data-a="dellist">Delete playlist</button><button class="wide alt" data-a="close">Keep it</button>';
  } else if (kind === 'addsongs') {
    title = 'Add songs';
    const has = new Set(lib.playlist(openList).songs);
    html = lib.sorted().map(x => `<button class="opt sw" data-a="flip" data-i="${x.id}" aria-pressed="${has.has(x.id)}">${words(x)}<span class="tick">${line(has.has(x.id) ? P.ok : P.plus)}</span></button>`).join('') || '<p class="empty">Add songs to the app first.</p>';
  } else if (kind === 'sort') {
    title = 'Sort songs';
    html = Object.entries(ORDERS).map(([id, [name]]) => `<button class="opt${id === order ? ' on' : ''}" data-a="setsort" data-v="${id}" aria-pressed="${id === order}">${name}</button>`).join('');
  } else if (kind === 'pick') {
    title = 'Add to playlist';
    html = lib.data.playlists.map(p => option('addto', 'lists', `<span dir="auto">${esc(p.name)}</span>`, `data-i="${p.id}"`)).join('') + option('newfor', 'plus', 'New playlist');
  } else if (kind === 'newlist') {
    title = 'New playlist';
    html = '<form class="form" id="nf"><input id="nn" dir="auto" maxlength="60" placeholder="Playlist name" aria-label="Playlist name" autocomplete="off"><button class="wide">Create playlist</button></form>';
  } else if (kind === 'serverset') {
    title = 'Song server';
    html = `<form class="form" id="sf"><label for="sa">Address</label><input id="sa" dir="ltr" inputmode="url" placeholder="https://name.tailnet.ts.net" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" value="${esc(pi.server.address)}"><label for="sk">Key</label><input id="sk" dir="ltr" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" value="${esc(pi.server.key)}"><p id="snote" role="status">The Pi shows both when you set it up.</p><button class="wide" id="sgo">Save and test</button></form>${pi.server.address ? '<button class="wide alt" data-a="serveroff">Disconnect</button>' : ''}`;
  } else if (kind === 'fetch') {
    title = 'Fetch song';
    html = `<form class="form" id="ff"><label for="ft">Song name</label><input id="ft" dir="auto" maxlength="200" autocomplete="off" enterkeyhint="search" value="${esc(wanted.title)}"><label for="fa">Artist (optional)</label><input id="fa" dir="auto" maxlength="200" autocomplete="off" enterkeyhint="search" value="${esc(wanted.artist)}"><button class="wide" id="fgo"${wanted.busy ? ' disabled' : ''}>${wanted.busy ? 'Searching' : 'Fetch song'}</button></form>`
      + (wanted.note ? `<p role="status" style="padding-top:10px">${esc(wanted.note)}</p>` : '')
      + wanted.matches.map((m, n) => `<div class="match">${onPhone(m) ? '' : `<button class="ic" data-a="listen" data-n="${n}" aria-label="Listen to ${esc(m.title)} without saving it">${solid(P.play, 22)}</button>`}<button class="opt" data-a="getmatch" data-n="${n}"><span class="art">${matchArt(m)}</span><span class="t"><b dir="auto">${esc(m.title)}</b><span dir="auto">${esc(m.artist)}${m.duration ? `, ${mmss(m.duration)}` : ''}</span></span><span class="tick">${line(onPhone(m) ? P.ok : P.fetch)}</span></button></div>`).join('')
      + (wanted.matches.length ? '<p class="how">Play lets you listen without saving. The cloud saves the song on this phone.</p>' : '');
  } else if (kind === 'language') {
    title = 'Language';
    html = `<p dir="auto">${esc(s.title)}, ${esc(s.artist)}</p>` + [...Object.entries(LANGUAGES), ['none', 'None of these']].map(([code, name]) => `<button class="opt${s.language === code ? ' on' : ''}" data-a="setlanguage" data-v="${code}">${name}</button>`).join('');
  } else if (kind === 'unsorted') {
    title = 'Choose the language';
    html = unsorted().map(x => `<button class="opt" data-a="asklanguage" data-i="${x.id}">${words(x)}</button>`).join('');
  } else if (kind === 'result') {
    title = 'Some songs were left out';
    html = target.map(x => `<p dir="auto" style="margin-bottom:8px">${esc(x)}</p>`).join('') + '<button class="wide" data-a="close">OK</button>';
  }
  e.innerHTML = `<header><h2 dir="auto">${esc(title)}</h2><button class="ic" data-a="close" aria-label="Close">${line(P.x)}</button></header><div class="body">${html}</div>`;
  e.className = `sheet open${['queue', 'addsongs', 'unsorted'].includes(kind) ? ' tall' : ''}`;
  e.inert = false;
  $('shade').classList.add('open');
  e.querySelector('.body').scrollTop = top;
  if (kind === 'newlist') $('nn').focus({ preventScroll: true });
}
function closeSheet() { sheet = null; $('sheet').classList.remove('open'); $('sheet').inert = true; $('shade').classList.remove('open'); document.activeElement?.blur?.(); }
function showNow(open) {
  nowOpen = open;
  $('now').classList.toggle('open', open);
  $('now').style.transform = '';
  $('now').inert = !open;
  document.querySelector('meta[name=theme-color]').content = colors(theme)[open ? 'player' : 'header'];
  awake();
}
// Keeps the screen on while songs are on their way to this phone, and in training while the big
// buttons show. iOS lets go of it when the app is left, so it is asked for again afterwards
let lock = null, locking = false;
async function awake() {
  const need = () => !document.hidden && (!!busy || finding.now || player.loading || lib.data.tries.some(s => isKeeping(s.id)) || (training && nowOpen));
  if (locking || need() === !!lock) return;
  locking = true;
  try {
    if (need()) { lock = await navigator.wakeLock?.request('screen') ?? null; lock?.addEventListener('release', () => { lock = null; }); }
    else await lock.release();
  } catch { locking = false; return; }
  locking = false;
  if (lock ? !need() : need() && navigator.wakeLock) awake();       // things changed meanwhile
}
document.addEventListener('visibilitychange', () => { awake(); if (!document.hidden) checkLogin(); if (!document.hidden && navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {}); });

/* ---------- fetching from the person's own server ---------- */
let wanted = { title: '', artist: '', matches: [], note: '', busy: false };
const sameSong = (a, b) => `${a.title}|${a.artist}`.toLowerCase() === `${b.title}|${b.artist}`.toLowerCase();
const onPhone = m => lib.data.songs.find(s => sameSong(s, m));
const matchArt = m => m.picture ? `<img src="${m.picture}" alt="">` : line(P.note, 22);
// The pictures come after the names, each as soon as the server has it. Without one the note stays
function loadPictures(mine) {
  mine.matches.forEach(async (m, n) => {
    const blob = await pi.picture(m).catch(() => null);
    if (!blob || wanted !== mine) return;
    m.picture = URL.createObjectURL(blob);
    const box = sheet === 'fetch' && $('sheet').querySelector(`[data-a="getmatch"][data-n="${n}"] .art`);
    if (box) box.innerHTML = matchArt(m);
  });
}
async function lookFor(title, artist) {
  for (const m of wanted.matches) if (m.picture) URL.revokeObjectURL(m.picture);
  const mine = wanted = { title, artist, matches: [], note: '', busy: true };
  openSheet('fetch');
  try {
    mine.matches = await pi.find(title, artist);
    if (!mine.matches.length) mine.note = 'Your server has nothing close to that. Check the spelling, or leave the artist empty.';
  } catch (e) { mine.note = e.message; }
  mine.busy = false;
  if (wanted !== mine || sheet !== 'fetch') return;
  if (artist && pi.clear(mine.matches)) return getMatch(mine.matches[0]);
  if (mine.matches.length) mine.note = 'Which one is it?';
  openSheet('fetch');
  loadPictures(mine);
}
async function getMatch(m) {
  const have = onPhone(m);
  if (have) { wanted.matches = []; closeSheet(); return say(`${have.title} is already on this phone`); }
  closeSheet();
  const got = await bring(async tell => {
    tell(`Fetching ${m.title}`, 0);
    return addFetched(m, await pi.download(m, (share, sending) => tell(sending ? `Saving ${m.title}` : `Fetching ${m.title}`, share)));
  });
  if (!got) return;
  wanted = { title: '', artist: '', matches: [], note: '', busy: false };
  search = $('find').value = '';
  const s = lib.song(got.id);
  log(`Fetched ${s.title}`);
  say(got.isNew ? `Added ${s.title} by ${s.artist}` : `${s.title} is already on this phone`);
}

/* ---------- languages ---------- */
let fromUnsorted = false;
pauseWhile(() => !!busy);
sorting.onChange = done => {
  if (document.hidden || dragging || editing || paging) return;
  if (view === 'more') drawMore(); else if (view === 'lists') drawLists(); else if (view === 'list' && done) drawList();
};
const carryOn = () => { if (!document.hidden && !busy && lib.data.songs.some(s => !s.language)) sortSongs(); };
window.addEventListener('online', carryOn);
document.addEventListener('visibilitychange', carryOn);

/* ---------- adding songs ---------- */
let lastDraw = 0;
async function bring(work) {
  if (busy) return say('Still adding songs');
  busy = { text: 'Getting ready', share: 0 };
  navigator.storage?.persist?.().catch(() => {});
  draw();
  awake();
  try {
    return await work((text, share) => {
      busy = { text, share };
      if (['songs', 'more'].includes(view) && moveBar(view, text, share)) return;
      if (Date.now() - lastDraw > 700) { lastDraw = Date.now(); if (!sheet && !dragging) ({ songs: drawSongs, more: drawMore })[view]?.(); }
    });
  } catch (e) {
    log(`Adding failed: ${e.message}`);
    say(e.name === 'QuotaExceededError' ? 'This phone is out of space' : `That didn't work. ${e.message}`);
  } finally {
    busy = null;
    awake();
    measure();
    if (!player.queue.current && lib.data.songs.length) player.start();
    updatePlaylists().then(() => { draw(); sortSongs(); });
  }
}
$('files').addEventListener('change', async e => {
  const files = [...e.target.files];
  if (!files.length) return;
  const r = await bring(tell => addAll(files, tell));
  e.target.value = '';
  if (!r) return;
  log(`Added ${r.added}, already here ${r.same}, failed ${r.failed.length}`);
  for (const f of r.failed.slice(0, 5)) log(`Left out: ${f}`);
  say(r.full ? `This phone is out of space. Added ${count(r.added)}.` : r.playlists.length ? `Added ${count(r.added)}. Playlist: ${r.playlists.join(', ')}` : r.added ? `Added ${count(r.added)}` : r.same ? 'Those songs are already here' : 'Nothing was added');
  if (r.failed.length) { target = r.failed.slice(0, 50); openSheet('result'); }
});
async function measure() {
  try { const e = await navigator.storage.estimate(); space = e.quota - e.usage; if (view === 'more') drawMore(); } catch {}
}

/* ---------- what the buttons do ---------- */
const editList = change => { const p = lib.playlist(openList); change(p); lib.save(); };
const queueTries = (id, shuffled) => player.play(id, lib.data.tries.map(s => s.id), NAME, shuffled);
const queueSong = id => { player.edit(q => q.enqueue(id)); say('Added to queue'); };
const addTo = async (id, list) => {
  if (lib.song(id)?.stream && !await keep(id)) return;        // only saved songs go in playlists
  const p = lib.playlist(list);
  if (p.songs.includes(id)) return say(`Already in ${p.name}`);
  p.songs.push(id);
  lib.save();
  say(`Added to ${p.name}`);
};
const A = {
  tab(d) { if (paging) return; if (view === d.v) $(`v-${view}`).scrollTo({ top: 0, behavior: 'smooth' }); finishEdit(); view = d.v; if (view === 'more') measure(); draw(); },
  list(d) { if (paging) return; openList = d.i; editing = false; preparePage('list'); $('v-list').scrollTop = 0; slidePage(1, true); },
  back() { if (paging) return; finishEdit(); preparePage('lists'); slidePage(0, true); },
  open: () => showNow(true), shut: () => showNow(false), close: closeSheet,
  toggle: () => player.toggle(), next: () => player.next(), prev: () => player.previous(),
  play(d) {
    if (d.l === SUGGESTED) return queueTries(d.i);
    const p = lib.playlist(d.l), list = p ? songsOf(p.songs) : found();
    player.play(d.i, list.map(s => s.id), p ? p.name : 'Songs');
  },
  all: () => player.play(null, found().map(s => s.id), 'Songs', false), mix: () => player.play(null, found().map(s => s.id), 'Songs', true),
  plist() { const p = lib.playlist(openList); player.play(null, songsOf(p.songs).map(s => s.id), p.name, false); },
  pmix() { const p = lib.playlist(openList); player.play(null, songsOf(p.songs).map(s => s.id), p.name, true); },
  tplay: () => queueTries(null, false), tmix: () => queueTries(null, true),
  jump(d) { player.jump(d.w, d.i); const body = $('sheet').querySelector('.body'); if (body) body.scrollTop = 0; },
  keep(d) { if (sheet) closeSheet(); return keep(d.i); },
  no(d) { if (sheet) closeSheet(); return refuse(d.i); },
  listen(d) { const m = wanted.matches[+d.n]; closeSheet(); listen(m); showNow(true); },
  async suggest() {
    if (finding.now) return;
    try { say(`Added ${count(await suggest())}`); } catch { say("That didn't work"); }
  },
  shuf: () => player.edit(q => q.toggleShuffle()),
  rep() { player.edit(q => q.cycleRepeat()); say({ [OFF]: 'Repeat off', [ALL]: 'Repeat all songs', [ONE]: 'Repeat this song' }[player.queue.repeat]); },
  queue: () => openSheet('queue'), sleep: () => openSheet('sleep'),
  train() { training = !training; player.onChange(); awake(); },
  menu(d) { fromUnsorted = false; target = d.i; menuList = d.l || null; openSheet('menu'); },
  playnext() { player.edit(q => q.playNext(target)); closeSheet(); say('Playing next'); },
  addq() { queueSong(target); closeSheet(); },
  pick: () => openSheet('pick'), details: () => openSheet('details'), asksong: () => openSheet('asksong'),
  addto(d) { closeSheet(); addTo(target, d.i).then(draw); },
  newlist() { target = null; openSheet('newlist'); }, newfor: () => openSheet('newlist'),
  clear() { player.edit(q => q.clearUser()); },
  drop(d) {
    if (d.w === 'list') { editList(p => { p.songs = songsOf(p.songs).map(s => s.id); p.songs.splice(+d.n, 1); }); drawList(); }
    else player.edit(q => q.removeItem(q[d.w][+d.n].id));
  },
  edit() { if (editing) finishEdit(); else editing = true; drawList(); },
  addsongs: () => openSheet('addsongs'), askdel: () => openSheet('askdel'),
  flip(d, b) {
    let on;
    editList(p => { const n = p.songs.indexOf(d.i); on = n < 0; on ? p.songs.push(d.i) : p.songs.splice(n, 1); });
    b.setAttribute('aria-pressed', on);
    b.querySelector('.tick').innerHTML = line(on ? P.ok : P.plus);
    drawList();
  },
  unlist() { const p = lib.playlist(menuList); p.songs = p.songs.filter(x => x !== target); lib.save(); closeSheet(); draw(); say(`Removed from ${p.name}`); },
  language: () => openSheet('language'), unsorted: () => openSheet('unsorted'),
  asklanguage(d) { target = d.i; fromUnsorted = true; openSheet('language'); },
  async setlanguage(d) {
    const s = lib.song(target), more = await choose(target, d.v), back = fromUnsorted && unsorted().length;
    if (back) openSheet('unsorted'); else { fromUnsorted = false; closeSheet(); }
    draw();
    say(`${LANGUAGES[d.v] ?? 'No language'} for ${s.title}${more ? ` and ${more} more by the same artist` : ''}`);
  },
  tryagain() { tryAgain(); drawMore(); },
  async dellist() { const p = lib.playlist(openList); editing = false; view = 'lists'; closeSheet(); await lib.deletePlaylist(p.id); draw(); say(`Deleted ${p.name}`); },
  async delsong() { const s = lib.song(target); closeSheet(); await player.delete([s.id]); draw(); say(`Deleted ${s.title}`); },
  setsleep(d) {
    player.setSleep(d.m === 'off' ? null : d.m === 'end' ? 'end' : Date.now() + d.m * 60000);
    closeSheet(); tick();
    say(d.m === 'off' ? 'Sleep timer off' : d.m === 'end' ? 'Stops after this song' : `Stops in ${d.m} minutes`);
  },
  fetch() {
    if (busy) return say('Still adding songs');
    if (!pi.server.address) return openSheet('serverset');
    if (search.trim()) wanted = { title: search.trim(), artist: '', matches: [], note: '', busy: false };
    openSheet('fetch');
  },
  getmatch: d => getMatch(wanted.matches[+d.n]),
  serverset: () => openSheet('serverset'),
  sort: () => openSheet('sort'),
  setsort(d) { order = d.v; remember('mp.sort', order); closeSheet(); drawSongs(); $('v-songs').scrollTo({ top: 0 }); },
  async checklogin() {
    try { await pi.hello(); } catch (e) { return say(e.message); }
    draw(); say(pi.server.login ? "Your server doesn't have a new file yet" : 'Your server has the new file');
  },
  serveroff() { pi.remember('', ''); closeSheet(); draw(); say('Disconnected'); },
  add: () => busy ? say('Still adding songs') : $('files').click(),
  async nosamples() { await player.delete(lib.data.songs.filter(s => s.sample).map(s => s.id)); draw(); say('Removed the sample songs'); },
  async allow() { await lib.forgetDeleted(); await updatePlaylists(); drawMore(); say('Allowed'); },
  theme(d) { theme = d.v; remember('mp.theme', theme); paint(); drawMore(); },
  async report() {
    const text = [`Music Player ${VERSION}, ${home ? 'Home Screen' : 'browser'}, ${count(lib.data.songs.length)}`, navigator.userAgent, '', report()].join('\n');
    try { await navigator.clipboard.writeText(text); say('Report copied'); } catch { say("Couldn't copy. Take a screenshot instead."); }
  },
  restart: () => location.reload()
};
function finishEdit() {
  const name = $('plname')?.value.trim();
  if (editing && name) editList(p => { p.name = name; });
  editing = false;
}
let swallow = 0;
document.addEventListener('click', e => {
  if (Date.now() < swallow) { swallow = 0; e.preventDefault(); return; }
  const b = e.target.closest('[data-a]');
  if (b) A[b.dataset.a](b.dataset, b);
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'ff') {
    const title = $('ft').value.trim();
    if (!title) return $('ft').focus();
    if (wanted.busy) return;
    document.activeElement?.blur?.();
    lookFor(title, $('fa').value.trim());
  } else if (e.target.id === 'sf') {
    if (!$('sa').value.trim()) return $('sa').focus();
    if (!$('sk').value.trim()) return $('sk').focus();
    pi.remember($('sa').value, $('sk').value);
    $('sgo').disabled = true; $('snote').textContent = 'Testing the connection';
    let note, fine = false;
    try { const n = await pi.hello(); fine = true; note = `Connected. Your server has ${count(n)}.`; } catch (x) { note = x.message; }
    if (view === 'more') drawMore();
    if (sheet !== 'serverset') return;
    if (fine) { closeSheet(); say(note); } else { $('sgo').disabled = false; $('snote').textContent = note; }
  } else if (e.target.id === 'df') {
    const title = $('dt').value.trim(), s = lib.song(target);
    if (!title) return $('dt').focus();
    Object.assign(s, { title, artist: $('da').value.trim() || 'Unknown artist', edited: true });
    if (s.language === 'check') { delete s.language; sortSongs(); }
    lib.save(); closeSheet(); draw(); player.detailsChanged(); say('Changes saved');
  } else {
    const name = $('nn').value.trim();
    if (!name) return $('nn').focus();
    const song = target;
    closeSheet();
    if (song && lib.song(song)?.stream && !await keep(song)) return;
    const p = lib.addPlaylist(name, song ? [song] : []);
    target = song;
    if (!target) { openList = p.id; view = 'list'; }
    draw(); say(target ? `Added to ${name}` : `Created ${name}`);
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'find') { search = e.target.value; drawSongs(); }
  if (e.target.id === 'seek') { dragSeek = true; showSeek(e.target.value / 1000); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'seek') { dragSeek = false; player.seek(e.target.value / 1000 * player.duration); }
});
$('find').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });

/* ---------- moving songs up and down ---------- */
let dragging = null;
function reorder(w, a, b) {
  const length = w === 'list' ? songsOf(lib.playlist(openList).songs).length : player.queue[w].length;
  b = Math.max(0, Math.min(length - 1, b));
  if (w === 'list') { editList(p => { p.songs = songsOf(p.songs).map(s => s.id); moveItem(p.songs, a, b); }); drawList(); }
  else player.edit(q => q.move(w, a, b));
  return b;
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') sheet ? closeSheet() : showNow(false);
  const g = e.target.closest?.('.grip');
  if (g && /^Arrow(Up|Down)$/.test(e.key)) {
    e.preventDefault();
    const { w, n } = g.parentNode.dataset, k = reorder(w, +n, +n + (e.key === 'ArrowUp' ? -1 : 1));
    document.querySelector(`.q[data-w=${w}][data-n="${k}"] .grip`)?.focus();
  }
});
const app = $('app');
app.addEventListener('pointerdown', e => {
  const g = e.target.closest('.grip');
  if (!g) return;
  const r = g.parentNode;
  dragging = { r, y: e.clientY, h: r.offsetHeight, box: r.closest('.body, .view'), top: r.closest('.body, .view').scrollTop, now: e.clientY };
  g.setPointerCapture(e.pointerId);
  r.classList.add('drag');
  requestAnimationFrame(follow);
});
app.addEventListener('pointermove', e => { if (dragging) dragging.now = e.clientY; });
const moved = () => dragging.now - dragging.y + dragging.box.scrollTop - dragging.top;
function follow() {
  if (!dragging) return;
  const { r, h, box, now } = dragging, b = box.getBoundingClientRect();
  if (now < b.top + 70) box.scrollTop -= 7;
  if (now > b.bottom - (box.classList.contains('view') ? 190 : 70)) box.scrollTop += 7;
  const dy = moved(), n = +r.dataset.n, k = n + Math.round(dy / h);
  r.style.transform = `translateY(${dy}px)`;
  for (const o of box.querySelectorAll(`.q[data-w=${r.dataset.w}]`)) if (o !== r) {
    const m = +o.dataset.n;
    o.style.transform = m > n && m <= k ? `translateY(-${h}px)` : m < n && m >= k ? `translateY(${h}px)` : '';
  }
  requestAnimationFrame(follow);
}
const letGo = e => {
  if (!dragging) return;
  const { r, h } = dragging, n = +r.dataset.n, to = e.type === 'pointercancel' ? n : n + Math.round(moved() / h);
  dragging = null;
  reorder(r.dataset.w, n, to);
};
app.addEventListener('pointerup', letGo);
app.addEventListener('pointercancel', letGo);

/* ---------- swiping between pages ---------- */
// Songs, Playlists and Settings lie side by side. An open playlist lies on top of Playlists,
// and swiping right pulls it away again.
const PAGES = ['songs', 'lists', 'more'], DRAW = { songs: drawSongs, lists: drawLists, list: drawList, more: drawMore };
const beside = step => view === 'list' ? (step < 0 ? 'lists' : null) : PAGES[PAGES.indexOf(view) + step] ?? null;
function preparePage(to) {
  paging = { from: view, to, wide: app.clientWidth, left: PAGES.indexOf(to) < PAGES.indexOf(view) };
  DRAW[to]();
  $(`v-${to}`).hidden = false;
}
// dx is how far the page on screen has moved
function placePage(dx) {
  const { from, to, wide, left } = paging, move = (v, x) => { $(`v-${v}`).style.transform = `translateX(${x}px)`; };
  move(from, dx);
  if (from === 'list') move(to, (dx - wide) * 0.3);          // the page below follows slowly
  else move(to, dx + (left ? -wide : wide));
}
// Finishes the swipe. "at" is where an opening playlist starts: 1 is fully off the screen.
function slidePage(at, arrive) {
  const p = paging, pages = [$(`v-${p.from}`), $(`v-${p.to}`)], opening = p.to === 'list';
  if (opening) { pages[1].style.transform = `translateX(${at * p.wide}px)`; pages[0].style.transform = 'none'; }
  else if (!pages[0].style.transform) placePage(0);
  $('v-list').classList.add('over');
  pages[1].getBoundingClientRect();                          // start from here
  for (const v of pages) v.classList.add('glide');
  if (opening) { pages[1].style.transform = 'none'; pages[0].style.transform = `translateX(${-0.3 * p.wide}px)`; }
  else placePage(arrive ? (p.from === 'list' || p.left ? p.wide : -p.wide) : 0);
  p.done = true;
  setTimeout(() => {
    for (const v of pages) { v.classList.remove('glide'); v.style.transform = ''; }
    $('v-list').classList.remove('over');
    paging = null;
    if (arrive) { if (p.from === 'list') editing = false; view = p.to; if (view === 'more') measure(); }
    draw();
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 270);
}

/* ---------- slide right to queue, hold to drop on a playlist, pull the player down ---------- */
const ENOUGH = 80;
let g = null;
app.addEventListener('touchstart', e => {
  if (e.touches.length > 1) return stopTouch();
  if (paging) return;
  const t = e.touches[0], row = e.target.closest('.view .sw'), cover = e.target.closest('#big');
  if (cover) { g = { kind: 'pull', x: t.clientX, y: t.clientY }; return; }
  if (!e.target.closest('.view') || e.target.closest('.grip')) return;
  g = { kind: null, row, song: row?.dataset.i, x: t.clientX, y: t.clientY, edge: t.clientX - app.getBoundingClientRect().left < 32, trail: [] };
  if (row) g.timer = setTimeout(() => lift(), 420);
}, { passive: true });
app.addEventListener('touchmove', e => {
  if (!g) return;
  const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
  if (g.kind === 'pull') { $('now').classList.add('pull'); $('now').style.transform = `translateY(${Math.max(0, dy)}px)`; g.dy = dy; return; }
  if (g.kind === 'lift') { e.preventDefault(); return carry(t.clientX, t.clientY); }
  if (!g.kind) {
    if (Math.hypot(dx, dy) < 9) return;
    clearTimeout(g.timer);
    const flat = Math.abs(dx) > Math.abs(dy) * 1.5;
    if (flat && dx > 0 && g.row && !g.edge) g.kind = 'slide';
    else {
      const to = flat && beside(dx > 0 ? -1 : 1);
      if (!to) { g = null; return; }
      document.activeElement?.blur?.();
      g.kind = 'page'; g.start = dx;
      preparePage(to);
      $('v-list').classList.add('over');
    }
  }
  if (e.cancelable) e.preventDefault();
  if (g.kind === 'page') {
    const back = g.start > 0, x = back ? Math.max(0, dx - g.start) : Math.min(0, dx - g.start);
    g.trail.push([e.timeStamp, x]);
    if (g.trail.length > 6) g.trail.shift();
    g.dx = x;
    return placePage(x);
  }
  g.dx = dx <= ENOUGH ? Math.max(0, dx) : ENOUGH + (dx - ENOUGH) * .3;
  g.row.lastElementChild.style.transform = `translateX(${g.dx}px)`;
  g.row.firstElementChild.style.width = `${Math.max(0, g.dx - 12)}px`;
}, { passive: false });
function lift() {
  g.kind = 'lift';
  const s = lib.song(g.song), c = document.createElement('div');
  c.className = 'ghost';
  c.innerHTML = words(s);
  app.append(c);
  g.ghost = c;
  $('tray').innerHTML = `<p>Drop it on</p><div><span class="tgt" data-t="queue">Queue</span>${lib.data.playlists.map(p => `<span class="tgt" data-t="${p.id}" dir="auto">${esc(p.name)}</span>`).join('')}</div>`;
  $('tray').classList.add('open');
  carry(g.x, g.y);
}
function carry(x, y) {
  const b = app.getBoundingClientRect();
  g.ghost.style.transform = `translate(${x - b.left - 60}px,${y - b.top - 76}px)`;
  const hit = document.elementFromPoint(x, y)?.closest('.tgt');
  for (const o of $('tray').querySelectorAll('.tgt')) o.classList.toggle('hit', o === hit);
  g.hit = hit?.dataset.t;
}
function stopTouch(finished) {
  if (!g) return;
  const was = g;
  g = null;
  clearTimeout(was.timer);
  if (was.kind) swallow = Date.now() + 350;
  if (was.kind === 'pull') { swallow = 0; $('now').classList.remove('pull'); if (finished && was.dy > 110) showNow(false); else $('now').style.transform = ''; }
  if (was.kind === 'page') {
    // Far enough, or a quick flick in the same direction
    const way = Math.sign(was.start), [t0, x0] = was.trail[0] ?? [0, 0], [t1, x1] = was.trail.at(-1) ?? [0, 0];
    const speed = t1 > t0 ? (x1 - x0) / (t1 - t0) * way : 0, far = Math.abs(was.dx ?? 0) / paging.wide;
    const arrive = !!finished && speed > -0.2 && (far > 0.4 || (speed > 0.35 && far > 0.04));
    if (arrive) finishEdit();
    slidePage(0, arrive);
  }
  if (was.kind === 'slide') {
    const card = was.row.lastElementChild;
    if (finished && was.dx >= ENOUGH) queueSong(was.song);
    card.classList.add('back');
    card.style.transform = '';
    was.row.firstElementChild.style.width = '';
    setTimeout(() => card.classList.remove('back'), 240);
  }
  if (was.kind === 'lift') {
    was.ghost.remove();
    $('tray').classList.remove('open');
    if (finished && was.hit) was.hit === 'queue' ? queueSong(was.song) : addTo(was.song, was.hit).then(() => view === 'songs' || draw());
  }
}
app.addEventListener('touchend', () => stopTouch(true));
app.addEventListener('touchcancel', () => stopTouch(false));
document.addEventListener('contextmenu', e => { if (e.target.closest('.sw, .now')) e.preventDefault(); });

/* ---------- suggested songs ---------- */
const still = () => !document.hidden && !dragging && !paging && !editing && !g;
hooks.changed = () => {
  awake();
  if (!still()) return;
  if (view === 'lists') drawLists();
  else if (view === 'list' && openList === SUGGESTED && !(finding.now && moveBar('v-list', 'Finding songs for you', finding.share))) drawSuggested();
  drawNow();
};
hooks.kept = () => { measure(); updatePlaylists().then(() => { if (still()) draw(); sortSongs(); }); };
const weekly = () => suggestWeekly().then(n => { if (n) say(`${count(n)} new in ${NAME}`); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { weekly(); if (view === 'list' && openList === SUGGESTED) pollLoads(); } });

/* ---------- start ---------- */
$('fetchtop').innerHTML = line(P.fetch, 24);
$('addtop').innerHTML = $('newtop').innerHTML = line(P.plus, 22);
$('mininext').innerHTML = solid(P.next);
paint();
try { await lib.load(); player.start(); } catch (e) { log(`Library didn't open: ${e?.message}`); say("Couldn't open your songs. Close the app and open it again."); }
draw();
measure();
carryOn();
checkLogin();
suggestedPictures();
setTimeout(() => { weekly(); loadAhead(true).catch(() => {}); }, 4000);      // first let the app open

// Works offline, and picks up new versions by itself
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller, opened = Date.now();
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    if (Date.now() - opened < 15000 && !player.playing && !busy && !sheet) location.reload();
    else { update = true; if (view === 'more') drawMore(); }
  });
  navigator.serviceWorker.register('sw.js').catch(e => log(`Offline mode failed: ${e.message}`));
}
