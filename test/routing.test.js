// 経路 API の試験。実際の OSRM には送らない（架空の応答だけ。詳細設計 9 章）
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  OSRM_DEMO, RouteError, createOsrm, createThrottle, osrmUrl, parseOsrm,
} from '../src/routing/osrm.js';
import { createRouter } from '../src/routing/index.js';

const A = [140.1, 30.1];
const B = [140.2, 30.2];

/** 架空の OSRM の応答 */
const okBody = (coords = [A, B], distance = 15000, duration = 900) => ({
  code: 'Ok',
  routes: [{ geometry: { type: 'LineString', coordinates: coords }, distance, duration }],
  waypoints: coords.length ? [{ location: coords[0] }, { location: coords[coords.length - 1] }] : [],
});

const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

/** 待たずに進む時計 */
function fakeClock() {
  let t = 0;
  const waits = [];
  return {
    now: () => t,
    sleep: async (ms) => {
      waits.push(ms);
      t += ms;
    },
    waits,
  };
}

test('osrmUrl: 詳細設計 7.2 の形（経度,緯度 を ; でつなぎ、全体の線を GeoJSON で）', () => {
  assert.equal(
    osrmUrl(OSRM_DEMO, [A, B]),
    'https://router.project-osrm.org/route/v1/driving/140.100000,30.100000;140.200000,30.200000?overview=full&geometries=geojson',
  );
  assert.ok(osrmUrl('https://example.test/', [A, B]).startsWith('https://example.test/route/v1/'));
});

test('parseOsrm: 7.1 の形にそろえ、道路に寄せた経由地も返す', () => {
  const r = parseOsrm(okBody());
  assert.deepEqual(r.geometry, { type: 'LineString', coordinates: [A, B] });
  assert.equal(r.distanceM, 15000);
  assert.equal(r.durationS, 900);
  assert.deepEqual(r.waypoints, [A, B]);
});

test('parseOsrm: NoRoute は no-route、形が合わなければ bad-response', () => {
  assert.throws(() => parseOsrm({ code: 'NoRoute' }), (e) => e instanceof RouteError && e.reason === 'no-route');
  assert.throws(() => parseOsrm({ code: 'Ok', routes: [] }), (e) => e.reason === 'bad-response');
  assert.throws(() => parseOsrm(null), (e) => e.reason === 'bad-response');
});

test('createThrottle: 前の要求の開始から 1 秒空けて次を出す', async () => {
  const clock = fakeClock();
  const throttle = createThrottle({ minIntervalMs: 1000, now: clock.now, sleep: clock.sleep });
  const starts = [];
  await Promise.all([1, 2, 3].map(() => throttle(async () => starts.push(clock.now()))));
  assert.deepEqual(starts, [0, 1000, 2000]);
});

test('createThrottle: 失敗しても列は止まらない', async () => {
  const clock = fakeClock();
  const throttle = createThrottle({ now: clock.now, sleep: clock.sleep });
  await assert.rejects(throttle(async () => { throw new Error('x'); }));
  assert.equal(await throttle(async () => 'ok'), 'ok');
});

test('createOsrm: 429・5xx は 1 秒待って 1 回だけやり直す', async () => {
  const clock = fakeClock();
  const throttle = createThrottle({ now: clock.now, sleep: clock.sleep });
  const replies = [json(503, {}), json(200, okBody())];
  const urls = [];
  const route = createOsrm({ fetch: async (url) => (urls.push(url), replies.shift()), throttle, sleep: clock.sleep });
  const r = await route([A, B]);
  assert.equal(r.distanceM, 15000);
  assert.equal(urls.length, 2);
  assert.ok(clock.waits.includes(1000));
});

test('createOsrm: やり直しても 429 なら、理由を付けて失敗する', async () => {
  const clock = fakeClock();
  const throttle = createThrottle({ now: clock.now, sleep: clock.sleep });
  let n = 0;
  const route = createOsrm({ fetch: async () => (n++, json(429, {})), throttle, sleep: clock.sleep });
  await assert.rejects(route([A, B]), (e) => e instanceof RouteError && e.reason === 'http' && e.status === 429);
  assert.equal(n, 2);
});

test('createOsrm: 400 の NoRoute はやり直さない', async () => {
  const clock = fakeClock();
  let n = 0;
  const route = createOsrm({
    fetch: async () => (n++, json(400, { code: 'NoRoute' })),
    throttle: createThrottle({ now: clock.now, sleep: clock.sleep }),
    sleep: clock.sleep,
  });
  await assert.rejects(route([A, B]), (e) => e.reason === 'no-route');
  assert.equal(n, 1);
});

test('createOsrm: 時間切れ（10 秒）は timeout として 1 回やり直す', async () => {
  const clock = fakeClock();
  let n = 0;
  const hang = (url, { signal }) =>
    new Promise((_, reject) => {
      n++;
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  const route = createOsrm({
    fetch: hang,
    throttle: createThrottle({ now: clock.now, sleep: clock.sleep }),
    sleep: clock.sleep,
    timeoutMs: 5,
  });
  await assert.rejects(route([A, B]), (e) => e.reason === 'timeout');
  assert.equal(n, 2);
});

test('createOsrm: 利用者の取り消しは、やり直さずにそのまま返す', async () => {
  const clock = fakeClock();
  const ctl = new AbortController();
  let n = 0;
  const route = createOsrm({
    fetch: async () => {
      n++;
      ctl.abort();
      throw new DOMException('aborted', 'AbortError');
    },
    throttle: createThrottle({ now: clock.now, sleep: clock.sleep }),
    sleep: clock.sleep,
  });
  await assert.rejects(route([A, B], { signal: ctl.signal }), (e) => !(e instanceof RouteError));
  assert.equal(n, 1);
});

test('createRouter: 同じ点の並びは 1 回だけ呼び、失敗は覚えない', async () => {
  let n = 0;
  let fail = true;
  const router = createRouter({
    impl: async () => {
      n++;
      if (fail) throw new RouteError('x', { reason: 'http' });
      return parseOsrm(okBody());
    },
  });
  await assert.rejects(router.route([A, B]));
  assert.equal(router.size, 0);
  fail = false;
  const [r1, r2] = await Promise.all([router.route([A, B]), router.route([A, B])]);
  assert.equal(r1, r2);
  assert.equal(n, 2);
  await router.route([B, A]);
  assert.equal(n, 3);
});

test('createRouter: 点が 2 つ未満なら呼ばない。知らない種類は作らない', async () => {
  const router = createRouter({ impl: async () => assert.fail('呼ばない') });
  await assert.rejects(router.route([A]), RangeError);
  assert.throws(() => createRouter({ provider: 'unknown' }));
});

test('createRouter: proxy は { points } を POST し、7.1 の形を受ける', async () => {
  const calls = [];
  const router = createRouter({
    provider: 'proxy',
    fetch: async (url, init) => {
      calls.push([url, init]);
      return json(200, { geometry: { type: 'LineString', coordinates: [A, B] }, distanceM: 1, durationS: 2 });
    },
  });
  const r = await router.route([A, B]);
  assert.equal(calls[0][0], '/api/route');
  assert.equal(calls[0][1].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0][1].body), { points: [A, B] });
  assert.deepEqual(r.waypoints, []);
});
