# 統計検定準1級レビュー版 共有コメント — Firestore データモデル

匿名公開（認証なし）。既存 Firebase プロジェクトに2コレクションを足すだけ。
ルール追加差分: [`firestore.rules.addition.txt`](firestore.rules.addition.txt)

## コレクション

### `jun1ReviewThreads/{threadId}`（ID は 1..128 文字。自動ID想定）

| フィールド | 型 | 制約 |
|---|---|---|
| `schemaVersion` | int | `1` |
| `pageId` | string | `index` または `s01`..`s60` |
| `section` | int | 0..60 |
| `blockId` / `endBlockId` | string | 1..80 |
| `targetType` | string | `text` \| `figure` \| `block` |
| `label` | string | 1..80 |
| `quote` | string | 1..600 |
| `prefix` / `suffix` | string | 0..120 |
| `startOffset` / `endOffset` | int | -1..30000（-1 = オフセットなし） |
| `tex` | string | 0..600 |
| `status` | string | `open` \| `resolved`（作成時 `open`） |
| `createdAt` / `updatedAt` | timestamp | 作成時どちらも `serverTimestamp()`（= `request.time`） |
| `resolvedAt` | timestamp \| null | 作成時 `null` |

### `jun1ReviewComments/{commentId}`

| フィールド | 型 | 制約 |
|---|---|---|
| `schemaVersion` | int | `1` |
| `pageId` | string | `index` または `s01`..`s60`。対象スレッドの `pageId` と一致必須 |
| `threadId` | string | 1..128。対象スレッドが存在必須 |
| `body` | string | 1..2000 |
| `authorName` | string | 1..40 |
| `createdAt` | timestamp | `serverTimestamp()`（= `request.time`） |

上記以外のフィールドはルールで拒否（欠落・余分とも）。文字列長はルールの `size()`（文字数）で判定。
`pageId` と `section` の対応、`startOffset <= endOffset` は確定モデルに無いためルールでは縛っていない（UI の責務）。

## 操作とクエリ

| 操作 | 形 | ルール |
|---|---|---|
| 一覧（スレッド） | `where(pageId == X) + limit(500)` | `list` は `request.query.limit <= 500` のみ。limit なしは拒否 |
| 一覧（コメント） | `where(pageId == X) + limit(1000)` | 同上、上限1000 |
| 単体取得 | `getDoc` | 公開 |
| 新規スレッド | スレッド＋最初のコメントを同一 `writeBatch` | コメント側は `existsAfter()`/`getAfter()` で「書き込み後の状態」を見るため、同一バッチ内のスレッドも見える |
| 返信 | コメント単独 create | 同じ条件で既存スレッドの存在＋`pageId` 一致を検証 |
| 解決 / 再オープン | `status`・`updatedAt`・`resolvedAt` の3つを送る | `diff().affectedKeys().hasOnly([...])`。解決: `resolvedAt = serverTimestamp()`、再オープン: `resolvedAt = null`。`updatedAt` は常に `serverTimestamp()` |
| 削除・コメント編集 | クライアントからは不可 | `delete`（両方）とコメント `update` は `if false` |

- 表示は UI で `textContent`（HTML として解釈しない）。ルールは本文の中身までは見ない。
- `orderBy` を付けない前提なので並び順はドキュメントID順。表示順は `createdAt` でクライアント側ソート。
  1ページでスレッド500件／コメント1000件を超えると、古い順ではなくID順に切り捨てられる点に注意（その規模になったらページング＋複合インデックスを再設計）。

## インデックス

不要。`where(pageId == X) + limit(N)` は単一フィールドの等値条件のみで、Firestore が自動作成する単一フィールドインデックスで足りる。複合インデックスが要るのは `orderBy(createdAt)` 等の別フィールドを足したときだけ。
（Standard edition 前提。Enterprise edition は自動インデックスが無いが、インデックス無しでもクエリは実行される。）

## コンソールで必要な設定

1. 既存の Firestore データベースをそのまま使う。コレクションは最初の書き込みで自動作成されるため事前作成不要。
2. Authentication の有効化は不要（匿名認証も使わない。`request.auth` を見ていない）。
3. ルール差分を貼る（下記）。インデックス作成は不要。
4. 推奨: App Check（Web は reCAPTCHA 系プロバイダ）。ただし UI 側の App Check 実装が入る前に「強制（enforcement）」を有効化すると全リクエストが落ちるので、順序は UI 実装 → モニタリング確認 → 強制。
5. 推奨: 予算アラート。公開書き込みなので、荒らしは課金・クォータにも効く。
6. モデレーション: 削除はコンソール / Admin SDK（ルール対象外）。フラットな2コレクションなので、スレッドを消してもコメントは消えない。`threadId` で絞ってコメントも消すこと。

