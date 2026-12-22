import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { primaryBtn } from "@/components/ui/button-styles";
import { AUTH_DISABLED, OIDC_ENABLED, OIDC_PROVIDER_NAME } from "@/lib/auth/config";
import { getCurrentUser } from "@/lib/auth/session";
import { isValidSlug } from "@/lib/store/slug";

export const metadata: Metadata = { title: "ログイン | Flowline v2" };

const MESSAGES: Record<string, string> = {
  denied: "ログインが許可されませんでした。このアプリを使えるロールかどうかを、管理者に確認してください。",
  expired: "ログインに時間がかかりすぎたか、別の画面から始めたため、もう一度ログインしてください。",
  provider_error: "ログインを完了できませんでした。しばらくしてから、もう一度ログインしてください。",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-black/10 p-6 shadow-sm dark:border-white/15">
        <div>
          <h1 className="text-lg font-semibold">Flowline v2</h1>
          <p className="mt-1 text-sm text-zinc-500">登場人物とステップを手で並べて、業務フロー図を描く</p>
        </div>
        <Suspense fallback={<p className="text-sm text-zinc-500">読み込み中…</p>}>
          <Login searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Login({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  // 環境変数はビルド時ではなく実行時の値を使う（searchParams を待つと事前レンダリングから外れる）
  const { next, error } = await searchParams;
  const slug = isValidSlug(next) ? next : null;
  if (await getCurrentUser()) redirect(slug ? `/${slug}` : "/");

  if (AUTH_DISABLED) {
    return <p className="text-sm">ログインなしの設定（AUTH_DISABLED）のため、この PC の localhost からしか使えません。</p>;
  }
  if (!OIDC_ENABLED) {
    return (
      <p className="text-sm">
        ログインの設定がまだです。サーバの環境変数（OIDC_ISSUER・OIDC_CLIENT_ID・OIDC_CLIENT_SECRET・APP_BASE_URL）を設定してください。
      </p>
    );
  }
  const message = typeof error === "string" && Object.hasOwn(MESSAGES, error) ? MESSAGES[error] : null;
  return (
    <>
      {message && (
        <p role="alert" className="text-sm text-amber-600 dark:text-amber-400">
          {message}
        </p>
      )}
      {/* BoX3 の画面へ移るので、先読みされる Link ではなく通常のリンクにする */}
      <a href={`/api/auth/oidc/start${slug ? `?next=${slug}` : ""}`} className={primaryBtn}>
        {OIDC_PROVIDER_NAME} でログイン
      </a>
    </>
  );
}
