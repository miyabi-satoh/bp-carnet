// アプリ (Capacitor) の中で開いた写真で記録の画面。アプリ内課金の購入経路は E2E (ウェブ) では通らないため、ここで確かめる。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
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
vi.mock('#lib/native-app.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/native-app.js')>()),
	isNativeApp: true
}));
vi.mock('#lib/app-store-purchase.js', () => ({
	onTopupApplied: vi.fn(() => () => {}),
	purchaseTopup: vi.fn(async () => ({ kind: 'granted' })),
	topupDisplayPrice: vi.fn(async () => '¥300')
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
import PhotoPage from './+page.svelte';
import TooltipHost from '#lib/components/tooltip-provider.test-harness.svelte';

const status = (remainingPercent: number): OcrStatus => ({
	enabled: true,
	quotas: [{ kind: 'free', purchasedAt: null, remainingPercent }],
	quotaLow: remainingPercent <= 20,
	purchased: false,
	topupAvailable: true,
	consented: true
});

beforeEach(() => {
	vi.spyOn(photoFileHandoff, 'take').mockReturnValue(
		new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' })
	);
	vi.mocked(extractFromPhoto).mockResolvedValue({
		ok: false,
		code: 'ocr_budget_exhausted',
		message: m.error_ocr_budget_exhausted(),
		blocked: true,
		needsOtherPhoto: false
	});
});

describe('使い切りで読み取れなかった後の買い足し', () => {
	it('買えたら、選んだ写真のまま「読み取り」に戻る', async () => {
		// 画面を開いた時点では残りがあり、読み取りで使い切りと分かる (枠の表示の取り直しが遅れた場合)。
		vi.mocked(fetchOcrStatus).mockResolvedValueOnce(status(10)).mockResolvedValue(status(0));
		const screen = await render(TooltipHost, { component: PhotoPage });

		await screen.getByRole('button', { name: m.photo_page_read_button() }).click();
		await screen.getByRole('button', { name: m.photo_page_topup_button() }).click();

		vi.mocked(fetchOcrStatus).mockResolvedValue(status(100));
		await page.getByRole('button', { name: m.topup_confirm_agree_button() }).click();
		await expect.element(page.getByText(m.topup_confirm_app_succeeded_title())).toBeVisible();

		await expect
			.element(screen.getByRole('button', { name: m.photo_page_read_button() }))
			.toBeInTheDocument();
	});
});
