// 経由地の提案・書き出し・経路の詳細（M5）の試験。架空の座標（海の上）だけを使う（詳細設計 9 章）
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bestInsertion, nearOverlap, suggestWaypoints } from '../src/waypoints/greedy.js';
import { MARK, routeNovelty, runsOf } from '../src/novelty/route.js';
import { evaluateRoute } from '../src/candidates/route-score.js';
import { gmapsDirUrl } from '../src/export/gmaps.js';
import { toGpx } from '../src/export/gpx.js';
import { toKml } from '../src/export/kml.js';
import { esc } from '../src/export/xml.js';
import { canMove, fileName, moveStop } from '../src/ui/detail.js';

const O = [140.1, 30.1];
const D = [140.2, 30.1];

test('routeNovelty（detail）: 往復の帰りは「走る予定」、未走行の区間は線の集まりになる', () => {
  const go = [O, D];
  const r = routeNovelty([go, [D, O]], new Set(), { detail: true });
  assert.ok(r.marks[0].every((m) => m === MARK.fresh));
  assert.ok(r.marks[1].every((m) => m === MARK.planned));
  const fresh = runsOf(r.legPoints, r.marks, MARK.fresh);
  assert.equal(fresh.length, 1);
  assert.deepEqual(fresh[0][0], O);
  assert.equal(runsOf(r.legPoints, r.marks, MARK.covered).length, 0);
});

