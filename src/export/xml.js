// 書き出し（GPX・KML）で使う、XML の文字の符号化
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

/** XML の本文・属性に入れる文字を符号化する。XML 1.0 で使えない制御文字は捨てる */
export function esc(text) {
  return String(text)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

/** 座標の数字（小数 6 桁。約 0.1 m） */
export const fix = (v) => Number(v).toFixed(6);
