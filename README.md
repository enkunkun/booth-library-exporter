# BOOTH Library Exporter

Tampermonkey で BOOTHのライブラリ/ギフトを巡回し、  
- タイトル
- サムネ（PNG優先、404時はJPG/JPEGや元URLに自動フォールバック）
- 商品URL
- ブース名/URL/アバター（同上の画像フォールバック）
- ファイル名（複数対応）

を JSON 出力するユーザースクリプトです。

## インストール

1. ブラウザに Tampermonkey をインストール
2. 下記リンクをクリックして ユーザースクリプトをインストール  
   👉 **[Install userscript](https://raw.githubusercontent.com/enkunkun/booth-library-exporter/main/userscript/booth-library-exporter.user.js)**

## 使い方

1. `https://accounts.booth.pm/library` を開く  
2. Tampermonkey のメニューから  
   - **BOOTH: 収集開始（ここから）** … ライブラリ→ギフトまで巡回して収集  
   - **BOOTH: 一時停止** … 中断  
   - **BOOTH: いまエクスポート** … いったんJSONを保存
3. 完走すると `booth_library_YYYY-MM-DD.json` を保存します

## スキーマ

出力 JSON の schema は [`schema/booth-library-export.schema.json`](schema/booth-library-export.schema.json) をご参照ください。

## ライセンス

MIT
