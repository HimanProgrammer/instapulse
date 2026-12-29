// Shared safety helpers for the API routes: timeouts, retries, rate limit, input checks.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fetch with a timeout. Only reads (GET) are retried: repeating a post could publish it twice.
export async function fetchT(url, opts = {}, { timeout = 15000, retries = 2 } = {}) {
  const tries = !opts.method || opts.method === 'GET' ? retries : 0;
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
      if (i < tries && (r.status === 429 || r.status >= 500)) { await r.body?.cancel(); await sleep(400 * 2 ** i); continue; }
      return r;
    } catch (e) {
      if (i < tries) { await sleep(400 * 2 ** i); continue; }
      const slow = e.name === 'TimeoutError';
      throw new Error(slow ? 'The service took too long to answer. Please try again.' : 'Could not reach the service. Please try again.');
    }
  }
}

// Simple limiter. Each server instance counts on its own, so treat it as a brake
// against floods, not an exact limit. Returns true when the request was refused.
const hits = new Map();
export function limited(req, res, name, max = 60, windowMs = 60000) {
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const now = Date.now(), k = `${name}:${ip}`;
  if (hits.size > 5000) for (const [key, v] of hits) if (v.until < now) hits.delete(key);
  let h = hits.get(k);
  if (!h || h.until < now) hits.set(k, (h = { n: 0, until: now + windowMs }));
  if (++h.n <= max) return false;
  res.setHeader('Retry-After', String(Math.ceil((h.until - now) / 1000)));
  res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
  return true;
}

// Ids go into API paths, so only accept what a real id looks like.
export const safeId = (v) => { const s = String(v ?? ''); if (!/^[\w=-]{1,200}$/.test(s)) throw new Error('Invalid id'); return s; };

const privateIp = (ip) => {
  const v4 = ip.replace(/^::ffff:/i, '');
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128);
  }
  return /^(::1?$|f[cd]|fe[89ab])/i.test(ip);
};
// The server downloads media from a link the user gives: only public https addresses.
export async function publicUrl(u) {
  let url; try { url = new URL(u); } catch { throw new Error('Media link is not valid'); }
  if (url.protocol !== 'https:') throw new Error('Media link must start with https://');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const ips = await lookup(host, { all: true }).catch(() => []);
  if (!ips.length || ips.some((x) => privateIp(x.address))) throw new Error('Media link is not reachable');
  return url.toString();
}
export async function fetchMedia(u) {
  let url = await publicUrl(u);
  for (let i = 0; i < 4; i++) { // check every redirect too
    const r = await fetchT(url, { redirect: 'manual' }, { timeout: 50000, retries: 0 });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = await publicUrl(new URL(r.headers.get('location'), url).toString()); continue; }
    if (!r.ok) throw new Error('Could not download media');
    return r;
  }
  throw new Error('Could not download media');
}

// Login links carry a random value that must come back in the same browser,
// so nobody can slip their own account into someone else's app.
export function newState(res) {
  const s = randomBytes(16).toString('hex');
  res.setHeader('Set-Cookie', `ip_state=${s}; Path=/api; Max-Age=900; HttpOnly; Secure; SameSite=Lax`);
  return s;
}
export function checkState(req, res) {
  const c = /(?:^|;\s*)ip_state=([a-f0-9]{32})/.exec(req.headers.cookie || '')?.[1];
  res.setHeader('Set-Cookie', 'ip_state=; Path=/api; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
  return !!c && sameText(c, String(req.query.state || ''));
}
export function sameText(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); }
