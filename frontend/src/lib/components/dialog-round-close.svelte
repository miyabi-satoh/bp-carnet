<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import RoundButton from '#lib/components/round-button.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import WithTooltip from '#lib/components/with-tooltip.svelte';

	/** ダイアログの見出しに置く丸い閉じるボタン。shadcn の Dialog.Content 既定の閉じるボタン
	 * (28px) はタップ領域の基準に届かないため、こちらを使う。地の色は置き場所で変わるので `class` で渡す。 */
	let {
		disabled = false,
		class: className
	}: {
		disabled?: boolean;
		class?: string;
	} = $props();
</script>

<Dialog.Close {disabled}>
	{#snippet child({ props })}
		<WithTooltip label={m.common_close_button()} {...props}>
			{#snippet children(tooltipProps)}
				<RoundButton {...tooltipProps} class={className}>
					<XIcon size={18} strokeWidth={2.2} aria-hidden="true" />
					<span class="sr-only">{m.common_close_button()}</span>
				</RoundButton>
			{/snippet}
		</WithTooltip>
	{/snippet}
</Dialog.Close>
