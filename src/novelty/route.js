// 経路の未走行の割合（詳細設計 6.3）。ブラウザの API に依存しない純粋な関数。
import { FINE_DEG, densify, distanceM, fineCell, fineNeighbors, lonLatToTile } from '../coverage/grid.js';

/** 細かい格子を作るために読むタイルの z（詳細設計 6.1） */
export const FINE_SOURCE_Z = 14;

/** 点に分ける間隔（m。詳細設計 6.5） */
export const STEP_M = 25;

/** 新規開拓とみなす未走行の割合（詳細設計 6.5。推測） */
export const FRESH_THRESHOLD = 0.6;

/**
 * 経路の線を、経由地ごとの区間（leg）に分ける。経由地に最も近い線の頂点で切る（切った頂点は両方の区間に入れる）
 * @param {[number, number][]} coords 経路の線
 * @param {[number, number][]} waypoints 始点・経由地・終点（OSRM の waypoints。道路に寄せた点）
 * @returns {[number, number][][]}
 */
export function splitLegs(coords, waypoints = []) {
  if (waypoints.length <= 2 || coords.length < 2) return [coords];
  const legs = [];
  let start = 0;
  for (const w of waypoints.slice(1, -1)) {
    let best = start;
    let bestD = Infinity;
    for (let k = start; k < coords.length; k++) {
      const d = distanceM(coords[k], w);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    legs.push(coords.slice(start, best + 1));
    start = best;
  }
  legs.push(coords.slice(start));
  return legs.filter((l) => l.length >= 2);
}

/**
 * 経路の周りの細かい格子を作るために読む、z14 のタイル（詳細設計 6.3 の 2）。
 * 点の周り 8 つの格子が隣のタイルにかかることがあるので、格子 1 つ分ずらした点のタイルも含める
 * @param {[number, number][][]} legs
 * @param {{ stepM?: number, z?: number, deg?: number }} [opts]
 * @returns {[number, number, number][]}
 */
export function tilesAlong(legs, { stepM = STEP_M, z = FINE_SOURCE_Z, deg = FINE_DEG } = {}) {
  const seen = new Map();
  for (const leg of legs) {
    for (const [lon, lat] of densify(leg, stepM)) {
      for (const dLat of [-deg, 0, deg]) {
        for (const dLon of [-deg, 0, deg]) {
          const [x, y] = lonLatToTile(lon + dLon, lat + dLat, z);
          const key = `${z}/${x}/${y}`;
          if (!seen.has(key)) seen.set(key, [z, x, y]);
        }
      }
    }
  }
  return [...seen.values()];
}

/** 点の判定: 未走行 / 走行済み / この経路の前の区間で通る（往復の重なり） */
export const MARK = { fresh: 0, covered: 1, planned: 2 };

/**
 * 経路の未走行の割合（詳細設計 6.3）。
 * 点の格子と周り 8 つの格子のどれかが走行済みなら「既走」。
 * 区間（往復の行き・帰りなど）は順に判定し、前の区間の点を「この経路で走る予定」として足してから次を判定する
 * （同じ道を往復しても、新しさを二重に数えない）
 * @param {[number, number][][]} legs
 * @param {Set<string>} covered 走行済みの細かい格子
 * @param {{ stepM?: number, detail?: boolean }} [opts] detail なら区間ごとの点と判定（MARK）も返す
 * @returns {{ ratio: number, points: number, fresh: number, freshM: number, legPoints?: [number, number][][], marks?: number[][] }}
 *   freshM は未走行の点の数 × 間隔（未走行の距離の目安。経由地の提案で使う）
 */
export function routeNovelty(legs, covered, { stepM = STEP_M, detail = false } = {}) {
  const planned = new Set();
  let points = 0;
  let fresh = 0;
  const legPoints = [];
  const marks = [];
  for (const leg of legs) {
    const pts = densify(leg, stepM);
    const cells = pts.map(([lon, lat]) => fineCell(lon, lat));
    const legMarks = cells.map((cell) => {
      const near = fineNeighbors(cell);
      if (near.some((c) => covered.has(c))) return MARK.covered;
      if (near.some((c) => planned.has(c))) return MARK.planned;
      return MARK.fresh;
    });
    points += cells.length;
    fresh += legMarks.filter((m) => m === MARK.fresh).length;
    for (const cell of cells) planned.add(cell);
    if (detail) {
      legPoints.push(pts);
      marks.push(legMarks);
    }
  }
  const out = { ratio: points ? fresh / points : 0, points, fresh, freshM: fresh * stepM };
  return detail ? { ...out, legPoints, marks } : out;
}

/**
 * 判定が mark の点が続く部分を、線の集まり（MultiLineString の座標）にする。1 点だけの部分は捨てる
 * @param {[number, number][][]} legPoints
 * @param {number[][]} marks
 * @param {number} mark
 * @returns {[number, number][][]}
 */
export function runsOf(legPoints, marks, mark) {
  const out = [];
  legPoints.forEach((pts, li) => {
    let run = [];
    pts.forEach((p, k) => {
      if (marks[li][k] === mark) run.push(p);
      else {
        if (run.length >= 2) out.push(run);
        run = [];
      }
    });
    if (run.length >= 2) out.push(run);
  });
  return out;
}