test('runsOf: 続く部分ごとに分け、1 点だけの部分は捨てる', () => {
  const pts = [[[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]];
  const marks = [[0, 0, 1, 0, 1]];
  assert.deepEqual(runsOf(pts, marks, 0), [[[0, 0], [1, 0]]]);
});

test('evaluateRoute: 往復の重なりの点と、未走行の区間を返す', async () => {
  const r = await evaluateRoute([O, D, O], { budget: { kind: 'distance', value: 100 } }, {
    route: async (points) => ({
      geometry: { type: 'LineString', coordinates: [O, D, O] },
      distanceM: 20000,
      durationS: 1800,
      waypoints: points,
    }),
    loadFine: async () => new Set(),
  });
  assert.equal(r.ratio, 0.5);
  assert.ok(r.overlap.length > 100); // 帰りの点（約 9.6 km ÷ 25 m）
  assert.equal(r.freshLines.length, 1);
  assert.equal(r.inBudget, true);
  assert.deepEqual(r.points, [O, D, O]);
});

test('bestInsertion: 直線での回り道が最も短い位置に入れる', () => {
  const pts = [O, D, O];
  assert.equal(bestInsertion([O, D], [140.15, 30.12]), 1);
  // 帰りの区間（D → O）の途中に入れても行きと同じ回り道なので、先に見つかる位置（1）
  assert.equal(bestInsertion(pts, [140.15, 30.1]), 1);
  assert.equal(bestInsertion([O, [140.15, 30.1], D, O], [140.18, 30.1]), 2);
});

test('nearOverlap: 重なりから近い順に、除く id を除いて返す', () => {
  const overlap = Array.from({ length: 41 }, (_, k) => [140.1 + k * 0.0025, 30.1]);
  const pool = [
    { id: 'far', coord: [140.15, 30.3] },
    { id: 'near', coord: [140.15, 30.11] },
    { id: 'mid', coord: [140.15, 30.13] },
    { id: 'skip', coord: [140.15, 30.1] },
  ];
  assert.deepEqual(nearOverlap(overlap, pool, { exclude: new Set(['skip']) }).map((c) => c.id), ['near', 'mid']);
  assert.deepEqual(nearOverlap([], pool), []);
});

/** 架空の評価: 経由地 1 つにつき、未走行の距離が gain[id] m・時間が 600 秒増える。予算は経由地 3 つまで */
function fakeEvaluate(pool, gain, { overlapAfter = true } = {}) {
  const byKey = new Map(pool.map((c) => [c.coord.join(','), c.id]));
  const calls = [];
  const evaluate = async (points) => {
    const ids = points.map((p) => byKey.get(p.join(','))).filter(Boolean);
    calls.push(ids);
    if (ids.includes('broken')) throw new Error('経路なし');
    const freshM = 1000 + ids.reduce((s, id) => s + (gain[id] ?? 0), 0);
    return {
      points,
      freshM,
      durationS: 3600 + 600 * ids.length,
      inBudget: !ids.includes('over'),
      overlap: overlapAfter ? [O, D] : [],
    };
  };
  return { evaluate, calls };
}

const base = { points: [O, D, O], route: { freshM: 1000, durationS: 3600, overlap: [O, D] } };
const near = (id, k) => ({ id, coord: [140.1 + k * 0.001, 30.101] });

test('suggestWaypoints: 増えが最大のものを順に足し、上限 3 つで止める', async () => {
  const pool = [near('a', 1), near('b', 2), near('c', 3), near('d', 4)];
  const { evaluate } = fakeEvaluate(pool, { a: 100, b: 500, c: 300, d: 200 });
  const r = await suggestWaypoints(base, pool, evaluate);
  assert.equal(r.stop, 'max');
  assert.deepEqual(r.waypoints.map((w) => w.id), ['b', 'c', 'd']);
  assert.equal(r.points.length, 6);
  assert.ok(r.calls <= 30);
});

test('suggestWaypoints: 予算を超える・経路を出せない・増えの無い候補は足さない', async () => {
  const pool = [near('over', 1), near('broken', 2), near('zero', 3)];
  const { evaluate } = fakeEvaluate(pool, { over: 9999, broken: 9999, zero: 0 });
  const r = await suggestWaypoints(base, pool, evaluate);
  assert.equal(r.stop, 'no-gain');
  assert.deepEqual(r.waypoints, []);
  assert.equal(r.points, base.points);
});

test('suggestWaypoints: 重なりが無ければ提案しない（片道など）', async () => {
  const { evaluate, calls } = fakeEvaluate([], {});
  const r = await suggestWaypoints({ points: [O, D], route: { freshM: 0, durationS: 1, overlap: [] } }, [near('a', 1)], evaluate);
  assert.equal(r.stop, 'no-overlap');
  assert.equal(calls.length, 0);
});

test('suggestWaypoints: 呼び出しの上限で止める', async () => {
  const pool = Array.from({ length: 20 }, (_, k) => near(`p${k}`, k));
  const { evaluate, calls } = fakeEvaluate(pool, Object.fromEntries(pool.map((c, k) => [c.id, 10 + k])));
  // 2 回を 3 つの経由地に分けると 1 回ずつ → 2 つ足したところで上限
  const r = await suggestWaypoints(base, pool, evaluate, { maxCalls: 2 });
  assert.equal(calls.length, 2);
  assert.equal(r.stop, 'calls');
  assert.equal(r.waypoints.length, 2);
});

test('suggestWaypoints: 足し済みの経由地は数え、除く', async () => {
  const pool = [near('a', 1), near('b', 2)];
  const { evaluate, calls } = fakeEvaluate(pool, { a: 100, b: 100 });
  const r = await suggestWaypoints({ ...base, waypoints: [pool[0], near('x', 9), near('y', 8)] }, pool, evaluate);
  assert.equal(r.stop, 'max');
  assert.equal(calls.length, 0);
});

test('gmapsDirUrl: 緯度,経度 の順で、カンマと | を符号化する', () => {
  const { url, warnings } = gmapsDirUrl([O, D, [140.15, 30.2], O]);
  assert.equal(
    url,
    'https://www.google.com/maps/dir/?api=1&origin=30.100000%2C140.100000&destination=30.100000%2C140.100000'
      + '&waypoints=30.100000%2C140.200000%7C30.200000%2C140.150000&travelmode=driving',
  );
  assert.deepEqual(warnings, []);
  assert.ok(!gmapsDirUrl([O, D]).url.includes('waypoints'));
});

test('gmapsDirUrl: 経由地 4 つ以上は注意、10 以上は作らない', () => {
  const pts = (n) => [O, ...Array.from({ length: n }, (_, k) => [140.1 + k * 0.01, 30.2]), D];
  assert.equal(gmapsDirUrl(pts(4)).warnings.length, 1);
  assert.ok(gmapsDirUrl(pts(9)).url);
  const ten = gmapsDirUrl(pts(10));
  assert.equal(ten.url, '');
  assert.equal(ten.warnings.length, 1);
});

const plan = {
  name: '架空の峠 <1> & "道"',
  stops: [{ name: '出発地', coord: O }, { name: '架空の峠', coord: D }, { name: '出発地', coord: O }],
  line: [O, D, O],
};

test('toGpx: wpt・rte・trk を入れ、名前を符号化する', () => {
  const gpx = toGpx(plan);
  assert.ok(gpx.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(gpx.includes('xmlns="http://www.topografix.com/GPX/1/1"'));
  assert.equal(gpx.match(/<wpt /g).length, 3);
  assert.equal(gpx.match(/<rtept /g).length, 3);
  assert.equal(gpx.match(/<trkpt /g).length, 3);
  assert.ok(gpx.includes('<wpt lat="30.100000" lon="140.100000">'));
  assert.ok(gpx.includes('架空の峠 &lt;1&gt; &amp; &quot;道&quot;'));
  assert.ok(!toGpx({ ...plan, line: [] }).includes('<trk>'));
});

test('toKml: 点と線を 経度,緯度 で入れる', () => {
  const kml = toKml(plan);
  assert.ok(kml.includes('xmlns="http://www.opengis.net/kml/2.2"'));
  assert.equal(kml.match(/<Point>/g).length, 3);
  assert.ok(kml.includes('<coordinates>140.100000,30.100000 140.200000,30.100000 140.100000,30.100000</coordinates>'));
});

test('esc: XML で使えない制御文字を捨てる', () => {
  assert.equal(esc('a\u0001b\tc'), 'ab\tc');
});

test('moveStop・canMove: 始点と終点は動かさず、間の点だけ並べ替える', () => {
  const stops = ['o', 'd', 'w', 'e'];
  assert.deepEqual(moveStop(stops, 2, -1), ['o', 'w', 'd', 'e']);
  assert.equal(canMove(stops, 1, -1), false);
  assert.equal(canMove(stops, 2, 1), false);
  assert.equal(moveStop(stops, 0, 1), stops);
});

test('fileName: 日付と目的地の名前（出発地は入れない）。使えない文字は _ にする', () => {
  assert.equal(fileName('架空の峠 / 1', 'gpx', new Date(2026, 11, 3)), 'route-20261203-架空の峠_1.gpx');
});
