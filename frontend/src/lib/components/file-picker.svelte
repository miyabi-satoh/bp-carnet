<script lang="ts">
	/** 画面に出さないファイル選択の欄。見た目のあるボタンから `bind:this` + `show()` で開く。 */
	let {
		accept,
		onpick
	}: {
		/** 選べるファイルの種類 (`<input type="file">` の `accept`)。 */
		accept: string;
		/** ファイルが選ばれたとき。 */
		onpick: (file: File) => void;
	} = $props();

	let input = $state<HTMLInputElement | null>(null);

	/** ファイルの選択を開く。同じファイルを続けて選んでも change が発火するよう、開く前に value をリセットする。 */
	export function show() {
		if (!input) return;
		input.value = '';
		input.click();
	}

	function handleChange(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (file) onpick(file);
	}
</script>

<input bind:this={input} type="file" {accept} class="hidden" onchange={handleChange} />
