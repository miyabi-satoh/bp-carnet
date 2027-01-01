import { createHandoff } from '#lib/handoff.js';

/** ログイン画面で入れたメールアドレスを、パスワードの再設定の画面へ渡すもの。URL と履歴には載せない
 * (閲覧の履歴やサーバーのログにアドレスを残さないため)。 */
const handoff = createHandoff<string>();

/** ログイン画面の欄の値を渡す。メールアドレスでないユーザーID (管理者が作ったアカウント) は、再設定の
 * 申し込みに使えないので渡さない。 */
export function setResetEmail(username: string) {
	const email = username.trim();
	handoff.set(email.includes('@') ? email : '');
}

/** `setResetEmail` で渡した値を取り出して消す。無ければ空。 */
export function takeResetEmail(): string {
	return handoff.take() ?? '';
}
