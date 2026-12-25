<script lang="ts">
	import type { Snippet } from 'svelte';
	import LoadError from '#lib/components/load-error.svelte';
	import LoadingIndicator from '#lib/components/loading-indicator.svelte';
	import type { NewPasswordState } from '#lib/new-password.svelte.js';
	import type { PasswordPolicy } from '#lib/password.js';

	/** パスワードポリシーを取得できるまで、新しいパスワードのフォーム (`children`) の代わりに
	 * 応答待ち・失敗の表示を出す。取得を始めるのは使う側 (`NewPasswordState.loadPolicy`)。 */
	let {
		passwordForm,
		children
	}: { passwordForm: NewPasswordState; children: Snippet<[policy: PasswordPolicy]> } = $props();
</script>

{#if passwordForm.loadErrorMessage}
	<LoadError message={passwordForm.loadErrorMessage} onretry={passwordForm.loadPolicy} />
{:else if passwordForm.policy === null}
	<LoadingIndicator />
{:else}
	{@render children(passwordForm.policy)}
{/if}
