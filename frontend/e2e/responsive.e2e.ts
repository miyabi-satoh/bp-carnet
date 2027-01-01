// 主要な画面が、スマホの幅 (既定の Pixel 7) と PC の幅の両方で崩れないこと。
// 横スクロールが出ず、主要な操作が見えて押せるかを見る。記録を作るため、ログイン後の画面は使い捨てユーザーで流す。
import {
	createRecordsByApi,
	createUserByApi,
	fetchToday,
	logInByApi,
	threeDaysOfMorningAndEvening
} from './api-helpers';
import { addDays, startOfWeek } from './date-helpers';
import { test, expect, NO_LOGIN } from './fixtures';
import {
	expectNoHorizontalOverflow,
	expectNoHorizontalScroll,
	isAbove,
	ja,
	longUsername,
	settledBox
} from './helpers';
import { HomePage } from './pages/home-page';
import { LoginPage } from './pages/login-page';
import { SettingsPage } from './pages/settings-page';
import { uniquePassword } from './user-helpers';

test.use({ storageState: NO_LOGIN });

/**
 * ADR: PC の幅は project を足さず、このファイルの中で画面の大きさを切り替えて流す。project にすると
 * すべてのシナリオがブラウザーごとにもう1回ずつ流れるが、幅で変わるのは画面の組み方だけで、このファイルで足りるため。1280×800 はノート PC でよくある大きさで、`lg` (1024px) を超える。
 */
const LAYOUTS = [
	{ name: 'スマホの幅', wide: false, use: {} },
	{
		name: 'PC の幅',
		wide: true,
		use: {
			viewport: { width: 1280, height: 800 },
			isMobile: false,
			hasTouch: false,
			deviceScaleFactor: 1
		}
	}
];

for (const { name, wide, use } of LAYOUTS) {
	test.describe(name, () => {
		test.use(use);

		test('ログイン画面', async ({ page }) => {
			const login = new LoginPage(page);
			await login.open();
			await expect(login.username).toBeVisible();
			await expect(login.submitButton).toBeInViewport();
			await expectNoHorizontalScroll(page);
		});

		test('設定に、切れ目のない長いユーザー ID が折り返して出る', async ({
			page,
			adminRequest,
			adminUserCleanup
		}) => {
			const username = longUsername();
			const password = uniquePassword();
			adminUserCleanup.add(username, password);
			await createUserByApi(adminRequest, username, password);
			await logInByApi(page.request, username, password);

			const settings = new SettingsPage(page);
			await settings.open();
			await expect(settings.username(username)).toBeVisible();
			// カードがはみ出した分を切り取るので、ページの横スクロールでは分からない。
			await expectNoHorizontalOverflow(settings.username(username));
		});

		test('メイン画面・記録フォーム・印刷用レポート・設定', async ({
			page,
			throwawayUser: user
		}) => {
			// 明日以降の日付は登録できないので、前の週に置く。画面はその週から始まる。
			const weekStart = startOfWeek(await fetchToday(page.request));
			await createRecordsByApi(page.request, threeDaysOfMorningAndEvening(addDays(weekStart, -7)));

			const home = new HomePage(page);
			await home.open();
			await home.chart.waitForLines(4);
			await expect(home.header.userMenuButton).toBeVisible();
			await expect(home.periodNav.prevButton).toBeVisible();
			await expectNoHorizontalScroll(page);

			if (!wide) {
				const morning = home.stats.averageCard(ja.bp_stats_morning_average_label);
				const evening = home.stats.averageCard(ja.bp_stats_evening_average_label);
				// ふつうの文字の大きさでは横に並べる。
				expect((await settledBox(evening)).y).toBe((await settledBox(morning)).y);
				// 文字を150%にすると横に収まらないので、縦に並べる。
				await page.evaluate(() => (document.documentElement.style.fontSize = '150%'));
				expect(await isAbove(morning, evening)).toBe(true);
				await expectNoHorizontalOverflow(morning);
				await expectNoHorizontalOverflow(evening);
				await page.evaluate(() => (document.documentElement.style.fontSize = ''));
			}

			// 記録の追加は画面下端に固定したバーから。
			await expect(home.addRecordButton).toBeInViewport();
			const sheet = await home.openAddSheet();
			// 記録フォームは、スマホでは下端からのシート、`sm` 以上では中央のダイアログ。
			await expect(sheet.createButton).toBeInViewport();
			const box = await settledBox(sheet.root);
			const viewportHeight = page.viewportSize()!.height;
			if (wide) {
				expect(Math.abs(box.y + box.height / 2 - viewportHeight / 2)).toBeLessThanOrEqual(1);
			} else {
				expect(Math.abs(box.y + box.height - viewportHeight)).toBeLessThanOrEqual(1);
			}
			await page.keyboard.press('Escape');
			await expect(sheet.root).toBeHidden();

			const report = await home.openReport();
			await report.chart.waitForLines(4);
			await expect(report.printButton).toBeVisible();
			await expectNoHorizontalScroll(page);
			// 広い幅では紙面と同じく、平均 (左) とグラフ (右) を横に並べ、
			// 表は上・下の血圧を別の列にする。スマホ幅では縦に積み、1列にまとめる。
			const averageBox = await settledBox(
				report.stats.averageCard(ja.bp_stats_morning_average_label)
			);
			const legendBox = await settledBox(report.chart.legend);
			const systolicHeader = report.columnHeader(ja.record_systolic_label);
			const pairHeader = report.columnHeader(ja.record_bp_pair_label);
			if (wide) {
				expect(legendBox.x).toBeGreaterThanOrEqual(averageBox.x + averageBox.width);
				await expect(systolicHeader).toBeVisible();
				await expect(pairHeader).toBeHidden();

				// 紙面のグラフは、右端の日付まで枠に収まる。紙面の幅は OS で違うので、実測に近い幅で見る
				// (iOS の A4 縦・iOS の A4 横・Chromium の A4 横)。幅で変わるのは割り付けだけなので、紙には出さない。
				const screenSize = page.viewportSize()!;
				await page.emulateMedia({ media: 'print' });
				for (const width of [983, 997, 1032]) {
					await page.setViewportSize({ width, height: 800 });
					const area = await settledBox(report.chart.printArea);
					const drawing = await settledBox(report.chart.printDrawing);
					// 1px 未満のずれは、幅の端数の丸め。
					expect(drawing.x).toBeGreaterThan(area.x - 1);
					expect(drawing.x + drawing.width).toBeLessThan(area.x + area.width + 1);
					const card = await settledBox(report.chart.printCard);
					const lastDate = await settledBox(report.chart.printDateLabels.last());
					expect(lastDate.x + lastDate.width).toBeLessThanOrEqual(card.x + card.width);
				}
				await page.emulateMedia({ media: null });
				await page.setViewportSize(screenSize);
			} else {
				expect(legendBox.y).toBeGreaterThanOrEqual(averageBox.y + averageBox.height);
				await expect(systolicHeader).toBeHidden();
				await expect(pairHeader).toBeVisible();
			}

			const settings = new SettingsPage(page);
			await settings.open();
			await expect(settings.username(user.username)).toBeVisible();
			await expect(settings.timeZone).toBeVisible();
			await expect(settings.exportCsvButton).toBeEnabled();
			await expectNoHorizontalScroll(page);
		});
	});
}
