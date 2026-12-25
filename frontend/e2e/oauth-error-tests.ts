import { mockAuthProviders } from './auth-mocks';
import { test, expect } from './fixtures';
import { LoginPage } from './pages/login-page';

/**
 * コールバックが失敗して戻ったときの案内のテストを、`messages` のコードごとに並べる。
 * `providers` は、その方法だけを使う構成。
 */
export function testOAuthErrors(
	name: string,
	providers: Parameters<typeof mockAuthProviders>[1],
	messages: Record<string, string>
): void {
	for (const [code, message] of Object.entries(messages)) {
		test(`${name} のコールバックが ${code} で戻ったら、ログイン画面で理由を知らせる`, async ({
			page
		}) => {
			await mockAuthProviders(page, providers);
			const login = new LoginPage(page);
			await login.openWithOAuthError(code);

			await expect(login.errorDialog).toContainText(message);
			// 読み込み直しでまた出ないよう、URL からコードを取り除く。
			await expect(page).toHaveURL('/login');
		});
	}
}
