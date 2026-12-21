<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import type { Tooltip as TooltipPrimitive } from 'bits-ui';

	/** 操作の要素に、shadcn-svelte の Tooltip を付ける。アイコンだけのボタンの名前と、ラベルにない補足に使う
	 * (付ける所・付けない所と文言は、ui-preferences skill の tooltips.md)。
	 *
	 * 要素は `children` に受けた props を広げて描く。押したときの処理・`aria-label`・`disabled` などは
	 * 要素でなくこの部品に渡す。bits-ui の Trigger が自分の処理 (押したら閉じるなど) とつないで要素に渡すため。
	 * ツールチップは読み上げ名にならない (開いている間だけ `aria-describedby` で結ばれる) ので、
	 * アイコンだけのボタンには `aria-label` も渡す。
	 *
	 * 外側に `tooltip-provider.svelte` が要る (アプリでは `routes/+layout.svelte` に置いている)。 */
	let {
		label,
		disabled = false,
		children,
		...triggerProps
	}: Omit<TooltipPrimitive.TriggerProps, 'children' | 'child'> & {
		/** ツールチップの文言。 */
		label: string;
		children: Snippet<[Record<string, unknown>]>;
	} = $props();
</script>

<Tooltip.Root>
	<Tooltip.Trigger {disabled} {...triggerProps}>
		{#snippet child({ props })}
			{@render children(props)}
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content>{label}</Tooltip.Content>
</Tooltip.Root>
