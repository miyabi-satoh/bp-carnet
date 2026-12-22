import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import * as m from '#lib/paraglide/messages.js';

vi.mock('$app/paths', () => import('#lib/app-paths.test-mock.js'));
vi.mock('#lib/external-navigation.js', () => ({ navigateTo: vi.fn() }));
vi.mock('#lib/payments.js', () => ({ startOcrTopupCheckout: vi.fn() }));
vi.mock('#lib/app-store-purchase.js', () => ({
	purchaseTopup: vi.fn(),
	topupDisplayPrice: vi.fn()
}));
vi.mock('#lib/auth.js', () => ({ fetchContactUrl: vi.fn() }));
vi.mock('#lib/tax.js', () => ({ isTaxIncluded: vi.fn() }));
import { navigateTo } from '#lib/external-navigation.js';
import { startOcrTopupCheckout } from '#lib/payments.js';
import { isTaxIncluded } from '#lib/tax.js';
import TopupConfirmDialog from './topup-confirm-dialog.svelte';
import DialogHarness from './dialog.test-harness.svelte';

beforeEach(() => {
	vi.mocked(startOcrTopupCheckout).mockReset();
	vi.mocked(navigateTo).mockReset();
	vi.mocked(isTaxIncluded).mockReturnValue(false);
});

describe('TopupConfirmDialog', () => {
	it('インボイスの登録の日から、消費税なしを税込みに替えて出す', async () => {
		const screen = await render(DialogHarness, { component: TopupConfirmDialog });

		await screen.getByRole('button', { name: 'open' }).click();
		await expect
			.element(page.getByText(m.topup_confirm_tax_exempt(), { exact: false }))
			.toBeVisible();

		await page.getByRole('button', { name: m.common_cancel_button() }).click();
		vi.mocked(isTaxIncluded).mockReturnValue(true);
		await screen.getByRole('button', { name: 'open' }).click();
		await expect
			.element(page.getByText(m.topup_confirm_tax_included(), { exact: false }))
			.toBeVisible();
		await expect
			.element(page.getByText(m.topup_confirm_tax_exempt(), { exact: false }))
			.not.toBeInTheDocument();
	});

	it('価格・条件・規約類のリンクを出す', async () => {
		const screen = await render(DialogHarness, { component: TopupConfirmDialog });

		await screen.getByRole('button', { name: 'open' }).click();

		await expect.element(page.getByText('300')).toBeVisible();
		await expect.element(page.getByText(m.topup_confirm_term_amount())).toBeVisible();
		await expect.element(page.getByText(m.topup_confirm_term_no_refund())).toBeVisible();
		await expect.element(page.getByText(m.topup_confirm_term_delete())).toBeVisible();
		await expect
			.element(page.getByRole('link', { name: new RegExp(m.terms_title()) }))
			.toHaveAttribute('href', '/terms');
		await expect
			.element(page.getByRole('link', { name: new RegExp(m.privacy_title()) }))
			.toHaveAttribute('href', '/privacy');
		await expect
			.element(page.getByRole('link', { name: new RegExp(m.pricing_title()) }))
			.toHaveAttribute('href', '/pricing');
		await expect
			.element(page.getByRole('link', { name: new RegExp(m.tokushoho_title()) }))
			.toHaveAttribute('href', 'https://amiiby.com/tokushoho/');
		// 区切りの前後に空白を入れず、続けて出す。
		const terms = page.getByRole('link', { name: new RegExp(m.terms_title()) }).element();
		expect(terms.parentElement?.textContent).not.toMatch(/\s/);
	});

	it('同意すると Checkout の URL へ遷移する', async () => {
		vi.mocked(startOcrTopupCheckout).mockResolvedValue({
			ok: true,
			data: { checkoutUrl: 'https://checkout.stripe.test/session' }
		});
		const screen = await render(DialogHarness, { component: TopupConfirmDialog });

		await screen.getByRole('button', { name: 'open' }).click();
		await page.getByRole('button', { name: m.topup_confirm_agree_button() }).click();

		await vi.waitFor(() =>
			expect(navigateTo).toHaveBeenCalledWith('https://checkout.stripe.test/session')
		);
	});

	it('Stripe の画面から「戻る」でページごと戻ったら、もう一度押せて閉じられる', async () => {
		vi.mocked(startOcrTopupCheckout).mockResolvedValue({
			ok: true,
			data: { checkoutUrl: 'https://checkout.stripe.test/session' }
		});
		const screen = await render(DialogHarness, { component: TopupConfirmDialog });
		const agree = page.getByRole('button', { name: m.topup_confirm_agree_button() });

		await screen.getByRole('button', { name: 'open' }).click();
		await agree.click();
		const cancel = page.getByRole('button', { name: m.common_cancel_button() });
		await vi.waitFor(() => expect(navigateTo).toHaveBeenCalled());
		// 送信待ちの間は、同意のボタンの文言を透明にしてスピナーを重ねるので、閉じられないことをキャンセルで見る。
		await expect.element(cancel).toBeDisabled();

		window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));

		await expect.element(agree).toBeEnabled();
		await cancel.click();
		await expect.element(agree).not.toBeInTheDocument();
	});

	it('Checkout の作成に失敗したら、確認ダイアログを閉じて知らせる', async () => {
		vi.mocked(startOcrTopupCheckout).mockResolvedValue({
			ok: false,
			message: '通信エラーが発生しました'
		});
		const screen = await render(DialogHarness, { component: TopupConfirmDialog });

		await screen.getByRole('button', { name: 'open' }).click();
		await page.getByRole('button', { name: m.topup_confirm_agree_button() }).click();

		await expect.element(page.getByText('通信エラーが発生しました')).toBeVisible();
		await expect
			.element(page.getByRole('button', { name: m.topup_confirm_agree_button() }))
			.not.toBeInTheDocument();
		expect(navigateTo).not.toHaveBeenCalled();
	});
});
