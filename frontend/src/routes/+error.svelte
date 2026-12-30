<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AuthPageHeader from '#lib/components/auth-page-header.svelte';
	import CenteredScreen from '#lib/components/centered-screen.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

	// 無いページを開いたときと、画面の処理が想定外に失敗したときに、ページの本文の代わりに出す。アプリやホーム画面に
	// 置いたアプリには、ブラウザの戻る・再読み込みが無いので、抜ける操作をここに置く。
</script>

<CenteredScreen>
	{#if page.status === 404}
		<AuthPageHeader icon={CircleAlertIcon} title={m.error_page_not_found_title()} />
	{:else}
		<AuthPageHeader icon={CircleAlertIcon} title={m.error_page_failed_title()} />
	{/if}
	<Button href={resolve('/')} class="w-full max-w-80">{m.error_page_home_button()}</Button>
</CenteredScreen>
