// LINE でのログイン (docs/authentication.md)。LINE との往復は e2e では通せないので、ボタンの出し分けと、
// コールバックが失敗して戻ったときの案内だけを確かめる。ログインそのものは backend の結合テスト (tests/api/) で確かめる。
// e2e の backend は LINE を使わない構成なので、使う構成は `/auth/providers` の応答を差し替えて確かめる。
import type { Page } from '@playwright/test';
import { ALL_AUTH_PROVIDERS, mockAuthProviders } from './auth-mocks';
import { test, expect, NO_LOGIN } from './fixtures';
import { emulateIosWebApp, ja, LINE_IN_APP_BROWSER_USER_AGENT } from './helpers';
import { HelpTopicPage } from './pages/help-topic-page';
import { testOAuthErrors } from './oauth-error-tests';
import { LoginPage } from './pages/login-page';

test.use({ storageState: NO_LOGIN });

/** LINE ログインだけを使う構成と答える。 */
async function mockLineOnlyProviders(page: Page): Promise<void> {
	await mockAuthProviders(page, { lineEnabled: true });
}

test('LINE を使う構成では、ログインのボタンから backend のログインの開始へ移る', async ({
	page
}) => {
	await mockLineOnlyProviders(page);
	const login = new LoginPage(page);
	await login.open();

	await expect(login.lineButton).toHaveAttribute('href', '/api/v1/auth/line/login');
	await expect(login.googleButton).toHaveCount(0);
});

test('LINE を使わない構成では、ボタンを出さない', async ({ page }) => {
	const login = new LoginPage(page);
	await login.open();

	await expect(login.submitButton).toBeVisible();
	await expect(login.lineButton).toHaveCount(0);
});

test('iOS のホーム画面から開いたアプリでは、LINE のボタンの代わりに案内を出す', async ({
	page
}) => {
	await emulateIosWebApp(page);
	await mockAuthProviders(page, ALL_AUTH_PROVIDERS);
	const login = new LoginPage(page);
	await login.open();

	await expect(login.lineIosWebAppNotice('Google・Apple')).toBeVisible();
	await expect(login.lineButton).toHaveCount(0);
	await expect(login.googleButton).toBeVisible();
	await expect(login.appleButton).toBeVisible();
	await expect(login.submitButton).toBeVisible();
});

testOAuthErrors(
	'LINE',
	{ lineEnabled: true },
	{
		line_email_required: ja.error_line_email_required,
		line_failed: ja.error_line_failed,
		line_disabled: ja.error_line_disabled,
		line_account_conflict: ja.error_line_account_conflict
	}
);

test('コールバックが失敗して戻ったときのダイアログから、原因に合った使い方の項目へ移れる', async ({
	page
}) => {
	await mockLineOnlyProviders(page);
	const login = new LoginPage(page);
	await login.openWithOAuthError('line_email_required');
	await login.errorHelpLink.click();

	await expect(page).toHaveURL('/help/trouble-line-email');
	await expect(new HelpTopicPage(page).heading(ja.help_trouble_line_email_title)).toBeVisible();
});

test('LINE のコールバックが失敗して戻ったときは、内蔵ブラウザの使い方の項目へ移れる', async ({
	page
}) => {
	await mockLineOnlyProviders(page);
	const login = new LoginPage(page);
	await login.openWithOAuthError('line_failed');
	await login.errorHelpLink.click();

	await expect(page).toHaveURL('/help/trouble-in-app-browser');
});

// LINE の自動ログインは失敗を繰り返すことがあるため。
test('LINE のコールバックが失敗して戻った後のやり直しでは、LINE の自動ログインを使わない', async ({
	page
}) => {
	await mockLineOnlyProviders(page);
	const login = new LoginPage(page);
	await login.openWithOAuthError('line_failed');
	await login.closeError();

	await expect(login.lineButton).toHaveAttribute('href', /[?&]disableAutoLogin=true(&|$)/);
});

test('使い方では直せない失敗のダイアログには、使い方へのリンクを出さない', async ({ page }) => {
	await mockLineOnlyProviders(page);
	const login = new LoginPage(page);
	await login.openWithOAuthError('line_account_conflict');

	await expect(login.errorDialog).toContainText(ja.error_line_account_conflict);
	await expect(login.errorHelpLink).toHaveCount(0);
});

test('本人では直せない失敗には、運営者への問い合わせとフォームへのリンクを添える', async ({
	page
}) => {
	await mockAuthProviders(page, { lineEnabled: true, contactUrl: 'https://example.com/contact/' });
	const login = new LoginPage(page);
	await login.openWithOAuthError('line_account_conflict');

	await expect(login.errorDialog).toContainText(
		`${ja.error_line_account_conflict}${ja.common_contact_operator}`
	);
	await expect(login.errorContactLink).toHaveAttribute('href', 'https://example.com/contact/');
	await expect(login.errorContactLink).toHaveAttribute('target', '_blank');
});

test.describe('LINE の内蔵ブラウザで開いたとき', () => {
	test.use({
		userAgent: LINE_IN_APP_BROWSER_USER_AGENT,
		// Playwright の Firefox は、クリップボードの読み取りの許可を与えられない。
		permissions: async ({ browserName }, use) =>
			use(browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [])
	});

	test('LINE・Google のボタンの代わりに案内を出し、リンクをコピーできる', async ({
		page,
		browserName
	}) => {
		await mockAuthProviders(page, { lineEnabled: true, googleEnabled: true });
		// クリップボードを読めないブラウザーでは、書き込んだ文字列を控えて確かめる。書き込み自体は本物に通す。
		if (browserName !== 'chromium') {
			await page.addInitScript(() => {
				const writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
				navigator.clipboard.writeText = async (text) => {
					await writeText(text);
					(window as unknown as { copiedText: string }).copiedText = text;
				};
			});
		}
		const login = new LoginPage(page);
		await login.open();

		await expect(login.lineButton).toHaveCount(0);
		await expect(login.googleButton).toHaveCount(0);
		await expect(login.submitButton).toBeVisible();

		await login.copyLinkButton.click();
		await expect(login.copiedNotice).toBeVisible();
		const copied = await page.evaluate(() =>
			'copiedText' in window ? String(window.copiedText) : navigator.clipboard.readText()
		);
		expect(copied).toBe(new URL('/login', page.url()).href);
	});
});
