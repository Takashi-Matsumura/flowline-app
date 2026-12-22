import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * 保存先の SQLite（`data/flowline.db`。`DATA_DIR` で場所を変えられる。.gitignore 済み）。server 専用。
 *
 * - `diagrams`: 業務フロー図（lib/store/diagrams.ts）。`collapsed` は画面で畳んでいる枠
 *   `owner_sub` / `owner_name` は作成者（ログインを入れる前に作った図は NULL）
 * - `sessions`: ログイン中のブラウザ（lib/auth/session.ts）
 * - `readings`: 読み上げの読みの辞書（lib/store/readings.ts）。`word_key` は大文字・小文字をそろえた表記
 *
 * テーブルは起動時に `CREATE TABLE IF NOT EXISTS` で作る（マイグレーションの仕組みは持たず、足した列だけ下で足す）。
 */

let cached: DatabaseSync | null = null;

export function db(): DatabaseSync {
  if (cached) return cached;
  // DATA_DIR は実行時のデータ置き場で、バンドルに含めるものは無い。turbopack の静的解析は
  // ここを「プロジェクト全体をトレースする動的アクセス」と見なすため、明示的に対象外にする
  // （付けないと public を含む全ソースがサーバ出力に入る）。絶対パス指定を許すので cwd 配下には固定できない。
  const dir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR ?? path.join(process.cwd(), "data"));
  mkdirSync(dir, { recursive: true });
  const conn = new DatabaseSync(path.join(dir, "flowline.db"));
  conn.exec(`
    CREATE TABLE IF NOT EXISTS diagrams (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      model TEXT NOT NULL,
      collapsed TEXT NOT NULL DEFAULT '[]',
      owner_sub TEXT,
      owner_name TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      sub TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS readings (
      word_key TEXT PRIMARY KEY,
      word TEXT NOT NULL,
      reading TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  // collapsed（畳んでいる枠）と owner_*（作成者）は後から足した列。それより前に作った DB には足す
  const columns = conn.prepare("PRAGMA table_info(diagrams)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "collapsed")) {
    conn.exec(`ALTER TABLE diagrams ADD COLUMN collapsed TEXT NOT NULL DEFAULT '[]'`);
  }
  for (const name of ["owner_sub", "owner_name"]) {
    if (!columns.some((c) => c.name === name)) conn.exec(`ALTER TABLE diagrams ADD COLUMN ${name} TEXT`);
  }
  cached = conn;
  return conn;
}
