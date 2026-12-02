// 地図の style（純粋なデータ。ブラウザの API に依存しないので node --test で試験できる）

/** MyKMLsMap の公開タイル（詳細設計 4.3） */
export const TRACK_TILES = 'https://yzkn.github.io/MyKMLsMap/tiles/{z}/{x}/{y}.pbf';

/** 背景: 地理院タイルの淡色地図 */
export const PALE_TILES = 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png';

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
    },
    layers: [
      { id: 'pale', type: 'raster', source: 'pale' },
      {
        id: 'tracks',
        type: 'line',
        source: 'tracks',
        'source-layer': 'All',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': 'rgb(255, 0, 0)', 'line-width': 1 },
      },
    ],
  };
}
