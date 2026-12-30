<script lang="ts">
	import {
		buildImportDiff,
		deletionWarning,
		fetchExistingEntries,
		importDateRange,
		includedRowCount,
		MAX_IMPORT_ROWS,
		type ExistingEntry,
		type ImportDiffRow,
		type ImportDiffStatus,
		type ImportRow
	} from '#lib/import.js';
	import * as m from '#lib/paraglide/messages.js';
	import { formatDateWithWeekday, parseLocalDate } from '#lib/period.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import LoadingButton from '#lib/components/loading-button.svelte';
	import LoadingIndicator from '#lib/components/loading-indicator.svelte';
	import LoadError from '#lib/components/load-error.svelte';
	import NoticeBox from '#lib/components/notice-box.svelte';
	import ScreenFooter from '#lib/components/screen-footer.svelte';
	import ShowMoreButton from '#lib/components/show-more-button.svelte';
	import { RECORD_LIST_PAGE_SIZE } from '#lib/records-view.svelte.js';
	import { FOOTER_PRIMARY_CLASS } from '#lib/styles.js';

	/** 取り込み内容の確認 (ファイルの取り込みのページ・写真で記録のページで共通)。見出しは呼び出し側の
	 * ページがこの前に置く。
	 * 取り込みの実行は呼び出し側 (`ImportConfirmation`) が持ち、この画面は確定を知らせるだけにする。 */
	let {
		rows,
		importing,
		importError = '',
		notice = '',
		reloadKey = 0,
		onback,
		onconfirm
	}: {
		/** 取り込む行。`rowError` のある行は対象外 (`#lib/import.js`)。 */
		rows: ImportRow[];
		/** 取り込み中か。この間は左のボタンも押せなくする。 */
		importing: boolean;
		/** 取り込みに失敗したときの文言。 */
		importError?: string;
		/** 上に出す案内 (記録がほかで変わって出し直したとき)。 */
		notice?: string;
		/** 変わるたびに既存の記録を取り直す。 */
		reloadKey?: number;
		/** 左の「戻る」。見出しの戻るボタンと同じく、さっきの画面へ戻す。 */
		onback: () => void;
		/** 差分を確認して確定したとき。確認画面に出した既存の記録を渡す。取り込みを実行し、成功した後の
		 * 移動は呼び出し側。 */
		onconfirm: (existing: ExistingEntry[]) => void;
	} = $props();

	let range = $derived(importDateRange(rows));
	/** `$effect` は `range` (行が変わるたびに新しいオブジェクトになる) ではなく、この文字列だけを読む。
	 * 日付の範囲が実際に変わったときだけ既存の記録を取り直すため。 */
	let rangeFrom = $derived(range?.from ?? null);
	let rangeTo = $derived(range?.to ?? null);

	/** 対象行の日付の範囲にある既存の記録。置き換えるのはこのうち対象行がある日だけなので
	 * (`buildImportDiff` が絞る)、ここでは範囲でまとめて取る。 */
	let existing = $state<
		| { status: 'loading' }
		| { status: 'error'; message: string }
		| { status: 'ready'; entries: ExistingEntry[] }
	>({ status: 'loading' });
	/** 失敗した取得をやり直した回数。増やすと取り直す。 */
	let retryCount = $state(0);

	$effect(() => {
		const from = rangeFrom;
		const to = rangeTo;
		void reloadKey;
		void retryCount;
		if (from === null || to === null) return;

		let cancelled = false;
		existing = { status: 'loading' };
		fetchExistingEntries({ from, to }).then((result) => {
			if (cancelled) return;
			existing = result.ok
				? { status: 'ready', entries: result.entries }
				: { status: 'error', message: result.message };
		});
		return () => {
			cancelled = true;
		};
	});

	let groups = $derived(existing.status === 'ready' ? buildImportDiff(rows, existing.entries) : []);
	let warning = $derived(deletionWarning(groups));

	/** 削除・上書きのある日を先に並べる。日付の順だけだと、何年分ものファイルでは変わらない日の後ろに隠れ、
	 * どの記録が消えるかを見つけられないまま取り込んでしまうため。 */
	let removalGroups = $derived(groups.filter((group) => group.hasRemoval));
	let orderedGroups = $derived([...removalGroups, ...groups.filter((group) => !group.hasRemoval)]);
	/** 並びが日付の順でなくなるときだけ、2つに分けた見出しを出す。 */
	let sectioned = $derived(removalGroups.length > 0 && removalGroups.length < groups.length);

	/** 一度に出す行の数 (日ごとにまとめた行の合計)。全期間のファイルなど行が多いと、全部を描くのが重いため。
	 * 数はホームの記録の一覧と同じにする。 */
	let rowLimit = $state(RECORD_LIST_PAGE_SIZE);
	/** `rowLimit` に届くまでの日。日の途中では切らない。 */
	let shownGroups = $derived.by(() => {
		let count = 0;
		const shown = [];
		for (const group of orderedGroups) {
			if (count >= rowLimit) break;
			shown.push(group);
			count += group.rows.length;
		}
		return { groups: shown, count };
	});
	let totalRows = $derived(groups.reduce((sum, group) => sum + group.rows.length, 0));

	/** 一度に取り込める数を超えているときの案内。サーバーは超えた分を断るだけで、どの行が悪いかを示せないため、
	 * 送る前に伝えて確定させない。 */
	let tooManyRows = $derived.by(() => {
		const count = includedRowCount(rows);
		if (count <= MAX_IMPORT_ROWS) return '';
		const format = new Intl.NumberFormat(getLocale());
		return m.import_preview_too_many_rows({
			max: format.format(MAX_IMPORT_ROWS),
			count: format.format(count)
		});
	});

	/** 確認画面に差分を出せていない間は確定させない (見ていない内容で削除が走らないように)。 */
	let canConfirm = $derived(
		range !== null && existing.status === 'ready' && !importing && !tooManyRows
	);

	function confirmImport() {
		if (!canConfirm || existing.status !== 'ready') return;
		onconfirm(existing.entries);
	}

	const STATUS_LABELS: Record<ImportDiffStatus, () => string> = {
		added: m.import_preview_status_added,
		removed: m.import_preview_status_removed,
		unchanged: m.import_preview_status_unchanged
	};

	const STATUS_PILL_CLASSES: Record<ImportDiffStatus, string> = {
		added: 'bg-secondary text-secondary-foreground',
		removed: 'bg-destructive/10 text-destructive',
		unchanged: 'bg-background text-muted-foreground'
	};

	function timeOf(row: ImportDiffRow): string {
		return row.measuredAtLocal.slice(11, 16);
	}
