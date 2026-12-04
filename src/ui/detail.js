// 経路の詳細（基本設計 6 章・詳細設計 3.1 の M5）: 経由地の並べ替え・削除・提案、書き出し。
// 出発地の座標は画面に出さない（書き出したファイル・URL には入るので、注意を出す。基本設計 9 章）
import { gmapsDirUrl } from '../export/gmaps.js';
import { toGpx } from '../export/gpx.js';
import { toKml } from '../export/kml.js';
import { routeText } from './list.js';
import { h } from './panel.js';

/**
 * @typedef {{ id: string, name: string, coord: [number, number], kind: 'origin' | 'dest' | 'waypoint' }} Stop
 * @typedef {{ id: string, stops: Stop[], route: object | null, busy?: string, message?: string }} Selected
 */

/** 並べ替えられるのは、始点と終点の間の点だけ */
export function canMove(stops, i, dir) {
  const j = i + dir;
  return i > 0 && i < stops.length - 1 && j > 0 && j < stops.length - 1;
}

/** 経由地を i から dir（-1 / +1）へ動かした並び */
export function moveStop(stops, i, dir) {
  if (!canMove(stops, i, dir)) return stops;
  const out = [...stops];
  [out[i], out[i + dir]] = [out[i + dir], out[i]];
  return out;
}

/** 書き出すファイルの名前（日付と目的地。出発地は入れない） */
export function fileName(destName, ext, now = new Date()) {
  const d = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const safe = String(destName).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  return `route-${d}-${safe}.${ext}`;
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * @param {HTMLElement} root
 * @param {object | undefined} item 選んだ候補（一覧の 1 件）
 * @param {Selected | null} selected
 * @param {{ onMove: (i: number, dir: number) => void, onRemove: (i: number) => void, onSuggest: () => void, onClose: () => void }} actions
 */
export function renderDetail(root, item, selected, { onMove, onRemove, onSuggest, onClose }) {
  if (!item || !selected) {
    root.replaceChildren();
    root.hidden = true;
    return;
  }
  root.hidden = false;
  const { stops, route, busy, message } = selected;
  const rows = stops.map((s, i) =>
    h(
      'li',
      { class: `stop stop-${s.kind}` },
      h('span', { class: 'stop-name' }, s.name),
      s.kind === 'origin'
        ? ''
        : h(
          'span',
          { class: 'stop-actions' },
          h('button', { type: 'button', 'aria-label': `${s.name} を前へ`, disabled: !!busy || !canMove(stops, i, -1), onclick: () => onMove(i, -1) }, '↑'),
          h('button', { type: 'button', 'aria-label': `${s.name} を後ろへ`, disabled: !!busy || !canMove(stops, i, 1), onclick: () => onMove(i, 1) }, '↓'),
          s.kind === 'waypoint'
            ? h('button', { type: 'button', 'aria-label': `${s.name} を消す`, disabled: !!busy, onclick: () => onRemove(i) }, '×')
            : '',
        ),
    ),
  );

  const exportBox = h('div', { class: 'export' });
  if (route) {
    const stopsOut = stops.map((s) => ({ name: s.name, coord: s.coord }));
    const plan = { name: `${item.name} への経路`, stops: stopsOut, line: route.geometry.coordinates };
    const g = gmapsDirUrl(stopsOut.map((s) => s.coord));
    exportBox.append(
      g.url
        ? h('a', { class: 'button', href: g.url, target: '_blank', rel: 'noopener noreferrer' }, 'Google マップで開く')
        : '',
      h('button', { type: 'button', onclick: () => download(fileName(item.name, 'gpx'), toGpx(plan), 'application/gpx+xml') }, 'GPX'),
      h('button', { type: 'button', onclick: () => download(fileName(item.name, 'kml'), toKml(plan), 'application/vnd.google-earth.kml+xml') }, 'KML'),
      ...g.warnings.map((w) => h('p', { class: 'warn' }, w)),
      h('p', { class: 'note' }, '書き出した URL・ファイルには出発地の位置が入ります。共有するときは気をつけてください'),
    );
  }

  const summary = route
    ? routeText(route)
    : busy
      ? ''
      : '経路を出せませんでした';
  root.replaceChildren(
    h(
      'div',
      { class: 'detail-head' },
      h('h2', {}, `${item.name} への経路`),
      h('button', { type: 'button', class: 'close', 'aria-label': '経路の詳細を閉じる', onclick: () => onClose() }, '×'),
    ),
    h('p', { class: 'meta' }, summary),
    h('ol', { class: 'stops' }, ...rows),
    h(
      'button',
      { type: 'button', disabled: !!busy || !route || stops.filter((s) => s.kind === 'waypoint').length >= 3, onclick: () => onSuggest() },
      '経由地を提案',
    ),
    busy || message ? h('p', { class: 'detail-status', role: 'status' }, busy || message) : '',
    exportBox,
  );
}
