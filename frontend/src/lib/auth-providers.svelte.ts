import { type AuthProviders, fetchAuthProviders, type LoadFailure } from '#lib/auth.js';

/** 使えるログイン方式が分かるまで中身を出さない画面 (ログイン・サインアップ) の、問い合わせの状態。 */
export class AuthProvidersState {
	/** 使えるログイン方式・サインアップの有無。`null` は問い合わせ中。 */
	providers = $state<AuthProviders | null>(null);
	/** 使えるログイン方式を問い合わせられなかった理由。あれば画面の代わりに「再試行」を出す。 */
	failure = $state<LoadFailure | null>(null);

	load = async () => {
		const result = await fetchAuthProviders();
		if (!result.ok) {
			this.failure = result.failure;
			return;
		}
		this.failure = null;
		this.providers = result.data;
	};
}
