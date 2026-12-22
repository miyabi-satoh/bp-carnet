<script lang="ts">
	import { untrack } from 'svelte';
	import TooltipProvider from '#lib/components/tooltip-provider.svelte';
	import { importRowNote, importRowStatus, type ImportRow } from '#lib/import.js';
	import ImportRows from '#lib/components/import-rows.svelte';
	import { DEFAULT_PERIOD_THRESHOLDS } from '#lib/settings.js';

	/** 正しい行・エラーのある行・チェックを外した行。 */
	const SAMPLE_ROWS: ImportRow[] = [
		{
			keep: true,
			measuredOnDate: '2026-09-07',
			time: '07:15',
			systolic: '120',
			diastolic: '80',
			pulse: '70',
			memo: ''
		},
		{
			keep: false,
			measuredOnDate: '2026-09-07',
			time: '21:00',
			systolic: '300',
			diastolic: '80',
			pulse: '',
			memo: '',
			rowError: '上の血圧は60〜260の範囲にしてください'
		},
		{
			keep: false,
			measuredOnDate: '2026-09-08',
			time: '07:30',
			systolic: '124',
			diastolic: '82',
			pulse: '',
			memo: ''
		}
	];

	/** テスト用: `initialRows` を渡さなければ `SAMPLE_ROWS` を並べる。 */
	let { initialRows = SAMPLE_ROWS }: { initialRows?: ImportRow[] } = $props();

	let rows = $state(untrack(() => initialRows));

	/** テスト用: `onkeepchange` が呼ばれた時点で親が読めるチェックの状態。 */
	let seenOnKeepChange = $state('');
	/** テスト用: 「編集...」で渡された行の時刻。 */
	let editedTime = $state('');
</script>

<TooltipProvider>
	<ImportRows
		bind:rows
		periods={DEFAULT_PERIOD_THRESHOLDS}
		thisYear="2026"
		statusOf={importRowStatus}
		noteOf={importRowNote}
		onedit={(row) => (editedTime = row.time)}
		onkeepchange={() => (seenOnKeepChange = rows.map((r) => (r.keep ? '1' : '0')).join(''))}
	/>
	<p data-testid="seen-on-keep-change">{seenOnKeepChange}</p>
	<p data-testid="edited-time">{editedTime}</p>
</TooltipProvider>
