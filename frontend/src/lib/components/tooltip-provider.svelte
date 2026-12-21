<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';

	/** ツールチップ (with-tooltip.svelte) の出方を揃える Provider。アプリ全体 (`routes/+layout.svelte`) に
	 * 1つだけ置く。開いているツールチップを1つにするのは Provider の働きなので、部品ごとには置かない。
	 * 部品のテストでは `tooltip-provider.test-harness.svelte` で包む。
	 *
	 * キーボード以外のフォーカスでは開かない。ダイアログを開くと最初のボタン (×) にフォーカスが移り、
	 * 開くたびに「閉じる」が出るため。 */
	let { children }: { children: Snippet } = $props();
</script>

<Tooltip.Provider ignoreNonKeyboardFocus>
	{@render children()}
</Tooltip.Provider>
