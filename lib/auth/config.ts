/**
 * ログインの設定。すべて環境変数で決める。server 専用。
 *
 * OIDC_ISSUER / OIDC_CLIENT_ID / OIDC_CLIENT_SECRET / APP_BASE_URL の 4 つがそろうと BoX3 でログインできる。
 * そろっていなければ誰も入れない（設定し忘れたまま公開しても、図が見えてしまわないようにする）。
 */

const trimUrl = (v: string | undefined) => (v ?? "").trim().replace(/\/+$/, "");

/** BoX3 の発行者 URL（BoX3 側の OIDC_ISSUER と同じ値） */
export const OIDC_ISSUER = trimUrl(process.env.OIDC_ISSUER);
/** BoX3 は issuer が URL のルートでも、discovery を /api/oidc の下に置いている */
export const OIDC_DISCOVERY_URL =
  process.env.OIDC_DISCOVERY_URL?.trim() || `${OIDC_ISSUER}/api/oidc/.well-known/openid-configuration`;
export const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID?.trim() ?? "";
export const OIDC_CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET?.trim() ?? "";
/** 画面に出すログイン先の名前 */
export const OIDC_PROVIDER_NAME = process.env.OIDC_PROVIDER_NAME?.trim() || "BoX3";

/** このアプリの公開 URL。BoX3 からの戻り先を組み立てる（Host ヘッダは信用しない） */
export const APP_BASE_URL = trimUrl(process.env.APP_BASE_URL);

export const OIDC_ENABLED = Boolean(OIDC_ISSUER && OIDC_CLIENT_ID && OIDC_CLIENT_SECRET && APP_BASE_URL);

/** compose がポートを公開する先（APP_BIND）。コンテナの外で動かすときは未設定 */
const LOOPBACK_ONLY = ["", "127.0.0.1", "localhost", "::1", "[::1]"].includes(process.env.APP_BIND?.trim() ?? "");

/**
 * 手元の PC だけで使うときの「ログインなし」。
 * ほかの端末を締め出すのは待ち受け先（package.json の -H 127.0.0.1、compose の APP_BIND）で、Host ヘッダは偽れるので
 * 頼らない（session.ts の Host の検査は DNS リバインディング対策）。compose で外に公開しているときは無視する。
 * BoX3 の設定があれば無視する（消し忘れたまま、Host を書き換えるプロキシの裏で公開しても開放されないように）
 */
export const AUTH_DISABLED = process.env.AUTH_DISABLED === "true" && !OIDC_ENABLED && LOOPBACK_ONLY;

/** このアプリの管理者として扱う BoX3 のロール（`lion:role`） */
export const ADMIN_ROLES = (process.env.OIDC_ADMIN_ROLES?.trim() || "ADMIN")
  .split(",")
  .map((r) => r.trim())
  .filter(Boolean);

const hours = Number(process.env.SESSION_HOURS);
/** ログインの有効時間。BoX3 でのロール変更や退職は次のログインまで反映されないので、長くしすぎない */
export const SESSION_HOURS = Number.isFinite(hours) && hours > 0 ? hours : 8;

/** HTTPS で公開しているときだけ Cookie に Secure を付ける */
export const COOKIE_SECURE = APP_BASE_URL.startsWith("https://");
