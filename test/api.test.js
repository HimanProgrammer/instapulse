// Run: npm test   (no network needed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchT, limited, safeId, publicUrl, newState, checkState } from '../lib/http.js';
import publish from '../api/publish.js';
import oauth from '../api/oauth.js';

const real = globalThis.fetch;
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status });
const mkRes = () => ({ h: {}, code: 200, setHeader(k, v) { this.h[k] = v; return this; }, status(c) { this.code = c; return this; },
  json(o) { this.body = o; return this; }, send(b) { this.body = b; return this; }, writeHead(c, h) { this.code = c; Object.assign(this.h, h); return this; }, end() { return this; } });
test.afterEach(() => { globalThis.fetch = real; });

test('reads are retried, posts are not', async () => {
  let n = 0; globalThis.fetch = async () => (++n < 3 ? reply({}, 503) : reply({ ok: 1 }));
  assert.equal((await fetchT('https://x')).status, 200); assert.equal(n, 3);
  n = 0; assert.equal((await fetchT('https://x', { method: 'POST' })).status, 503); assert.equal(n, 1);
});
test('a hanging service times out', async () => {
  globalThis.fetch = (_u, o) => new Promise((_r, no) => { const t = setTimeout(() => {}, 5000); o.signal.addEventListener('abort', () => { clearTimeout(t); no(o.signal.reason); }); });
  await assert.rejects(fetchT('https://x', {}, { timeout: 30, retries: 0 }), /too long/);
});
test('rate limit', () => {
  const req = { headers: { 'x-real-ip': '1.1.1.1' } };
  assert.equal(limited(req, mkRes(), 't', 2), false); assert.equal(limited(req, mkRes(), 't', 2), false);
  const r = mkRes(); assert.equal(limited(req, r, 't', 2), true); assert.equal(r.code, 429);
});
test('bad ids and private links are refused', async () => {
  assert.equal(safeId('17890_123'), '17890_123');
  assert.throws(() => safeId('me/media?x=1'));
  for (const u of ['http://example.com/a.mp4', 'https://127.0.0.1/a', 'https://169.254.169.254/latest', 'https://10.0.0.5/x', 'https://[::1]/x', 'nope'])
    await assert.rejects(publicUrl(u), undefined, u);
});
test('login state must match the browser', () => {
  const r = mkRes(); const s = newState(r); const cookie = r.h['Set-Cookie'].split(';')[0];
  assert.equal(checkState({ headers: { cookie }, query: { state: s } }, mkRes()), true);
  assert.equal(checkState({ headers: {}, query: { state: s } }, mkRes()), false);
  assert.equal(checkState({ headers: { cookie }, query: { state: 'ip' } }, mkRes()), false);
});
test('oauth callback without state is refused', async () => {
  process.env.FB_APP_ID = 'a'; process.env.FB_APP_SECRET = 'b';
  const r = mkRes(); await oauth({ method: 'GET', headers: { host: 'h' }, query: { p: 'facebook', code: 'c' } }, r);
  assert.equal(r.code, 302); assert.match(r.h.Location, /oauth_error/);
});
test('a container already published is not published again', async () => {
  const calls = []; globalThis.fetch = async (u, o) => { calls.push([u, o?.method]); return reply(/status_code/.test(u) ? { status_code: 'PUBLISHED' } : { user_id: '1' }); };
  const r = mkRes(); await publish({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { action: 'publish', container: '9' } }, r);
  assert.equal(r.body.already, true); assert.ok(!calls.some(([u]) => u.includes('media_publish')));
});
