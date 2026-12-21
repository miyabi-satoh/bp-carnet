<script lang="ts">
	import { canReloadNow, holdReload } from '#lib/sw-update.svelte.js';

	/** テスト用: チェックの間、読み込み直しを待たせる。 */
	let holding = $state(true);
	holdReload(() => holding);
</script>

<input type="checkbox" aria-label="待たせる" bind:checked={holding} />
<p data-testid="can-reload">{canReloadNow()}</p>
