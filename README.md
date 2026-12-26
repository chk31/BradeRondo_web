# Blade Rondo シミュレーター

ボードゲーム「Blade Rondo（ブレイドロンド）」第1弾（剣カード20種）を、ブラウザでCPUと対戦できる非公式のシミュレーターです。サーバー不要の静的サイトとして動きます。

## 起動

Node.js 22.18 以上が必要です。

```sh
npm install
npm run dev      # 開発サーバー
npm run build    # dist/ に出力（GitHub Pages 等にそのまま置ける）
npm test         # ルールのテスト
```

## 遊び方

| モード | 内容 |
|---|---|
| 自由デッキ | 全20種から7枚（同名2枚まで）。相手のデッキも指定できる |
| カードピック | 公式の通常ルール。40枚から15枚ずつ配り、7枚を選ぶ |
| ドラフト | 10枚のパックを交換しながら1枚ずつ取り、取った10枚から7枚を選ぶ |

対戦相手は「ふつう」（ターン内を先読みするCPU）、「よわい」（ランダム）、学習モデルから選べます。

## 構成

```
src/engine/   ルールエンジン（画面・乱数に依存しない純粋な処理）
src/agents/   対戦相手。Agent インターフェースを実装すれば追加できる
src/ml/       局面 → 数値ベクトルの変換
src/ui/       画面
scripts/      画面なしの対戦・記録・学習用環境
python/       Python から使う環境と学習の見本
```

## 機械学習

学習側とブラウザ側は同じエンジンと同じ変換（`src/ml/encode.ts`）を使います。

モデルの約束事:

- 形式は ONNX。入力 `obs`: float32 `[1, obs_size]`、出力 `logits`: float32 `[1, n_actions]`
- 出力の番号は `src/engine/actions.ts` の行動番号。使えない手はサイト側で除外する
- `obs` の内訳は `npm run selfplay` が出力する `*.spec.json` で確認できる。相手の手札などの非公開情報は含まない

```sh
# 1. 対戦記録を作る
npm run selfplay -- --games 2500 --out data/selfplay.jsonl

# 2. 学習して ONNX に書き出す（「ふつう」の手を真似る見本）
python -m venv .venv && .venv/bin/pip install -r python/requirements.txt
.venv/bin/python python/train_example.py data/selfplay.jsonl public/models/my-model.onnx

# 3. 強さを測る（random / rule / .onnx のパスを指定）
npm run arena -- --a public/models/my-model.onnx --b rule --games 200
```

サイトに載せるには `public/models/manifest.json` に追記します。追記せずに、トップ画面から `.onnx` を直接読み込んで試すこともできます。

強化学習には `python/bladerondo_env.py` の `BladeRondoEnv`（`reset` / `step`、合法手マスク付き）を使います。

カード選び（`buildDeck` / `draft`）は、モデルを使う場合も現在はルールベースです。学習させるときは `src/agents/model.ts` で差し替えます。

`encode.ts` の並びや行動番号を変えると既存モデルは使えなくなります。その際は `ENCODING_VERSION` を上げてください。

## ルールの解釈

公開されているルール・カード解説をもとに実装しました。説明書の現物とは照合していません。次の点は確認できなかったか、判断が必要だったものです。

- **加速するロンド**: 資料により2コストと3コストの記載があり、3コストで恒久的にボルテージ+1とした（2コスト・ターン限定では使う意味がないため）
- **ドラフト**: 公式の手順を確認できなかったため、独自の手順にしている（`src/engine/pick.ts`）
- **舞踏剣**: コストが続く限り何度でも再使用できる。攻撃が無効化された場合は再使用できない
- **封厄のアゲート**: 牛人の攻撃に使うと牛人（カデンツァ）を封印する。お気の毒の刃に使うと、付与された毒も取り除く
- **加護法**: 0コストでの使用は省いた

カードの数値や効果は `src/engine/cards.ts` と `src/engine/game.ts` にあります。

参考: [ボドナビ](https://boardgame-blog.com/bladerondo/)、[ライカのホビトレ](https://inu-gameplay-poke.com/)、[イクリプス氏のカード評価](https://note.com/eclipse6147/n/nc0a59c787da0)

## 権利について

「Blade Rondo」は DOMINA GAMES の作品です。本リポジトリは非公式のファン制作で、公式のイラストは含みません。
