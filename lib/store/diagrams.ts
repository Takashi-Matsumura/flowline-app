import { canDelete, type CurrentUser } from "@/lib/auth/user";
import { emptyModel } from "@/lib/model/reducer";
import type { FlowModel } from "@/lib/model/types";
import { isFlowModel } from "@/lib/model/guard";
import { db } from "./db";
import { isValidSlug, MAX_NAME_CHARS, newSlug } from "./slug";
import { parseCollapsed, toDiagramMeta, type DiagramFile, type DiagramMeta, type DiagramPatch } from "./diagram-types";

/**
 * 業務フロー図の保存（SQLite の `diagrams` テーブル）。server 専用。
 * 1 行 1 図。`model` は JSON テキストのまま持つ（sessions と同じ考え方）。
 */

type Row = {
  slug: string;
  name: string;
  created_at: string;
  updated_at: string;
  model: string;
  collapsed: string;
  owner_sub: string | null;
  owner_name: string | null;
};

/** 行 → DiagramFile。JSON が壊れている・形が合わない行は null（壊れた図は飛ばす）。 */
function rowToFile(row: Row): DiagramFile | null {
  try {
    const model: unknown = JSON.parse(row.model);
    if (!isFlowModel(model)) return null;
    return {
      slug: row.slug,
      name: row.name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      model,
      collapsed: readCollapsed(row.collapsed),
      owner: row.owner_sub === null ? null : { sub: row.owner_sub, name: row.owner_name ?? "" },
    };
  } catch {
    return null;
  }
}

/** 畳んでいる枠の列。壊れていても図は開けるよう、何も畳んでいないことにする */
function readCollapsed(text: string): string[] {
  try {
    return parseCollapsed(JSON.parse(text)) ?? [];
  } catch {
    return [];
  }
}

