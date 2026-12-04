// 候補の採点（詳細設計 6.2・基本設計 5.2）。ブラウザの API に依存しない純粋な関数。
// score(p) = N(p)^α × A(p) × F(p)
import { distanceM } from '../coverage/grid.js';

/** 候補の種類（詳細設計 4.1） */
export const KINDS = ['pass', 'viewpoint', 'waterfall', 'michinoeki', 'lighthouse', 'onsen', 'user'];

/** 種類の表示名 */
export const KIND_LABELS = {
  pass: '峠',
  viewpoint: '展望台',
  waterfall: '滝',
  michinoeki: '道の駅',
  lighthouse: '灯台',
  onsen: '温泉',
  user: '自分で足した場所',
};

/** 種類の重み A(p) の既定（詳細設計 6.2。推測） */
export const DEFAULT_WEIGHTS = {
  pass: 1.0,
  viewpoint: 0.9,
  waterfall: 0.8,
  michinoeki: 0.7,
  lighthouse: 0.8,
  onsen: 0.6,
  user: 1.0,
};

/** 採点の設定の既定（詳細設計 6.5。すべて推測） */
export const DEFAULT_SETTINGS = {
  radiusM: 5000, // 新しさの半径 r
  roadFactor: 1.4, // 道路の係数
  speedKmh: 40, // 平均の速さ（予算が時間のとき）
  alpha: 1.0, // 新しさの重さ α
  topK: 20, // 経路を計算する件数 K（M4）
  freshRatio: 0.6, // 新規開拓とみなす経路の未走行の割合（M4）
};

/**
 * 予算を距離（m）にする。時間（時間単位）は平均の速さで直す
 * @param {{ kind: 'time' | 'distance', value: number }} budget distance は km、time は時間
 * @param {{ speedKmh?: number }} [settings]
 */
export function budgetToMeters(budget, { speedKmh = DEFAULT_SETTINGS.speedKmh } = {}) {
  const v = Number(budget?.value);
  if (!(v > 0)) return 0;
  return budget.kind === 'time' ? v * speedKmh * 1000 : v * 1000;
}

/**
 * 推定の走行距離（m）。往復なら 2 × 直線距離 × 道路の係数、片道なら 直線距離 × 道路の係数
 * @param {number} straightM
 * @param {{ roundTrip?: boolean, roadFactor?: number }} [opts]
 */
export function estimatedTripM(straightM, { roundTrip = true, roadFactor = DEFAULT_SETTINGS.roadFactor } = {}) {
  return (roundTrip ? 2 : 1) * straightM * roadFactor;
}

/**
 * 行きやすさ F(p)。予算の内なら 1 − 0.3 × (推定距離 ÷ 予算)^2、外なら 0（推測の式）
 * @param {number} tripM
 * @param {number} budgetM
 */
export function accessibility(tripM, budgetM) {
  if (!(budgetM > 0) || tripM > budgetM) return 0;
  return 1 - 0.3 * (tripM / budgetM) ** 2;
}

/**
 * 経路を計算したあとの行きやすさ。予算が距離なら経路の距離、時間なら所要時間で、accessibility と同じ式
 * @param {{ distanceM: number, durationS: number }} route
 * @param {{ kind: 'time' | 'distance', value: number }} budget
 */
export function routedAccessibility(route, budget) {
  const v = Number(budget?.value);
  if (!(v > 0)) return 0;
  return budget.kind === 'time' ? accessibility(route.durationS, v * 3600) : accessibility(route.distanceM, v * 1000);
}

/**
 * 新しさ N(p) = 周りの粗い格子のうち、走行済みでないものの割合
 * @param {string[]} cells 周りの粗い格子
 * @param {Set<string>} covered 走行済みの粗い格子
 */
export function novelty(cells, covered) {
  if (cells.length === 0) return 1;
  let fresh = 0;
  for (const c of cells) if (!covered.has(c)) fresh += 1;
  return fresh / cells.length;
}

/**
 * 直線距離で絞る: 選んだ種類で、予算の内にある候補に、直線距離・推定距離・A・F を付ける。
 * A × F の大きい順（同じなら近い順）に並べる
 * @param {{ id: string, kind: string, name: string, coord: [number, number] }[]} candidates
 * @param {{
 *   origin: [number, number],
 *   budget: { kind: 'time' | 'distance', value: number },
 *   roundTrip?: boolean,
 *   kinds?: string[],
 *   weights?: Record<string, number>,
 *   settings?: Partial<typeof DEFAULT_SETTINGS>,
 * }} cond
 */
export function shortlist(candidates, cond) {
  const settings = { ...DEFAULT_SETTINGS, ...cond.settings };
  const weights = { ...DEFAULT_WEIGHTS, ...cond.weights };
  const kinds = new Set(cond.kinds?.length ? cond.kinds : KINDS);
  const budgetM = budgetToMeters(cond.budget, settings);
  const out = [];
  for (const c of candidates) {
    if (!kinds.has(c.kind)) continue;
    const A = Number(weights[c.kind] ?? 0);
    if (!(A > 0)) continue;
    const straightM = distanceM(cond.origin, c.coord);
    const tripM = estimatedTripM(straightM, { roundTrip: cond.roundTrip ?? true, roadFactor: settings.roadFactor });
    const F = accessibility(tripM, budgetM);
    if (!(F > 0)) continue;
    out.push({ ...c, straightM, tripM, A, F });
  }
  return out.sort((a, b) => b.A * b.F - a.A * a.F || a.straightM - b.straightM);
}

/**
 * 新しさを付けて採点し、点数の高い順に並べる
 * @param {ReturnType<typeof shortlist>} list
 * @param {(c: { coord: [number, number] }) => string[]} cellsOf 候補の周りの粗い格子
 * @param {Set<string>} covered 走行済みの粗い格子
 * @param {{ alpha?: number }} [settings]
 */
export function rank(list, cellsOf, covered, { alpha = DEFAULT_SETTINGS.alpha } = {}) {
  return list
    .map((c) => {
      const N = novelty(cellsOf(c), covered);
      return { ...c, N, score: N ** alpha * c.A * c.F };
    })
    .sort((a, b) => b.score - a.score || a.straightM - b.straightM);
}
