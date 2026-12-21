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
	 * アイコンだけのボタンには `aria-label` も渡す。 */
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

<!-- Provider は部品ごとに置く (shadcn/ui の React 版の Tooltip と同じ形)。置く画面や部品のテストで、
     外側に Provider を用意しなくて済むため。出るまでの間合いは 0 なので、間合いは分けても変わらない。
     ライブラリの「開くのは1つだけ」は Provider ごとになり、ポインターで開いたまま Tab で
     別のボタンへ移ると2つ並ぶが、マウスとキーボードを同時に使う場面に限られるので受け入れる。
     キーボード以外のフォーカスでは開かない。ダイアログを開くと最初のボタン (×) にフォーカスが移り、
     開くたびに「閉じる」が出るため。 -->
<Tooltip.Provider ignoreNonKeyboardFocus>
	<Tooltip.Root>
		<Tooltip.Trigger {disabled} {...triggerProps}>
			{#snippet child({ props })}
				{@render children(props)}
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content>{label}</Tooltip.Content>
	</Tooltip.Root>
</Tooltip.Provider>
