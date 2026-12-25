<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import LoadingButton from '#lib/components/loading-button.svelte';
	import * as m from '#lib/paraglide/messages.js';

	/** 「再試行」のボタン。`onretry` が終わるまで送信中にする。 */
	type Props = Omit<ComponentProps<typeof LoadingButton>, 'loading' | 'onclick' | 'children'> & {
		onretry: () => Promise<unknown>;
	};

	let { onretry, ...restProps }: Props = $props();

	let retrying = $state(false);

	async function retry() {
		retrying = true;
		try {
			await onretry();
		} finally {
			retrying = false;
		}
	}
</script>

<LoadingButton loading={retrying} onclick={retry} {...restProps}>
	{m.common_retry_button()}
</LoadingButton>
