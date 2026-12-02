// 架空の候補地のサンプル（public/data/sample.geojson）を作る（詳細設計 4.1・11 章の M3）。
// 名前は架空で、座標は乱数（種を固定）。実在の場所・走行実績・自宅の位置とは関係しない。
// 使い方: node scripts/make-sample-candidates.mjs   （public/data/sample.geojson を書き直す）
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 乱数を撒く範囲（おおむね陸の多い範囲を粗く選んだもの。海に落ちる点もある） */
export const REGIONS = [
  { name: '東日本', west: 137.0, south: 35.2, east: 139.6, north: 36.9, count: 40 },
  { name: '東北', west: 139.8, south: 37.5, east: 141.2, north: 40.2, count: 25 },
  { name: '近畿', west: 134.8, south: 34.3, east: 136.2, north: 35.5, count: 20 },
  { name: '九州', west: 130.3, south: 32.3, east: 131.6, north: 33.7, count: 20 },
  { name: '北海道', west: 141.6, south: 42.6, east: 144.0, north: 43.8, count: 15 },
];

/** 種類と、その表示に使う架空の名前の頭 */
export const SAMPLE_KINDS = [
  ['pass', '架空の峠'],
  ['viewpoint', '架空の展望台'],
  ['waterfall', '架空の滝'],
  ['michinoeki', '架空の道の駅'],
  ['lighthouse', '架空の灯台'],
  ['onsen', '架空の温泉'],
];

/** 種を固定した乱数（mulberry32） */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (v) => Math.round(v * 1e4) / 1e4;

/** サンプルの FeatureCollection を作る（同じ種なら毎回同じ） */
export function makeSampleCandidates(seed = 20261203) {
  const r = rng(seed);
  const features = [];
  let n = 0;
  for (const g of REGIONS) {
    for (let i = 0; i < g.count; i++) {
      n += 1;
      const [kind, label] = SAMPLE_KINDS[Math.floor(r() * SAMPLE_KINDS.length)];
      const lon = round(g.west + (g.east - g.west) * r());
      const lat = round(g.south + (g.north - g.south) * r());
      const no = String(n).padStart(3, '0');
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { id: `sample:${no}`, kind, name: `${label} ${no}`, source: 'sample' },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** ファイルに書く形（1 Feature 1 行。末尾に改行） */
export function serialize(fc) {
  const lines = fc.features.map((f) => `  ${JSON.stringify(f)}`);
  return `{"type":"FeatureCollection","features":[\n${lines.join(',\n')}\n]}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = new URL('../public/data/sample.geojson', import.meta.url);
  writeFileSync(out, serialize(makeSampleCandidates()));
  console.log(`wrote ${fileURLToPath(out)}`);
}
