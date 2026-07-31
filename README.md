# Markdown Preview Editor

Markdownファイルを、VS Code上で編集可能なプレビューとして開くための拡張機能です。

作業メモをMarkdownで管理しながら、表・コード・見出し・リストを見やすく扱うことを目的にしています。

## 主な機能

- `.md`ファイルを編集可能なプレビューで表示
- プレビュー表示とMarkdownソース表示の切り替え
- 選択範囲をBacklog記法に変換してクリップボードへコピー

## 使い方

Markdownファイルを開くと、`Editable Markdown Preview`として表示できます。

ツールバーでは次の操作ができます。

- `更新`: 保存済みファイルの内容を読み直します
- `ソース`: プレビュー表示とMarkdownソース表示を切り替えます
- `選択をBacklogコピー`: 選択範囲をBacklog記法に変換してコピーします

## ビルド

```bash
npm install
npm run compile
npm run package
```

## インストール

生成されたVSIXをVS Codeにインストールします。

```bash
code --install-extension md-preview-editor-0.0.12.vsix --force
```

インストール済みバージョンを確認する場合は、次のコマンドを使います。

```bash
code --list-extensions --show-versions
```

## 設定

プレビュー上の編集内容をMarkdownへ反映するまでの待ち時間を設定できます。

```json
{
  "memoMarkdown.autoSaveDelay": 400
}
```

単位はミリ秒です。
