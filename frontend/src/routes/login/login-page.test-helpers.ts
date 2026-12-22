// ログイン画面の単体テスト (ウェブ・アプリ) で共有する用意。
import { render } from 'vitest-browser-svelte';
import type { AuthProviders } from '#lib/auth.js';
import TooltipHost from '#lib/components/tooltip-provider.test-harness.svelte';
import LoginPage from './+page.svelte';

/** 外部ログインがどれも無い構成。テストごとに、要る項目だけを変える。 */
export const NO_PROVIDERS: AuthProviders = {
	googleEnabled: false,
	lineEnabled: false,
	appleEnabled: false,
	appleAppEnabled: false,
	termsVersion: '2',
	betaNotice: false,
	contactUrl: 'https://example.com/contact/',
	introUrl: '',
	cloudflareAnalyticsToken: ''
};

export function renderLoginPage() {
	return render(TooltipHost, { component: LoginPage });
}
