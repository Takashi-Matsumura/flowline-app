import { cookies } from "next/headers";
import { APP_BASE_URL, COOKIE_SECURE, OIDC_ENABLED } from "@/lib/auth/config";
import { beginLogin, OIDC_CALLBACK_PATH, OIDC_FLOW_COOKIE, OIDC_FLOW_SECONDS } from "@/lib/auth/oidc";
import { guardRequest } from "@/lib/auth/request-guard";
import { isValidSlug } from "@/lib/store/slug";

// Response.redirect はヘッダを変えられず、cookies() で設定した Cookie を載せられないので自前で組み立てる
const seeOther = (location: string) => new Response(null, { status: 303, headers: { location } });

/** 「BoX3 でログイン」。照合用の値を Cookie に入れて BoX3 へ転送する */
export async function GET(request: Request) {
  const rejected = guardRequest(request, { mutating: false });
  if (rejected) return rejected;
  if (!OIDC_ENABLED) return seeOther("/login");

  const params = new URL(request.url).searchParams;
  const slug = params.get("next");
  const next = isValidSlug(slug) ? slug : null;

  // localhost と 127.0.0.1 のように公開 URL と違うホストで開いていると、Cookie が戻り先に届かない。
  // 公開 URL で始め直す（プロキシが Host を書き換える環境でくり返さないよう、1 回だけ）
  if (request.headers.get("host")?.toLowerCase() !== new URL(APP_BASE_URL).host && !params.has("canonical")) {
    const q = new URLSearchParams({ canonical: "1", ...(next ? { next } : {}) });
    return seeOther(`${APP_BASE_URL}/api/auth/oidc/start?${q}`);
  }

  try {
    const { url, flow } = await beginLogin(next);
    (await cookies()).set(OIDC_FLOW_COOKIE, flow, {
      httpOnly: true,
      secure: COOKIE_SECURE,
      // BoX3 からの戻り（別サイトからの GET）でも送られるよう lax にする
      sameSite: "lax",
      path: OIDC_CALLBACK_PATH,
      maxAge: OIDC_FLOW_SECONDS,
    });
    return seeOther(url);
  } catch (e) {
    console.error("[oidc] start failed:", e instanceof Error ? e.message : e);
    return seeOther(`${APP_BASE_URL}/login?error=provider_error`);
  }
}
