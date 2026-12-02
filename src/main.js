// 起動。状態とモジュールを結線する（詳細設計 2 章）。
import { createState } from './state.js';
import { createMap } from './map/map.js';
import { attachCoverage } from './coverage/view.js';
import { keyValueStore, openDb, STORES } from './storage/idb.js';
import './style.css';

const state = createState();
const map = createMap('map');

// 保存が使えない（プライベートのウィンドウなど）ときは、毎回読む
const dbPromise = openDb().catch((err) => {
  console.warn('IndexedDB が使えないので、保存せずに読む', err);
  return null;
});
const tiles = keyValueStore(dbPromise, STORES.coverageTiles);
const cache = {
  get: (key) => dbPromise.then((db) => (db ? tiles.get(key) : undefined)),
  put: (key, value) => dbPromise.then((db) => (db ? tiles.put(key, value) : undefined)),
};

const statusEl = document.getElementById('coverage-status');
const MESSAGES = {
  zoom: '拡大すると、走行済みの格子を塗ります',
  'too-many': '範囲が広すぎます。拡大すると、走行済みの格子を塗ります',
  error: '走行実績のタイルを読めませんでした',
};
const coverage = attachCoverage(map, {
  cache,
  onStatus({ state: s, done, total }) {
    if (s === 'loading') statusEl.textContent = `走行済みの格子を読み込み中 ${done} / ${total}`;
    else statusEl.textContent = MESSAGES[s] ?? '';
  },
});

// 開発のときだけ、ブラウザのコンソールから触れるようにする
if (import.meta.env.DEV) Object.assign(window, { routeplanning: { state, map, coverage } });
