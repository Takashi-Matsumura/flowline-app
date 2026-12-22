import { createHash, randomBytes } from "node:crypto";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/store/db";
import { ADMIN_ROLES, AUTH_DISABLED, COOKIE_SECURE, SESSION_HOURS } from "./config";
import type { OidcIdentity } from "./oidc";
import { guardRequest, isLocalHost } from "./request-guard";
import type { CurrentUser } from "./user";

/**
 * ログインの状態（SQLite の `sessions` テーブル）。server 専用。
 *
 * このアプリは利用者の台帳を持たない。名前とロールは、ログインしたときに BoX3 が返した値をセッションに写すだけで、
 * 管理者かどうかもそのロールから決める。Cookie には乱数だけを入れ、DB にはそのハッシュを置く。
 */

const COOKIE_NAME = COOKIE_SECURE ? "__Host-flowline_sid" : "flowline_sid";

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

const LOCAL_USER: CurrentUser = { sub: "local", name: "ログインなし（ローカル）", role: null, isAdmin: true };

export async function createSession({ sub, name, role }: OidcIdentity): Promise<void> {
  const jar = await cookies();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
  const token = randomBytes(32).toString("base64url");
  const conn = db();
  conn.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now.toISOString());
  // 同じブラウザで前に使っていたセッションは残さない
  const old = jar.get(COOKIE_NAME)?.value;
  if (old) conn.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashOf(old));
  conn
    .prepare("INSERT INTO sessions (token_hash, sub, name, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(hashOf(token), sub, name, role, now.toISOString(), expires.toISOString());
  jar.set(COOKIE_NAME, token, { httpOnly: true, secure: COOKIE_SECURE, sameSite: "lax", path: "/", expires });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashOf(token));
  // __Host- の Cookie は、Secure と Path を付けないとブラウザが消してくれない
  jar.set(COOKIE_NAME, "", { httpOnly: true, secure: COOKIE_SECURE, sameSite: "lax", path: "/", maxAge: 0 });
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  if (AUTH_DISABLED) return isLocalHost((await headers()).get("host")) ? LOCAL_USER : null;
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  // ここから先は現在時刻と SQLite を読むので、事前レンダリングの対象から外す
  await io();
  const row = db()
    .prepare("SELECT sub, name, role FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .get(hashOf(token), new Date().toISOString()) as { sub: string; name: string; role: string | null } | undefined;
  if (!row) return null;
  return { sub: row.sub, name: row.name, role: row.role, isAdmin: row.role !== null && ADMIN_ROLES.includes(row.role) };
}

/** ページ用。未ログインならログイン画面へ移す。`slug` を渡すと、ログインしたあとその図に戻る */
export async function requirePageUser(slug?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(slug ? `/login?next=${encodeURIComponent(slug)}` : "/login");
  return user;
}

/** API 用。送信元の検査とログインの確認をまとめて行う。だめなら error にレスポンスが入る */
export async function requireApiUser(
  request: Request,
  { mutating }: { mutating: boolean },
): Promise<{ user: CurrentUser; error?: undefined } | { user?: undefined; error: Response }> {
  const rejected = guardRequest(request, { mutating });
  if (rejected) return { error: rejected };
  const user = await getCurrentUser();
  if (!user) return { error: Response.json({ error: "ログインの期限が切れました。ログインし直してください" }, { status: 401 }) };
  return { user };
}
