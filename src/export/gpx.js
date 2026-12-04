// GPX 1.1 の書き出し（https://www.topografix.com/GPX/1/1/）。
// 名前の付いた点（出発地・経由地・目的地）を wpt と rte に、経路の線を trk に入れる
import { esc, fix } from './xml.js';

/**
 * @param {{
 *   name: string,
 *   stops: { name: string, coord: [number, number] }[],
 *   line?: [number, number][],
 * }} plan
 * @returns {string}
 */
export function toGpx({ name, stops, line = [] }) {
  const pt = (tag, [lon, lat], inner = '') => `<${tag} lat="${fix(lat)}" lon="${fix(lon)}">${inner}</${tag}>`;
  const named = (s) => `<name>${esc(s.name)}</name>`;
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="RoutePlanning" xmlns="http://www.topografix.com/GPX/1/1">',
    `<metadata><name>${esc(name)}</name></metadata>`,
    ...stops.map((s) => pt('wpt', s.coord, named(s))),
    `<rte><name>${esc(name)}</name>${stops.map((s) => pt('rtept', s.coord, named(s))).join('')}</rte>`,
  ];
  if (line.length >= 2) {
    out.push(`<trk><name>${esc(name)}</name><trkseg>${line.map((c) => pt('trkpt', c)).join('')}</trkseg></trk>`);
  }
  out.push('</gpx>', '');
  return out.join('\n');
}
