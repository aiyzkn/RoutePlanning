// KML 2.2 の書き出し。名前の付いた点（出発地・経由地・目的地）と、経路の線を入れる
import { esc, fix } from './xml.js';

/**
 * @param {Parameters<typeof import('./gpx.js').toGpx>[0]} plan
 * @returns {string}
 */
export function toKml({ name, stops, line = [] }) {
  const coord = ([lon, lat]) => `${fix(lon)},${fix(lat)}`;
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    `<Document><name>${esc(name)}</name>`,
    ...stops.map((s) => `<Placemark><name>${esc(s.name)}</name><Point><coordinates>${coord(s.coord)}</coordinates></Point></Placemark>`),
  ];
  if (line.length >= 2) {
    out.push(`<Placemark><name>${esc(name)}</name><LineString><tessellate>1</tessellate><coordinates>${line.map(coord).join(' ')}</coordinates></LineString></Placemark>`);
  }
  out.push('</Document>', '</kml>', '');
  return out.join('\n');
}
