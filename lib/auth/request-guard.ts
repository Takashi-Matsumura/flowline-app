import { APP_BASE_URL } from "./config";

/**
 * リクエストの送り先と送信元の検査。
 * - Host が想定外 → DNS リバインディング対策として拒否
 * - 他のサイトからの変更（Origin / Sec-Fetch-Site）→ CSRF 対策として拒否
 */

const LOCAL_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

const appUrl = parse(APP_BASE_URL);

export function isLocalHost(host: string | null): boolean {
  const url = host ? parse(`http://${host}`) : null;
  return url !== null && LOCAL_HOSTNAMES.has(url.hostname);
}

/** 問題がなければ null、拒否する場合はエラーレスポンス */
export function guardRequest(request: Request, { mutating }: { mutating: boolean }): Response | null {
  const host = (request.headers.get("host") ?? "").toLowerCase();
  if (!isLocalHost(host) && host !== appUrl?.host) {
    return Response.json({ error: "このホスト名ではアクセスできません" }, { status: 403 });
  }
  if (!mutating) return null;

  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const from = origin ? parse(origin) : null;
  // リバースプロキシが Host を書き換えていても、公開 URL からの送信は受け付ける
  const sameOrigin = from !== null && (from.host === host || from.origin === appUrl?.origin);
  // ブラウザは変更リクエストに必ずどちらかを付ける。両方ないものは送信元を確かめられないので拒否する
  const ok = origin ? sameOrigin && (!site || site === "same-origin") : site === "same-origin";
  return ok ? null : Response.json({ error: "他のサイトからの送信は受け付けません" }, { status: 403 });
}
