// 経路の未走行の割合と、経路での付け直し（M4）の試験。架空の座標（海の上）だけを使う（詳細設計 9 章）
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { routeNovelty, splitLegs, tilesAlong, FINE_SOURCE_Z } from '../src/novelty/route.js';
import { linesToCells } from '../src/coverage/coverage.js';
import { FINE_DEG, lonLatToTile } from '../src/coverage/grid.js';
import { orderByRoute, routeCandidates, routePoints, scoreByRoute } from '../src/candidates/route-score.js';
import { routedAccessibility } from '../src/scoring/score.js';

// 東西に約 960 m の架空の線（格子の境目に乗らないよう、少しずらす）
const LAT = 30.10012;
const LINE = [[140.10012, LAT], [140.11012, LAT]];
const shifted = (cells) => LINE.map(([lon, lat]) => [lon, lat + cells * FINE_DEG]);
const fineOf = (line) => new Set(linesToCells([line]).fine);

test('routeNovelty: 走行済みが無ければ 1、同じ線が走行済みなら 0', () => {
  assert.equal(routeNovelty([LINE], new Set()).ratio, 1);
  assert.equal(routeNovelty([LINE], fineOf(LINE)).ratio, 0);
});

test('routeNovelty: 格子 1 つずれた線は周り 8 つで既走、3 つずれた線は未走行', () => {
  assert.equal(routeNovelty([LINE], fineOf(shifted(1))).ratio, 0);
  assert.equal(routeNovelty([LINE], fineOf(shifted(3))).ratio, 1);
});

test('routeNovelty: 往復で同じ道を戻る区間は、新しさを二重に数えない', () => {
  const back = [...LINE].reverse();
  const r = routeNovelty([LINE, back], new Set());
  assert.equal(r.fresh * 2, r.points); // 行きはすべて未走行、帰りはすべて「走る予定」
  assert.equal(r.ratio, 0.5);
  assert.equal(r.freshM, r.fresh * 25);
});

test('routeNovelty: 点が無ければ 0', () => {
  assert.deepEqual(routeNovelty([], new Set()), { ratio: 0, points: 0, fresh: 0, freshM: 0 });
});

test('splitLegs: 経由地に最も近い頂点で区間に分ける', () => {
  const coords = [[0, 0], [1, 0], [2, 0], [1, 0.001], [0, 0.001]];
  const legs = splitLegs(coords, [[0, 0], [2.0001, 0], [0, 0.001]]);
  assert.deepEqual(legs, [[[0, 0], [1, 0], [2, 0]], [[2, 0], [1, 0.001], [0, 0.001]]]);
  assert.deepEqual(splitLegs(coords, [[0, 0], [0, 0.001]]), [coords]);
});

test('tilesAlong: 経路の通る z14 のタイルと、格子 1 つ分の隣を含める', () => {
  const tiles = tilesAlong([LINE]);
  assert.ok(tiles.every(([z]) => z === FINE_SOURCE_Z));
  const keys = new Set(tiles.map((t) => t.join('/')));
  for (const [lon, lat] of LINE) assert.ok(keys.has([FINE_SOURCE_Z, ...lonLatToTile(lon, lat, FINE_SOURCE_Z)].join('/')));
  // タイルの境目のすぐ近くの点は、隣のタイルも読む
  const edge = 140.09765625; // z14 のタイルの西端（x = 14568）
  const near = tilesAlong([[[edge + FINE_DEG / 2, LAT], [edge + FINE_DEG / 2, LAT + 0.0001]]]);
  assert.deepEqual([...new Set(near.map((t) => t[1]))].sort(), [14567, 14568]);
});

test('routedAccessibility: 予算が距離なら経路の距離、時間なら所要時間で見る', () => {
  const r = { distanceM: 100000, durationS: 7200 };
  assert.equal(routedAccessibility(r, { kind: 'distance', value: 100 }), 0.7);
  assert.equal(routedAccessibility(r, { kind: 'distance', value: 99 }), 0);
  assert.equal(routedAccessibility(r, { kind: 'time', value: 2 }), 0.7);
  assert.equal(routedAccessibility(r, { kind: 'time', value: 1.9 }), 0);
});

