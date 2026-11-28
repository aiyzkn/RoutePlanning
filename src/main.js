// 起動。状態とモジュールを結線する（詳細設計 2 章）。
import { createState } from './state.js';
import { createMap } from './map/map.js';
import './style.css';

const state = createState();
const map = createMap('map');

// 開発のときだけ、ブラウザのコンソールから触れるようにする
if (import.meta.env.DEV) Object.assign(window, { routeplanning: { state, map } });
