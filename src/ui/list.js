// 候補の一覧（基本設計 6 章・詳細設計 3.1 の M3）。点数の高い順。
import { KIND_LABELS } from '../scoring/score.js';
import { h } from './panel.js';

const km = (m) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const pct = (v) => `${Math.round(v * 100)} %`;

/**
 * @param {HTMLElement} root
 * @param {{ id: string, name: string, kind: string, straightM: number, tripM: number, N: number, score: number }[]} items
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
        h('span', { class: 'name' }, c.name),
        h('span', { class: 'kind' }, KIND_LABELS[c.kind] ?? c.kind),
        h(
          'span',
          { class: 'meta' },
          `直線 ${km(c.straightM)}・推定 ${km(c.tripM)}・未走行の格子 ${pct(c.N)}・点数 ${c.score.toFixed(2)}`,
        ),
      ),
    ),
  );
  root.replaceChildren(h('h2', {}, `候補（${items.length} 件）`), h('ol', { class: 'candidates' }, ...rows));
}
