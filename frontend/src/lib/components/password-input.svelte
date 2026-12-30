<script lang="ts">
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as m from '#lib/paraglide/messages.js';
	import { holdReload } from '#lib/sw-update.svelte.js';
	import { cn } from '#lib/utils.js';
	import WithTooltip from '#lib/components/with-tooltip.svelte';
	import type { ComponentProps } from 'svelte';

	type Props = Omit<ComponentProps<typeof Input>, 'type' | 'files'> & {
		class?: string;
	};

	let {
		ref = $bindable(null),
		value = $bindable(''),
		class: className,
		...restProps
	}: Props = $props();

	// 入れたパスワードが、新しい版への読み込み直しで消えないようにする。
	holdReload(() => value !== '');

	let visible = $state(false);
	const label = $derived(visible ? m.password_input_hide_label() : m.password_input_show_label());
</script>

<!-- ADR: 表示切り替えボタンは入力欄の右端に重ねる。InputGroup のように入力欄とボタンを
     横に並べると、Chrome の自動入力の背景色が入力部分にだけ付き、ボタンの手前で途切れる。 -->
<div class={cn('relative', className)}>
	<!-- 文字を見せている間は普通の文字の欄になり、iOS は先頭を大文字にする。隠して入力し直すと食い違って
	     ログインできなくなるので、書き換えを止める。 -->
	<Input
		bind:ref
		bind:value
		type={visible ? 'text' : 'password'}
		autocapitalize="off"
		autocorrect="off"
		spellcheck={false}
		class="pr-11"
		{...restProps}
	/>
	<!-- 入力欄の枠線に重ならないよう、ボタンは枠の内側に収める。ホバーで地を塗ると、入力欄の右端だけ色が
	     変わって見えるため塗らない。 -->
	<WithTooltip
		{label}
		aria-label={label}
		aria-pressed={visible}
		onclick={() => (visible = !visible)}
	>
		{#snippet children(props)}
			<Button
				{...props}
				variant="ghost"
				size="icon"
				class="absolute top-0.5 right-0.5 size-10 rounded-sm text-muted-foreground hover:bg-transparent dark:hover:bg-transparent"
			>
				{#if visible}
					<EyeOffIcon />
				{:else}
					<EyeIcon />
				{/if}
			</Button>
		{/snippet}
	</WithTooltip>
</div>
