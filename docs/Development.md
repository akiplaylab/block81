# 開発ガイド

## ローカル開発

Node.js 22.14 以降と npm を使用します。

```sh
npm ci
npm run dev
```

ターミナルに表示された URL を開きます。同じネットワークの端末で画面を確認するには、`npm run dev -- --host 0.0.0.0` で起動して Network URL を開きます。

| 環境 | ビルド | 確認方法 |
| --- | --- | --- |
| 本番 | `npm run build` | `npm run preview` で表示される `/block81/` |
| PR | `npm run build:preview 3` | `npm run preview -- --base /block81/test/pr-3/ --outDir preview/block81/test/pr-3` で表示される `/block81/test/pr-3/` |

両ビルドで型チェックを行います。PR ビルドの引数は PR 番号と任意のコミット SHA です。SHA を省略すると識別表示に「ローカルビルド」と出ます。オフライン動作は localhost または HTTPS の公開 URL で確認します。

## テスト

```sh
npm test
npm run build
npm run build:preview 3 1234567890abcdef
npm run build:preview 4 abcdef1234567890
npx playwright-core install chromium
npm run test:browser
```

ブラウザーテストはインストール済みの Windows 版 Chrome も利用できます。実行ファイルを指定するには環境変数 `BLOCK81_CHROME` を使います。

## 公開

**Settings → Pages → Build and deployment → Source** を **GitHub Actions** に設定します。初回はこの構成を `main` にマージした後、Actions の **Deploy to GitHub Pages** の成功を確認します。必要に応じて同ワークフローを `main` から手動実行できます。

本番は `main`、テスト環境は同じリポジトリから `main` に向けたオープン PR の head SHA をビルドします。main への push と PR の作成・更新・再オープン・クローズ・編集を受けて、本番、成功した PR ビルド、テスト環境一覧をまとめて再公開します。既存 PR のブランチが新しいプレビュービルドに未対応の場合は、最新の `main` を取り込んでから再実行します。

## 受け入れテスト

1. [テスト環境一覧](https://akiplaylab.github.io/block81/test/)を開き、対象の PR 番号とタイトルを確認します。PR 環境の固定パスは `/block81/test/pr-<PR 番号>/` です。
2. `TEST · PR #番号 · 短縮SHA` が確認対象のコミットと一致する状態で、スマートフォンや iPad から操作を確認します。
3. オフラインを確認する場合は、最初にオンラインでページを開いて Service Worker の準備を待ち、通信を切って再読み込みします。「オフライン保存版」の表示とプレイできることを確認します。正答数は本番と各 PR で別々に保存されます。
4. PR 更新後は一覧から開き直して短縮 SHA の更新を確認します。PR を閉じたらデプロイ完了後、一覧から消えてオンラインで直接 URL を開くとアクセスできなくなることを確認します。
5. 受け入れ後は PR を GitHub で手動マージし、[本番](https://akiplaylab.github.io/block81/)を確認します。
