// 走行済みの格子の集合を作る（詳細設計 4.3・6.1）。
// 線の座標そのものではなく、格子の番号の集合にしてから保存・表示する（量を減らすため）。
// ブラウザの API に依存しない（取得と保存は引数で受け取る）。
import { COARSE_Z, coarseCell, densify, fineCell } from './grid.js';

/** 粗い格子を作るために読むタイルの z（詳細設計 6.1） */
export const COARSE_SOURCE_Z = 12;

/** 保存した読み取り結果を読み直すまでの期間（詳細設計 5 章。推測の既定値） */
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 点に分ける間隔（m。詳細設計 6.5） */
export const STEP_M = 25;

/**
 * 線を、点の入る格子の番号の集合にする
 * @param {[number, number][][]} lines
 * @param {{ stepM?: number, coarseZ?: number, fine?: boolean }} [opts] fine が false なら細かい格子を作らない
 * @returns {{ coarse: string[], fine: string[] }}
 */
export function linesToCells(lines, { stepM = STEP_M, coarseZ = COARSE_Z, fine = true } = {}) {
  const coarse = new Set();
  const fineSet = new Set();
  for (const line of lines) {
    for (const [lon, lat] of densify(line, stepM)) {
      coarse.add(coarseCell(lon, lat, coarseZ));
      if (fine) fineSet.add(fineCell(lon, lat));
    }
  }
  return { coarse: [...coarse].sort(), fine: [...fineSet].sort() };
}

/** タイルの番号 x・y の西端・北端の経緯度 */
function tileCorner(z, x, y) {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lon, lat];
}

/**
 * 粗い格子（`"z/x/y"`）の四角を、GeoJSON の Polygon の座標にする
 * @param {string} cell
 * @returns {[number, number][][]}
 */
export function coarseCellPolygon(cell) {
  const [z, x, y] = cell.split('/').map(Number);
  const [w, n] = tileCorner(z, x, y);
  const [e, s] = tileCorner(z, x + 1, y + 1);
  return [[[w, n], [e, n], [e, s], [w, s], [w, n]]];
}

/**
 * 粗い格子の集合を、地図に塗る FeatureCollection にする
 * @param {Iterable<string>} cells
 */
export function coarseCellsToGeoJSON(cells) {
  const features = [];
  for (const cell of cells) {
    features.push({
      type: 'Feature',
      properties: { cell },
      geometry: { type: 'Polygon', coordinates: coarseCellPolygon(cell) },
    });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * タイルを読み（保存があればそれを使い）、格子の集合を作る。読みながら onTile で知らせる。
 * 保存は「z/x/y」ごとに { coarse, fine, fetchedAt }。z12 の fine は空（細かい格子は z14 から作る。詳細設計 6.1）
 * @param {[number, number, number][]} tiles [z, x, y] の配列
 * @param {'coarse' | 'fine'} kind
 * @param {{
 *   getLines: (z: number, x: number, y: number) => Promise<[number, number][][]>,
 *   cache?: { get: (key: string) => Promise<any>, put: (key: string, value: any) => Promise<void> },
 *   mapLimit: <T, R>(items: T[], fn: (item: T) => Promise<R>) => Promise<R[]>,
 *   onTile?: (cells: string[]) => void,
 *   now?: () => number,
 *   maxAgeMs?: number,
 *   signal?: AbortSignal,
 * }} deps
 * @returns {Promise<Set<string>>}
 */
async function loadCells(tiles, kind, deps) {
  const { getLines, cache, mapLimit, onTile, now = Date.now, maxAgeMs = MAX_AGE_MS, signal } = deps;
  const fine = kind === 'fine';
  const all = new Set();
  await mapLimit(tiles, async ([z, x, y]) => {
    if (signal?.aborted) return;
    const key = `${z}/${x}/${y}`;
    let entry = cache ? await cache.get(key) : undefined;
    if (!entry || now() - entry.fetchedAt > maxAgeMs || (fine && !Array.isArray(entry.fine))) {
      const lines = await getLines(z, x, y);
      entry = { ...linesToCells(lines, { fine }), fetchedAt: now() };
      if (cache) await cache.put(key, entry);
    }
    if (signal?.aborted) return;
    const cells = entry[kind];
    for (const c of cells) all.add(c);
    onTile?.(cells);
  });
  return all;
}

/**
 * z12 のタイルから、粗い格子の集合を作る（表示範囲・候補の周り）。
 * 細かい格子は経路の周りだけを z14 から読む（loadFineCoverage。詳細設計 6.1・6.3）
 * @param {[number, number, number][]} tiles z は COARSE_SOURCE_Z
 * @param {Parameters<typeof loadCells>[2]} deps
 */
export function loadCoarseCoverage(tiles, deps) {
  return loadCells(tiles, 'coarse', deps);
}

/**
 * z14 のタイルから、細かい格子の集合を作る（経路の周り。詳細設計 6.3 の 2）
 * @param {[number, number, number][]} tiles z は 14（novelty/route.js の tilesAlong）
 * @param {Parameters<typeof loadCells>[2]} deps
 */
export function loadFineCoverage(tiles, deps) {
  return loadCells(tiles, 'fine', deps);
}
