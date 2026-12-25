import type { Locator, Page } from '@playwright/test';
import { ja } from '../helpers';
import { LayoutHeader } from './layout-header';

/** メールアドレスの変更の申し込み (`/settings/change-email`)。 */
export class ChangeEmailPage {
	/** この画面には出さない、共通のヘッダー。 */
	readonly header: LayoutHeader;

	constructor(private readonly page: Page) {
		this.header = new LayoutHeader(page);
	}

	get heading(): Locator {
		return this.page.getByRole('heading', {
			level: 1,
			name: ja.settings_change_email_button,
			exact: true
		});
	}
}
