# ブロック 81

ブロック 81 は、掛け算を通して数の組み合わせを楽しく学び、計算力の土台をつくるゲームです。

## ローカルで遊ぶ

Node.js 22.14 以降を使います。

```sh
npm ci
npm run dev
```

ターミナルに表示される URL を開きます。本番ビルドでオフライン動作を試すには、`npm run build` のあとに `npm run preview` を実行します。初回のオンライン読み込みでアプリの準備が完了すると、オフラインでも遊べます。正答数は同じブラウザーの保存領域に残ります。

## テスト

```sh
npm test
npm run build
npm run build:preview 3
npx playwright-core install chromium
npm run test:browser
```

ブラウザーテストはインストール済みの Windows 版 Chrome も利用できます。別の Chromium を使う場合は、実行ファイルを環境変数 `BLOCK81_CHROME` に指定します。

## GitHub Pages

公開先は [ブロック 81](https://akiplaylab.github.io/block81/) を予定しています。リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択すると、`main` への反映時に公開ワークフローが動きます。設定後に手動実行する場合は、Actions の **Verify and deploy Block 81** を使います。

PR のワークフローでは `/block81/test/pr-<PR 番号>/` 用の成果物が生成されます。Actions の実行結果から `block81-preview-pr-<PR 番号>` を取得し、ローカル HTTP サーバーのルートから見て `block81/test/pr-<PR 番号>/` に展開して試せます。ローカルでビルドする場合は `npm run build:preview <PR 番号>` を実行し、`preview/` をサーバーのルートにします。PWA を確認するときは localhost で開いてください。プレビューの Service Worker、キャッシュ、正答数の保存キーは、PR 番号を含むパスごとに分かれます。

## ドキュメント

- [教育理念](docs/Philosophy.md)
- [仕様書](docs/Specification.md)
