// 上位 K 件の経路を計算し、経路の未走行の割合で付け直す（詳細設計 3.1 の M4・6.3）。
// 経路と細かい格子の取得は引数で受け取る（ブラウザの API に依存しない。node --test で試験する）。
import { MARK, routeNovelty, runsOf, splitLegs, tilesAlong } from '../novelty/route.js';
import { DEFAULT_SETTINGS, routedAccessibility } from '../scoring/score.js';

/**
 * 経路の点の並び。往復なら 出発地 → 候補 → 出発地、片道なら 出発地 → 候補
 * @param {[number, number]} origin
 * @param {[number, number]} coord
 * @param {boolean} roundTrip
 */
export function routePoints(origin, coord, roundTrip = true) {
  return roundTrip ? [origin, coord, origin] : [origin, coord];
}

/**
 * 点の並びで経路を計算し、未走行の割合・行きやすさを付ける（M4 の付け直しと、M5 の経由地の提案で使う）
 * @param {[number, number][]} points
 * @param {{ budget: { kind: 'time' | 'distance', value: number }, settings?: object }} cond
 * @param {{
 *   route: (points: [number, number][], opts?: { signal?: AbortSignal }) => Promise<{ geometry: { type: 'LineString', coordinates: [number, number][] }, distanceM: number, durationS: number, waypoints?: [number, number][] }>,
 *   loadFine: (tiles: [number, number, number][]) => Promise<Set<string>>,
 *   signal?: AbortSignal,
 * }} deps
 */
export async function evaluateRoute(points, cond, { route, loadFine, signal }) {
  const settings = { ...DEFAULT_SETTINGS, ...cond.settings };
  const r = await route(points, { signal });
  const legs = splitLegs(r.geometry.coordinates, r.waypoints);
  const covered = await loadFine(tilesAlong(legs));
  const nov = routeNovelty(legs, covered, { detail: true });
  const F = routedAccessibility(r, cond.budget);
  return {
    points,
    geometry: r.geometry,
    distanceM: r.distanceM,
    durationS: r.durationS,
    ratio: nov.ratio,
    freshM: nov.freshM,
    fresh: nov.ratio >= settings.freshRatio,
    F,
    inBudget: F > 0,
    // 地図に別の色で出す未走行の区間（基本設計 6 章）と、経由地の提案で使う往復の重なり（詳細設計 6.4）
    freshLines: runsOf(nov.legPoints, nov.marks, MARK.fresh),
    overlap: nov.legPoints.flatMap((pts, li) => pts.filter((_, k) => nov.marks[li][k] === MARK.planned)),
  };
}

/**
 * 1 件の候補に経路を付けて採点しなおす。
 * score = R^α × A × F'（R = 経路の未走行の割合、F' = 経路の距離・時間での行きやすさ）
 * @param {{ coord: [number, number], A: number }} item
 * @param {{ origin: [number, number], budget: { kind: 'time' | 'distance', value: number }, roundTrip?: boolean, settings?: object }} cond
 * @param {Parameters<typeof evaluateRoute>[2]} deps
 */
export async function scoreByRoute(item, cond, deps) {
  const settings = { ...DEFAULT_SETTINGS, ...cond.settings };
  const r = await evaluateRoute(routePoints(cond.origin, item.coord, cond.roundTrip ?? true), cond, deps);
  return { ...item, route: r, score: r.ratio ** settings.alpha * item.A * r.F };
}

/**
 * 一覧の並び: 経路を出せたもの（点数の高い順）→ 計算中・未計算（元の順）→ 経路を出せなかったもの
 * @param {{ route?: object, routeError?: string, score: number, straightM: number }[]} items
 */
export function orderByRoute(items) {
  const group = (c) => (c.route ? 0 : c.routeError ? 2 : 1);
  return items
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const g = group(a.c) - group(b.c);
      if (g) return g;
      if (group(a.c) === 0) return b.c.score - a.c.score || a.c.straightM - b.c.straightM;
      return a.i - b.i;
    })
    .map(({ c }) => c);
}

/**
 * 一覧の上位 K 件に、順に経路を付ける。1 件終わるごとに onUpdate で並べ直した一覧を知らせる。
 * 経路を出せない候補は routeError に理由を入れて続ける。取り消されたら止める（AbortError を投げる）
 * @param {object[]} items 採点済みの一覧（M3 の rank の結果）
 * @param {Parameters<typeof scoreByRoute>[1]} cond
 * @param {Parameters<typeof scoreByRoute>[2] & { onUpdate?: (items: object[], done: number, total: number) => void, topK?: number }} deps
 * @returns {Promise<{ items: object[], routed: number, failed: number }>}
 */
export async function routeCandidates(items, cond, deps) {
  const { onUpdate = () => {}, signal } = deps;
  const topK = deps.topK ?? ({ ...DEFAULT_SETTINGS, ...cond.settings }).topK;
  const targets = items.slice(0, topK).map((c) => c.id);
  let current = [...items];
  let routed = 0;
  let failed = 0;
  for (const [k, id] of targets.entries()) {
    signal?.throwIfAborted();
    const idx = current.findIndex((c) => c.id === id);
    let next;
    try {
      next = await scoreByRoute(current[idx], cond, deps);
      routed += 1;
    } catch (err) {
      if (signal?.aborted) throw err;
      next = { ...current[idx], routeError: err?.reason ?? 'error' };
      failed += 1;
    }
    current = orderByRoute(current.map((c) => (c.id === id ? next : c)));
    onUpdate(current, k + 1, targets.length);
  }
  return { items: current, routed, failed };
}
