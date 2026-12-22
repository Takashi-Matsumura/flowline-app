/** ログイン中の人。画面からも読むので、server 専用のものを import しない。 */
export type CurrentUser = {
  /** BoX3 の利用者 ID（ID トークンの sub）。図の作成者の記録に使う */
  sub: string;
  name: string;
  /** BoX3 のロール（`lion:role`）。返ってこなければ null */
  role: string | null;
  /** このアプリの管理者か。BoX3 のロールだけで決まり、このアプリでは設定できない */
  isAdmin: boolean;
};

/** 図を削除できるのは作成者と管理者。作成者の記録がない図（ログインを入れる前の図）は管理者だけ */
export function canDelete(user: CurrentUser, ownerSub: string | null): boolean {
  return user.isAdmin || (ownerSub !== null && ownerSub === user.sub);
}
