// 起動。状態とモジュールを結線する（詳細設計 2 章）。
import { createState, loadPrefs, savePrefs, PERSISTED_KEYS } from './state.js';
import { createMap } from './map/map.js';
import { attachCoverage } from './coverage/view.js';
import { loadCoarseCoverage, loadFineCoverage } from './coverage/coverage.js';
import { fetchTileLines, mapLimit } from './tracks/tile-source.js';
import { keyValueStore, openDb, STORES } from './storage/idb.js';
import { loadCandidates, SOURCE_LABELS } from './candidates/load.js';
import { candidatesToGeoJSON, searchCandidates } from './candidates/search.js';
import { evaluateRoute, routeCandidates } from './candidates/route-score.js';
import { suggestWaypoints } from './waypoints/greedy.js';
import { KINDS } from './scoring/score.js';
import { moveStop, renderDetail } from './ui/detail.js';
import { createRouter } from './routing/index.js';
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

// --- 経路（M4）。試作は OSRM の公開デモ（詳細設計 7.2。本番で使い続けるかは未決: 10 章 #6） ---
const router = createRouter({ provider: 'osrm' });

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

/** 経路の計算に渡すもの（経路 API と、経路の周りの細かい格子） */
function routeDeps(signal) {
  return {
    route: router.route,
    loadFine: (tileList) =>
      loadFineCoverage(tileList, {
        getLines: (z, x, y) => fetchTileLines(z, x, y, { signal }),
        cache,
        mapLimit,
        signal,
      }),
    signal,
  };
}

const fc = (features) => ({ type: 'FeatureCollection', features });

function showItems() {
  const { candidates: items, selected } = state.get();
  const selectedId = selected?.id ?? null;
  map.getSource('candidates')?.setData(candidatesToGeoJSON(items, selectedId));
  const r = selected?.route;
  map.getSource('route')?.setData(fc(r ? [{ type: 'Feature', properties: {}, geometry: r.geometry }] : []));
  map.getSource('route-fresh')?.setData(
    fc(r?.freshLines?.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: r.freshLines } }] : []),
  );
  const ws = (selected?.stops ?? []).filter((st) => st.kind === 'waypoint');
  map.getSource('waypoints')?.setData(
    fc(ws.map((w) => ({ type: 'Feature', properties: { name: w.name }, geometry: { type: 'Point', coordinates: w.coord } }))),
  );
  renderList(listEl, items, { selectedId, onSelect: (id) => select(id, { fly: true }) });
  renderDetail(detailEl, items.find((c) => c.id === selectedId), selected, detailActions);
}

// --- 経路の詳細（M5） ---
const detailEl = document.getElementById('detail');
let detailCtl;

/** 選んだ候補の状態を書き換える（別の候補に替わっていたら書かない） */
function patchSelected(id, patch) {
  const cur = state.get().selected;
  if (cur?.id === id) state.set({ selected: { ...cur, ...patch } });
}

/** 経由地の並びで経路を計算しなおす */
async function recompute(stops) {
  detailCtl?.abort();
  const ctl = new AbortController();
  detailCtl = ctl;
  const { id } = state.get().selected;
  patchSelected(id, { stops, busy: '経路を計算しています…', message: '' });
  try {
    const r = await evaluateRoute(stops.map((st) => st.coord), state.get(), routeDeps(ctl.signal));
    if (!ctl.signal.aborted) patchSelected(id, { route: r, busy: '' });
  } catch (err) {
    if (ctl.signal.aborted) return;
    console.error(err);
    patchSelected(id, { route: null, busy: '', message: '経路を出せませんでした' });
  }
}

const STOP_MESSAGES = {
  max: '経由地を上限（3 か所）まで足しました',
  calls: '経路の計算の回数の上限（30 回）に達したので止めました',
  'no-gain': '未走行の区間を増やせる経由地が、これ以上見つかりませんでした',
  'no-overlap': '行きと帰りで重なる区間が無いので、提案する経由地がありません',
};

