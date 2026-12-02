// 条件から候補を探す（詳細設計 3.1 の M3）: 直線距離で絞る → 周りの走行済みの格子を読む → 採点して並べる。
// 取得と保存は引数で受け取る（ブラウザの API に依存しない。node --test で試験する）。
import { COARSE_SOURCE_Z } from '../coverage/coverage.js';
import { boundsAround, coarseCellsWithin } from '../coverage/grid.js';
import { DEFAULT_SETTINGS, rank, shortlist } from '../scoring/score.js';
import { tilesInBounds } from '../tracks/tile-source.js';

/** 新しさ N(p) を計算する候補の上限（A × F の上位。タイルの取得を抑えるため。推測の既定値） */
export const MAX_SCORED = 60;

/** 一覧と地図に出す件数 */
export const MAX_LISTED = 30;

/**
 * 候補の周りの粗い格子を作るために読む、z12 のタイル（重なりを除く）
 * @param {{ coord: [number, number] }[]} list
 * @param {number} radiusM
 * @returns {[number, number, number][]}
 */
export function tilesAround(list, radiusM) {
  const seen = new Map();
  for (const c of list) {
    for (const t of tilesInBounds(boundsAround(c.coord, radiusM), COARSE_SOURCE_Z)) seen.set(t.join('/'), t);
  }
  return [...seen.values()];
}

/**
 * @param {ReturnType<typeof import('./load.js').parseCandidates>['candidates']} candidates
 * @param {Parameters<typeof shortlist>[1]} cond 出発地が無ければ探さない
 * @param {{
 *   loadCoverage: (tiles: [number, number, number][], onProgress: (done: number, total: number) => void) => Promise<Set<string>>,
 *   onProgress?: (done: number, total: number) => void,
 *   maxScored?: number,
 *   maxListed?: number,
 * }} deps
 * @returns {Promise<{ items: ReturnType<typeof rank>, inBudget: number, scored: number }>}
 */
export async function searchCandidates(candidates, cond, deps) {
  const { loadCoverage, onProgress = () => {}, maxScored = MAX_SCORED, maxListed = MAX_LISTED } = deps;
  if (!cond.origin) return { items: [], inBudget: 0, scored: 0 };
  const settings = { ...DEFAULT_SETTINGS, ...cond.settings };
  const short = shortlist(candidates, cond);
  const top = short.slice(0, maxScored);
  const covered = top.length ? await loadCoverage(tilesAround(top, settings.radiusM), onProgress) : new Set();
  const cellsOf = (c) => coarseCellsWithin(c.coord, settings.radiusM);
  const items = rank(top, cellsOf, covered, settings).slice(0, maxListed);
  return { items, inBudget: short.length, scored: top.length };
}

/**
 * 採点した候補を、地図に出す FeatureCollection にする
 * @param {ReturnType<typeof rank>} items
 * @param {string | null} selectedId
 */
export function candidatesToGeoJSON(items, selectedId = null) {
  return {
    type: 'FeatureCollection',
    features: items.map((c, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: c.coord },
      properties: { id: c.id, name: c.name, rank: i + 1, score: c.score, selected: c.id === selectedId },
    })),
  };
}
