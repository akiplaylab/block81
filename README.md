# ブロック 81

ブロック 81 は、掛け算を通して数の組み合わせを楽しく学び、計算力の土台をつくるゲームです。
設定で割り算を選ぶと、九九に対応する数をブロックで均等に分けて学べます。

ホームの「あそぶ」で 2 の段をすぐに始められます。「ほかの だんで あそぶ」では 1 ～ 9 の段を選べます。選択画面から最後に始めた段は、次に選択画面を開いたときに選ばれています。

- [本番で遊ぶ](https://akiplaylab.github.io/block81/)
- [テスト環境一覧](https://akiplaylab.github.io/block81/test/)

## ローカルで遊ぶ

Node.js 22.14 以降を使います。

```sh
npm ci
npm run dev
```

ターミナルに表示された URL を開きます。本番ビルドでオフライン動作を試すには、`npm run build` のあとに `npm run preview` を実行します。初回のオンライン読み込みでアプリの準備が完了すると、オフラインでも遊べます。正答数は同じブラウザーの保存領域に残ります。

## GitHub Pages への公開

`main` を本番に公開し、同じリポジトリから `main` に向けたオープン PR を `/block81/test/pr-<PR 番号>/` に公開します。状況は [本番](https://akiplaylab.github.io/block81/) と [テスト環境一覧](https://akiplaylab.github.io/block81/test/) で確認できます。

`main` への push と、PR の作成・更新・再オープン・編集・クローズ（マージを含む）で自動更新します。PR のタイトル変更は一覧に反映され、ベースブランチを `main` から変更するとプレビューが削除されます。

マージ競合などで `pull_request` の通知が実行されず、自動更新されない場合があります。手動で更新するには、リポジトリの「Actions」→「Deploy to GitHub Pages」→「Run workflow」でブランチに `main` を選び、「Run workflow」を実行します。

## ドキュメント

- [開発ガイド](docs/Development.md)
- [教育理念](docs/Philosophy.md)
- [仕様書](docs/Specification.md)
