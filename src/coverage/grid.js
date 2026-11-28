// 格子の番号の計算（詳細設計 6.1）。ブラウザの API に依存しない純粋な関数。

/** 細かい格子の幅（度）。詳細設計 6.5 の既定 */
export const FINE_DEG = 0.0005;

/** 粗い格子の z。詳細設計 6.5 の既定 */
export const COARSE_Z = 14;

const EARTH_RADIUS_M = 6371008.8;

/**
 * 経緯度を、z のタイルの番号 [x, y] にする（Web メルカトル。XYZ 方式）
 * @param {number} lon
 * @param {number} lat
 * @param {number} z
 * @returns {[number, number]}
 */
export function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const latRad = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  const clamp = (v) => Math.min(n - 1, Math.max(0, v));
  return [clamp(x), clamp(y)];
}

/** 粗い格子の番号 `"14/x/y"` */
export function coarseCell(lon, lat, z = COARSE_Z) {
  const [x, y] = lonLatToTile(lon, lat, z);
  return `${z}/${x}/${y}`;
}

/** 細かい格子の番号 `"f/<i>/<j>"`（i = floor(lat / 幅)、j = floor(lon / 幅)） */
export function fineCell(lon, lat, deg = FINE_DEG) {
  return `f/${Math.floor(lat / deg)}/${Math.floor(lon / deg)}`;
}

/** 細かい格子と、その周り 8 つの番号（詳細設計 6.3 の 3） */
export function fineNeighbors(cell) {
  const [, si, sj] = cell.split('/');
  const i = Number(si);
  const j = Number(sj);
  const out = [];
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) out.push(`f/${i + di}/${j + dj}`);
  }
  return out;
}

/** 2 点の大円距離（m） */
export function distanceM([lon1, lat1], [lon2, lat2]) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * 線を stepM ごとの点に分ける（始点と終点を含む）。詳細設計 6.1・6.3 の「25 m ごとの点」
 * 区間の中は経緯度の線形補間（25 m の間隔では誤差は無視できる。推測）
 * @param {[number, number][]} coords
 * @param {number} stepM
 * @returns {[number, number][]}
 */
export function densify(coords, stepM = 25) {
  if (!(stepM > 0)) throw new RangeError('stepM must be > 0');
  if (coords.length === 0) return [];
  const out = [coords[0]];
  let carry = 0; // 前の区間で、最後の点から進んだ距離
  for (let k = 1; k < coords.length; k++) {
    const a = coords[k - 1];
    const b = coords[k];
    const len = distanceM(a, b);
    let t = stepM - carry;
    while (t <= len) {
      const f = t / len;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      t += stepM;
    }
    carry = len - (t - stepM);
  }
  const last = coords[coords.length - 1];
  const prev = out[out.length - 1];
  if (prev[0] !== last[0] || prev[1] !== last[1]) out.push(last);
  return out;
}
