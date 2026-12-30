import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ExistingEntry, ImportRow } from '#lib/import.js';
import * as m from '#lib/paraglide/messages.js';

vi.mock('#lib/import.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/import.js')>()),
	fetchExistingEntries: vi.fn()
}));
import { fetchExistingEntries } from '#lib/import.js';
import ImportPreview from './import-preview.svelte';
import TooltipHost from '#lib/components/tooltip-provider.test-harness.svelte';

const ROW: ImportRow = {
	keep: true,
	measuredOnDate: '2026-09-07',
	time: '07:00',
	systolic: '120',
	diastolic: '80',
	pulse: '',
	memo: ''
};

beforeEach(() => {
	vi.mocked(fetchExistingEntries).mockReset();
});

describe('ImportPreview', () => {
	it('登録済みの記録を読み込めなければ、「再試行」で読み込み直して確定できる', async () => {
		vi.mocked(fetchExistingEntries)
			.mockResolvedValueOnce({ ok: false, message: '通信エラーが発生しました' })
			.mockResolvedValueOnce({ ok: true, entries: [] });
		const screen = await render(TooltipHost, {
			component: ImportPreview,
			componentProps: { rows: [ROW], importing: false, onback: vi.fn(), onconfirm: vi.fn() }
		});
		await expect.element(screen.getByText('通信エラーが発生しました')).toBeVisible();
		const confirm = screen.getByRole('button', { name: m.import_preview_confirm_button() });
		await expect.element(confirm).toBeDisabled();

		await screen.getByRole('button', { name: m.common_retry_button() }).click();

		await expect.element(confirm).toBeEnabled();
		expect(fetchExistingEntries).toHaveBeenCalledTimes(2);
	});

	const DAYS = [m.import_preview_removal_days_title(), m.import_preview_other_days_title()];

	async function renderPreview(existing: ExistingEntry[]) {
		vi.mocked(fetchExistingEntries).mockResolvedValue({ ok: true, entries: existing });
		const rows = [ROW, { ...ROW, measuredOnDate: '2026-09-08' }];
		const screen = await render(TooltipHost, {
			component: ImportPreview,
			componentProps: { rows, importing: false, onback: vi.fn(), onconfirm: vi.fn() }
		});
		await expect
			.element(screen.getByRole('button', { name: m.import_preview_confirm_button() }))
			.toBeEnabled();
		return screen;
	}
	const existingOn = (date: string): ExistingEntry => ({
		id: Number(date.replaceAll('-', '')),
		version: 1,
		measuredAtLocal: `${date}T21:00`,
		systolic: 111,
		diastolic: 71,
		pulse: undefined,
		memo: ''
	});

	it('消える記録のある日を、日付が後でも先に出し、見出しで分ける', async () => {
		const screen = await renderPreview([existingOn('2026-09-08')]);
		const text = screen.container.textContent ?? '';
		const positions = [DAYS[0], '111', DAYS[1]].map((part) => text.indexOf(part));
		expect(positions).not.toContain(-1);
		expect(positions).toEqual([...positions].sort((a, b) => a - b));
	});

	it('消える記録が無い・すべての日にあるときは、見出しで分けない', async () => {
		for (const existing of [[], [existingOn('2026-09-07'), existingOn('2026-09-08')]]) {
			const screen = await renderPreview(existing);
			for (const title of DAYS) {
				await expect.element(screen.getByRole('heading', { name: title })).not.toBeInTheDocument();
			}
			await screen.unmount();
		}
	});
});
