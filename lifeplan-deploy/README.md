# ライフプランシミュレーター

FP向け総合ライフプランシミュレーションツール

## デプロイ手順（Vercel）

### 事前準備
1. **GitHubアカウント作成**: https://github.com にアクセスしてアカウントを作成
2. **Vercelアカウント作成**: https://vercel.com にアクセスして「Sign Up」→「Continue with GitHub」で登録

### 手順1: GitHubにリポジトリを作成
1. https://github.com/new にアクセス
2. Repository name に `lifeplan` と入力
3. 「Private」を選択（顧客データを扱うため）
4. 「Create repository」をクリック

### 手順2: ファイルをアップロード
1. 作成したリポジトリのページで「uploading an existing file」をクリック
2. このフォルダの中身をすべてドラッグ&ドロップ
   - `package.json`
   - `vite.config.js`
   - `index.html`
   - `src/` フォルダ
   - `public/` フォルダ
3. 「Commit changes」をクリック

### 手順3: Vercelでデプロイ
1. https://vercel.com/new にアクセス
2. 「Import Git Repository」で先ほどの `lifeplan` を選択
3. 設定はそのまま（Viteを自動検出します）
4. 「Deploy」をクリック
5. 1〜2分でデプロイ完了、URLが発行されます

### 手順4: アプリとして使う
**PC（Chrome）:**
1. デプロイされたURLを開く
2. アドレスバー右のインストールアイコン（⊕）をクリック
3. デスクトップにアプリとして追加される

**iPad / iPhone:**
1. Safariでデプロイ先URLを開く
2. 共有ボタン（□↑）→「ホーム画面に追加」
3. ホーム画面にアプリアイコンが追加される

## 改良する場合
1. Claudeの会話で修正を依頼
2. 修正された `App.jsx` をダウンロード
3. GitHubの `src/App.jsx` を差し替え（ファイルを開いて鉛筆アイコン→貼り付け→Commit）
4. Vercelが自動で再デプロイ（数十秒で反映）

## 注意事項
- 顧客データはブラウザの localStorage に保存されます
- データはそのブラウザ・端末にのみ保存されます（クラウド同期はされません）
- ブラウザのデータを消去すると顧客データも消えます
- 重要なデータは定期的にバックアップを取ることをお勧めします
