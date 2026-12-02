// 架空の座標・架空の候補だけを使う（実在の走行実績・自宅の位置を使わない。詳細設計 9 章）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  accessibility, budgetToMeters, estimatedTripM, novelty, rank, shortlist, DEFAULT_WEIGHTS, KINDS, KIND_LABELS,
} from '../src/scoring/score.js';
import { parseCandidates, loadCandidates } from '../src/candidates/load.js';
import { searchCandidates, tilesAround, candidatesToGeoJSON } from '../src/candidates/search.js';
import { coarseCell, coarseCellsWithin, distanceM, tileCenter } from '../src/coverage/grid.js';
import { loadPrefs, savePrefs, PREFS_KEY } from '../src/state.js';
import { makeSampleCandidates, serialize } from '../scripts/make-sample-candidates.mjs';

// 太平洋の上の架空の出発地（陸から離れた点）
const ORIGIN = [150, 30];
// 出発地から東へ d km の点（北緯 30 度での近似）
const east = (km) => [ORIGIN[0] + km / (111.32 * Math.cos((30 * Math.PI) / 180)), ORIGIN[1]];
const cand = (id, kind, km) => ({ id, kind, name: id, source: 'test', coord: east(km) });

test('予算: 距離は km、時間は平均の速さで距離に直す', () => {
  assert.equal(budgetToMeters({ kind: 'distance', value: 300 }), 300000);
  assert.equal(budgetToMeters({ kind: 'time', value: 2 }), 80000);
  assert.equal(budgetToMeters({ kind: 'time', value: 2 }, { speedKmh: 50 }), 100000);
  assert.equal(budgetToMeters({ kind: 'distance', value: 0 }), 0);
  assert.equal(budgetToMeters(undefined), 0);
});

test('推定距離: 往復は 2 × 直線 × 係数、片道は 直線 × 係数', () => {
  assert.equal(estimatedTripM(10000), 28000);
  assert.equal(estimatedTripM(10000, { roundTrip: false }), 14000);
  assert.equal(estimatedTripM(10000, { roadFactor: 1 }), 20000);
});

test('行きやすさ F: 予算の内は 1 − 0.3 × 比^2、端で 0.7、外は 0', () => {
  assert.equal(accessibility(0, 100), 1);
  assert.equal(accessibility(50, 100), 1 - 0.3 * 0.25);
  assert.equal(accessibility(100, 100), 0.7);
  assert.equal(accessibility(101, 100), 0);
  assert.equal(accessibility(10, 0), 0);
});

test('新しさ N: 走行済みでない格子の割合。格子が無ければ 1', () => {
  assert.equal(novelty(['a', 'b', 'c', 'd'], new Set(['a'])), 0.75);
  assert.equal(novelty(['a'], new Set(['a'])), 0);
  assert.equal(novelty([], new Set()), 1);
});

test('shortlist: 予算の外・選んでいない種類・重み 0 を除き、A × F の大きい順', () => {
  const list = [
    cand('near-onsen', 'onsen', 10),
    cand('far-pass', 'pass', 200), // 往復 560 km で予算 300 km の外
    cand('mid-pass', 'pass', 50),
    cand('near-view', 'viewpoint', 10),
    cand('lighthouse', 'lighthouse', 10),
  ];
  const cond = { origin: ORIGIN, budget: { kind: 'distance', value: 300 }, roundTrip: true, kinds: ['onsen', 'pass', 'viewpoint'] };
  const ids = shortlist(list, cond).map((c) => c.id);
  assert.deepEqual(ids, ['mid-pass', 'near-view', 'near-onsen']);
  // 片道なら遠い峠も入る（200 × 1.4 = 280 km）
  assert.ok(shortlist(list, { ...cond, roundTrip: false }).some((c) => c.id === 'far-pass'));
  // 重み 0 の種類は除く
  assert.ok(!shortlist(list, { ...cond, weights: { onsen: 0 } }).some((c) => c.id === 'near-onsen'));
  // 種類が空なら、すべての種類
  assert.ok(shortlist(list, { ...cond, kinds: [] }).some((c) => c.id === 'lighthouse'));
});

test('rank: score = N^α × A × F で並べ替え、走行済みに囲まれた候補は下がる', () => {
  const cond = { origin: ORIGIN, budget: { kind: 'distance', value: 300 } };
  const list = shortlist([cand('a', 'pass', 20), cand('b', 'pass', 21)], cond);
  const covered = new Set(coarseCellsWithin(east(20), 5000)); // a の周りはすべて走行済み
  const cellsOf = (c) => coarseCellsWithin(c.coord, 5000);
  const ranked = rank(list, cellsOf, covered);
  assert.equal(ranked[0].id, 'b');
  const a = ranked.find((c) => c.id === 'a');
  assert.equal(a.N, 0);
  assert.equal(a.score, 0);
  // α = 0 なら新しさを見ない
  assert.equal(rank(list, cellsOf, covered, { alpha: 0 })[0].id, 'a');
});

test('coarseCellsWithin: 中心が半径の内の格子と、点の入る格子', () => {
  const p = east(30);
  const cells = coarseCellsWithin(p, 5000);
  assert.ok(cells.includes(coarseCell(p[0], p[1])));
  for (const c of cells) {
    const [z, x, y] = c.split('/').map(Number);
    if (c !== coarseCell(p[0], p[1])) assert.ok(distanceM(p, tileCenter(z, x, y)) <= 5000, c);
  }
  // z14 の格子（北緯 30 度で 1 辺 約 2.1 km）が半径 5 km に十数個
  assert.ok(cells.length >= 10 && cells.length <= 30, String(cells.length));
});

