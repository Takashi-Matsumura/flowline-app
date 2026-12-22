import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import { APP_BASE_URL, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_DISCOVERY_URL, OIDC_ISSUER } from "./config";

/**
 * BoX3 を OpenID Connect Provider とするログイン（Authorization Code + PKCE）。server 専用。
 * 外部のライブラリを使わず、node:crypto で ID トークンの署名（RS256）を検証する。
 */

export const OIDC_CALLBACK_PATH = "/api/auth/oidc/callback";
/** localhost では Cookie がポートをまたいで共有されるので、ほかのアプリと重ならない名前にする */
export const OIDC_FLOW_COOKIE = "flowline_oidc";
/** BoX3 でのログインにかけてよい時間（秒） */
export const OIDC_FLOW_SECONDS = 600;

const redirectUri = () => `${APP_BASE_URL}${OIDC_CALLBACK_PATH}`;

export class OidcError extends Error {
  constructor(
    readonly code: "provider_error" | "invalid_token" | "state_mismatch",
    message: string,
  ) {
    super(message);
  }
}

type Discovery = { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string };
type Jwk = JsonWebKey & { kid?: string; use?: string };

const CACHE_MS = 10 * 60_000;
let discoveryCache: { value: Discovery; at: number } | null = null;
let jwksCache: { value: Jwk[]; at: number } | null = null;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  // 転送には従わない（ログイン画面などへ転送されて HTML を JSON として読むのを防ぐ）
  const res = await fetch(url, { ...init, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new OidcError("provider_error", `${url}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function discovery(): Promise<Discovery> {
  if (discoveryCache && Date.now() - discoveryCache.at < CACHE_MS) return discoveryCache.value;
  const value = await fetchJson<Discovery>(OIDC_DISCOVERY_URL);
  if (value.issuer?.replace(/\/+$/, "") !== OIDC_ISSUER) {
    throw new OidcError("provider_error", "discovery の issuer が OIDC_ISSUER と一致しません");
  }
  discoveryCache = { value, at: Date.now() };
  return value;
}

async function jwks(force = false): Promise<Jwk[]> {
  if (!force && jwksCache && Date.now() - jwksCache.at < CACHE_MS) return jwksCache.value;
  const { keys } = await fetchJson<{ keys: Jwk[] }>((await discovery()).jwks_uri);
  jwksCache = { value: keys, at: Date.now() };
  return keys;
}

const token = () => randomBytes(32).toString("base64url");

type Flow = { state: string; nonce: string; verifier: string; next: string | null };

/** ログイン開始。BoX3 への転送先と、戻ってきたときに照合する値（Cookie に保存する）を返す */
export async function beginLogin(next: string | null): Promise<{ url: string; flow: string }> {
  const d = await discovery();
  const flow: Flow = { state: token(), nonce: token(), verifier: token(), next };
  const url = new URL(d.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: OIDC_CLIENT_ID,
    redirect_uri: redirectUri(),
    // lion:role は profile スコープで返ってくる
    scope: "openid profile email",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), flow: JSON.stringify(flow) };
}

function parseFlow(cookie: string | undefined): Flow {
  try {
    const f = JSON.parse(cookie ?? "") as Partial<Flow>;
    if (typeof f.state === "string" && typeof f.nonce === "string" && typeof f.verifier === "string") {
      return { state: f.state, nonce: f.nonce, verifier: f.verifier, next: typeof f.next === "string" ? f.next : null };
    }
  } catch {
    // 下でエラーにする
  }
  throw new OidcError("state_mismatch", "ログインの開始情報がありません");
}

export type OidcIdentity = { sub: string; name: string; role: string | null };

/** BoX3 から戻ってきたときの処理。認可コードを ID トークンに換え、検証して本人の情報を返す */
export async function finishLogin(
  params: URLSearchParams,
  flowCookie: string | undefined,
): Promise<{ identity: OidcIdentity; next: string | null }> {
  const flow = parseFlow(flowCookie);
  if (params.get("state") !== flow.state) throw new OidcError("state_mismatch", "state が一致しません");
  const code = params.get("code");
  if (!code) throw new OidcError("provider_error", "認可コードがありません");

  const basic = `${encodeURIComponent(OIDC_CLIENT_ID)}:${encodeURIComponent(OIDC_CLIENT_SECRET)}`;
  const res = await fetchJson<{ id_token?: string }>((await discovery()).token_endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(basic).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: flow.verifier,
    }),
  });
  if (!res.id_token) throw new OidcError("invalid_token", "ID トークンがありません");

  const claims = await verifyIdToken(res.id_token, flow.nonce);
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    identity: {
      sub: claims.sub,
      name: (text(claims.name) ?? text(claims.email) ?? claims.sub).slice(0, 100),
      role: text(claims["lion:role"]),
    },
    next: flow.next,
  };
}

type Claims = Record<string, unknown> & { sub: string };

async function verifyIdToken(idToken: string, nonce: string): Promise<Claims> {
  const fail = (message: string) => new OidcError("invalid_token", message);
  const parts = idToken.split(".");
  if (parts.length !== 3) throw fail("ID トークンの形式が違います");
  const [h, p, s] = parts;
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  } catch {
    throw fail("ID トークンを読み取れません");
  }
  // 署名方式はトークンの言い値に従わず、RS256 だけを受け付ける
  if (header.alg !== "RS256") throw fail(`署名方式 ${header.alg} は受け付けません`);

  const pick = (keys: Jwk[]) =>
    keys.find((k) => k.kty === "RSA" && (!header.kid || k.kid === header.kid) && (!k.use || k.use === "sig"));
  // 鍵の入れ替えに備え、見つからなければ取り直す
  const jwk = pick(await jwks()) ?? pick(await jwks(true));
  if (!jwk) throw fail("署名の鍵が見つかりません");
  const key = createPublicKey({ key: jwk, format: "jwk" });
  if (!verify("RSA-SHA256", Buffer.from(`${h}.${p}`), key, Buffer.from(s, "base64url"))) {
    throw fail("署名が正しくありません");
  }

  const now = Math.floor(Date.now() / 1000);
  const skew = 60;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (typeof claims.iss !== "string" || claims.iss.replace(/\/+$/, "") !== OIDC_ISSUER) throw fail("発行者が違います");
  if (!aud.includes(OIDC_CLIENT_ID)) throw fail("宛先が違います");
  if (aud.length > 1 && claims.azp !== OIDC_CLIENT_ID) throw fail("azp が違います");
  if (typeof claims.exp !== "number" || claims.exp + skew < now) throw fail("有効期限が切れています");
  if (typeof claims.iat === "number" && claims.iat - skew > now) throw fail("発行時刻が未来です");
  if (claims.nonce !== nonce) throw fail("nonce が一致しません");
  if (typeof claims.sub !== "string" || !claims.sub) throw fail("sub がありません");
  return claims as Claims;
}
