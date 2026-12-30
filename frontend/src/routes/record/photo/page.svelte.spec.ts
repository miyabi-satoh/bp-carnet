// 写真で記録の画面のうち、応答の順番を決めないと通せない動き。画面を通した流れは E2E (photo.e2e.ts)。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import * as m from '#lib/paraglide/messages.js';

vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	refreshAll: vi.fn(),
	preloadCode: vi.fn(async () => {})
}));
vi.mock('$app/paths', () => import('#lib/app-paths.test-mock.js'));
vi.mock('$app/state', () => ({
	navigating: { to: null },
	page: {
		url: new URL('http://localhost/record/photo'),
		state: {},
		data: { user: { timezone: 'Asia/Tokyo' } }
	}
}));
vi.mock('#lib/auth.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/auth.js')>()),
	fetchContactUrl: vi.fn(async () => null)
}));
vi.mock('#lib/settings.js', async (importOriginal) => {
	const original = await importOriginal<typeof import('#lib/settings.js')>();
	return {
		...original,
		fetchPeriodThresholds: vi.fn(async () => original.DEFAULT_PERIOD_THRESHOLDS)
	};
});
vi.mock('#lib/photo-taken-at.js', () => ({ photoTakenAt: vi.fn(async () => null) }));
vi.mock('#lib/ocr.js', { spy: true });
import { extractFromPhoto, fetchOcrStatus, photoFileHandoff, type OcrStatus } from '#lib/ocr.js';
import { requiredLabel } from '#lib/required-label.test-helpers.js';
import PhotoPage from './+page.svelte';
import TooltipHost from '#lib/components/tooltip-provider.test-harness.svelte';

const CONSENTED: OcrStatus = {
	enabled: true,
	quotas: null,
	quotaLow: false,
	purchased: false,
	topupAvailable: false,
	consented: true
};

beforeEach(() => {
	vi.spyOn(photoFileHandoff, 'take').mockReturnValue(
		new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' })
	);
	vi.mocked(extractFromPhoto).mockReset();
	vi.mocked(extractFromPhoto).mockResolvedValue({
		ok: false,
		code: 'internal_error',
		message: 'read failed',
		blocked: false,
		needsOtherPhoto: false
	});
});

/** 同意しているかの取得を待たせたまま画面を開く。`finishStatus` で、同意済みと答える。 */
async function openWithPendingStatus() {
	const { promise, resolve } = Promise.withResolvers<OcrStatus>();
	vi.mocked(fetchOcrStatus).mockReturnValue(promise);
	const screen = await render(TooltipHost, { component: PhotoPage });
	// 待つ間は、ボタンの名前に「読み込み中」が加わる。
	const readButton = screen.getByRole('button', {
		name: m.photo_page_read_button(),
		exact: false
	});
	await expect.element(readButton).toBeVisible();
	return { screen, readButton, finishStatus: () => resolve(CONSENTED) };
}

describe('同意しているかの取得を待つ間の「読み取り」', () => {
	it('2回押しても、写真を1回だけ送る', async () => {
		const { screen, readButton, finishStatus } = await openWithPendingStatus();

		// 1回目の押下が画面に反映される前の2回目 (素早い二度押し) も確かめるため、続けて押す。
		const element = readButton.element() as HTMLButtonElement;
		element.click();
		element.click();
		await expect.element(readButton).toBeDisabled();
		expect(extractFromPhoto).not.toHaveBeenCalled();

		finishStatus();
		await expect.element(screen.getByText('read failed')).toBeVisible();
		expect(extractFromPhoto).toHaveBeenCalledOnce();
	});

	it('待つ間に写真を選び直したら、もう一度押すまで送らない', async () => {
		const { screen, readButton, finishStatus } = await openWithPendingStatus();
		await readButton.click();
		await expect.element(readButton).toBeDisabled();

		const another = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'another.jpg', {
			type: 'image/jpeg'
		});
		const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
		if (!input) throw new Error('ファイルの入力欄が無い');
		await userEvent.upload(input, another);
		finishStatus();
		await expect.element(readButton).toBeEnabled();
		expect(extractFromPhoto).not.toHaveBeenCalled();

		await readButton.click();
		await expect.element(screen.getByText('read failed')).toBeVisible();
		expect(extractFromPhoto).toHaveBeenCalledOnce();
		expect(vi.mocked(extractFromPhoto).mock.calls[0][0].name).toBe('another.jpg');
	});
});

const FAILED = {
	ok: false,
	code: 'internal_error',
	message: 'read failed',
	blocked: false
} as const;

/** 同意済みで写真を選んだ画面を開き、「読み取り」を押す。 */
async function openAndRead() {
	vi.mocked(fetchOcrStatus).mockResolvedValue(CONSENTED);
	const screen = await render(TooltipHost, { component: PhotoPage });
	await screen.getByRole('button', { name: m.photo_page_read_button() }).click();
	return screen;
}

describe('読み取りに失敗したとき', () => {
	it('写真を出したままにし、「もう一度」で同じ写真を読み取り直す', async () => {
		const screen = await openAndRead();
		await expect.element(screen.getByText('read failed')).toBeVisible();
		await expect.element(screen.getByRole('img', { name: m.photo_preview_alt() })).toBeVisible();

		await screen.getByRole('button', { name: m.photo_page_again_button() }).click();

		await expect.poll(() => vi.mocked(extractFromPhoto).mock.calls.length).toBe(2);
		const [first, second] = vi.mocked(extractFromPhoto).mock.calls;
		expect(second[0]).toBe(first[0]);
	});

	it('同じ写真では読み取れない失敗なら、「もう一度」を出さず、別の写真を選ばせる', async () => {
		vi.mocked(extractFromPhoto).mockResolvedValue({ ...FAILED, needsOtherPhoto: true });
		const screen = await openAndRead();
		await expect.element(screen.getByText('read failed')).toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: m.photo_page_retake_button() }))
			.toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: m.photo_page_again_button() }))
			.not.toBeInTheDocument();
	});
});

describe('読み取った後の「別の写真を選択...」', () => {
	it('値を直した後は、直した値が消えることを確認する', async () => {
		vi.mocked(extractFromPhoto).mockResolvedValue({
			ok: true,
			data: {
				kind: 'monitor_bp',
				reading: { systolic: 128, diastolic: 82, pulse: 65, confidence: 0.95 },
				usage: { inputTokens: 0, outputTokens: 0 }
			}
		});
		const screen = await openAndRead();
		const systolic = screen.getByLabelText(requiredLabel(m.record_systolic_label()));
		await expect.element(systolic).toHaveValue('128');
		await systolic.fill('129');

		await screen.getByRole('button', { name: m.photo_page_retake_button() }).click();

		const dialog = page.getByRole('alertdialog', { name: m.photo_page_retake_confirm_title() });
		await expect.element(dialog).toBeVisible();
		await dialog.getByRole('button', { name: m.leave_confirm_dialog_stay_button() }).click();
		await expect.element(dialog).not.toBeInTheDocument();
		await expect.element(systolic).toHaveValue('129');
	});
});