/** 新しい slug で 1 行足す。model は呼び出し側が作る（作った時刻を受け取る）。作成者は user になる */
function insertDiagram(
  user: CurrentUser,
  name: string,
  makeModel: (at: string) => FlowModel,
  collapsed: string[] = [],
): DiagramFile {
  const owner = { sub: user.sub, name: user.name };
  const at = new Date().toISOString();
  const conn = db();
  // 同じ秒に作っても衝突しないよう、存在しない slug が出るまで引き直す
  for (let i = 0; i < 5; i += 1) {
    const slug = newSlug(new Date());
    if (conn.prepare("SELECT 1 FROM diagrams WHERE slug = ?").get(slug)) continue;
    const file: DiagramFile = { slug, name, createdAt: at, updatedAt: at, model: makeModel(at), collapsed, owner };
    conn
      .prepare(
        `INSERT INTO diagrams (slug, name, created_at, updated_at, model, collapsed, owner_sub, owner_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        file.slug,
        file.name,
        file.createdAt,
        file.updatedAt,
        JSON.stringify(file.model),
        JSON.stringify(collapsed),
        owner.sub,
        owner.name,
      );
    return file;
  }
  throw new Error("図の id を作れませんでした");
}

export async function createDiagram(user: CurrentUser, name: string): Promise<DiagramFile> {
  return insertDiagram(user, name, (at) => emptyModel({ title: name }, at));
}

/**
 * 保存済みの図のコピーを作る。名前は「〇〇のコピー」（すでにあれば「〇〇のコピー 2」…）。
 * 中身（登場人物・ステップ・分岐）と畳んでいる枠はそのまま写し、業務名（model.scope.title）だけ新しい名前に揃える。
 */
export async function duplicateDiagram(user: CurrentUser, slug: unknown): Promise<DiagramFile | null> {
  const source = await readDiagram(slug);
  if (!source) return null;
  const taken = new Set((db().prepare("SELECT name FROM diagrams").all() as { name: string }[]).map((r) => r.name));
  let name = "";
  for (let n = 1; name === "" || taken.has(name); n += 1) {
    const suffix = n === 1 ? "のコピー" : `のコピー ${n}`;
    name = source.name.slice(0, MAX_NAME_CHARS - suffix.length) + suffix;
  }
  const model = structuredClone(source.model);
  return insertDiagram(user, name, () => ({ ...model, scope: { ...model.scope, title: name } }), source.collapsed);
}

/** 書き出したファイルから読み込んだモデルで、新しい図を作る。業務名（model.scope.title）は name に揃える */
export async function importDiagram(user: CurrentUser, name: string, model: FlowModel): Promise<DiagramFile> {
  return insertDiagram(user, name, (at) => ({ ...model, scope: { ...model.scope, title: name }, updatedAt: at }));
}

export async function readDiagram(slug: unknown): Promise<DiagramFile | null> {
  if (!isValidSlug(slug)) return null;
  const row = db().prepare("SELECT * FROM diagrams WHERE slug = ?").get(slug) as Row | undefined;
  return row ? rowToFile(row) : null;
}

/** 図を保存する。存在しない図には保存しない。 */
export async function saveDiagram(slug: unknown, patch: DiagramPatch): Promise<DiagramFile | null> {
  if (!isValidSlug(slug)) return null;
  const current = await readDiagram(slug);
  if (!current) return null;
  const next: DiagramFile = { ...current, model: patch.model, updatedAt: new Date().toISOString() };
  db()
    .prepare(`UPDATE diagrams SET updated_at = ?, model = ? WHERE slug = ?`)
    .run(next.updatedAt, JSON.stringify(next.model), slug);
  return next;
}

/**
 * 畳んでいる枠を保存する。見え方だけの変更なので、更新日時（一覧の並び順）は変えない。
 * 図が無ければ false。
 */
export async function saveCollapsed(slug: unknown, collapsed: string[]): Promise<boolean> {
  if (!isValidSlug(slug)) return false;
  const result = db().prepare("UPDATE diagrams SET collapsed = ? WHERE slug = ?").run(JSON.stringify(collapsed), slug);
  return result.changes > 0;
}

/** 図の名前を変える。業務名（model.scope.title）も揃える。 */
export async function renameDiagram(slug: unknown, name: string): Promise<DiagramFile | null> {
  if (!isValidSlug(slug)) return null;
  const current = await readDiagram(slug);
  if (!current) return null;
  const next: DiagramFile = {
    ...current,
    name,
    model: { ...current.model, scope: { ...current.model.scope, title: name } },
    updatedAt: new Date().toISOString(),
  };
  db()
    .prepare(`UPDATE diagrams SET name = ?, model = ?, updated_at = ? WHERE slug = ?`)
    .run(name, JSON.stringify(next.model), next.updatedAt, slug);
  return next;
}

/** 一覧（更新の新しい順）。壊れた図は飛ばす。 */
export async function listDiagrams(user: CurrentUser): Promise<DiagramMeta[]> {
  const rows = db().prepare("SELECT * FROM diagrams").all() as Row[];
  const metas: DiagramMeta[] = [];
  for (const row of rows) {
    const file = rowToFile(row);
    if (file) metas.push(toDiagramMeta(file, user));
  }
  return metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** 図を削除する。できるのは作成者と管理者だけ（lib/auth/user.ts の canDelete） */
export async function deleteDiagram(user: CurrentUser, slug: unknown): Promise<"deleted" | "not_found" | "forbidden"> {
  if (!isValidSlug(slug)) return "not_found";
  const row = db().prepare("SELECT owner_sub FROM diagrams WHERE slug = ?").get(slug) as
    | { owner_sub: string | null }
    | undefined;
  if (!row) return "not_found";
  if (!canDelete(user, row.owner_sub)) return "forbidden";
  return db().prepare("DELETE FROM diagrams WHERE slug = ?").run(slug).changes > 0 ? "deleted" : "not_found";
}
