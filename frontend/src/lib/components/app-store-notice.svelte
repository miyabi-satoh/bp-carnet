<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { APP_STORE_URL } from '#lib/app-store-link.js';
	import { isIosWebApp } from '#lib/ios-web-app.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import XIcon from '@lucide/svelte/icons/x';
	import WithTooltip from '#lib/components/with-tooltip.svelte';

	/** 置く画面ごとの外側の余白・幅。 */
	let { class: className }: { class?: string } = $props();

	const DISMISSED_KEY = 'app-store-notice-dismissed';

	/** 閉じたことは、この端末に覚える。出すかどうかが端末 (ホーム画面のウェブアプリか) で決まる案内のため。 */
	function readDismissed(): boolean {
		try {
			return localStorage.getItem(DISMISSED_KEY) === '1';
		} catch {
			return false;
		}
	}

	// Smart App Banner は Safari の画面の機能で、ホーム画面から全画面で開いたウェブアプリに出るとは
	// Apple の資料に書かれていない。出なくてもアプリへ移れるよう、ここで案内する。
	let visible = $state(isIosWebApp() && !readDismissed());

	function dismiss() {
		visible = false;
		try {
			localStorage.setItem(DISMISSED_KEY, '1');
		} catch {
			// 覚えられなくても、この表示の間は閉じたままにする。
		}
	}
</script>

{#if visible}
	<section
		aria-labelledby="app-store-notice-title"
		class={['flex items-start gap-2 rounded-md border bg-card py-3 pr-1 pl-4', className]}
	>
		<div class="flex flex-1 flex-col gap-2">
			<h2 id="app-store-notice-title" class="text-sm font-bold">{m.app_store_notice_title()}</h2>
			<p class="text-sm leading-relaxed text-muted-foreground">
				{m.app_store_notice_description()}
			</p>
			<!-- App Store のページは外のサイト。SvelteKit のルートではないので resolve() は使わない。 -->
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<Button href={APP_STORE_URL} variant="outline" class="self-start">
				{m.common_app_store_link()}
			</Button>
		</div>
		<WithTooltip
			label={m.common_close_button()}
			aria-label={m.common_close_button()}
			onclick={dismiss}
		>
			{#snippet children(props)}
				<Button {...props} variant="ghost" size="icon">
					<XIcon />
				</Button>
			{/snippet}
		</WithTooltip>
	</section>
{/if}
