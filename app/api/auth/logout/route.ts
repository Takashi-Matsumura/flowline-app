import { guardRequest } from "@/lib/auth/request-guard";
import { destroySession } from "@/lib/auth/session";

/** このアプリからログアウトする。BoX3 のログインはそのまま残る */
export async function POST(request: Request) {
  const rejected = guardRequest(request, { mutating: true });
  if (rejected) return rejected;
  await destroySession();
  return new Response(null, { status: 204 });
}
