// アプリ (Capacitor) の中で開いたログイン画面 (docs/mobile-app.md)。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as m from '#lib/paraglide/messages.js';

vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	refreshAll: vi.fn()
}));
vi.mock('$app/paths', () => import('#lib/app-paths.test-mock.js'));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/login'), data: {} } }));
vi.mock('#lib/native-app.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/native-app.js')>()),
	isNativeApp: true
}));
vi.mock('#lib/auth.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/auth.js')>()),
	fetchAuthProviders: vi.fn(),
	loginWithApple: vi.fn(),
	loginWithGoogle: vi.fn(),
	loginWithLine: vi.fn()
}));
import {
	fetchAuthProviders,
	loginWithApple,
	loginWithGoogle,
	loginWithLine,
	type LoginResult
} from '#lib/auth.js';
import { NO_PROVIDERS, renderLoginPage } from './login-page.test-helpers';

const providers = {
	...NO_PROVIDERS,
	googleEnabled: true,
	lineEnabled: true,
	appleAppEnabled: true
};

beforeEach(() => {
	vi.mocked(fetchAuthProviders).mockResolvedValue({ ok: true, data: providers });
});

/** SDK が結果を返さないまま待たせる。 */
const pending = () => new Promise<never>(() => {});

describe('各社の SDK でのログイン中のボタン', () => {
	it('Google は、アプリに戻ったらボタンを押せるように戻す (GoogleSignIn-iOS #578)', async () => {
		vi.mocked(loginWithGoogle).mockReturnValue(pending());
		const screen = await renderLoginPage();
		const google = screen.getByRole('button', { name: m.login_google_button() });
		await google.click();
		await expect.element(google).toBeDisabled();
		await expect.element(screen.getByText(m.login_signing_in())).toBeVisible();

		document.dispatchEvent(new Event('visibilitychange'));
		await expect.element(google).toBeEnabled();
		await expect.element(screen.getByText(m.login_signing_in())).not.toBeInTheDocument();
		await expect.element(screen.getByRole('button', { name: m.login_line_button() })).toBeEnabled();
	});

	it('押し直したあとに前の Google の結果が届いても、押し直した分を待ち続ける', async () => {
		const { promise, resolve: finishFirst } = Promise.withResolvers<LoginResult>();
		vi.mocked(loginWithGoogle).mockReturnValueOnce(promise).mockReturnValueOnce(pending());
		const screen = await renderLoginPage();
		const google = screen.getByRole('button', { name: m.login_google_button() });
		await google.click();
		document.dispatchEvent(new Event('visibilitychange'));
		await google.click();
		await expect.element(google).toBeDisabled();

		finishFirst({ ok: false, message: 'late' });
		await new Promise((r) => setTimeout(r, 50));
		await expect.element(google).toBeDisabled();
		await expect.element(screen.getByText('late')).not.toBeInTheDocument();
	});

	it('LINE は、アプリに戻っても押せないまま待つ', async () => {
		vi.mocked(loginWithLine).mockReturnValue(pending());
		const screen = await renderLoginPage();
		const line = screen.getByRole('button', { name: m.login_line_button() });
		await line.click();
		await expect.element(line).toBeDisabled();

		document.dispatchEvent(new Event('visibilitychange'));
		await new Promise((r) => setTimeout(r, 50));
		await expect.element(line).toBeDisabled();
	});
});

describe('Apple のボタン', () => {
	it('アプリでも出し、押すと Sign in with Apple でログインする', async () => {
		vi.mocked(loginWithApple).mockReturnValue(pending());
		const screen = await renderLoginPage();
		const apple = screen.getByRole('button', { name: m.login_apple_button() });
		await apple.click();
		expect(loginWithApple).toHaveBeenCalled();
		await expect.element(apple).toBeDisabled();
	});

	it('アプリで受け付けない構成では、ウェブで使えても出さない', async () => {
		vi.mocked(fetchAuthProviders).mockResolvedValue({
			ok: true,
			data: { ...providers, appleEnabled: true, appleAppEnabled: false }
		});
		const screen = await renderLoginPage();
		await expect
			.element(screen.getByRole('button', { name: m.login_google_button() }))
			.toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: m.login_apple_button() }))
			.not.toBeInTheDocument();
	});
});

describe('紹介ページへのリンク (docs/mobile-app.md)', () => {
	it('introUrl があっても、アプリには出さない', async () => {
		vi.mocked(fetchAuthProviders).mockResolvedValue({
			ok: true,
			data: { ...providers, introUrl: 'https://example.com/app/' }
		});
		const screen = await renderLoginPage();
		await expect.element(screen.getByRole('link', { name: m.login_help_link() })).toBeVisible();
		await expect
			.element(screen.getByRole('link', { name: m.login_intro_link() }))
			.not.toBeInTheDocument();
	});
});
