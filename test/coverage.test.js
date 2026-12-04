// 架空の座標・架空の PBF だけを使う（実在の走行実績・自宅の位置を使わない。詳細設計 9 章）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  decodeTile, tilesInBounds, tileUrl, fetchTileLines, mapLimit,
} from '../src/tracks/tile-source.js';
import {
  linesToCells, coarseCellPolygon, coarseCellsToGeoJSON, loadCoarseCoverage, loadFineCoverage, MAX_AGE_MS,
} from '../src/coverage/coverage.js';
import { planViewTiles, MAX_TILES } from '../src/coverage/view.js';
import { coarseCell, distanceM } from '../src/coverage/grid.js';
import {
  encodeLinesTile, FIXTURE_LINES, FIXTURE_X, FIXTURE_Y, FIXTURE_Z,
} from '../scripts/make-fixture-pbf.mjs';

const fixture = readFileSync(new URL(`./fixtures/track-${FIXTURE_Z}-${FIXTURE_X}-${FIXTURE_Y}.pbf`, import.meta.url));

test('同梱の架空の PBF は、作り方のスクリプトの出力と同じ', () => {
  assert.deepEqual(new Uint8Array(fixture), encodeLinesTile(FIXTURE_LINES, FIXTURE_Z, FIXTURE_X, FIXTURE_Y));
});

test('decodeTile: 架空の PBF から、元の線がタイルの分解能の誤差で戻る', () => {
  const lines = decodeTile(fixture, FIXTURE_Z, FIXTURE_X, FIXTURE_Y);
  assert.equal(lines.length, FIXTURE_LINES.length);
  lines.forEach((line, i) => {
    assert.equal(line.length, FIXTURE_LINES[i].length);
    line.forEach((p, k) => assert.ok(distanceM(p, FIXTURE_LINES[i][k]) < 5, `${i}/${k}`));
  });
});

test('decodeTile: 空のバッファ・別のレイヤーの名前は空', () => {
  assert.deepEqual(decodeTile(new Uint8Array(0), 12, 0, 0), []);
  assert.deepEqual(decodeTile(fixture, FIXTURE_Z, FIXTURE_X, FIXTURE_Y, 'Other'), []);
});

test('tilesInBounds: 範囲にかかるタイルを西から東・北から南へ', () => {
  const tiles = tilesInBounds({ west: 140.5, south: 30.0, east: 140.6, north: 30.1 }, 12);
  const xs = new Set(tiles.map((t) => t[1]));
  const ys = new Set(tiles.map((t) => t[2]));
  assert.equal(tiles.length, xs.size * ys.size);
  assert.ok(tiles.some(([, x, y]) => x === FIXTURE_X && y === FIXTURE_Y));
  assert.ok(tiles.every(([z]) => z === 12));
});

test('tileUrl: 番号を埋める', () => {
  assert.equal(tileUrl(12, 1, 2, 'https://example.invalid/{z}/{x}/{y}.pbf'), 'https://example.invalid/12/1/2.pbf');
});

test('fetchTileLines: 404 は空、ほかの失敗は例外', async () => {
  const fake = (status, body) => async () => ({ status, ok: status < 300, arrayBuffer: async () => body });
  assert.deepEqual(await fetchTileLines(12, 0, 0, { fetch: fake(404) }), []);
  await assert.rejects(fetchTileLines(12, 0, 0, { fetch: fake(500) }), /HTTP 500/);
  const lines = await fetchTileLines(FIXTURE_Z, FIXTURE_X, FIXTURE_Y, { fetch: fake(200, fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength)) });
  assert.equal(lines.length, 2);
});

test('mapLimit: 同時に limit 本まで・結果は元の順', async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 0, 6], async (v) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, v));
    running -= 1;
    return v * 10;
  }, 3);
  assert.deepEqual(out, [50, 10, 40, 20, 30, 0, 60]);
  assert.ok(peak <= 3);
});

