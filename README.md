# usdjpy-peak

指定期間（デフォルト直近60日）のドル円（USD/JPY）最高値（最円安）・最安値（最円高）を確認し、期間内の最円安レートでドル金額を円金額に換算する静的 Web アプリです。最円高・平均・中央値レートでの換算額および期間内の差額もあわせて比較できます。

## 特徴

- **Vite + TypeScript**（strict 関連設定すべて有効・`erasableSyntaxOnly`・`verbatimModuleSyntax`・`.ts` 拡張子 import）
- **GitHub Pages 対応**（静的サイトとしてホスティング）
- **Frankfurter API v2**（`https://api.frankfurter.dev`）を閲覧者のブラウザから直接リクエスト（無料・API キー不要・日次参照レート）
- **localStorage キャッシュ**で過剰アクセスを防止（直近期間は6時間、確定済みの過去期間は7日間保持・最大12件）
- API 呼び出しは期間変更時・初回（キャッシュなし時）・「最新を取得」押下時のみ実行
- 取得失敗時に該当期間の古いキャッシュがある場合はオフライン代替として表示
- 期間プリセット（直近30日 / 60日 / 90日 / 180日 / 1年）および任意の日付範囲指定に対応
- ドル金額の換算比較表示（最円安・最円高・期間平均・期間中央値・期間内の差額）
- 外部ライブラリ不使用の SVG チャートで日次参照レート推移（最円安・最円高・平均線・ホバーツールチップ）を表示
- ライト / ダークモード自動対応

## 動作環境

- Node.js 26 以上
- pnpm

## 開発・ビルド

```bash
pnpm install
pnpm dev
```

型チェック・本番ビルド・プレビュー:

```bash
pnpm build
pnpm preview
```

## デプロイ（GitHub Pages）

1. リポジトリの **Settings → Pages → Source** を `GitHub Actions` に設定します。
2. `main` ブランチへプッシュすると `.github/workflows/deploy.yml` が実行され、公開されます。

## データソース・クレジット

為替データは [Frankfurter API](https://api.frankfurter.dev) より提供される日次参照レートを使用しています。
