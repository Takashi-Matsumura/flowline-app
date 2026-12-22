"use client";

import { useState } from "react";
import { outlineBtn } from "@/components/ui/button-styles";

/** 一覧画面の右上。ログイン中の人と、BoX3 のロールから決まったこのアプリでの立場を出す */
export function UserMenu({
  name,
  role,
  isAdmin,
  canLogout,
}: {
  name: string;
  role: string | null;
  isAdmin: boolean;
  canLogout: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logout() {
    setBusy(true);
    setFailed(false);
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (res?.ok) {
      // 読み込み済みの図を画面やルーターのキャッシュに残さないよう、ページごと読み直す
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
      return;
    }
    setFailed(true);
    setBusy(false);
  }

  return (
    <div className="ml-auto flex min-w-0 items-center gap-2 text-sm">
      {failed && (
        <span role="alert" className="text-xs text-amber-600 dark:text-amber-400">
          ログアウトできませんでした
        </span>
      )}
      <span className="truncate" title={role ? `${name}（BoX3 のロール: ${role}）` : name}>
        {name}
      </span>
      {isAdmin && (
        <span className="shrink-0 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-xs text-sky-700 dark:border-sky-400/50 dark:bg-sky-400/10 dark:text-sky-300">
          管理者
        </span>
      )}
      {canLogout && (
        <button type="button" className={`${outlineBtn} shrink-0`} disabled={busy} onClick={() => void logout()}>
          ログアウト
        </button>
      )}
    </div>
  );
}