test('linesToCells: 線が通る粗い格子・細かい格子が入り、重複しない', () => {
  const line = [[140.51, 30.01], [140.55, 30.01]]; // 東西 約 3.9 km
  const { coarse, fine } = linesToCells([line, line]);
  assert.ok(coarse.includes(coarseCell(140.51, 30.01)));
  assert.ok(coarse.includes(coarseCell(140.55, 30.01)));
  assert.equal(new Set(coarse).size, coarse.length);
  // 0.04 度 ÷ 0.0005 度 = 80 升。25 m ごとの点なので、升を飛ばさない
  assert.ok(fine.length >= 80 && fine.length <= 82, String(fine.length));
  assert.deepEqual(linesToCells([line], { fine: false }).fine, []);
});

test('coarseCellPolygon: 閉じた四角で、中の点の格子と一致する', () => {
  const cell = coarseCell(140.52, 30.02);
  const [ring] = coarseCellPolygon(cell);
  assert.equal(ring.length, 5);
  assert.deepEqual(ring[0], ring[4]);
  const [w, n] = ring[0];
  const [e, s] = ring[2];
  assert.ok(w < 140.52 && 140.52 < e && s < 30.02 && 30.02 < n);
  assert.equal(coarseCell((w + e) / 2, (n + s) / 2), cell);
  const fc = coarseCellsToGeoJSON([cell]);
  assert.equal(fc.features[0].properties.cell, cell);
});

test('loadCoarseCoverage: 保存が新しければ読まず、古ければ読み直して保存する', async () => {
  const store = new Map();
  const cache = { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); } };
  let fetched = 0;
  const getLines = async () => { fetched += 1; return FIXTURE_LINES; };
  let t = 1_000_000;
  const deps = { getLines, cache, mapLimit, now: () => t };
  const tile = [FIXTURE_Z, FIXTURE_X, FIXTURE_Y];

  const first = await loadCoarseCoverage([tile], deps);
  assert.equal(fetched, 1);
  assert.ok(first.has(coarseCell(140.51, 30.01)));
  const saved = store.get(tile.join('/'));
  assert.deepEqual(saved.fine, []); // 細かい格子は z12 から作らない
  assert.ok(!('lines' in saved)); // 線の座標そのものは保存しない

  t += MAX_AGE_MS; // ちょうど期限 → まだ使う
  await loadCoarseCoverage([tile], deps);
  assert.equal(fetched, 1);

  t += 1; // 期限を過ぎた → 読み直す
  const seen = [];
  await loadCoarseCoverage([tile], { ...deps, onTile: (c) => seen.push(c) });
  assert.equal(fetched, 2);
  assert.equal(seen.length, 1);
});

test('loadFineCoverage: 細かい格子を作って保存し、2 回目は保存から出す', async () => {
  const store = new Map();
  const cache = { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); } };
  let fetched = 0;
  const getLines = async () => { fetched += 1; return FIXTURE_LINES; };
  const tile = [14, 1, 2]; // 番号は保存のキーにだけ使う（線は getLines が返す架空のもの）
  const first = await loadFineCoverage([tile], { getLines, cache, mapLimit });
  assert.ok(first.size > 0);
  assert.ok([...first].every((c) => c.startsWith('f/')));
  assert.deepEqual(store.get('14/1/2').fine, [...first].sort());
  const second = await loadFineCoverage([tile], { getLines, cache, mapLimit });
  assert.equal(fetched, 1);
  assert.deepEqual(second, first);
});

test('loadCoarseCoverage: 取り消したら、それ以降のタイルを読まない', async () => {
  const ctl = new AbortController();
  let fetched = 0;
  const getLines = async () => { fetched += 1; ctl.abort(); return []; };
  const tiles = [[12, 0, 0], [12, 0, 1], [12, 0, 2]];
  await loadCoarseCoverage(tiles, { getLines, mapLimit: (items, fn) => mapLimit(items, fn, 1), signal: ctl.signal });
  assert.equal(fetched, 1);
});

test('planViewTiles: 引きすぎ・広すぎは読まない', () => {
  const small = { west: 140.5, south: 30.0, east: 140.6, north: 30.1 };
  assert.deepEqual(planViewTiles(small, 8), { skip: 'zoom' });
  assert.ok(planViewTiles(small, 10).tiles.length > 0);
  const huge = { west: 120, south: 20, east: 150, north: 45 };
  assert.deepEqual(planViewTiles(huge, 9), { skip: 'too-many' });
  assert.ok(MAX_TILES >= 100);
});
