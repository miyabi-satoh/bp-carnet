import type { Locator, Page } from '@playwright/test';
import { ja } from '../helpers';
import { HomePage } from './home-page';

/** ページの本文の代わりに出すエラーの画面 (`routes/+error.svelte`)。 */
export class ErrorPage {
	constructor(private readonly page: Page) {}

	/** 無いページを開いたときの見出し。 */
	get notFoundHeading(): Locator {
		return this.page.getByRole('heading', { name: ja.error_page_not_found_title });
	}

	/** 「ホームへ」。 */
	async goHome(): Promise<HomePage> {
		await this.page.getByRole('link', { name: ja.error_page_home_button, exact: true }).click();
		return new HomePage(this.page);
	}
}
