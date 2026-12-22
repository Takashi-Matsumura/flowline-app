import { cookies } from "next/headers";
import { APP_BASE_URL, OIDC_ENABLED } from "@/lib/auth/config";
import { finishLogin, OIDC_CALLBACK_PATH, OIDC_FLOW_COOKIE, OidcError } from "@/lib/auth/oidc";
import { guardRequest } from "@/lib/auth/request-guard";
import { createSession } from "@/lib/auth/session";
import { isValidSlug } from "@/lib/store/slug";

const seeOther = (location: string) => new Response(null, { status: 303, headers: { location } });
const toLogin = (reason: string) => seeOther(`${APP_BASE_URL}/login?error=${reason}`);

/** BoX3 からの戻り先。本人を確かめてログインさせる。誰が使えるかは BoX3 のクライアント設定（許可ロール）で決まる */
export async function GET(request: Request) {
  const rejected = guardRequest(request, { mutating: false });
  if (rejected) return rejected;
  if (!OIDC_ENABLED) return seeOther("/login");

  const jar = await cookies();
  const flow = jar.get(OIDC_FLOW_COOKIE)?.value;
  jar.delete({ name: OIDC_FLOW_COOKIE, path: OIDC_CALLBACK_PATH });

  const params = new URL(request.url).searchParams;
  const error = params.get("error");
  // 許可ロールに入っていない・同意しなかった → access_denied。それ以外は BoX3 側の不調や設定の誤り
  if (error === "access_denied") return toLogin("denied");
  if (error) {
    console.error("[oidc] provider returned error:", JSON.stringify(error.slice(0, 100)));
    return toLogin("provider_error");
  }

  try {
    const { identity, next } = await finishLogin(params, flow);
    await createSession(identity);
    return seeOther(`${APP_BASE_URL}/${isValidSlug(next) ? next : ""}`);
  } catch (e) {
    console.error("[oidc] callback failed:", e instanceof Error ? e.message : e);
    return toLogin(e instanceof OidcError && e.code === "state_mismatch" ? "expired" : "provider_error");
  }
}
