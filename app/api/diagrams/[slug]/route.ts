import { requireApiUser } from "@/lib/auth/session";
import { deleteDiagram, readDiagram, renameDiagram, saveDiagram } from "@/lib/store/diagrams";
import { parseDiagramPatch } from "@/lib/store/diagram-types";
import { parseName } from "@/lib/store/slug";

/** 保存本体の上限。 */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const auth = await requireApiUser(request, { mutating: false });
  if (auth.error) return auth.error;
  const { slug } = await params;
  const file = await readDiagram(slug);
  if (!file) return Response.json({ error: "図が見つかりません" }, { status: 404 });
  // 作成者の BoX3 の ID は画面で使わないので出さない
  const { owner, ...rest } = file;
  return Response.json({ ...rest, ownerName: owner?.name ?? null }, { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request, { params }: Ctx) {
  const auth = await requireApiUser(request, { mutating: true });
  if (auth.error) return auth.error;
  const { slug } = await params;
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return Response.json({ error: "大きすぎます" }, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return Response.json({ error: "大きすぎます" }, { status: 413 });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // 下で 400
  }
  const patch = parseDiagramPatch(body);
  if (!patch) return Response.json({ error: "保存内容の形式が正しくありません" }, { status: 400 });
  const saved = await saveDiagram(slug, patch);
  if (!saved) return Response.json({ error: "図が見つかりません" }, { status: 404 });
  return Response.json({ updatedAt: saved.updatedAt });
}

/** 図の名前（＝業務名）だけを変える。 */
export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireApiUser(request, { mutating: true });
  if (auth.error) return auth.error;
  const { slug } = await params;
  const body: unknown = await request.json().catch(() => null);
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const name = parseName(b.name);
  if (!name) return Response.json({ error: "業務名を入力してください（60 文字以内）" }, { status: 400 });
  const renamed = await renameDiagram(slug, name);
  if (!renamed) return Response.json({ error: "図が見つかりません" }, { status: 404 });
  return Response.json({ name: renamed.name, updatedAt: renamed.updatedAt });
}

export async function DELETE(request: Request, { params }: Ctx) {
  const auth = await requireApiUser(request, { mutating: true });
  if (auth.error) return auth.error;
  const { slug } = await params;
  const result = await deleteDiagram(auth.user, slug);
  if (result === "not_found") return Response.json({ error: "図が見つかりません" }, { status: 404 });
  if (result === "forbidden") {
    return Response.json({ error: "この図を削除できるのは、作成者と管理者だけです" }, { status: 403 });
  }
  return new Response(null, { status: 204 });
}
