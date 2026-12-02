// 公開タイル（PBF）の取得と、走行実績の線の取り出し（詳細設計 4.3。方式 A）。
// decodeTile・tilesInBounds はブラウザの API に依存しない（node --test で試験する）。
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

import { lonLatToTile } from '../coverage/grid.js';
import { TRACK_TILES } from '../map/style.js';

/** 線を読むソースレイヤー（基本設計 2 章） */
export const TRACK_LAYER = 'All';

/** 取得の並列の上限（詳細設計 4.3） */
export const MAX_PARALLEL = 6;

/**
 * PBF の 1 枚から、走行実績の線を経緯度の座標の配列で取り出す
 * @param {ArrayBuffer | Uint8Array} buf
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {string} [layerName]
 * @returns {[number, number][][]} 線（LineString・MultiLineString の各部分）の配列
 */
export function decodeTile(buf, z, x, y, layerName = TRACK_LAYER) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length === 0) return [];
  const layer = new VectorTile(new PbfReader(bytes)).layers[layerName];
  if (!layer) return [];
  const lines = [];
  for (let i = 0; i < layer.length; i++) {
    const { geometry } = layer.feature(i).toGeoJSON(x, y, z);
    if (geometry.type === 'LineString') lines.push(geometry.coordinates);
    else if (geometry.type === 'MultiLineString') lines.push(...geometry.coordinates);
  }
  return lines;
}

/**
 * 経緯度の範囲にかかる z のタイルの番号を並べる
 * @param {{ west: number, south: number, east: number, north: number }} bounds
 * @param {number} z
 * @returns {[number, number, number][]} [z, x, y] の配列
 */
export function tilesInBounds({ west, south, east, north }, z) {
  const [x0, y0] = lonLatToTile(west, north, z);
  const [x1, y1] = lonLatToTile(east, south, z);
  const out = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) out.push([z, x, y]);
  }
  return out;
}

/** タイルの URL（`{z}/{x}/{y}` を埋める） */
export function tileUrl(z, x, y, template = TRACK_TILES) {
  return template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

/**
 * 1 枚を取得して線にする。404（線の無いタイル）は空として扱う
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {{ fetch?: typeof fetch, signal?: AbortSignal, template?: string }} [opts]
 */
export async function fetchTileLines(z, x, y, { fetch: f = globalThis.fetch, signal, template } = {}) {
  const res = await f(tileUrl(z, x, y, template), { signal });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`tile ${z}/${x}/${y}: HTTP ${res.status}`);
  return decodeTile(await res.arrayBuffer(), z, x, y);
}

/**
 * items を limit 本ずつ並列に処理する。結果は items と同じ順
 * @template T, R
 * @param {T[]} items
 * @param {(item: T) => Promise<R>} fn
 * @param {number} [limit]
 * @returns {Promise<R[]>}
 */
export async function mapLimit(items, fn, limit = MAX_PARALLEL) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
