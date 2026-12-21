// アイコンだけのボタンと、ラベルにない補足のツールチップ (with-tooltip.svelte)。
// ポインターを合わせたときと、Tab でたどったときに出ることを見る。
// 記録カードの操作を見るため、ほかのテストの記録が混ざらない使い捨てユーザーで流す。
import { createRecordsByApi, fetchTimeZone } from './api-helpers';
import { todayIn } from './date-helpers';
import { userTest as test, expect, NO_LOGIN } from './fixtures';
import { ja } from './helpers';
import { HomePage } from './pages/home-page';

test.use({ storageState: NO_LOGIN });

test('アイコンだけのボタンは、ポインターを合わせても Tab でたどっても名前のツールチップを出す', async ({
	page
}) => {
	const today = todayIn(await fetchTimeZone(page.request));
	await createRecordsByApi(page.request, [
		{ localMeasuredAt: `${today}T07:00`, systolic: 120, diastolic: 80, memo: '起床後' }
	]);
	const home = new HomePage(page);
	await home.open();
	const { tooltip } = home;

	await home.header.modeToggle.button.hover();
	await expect(tooltip).toHaveText(ja.theme_toggle_label);

	// ヘッダーの帯は、テーマの次がユーザーメニュー。ポインターで開いたものは、離してから閉じる
	// (Provider を部品ごとに置いているので、ポインターとフォーカスで2つ同時に開きうる。with-tooltip.svelte)。
	await page.mouse.move(0, 0);
	await expect(tooltip).toHaveCount(0);
	await home.header.modeToggle.button.focus();
	await page.keyboard.press('Tab');
	await expect(home.header.userMenuButton).toBeFocused();
	await expect(tooltip).toHaveText(ja.layout_user_menu_label);

	const card = home.recordCard('起床後');
	await card.editButton.hover();
	await expect(tooltip).toHaveText(ja.common_edit_tooltip);
	await card.deleteButton.hover();
	await expect(tooltip).toHaveText(ja.common_delete_tooltip);

	// 前後のボタンは、表示中の単位で押すと起きることを出す。
	await home.periodNav.prevButton.hover();
	await expect(tooltip).toHaveText(ja.period_nav_prev_week_button);
	await home.periodNav.monthButton.click();
	await home.periodNav.nextButton.hover();
	await expect(tooltip).toHaveText(ja.period_nav_next_month_button);

	// 期間のラベルは、見えない行き先を補う。
	await home.periodNav.thisMonthButton.hover();
	await expect(tooltip).toHaveText(ja.period_nav_this_month_tooltip);

	// Esc で閉じる (WCAG 2.2 の 1.4.13)。
	await page.keyboard.press('Escape');
	await expect(tooltip).toHaveCount(0);

	// ダイアログを開いて最初のボタン (×) にフォーカスが移っても、押して開いたなら出さない。
	await page.mouse.move(0, 0);
	const sheet = await home.openAddSheet();
	await expect(sheet.root).toBeVisible();
	await expect(tooltip).toHaveCount(0);
});
