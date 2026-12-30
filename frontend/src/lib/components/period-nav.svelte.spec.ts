import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import * as m from '#lib/paraglide/messages.js';
import { parseLocalDate, periodFor, periodRange } from '#lib/period.js';
import TooltipHost from '#lib/components/tooltip-provider.test-harness.svelte';
import PeriodNav from './period-nav.svelte';

describe('PeriodNav', () => {
	// 9月と10月にまたがる週を見ているときに10月の記録を足すと、最新の記録の日 (defaultAnchor) が10月に変わる。
	it('月をまたぐ週で最新の記録の日が次の月に変わったら、「月」はその月を出す', async () => {
		const september = parseLocalDate('2026-09-30');
		const october = parseLocalDate('2026-10-01');
		const week = periodRange(periodFor('week', september, october));
		const onchange = vi.fn();
		const propsWith = (defaultAnchor: Date) => ({
			component: PeriodNav,
			componentProps: { ...week, timeZone: 'Asia/Tokyo', defaultAnchor, onchange }
		});
		const screen = await render(TooltipHost, propsWith(september));

		await screen.rerender(propsWith(october));
		await screen.getByRole('button', { name: m.period_nav_month_button(), exact: true }).click();

		expect(onchange).toHaveBeenLastCalledWith('2026-10-01', '2026-10-31');
	});
});
