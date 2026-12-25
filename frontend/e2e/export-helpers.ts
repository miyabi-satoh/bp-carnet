import type { Download } from '@playwright/test';
import { expect } from './fixtures';
import type { SettingsPage } from './pages/settings-page';

/** 設定画面から CSV を書き出し、お知らせに保存したファイルの名前が出ることを確かめて閉じる。 */
export async function exportCsv(settings: SettingsPage): Promise<Download> {
	const file = await settings.exportCsv();
	await expect(settings.exportedNotice).toContainText(file.suggestedFilename());
	await settings.closeExportedNotice();
	return file;
}
