// 経路 API の差し替え口（詳細設計 7.1）。
// route(points: [lon, lat][]) => Promise<{ geometry: GeoJSON.LineString, distanceM: number, durationS: number, waypoints: [lon, lat][] }>
import { OSRM_DEMO, RouteError, createOsrm } from './osrm.js';

export { RouteError };

/** 中継（詳細設計 7.3）の既定の URL。Functions を置いたときだけ使う */
export const PROXY_URL = '/api/route';

/**
 * 中継（Functions）を通す呼び出し。応答は 7.1 の形で返る前提
 * @param {{ baseUrl?: string, fetch?: typeof fetch }} opts
 */
function createProxy({ baseUrl = PROXY_URL, fetch: f = (...args) => globalThis.fetch(...args) }) {
  return async (points, { signal } = {}) => {
    const res = await f(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points }),
      signal,
    });
    if (!res.ok) throw new RouteError(`HTTP ${res.status}`, { reason: 'http', status: res.status });
    const body = await res.json();
    if (body?.geometry?.type !== 'LineString' || !Number.isFinite(body.distanceM) || !Number.isFinite(body.durationS)) {
      throw new RouteError('応答の形が合わない', { reason: 'bad-response' });
    }
    return { waypoints: [], ...body };
  };
}

/**
 * 経路の呼び出しを作る。同じ点の並びの結果は、画面を開いている間だけ覚えておく（詳細設計 7.1）
 * @param {{ provider?: 'osrm' | 'proxy', baseUrl?: string, fetch?: typeof fetch, impl?: Function }} [opts]
 *   impl は試験用（provider の実装を差し替える）
 */
export function createRouter({ provider = 'osrm', baseUrl, fetch, impl } = {}) {
  let call = impl;
  if (!call) {
    if (provider === 'osrm') call = createOsrm({ baseUrl: baseUrl ?? OSRM_DEMO, fetch });
    else if (provider === 'proxy') call = createProxy({ baseUrl, fetch });
    else throw new Error(`経路 API の種類が分からない: ${provider}`);
  }
  const memo = new Map();
  return {
    /**
     * @param {[number, number][]} points 2 つ以上
     * @param {{ signal?: AbortSignal }} [opts]
     */
    route(points, opts = {}) {
      if (!Array.isArray(points) || points.length < 2) return Promise.reject(new RangeError('points は 2 つ以上'));
      const key = points.map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join(';');
      const hit = memo.get(key);
      if (hit) return hit;
      const p = call(points, opts);
      memo.set(key, p);
      p.catch(() => memo.delete(key)); // 失敗・取り消しは覚えない
      return p;
    },
    /** 覚えている件数（試験用） */
    get size() {
      return memo.size;
    },
  };
}
