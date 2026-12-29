<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import type { LoadFailure } from '#lib/auth.js';
	import AuthPageHeader from '#lib/components/auth-page-header.svelte';
	import CenteredScreen from '#lib/components/centered-screen.svelte';
	import RetryButton from '#lib/components/retry-button.svelte';
	import * as m from '#lib/paraglide/messages.js';
	import CloudOffIcon from '@lucide/svelte/icons/cloud-off';
	import WifiOffIcon from '@lucide/svelte/icons/wifi-off';

	/** 画面を出すのに要る問い合わせ (ログインの確認・使えるログイン方式) が失敗したときに、ページの本文の
	 * 代わりに出す画面 (docs/mobile-app.md)。`onretry` を渡さなければ、layout の load をやり直す。 */
	let { failure, onretry = refreshAll }: { failure: LoadFailure; onretry?: () => Promise<void> } =
		$props();
</script>

<CenteredScreen>
	{#if failure === 'offline'}
		<AuthPageHeader
			icon={WifiOffIcon}
			title={m.load_failure_screen_offline_title()}
			subtitle={m.load_failure_screen_offline_description()}
		/>
	{:else}
		<AuthPageHeader
			icon={CloudOffIcon}
			title={m.load_failure_screen_server_error_title()}
			subtitle={m.load_failure_screen_server_error_description()}
		/>
	{/if}
	<!-- つながれば、この画面が本文に替わる。 -->
	<RetryButton class="w-full max-w-80" {onretry} />
</CenteredScreen>
