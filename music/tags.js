// Reads the title, artist, album and cover out of MP3, M4A and FLAC files.
const latin = new TextDecoder('windows-1252'), utf8 = new TextDecoder();
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const seven = (b, at) => (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3];
const clean = s => s.replace(/\0[\s\S]*$/, '').trim();

function words(b) {
  const kind = b[0], rest = b.subarray(1);
  if (kind === 0) return clean(latin.decode(rest));
  if (kind === 3) return clean(utf8.decode(rest));
  const big = kind === 2 || (rest[0] === 0xfe && rest[1] === 0xff);
  return clean(new TextDecoder(big ? 'utf-16be' : 'utf-16le').decode(rest).replace(/^\ufeff/, ''));
}

function id3(b) {
  const version = b[3], out = {};
  let end = Math.min(b.length, 10 + seven(b, 6)), at = 10;
  if (b[5] & 0x80 && version < 4) {        // undo "unsynchronisation": FF 00 -> FF
    const plain = new Uint8Array(end);
    let n = 0;
    for (let i = 0; i < end; i++) { plain[n++] = b[i]; if (i >= 10 && b[i] === 0xff && b[i + 1] === 0) i++; }
    b = plain.subarray(0, n); end = n;
  }
  if (b[5] & 0x40 && version > 2) at += version === 4 ? seven(b, 10) : u32(b, 10) + 4;
  const old = version === 2, head = old ? 6 : 10;
  const names = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album' };
  while (at + head < end && b[at]) {
    const name = ascii(b, at, old ? 3 : 4);
    const size = old ? (b[at + 3] << 16) | (b[at + 4] << 8) | b[at + 5] : version === 4 ? seven(b, at + 4) : u32(b, at + 4);
    if (size <= 0 || at + head + size > end) break;
    let body = b.subarray(at + head, at + head + size);
    if (version === 4 && b[at + 9] & 1) body = body.subarray(4);
    if (names[name]) out[names[name]] ||= words(body);
    else if ((name === 'APIC' || name === 'PIC') && !out.picture) {
      const kind = body[0];
      let i = 1;
      if (old) i += 3; else { while (i < body.length && body[i]) i++; i++; }
      i++;                                  // picture type
      if (kind === 1 || kind === 2) { while (i + 1 < body.length && (body[i] || body[i + 1])) i += 2; i += 2; }
      else { while (i < body.length && body[i]) i++; i++; }
      if (i < body.length) out.picture = body.slice(i);
    }
    at += head + size;
  }
  return out;
}

function flac(b) {
  const out = {};
  for (let at = 4, last = false; !last && at + 4 < b.length;) {
    last = !!(b[at] & 0x80);
    const kind = b[at] & 0x7f, size = (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3];
    const c = b.subarray(at + 4, at + 4 + size), v = new DataView(c.buffer, c.byteOffset, c.length);
    if (kind === 4) {
      let i = 4 + v.getUint32(0, true), n = v.getUint32(i, true);
      for (i += 4; n-- && i + 4 <= c.length;) {
        const len = v.getUint32(i, true), text = utf8.decode(c.subarray(i + 4, i + 4 + len)), eq = text.indexOf('=');
        const name = text.slice(0, eq).toLowerCase();
        if (['title', 'artist', 'album'].includes(name)) out[name] ||= text.slice(eq + 1).trim();
        i += 4 + len;
      }
    } else if (kind === 6 && !out.picture) {
      let i = 4;
      i += 4 + v.getUint32(i);
      i += 4 + v.getUint32(i) + 16;
      out.picture = c.slice(i + 4, i + 4 + v.getUint32(i));
    }
    at += 4 + size;
  }
  return out;
}

function mp4(b) {
  const out = {}, names = { '\u00a9nam': 'title', '\u00a9ART': 'artist', '\u00a9alb': 'album', covr: 'picture' };
  (function walk(at, end) {
    while (at + 8 <= end) {
      let size = u32(b, at), head = 8;
      const name = ascii(b, at + 4, 4);
      if (size === 1) { size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12); head = 16; }
      if (size === 0) size = end - at;
      if (size < head || at + size > end) return;
      if (['moov', 'udta', 'ilst'].includes(name)) walk(at + head, at + size);
      else if (name === 'meta') walk(at + head + 4, at + size);
      else if (names[name]) {
        const d = at + head, value = b.slice(d + 16, d + u32(b, d));
        out[names[name]] ??= name === 'covr' ? value : clean(utf8.decode(value));
      }
      at += size;
    }
  })(0, b.length);
  return out;
}

export function readTags(bytes) {
  try {
    if (ascii(bytes, 0, 3) === 'ID3') return id3(bytes);
    if (ascii(bytes, 0, 4) === 'fLaC') return flac(bytes);
    if (ascii(bytes, 4, 4) === 'ftyp') return mp4(bytes);
  } catch (e) { console.warn('Tags could not be read', e); }
  return {};
}

// "01 - Artist - Title (Official Video)" -> artist and title
export function fromName(name) {
  const text = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\s*\d{1,3}\s*[.)-]\s+/, '')
    .replace(/[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|hd|hq|4k|\d{2,3}\s?kbps)\b[^)\]]*[)\]]/gi, ' ')
    .replace(/\s+\d{2,3}\s?kbps\s*$/i, '').replace(/\s+/g, ' ').trim();
  const cut = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return cut ? { artist: cut[1].trim(), title: cut[2].trim() } : { artist: '', title: text || name };
}
