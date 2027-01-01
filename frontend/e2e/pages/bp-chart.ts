import type { Locator, Page } from '@playwright/test';
import { ja } from '../helpers';
import { waitForChart } from '../page-waits';

/** 血圧のグラフ (bp-chart.svelte) と系列の表示切り替え。ホーム画面とレポートで共通。 */
export class BpChart {
	constructor(private readonly page: Page) {}

	/** 系列の表示切り替えボタンの並び。記録が2日分に満たないとグラフごと出ない。 */
	get legend(): Locator {
		return this.page.getByRole('group', { name: ja.bp_chart_series_toggle_group_label });
	}

	/** 系列の表示切り替えボタン。`label` は `ja.bp_chart_morning_systolic_label` などの系列名。 */
	seriesToggle(label: string): Locator {
		return this.legend.getByRole('button', { name: label, exact: true });
	}

	/** グラフの描かれる枠。 */
	get area(): Locator {
		return this.page.locator('[data-slot="chart"]');
	}

	/** 紙面のグラフの描かれる枠。紙面では、画面用のグラフの代わりに紙面用のグラフだけが見える。 */
	get printArea(): Locator {
		return this.area.filter({ visible: true });
	}

	/** 紙面のグラフを囲むカード。 */
	get printCard(): Locator {
		return this.printArea.locator('..');
	}

	/** 紙面のグラフの絵。軸の文字も1つずつ `svg` に入っているので、外側のものに絞る。 */
	get printDrawing(): Locator {
		return this.printArea.locator('svg.lc-layout-svg');
	}

	/** 紙面のグラフの日付の文字。 */
	get printDateLabels(): Locator {
		return this.printArea.locator('.lc-axis-tick-label', { hasText: '/' });
	}

	/** 描かれた折れ線 (系列ごとに1本)。 */
	get lines(): Locator {
		return this.page.locator('.lc-path');
	}

	/** `count` 本の折れ線が描き終わるまで待つ (→ waitForChart)。 */
	async waitForLines(count: number): Promise<void> {
		await waitForChart(this.page, count);
	}
}
