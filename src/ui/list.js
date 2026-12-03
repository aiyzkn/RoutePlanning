// 候補の一覧（基本設計 6 章・詳細設計 3.1 の M3）。点数の高い順。
import { KIND_LABELS } from '../scoring/score.js';
import { h } from './panel.js';

const km = (m) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const pct = (v) => `${Math.round(v * 100)} %`;
const hm = (sec) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 時間 ${m % 60} 分`;
};

/** 経路の距離・時間・未走行の割合（M4） */
export function routeText(r) {
  const over = r.inBudget ? '' : '・予算超え';
  return `経路 ${km(r.distanceM)}・${hm(r.durationS)}・経路の未走行 ${pct(r.ratio)}${over}`;
}

/** 候補の数値の行。経路を出せたら経路の値、出せなかったら理由、まだなら直線での見積もり（M4） */
export function metaText(c) {
  if (c.route) return `${routeText(c.route)}・点数 ${c.score.toFixed(2)}`;
  const est = `直線 ${km(c.straightM)}・推定 ${km(c.tripM)}・未走行の格子 ${pct(c.N)}・点数 ${c.score.toFixed(2)}`;
  return c.routeError ? `経路を出せない（${est}）` : est;
}

/**
 * @param {HTMLElement} root
 * @param {{ id: string, name: string, kind: string, straightM: number, tripM: number, N: number, score: number, route?: object, routeError?: string }[]} items
 * @param {{ selectedId?: string | null, onSelect: (id: string) => void }} opts
 */
export function renderList(root, items, { selectedId = null, onSelect }) {
  if (items.length === 0) {
    root.replaceChildren();
    return;
  }
  const rows = items.map((c, i) =>
    h(
      'li',
      {},
      h(
        'button',
        {
          type: 'button',
          class: 'candidate',
          'aria-current': c.id === selectedId ? 'true' : false,
          onclick: () => onSelect(c.id),
        },
        h('span', { class: 'rank' }, String(i + 1)),
        h('span', { class: 'name' }, c.name, c.route?.fresh ? h('span', { class: 'badge' }, '新規開拓') : ''),
        h('span', { class: 'kind' }, KIND_LABELS[c.kind] ?? c.kind),
        h('span', { class: 'meta' }, metaText(c)),
      ),
    ),
  );
  root.replaceChildren(h('h2', {}, `候補（${items.length} 件）`), h('ol', { class: 'candidates' }, ...rows));
}
