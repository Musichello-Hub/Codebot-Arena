// Challenge links: your bot, compressed into the part of the URL after '#'. Browsers never send that part
// to the server, so a challenge needs no backend: whoever opens the link fights your code in their browser.
export const MAX_CODE = 100_000;

const toB64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
// stops reading past `limit` bytes, so a tiny link cannot inflate into gigabytes
async function pipe(bytes, stream, limit = 400_000) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), parts = [];
  let size = 0;
  for (let r; !(r = await reader.read()).done;) {
    size += r.value.length;
    if (size > limit) { reader.cancel(); throw new Error('link too big'); }
    parts.push(r.value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** { mode, name, code, seed } -> string for `#c=` */
export async function pack({ mode, name, code, seed }) {
  return toB64url(await pipe(new TextEncoder().encode(JSON.stringify({ v: 1, mode, name, code, seed })), new CompressionStream('deflate-raw')));
}

/** string from `#c=` -> { mode, name, code, seed }; throws on anything malformed (the link is untrusted) */
export async function unpack(s, modes) {
  if (typeof s !== 'string' || s.length > 200_000 || !/^[\w-]+$/.test(s)) throw new Error('broken link');
  let c;
  try { c = JSON.parse(new TextDecoder().decode(await pipe(fromB64url(s), new DecompressionStream('deflate-raw')))); }
  catch (e) { throw new Error(e.message === 'link too big' ? e.message : 'broken link'); }
  if (c?.v !== 1 || !modes.includes(c.mode)) throw new Error('unknown mode');
  if (typeof c.code !== 'string' || c.code.length > MAX_CODE) throw new Error('bad bot code');
  const name = typeof c.name === 'string' ? c.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) : '';
  return { mode: c.mode, name: name || 'anonymous', code: c.code, seed: Number.isInteger(c.seed) && c.seed > 0 ? c.seed : 1 };
}
