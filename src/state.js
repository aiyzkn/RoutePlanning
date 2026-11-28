// 画面の状態（詳細設計 3.2）。1 つのオブジェクトで持ち、変更のたびに購読者へ知らせる。
// M1 では入れ物だけ。localStorage への保存は、条件の画面を作る M3 で足す。

/** @returns {{ get: () => object, set: (patch: object) => void, subscribe: (fn: (s: object) => void) => () => void }} */
export function createState(initial = {}) {
  let state = {
    origin: null, // 保存しない（基本設計 9 章）
    budget: { kind: 'distance', value: 300 },
    roundTrip: true,
    kinds: [],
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
