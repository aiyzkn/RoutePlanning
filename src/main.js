// 起動。状態とモジュールを結線する（詳細設計 2 章）。
import { createState, loadPrefs, savePrefs, PERSISTED_KEYS } from './state.js';
import { createMap } from './map/map.js';
import { attachCoverage } from './coverage/view.js';
import { loadCoarseCoverage } from './coverage/coverage.js';
import { fetchTileLines, mapLimit } from './tracks/tile-source.js';
import { keyValueStore, openDb, STORES } from './storage/idb.js';
import { loadCandidates, SOURCE_LABELS } from './candidates/load.js';
import { candidatesToGeoJSON, searchCandidates } from './candidates/search.js';
import { renderPanel } from './ui/panel.js';
import { renderList } from './ui/list.js';
import './style.css';

const storage = (() => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined; // 保存が禁じられているときは、保存せずに使う
  }
})();
const state = createState(loadPrefs(storage));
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

// --- 走行済みの格子（M2） ---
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

// --- 条件と候補（M3） ---
const searchStatus = document.getElementById('search-status');
const listEl = document.getElementById('list');
let picking = false;

const panel = renderPanel(document.getElementById('panel'), state, {
  onPick(on) {
    picking = on;
    map.getCanvas().style.cursor = on ? 'crosshair' : '';
  },
  onLocate() {
    if (!navigator.geolocation) {
      searchStatus.textContent = 'このブラウザでは現在地を使えません';
      return;
    }
    searchStatus.textContent = '現在地を調べています…';
    navigator.geolocation.getCurrentPosition(
      (pos) => setOrigin([pos.coords.longitude, pos.coords.latitude], '現在地'),
      () => {
        searchStatus.textContent = '現在地を取れませんでした。地図で指してください';
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  },
});

function setOrigin(coord, label) {
  panel.setOriginText(label);
  map.getSource('origin')?.setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coord } }],
  });
  state.set({ origin: coord, selected: null });
}

map.on('click', (e) => {
  if (picking) {
    panel.setPicking(false);
    setOrigin([e.lngLat.lng, e.lngLat.lat], '地図で指した場所');
    return;
  }
  const hit = map.queryRenderedFeatures(e.point, { layers: ['candidates'] })[0];
  if (hit) select(hit.properties.id, { fly: false });
});
map.on('mouseenter', 'candidates', () => {
  if (!picking) map.getCanvas().style.cursor = 'pointer';
});
map.on('mouseleave', 'candidates', () => {
  if (!picking) map.getCanvas().style.cursor = '';
});

const candidatesPromise = loadCandidates({ base: import.meta.env.BASE_URL }).then(
  (r) => {
    if (r.skipped) console.warn(`形の合わない候補地を ${r.skipped} 件飛ばした`);
    const sources = [...new Set(r.candidates.map((c) => c.source))];
    document.getElementById('attribution').textContent = sources.map((s) => SOURCE_LABELS[s] ?? s).join(' / ');
    return r.candidates;
  },
  (err) => {
    console.error(err);
    searchStatus.textContent = '候補地のデータを読めませんでした';
    return [];
  },
);

function showItems() {
  const { candidates: items, selected } = state.get();
  const selectedId = selected?.id ?? null;
  map.getSource('candidates')?.setData(candidatesToGeoJSON(items, selectedId));
  renderList(listEl, items, { selectedId, onSelect: (id) => select(id, { fly: true }) });
}

function select(id, { fly }) {
  const item = state.get().candidates.find((c) => c.id === id);
  if (!item) return;
  state.set({ selected: { id: item.id } });
  if (fly) map.easeTo({ center: item.coord, zoom: Math.max(map.getZoom(), 10) });
}

let controller;
let timer = 0;
async function search() {
  controller?.abort();
  const ctl = new AbortController();
  controller = ctl;
  const s = state.get();
  if (!s.origin) {
    searchStatus.textContent = '出発地を入れると、候補を探します';
    return;
  }
  searchStatus.textContent = '候補を探しています…';
  const candidates = await candidatesPromise;
  try {
    const result = await searchCandidates(candidates, s, {
      loadCoverage: (tileList, onProgress) => {
        let done = 0;
        return loadCoarseCoverage(tileList, {
          getLines: (z, x, y) => fetchTileLines(z, x, y, { signal: ctl.signal }),
          cache,
          mapLimit,
          signal: ctl.signal,
          onTile() {
            done += 1;
            onProgress(done, tileList.length);
          },
        });
      },
      onProgress(done, total) {
        if (!ctl.signal.aborted) searchStatus.textContent = `候補の周りの走行実績を読み込み中 ${done} / ${total}`;
      },
    });
    if (ctl.signal.aborted) return;
    state.set({ candidates: result.items, selected: null });
    searchStatus.textContent = result.inBudget
      ? `予算の内の ${result.inBudget} 件のうち、上位 ${result.scored} 件を採点しました`
      : '予算の内に候補がありません。予算を増やすか、種類を広げてください';
  } catch (err) {
    if (ctl.signal.aborted) return;
    console.error(err);
    searchStatus.textContent = '候補を探せませんでした（走行実績のタイルを読めない）';
  }
}

// 条件が変わったら保存し、少し待ってから探し直す
let prev = state.get();
state.subscribe((s) => {
  const changed = (k) => s[k] !== prev[k];
  if (PERSISTED_KEYS.some(changed)) savePrefs(storage, s);
  if (['origin', ...PERSISTED_KEYS].some(changed)) {
    clearTimeout(timer);
    timer = setTimeout(search, 300);
  }
  if (changed('candidates') || changed('selected')) showItems();
  prev = s;
});
searchStatus.textContent = '出発地を入れると、候補を探します';

// 開発のときだけ、ブラウザのコンソールから触れるようにする
if (import.meta.env.DEV) Object.assign(window, { routeplanning: { state, map, coverage, setOrigin } });
