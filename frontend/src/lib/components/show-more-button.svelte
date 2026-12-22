<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { RECORD_LIST_PAGE_SIZE } from '#lib/records-view.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';

	/** 長い一覧の下に置く「さらに表示」。次に増える件数をラベルに出し、残りが無ければ何も出さない。 */
	let {
		remaining,
		onclick
	}: {
		/** まだ出していない件数。 */
		remaining: number;
		/** 出す件数を `RECORD_LIST_PAGE_SIZE` 増やす。 */
		onclick: () => void;
	} = $props();
</script>

{#if remaining > 0}
	<Button type="button" variant="outline" {onclick}>
		{m.record_list_show_more_button({ count: Math.min(remaining, RECORD_LIST_PAGE_SIZE) })}
	</Button>
{/if}
