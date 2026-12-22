import { connection } from "next/server";
import { requireApiUser } from "@/lib/auth/session";
import { createDiagram, listDiagrams } from "@/lib/store/diagrams";
import { parseName } from "@/lib/store/slug";

export async function GET(request: Request) {
  const auth = await requireApiUser(request, { mutating: false });
  if (auth.error) return auth.error;
  // SQLite は Next から「外のデータ」と見えないので、明示しないとビルド時の結果に固定される
  await connection();
  return Response.json({ diagrams: await listDiagrams(auth.user) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request, { mutating: true });
  if (auth.error) return auth.error;
  const body: unknown = await request.json().catch(() => null);
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const name = parseName(b.name);
  if (!name) return Response.json({ error: "業務名を入力してください（60 文字以内）" }, { status: 400 });
  const created = await createDiagram(auth.user, name);
  return Response.json({ slug: created.slug }, { status: 201 });
}
