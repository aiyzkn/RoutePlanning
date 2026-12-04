// 画面の状態（詳細設計 3.2）。1 つのオブジェクトで持ち、変更のたびに購読者へ知らせる。
// 条件（予算・往復・種類・重み・設定）は localStorage に保存する。出発地は保存しない（基本設計 9 章）。

/** localStorage のキー */
export const PREFS_KEY = 'routeplanning.prefs.v1'; // gitleaks:allow（キーの名前。秘密の値ではない）

/** 保存するキー（詳細設計 3.2 の表で「localStorage」のもの） */
export const PERSISTED_KEYS = ['budget', 'roundTrip', 'kinds', 'weights', 'settings'];

/** @returns {{ get: () => object, set: (patch: object) => void, subscribe: (fn: (s: object) => void) => () => void }} */
export function createState(initial = {}) {
  let state = {
    origin: null, // 保存しない（基本設計 9 章）
    budget: { kind: 'distance', value: 300 },
    roundTrip: true,
    kinds: [], // 空はすべての種類
    weights: {},
    candidates: [],
    selected: null,
    settings: {},
    ...initial,
  };
  const subscribers = new Set();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const fn of subscribers) fn(state);
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
  };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * 保存した条件を読む。読めない・形が合わない値は捨てる（既定のまま）
 * @param {Pick<Storage, 'getItem'> | undefined} storage
 * @returns {object}
 */
export function loadPrefs(storage) {
  let raw;
  try {
    raw = storage?.getItem(PREFS_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isObject(data)) return {};
  const out = {};
  const b = data.budget;
  if (isObject(b) && (b.kind === 'time' || b.kind === 'distance') && Number(b.value) > 0) {
    out.budget = { kind: b.kind, value: Number(b.value) };
  }
  if (typeof data.roundTrip === 'boolean') out.roundTrip = data.roundTrip;
  if (Array.isArray(data.kinds) && data.kinds.every((k) => typeof k === 'string')) out.kinds = data.kinds;
  for (const key of ['weights', 'settings']) {
    if (!isObject(data[key])) continue;
    out[key] = Object.fromEntries(Object.entries(data[key]).filter(([, v]) => Number.isFinite(v)));
  }
  return out;
}

/**
 * 条件を保存する（保存するキーだけ。出発地は入れない）。保存できなくても止めない
 * @param {Pick<Storage, 'setItem'> | undefined} storage
 * @param {object} state
 */
export function savePrefs(storage, state) {
  const data = Object.fromEntries(PERSISTED_KEYS.map((k) => [k, state[k]]));
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(data));
  } catch {
    // 保存できない（プライベートのウィンドウ・容量）ときは、保存せずに続ける
  }
}