test('parseCandidates: 形の合わない Feature は飛ばして数える', () => {
  const fc = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [150, 30] }, properties: { id: 'x:1', kind: 'pass', name: '架空', source: 'test' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [150, 30] }, properties: { id: 'x:2', kind: 'castle' } },
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[150, 30], [151, 30]] }, properties: { id: 'x:3', kind: 'pass' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [500, 30] }, properties: { id: 'x:4', kind: 'pass' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [150, 30] }, properties: { kind: 'pass' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [150.1, 30] }, properties: { id: 'x:6', kind: 'onsen' } },
    ],
  };
  const { candidates, skipped } = parseCandidates(fc);
  assert.deepEqual(candidates.map((c) => c.id), ['x:1', 'x:6']);
  assert.equal(skipped, 4);
  assert.equal(candidates[1].name, 'x:6'); // 名前が無ければ id
  assert.deepEqual(parseCandidates(null), { candidates: [], skipped: 0 });
});

test('loadCandidates: ファイルを読み、id の重なりは先のものを残す', async () => {
  const files = {
    '/a.geojson': { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [150, 30] }, properties: { id: 'x:1', kind: 'pass', name: 'A' } }] },
    '/b.geojson': { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [150, 30] }, properties: { id: 'x:1', kind: 'pass', name: 'B' } }] },
  };
  const fetch = async (url) => (files[url] ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 });
  const { candidates } = await loadCandidates({ fetch, files: ['a.geojson', 'b.geojson'] });
  assert.deepEqual(candidates.map((c) => c.name), ['A']);
  await assert.rejects(loadCandidates({ fetch, files: ['none.geojson'] }), /HTTP 404/);
});

test('searchCandidates: 出発地が無ければ探さない。あれば周りのタイルを読んで採点する', async () => {
  const list = [cand('a', 'pass', 20), cand('b', 'pass', 21), cand('far', 'pass', 500)];
  let asked;
  const loadCoverage = async (tiles) => {
    asked = tiles;
    return new Set(coarseCellsWithin(east(20), 5000));
  };
  assert.deepEqual(await searchCandidates(list, { origin: null, budget: { kind: 'distance', value: 300 } }, { loadCoverage }), {
    items: [], inBudget: 0, scored: 0,
  });
  const r = await searchCandidates(list, { origin: ORIGIN, budget: { kind: 'distance', value: 300 } }, { loadCoverage });
  assert.equal(r.inBudget, 2);
  assert.equal(r.scored, 2);
  assert.deepEqual(r.items.map((c) => c.id), ['b', 'a']);
  assert.ok(asked.every(([z]) => z === 12));
  assert.deepEqual(asked, tilesAround(r.items, 5000));
  // 採点の上限
  const r2 = await searchCandidates(list, { origin: ORIGIN, budget: { kind: 'distance', value: 300 } }, { loadCoverage, maxScored: 1 });
  assert.equal(r2.scored, 1);
  assert.equal(r2.inBudget, 2);
});

test('candidatesToGeoJSON: 順位と選択を properties に入れる', () => {
  const fc = candidatesToGeoJSON([{ id: 'a', name: 'A', coord: [150, 30], score: 0.5 }, { id: 'b', name: 'B', coord: [150.1, 30], score: 0.4 }], 'b');
  assert.deepEqual(fc.features.map((f) => [f.properties.rank, f.properties.selected]), [[1, false], [2, true]]);
});

test('条件の保存: 出発地は保存しない。壊れた値は捨てる', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  savePrefs(storage, {
    origin: [150, 30], budget: { kind: 'time', value: 3 }, roundTrip: false, kinds: ['pass'], weights: { pass: 0.5 }, settings: { radiusM: 3000 }, candidates: [1],
  });
  const saved = JSON.parse(mem.get(PREFS_KEY));
  assert.ok(!('origin' in saved));
  assert.ok(!('candidates' in saved));
  assert.deepEqual(loadPrefs(storage), {
    budget: { kind: 'time', value: 3 }, roundTrip: false, kinds: ['pass'], weights: { pass: 0.5 }, settings: { radiusM: 3000 },
  });
  mem.set(PREFS_KEY, '{"budget":{"kind":"x","value":3},"roundTrip":"yes","weights":{"pass":"a","onsen":0.2}}');
  assert.deepEqual(loadPrefs(storage), { weights: { onsen: 0.2 } });
  mem.set(PREFS_KEY, 'not json');
  assert.deepEqual(loadPrefs(storage), {});
  assert.deepEqual(loadPrefs({ getItem: () => { throw new Error('denied'); } }), {});
  savePrefs({ setItem: () => { throw new Error('quota'); } }, {}); // 投げない
});

test('同梱の架空のサンプルは、作り方のスクリプトの出力と同じで、すべて読める', () => {
  const text = readFileSync(new URL('../public/data/sample.geojson', import.meta.url), 'utf8');
  assert.equal(text, serialize(makeSampleCandidates()));
  const { candidates, skipped } = parseCandidates(JSON.parse(text));
  assert.equal(skipped, 0);
  assert.equal(candidates.length, 120);
  assert.ok(candidates.every((c) => c.source === 'sample' && c.name.startsWith('架空の')));
});

test('種類の重み・表示名がすべての種類にある', () => {
  for (const k of KINDS) {
    assert.ok(DEFAULT_WEIGHTS[k] > 0, k);
    assert.ok(KIND_LABELS[k], k);
  }
});