## ルールの貼り付け位置

完全な rules ファイルの置換はしない。既存ルールの `match /databases/{database}/documents {` の**内側**、既存 Goulette 用 `match` の後、最後のデフォルト拒否の直前に `firestore.rules.addition.txt` 全体を貼る。関数名はすべて `jun1` 接頭辞。

貼る前の確認（差分ファイル冒頭にも記載）:

- `rules_version = '2';` か。`'1'` なら再帰ワイルドカードの意味が変わるため、全体確認なしに上げない。
- データベース変数名が `database` でなければ（例 `{db}`）、差分内の `$(database)` をすべて置換。
- `*_dev` の全開放がコレクション名で限定され、この2コレクションに当たっていないか。緩いキャッチオールが当たると、当たった `allow` のどれか1つが true なら許可されるため検証は無効になる。

## スパム・荒らし対策の限界（正直な前提）

- 匿名ルールだけでは **IP レート制限は不可能**（ルールから IP は見えない）。認証なしでは投稿者単位の頻度制限も実質できない。
- 形の正しい投稿は誰でも無制限に作れる。Web の Firebase config（apiKey 含む）は秘密ではなく、SDK / REST を直接叩けばクライアントの honeypot・最小入力時間・クールダウンはすべて迂回できる。これらは補助。
- App Check は「本物のアプリからのリクエストか」の確認で、敷居は上がるがレート制限そのものではない。本気で制限するなら Cloud Functions 等のサーバ経由＋認証が要る（今回は範囲外）。
- **誰でも解決／再オープンできる**。所有者概念が無いため、他人のスレッドを閉じる・開き直す操作を防げない。
- 削除はクライアント不可にしたので、荒らしの後始末は所有者の手作業。逆に、投稿者本人も自分のコメントを消せない。
- `list` の limit 上限は1クエリの取得量制限であって秘匿ではない（公開データとして扱う。個人情報を入れない前提）。
- ルールで守れているのは: 型・長さ・必須／余分フィールド・値域・`pageId` 形式・サーバ時刻の強制（時刻の偽装不可）・孤児コメントとページ不一致コメントの禁止・更新可能フィールドの限定・削除禁止。

## テスト項目

エミュレータ（`@firebase/rules-unit-testing`）またはコンソールの Rules Playground で。Playground はバッチ書き込みを再現できないため、バッチ系はエミュレータか実機で確認する。

通るべき:

- [ ] `where(pageId == 's01') + limit(500)` / `limit(1000)` の一覧、単体 `getDoc`（未認証）
- [ ] スレッド＋最初のコメントの同一 `writeBatch`
- [ ] 既存スレッドへの返信単独 create
- [ ] 解決（`resolved` + `serverTimestamp()`×2）と再オープン（`open` + `resolvedAt: null`）
- [ ] 境界値: `pageId` = `index` / `s01` / `s60`、`body` 2000文字、`startOffset: -1`、空文字の `prefix`/`tex`

拒否されるべき:

- [ ] limit なしの一覧、`limit(501)`（スレッド）/ `limit(1001)`（コメント）
- [ ] `pageId` = `s00` / `s61` / `s1` / `S01` / `index2`
- [ ] 余分なフィールド、必須フィールド欠落、型違い（`section: "1"`、`section: 1.5`、`body: 123`）
- [ ] 長さ超過（`body` 2001、`authorName` 41、`quote` 601）、空の `body` / `quote`
- [ ] `createdAt` にクライアント時刻・過去時刻、`schemaVersion: 2`、作成時 `status: 'resolved'` / `resolvedAt` 非null
- [ ] 存在しない `threadId` へのコメント、スレッドと `pageId` が違うコメント
- [ ] `quote` 等を含む更新、`status` だけの更新（`updatedAt` が `request.time` でない）、`resolved` なのに `resolvedAt: null`
- [ ] スレッド／コメントの削除、コメントの更新
- [ ] 既存 Goulette コレクションの通常操作が従来どおり通る（回帰）

## 公式資料（確認日 2026-12-14）

- クエリとルール（`request.query.limit`、get/list 分離、ルールはフィルタではない）: https://firebase.google.com/docs/firestore/security/rules-query
- フィールド制限（`keys().hasAll/hasOnly`、`diff().affectedKeys()`）: https://firebase.google.com/docs/firestore/security/rules-fields
- 条件（`get()`/`exists()`/`getAfter()`、ドキュメントアクセス上限）: https://firebase.google.com/docs/firestore/security/rules-conditions
- インデックス（単一フィールド自動、複合は手動）: https://firebase.google.com/docs/firestore/query-data/index-overview
