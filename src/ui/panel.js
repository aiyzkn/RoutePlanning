// 条件のパネル（基本設計 6 章・詳細設計 3.1 の M3）: 出発地・予算・往復 / 片道・種類と重み。
// 出発地は保存しない（毎回入れる）。座標は画面に出さない（画面の共有で漏れないように）。
import { DEFAULT_WEIGHTS, KIND_LABELS, KINDS } from '../scoring/score.js';

/** 要素を作る小さな関数（文字は textContent で入れる） */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, String(v));
  }
  for (const c of children) el.append(c);
  return el;
}

/**
 * @param {HTMLElement} root
 * @param {ReturnType<typeof import('../state.js').createState>} state
 * @param {{ onPick: (on: boolean) => void, onLocate: () => void }} actions
 * @returns {{ setPicking: (on: boolean) => void, setOriginText: (text: string) => void }}
 */
export function renderPanel(root, state, { onPick, onLocate }) {
  const s = state.get();
  let picking = false;

  const originText = h('span', { class: 'origin-text' }, '未設定');
  const pickBtn = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => setPicking(!picking) }, '地図で指す');
  const locateBtn = h('button', { type: 'button', onclick: () => onLocate() }, '現在地');

  const kindSel = h(
    'select',
    { 'aria-label': '予算の種類', onchange: () => updateBudget() },
    h('option', { value: 'distance' }, '距離（km）'),
    h('option', { value: 'time' }, '時間（時間）'),
  );
  kindSel.value = s.budget.kind;
  const valueIn = h('input', {
    type: 'number', min: '0.5', step: '0.5', value: s.budget.value, 'aria-label': '予算', inputmode: 'decimal', onchange: () => updateBudget(),
  });
  function updateBudget() {
    const value = Number(valueIn.value);
    if (!(value > 0)) return;
    state.set({ budget: { kind: kindSel.value, value } });
  }

  const roundIn = h('input', { type: 'checkbox', checked: s.roundTrip, onchange: () => state.set({ roundTrip: roundIn.checked }) });

  const selected = new Set(s.kinds.length ? s.kinds : KINDS);
  const kindRows = KINDS.map((k) => {
    const check = h('input', {
      type: 'checkbox',
      checked: selected.has(k),
      onchange: () => {
        if (check.checked) selected.add(k);
        else selected.delete(k);
        // すべて選んだときは空（= すべて）で保存する
        state.set({ kinds: selected.size === KINDS.length ? [] : KINDS.filter((x) => selected.has(x)) });
      },
    });
    const weight = h('input', {
      type: 'number', min: '0', max: '1', step: '0.1', value: s.weights[k] ?? DEFAULT_WEIGHTS[k], 'aria-label': `${KIND_LABELS[k]}の重み`, inputmode: 'decimal',
      onchange: () => {
        const v = Number(weight.value);
        if (!(v >= 0 && v <= 1)) return;
        state.set({ weights: { ...state.get().weights, [k]: v } });
      },
    });
    return h('li', {}, h('label', {}, check, ` ${KIND_LABELS[k]}`), weight);
  });

  root.replaceChildren(
    h('h2', {}, '条件'),
    h('div', { class: 'row' }, h('span', { class: 'label' }, '出発地'), originText),
    h('div', { class: 'row buttons' }, pickBtn, locateBtn),
    h('div', { class: 'row' }, h('span', { class: 'label' }, '予算'), kindSel, valueIn),
    h('div', { class: 'row' }, h('label', {}, roundIn, ' 往復（切ると片道）')),
    h('details', {}, h('summary', {}, '候補の種類と重み'), h('ul', { class: 'kinds' }, ...kindRows)),
  );

  function setPicking(on) {
    picking = on;
    pickBtn.setAttribute('aria-pressed', String(on));
    pickBtn.textContent = on ? '地図をクリック…' : '地図で指す';
    onPick(on);
  }
  return {
    setPicking,
    setOriginText(text) {
      originText.textContent = text;
    },
  };
}

export { h };
