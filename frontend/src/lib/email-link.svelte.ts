import { page } from '$app/state';
import type { ApiFailure } from '#lib/api/errors.js';
import { isEmailLinkUsable } from '#lib/auth.js';

/** メールのリンクの URL に載っているもの。画面を開いたときに1度だけ読む (その画面の間は変わらない)。 */
export function emailLinkParams(): {
	/** リンクのトークン。リンクから開いていなければ `null`。 */
	token: string | null;
	/** アプリから申し込んだリンクか (`app=1`)。済んだらウェブの画面へ進まず、アプリへ戻す。 */
	fromApp: boolean;
} {
	const params = page.url.searchParams;
	return { token: params.get('token'), fromApp: params.get('app') === '1' };
}

/** メールのリンクから開いてパスワードを決める画面 (サインアップの仕上げ・再設定) の、リンクの状態。 */
export class EmailLinkState {
	readonly token: string | null;
	readonly fromApp: boolean;
	/** リンクがまだ使えるか。`null` は問い合わせ中 (リンクから開いたときだけ使う)。 */
	usable = $state<boolean | null>(null);

	#purpose: Parameters<typeof isEmailLinkUsable>[0];

	constructor(purpose: Parameters<typeof isEmailLinkUsable>[0]) {
		this.#purpose = purpose;
		({ token: this.token, fromApp: this.fromApp } = emailLinkParams());
	}

	/** リンクがまだ使えるかを問い合わせる。画面を開いたときに呼ぶ。 */
	check = async () => {
		if (this.token !== null) this.usable = await isEmailLinkUsable(this.#purpose, this.token);
	};

	/** 送信の失敗がリンクの期限切れなら、使えないリンクにして `true` を返す。入力している間に期限が切れても、
	 * 開いたときと同じく申し込み直す先へ導くため。 */
	expireOn(failure: ApiFailure): boolean {
		if (failure.code !== 'invalid_email_token') return false;
		this.usable = false;
		return true;
	}
}
