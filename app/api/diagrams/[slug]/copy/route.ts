import { requireApiUser } from "@/lib/auth/session";
import { duplicateDiagram } from "@/lib/store/diagrams";
import { toDiagramMeta } from "@/lib/store/diagram-types";

type Ctx = { params: Promise<{ slug: string }> };

/** 保存済みの図のコピーを作る（一覧の「コピー」）。作った図の一覧用の情報を返す */
export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireApiUser(request, { mutating: true });
  if (auth.error) return auth.error;
  const { slug } = await params;
  const copied = await duplicateDiagram(auth.user, slug);
  if (!copied) return Response.json({ error: "図が見つかりません" }, { status: 404 });
  return Response.json({ diagram: toDiagramMeta(copied, auth.user) }, { status: 201 });
}
