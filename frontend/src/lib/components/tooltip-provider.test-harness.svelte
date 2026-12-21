<script lang="ts">
	import type { Component } from 'svelte';
	import TooltipProvider from '#lib/components/tooltip-provider.svelte';

	/** 部品のテストで、アプリ全体と同じツールチップの Provider の中に `component` を描く。 */
	let {
		component: Inner,
		componentProps = {}
	}: {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		component: Component<any>;
		componentProps?: Record<string, unknown>;
	} = $props();
</script>

<TooltipProvider>
	<Inner {...componentProps} />
</TooltipProvider>
