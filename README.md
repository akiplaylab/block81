# ブロック 81

ブロック 81 は、掛け算を通して数の組み合わせを楽しく学び、計算力の土台をつくるゲームです。

「あそぶ」では問題ごとに段が変わります。せっていで出題する段を選べます。ひとつの段を練習するには、ホームでその段のボタンを選びます。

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
