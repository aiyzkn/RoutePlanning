// Google マップの経路の URL（Maps URLs。2026-12-03 に公式の文書 https://developers.google.com/maps/documentation/urls/get-started で確かめた）
// - 形: https://www.google.com/maps/dir/?api=1&origin=…&destination=…&waypoints=…|…&travelmode=driving
// - 座標は「緯度,経度」。カンマは %2C、経由地の区切りの | は %7C に符号化する
// - 経由地は、スマートフォンのブラウザで 3 つまで、それ以外で 9 つまで。URL は 2,048 文字まで

export const GMAPS_DIR = 'https://www.google.com/maps/dir/';
export const MAX_WAYPOINTS = 9;
export const MAX_WAYPOINTS_MOBILE = 3;
export const MAX_URL_LENGTH = 2048;

const latLng = ([lon, lat]) => encodeURIComponent(`${lat.toFixed(6)},${lon.toFixed(6)}`);

/**
 * 点の並び（始点・経由地・終点。[経度, 緯度]）から、Google マップの経路の URL を作る
 * @param {[number, number][]} points
 * @returns {{ url: string, warnings: string[] }} 経由地が多すぎるときは url を空にする
 */
export function gmapsDirUrl(points) {
  if (points.length < 2) throw new RangeError('points は 2 つ以上');
  const mid = points.slice(1, -1);
  const warnings = [];
  if (mid.length > MAX_WAYPOINTS) {
    return { url: '', warnings: [`経由地が ${mid.length} か所あり、Google マップの上限（${MAX_WAYPOINTS}）を超えます`] };
  }
  if (mid.length > MAX_WAYPOINTS_MOBILE) {
    warnings.push(`経由地が ${mid.length} か所あります。スマートフォンのブラウザで開くと、${MAX_WAYPOINTS_MOBILE} か所までしか入りません`);
  }
  let url = `${GMAPS_DIR}?api=1&origin=${latLng(points[0])}&destination=${latLng(points[points.length - 1])}`;
  if (mid.length) url += `&waypoints=${mid.map(latLng).join('%7C')}`;
  url += '&travelmode=driving';
  if (url.length > MAX_URL_LENGTH) return { url: '', warnings: ['URL が長すぎます（2,048 文字まで）'] };
  return { url, warnings };
}
