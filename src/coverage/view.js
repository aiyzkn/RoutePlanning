// 表示範囲の公開タイル（z12）を読み、走行済みの格子を塗る（詳細設計 3.1 の M2）。
// 地図が止まるたびに読み直す。前の読み込みは取り消す。
import { COARSE_SOURCE_Z, coarseCellsToGeoJSON, loadCoarseCoverage } from './coverage.js';
import { fetchTileLines, mapLimit, tilesInBounds } from '../tracks/tile-source.js';

/** この z（地図のズーム）より引いているときは読まない（タイルの数が増えすぎるため。推測の既定値） */
export const MIN_VIEW_ZOOM = 9;

/** 1 回に読むタイルの上限（推測の既定値。z9 の画面で数百枚） */
export const MAX_TILES = 600;

/**
 * 表示範囲から、読む z12 のタイルを決める。読まないときは理由を返す
 * @param {{ west: number, south: number, east: number, north: number }} bounds
 * @param {number} zoom
 * @returns {{ tiles: [number, number, number][] } | { skip: string }}
 */
export function planViewTiles(bounds, zoom) {
  if (zoom < MIN_VIEW_ZOOM) return { skip: 'zoom' };
  const tiles = tilesInBounds(bounds, COARSE_SOURCE_Z);
  if (tiles.length > MAX_TILES) return { skip: 'too-many' };
  return { tiles };
}

/**
 * 地図に、走行済みの格子の読み込みを結びつける
 * @param {import('maplibre-gl').Map} map
 * @param {{ cache?: { get: Function, put: Function }, onStatus?: (s: { state: string, done?: number, total?: number }) => void }} [opts]
 */
export function attachCoverage(map, { cache, onStatus = () => {} } = {}) {
  const shown = new Set();
  let controller;
  let frame = 0;

  const paint = () => {
    frame = 0;
    map.getSource('coverage')?.setData(coarseCellsToGeoJSON(shown));
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  const reload = async () => {
    controller?.abort();
    const b = map.getBounds();
    const plan = planViewTiles(
      { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
      map.getZoom(),
    );
    if ('skip' in plan) {
      onStatus({ state: plan.skip });
      return;
    }
    const ctl = new AbortController();
    controller = ctl;
    const total = plan.tiles.length;
    let n = 0;
    onStatus({ state: 'loading', done: 0, total });
    try {
      await loadCoarseCoverage(plan.tiles, {
        getLines: (z, x, y) => fetchTileLines(z, x, y, { signal: ctl.signal }),
        cache,
        mapLimit,
        signal: ctl.signal,
        onTile(coarse) {
          for (const c of coarse) shown.add(c);
          n += 1;
          onStatus({ state: 'loading', done: n, total });
          schedule();
        },
      });
      if (!ctl.signal.aborted) onStatus({ state: 'done', done: n, total });
    } catch (err) {
      if (ctl.signal.aborted) return;
      console.error(err);
      onStatus({ state: 'error' });
    }
  };

  map.on('moveend', reload);
  if (map.loaded()) reload();
  else map.once('load', reload);
  return { reload };
}
