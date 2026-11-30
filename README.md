# ブロック 81

ブロック 81 は、掛け算を通して数の組み合わせを楽しく学び、計算力の土台をつくるゲームです。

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

## ドキュメント

- [開発ガイド](docs/Development.md)
- [教育理念](docs/Philosophy.md)
- [仕様書](docs/Specification.md)
