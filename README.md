# Flowline v2

登場人物とステップを手で並べて**業務フロー図（UML シーケンス図）**を描き、そこから**業務分掌ドキュメント**まで作るアプリ。

[grilljev-demo](https://github.com/Takashi-Matsumura/grilljev-demo) の図の編集画面（/editor）を、独立したプロジェクトとして切り出したものです。

## 何ができるか

- **図を描く**: 登場人物（人・部署・システム・社外）を並べ、ステップ・分岐（alt / opt / loop）を足す。分岐の枠は入れ子にできる（くり返しの中の場合分けなど。3 段まで）。ドラッグで並べ替え・枠へ移動、元に戻す／やり直し、枠の折りたたみ
- **付箋**: ステップ・枠・登場人物に「チームで決めること」を貼る。答えを書くと「決まりごと」になる
- **点検**: コードの規則と AI で、図の抜け（起点・終点、承認、差し戻しなど）を指摘し、直す案を出す
- **流れの再生**: 図を 1 手順ずつ字幕つきで再生する（VOICEVOX があれば読み上げ）
- **読みの辞書**: 社内のシステム名・略語など、読み上げで読み違える言葉の読みを一覧画面で登録する（例: TOMAS → トーマス）。字幕の表記はそのまま
- **業務分掌**: 部署別の分掌・責任分担表（RACI）・統制上の確認点などを Markdown で作る
- **書き出し**: 図の画面から `.drawio` / `.mmd` / `.svg`（Canva などに取り込む用の SVG 1.1 も）
- **エクスポート**: 一覧画面の各図から `.json`（図のデータ。読み込み直せる）を保存する
- **読み込み**: エクスポートした `.json`（`grilljev-flow` 形式。grilljev-demo で書き出したものも）から新しい図を作る。別の環境への受け渡しやバックアップに使える

事実の部分（表・図・確認点）はモデルからコードで作り、AI（ローカル LLM）が書くのは文の言い回しと概要・改善候補だけです。
AI が動いていなくても、図の編集と文書の事実の部分は使えます。

## 必要なもの

- Node.js 22.5 以上（`node:sqlite` を使うため）
- **llama.cpp**: `llama-server` と gemma 系の instruct モデル（点検・業務分掌・字幕の言い回しに使う）
- （任意）**VOICEVOX** エンジン（流れの再生の読み上げ）

## セットアップ

```bash
npm install
cp .env.example .env.local

# ローカル LLM。ポート 8080
llama-server -m /path/to/gemma-instruct.gguf --port 8080

# （任意）VOICEVOX。ポート 50021
docker compose -f docker-compose.voicevox.yml up -d

npm run dev
```

http://localhost:3000 を開きます。

> [!IMPORTANT]
> ログインの設定をするまで、図は開けません。BoX3 でログインするか（下の「ログイン」）、手元の PC だけで使うなら `.env.local` に `AUTH_DISABLED=true` を書きます。`npm run dev` / `npm start` は 127.0.0.1 だけで待ち受けるので、ほかの端末からは開けません。`-H 0.0.0.0` などで待ち受け先を広げるときは、`AUTH_DISABLED` を使わないでください。

### ログイン（BoX3）

BoX3 を OpenID Connect の認証サーバとして使います。このアプリはパスワードも利用者の台帳も持ちません。

1. BoX3 の「管理者 > OIDC クライアント」で登録する
   - リダイレクト URI: `{APP_BASE_URL}/api/auth/oidc/callback`（完全一致。例: `http://localhost:3000/api/auth/oidc/callback`）
   - 許可スコープ: `openid profile email`（ロールは `profile` で届く）
   - 許可ロール: このアプリを使わせるロール。**管理者にするロールも必ず含める**
2. 表示された `client_id` / `client_secret` と、`OIDC_ISSUER`・`APP_BASE_URL` を `.env.local` に書いて起動し直す

**管理者もこのアプリでは決めません。** BoX3 のロール（ID トークンの `lion:role`）が `OIDC_ADMIN_ROLES`（既定は `ADMIN`）に入っている人が管理者になります。

| 操作 | 利用者 | 管理者 |
|---|---|---|
| 図の閲覧・作成・編集・コピー・書き出し、読みの辞書 | ○ | ○ |
| 自分が作った図の削除 | ○ | ○ |
| ほかの人の図、作成者の記録がない図（ログインを入れる前の図）の削除 | × | ○ |

- ロールはログインしたときの値を使います。BoX3 でロールを変えたり利用を止めたりしても、このアプリには次のログイン（最長 `SESSION_HOURS` 時間後）まで反映されません
- ログアウトするのはこのアプリだけで、BoX3 のログインは残ります
- `public/` のファイル（使い方の動画と字幕）は、ログインしなくても URL を知っていれば開けます

### 環境変数（`.env.local`）

| 変数 | 既定 | 用途 |
|---|---|---|
| `LLAMA_BASE_URL` | `http://localhost:8080` | llama-server |
| `LLAMA_MODEL` | `gemma` | llama-server に渡すモデル名 |
| `LLAMA_IDLE_TIMEOUT_MS` | `120000` | トークンが届かない時間がこれを超えたら打ち切る |
| `VOICEVOX_BASE_URL` | `http://127.0.0.1:50021` | VOICEVOX エンジン。起動していなければ読み上げなしで再生する |
| `VOICEVOX_SPEAKER` | `8` | 読み上げの既定の話者（スタイル ID）。8 = 春日部つむぎ |
| `VOICEVOX_SPEAKERS` | `8,53` | 画面で選べる話者（スタイル ID のカンマ区切り）。53 = 麒ヶ島宗麟 |
| `OIDC_ISSUER` | なし | BoX3 の発行者 URL（BoX3 側の `OIDC_ISSUER` と同じ値） |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | なし | BoX3 に登録したクライアント |
| `APP_BASE_URL` | なし | このアプリを開く URL。`https://` なら Cookie に Secure を付ける |
| `OIDC_ADMIN_ROLES` | `ADMIN` | 管理者として扱う BoX3 のロール（カンマ区切り） |
| `OIDC_DISCOVERY_URL` | `{OIDC_ISSUER}/api/oidc/.well-known/openid-configuration` | discovery の場所を変えるとき |
| `OIDC_PROVIDER_NAME` | `BoX3` | ログインボタンに出す名前 |
| `SESSION_HOURS` | `8` | ログインの有効時間 |
| `AUTH_DISABLED` | なし | `true` でログインなし（手元の PC 専用。BoX3 の設定があるとき、compose の `APP_BIND` が 127.0.0.1 以外のときは無視） |
| `DATA_DIR` | `./data` | 図の保存先（SQLite の `flowline.db`） |

### 使い方の動画

## 見本の図

`samples/combined-fragments.json` は、分岐の枠（UML の複合フラグメント）の使い方を示す見本です。一覧画面の「ファイルから読み込む」で開けます。

- **alt**（場合分け）: 請求書がメールで届いたか、郵送で届いたか
- **loop**（くり返し）: 請求書に不備がある間、差し戻して出し直してもらう
- **入れ子**: くり返しの中の場合分け（不備の種類）と、さらにその中の opt（支払期日が近い場合だけ電話で急ぐ）
- **opt**（やるときだけ）: 支払額が 100 万円以上のときだけ部長の承認を取る

枠に貼った付箋（くり返しを見直す基準、「近い」の判断基準）と、手順に貼った付箋も入っています。

一覧画面のサムネイルから再生する動画は、`public/videos/` に置きます（`01-overview`・`02-drawing`・`03-nesting` の `.mp4` / `.jpg` / `.vtt`）。動画に音声はなく、アプリの再生ダイアログでは字幕（`.vtt`）を VOICEVOX で読み上げます。`.mp4` と `.jpg` はサイズが大きいので git には入れていません（字幕の `.vtt` だけ入れています）。別の PC では、配布している ZIP の中身を `public/videos/` に置いてください。Docker イメージにはビルド時に取り込まれるので、差し替えたらイメージを作り直してください。一覧は `components/ui/tutorial-videos.tsx`、動画の制作スクリプトと作り方は [`tutorial/`](tutorial/README.md) にあります。

## ディレクトリ構成

```
app/
  page.tsx            図の一覧（/）
  [slug]/page.tsx     図の編集画面（/[slug]）
  api/                図の保存・点検・業務分掌・字幕・読み上げ・ログイン
components/
  editor/             編集画面（パネル・登場人物・付箋・点検・再生）
  diagram/            図の描画（Mermaid）と書き出し
  summary/            業務分掌のダイアログ
  ui/                 小さな共通部品
lib/
  auth/               BoX3 でのログイン・セッション・権限
  model/              図のモデル（型・reducer・分岐・付箋）
  render/             Mermaid / drawio / SVG への変換
  review/             点検（規則と AI）
  summary/            業務分掌の組み立て
  preview/            流れの再生の場面と字幕
  store/              SQLite への保存
prompts/              LLM のプロンプト
samples/              読み込んで使える見本の図（grilljev-flow 形式）
tutorial/             使い方の動画の制作スクリプト（台本・撮影・組み立て）
```

## スクリプト

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバ |
| `npm run build` | 本番ビルド |
| `npm run typecheck` | 型チェック |
| `npm run lint` | ESLint |

## ライセンス

[MIT License](./LICENSE) © 2026 Takashi Matsumura
