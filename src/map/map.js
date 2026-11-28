// MapLibre の地図と、走行実績の赤線の層（詳細設計 2 章・3.1 の M1）。
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Worker のファイルは、既定ではバンドルの隣（assets/maplibre-gl-worker.mjs）を探すが、
// Vite はそれを出力しない。?url で dist に写し、その URL を教える
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { buildStyle } from './style.js';

export { buildStyle };

/**
 * 地図を作る。初期の表示は日本の全体（出発地は保存しないので、毎回ここから始める）
 * @param {HTMLElement | string} container
 */
export function createMap(container) {
  maplibregl.setWorkerUrl(workerUrl);
  const map = new maplibregl.Map({
    container,
    style: buildStyle(),
    center: [137.5, 37.5],
    zoom: 5,
    minZoom: 4,
    maxZoom: 18,
    hash: false, // 出発地などを URL に入れない（詳細設計 8 章）
  });
  map.addControl(new maplibregl.NavigationControl(), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  return map;
}