test('routePoints: 往復は 出発地 → 候補 → 出発地、片道は 出発地 → 候補', () => {
  assert.deepEqual(routePoints([1, 1], [2, 2], true), [[1, 1], [2, 2], [1, 1]]);
  assert.deepEqual(routePoints([1, 1], [2, 2], false), [[1, 1], [2, 2]]);
});

const ORIGIN = LINE[0];
const cond = { origin: ORIGIN, budget: { kind: 'distance', value: 100 }, roundTrip: false };

/** 架空の経路: 出発地から候補までまっすぐ */
const fakeRoute = async (points) => ({
  geometry: { type: 'LineString', coordinates: points },
  distanceM: 50000,
  durationS: 3600,
  waypoints: points,
});

test('scoreByRoute: 経路の未走行の割合で点数を付け直し、新規開拓の印を付ける', async () => {
  const item = { id: 'a', coord: LINE[1], A: 1, F: 0.9, score: 0.1, straightM: 960 };
  const fresh = await scoreByRoute(item, cond, { route: fakeRoute, loadFine: async () => new Set() });
  assert.equal(fresh.route.ratio, 1);
  assert.equal(fresh.route.fresh, true);
  assert.equal(fresh.route.inBudget, true);
  assert.ok(Math.abs(fresh.score - (1 - 0.3 * 0.25)) < 1e-9);
  const known = await scoreByRoute(item, cond, { route: fakeRoute, loadFine: async () => fineOf(LINE) });
  assert.equal(known.route.ratio, 0);
  assert.equal(known.route.fresh, false);
  assert.equal(known.score, 0);
});

test('scoreByRoute: 往復は 3 点で頼み、細かい格子は経路の周りのタイルだけ読む', async () => {
  let asked;
  let tilesAsked;
  await scoreByRoute({ id: 'a', coord: LINE[1], A: 1 }, { ...cond, roundTrip: true }, {
    route: async (points) => ((asked = points), fakeRoute(points)),
    loadFine: async (tiles) => ((tilesAsked = tiles), new Set()),
  });
  assert.equal(asked.length, 3);
  assert.ok(tilesAsked.length > 0 && tilesAsked.length < 10);
});

test('orderByRoute: 経路を出せたもの（点数順）→ 未計算（元の順）→ 出せなかったもの', () => {
  const items = [
    { id: 'p1', score: 0.9, straightM: 1 },
    { id: 'e', score: 0.8, straightM: 1, routeError: 'http' },
    { id: 'r1', score: 0.2, straightM: 1, route: {} },
    { id: 'p2', score: 0.1, straightM: 1 },
    { id: 'r2', score: 0.5, straightM: 1, route: {} },
  ];
  assert.deepEqual(orderByRoute(items).map((c) => c.id), ['r2', 'r1', 'p1', 'p2', 'e']);
});

test('routeCandidates: 上位 K 件だけ経路を付け、出せない候補は理由を付けて続ける', async () => {
  const items = ['a', 'b', 'c'].map((id, i) => ({ id, coord: LINE[1], A: 1, score: 1 - i / 10, straightM: i }));
  const updates = [];
  const result = await routeCandidates(items, cond, {
    topK: 2,
    route: async (points) => {
      if (updates.length === 0) throw Object.assign(new Error('x'), { reason: 'no-route' });
      return fakeRoute(points);
    },
    loadFine: async () => new Set(),
    onUpdate: (list, done, total) => updates.push([list.map((c) => c.id), done, total]),
  });
  assert.equal(result.routed, 1);
  assert.equal(result.failed, 1);
  assert.deepEqual(updates.map((u) => u.slice(1)), [[1, 2], [2, 2]]);
  assert.deepEqual(result.items.map((c) => c.id), ['b', 'c', 'a']);
  assert.equal(result.items[2].routeError, 'no-route');
  assert.equal(result.items[1].route, undefined); // K の外は計算しない
});

test('routeCandidates: 取り消したら止める', async () => {
  const ctl = new AbortController();
  const items = ['a', 'b'].map((id) => ({ id, coord: LINE[1], A: 1, score: 1, straightM: 0 }));
  let n = 0;
  await assert.rejects(
    routeCandidates(items, cond, {
      signal: ctl.signal,
      route: async (points) => {
        n++;
        ctl.abort();
        return fakeRoute(points);
      },
      loadFine: async () => new Set(),
    }),
  );
  assert.equal(n, 1);
});
