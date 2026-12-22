<script lang="ts">
	import type { Component } from 'svelte';
	import TooltipProvider from '#lib/components/tooltip-provider.svelte';

	/** テスト用: ボタンで `component` のダイアログを開く (`show(...args)`)。 */
	let {
		component: Dialog,
		args = [],
		componentProps = {}
	}: {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		component: Component<any, { show: (...args: any[]) => unknown }>;
		args?: unknown[];
		componentProps?: Record<string, unknown>;
	} = $props();

	let dialog = $state<{ show: (...args: unknown[]) => unknown } | null>(null);
</script>

<TooltipProvider>
	<button type="button" onclick={() => dialog?.show(...args)}>open</button>
	<Dialog bind:this={dialog} {...componentProps} />
</TooltipProvider>
