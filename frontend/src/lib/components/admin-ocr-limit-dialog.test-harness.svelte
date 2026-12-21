<script lang="ts">
	import TooltipProvider from '#lib/components/tooltip-provider.svelte';
	import type { AdminUser } from '#lib/admin.js';
	import AdminOcrLimitDialog from '#lib/components/admin-ocr-limit-dialog.svelte';

	/** テスト用: ボタンで対象ユーザーを渡して開き、保存の通知の回数を表示する。 */
	let { user }: { user: AdminUser } = $props();

	let dialog = $state<ReturnType<typeof AdminOcrLimitDialog> | null>(null);
	let savedCount = $state(0);
</script>

<TooltipProvider>
	<button type="button" onclick={() => dialog?.show(user, 80)}>open</button>
	<AdminOcrLimitDialog bind:this={dialog} onsaved={() => (savedCount += 1)} />
	<p data-testid="saved-count">{savedCount}</p>
</TooltipProvider>