async function suggest() {
  const sel = state.get().selected;
  if (!sel?.route) return;
  detailCtl?.abort();
  const ctl = new AbortController();
  detailCtl = ctl;
  const s = state.get();
  const kinds = new Set(s.kinds?.length ? s.kinds : KINDS);
  const pool = (await candidatesPromise).filter((c) => kinds.has(c.kind));
  const byKey = new Map(
    [...sel.stops, ...pool.map((c) => ({ ...c, kind: 'waypoint' }))].map((st) => [st.coord.join(','), st]),
  );
  // 出発地・目的地は、同じ座標の候補で上書きされないよう、後から入れ直す
  for (const st of sel.stops) byKey.set(st.coord.join(','), st);
  patchSelected(sel.id, { busy: '経由地を探しています…', message: '' });
  try {
    const deps = routeDeps(ctl.signal);
    const result = await suggestWaypoints(
      {
        points: sel.stops.map((st) => st.coord),
        route: sel.route,
        waypoints: sel.stops.filter((st) => st.kind === 'waypoint'),
      },
      pool,
      (points) => evaluateRoute(points, s, deps),
      {
        exclude: sel.stops.map((st) => st.id),
        signal: ctl.signal,
        onProgress: (calls) => patchSelected(sel.id, { busy: `経由地を探しています…（経路の計算 ${calls} 回）` }),
      },
    );
    if (ctl.signal.aborted) return;
    // 始点・終点は元のまま（往復では同じ座標なので、位置で決める）。間の点は座標から引き当てる
    const last = result.points.length - 1;
    const stops = result.points.map((coord, k) => {
      if (k === 0) return sel.stops[0];
      if (k === last) return sel.stops[sel.stops.length - 1];
      const st = byKey.get(coord.join(','));
      return { id: st.id, name: st.name, coord: st.coord, kind: st.kind };
    });
    const added = result.waypoints.length - sel.stops.filter((st) => st.kind === 'waypoint').length;
    patchSelected(sel.id, {
      stops,
      route: result.route,
      busy: '',
      message: `${added ? `経由地を ${added} か所足しました。` : ''}${STOP_MESSAGES[result.stop]}`,
    });
  } catch (err) {
    if (ctl.signal.aborted) return;
    console.error(err);
    patchSelected(sel.id, { busy: '', message: '経由地を提案できませんでした' });
  }
}

const detailActions = {
  onMove(i, dir) {
    recompute(moveStop(state.get().selected.stops, i, dir));
  },
  onRemove(i) {
    recompute(state.get().selected.stops.filter((_, k) => k !== i));
  },
  onSuggest: suggest,
  onClose() {
    detailCtl?.abort();
    state.set({ selected: null });
  },
};

function select(id, { fly }) {
  const s = state.get();
  const item = s.candidates.find((c) => c.id === id);
  if (!item) return;
  detailCtl?.abort();
  const origin = { id: 'origin', name: '出発地', coord: s.origin, kind: 'origin' };
  const dest = { id: item.id, name: item.name, coord: item.coord, kind: 'dest' };
  const stops = s.roundTrip ? [origin, dest, { ...origin, id: 'origin-end' }] : [origin, dest];
  state.set({ selected: { id: item.id, stops, route: item.route ?? null, busy: '', message: '' } });
  if (!item.route) recompute(stops);
  if (fly) map.easeTo({ center: item.coord, zoom: Math.max(map.getZoom(), 10) });
}

let controller;
let timer = 0;
async function search() {
  controller?.abort();
  detailCtl?.abort();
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
    if (!result.inBudget) {
      searchStatus.textContent = '予算の内に候補がありません。予算を増やすか、種類を広げてください';
      return;
    }
    const scoredText = `予算の内の ${result.inBudget} 件のうち、上位 ${result.scored} 件を採点しました`;
    searchStatus.textContent = `${scoredText}。経路を計算しています…`;
    // 上位 K 件の経路を計算し、経路の未走行の割合で付け直す（詳細設計 3.1 の M4）
    const routed = await routeCandidates(result.items, s, {
      ...routeDeps(ctl.signal),
      onUpdate(items, done, total) {
        if (ctl.signal.aborted) return;
        state.set({ candidates: items });
        searchStatus.textContent = `${scoredText}。経路を計算中 ${done} / ${total}`;
      },
    });
    if (ctl.signal.aborted) return;
    const failed = routed.failed ? `（経路を出せない ${routed.failed} 件）` : '';
    searchStatus.textContent = `${scoredText}。上位 ${routed.routed + routed.failed} 件の経路を計算しました${failed}`;
  } catch (err) {
    if (ctl.signal.aborted) return;
    console.error(err);
    const listed = state.get().candidates.length > 0;
    searchStatus.textContent = listed
      ? '経路の周りの走行実績を読めませんでした（一覧は直線での見積もり）'
      : '候補を探せませんでした（走行実績のタイルを読めない）';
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
if (import.meta.env.DEV) Object.assign(window, { routeplanning: { state, map, coverage, setOrigin, router } });
