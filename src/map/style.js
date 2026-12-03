// 地図の style（純粋なデータ。ブラウザの API に依存しないので node --test で試験できる）

/** MyKMLsMap の公開タイル（詳細設計 4.3） */
export const TRACK_TILES = 'https://yzkn.github.io/MyKMLsMap/tiles/{z}/{x}/{y}.pbf';

/** 背景: 地理院タイルの淡色地図 */
export const PALE_TILES = 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png';

/** 走行済みの格子の色（実績の赤線と見分けられる青） */
export const COVERAGE_COLOR = 'rgb(0, 102, 204)';

/** 候補地の色（点数の高いものほど濃い。実績の赤・格子の青と見分けられる緑系） */
export const CANDIDATE_COLOR = 'rgb(0, 128, 64)';

/** 選んだ候補の経路の色（実績の赤・格子の青・候補の緑と見分けられる紫） */
export const ROUTE_COLOR = 'rgb(128, 0, 160)';

/** 出発地の色 */
export const ORIGIN_COLOR = 'rgb(20, 20, 20)';

const empty = () => ({ type: 'FeatureCollection', features: [] });

/**
 * 地図の style。実績の線は MyKMLsMap（gh-pages の js/mapbox.js）と同じ
 * 見た目（rgb(255, 0, 0)、幅 1、ソースの z 0〜18）にする
 */
export function buildStyle() {
  return {
    version: 8,
    sources: {
      pale: {
        type: 'raster',
        tiles: [PALE_TILES],
        tileSize: 256,
        minzoom: 5,
        maxzoom: 18,
        attribution:
          '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
      },
      tracks: {
        type: 'vector',
        tiles: [TRACK_TILES],
        minzoom: 0,
        maxzoom: 18,
      },
      // 走行済みの粗い格子（詳細設計 3.1 の M2）。データは画面の動きに合わせて入れ替える
      coverage: { type: 'geojson', data: empty() },
      // 採点した候補（M3）。properties: id・name・rank・score・selected
      candidates: { type: 'geojson', data: empty() },
      // 選んだ候補の経路（M4）
      route: { type: 'geojson', data: empty() },
      // 経路のうち未走行の区間（基本設計 6 章）と、足した経由地（M5）
      'route-fresh': { type: 'geojson', data: empty() },
      waypoints: { type: 'geojson', data: empty() },
      // 出発地（保存しない。画面の中だけ）
      origin: { type: 'geojson', data: empty() },
    },
    layers: [
      { id: 'pale', type: 'raster', source: 'pale' },
      {
        id: 'coverage',
        type: 'fill',
        source: 'coverage',
        paint: { 'fill-color': COVERAGE_COLOR, 'fill-opacity': 0.25, 'fill-outline-color': COVERAGE_COLOR },
      },
      {
        id: 'tracks',
        type: 'line',
        source: 'tracks',
        'source-layer': 'All',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': 'rgb(255, 0, 0)', 'line-width': 1 },
      },
      {
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ROUTE_COLOR, 'line-width': 4, 'line-opacity': 0.35 },
      },
      {
        id: 'route-fresh',
        type: 'line',
        source: 'route-fresh',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ROUTE_COLOR, 'line-width': 5, 'line-opacity': 0.95 },
      },
      {
        id: 'candidates',
        type: 'circle',
        source: 'candidates',
        paint: {
          'circle-radius': ['case', ['get', 'selected'], 9, 6],
          'circle-color': CANDIDATE_COLOR,
          'circle-opacity': ['interpolate', ['linear'], ['get', 'score'], 0, 0.35, 1, 1],
          'circle-stroke-color': '#fff',
          'circle-stroke-width': ['case', ['get', 'selected'], 3, 1],
        },
      },
      {
        id: 'waypoints',
        type: 'circle',
        source: 'waypoints',
        paint: {
          'circle-radius': 7,
          'circle-color': ROUTE_COLOR,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'origin',
        type: 'circle',
        source: 'origin',
        paint: {
          'circle-radius': 7,
          'circle-color': ORIGIN_COLOR,
          'circle-stroke-color': '#fff',
          'circle-stroke-width': 2,
        },
      },
    ],
  };
}
