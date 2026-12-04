// 候補地（静的な GeoJSON）の読み込み（詳細設計 4.1）。
// parseCandidates はブラウザの API に依存しない（node --test で試験する）。
import { KINDS } from '../scoring/score.js';

/**
 * 読む候補地のファイル（public/data/ の下）。
 * M3 は架空のサンプルだけ。国土数値情報 P35（道の駅）は利用条件を確かめてから足す（詳細設計 4.2）
 */
export const CANDIDATE_FILES = ['data/sample.geojson'];

/** 出典（properties.source）ごとの表示（詳細設計 4.1） */
export const SOURCE_LABELS = {
  sample: '候補地: 架空のサンプル（実在の場所ではありません）',
};

const KIND_SET = new Set(KINDS);

/**
 * GeoJSON の FeatureCollection を、候補の配列にする。形の合わない Feature は飛ばして数える
 * @param {any} geojson
 * @returns {{ candidates: { id: string, kind: string, name: string, source: string, coord: [number, number] }[], skipped: number }}
 */
export function parseCandidates(geojson) {
  const candidates = [];
  let skipped = 0;
  const features = geojson?.type === 'FeatureCollection' && Array.isArray(geojson.features) ? geojson.features : [];
  for (const f of features) {
    const g = f?.geometry;
    const p = f?.properties ?? {};
    const [lon, lat] = Array.isArray(g?.coordinates) ? g.coordinates : [];
    const ok =
      g?.type === 'Point' &&
      Number.isFinite(lon) &&
      Number.isFinite(lat) &&
      Math.abs(lon) <= 180 &&
      Math.abs(lat) <= 90 &&
      typeof p.id === 'string' &&
      p.id !== '' &&
      KIND_SET.has(p.kind);
    if (!ok) {
      skipped += 1;
      continue;
    }
    candidates.push({
      id: p.id,
      kind: p.kind,
      name: typeof p.name === 'string' && p.name ? p.name : p.id,
      source: typeof p.source === 'string' ? p.source : '',
      coord: [lon, lat],
    });
  }
  return { candidates, skipped };
}

/**
 * 候補地のファイルをすべて読み、1 つの配列にする（id が重なったら先のものを残す）
 * @param {{ fetch?: typeof fetch, base?: string, files?: string[] }} [opts]
 */
export async function loadCandidates({ fetch: f = globalThis.fetch, base = '/', files = CANDIDATE_FILES } = {}) {
  const seen = new Set();
  const all = [];
  let skipped = 0;
  for (const file of files) {
    const res = await f(`${base}${file}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    const parsed = parseCandidates(await res.json());
    skipped += parsed.skipped;
    for (const c of parsed.candidates) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      all.push(c);
    }
  }
  return { candidates: all, skipped };
}
