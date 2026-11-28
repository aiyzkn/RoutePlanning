# RoutePlanning 詳細設計書

[基本設計](design.md)を、実装できる粒度まで詳しくする。**デプロイ先は Cloudflare Pages** とする（2026-11-28 利用者の指示）。

- 状態: 初版（設計のみ。実装は未着手）
- 前提: 基本設計の 1〜10 章（目的・データ・提案の方法・画面・個人情報の扱い）はそのまま使う。この文書で変えるのは、配置先（GitHub Pages → Cloudflare Pages）と、それに伴う構成だけ
- 書き方: 確かめた事実には出典を付ける。既定値・見込みのうち確かめていないものには「推測」と書く

## 1. 配置先: Cloudflare Pages

### 1.1 使う機能と、確かめた制約（2026-11-28 に公式の文書で確かめた）

| 項目 | 内容 | 出典 |
|---|---|---|
| ファイル数 | 無料のプランで 1 サイト 20,000 ファイルまで | [Limits](https://developers.cloudflare.com/pages/platform/limits/) |
| ファイルの大きさ | 1 ファイル 25 MiB まで | 同上 |
| ビルド | 無料のプランで同時に 1 本、月 500 回まで。20 分で打ち切り | 同上 |
| プレビュー | ブランチ・PR ごとにプレビューのデプロイができる。保持は 30 日（直近 100 件と本番の現行は残る） | 同上 |
| 静的なファイルの配信 | Functions を通らない要求は、どのプランでも無料・無制限 | [Functions の料金](https://developers.cloudflare.com/pages/functions/pricing/) |
| Functions | Workers の要求として数える。無料のプランは 1 日 100,000 要求（UTC の 0 時に戻る） | 同上 |
| 応答のヘッダー | ビルドの出力先に `_headers` を置く。規則は 100 件まで、1 行 2,000 文字まで。**Functions の応答には効かない** | [Headers](https://developers.cloudflare.com/pages/configuration/headers/) |
| ビルドのコマンド | 枠組みを使わずビルドが要らなければ空でよい。出力先（例 `dist`）を指定する | [Build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/) |
| 秘密の値 | ダッシュボードの Settings > Variables and Secrets で登録し、Functions の `context.env` で読む。手元では `.dev.vars`（git に入れない） | [Bindings](https://developers.cloudflare.com/pages/functions/bindings/#environment-variables) |

### 1.2 基本設計からの変更点

| 基本設計 | この文書 | 理由 |
|---|---|---|
| GitHub Pages の静的ページ。サーバーを持たない | Cloudflare Pages の静的ページ ＋ **必要なときだけ** Pages Functions（経路 API の中継） | 基本設計 7 章の「API キーを静的ページに置けない」を、Functions の Secrets で解ける。静的な配信は無料・無制限のまま |
| ビルドは当面無し（素の ES Modules） | Vite でビルドし、`dist/` を配置する（2 章） | 依存（MapLibre GL JS・ベクタータイルの読み取り）を npm で固定し、CDN に頼らない。月 500 回のビルドで足りる（推測: 1 日 数回の push） |

MyKMLsMap の公開タイルは `Access-Control-Allow-Origin: *` で返る（基本設計 2 章で確かめた）ので、配置先が変わっても、ブラウザから直接読める。

### 1.3 デプロイの流れ

1. 利用者が Cloudflare のダッシュボードで Pages のプロジェクトを作り、GitHub の `aiyzkn/RoutePlanning` を連携する（**利用者の操作。実装のタスクでは承認を得てから案内する**）
2. 設定: 本番のブランチ `main`、ビルドのコマンド `npm run build`、出力先 `dist`、Node の版は `.node-version`（または環境変数 `NODE_VERSION`）で指定する
3. PR ごとにプレビューのデプロイができるので、PR の確認はプレビューの URL で行う
4. 経路 API にキーが要るものを使うときだけ、Secrets に `ROUTING_API_KEY` を登録する（7 章）

## 2. リポジトリの構成

```
/
├─ index.html              … 1 画面のアプリ（Vite の入口）
├─ src/
│  ├─ main.js              … 起動、状態とモジュールの結線
│  ├─ state.js             … 画面の状態（3.2）
│  ├─ map/map.js           … MapLibre の地図、実績・格子・経路の層
│  ├─ tracks/tile-source.js… 公開タイル（PBF）の取得と線の取り出し（方式 A）
│  ├─ tracks/kml-source.js … 手元の KML の読み込み（方式 B。M6）
│  ├─ coverage/grid.js     … 格子の番号の計算（純粋な関数）
│  ├─ coverage/coverage.js … 走行済みの格子・細かい格子の集合を作る
│  ├─ candidates/load.js   … 候補地（静的な GeoJSON）の読み込み
│  ├─ scoring/score.js     … 候補の採点（純粋な関数）
│  ├─ novelty/route.js     … 経路の未走行の割合（純粋な関数）
│  ├─ waypoints/greedy.js  … 経由地の提案（純粋な関数）
│  ├─ routing/index.js     … 経路 API の差し替え口（7 章）
│  ├─ routing/osrm.js      … OSRM 形式の呼び出し
│  ├─ export/              … gmaps.js・gpx.js・kml.js（書き出し）
│  ├─ storage/idb.js       … IndexedDB の薄い包み（5 章）
│  └─ ui/                  … 条件のパネル・候補の一覧・経路の詳細
├─ public/
│  ├─ _headers             … セキュリティのヘッダー（8 章）
│  └─ data/                … 候補地の GeoJSON（4 章。出典の確認のあとで置く）
├─ functions/api/route.js  … 経路 API の中継（必要になったときだけ。7.3）
├─ scripts/                … 候補地のデータを作る手元のスクリプト（4.2）
├─ test/                   … `node --test` の試験と、架空のデータ
└─ docs/                   … design.md・detailed-design.md
```

- `public/` の中身は、Vite がそのまま `dist/` に写す。`_headers` も `dist/` の直下に入る
- 純粋な関数（`grid`・`score`・`novelty`・`waypoints`・`export`）は、ブラウザの API に依存させない。Node の組み込みの試験（`node --test`）で試験する（9 章）

## 3. 画面の処理

### 3.1 流れ

```
起動
 → 地図を出す（背景・実績の赤線）                          … M1
 → 表示範囲の公開タイル（z12）を読み、走行済みの格子を塗る   … M2
条件を入れる（出発地・予算・往復/片道・種類・重み）
 → 候補を直線距離で絞り、採点して一覧に出す                 … M3
 → 上位 K 件（既定 20）の経路を計算し、未走行の割合で付け直す … M4
候補を選ぶ
 → 経由地を足す（貪欲法）・並べ替え・書き出し               … M5
```

### 3.2 状態

`state.js` に 1 つのオブジェクトで持ち、変更のたびに購読している画面の部品へ知らせる（枠組みは使わない）。

| キー | 型 | 保存 |
|---|---|---|
| `origin` | `[lon, lat]` または `null` | **しない**（毎回入れる。基本設計 9 章） |
| `budget` | `{ kind: 'time' \| 'distance', value: number }` | localStorage |
| `roundTrip` | `boolean` | localStorage |
| `kinds` / `weights` | 候補の種類と重み | localStorage |
| `candidates` | 採点済みの候補の配列 | しない |
| `selected` | 選んだ候補と経由地・経路 | しない |
| `settings` | 格子・幅・閾値・係数（6 章） | localStorage |

## 4. データの形

### 4.1 候補地

`public/data/<種類>.geojson`。GeoJSON の `FeatureCollection`、各 `Feature` は `Point`。

```json
{ "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [139.0, 35.0] },
  "properties": { "id": "michinoeki:xxxx", "kind": "michinoeki", "name": "（名前）", "source": "P35" } }
```

（座標は書式の例で、実在の場所ではない）

- `kind` は `michinoeki`・`pass`・`viewpoint`・`waterfall`・`lighthouse`・`onsen`・`user` のいずれか
- 出典（`source`）ごとに、画面の隅に出典の表示を出す

### 4.2 候補地のデータを作る

- `scripts/build-michinoeki.mjs`: 国土数値情報 P35 の配布ファイル（手元に置いたもの）を読み、4.1 の形に変換する。**P35 の利用条件（出典の表示・再配布）を確かめるまで、変換結果をリポジトリに入れない**
- OSM（Overpass API）からの取得は M6。公開のサーバーに負荷をかけないよう、手元で地域ごとに 1 回取って同梱する（基本設計 4.2）

### 4.3 走行実績の取り出し（方式 A）

- タイル: `https://yzkn.github.io/MyKMLsMap/tiles/{z}/{x}/{y}.pbf`、ソースレイヤー `All`（基本設計 2 章）
- 読み取り: `@mapbox/vector-tile` の `VectorTile(new Pbf(buf)).layers.All.feature(i).toGeoJSON(x, y, z)` で経緯度の線にする
- 取得の並列は 6 本まで。404（線の無いタイル）は「空」として扱う
- 1 タイルを読んだら、線の座標そのものではなく、**格子の番号の集合**（6.1）にしてから保存する（量を減らすため）

## 5. ブラウザの中の保存（IndexedDB）

データベース `routeplanning`、版 1。

| ストア | キー | 値 | 用途 |
|---|---|---|---|
| `coverageTiles` | `"z/x/y"`（取得したタイル） | `{ coarse: string[], fine: string[], fetchedAt: number }` | 公開タイルの読み取り結果。`fetchedAt` から 7 日を過ぎたら読み直す（推測の既定値） |
| `places` | `id` | 利用者が足した場所（4.1 の `Feature`） | 候補に混ぜる |

- 走行実績の座標そのものは保存しない（格子の番号だけ）。出発地は保存しない
- 設定画面に「保存したデータを消す」ボタンを置く（`indexedDB.deleteDatabase`）

## 6. 計算の詳細

### 6.1 格子

| 格子 | 大きさ | 番号 | 使いみち |
|---|---|---|---|
| 粗い格子 | z14 のタイル（北緯 35 度付近で 1 辺 2 km 弱） | `"14/x/y"` | 候補の新しさ `N(p)`（基本設計 5.2） |
| 細かい格子 | 経緯度で 0.0005 度（北緯 35 度付近で 南北 約 55 m・東西 約 46 m）の升 | `"f/<i>/<j>"`（`i = floor(lat / 0.0005)`、`j = floor(lon / 0.0005)`） | 経路の重なり（6.3） |

- 実績の線を 25 m ごとの点に分け、点の入る格子を集合に足す
- 粗い格子は z12 のタイルから、細かい格子は z14 のタイルから作る（低い z ほど線が間引かれるため。間引きの影響は未確認: 基本設計 11 章）
- 細かい格子は量が多いので、**経路の周りだけ**を読む（6.3）。粗い格子は表示範囲と予算の範囲を読む

見込み（推測）: 予算 300 km の往復（半径 約 110 km）なら、z12 のタイルは数百枚。初回は数十秒かかりうるので、読みながら塗り、2 回目からは IndexedDB から出す。

### 6.2 採点

基本設計 5.2 の式をそのまま使う。

- `N(p)` = 半径 `r` 内の粗い格子のうち、走行済みでないものの割合
- `A(p)` = 種類の重み（既定: 峠 1.0、展望台 0.9、滝 0.8、道の駅 0.7、灯台 0.8、温泉 0.6、利用者 1.0。推測）
- `F(p)` = 往復の推定距離 `2 × 直線距離 × 道路の係数` が予算の内なら `1 − 0.3 × (推定距離 ÷ 予算)^2`、外なら 0（推測の式）
- 予算が時間のときは、平均の速さ（既定 40 km/h。推測）で距離に直す
- 直線距離で絞って上位 `K` 件だけ経路を計算する

### 6.3 経路の未走行の割合

1. 経路の線（GeoJSON の `LineString`）を 25 m ごとの点に分ける
2. 経路が通る z14 のタイルを読み（キャッシュがあればそれ）、細かい格子の集合を作る
3. 各点について、点の格子と周り 8 つの格子のどれかが走行済みなら「既走」。周りの 8 つまで見ることで、幅 およそ 50 m の判定になる（基本設計 5.3 の「幅 50 m」の近似）
4. 未走行の割合 = 既走でない点の数 ÷ 点の総数

往復で同じ道を通る区間は、行きの点を「この経路で走る予定」として集合に足してから帰りを判定し、新しさが二重に数えられないようにする。

### 6.4 経由地の提案

基本設計 5.4 の貪欲法。

1. 行きと帰りの経路で、同じ細かい格子を通る区間を「重なり」とする
2. 重なりの区間から 5 km 以内（推測）の候補地を集める
3. 各候補について、経由地に足した経路を計算し、`（未走行の距離の増え）÷（所要時間の増え）` を求める
4. 最大の候補を足す。予算を超える・経由地が 3 つになる・増えが 0 以下になったら止める

経路 API の呼び出しが増えるので、1 回の提案で 30 回まで（推測）とし、超えたら止めてその旨を出す。

### 6.5 設定（既定値はすべて推測。実際に使って調整する）

| 名前 | 既定 |
|---|---|
| 粗い格子の z | 14 |
| 細かい格子の幅 | 0.0005 度 |
| 点に分ける間隔 | 25 m |
| 新しさの半径 `r` | 5 km |
| 新規開拓の閾値 | 未走行 60 % |
| 道路の係数 | 1.4 |
| 平均の速さ | 40 km/h |
| 経路を計算する件数 `K` | 20 |
| 経由地の上限 | 3 |

## 7. 経路 API

### 7.1 差し替え口

```js
// routing/index.js
// route(points: [lon, lat][]) => Promise<{ geometry: GeoJSON.LineString, distanceM: number, durationS: number }>
export function createRouter({ provider, baseUrl }) { /* provider ごとの実装を返す */ }
```

- `provider` は `osrm`（ブラウザから直接）と `proxy`（7.3 の Functions を通す）
- 失敗（429・5xx・時間切れ 10 秒）は 1 回だけ待って（1 秒）やり直し、だめなら候補に「経路を出せない」と出す
- 同じ点の並びの結果は、画面を開いている間だけ覚えておく（Map）

### 7.2 OSRM 形式

`GET {baseUrl}/route/v1/driving/{lon},{lat};{lon},{lat}...?overview=full&geometries=geojson`

試作は OSRM の公開デモ（`router.project-osrm.org`）を使う。デモは 1 秒に 1 要求まで・稼働の保証なし（基本設計 7 章）なので、呼び出しを 1 秒に 1 回へ絞る列を `osrm.js` に持つ。**本番で使い続けるかは、実装の段階で決める**（10 章）。

### 7.3 Functions での中継（キーが要る API を使うときだけ）

`functions/api/route.js` に `onRequestPost` を置き、`/api/route` で受ける。

- 受けるもの: `{ points: [lon, lat][] }`（点は 2〜5 個、日本の範囲の経緯度に限る。外れたら 400）
- 中継先の URL とキーは `context.env.ROUTING_BASE_URL`・`context.env.ROUTING_API_KEY`（Secrets）から読む。キーを応答・ログに出さない
- 応答は 7.1 の形にそろえて返す
- 要求は Workers の無料枠（1 日 100,000）に数えられる。1 回の提案で最大 50 要求（`K` ＋ 経由地の 30）なので、1 日 2,000 回の提案まで（計算上の上限。利用者 1 人なら十分と見込む: 推測）
- `_headers` は Functions の応答に効かないので、必要なヘッダーは Functions の中で付ける

## 8. セキュリティのヘッダー（`public/_headers`）

```
/*
  Content-Security-Policy: default-src 'self'; img-src 'self' data: blob: https://cyberjapandata.gsi.go.jp; connect-src 'self' https://yzkn.github.io https://cyberjapandata.gsi.go.jp https://router.project-osrm.org https://mreversegeocoder.gsi.go.jp; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Permissions-Policy: geolocation=(self)
```

- MapLibre GL JS は Web Worker を `blob:` で作るため `worker-src blob:` を許す（**要確認**: 使う版の文書で CSP の要件を見る）
- 背景の地理院タイルと MyKMLsMap のタイルの URL は、実装のときに実際の要求先と突き合わせて直す
- 出発地を URL に入れない（共有の URL から漏れないように）。`Referrer-Policy: no-referrer` で、外部の API に画面の URL を送らない

## 9. 試験

| 対象 | 方法 | データ |
|---|---|---|
| `grid`・`score`・`novelty`・`waypoints`・`export` | `node --test`（Node の組み込み。追加の依存なし） | `test/fixtures/` の架空の線・点（実在の走行実績・自宅の位置を使わない） |
| タイルの取り出し | 架空の線から作った PBF を 1 枚、`test/fixtures/` に置く（作り方を `scripts/` に残す） | 同上 |
| 画面 | Cloudflare Pages のプレビューで手で確かめる（確かめた内容を PR に書く） | — |
| ヘッダー | プレビューの URL に `curl -I` して、`_headers` の値が付くか | — |

CI（GitHub Actions）で `npm ci && npm test && npm run build` を走らせる（M1 で足す）。

## 10. 未決の事項（基本設計 10 章に足すもの）

| # | 事項 | 決め方 |
|---|---|---|
| 6 | 本番の経路 API（OSRM のデモを使い続けるか、キーの要る提供サービスに替えて 7.3 の中継を使うか） | M4 の試作のあと、費用・規約を比べて利用者が決める |
| 7 | Cloudflare Pages のプロジェクトの作成・独自のドメイン | 利用者が行う（M1 の PR のあとに案内する） |
| 8 | 依存（MapLibre GL JS・`@mapbox/vector-tile`・`pbf`・Vite）の版とライセンス | M1 の PR で、名前・版・ライセンスを示して承認を得る |

## 11. 実装の分け方（PR の単位）

基本設計 8 章の段階を、1 段階 1 PR で積む。

| PR | 内容 | 終わりの条件（確かめ方） |
|---|---|---|
| M1 | Vite の雛形、`_headers`、CI、地図と実績の赤線 | `npm test`・`npm run build` が通る。プレビューで赤線が MyKMLsMap と同じに見える |
| M2 | `tile-source`・`grid`・`coverage`・IndexedDB、未走行の格子の塗り | 試験が通る。プレビューで表示範囲の格子が出る |
| M3 | 候補地の読み込み（架空のデータ → 出典の確認のあと P35）、採点、一覧 | 試験が通る。出発地と予算で候補が並ぶ |
| M4 | 経路 API の差し替え口と OSRM、未走行の割合 | 試験が通る。候補ごとに割合が出る |
| M5 | 経由地の提案、書き出し（Google マップの URL・GPX・KML） | 試験が通る。Google マップで経路が開ける |
| M6 | 手元の KML、OSM の候補地、（必要なら）Functions の中継 | 任意 |

## 12. 確かめていないこと

- 基本設計 11 章のすべて（提案の良し悪し・外部 API の挙動・タイルの間引き・既定値）
- 6.1 の読み込みの時間の見込み、7.3 の要求数の見込み
- 8 章の CSP で MapLibre GL JS が動くか
- Google マップの経路の URL に入れられる経由地の数の上限（M5 で公式の文書を見る）
- 国土数値情報 P35 の利用条件（再配布・出典の表示）
