import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ImportRow } from '#lib/import.js';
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
});
