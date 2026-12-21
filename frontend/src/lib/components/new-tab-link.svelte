<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes } from 'svelte/elements';
	import * as m from '#lib/paraglide/messages.js';
	import { API_ORIGIN, isNativeApp } from '#lib/native-app.js';

	type Props = Omit<HTMLAnchorAttributes, 'target'> & {
		href: string;
		children: Snippet;
		trailingIcon?: Snippet;
	};

	const LINK_CLASS = 'text-accent-foreground underline-offset-2 hover:underline';
	let {
		href,
		children,
		trailingIcon,
		class: className = LINK_CLASS,
		rel = 'noopener',
		...restProps
	}: Props = $props();

	/** アプリでは、サイトの中のページを公開 URL にして Safari で開く。アプリの中のパス
	 * (`capacitor://localhost/...`) のまま新しいウィンドウを求めると、Capacitor はそれを
	 * `UIApplication.shared.open` に渡し、受けるアプリが無いので何も開かないため
	 * (Capacitor の `WebViewDelegationHandler.swift` の `createWebViewWith`)。 */
	let target = $derived(isNativeApp && href.startsWith('/') ? `${API_ORIGIN}${href}` : href);
</script>

{#snippet label()}
	{@render children()}<span class="sr-only">{m.common_opens_in_new_tab()}</span>
{/snippet}

<!-- 規約やお問い合わせなどを別のタブで開くリンク。見た目は変えず、読み上げでだけ別タブで開くと伝える。
     href は、サイト内なら呼び出し側で resolve() 済みのパスを、外のサイトならそのまま受け取る。
     `trailingIcon` は、一覧の行のように文言の後ろにアイコンを並べるときに渡す。 -->
<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
<a {...restProps} href={target} target="_blank" {rel} class={className}>
	{#if trailingIcon}
		<span>{@render label()}</span>
		{@render trailingIcon()}
	{:else}
		{@render label()}
	{/if}
</a>
