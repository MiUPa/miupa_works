# 共有インラインコメント（実装準備）

統計検定準1級レビュー版用。Confluenceのロゴ・名称・アイコン・素材・コードは使わず、
「選択範囲の上のツールバー、その場入力、黄色ハイライト、クリックでスレッド、返信、
解決、右パネル」という一般的な操作感だけを自作したもの。

## 状態

- UIとFirestore接続コードは準備済み。
- `firebase-config.js` に既存 Goulette! / `goulette-84e0c` の公開Web設定を差し込み済み。
  Firestoreは `(default)` / asia-northeast2。本番ページはまだ置き換えていない。
- モック保存（端末内localStorage）でUI動作を検証済み。
- Firestoreルールは追加差分として分離。Firebase CLI / Javaが無いため、
  ルールコンパイラとEmulatorでの実評価は未実施。

## ファイル

| ファイル | 内容 |
|---|---|
| `comments.js` | 目次ツリー、選択ツールバー、右クリック補助、その場入力、ハイライト、スレッド、返信、解決／再オープン、図コメント、Firestore／モック保存 |
| `comments.css` | 左ツリー＋上部バー＋中央文書＋右パネル、スマホドロワー |
| `firebase-config.js` | 既存 Goulette! プロジェクトの公開Web設定 |
| `firestore.rules.addition.txt` | 既存ルールの内側へ貼る追加差分 |
| `DATA-MODEL.md` | コレクション、制約、クエリ、限界、テスト項目 |
| `transform_pages.py` | 既存61ページをステージングへ変換。本番はガード付き |
| `tests/run_ui_test.py` | ヘッドレスChromiumでモックUIを検証 |

## Firebaseコンソールでやる操作は1つだけ

**Firestoreルールで、既存部を書き換えず、最後のデフォルト拒否の直前に
`firestore.rules.addition.txt` 全体を貼って公開する。**

- 既存コレクションと既存matchは変更しない。`jun1ReviewThreads` と
  `jun1ReviewComments` は最初の書き込みで自動作成される。
- データベース変数名が `database` でない場合だけ、差分内の `$(database)` を既存名へ置換する。
- AuthenticationのAnonymous有効化は不要。匿名認証は誰でもUIDを取れるため、
  それだけではスパムや他人の解決操作を防げず、認証依存とユーザー増加だけが増える。
  今回は認証なし＋厳密なスキーマ、サーバ時刻、更新フィールド限定、削除禁止で足りる。
  ただし公開コメント自体の荒らしは可能で、App Checkやサーバ側レート制限なしでは防ぎ切れない。
- コレクション事前作成、複合インデックス、Hosting有効化は不要。

## ルール公開後の接続検証と本番反映

1. まずステージングをFirebaseモードで作る。

```bash
python3 transform_pages.py --dest /tmp/statistics-jun1-review-firebase --mode firebase --force
```

2. 実接続で、作成、再読込、別ブラウザ表示、返信、解決、再オープン、図コメント、
   limitなしクエリ拒否、既存Goulette操作の回帰を確認する。検証コメントは最後に
   コンソールでスレッドとコメントの両方を消す。
3. 問題が無ければ本番変換する。

```bash
python3 transform_pages.py --dest ~/workspace/miupa_works/statistics-jun1-review \
  --mode firebase --allow-in-place
```

`build.py` は描画後にこの変換をFirebaseモードで必ず実行する。
`template.html` に旧フォーム用マークアップが残っていても、再生成で旧版へ戻らない。

## ローカル検証

```bash
python3 tests/run_ui_test.py
```

モックは `data-comments-mode="mock"` のステージングだけ。本番変換ではモックを拒否する。
テストは、目次ツリー、右パネル、選択範囲真上のツールバー、その場入力、
HTMLを文字として表示、黄色ハイライト、再読込後の保持、ハイライトクリック、
返信、解決でハイライト消去、解決済みタブ、再オープン、図コメント、
段落をまたぐ選択、スマホの目次／コメントドロワーと入力シートを確認する。

未検証: 実Firestore、ルールコンパイラ／Emulator、スマホ実機の長押し、
KaTeX CDN描画後の数式内選択。数式は描画後も `data-tex` をスレッドへ保存する。
