// 試験用の架空の PBF（Mapbox Vector Tile 2.1）を作る（詳細設計 9 章）。
// 実在の走行実績・自宅の位置を使わない。座標は太平洋の上の架空の線。
// 使い方: node scripts/make-fixture-pbf.mjs  → test/fixtures/track-<z>-<x>-<y>.pbf
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PbfWriter } from 'pbf';

import { lonLatToTile } from '../src/coverage/grid.js';

/** 架空の線（経緯度）。北緯 30 度・東経 140.5 度付近の海の上 */
export const FIXTURE_LINES = [
  [[140.51, 30.01], [140.53, 30.012], [140.55, 30.02]],
  [[140.52, 30.03], [140.52, 30.05]],
];
export const FIXTURE_Z = 12;
export const [FIXTURE_X, FIXTURE_Y] = lonLatToTile(140.52, 30.02, FIXTURE_Z);

const zigzag = (n) => (n << 1) ^ (n >> 31);

/** 経緯度を、タイルの中の座標（0〜extent）にする */
function toTileXY([lon, lat], z, x, y, extent) {
  const n = 2 ** z;
  const px = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const py = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return [Math.round((px - x) * extent), Math.round((py - y) * extent)];
}

/**
 * 線の配列を、1 つのレイヤーの PBF にする（LineString の地物 1 つずつ）
 * @param {[number, number][][]} lines
 * @returns {Uint8Array}
 */
export function encodeLinesTile(lines, z, x, y, { layer = 'All', extent = 4096 } = {}) {
  const pbf = new PbfWriter();
  pbf.writeMessage(3, (_, p) => {
    p.writeVarintField(15, 2); // version
    p.writeStringField(1, layer); // name
    lines.forEach((line, id) => {
      p.writeMessage(2, (__, f) => {
        f.writeVarintField(1, id + 1);
        f.writeVarintField(3, 2); // LINESTRING
        const pts = line.map((c) => toTileXY(c, z, x, y, extent));
        const cmds = [];
        let [cx, cy] = [0, 0];
        pts.forEach(([px, py], i) => {
          if (i === 0) cmds.push((1 & 7) | (1 << 3)); // MoveTo ×1
          if (i === 1) cmds.push((2 & 7) | ((pts.length - 1) << 3)); // LineTo ×(n-1)
          cmds.push(zigzag(px - cx), zigzag(py - cy));
          [cx, cy] = [px, py];
        });
        f.writePackedVarint(4, cmds);
      });
    });
    p.writeVarintField(5, extent);
  });
  return pbf.finish();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL('../test/fixtures/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const out = new URL(`track-${FIXTURE_Z}-${FIXTURE_X}-${FIXTURE_Y}.pbf`, dir);
  writeFileSync(out, encodeLinesTile(FIXTURE_LINES, FIXTURE_Z, FIXTURE_X, FIXTURE_Y));
  console.log(fileURLToPath(out));
}
