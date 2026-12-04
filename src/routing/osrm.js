// OSRM 形式の経路の呼び出し（詳細設計 7.2）。
// 公開デモ（router.project-osrm.org）は 1 秒に 1 要求までなので、呼び出しを 1 本の列に並べて間を空ける。
// fetch・時計・待ちは引数で受け取る（ブラウザの API に依存しない。node --test で試験する）。

/** 試作で使う OSRM の公開デモ（基本設計 7 章。稼働の保証なし） */
export const OSRM_DEMO = 'https://router.project-osrm.org';

/** 要求の間隔（ms）。デモの「1 秒に 1 要求」 */
export const MIN_INTERVAL_MS = 1000;

/** 時間切れ（ms。詳細設計 7.1） */
export const TIMEOUT_MS = 10000;

/** やり直す前に待つ時間（ms。詳細設計 7.1） */
export const RETRY_WAIT_MS = 1000;

/** 経路を出せなかった（理由を `reason` に持つ） */
export class RouteError extends Error {
  /**
   * @param {string} message
   * @param {{ reason: 'http' | 'timeout' | 'no-route' | 'bad-response' | 'network', status?: number, retryable?: boolean }} info
   */
  constructor(message, { reason, status, retryable = false }) {
    super(message);
    this.name = 'RouteError';
    this.reason = reason;
    this.status = status;
    this.retryable = retryable;
  }
}

/**
 * OSRM の要求の URL（詳細設計 7.2）
 * @param {string} baseUrl
 * @param {[number, number][]} points
 */
export function osrmUrl(baseUrl, points) {
  const coords = points.map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join(';');
  return `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${coords}?overview=full&geometries=geojson`;
}

/**
 * OSRM の応答を、差し替え口の形（詳細設計 7.1）にそろえる。経由地の位置（道路に寄せた点）も返す
 * @param {any} body
 * @returns {{ geometry: { type: 'LineString', coordinates: [number, number][] }, distanceM: number, durationS: number, waypoints: [number, number][] }}
 */
export function parseOsrm(body) {
  if (body?.code === 'NoRoute' || body?.code === 'NoSegment') {
    throw new RouteError(`経路が無い（${body.code}）`, { reason: 'no-route' });
  }
  const r = body?.routes?.[0];
  if (body?.code !== 'Ok' || !r || r.geometry?.type !== 'LineString' || !Array.isArray(r.geometry.coordinates)) {
    throw new RouteError(`応答の形が合わない（${body?.code ?? '不明'}）`, { reason: 'bad-response' });
  }
  if (!Number.isFinite(r.distance) || !Number.isFinite(r.duration)) {
    throw new RouteError('応答に距離・時間が無い', { reason: 'bad-response' });
  }
  return {
    geometry: { type: 'LineString', coordinates: r.geometry.coordinates },
    distanceM: r.distance,
    durationS: r.duration,
    waypoints: (body.waypoints ?? []).map((w) => w.location),
  };
}

/**
 * 呼び出しを 1 本の列に並べ、前の要求の開始から minIntervalMs 空けて次を出す
 * @param {{ minIntervalMs?: number, now?: () => number, sleep?: (ms: number) => Promise<void> }} [opts]
 * @returns {<T>(fn: () => Promise<T>) => Promise<T>}
 */
export function createThrottle({ minIntervalMs = MIN_INTERVAL_MS, now = Date.now, sleep = defaultSleep } = {}) {
  let tail = Promise.resolve();
  let last = -Infinity;
  return (fn) => {
    const run = tail.then(async () => {
      const wait = last + minIntervalMs - now();
      if (wait > 0) await sleep(wait);
      last = now();
      return fn();
    });
    tail = run.catch(() => {}); // 失敗しても列を止めない
    return run;
  };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 1 回の要求。時間切れは AbortSignal で切る
 * @param {typeof fetch} f
 * @param {string} url
 * @param {{ signal?: AbortSignal, timeoutMs: number }} opts
 */
async function fetchOnce(f, url, { signal, timeoutMs }) {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, timeoutMs);
  try {
    const res = await f(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    // 400 でも本文に NoRoute などの理由が入る（OSRM の仕様）
    if (res.status === 400) return parseOsrm(await res.json());
    if (res.status === 429 || res.status >= 500) {
      throw new RouteError(`HTTP ${res.status}`, { reason: 'http', status: res.status, retryable: true });
    }
    if (!res.ok) throw new RouteError(`HTTP ${res.status}`, { reason: 'http', status: res.status });
    return parseOsrm(await res.json());
  } catch (err) {
    if (signal?.aborted) throw err; // 利用者の取り消しは、そのまま返す
    if (timedOut) throw new RouteError('時間切れ', { reason: 'timeout', retryable: true });
    if (err instanceof RouteError) throw err;
    throw new RouteError(`取得できない（${err?.message ?? err}）`, { reason: 'network', retryable: true });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * OSRM 形式の経路の呼び出しを作る
 * @param {{
 *   baseUrl?: string,
 *   fetch?: typeof fetch,
 *   throttle?: ReturnType<typeof createThrottle>,
 *   sleep?: (ms: number) => Promise<void>,
 *   timeoutMs?: number,
 *   retryWaitMs?: number,
 * }} [opts]
 * @returns {(points: [number, number][], opts?: { signal?: AbortSignal }) => Promise<ReturnType<typeof parseOsrm>>}
 */
export function createOsrm({
  baseUrl = OSRM_DEMO,
  fetch: f = (...args) => globalThis.fetch(...args),
  throttle = createThrottle(),
  sleep = defaultSleep,
  timeoutMs = TIMEOUT_MS,
  retryWaitMs = RETRY_WAIT_MS,
} = {}) {
  return async (points, { signal } = {}) => {
    const url = osrmUrl(baseUrl, points);
    const once = () =>
      throttle(() => {
        signal?.throwIfAborted();
        return fetchOnce(f, url, { signal, timeoutMs });
      });
    try {
      return await once();
    } catch (err) {
      if (!(err instanceof RouteError) || !err.retryable || signal?.aborted) throw err;
      await sleep(retryWaitMs); // 1 回だけ待ってやり直す（詳細設計 7.1）
      signal?.throwIfAborted();
      return once();
    }
  };
}
