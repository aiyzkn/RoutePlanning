import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildStyle, TRACK_TILES, PALE_TILES } from '../src/map/style.js';

test('実績の線は MyKMLsMap と同じ見た目（赤・幅 1・ソースレイヤー All）', () => {
  const style = buildStyle();
  const layer = style.layers.find((l) => l.id === 'tracks');
  assert.equal(layer.type, 'line');
  assert.equal(layer['source-layer'], 'All');
  assert.equal(layer.paint['line-color'], 'rgb(255, 0, 0)');
  assert.equal(layer.paint['line-width'], 1);
  assert.deepEqual(style.sources.tracks.tiles, [TRACK_TILES]);
  assert.equal(style.sources.tracks.maxzoom, 18);
});

test('実績の線は背景の上に描く', () => {
  const ids = buildStyle().layers.map((l) => l.id);
  assert.ok(ids.indexOf('pale') < ids.indexOf('tracks'));
});

test('地図が読む先は、_headers の CSP（connect-src）で許している', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const csp = headers.split('\n').find((l) => l.includes('Content-Security-Policy'));
  const connect = csp.split(';').find((d) => d.trim().startsWith('connect-src'));
  for (const url of [TRACK_TILES, PALE_TILES]) {
    assert.ok(connect.includes(new URL(url.replace(/[{}]/g, '')).origin), url);
  }
});

test('走行済みの格子は、背景の上・実績の線の下に塗る', () => {
  const ids = buildStyle().layers.map((l) => l.id);
  assert.ok(ids.indexOf('pale') < ids.indexOf('coverage'));
  assert.ok(ids.indexOf('coverage') < ids.indexOf('tracks'));
  assert.equal(buildStyle().sources.coverage.type, 'geojson');
});

test('候補地と出発地は、実績の線の上に描く', () => {
  const style = buildStyle();
  const ids = style.layers.map((l) => l.id);
  assert.ok(ids.indexOf('tracks') < ids.indexOf('candidates'));
  assert.ok(ids.indexOf('candidates') < ids.indexOf('origin'));
  assert.equal(style.sources.candidates.type, 'geojson');
  assert.equal(style.sources.origin.type, 'geojson');
  assert.notEqual(style.sources.candidates.data, style.sources.origin.data);
});
