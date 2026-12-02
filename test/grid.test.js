// 架空の座標だけを使う（実在の走行実績・自宅の位置を使わない。詳細設計 9 章）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lonLatToTile, coarseCell, fineCell, fineNeighbors, distanceM, densify, FINE_DEG,
} from '../src/coverage/grid.js';

test('lonLatToTile: 原点の周りの 4 象限', () => {
  assert.deepEqual(lonLatToTile(0, 0, 0), [0, 0]);
  assert.deepEqual(lonLatToTile(0.0001, -0.0001, 1), [1, 1]);
  assert.deepEqual(lonLatToTile(-0.0001, 0.0001, 1), [0, 0]);
  assert.deepEqual(lonLatToTile(0.0001, 0.0001, 1), [1, 0]);
});

test('lonLatToTile: 範囲の端は内側に寄せる', () => {
  assert.deepEqual(lonLatToTile(180, -89.9, 2), [3, 3]);
  assert.deepEqual(lonLatToTile(-180, 89.9, 2), [0, 0]);
});

test('coarseCell: 既定は z14 の番号', () => {
  const [x, y] = lonLatToTile(139.0, 35.0, 14);
  assert.equal(coarseCell(139.0, 35.0), `14/${x}/${y}`);
  assert.equal(coarseCell(139.0, 35.0, 12).split('/')[0], '12');
});

test('fineCell: 幅 0.0005 度の升', () => {
  assert.equal(FINE_DEG, 0.0005);
  assert.equal(fineCell(139.00049, 35.00001), `f/${Math.floor(35.00001 / 0.0005)}/${Math.floor(139.00049 / 0.0005)}`);
  assert.equal(fineCell(-0.0001, -0.0001), 'f/-1/-1');
});

test('fineNeighbors: 自分を含む 9 つ', () => {
  const n = fineNeighbors('f/10/20');
  assert.equal(n.length, 9);
  assert.ok(n.includes('f/10/20'));
  assert.ok(n.includes('f/9/19'));
  assert.ok(n.includes('f/11/21'));
  assert.equal(new Set(n).size, 9);
});

test('distanceM: 赤道上の経度 1 度は約 111.2 km', () => {
  const d = distanceM([0, 0], [1, 0]);
  assert.ok(Math.abs(d - 111195) < 10, String(d));
  assert.equal(distanceM([139, 35], [139, 35]), 0);
});

test('densify: 間隔と端点', () => {
  const line = [[0, 0], [0.01, 0]]; // 約 1112 m
  const pts = densify(line, 25);
  assert.deepEqual(pts[0], [0, 0]);
  assert.deepEqual(pts[pts.length - 1], [0.01, 0]);
  assert.equal(pts.length, Math.floor(distanceM(line[0], line[1]) / 25) + 2);
  for (let k = 1; k < pts.length - 1; k++) {
    assert.ok(Math.abs(distanceM(pts[k - 1], pts[k]) - 25) < 0.01);
  }
});

test('densify: 区間をまたいでも間隔を保つ', () => {
  const line = [[0, 0], [0.0001, 0], [0.0002, 0], [0.0010, 0]]; // 区間は 25 m 未満を含む
  const pts = densify(line, 25);
  for (let k = 1; k < pts.length - 1; k++) {
    assert.ok(Math.abs(distanceM(pts[k - 1], pts[k]) - 25) < 0.01);
  }
});

test('densify: 空・1 点・不正な間隔', () => {
  assert.deepEqual(densify([]), []);
  assert.deepEqual(densify([[1, 2]]), [[1, 2]]);
  assert.throws(() => densify([[0, 0], [1, 0]], 0), RangeError);
});
