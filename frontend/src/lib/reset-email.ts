/** ログイン画面で入れたメールアドレスを、パスワードの再設定の画面へ渡すもの。モジュールの変数で持つ
 * (`#lib/file-handoff.js` と同じ)。URL と履歴には載せない (閲覧の履歴やサーバーのログにアドレスを残さないため)。 */
let pending = '';

/** ログイン画面の欄の値を渡す。メールアドレスでないユーザーID (管理者が作ったアカウント) は、再設定の
 * 申し込みに使えないので渡さない。 */
export function setResetEmail(username: string) {
	const email = username.trim();
	pending = email.includes('@') ? email : '';
}

/** `setResetEmail` で渡した値を取り出して消す。無ければ空。 */
export function takeResetEmail(): string {
	const email = pending;
	pending = '';
	return email;
}
