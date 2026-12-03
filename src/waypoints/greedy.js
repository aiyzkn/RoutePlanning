// 経由地の提案（詳細設計 6.4・基本設計 5.4）。貪欲法。
// 経路の計算と細かい格子の取得は引数で受け取る（ブラウザの API に依存しない。node --test で試験する）。
import { distanceM } from '../coverage/grid.js';

/** 重なりの区間から候補を集める距離（m。詳細設計 6.4。推測） */
export const NEAR_M = 5000;

/** 経由地の上限（詳細設計 6.5） */
export const MAX_WAYPOINTS = 3;

/** 1 回の提案で経路 API を呼ぶ上限（詳細設計 6.4。推測） */
export const MAX_CALLS = 30;

/** 重なりの点を間引く間隔（点の数）。25 m ごとの点を 500 m ごとにする */
const OVERLAP_STRIDE = 20;

/**
 * 点の並びのどこに経由地を入れると、直線での回り道が最も短いか（始点の前・終点の後には入れない）
 * @param {[number, number][]} points
 * @param {[number, number]} coord
 * @returns {number} 入れる位置（points.splice の位置）
 */
export function bestInsertion(points, coord) {
  let best = 1;
  let bestExtra = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const extra = distanceM(a, coord) + distanceM(coord, b) - distanceM(a, b);
    if (extra < bestExtra) {
      bestExtra = extra;
      best = i;
    }
  }
  return best;
}

/**
 * 重なりの区間から near 以内にある候補（近い順）
 * @param {[number, number][]} overlap 重なりの点
 * @param {{ id: string, coord: [number, number] }[]} pool
 * @param {{ near?: number, exclude?: Set<string> }} [opts]
 */
export function nearOverlap(overlap, pool, { near = NEAR_M, exclude = new Set() } = {}) {
  if (overlap.length === 0) return [];
  const sample = overlap.filter((_, k) => k % OVERLAP_STRIDE === 0);
  const out = [];
  for (const c of pool) {
    if (exclude.has(c.id)) continue;
    let d = Infinity;
    for (const p of sample) d = Math.min(d, distanceM(p, c.coord));
    if (d <= near) out.push({ c, d });
  }
  return out.sort((a, b) => a.d - b.d).map(({ c }) => c);
}

/**
 * 経由地を 1 つずつ足す（詳細設計 6.4）。
 * 各回、重なりの近くの候補を経由地に入れた経路を計算し、（未走行の距離の増え）÷（所要時間の増え）が最大のものを足す。
 * 予算を超える・経由地が上限に達する・増えが 0 以下・呼び出しが上限に達したら止める
 * @param {{
 *   points: [number, number][],
 *   route: { points: [number, number][], freshM: number, durationS: number, overlap: [number, number][] },
 *   waypoints?: { id: string, coord: [number, number] }[],
 * }} plan いまの経路（点の並びと、evaluateRoute の結果）。waypoints は足し済みの経由地
 * @param {{ id: string, coord: [number, number] }[]} pool 経由地の候補（目的地も含めてよい。plan の点と同じ id は除く）
 * @param {(points: [number, number][]) => Promise<{ freshM: number, durationS: number, inBudget: boolean, overlap: [number, number][] }>} evaluate
 * @param {{ maxWaypoints?: number, maxCalls?: number, near?: number, exclude?: Iterable<string>, signal?: AbortSignal, onProgress?: (calls: number) => void }} [opts]
 * @returns {Promise<{ points: [number, number][], route: object, waypoints: object[], calls: number, stop: 'max' | 'calls' | 'no-gain' | 'no-overlap' }>}
 */
export async function suggestWaypoints(plan, pool, evaluate, opts = {}) {
  const {
    maxWaypoints = MAX_WAYPOINTS, maxCalls = MAX_CALLS, near = NEAR_M, signal, onProgress = () => {},
  } = opts;
  let { points, route } = plan;
  const waypoints = [...(plan.waypoints ?? [])];
  const exclude = new Set([...(opts.exclude ?? []), ...waypoints.map((w) => w.id)]);
  let calls = 0;
  while (waypoints.length < maxWaypoints) {
    const near1 = nearOverlap(route.overlap, pool, { near, exclude });
    if (near1.length === 0) return { points, route, waypoints, calls, stop: waypoints.length ? 'no-gain' : 'no-overlap' };
    // 残りの呼び出しを、残りの回に分ける（1 回目で使い切らないように）
    const share = Math.max(1, Math.floor((maxCalls - calls) / (maxWaypoints - waypoints.length)));
    let best = null;
    for (const c of near1.slice(0, share)) {
      if (calls >= maxCalls) break;
      signal?.throwIfAborted();
      const next = [...points];
      next.splice(bestInsertion(points, c.coord), 0, c.coord);
      calls += 1;
      onProgress(calls);
      let r;
      try {
        r = await evaluate(next);
      } catch (err) {
        if (signal?.aborted) throw err;
        exclude.add(c.id); // 経路を出せない候補は、次の回でも見ない
        continue;
      }
      const dFresh = r.freshM - route.freshM;
      // 予算を超える・未走行が増えない候補は、経由地が増えても良くならないとみなし、次の回で見ない（推測）
      if (!r.inBudget || !(dFresh > 0)) {
        exclude.add(c.id);
        continue;
      }
      const gain = dFresh / Math.max(1, r.durationS - route.durationS);
      if (!best || gain > best.gain) best = { c, points: next, route: r, gain };
    }
    if (!best) return { points, route, waypoints, calls, stop: calls >= maxCalls ? 'calls' : 'no-gain' };
    ({ points, route } = best);
    waypoints.push(best.c);
    exclude.add(best.c.id);
    if (calls >= maxCalls && waypoints.length < maxWaypoints) return { points, route, waypoints, calls, stop: 'calls' };
  }
  return { points, route, waypoints, calls, stop: 'max' };
}
