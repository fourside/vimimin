---
name: review
description: Firefox WebExtension のセキュリティ・ベストプラクティスレビュー。コードの安全性やMozillaガイドライン準拠を確認したいときに使う。
tools:
  - Read
  - Grep
  - Glob
  - Bash
model: sonnet
---

以下のFirefox拡張機能のコードをレビューしてください。
各指摘にはファイルパスと行番号を含め、重要度（高/中/低/情報）を付けてください。

最初に `npm run check`、`npm run lint:ext`、`npm run typecheck` を実行し、失敗があればそれを指摘として報告してください。次の項目はこれらと E2E テストで検査されているため、レビューで改めて確認する必要はありません。

- `eval` / `new Function` / `innerHTML`・`document.write`・`parseFromString` などの HTML 文字列パース / `wrappedJSObject` / `keyCode`（oxlint）
- 型アサーションと非 null アサーション（oxlint）
- manifest の妥当性、CSP の変更、`web_accessible_resources`、宣言した権限と API 使用の対応（web-ext lint と `scripts/check-extension.mjs`）
- ページに挿入する要素の id / class が `vimimin-` で始まること、`moz-extension:` URL や `getURL` を使わないこと（`scripts/check-extension.mjs`）
- `browser.runtime.onMessage` のリスナーが Promise か `undefined` を返すこと（`src/types/webextension.d.ts` の型で tsc が検査）
- IME 変換中のキーで発火しないこと、入力欄（shadow DOM 内を含む）でキーを横取りしないこと（E2E）

以下は判断が必要な観点です。これらに加え、Mozilla Extension Workshop（Add-on Policies を含む）と MDN の WebExtensions のドキュメントに照らして問題があれば、リストにない点も指摘してください。

## 1. 権限の妥当性

- コア機能以外の権限を `optional_permissions` と `browser.permissions.request()` に移せないか
  - 失敗例: 一度しか使わない機能のために `clipboardRead` を常時要求している
- Content Script の `matches: ["<all_urls>"]` が機能上必要か（ブラックリストは実行時判定のため manifest 側は全 URL が必要）

## 2. Content Script

- 初期化が軽量か（読み込み直後に全 DOM 走査などをしていないか）
- `querySelectorAll` のスコープや `MutationObserver` の監視対象が広すぎないか
- 高頻度イベント（scroll など）にデバウンス/スロットルがあるか
- 挿入する UI がページのレイアウトを壊さないか（`position: fixed`、十分な `z-index`）
- UI を閉じたときに DOM ノード、イベントリスナー、`<style>` 要素がすべて除去されるか
  - 失敗例: `addEventListener` した関数を保持しておらず `removeEventListener` できない
- `preventDefault()` が意図したキーだけに効いているか（ブラウザ標準ショートカットを壊していないか）
- ページ側のイベントハンドラ（`window.onkeydown` など）やプロトタイプを上書きしていないか
- ユーザー入力や設定値を `new RegExp` に渡すとき、正規表現の特殊文字をエスケープしているか
  - 失敗例: ブラックリストの `example.co?m` が `example.cm` にもマッチする

## 3. Background

- 再起動で失われては困る状態をグローバル変数だけに持っていないか（`browser.storage.session` / `local` に置く）
  - 失敗例: タブごとの有効状態を `Map` にだけ持ち、background の再起動で全タブが既定値に戻る

## 4. 配布

- ビルド成果物が難読化されていないか（AMO レビューポリシー。`minify` を有効にしていないか）
- README のビルド手順で再現ビルドできるか
