// IndexedDB の薄い包み（詳細設計 5 章）。
// 走行実績の座標そのものは保存しない（格子の番号だけ）。出発地は保存しない。

export const DB_NAME = 'routeplanning';
export const DB_VERSION = 1;
export const STORES = { coverageTiles: 'coverageTiles', places: 'places' };

/** IDBRequest を Promise にする */
function done(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * データベースを開く（無ければ作る）
 * @param {IDBFactory} [factory]
 * @returns {Promise<IDBDatabase>}
 */
export function openDb(factory = globalThis.indexedDB) {
  const req = factory.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains(STORES.coverageTiles)) db.createObjectStore(STORES.coverageTiles);
    if (!db.objectStoreNames.contains(STORES.places)) db.createObjectStore(STORES.places, { keyPath: 'properties.id' });
  };
  return done(req);
}

/**
 * 1 つのストアを、get・put だけの入れ物として使う（coverage.js の cache に渡す）
 * @param {Promise<IDBDatabase>} dbPromise
 * @param {string} store
 */
export function keyValueStore(dbPromise, store) {
  return {
    async get(key) {
      const db = await dbPromise;
      return done(db.transaction(store).objectStore(store).get(key));
    },
    async put(key, value) {
      const db = await dbPromise;
      await done(db.transaction(store, 'readwrite').objectStore(store).put(value, key));
    },
  };
}

/**
 * 保存したデータを消す（設定画面の「保存したデータを消す」。詳細設計 5 章）
 * @param {IDBDatabase} [db] 開いていれば先に閉じる（閉じないと削除が止まる）
 * @param {IDBFactory} [factory]
 */
export function deleteAll(db, factory = globalThis.indexedDB) {
  db?.close();
  return done(factory.deleteDatabase(DB_NAME));
}