</script>

{#if notice || tooManyRows || warning || importError}
	<div class="flex shrink-0 flex-col gap-2 px-5 pb-3">
		{#if notice}
			<NoticeBox variant="muted" message={notice} />
		{/if}
		{#if tooManyRows}
			<NoticeBox variant="destructive" message={tooManyRows} />
		{/if}
		{#if warning}
			<NoticeBox variant="destructive" message={warning} />
		{/if}
		{#if importError}
			<LoadError message={importError} />
		{/if}
	</div>
{/if}

<div class="flex-1 px-5 pb-5">
	{#if existing.status === 'loading'}
		<LoadingIndicator />
	{:else if existing.status === 'error'}
		<LoadError message={existing.message} onretry={async () => (retryCount += 1)} />
	{:else}
		<div class="flex flex-col gap-3.5">
			{#each shownGroups.groups as group, i (group.date)}
				{#if sectioned && (i === 0 || i === removalGroups.length)}
					<h2 class={['text-base font-bold', i > 0 && 'mt-2']}>
						{i === 0 ? m.import_preview_removal_days_title() : m.import_preview_other_days_title()}
					</h2>
				{/if}
				<section>
					<h3
						class={[
							'mb-2 text-sm font-bold',
							group.hasRemoval ? 'text-destructive' : 'text-muted-foreground'
						]}
					>
						{formatDateWithWeekday(parseLocalDate(group.date))}
					</h3>
					<ul
						class={[
							'divide-y overflow-hidden rounded-md raised bg-card',
							group.hasRemoval && 'border border-destructive/15 dark:border-destructive/40'
						]}
					>
						{#each group.rows as row, i (i)}
							<li class="flex items-center justify-between gap-3 px-3.5 py-3">
								<div
									class={[
										'flex min-w-0 flex-wrap items-baseline gap-x-3 text-sm',
										row.status !== 'added' && 'text-muted-foreground',
										row.status === 'removed' && 'line-through'
									]}
								>
									<span>{timeOf(row)}</span>
									<span>{row.systolic} / {row.diastolic}</span>
									{#if row.pulse !== undefined}
										<span>{m.record_pulse_with_value({ pulse: row.pulse })}</span>
									{/if}
									{#if row.memo}
										<span class="min-w-0 break-words">{row.memo}</span>
									{/if}
								</div>
								<span
									class={[
										'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold',
										STATUS_PILL_CLASSES[row.status]
									]}
								>
									{STATUS_LABELS[row.status]()}
								</span>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
			<ShowMoreButton
				remaining={totalRows - shownGroups.count}
				onclick={() => (rowLimit += RECORD_LIST_PAGE_SIZE)}
			/>
		</div>
	{/if}
</div>

<ScreenFooter>
	<Button
		type="button"
		variant="outline"
		class="flex-1 text-muted-foreground"
		disabled={importing}
		onclick={onback}
	>
		{m.common_back_button()}
	</Button>
	<LoadingButton
		type="button"
		class={['flex-1', FOOTER_PRIMARY_CLASS]}
		loading={importing}
		disabled={!canConfirm}
		onclick={confirmImport}
	>
		{m.import_preview_confirm_button()}
	</LoadingButton>
</ScreenFooter>
