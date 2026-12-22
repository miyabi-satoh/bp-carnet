// 選んだ文字の地の色 (layout.css の `::selection`) が、文字の載っている地とも、文字の色とも見分けられること。
// 地の種類が多い画面を代表に、画面の中の選べる文字をすべて見る。
import type { Page } from '@playwright/test';
import { createRecordsByApi, fetchTimeZone, threeDaysOfMorningAndEvening } from './api-helpers';
import { addDays, startOfWeek, todayIn } from './date-helpers';
import { userTest as test, expect, NO_LOGIN } from './fixtures';
import { HelpTopicPage } from './pages/help-topic-page';
import { HomePage } from './pages/home-page';
import { SettingsPage } from './pages/settings-page';

test.use({ storageState: NO_LOGIN });

/** 範囲の端が分かる濃さ。WCAG 2.2 の 1.4.11 (文字でない部分のコントラスト) の下限。 */
const MIN_GROUND_CONTRAST = 3;
/** 選んだ文字が読める濃さ。WCAG 2.2 の 1.4.3 (本文の文字) の下限。 */
const MIN_TEXT_CONTRAST = 4.5;

/** 画面の中の選べる文字の数と、選んだときに下限を割るもの。地は背景色だけを重ねて求める (見る画面に、画像やグラデーションの地に載る文字は無い)。 */
function checkSelectionColors(page: Page): Promise<{ checked: number; failures: string[] }> {
	return page.evaluate(
		({ minGround, minText }) => {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = 1;
			const context = canvas.getContext('2d', { willReadFrequently: true })!;
			/** 色を順に重ねた結果の相対輝度。oklch の値も canvas が sRGB にする。 */
			const luminance = (colors: string[]) => {
				context.clearRect(0, 0, 1, 1);
				for (const color of colors) {
					context.fillStyle = color;
					context.fillRect(0, 0, 1, 1);
				}
				const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => {
					const c = v / 255;
					return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
				});
				return 0.2126 * r + 0.7152 * g + 0.0722 * b;
			};
			const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

			let checked = 0;
			const failures: string[] = [];
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			while (walker.nextNode()) {
				const text = walker.currentNode.textContent?.trim();
				const element = walker.currentNode.parentElement;
				// SVG の中 (グラフの目盛り) は、選べないようにしてある。
				if (!text || !element?.checkVisibility() || element.closest('svg')) continue;

				const grounds: string[] = [];
				let userSelect = 'auto';
				for (let e: Element | null = element; e; e = e.parentElement) {
					const style = getComputedStyle(e);
					grounds.unshift(style.backgroundColor);
					// 選べるかは、いちばん近い指定 (auto 以外) で決まる。
					if (userSelect === 'auto') userSelect = style.userSelect;
				}
				if (userSelect === 'none') continue;

				checked++;
				const selection = getComputedStyle(element, '::selection');
				const selected = luminance([...grounds, selection.backgroundColor]);
				const ground = contrast(luminance(grounds), selected);
				const letters = contrast(luminance([selection.color]), selected);
				if (ground < minGround || letters < minText) {
					failures.push(`「${text}」 地 ${ground.toFixed(2)}・文字 ${letters.toFixed(2)}`);
				}
			}
			return { checked, failures };
		},
		{ minGround: MIN_GROUND_CONTRAST, minText: MIN_TEXT_CONTRAST }
	);
}

for (const colorScheme of ['light', 'dark'] as const) {
	test(`選んだ文字は、地とも文字とも見分けられる (${colorScheme})`, async ({ page }) => {
		await page.emulateMedia({ colorScheme });
		const weekStart = startOfWeek(todayIn(await fetchTimeZone(page.request)));
		await createRecordsByApi(page.request, threeDaysOfMorningAndEvening(addDays(weekStart, -7)));

		const expectDistinguishable = async () => {
			const { checked, failures } = await checkSelectionColors(page);
			expect(checked).toBeGreaterThan(0);
			expect(failures).toEqual([]);
		};

		const home = new HomePage(page);
		await home.open();
		await expect(page.locator('html')).toHaveClass(
			colorScheme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/
		);
		await expect(home.recordCard('起床後').root).toBeVisible();
		// ツールチップは、ほかと明るさの逆の地に載る。
		await home.header.modeToggle.button.hover();
		await expect(home.tooltip).toBeVisible();
		await expectDistinguishable();

		const settings = new SettingsPage(page);
		await settings.open();
		await expect(settings.account).toBeVisible();
		await expectDistinguishable();

		// 手順の番号は、選んだ文字の地と同じ主色の上に載る。
		const help = new HelpTopicPage(page);
		await help.open('login');
		await expect(help.steps.first()).toBeVisible();
		await expectDistinguishable();
	});
}
