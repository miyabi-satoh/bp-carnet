import { describe, expect, it } from 'vitest';
import { page, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../routes/layout.css';
import {
	DEFAULT_VISIBLE_SERIES_KEYS,
	type ChartPoint,
	type ChartSeriesKey
} from '#lib/bp-chart.js';
import * as m from '#lib/paraglide/messages.js';
import BpChart from './bp-chart.svelte';

const none = {
	morningSystolic: null,
	morningDiastolic: null,
	eveningSystolic: null,
	eveningDiastolic: null
};
/** 1日目は朝だけ、2日目は夜だけ測った2日。 */
const data: ChartPoint[] = [
	{ ...none, date: new Date(2026, 8, 7), morningSystolic: 131, morningDiastolic: 81 },
	{ ...none, date: new Date(2026, 8, 8), eveningSystolic: 122, eveningDiastolic: 72 }
];

const tooltip = () => document.querySelector('.lc-tooltip-root');

async function renderChart(visibleKeys: readonly ChartSeriesKey[]) {
	await page.viewport(800, 600);
	const screen = await render(BpChart, {
		data,
		visibleKeys: [...visibleKeys],
		containerClass: 'h-60'
	});
	return screen.getByRole('img', { name: m.bp_chart_label() });
}

/** `x` の近くの日にポインターを合わせ、吹き出しの文を返す。グラフは近い日を探す準備を非同期で終えるので、
 * 出るまで繰り返し呼ぶ。同じ位置では動いたことにならないため、呼ぶたびに1px ずらす。 */
function hoverer(chart: Locator, x: number) {
	let shift = 0;
	return async () => {
		shift = 1 - shift;
		await userEvent.hover(chart, { position: { x: x + shift, y: 100 } });
		return tooltip()?.textContent;
	};
}

/** 1日目・2日目の点の近く (幅 800px の枠の左端・右端の近く)。 */
const FIRST_DAY_X = 60;
const SECOND_DAY_X = 740;

describe('BpChart の吹き出し', () => {
	it('片方だけ測った日に触れると、測った値だけを出す', async () => {
		const chart = await renderChart(DEFAULT_VISIBLE_SERIES_KEYS);

		await expect.poll(hoverer(chart, FIRST_DAY_X)).toContain('131');
		expect(tooltip()?.textContent).toContain('81');
		expect(tooltip()?.textContent).toContain(m.bp_chart_morning_systolic_label());
		expect(tooltip()?.textContent).not.toContain(m.bp_chart_evening_systolic_label());

		await expect.poll(hoverer(chart, SECOND_DAY_X)).toContain('122');
		expect(tooltip()?.textContent).not.toContain(m.bp_chart_morning_systolic_label());
	});

	it('表示中の系列に値の無い日に触れても、空の吹き出しを出さない', async () => {
		const chart = await renderChart(['eveningSystolic']);

		await expect.poll(hoverer(chart, SECOND_DAY_X)).toContain('122');
		await expect.poll(hoverer(chart, FIRST_DAY_X)).toBe('');
		// 枠だけが残っていない。
		expect(document.querySelector('.lc-tooltip-content > *')).toBeNull();
	});
});
