<script lang="ts">
	import { APP_STORE_URL } from '#lib/app-store-link.js';
	import AuthPageHeader from '#lib/components/auth-page-header.svelte';
	import CenteredScreen from '#lib/components/centered-screen.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import CircleArrowUpIcon from '@lucide/svelte/icons/circle-arrow-up';

	// アプリの版が古く、サーバーに断られたときに、どの画面の代わりにも出す (docs/mobile-app.md)。
</script>

<CenteredScreen>
	<AuthPageHeader
		icon={CircleArrowUpIcon}
		title={m.app_update_screen_title()}
		subtitle={m.app_update_screen_description()}
	/>
	<!-- App Store のページは外のサイト。SvelteKit のルートではないので resolve() は使わない。
	     アプリの中では Capacitor が App Store のアプリで開く。 -->
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
	<Button href={APP_STORE_URL} class="w-full max-w-80">{m.common_app_store_link()}</Button>
</CenteredScreen>
