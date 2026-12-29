// ログインの方法の問い合わせ (`/auth/providers`) の応答を差し替える。e2e の backend は LINE・Google・Apple を
// 使わない構成なので、使う構成の画面はこれで確かめる。
// 仕様書のスクリーンショット (scripts/shots.ts) も使い、Node で直接読むので、相対 import は `.ts` まで書く。
import type { BrowserContext, Page } from '@playwright/test';
import type { components } from '../src/lib/api/schema.d.ts';
import { errorResponse, fetchRoute } from './helpers.ts';

type AuthProvidersResponse = components['schemas']['AuthProvidersResponse'];

/** LINE・Google・Apple のログインを出す、本番の構成。オープンβの表示は使う側で足す。 */
export const ALL_AUTH_PROVIDERS = {
	googleEnabled: true,
	lineEnabled: true,
	appleEnabled: true
} satisfies Partial<AuthProvidersResponse>;

/**
 * `overrides` に無い項目は、どの方法も使わない構成 (β表示も出さない) で答える。ページを開く前に呼ぶ。
 * 別のタブにも効かせたいときは、`page` ではなくコンテキストを渡す。
 */
export async function mockAuthProviders(
	target: Page | BrowserContext,
	overrides: Partial<AuthProvidersResponse>
): Promise<void> {
	const body: AuthProvidersResponse = {
		googleEnabled: false,
		lineEnabled: false,
		appleEnabled: false,
		appleAppEnabled: false,
		termsVersion: '1',
		betaNotice: false,
		contactUrl: 'https://example.com/contact/',
		introUrl: '',
		cloudflareAnalyticsToken: '',
		...overrides
	};
	await target.route('**/api/v1/auth/providers', (route) => route.fulfill({ json: body }));
}

/** メールのリンクが使えるかの問い合わせ (`POST /auth/{purpose}/check`) に「使える」(204) と答える。 */
export async function mockEmailLinkUsable(
	page: Page,
	purpose: 'signup' | 'password-reset'
): Promise<void> {
	await page.route(`**/api/v1/auth/${purpose}/check`, (route) => route.fulfill({ status: 204 }));
}

type MeResponse = components['schemas']['MeResponse'];

/**
 * ログイン中ユーザーの応答 (`/auth/me`) の連携とパスワードの有無を差し替え、連携の解除
 * (`DELETE /account/identities/{provider}`) に答える。e2e の backend は LINE・Google・Apple でログインできない
 * ため、連携のある状態はこれで作る。ページを開く前に呼ぶ。
 * 解除は、ログイン方法が残らなければサーバーと同じく 409 で断り、残れば連携を外す (本当の判定は
 * backend の結合テスト、tests/api/)。`unlinkRequests` に、受けた解除の提供元が並ぶ。
 */
export async function mockLinkedProviders(
	page: Page,
	initial: { passwordUsable: boolean; linkedProviders: MeResponse['linkedProviders'] }
): Promise<{ unlinkRequests: string[] }> {
	const { passwordUsable } = initial;
	let { linkedProviders } = initial;
	const unlinkRequests: string[] = [];
	await page.route('**/api/v1/auth/me', async (route) => {
		const response = await fetchRoute(route);
		const me: MeResponse = await response.json();
		await route.fulfill({ response, json: { ...me, passwordUsable, linkedProviders } });
	});
	await page.route('**/api/v1/account/identities/*', async (route) => {
		const provider = route
			.request()
			.url()
			.split('/')
			.pop() as MeResponse['linkedProviders'][number];
		unlinkRequests.push(provider);
		if (!passwordUsable && linkedProviders.length < 2) {
			await route.fulfill(errorResponse(409, 'cannot_unlink_last_login_method'));
			return;
		}
		linkedProviders = linkedProviders.filter((p) => p !== provider);
		await route.fulfill({ status: 204 });
	});
	return { unlinkRequests };
}

type AdminVerificationStatus = components['schemas']['AdminVerificationStatus'];

/**
 * 管理画面の確認コードの状態 (`GET /admin/verification`) を差し替え、照合 (`POST`) に答える。e2e の backend は
 * 確認コードを求めない構成 (`ADMIN_TOTP_KEY` が無い) なので、求める構成の画面はこれで作る。ページを開く前に呼ぶ。
 * 照合は `validCode` だけを通す (本当の照合は backend の結合テスト、tests/api/admin_verification.rs)。
 */
export async function mockAdminVerification(
	page: Page,
	status: Omit<AdminVerificationStatus, 'required'>,
	validCode: string
): Promise<void> {
	await page.route('**/api/v1/admin/verification', async (route) => {
		if (route.request().method() === 'GET') {
			return route.fulfill({ json: { required: true, ...status } });
		}
		const { code } = route.request().postDataJSON() as { code: string };
		if (code === validCode) return route.fulfill({ status: 204 });
		return route.fulfill(errorResponse(400, 'invalid_admin_code'));
	});
}

/** ログイン方法の問い合わせに失敗する。 */
export async function mockAuthProvidersUnavailable(page: Page): Promise<void> {
	await page.route('**/api/v1/auth/providers', (route) => route.fulfill({ status: 503 }));
}
