import type { Locator, Page } from '@playwright/test';
import { escapeRegExp, ja } from '../helpers';

/** 期間の切り替え (period-nav.svelte)。ホーム画面とレポートで共通。 */
export class PeriodNav {
	constructor(private readonly page: Page) {}

	private button(name: string): Locator {
		return this.page.getByRole('button', { name, exact: true });
	}

	get weekButton(): Locator {
		return this.button(ja.period_nav_week_button);
	}

	get monthButton(): Locator {
		return this.button(ja.period_nav_month_button);
	}

	/** 名前は表示中の単位で変わる (「前の週」「前の月」、期間の指定中は「前の期間」)。 */
	get prevButton(): Locator {
		return this.oneOf(
			ja.period_nav_prev_week_button,
			ja.period_nav_prev_month_button,
			ja.period_nav_prev_button
		);
	}

	get nextButton(): Locator {
		return this.oneOf(
			ja.period_nav_next_week_button,
			ja.period_nav_next_month_button,
			ja.period_nav_next_button
		);
	}

	private oneOf(...names: string[]): Locator {
		return this.page.getByRole('button', {
			name: new RegExp(`^(${names.map(escapeRegExp).join('|')})$`)
		});
	}

	/** 週の表示中の期間のラベル。押すと今週を表示する。 */
	get thisWeekButton(): Locator {
		return this.jumpButton(ja.period_nav_this_week_button);
	}

	/** 月の表示中の期間のラベル。押すと今月を表示する。 */
	get thisMonthButton(): Locator {
		return this.jumpButton(ja.period_nav_this_month_button);
	}

	/** 名前は「見えている期間、行き先」(例: `9月7日〜13日、今週を表示`)。期間の部分は問わない。 */
	private jumpButton(message: string): Locator {
		const suffix = escapeRegExp(message.replace('{period}', ''));
		return this.page.getByRole('button', { name: new RegExp(`${suffix}$`) });
	}

	/** 期間を指定しているときのラベル。`label` は date-helpers.ts の `rangeLabel`。 */
	rangeButton(label: string): Locator {
		return this.button(label);
	}

	get filterClearButton(): Locator {
		return this.button(ja.period_nav_filter_clear_button);
	}

	/** 「期間を指定」を開き、`from`〜`to` (`YYYY-MM-DD`) で絞り込む。開いていないときに呼ぶ。 */
	async filter(from: string, to: string): Promise<void> {
		await this.page.getByText(ja.period_nav_filter_toggle_label, { exact: true }).click();
		await this.applyFilter(from, to);
	}

	/** 開いている「期間を指定」に入れ直して絞り込む。 */
	async applyFilter(from: string, to: string): Promise<void> {
		await this.page.getByLabel(ja.period_nav_filter_from_label, { exact: true }).fill(from);
		await this.filterTo.fill(to);
		await this.button(ja.period_nav_filter_apply_button).click();
	}

	get filterTo(): Locator {
		return this.page.getByLabel(ja.period_nav_filter_to_label, { exact: true });
	}

	/** 開始日が終了日より後のときに、欄の下に出るエラー。 */
	get filterRangeError(): Locator {
		return this.page.getByText(ja.period_nav_filter_range_error, { exact: true });
	}
}
