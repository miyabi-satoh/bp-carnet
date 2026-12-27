// ユーザー管理 (一覧・追加・凍結・削除の予約・パスワードの再設定・閲覧)。共有の管理者で流す。
// 操作する相手は、画面から追加したユーザーか、API で作った使い捨てユーザー (`managedUser`) にする。
import { createRecordByApi, fetchToday, loginStatus } from './api-helpers';
import { mockAdminVerification } from './auth-mocks';
import { test, expect, NO_LOGIN } from './fixtures';
import {
	errorResponse,
	expectNoHorizontalOverflow,
	expectNoHorizontalScroll,
	ja,
	longUsername,
	uniqueId,
	waitForApiResponse
} from './helpers';
import { AdminUsersPage } from './pages/admin-users-page';
import type { DialogResult } from './pages/dialog-result';
import { HomePage } from './pages/home-page';
import { uniquePassword } from './user-helpers';

/** 結果に差し替わったダイアログを閉じる。 */
async function closeResult(result: DialogResult) {
	await result.closeButton.click();
	await expect(result.root).toBeHidden();
}

test.describe('確認コードを求める構成', () => {
	test('違うコードではエラーを出し、合うコードを入れると一覧が出る', async ({ page }) => {
		await mockAdminVerification(page, { enrolled: true, verified: false }, '123456');
		const adminUsers = new AdminUsersPage(page);
		await adminUsers.open();

		await adminUsers.codeGate.submit('000000');
		await expect(adminUsers.codeGate.invalidCodeError).toBeVisible();
		await expect(adminUsers.addButton).toBeHidden();

		await adminUsers.codeGate.submit('123456');
		await expect(adminUsers.addButton).toBeVisible();
	});

	test('コード違い以外で断られたら、ダイアログで知らせる', async ({ page }) => {
		await mockAdminVerification(page, { enrolled: true, verified: false }, '123456');
		await page.route('**/api/v1/admin/verification', (route) =>
			route.request().method() === 'POST'
				? route.fulfill(errorResponse(429, 'too_many_requests'))
				: route.fallback()
		);
		const adminUsers = new AdminUsersPage(page);
		await adminUsers.open();

		await adminUsers.codeGate.submit('123456');
		await expect(adminUsers.codeGate.errorDialog).toContainText(ja.error_too_many_requests);
		await expect(adminUsers.codeGate.invalidCodeError).toBeHidden();
	});

	test('このログインで通していれば、入力を出さずに一覧を出す', async ({ page }) => {
		await mockAdminVerification(page, { enrolled: true, verified: true }, '123456');
		const adminUsers = new AdminUsersPage(page);
		await adminUsers.open();

		await expect(adminUsers.addButton).toBeVisible();
		await expect(adminUsers.codeGate.code).toBeHidden();
	});

	test('開いている間に1時間が過ぎて断られたら、確認コードの入力に戻す', async ({ page }) => {
		await mockAdminVerification(page, { enrolled: true, verified: true }, '123456');
		const adminUsers = new AdminUsersPage(page);
		await adminUsers.open();
		// 一覧の読み込みは通し、開いた後の操作 (ユーザーの追加) だけを断る。
		await page.route('**/api/v1/admin/users', (route) =>
			route.request().method() === 'POST'
				? route.fulfill(errorResponse(403, 'admin_verification_required'))
				: route.fallback()
		);

		const dialog = await adminUsers.openAddUser();
		const password = uniquePassword();
		await dialog.fill(uniqueId('e2e-expired'), password);
		await dialog.submitButton.click();

		await expect(adminUsers.codeGate.code).toBeVisible();
		await page.unroute('**/api/v1/admin/users');
		await adminUsers.codeGate.submit('123456');
		await expect(adminUsers.addButton).toBeVisible();
	});

	test('認証アプリが登録されていなければ、端末での登録を案内する', async ({ page }) => {
		await mockAdminVerification(page, { enrolled: false, verified: false }, '123456');
		const adminUsers = new AdminUsersPage(page);
		await adminUsers.open();

		await expect(adminUsers.codeGate.notEnrolledNotice).toBeVisible();
		await expect(adminUsers.codeGate.code).toBeHidden();
	});
});

test('画面からユーザーを追加すると、一覧に出てそのユーザーでログインできる', async ({
	page,
	adminUserCleanup,
	newLoggedOutRequest
}) => {
	const username = uniqueId('e2e-added');
	const password = uniquePassword();
	adminUserCleanup.add(username, password);

	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();
	const dialog = await adminUsers.openAddUser();
	await dialog.fill(username, password);
	await dialog.submitButton.click();
	await expect(dialog.done.root).toContainText(
		ja.admin_users_add_done_description.replace('{username}', username)
	);
	await closeResult(dialog.done);

	await expect(adminUsers.userCard(username)).toContainText(ja.admin_users_status_active);
	// 管理者の `page` のログイン状態を替えないよう、別のコンテキストで試す。
	expect(await loginStatus(await newLoggedOutRequest(), username, password)).toBe(200);
});

test('凍結するとログインできず、削除の予約と取り消しを経て解除するとログインできる', async ({
	page,
	managedUser: user
}) => {
	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();
	const card = adminUsers.userCard(user.username);

	await adminUsers.freezeButton(user.username).click();
	await expect(card).toContainText(ja.admin_users_status_frozen);
	expect(await loginStatus(user.request, user.username, user.password)).toBe(403);

	// 削除は凍結中のユーザーにだけ出る。確認にはユーザー ID を入れる。
	const dialog = await adminUsers.openDeleteUser(user.username);
	await expect(dialog.submitButton).toBeDisabled();
	await dialog.confirmation.fill(user.username);
	await dialog.submitButton.click();
	await closeResult(dialog.scheduled);
	await expect(card).toContainText(ja.admin_users_status_deletion_scheduled);

	await adminUsers.cancelDeletionButton(user.username).click();
	await expect(card).toContainText(ja.admin_users_status_frozen);
	await expect(card).not.toContainText(ja.admin_users_status_deletion_scheduled);

	await adminUsers.unfreezeButton(user.username).click();
	await expect(card).toContainText(ja.admin_users_status_active);
	expect(await loginStatus(user.request, user.username, user.password)).toBe(200);
});

test('OCRの累計の金額の上限を変えると、ダイアログが閉じて一覧に上限と使用額が出て、開き直して変え直せる', async ({
	page,
	managedUser: user
}) => {
	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();
	const card = adminUsers.userCard(user.username);

	const dialog = await adminUsers.openOcrLimit(user.username);
	// 見出しの × ではなく、最初の入力欄にフォーカスが入る。
	await expect(dialog.budgetMode).toBeFocused();
	await dialog.budgetMode.selectOption('custom');
	await dialog.budget.fill('200');
	await dialog.submitButton.click();
	await expect(dialog.root).toBeHidden();
	await expect(card).toContainText(
		ja.admin_users_ocr_limit_summary.replace('{budget}', '200').replace('{spent}', '0')
	);

	// 閉じきらないと覆いが残って押せないため、開き直せることまで確かめる。
	const reopened = await adminUsers.openOcrLimit(user.username);
	await expect(reopened.budget).toHaveValue('200');
	await expect(reopened.submitButton).toBeEnabled();

	// 無制限にすると、金額の代わりに「無制限」と出る。
	await reopened.budgetMode.selectOption('unlimited');
	await reopened.submitButton.click();
	await expect(reopened.root).toBeHidden();
	await expect(card).toContainText(
		ja.admin_users_ocr_limit_summary_unlimited.replace('{spent}', '0')
	);
});

test('パスワードを再設定すると、新しいパスワードでだけログインできる', async ({
	page,
	managedUser: user
}) => {
	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();

	const newPassword = uniquePassword();
	const resetDialog = await adminUsers.openResetPassword(user.username);
	await resetDialog.newPassword.fill(newPassword);
	await resetDialog.newPasswordConfirmation.fill(newPassword);
	// Argon2 を回すため、debug ビルドの並列実行では expect の待ち時間を超えうる。応答そのものを待つ。
	const reset = waitForApiResponse(page, 'PUT', `/admin/users/${user.id}/password`);
	await resetDialog.submitButton.click();
	expect((await reset).ok()).toBe(true);
	// 後片付け (→ fixtures.ts) は今のパスワードでログインし直すため、書き換えておく。
	const oldPassword = user.password;
	user.password = newPassword;
	await closeResult(resetDialog.done);

	expect(await loginStatus(user.request, user.username, oldPassword)).toBe(401);
	expect(await loginStatus(user.request, user.username, newPassword)).toBe(200);
});

test('切れ目のない長いユーザー ID でも、一覧とダイアログが横にはみ出さない', async ({
	page,
	adminUserCleanup
}) => {
	const username = longUsername();
	const password = uniquePassword();
	adminUserCleanup.add(username, password);

	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();
	const addUser = await adminUsers.openAddUser();
	await addUser.fill(username, password);
	await addUser.submitButton.click();
	await expect(addUser.done.root).toContainText(username);
	await expectNoHorizontalOverflow(addUser.done.root);
	await closeResult(addUser.done);

	await expect(adminUsers.userCard(username)).toBeVisible();
	await expectNoHorizontalScroll(page);

	const ocrLimit = await adminUsers.openOcrLimit(username);
	await expect(ocrLimit.root).toBeVisible();
	await expectNoHorizontalOverflow(ocrLimit.root);
	await page.keyboard.press('Escape');
	await expect(ocrLimit.root).toBeHidden();

	const resetPassword = await adminUsers.openResetPassword(username);
	await expect(resetPassword.root).toBeVisible();
	await expectNoHorizontalOverflow(resetPassword.root);
	await page.keyboard.press('Escape');
	await expect(resetPassword.root).toBeHidden();

	await adminUsers.freezeButton(username).click();
	const deleteUser = await adminUsers.openDeleteUser(username);
	await expect(deleteUser.root).toBeVisible();
	await expectNoHorizontalOverflow(deleteUser.root);
});

test('一覧は、ユーザー ID か名前で打つそばから絞り込み、当てはまる人数を出す', async ({
	page,
	managedUser: user
}) => {
	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();
	await expect(adminUsers.userCard(user.username)).toBeVisible();

	// 大文字・全角で打っても当てはまる。
	await adminUsers.search.fill(user.username.toUpperCase());
	await expect(adminUsers.userCards).toHaveCount(1);
	await expect(adminUsers.userCard(user.username)).toBeVisible();
	await expect(adminUsers.filteredCount(1)).toBeVisible();

	await adminUsers.search.fill(uniqueId('no-such-user'));
	await expect(adminUsers.userCards).toHaveCount(0);
	await expect(adminUsers.noMatch).toBeVisible();

	await adminUsers.search.clear();
	await expect(adminUsers.userCard(user.username)).toBeVisible();
	await expect(adminUsers.totalCount).toBeVisible();
});

test('ユーザーの閲覧ページで、アカウント情報と記録を見られる', async ({
	page,
	managedUser: user
}) => {
	// 閲覧ページの初期表示は、対象ユーザーのタイムゾーンでの今週。
	const today = await fetchToday(user.request);
	await createRecordByApi(user.request, {
		localMeasuredAt: `${today}T07:00`,
		systolic: 124,
		diastolic: 82,
		memo: '起床後'
	});

	const adminUsers = new AdminUsersPage(page);
	await adminUsers.open();
	const detail = await adminUsers.openDetail(user.username, user.id);
	await expect(detail.heading(user.username)).toBeVisible();
	await expect(detail.auditNotice).toBeVisible();

	await expect(detail.accountRow(ja.admin_user_detail_status_label)).toContainText(
		ja.admin_users_status_active
	);
	await expect(detail.accountRow(ja.admin_user_detail_login_method_label)).toContainText(
		ja.admin_user_detail_login_method_password
	);

	// 読み取り専用のため、記録カードに編集ボタンは出ない。
	const { records } = detail;
	await expect(records.getByText('起床後', { exact: true })).toBeVisible();
	await expect(detail.stats.averageCard(ja.bp_stats_morning_average_label)).toContainText(
		/124\s*\/\s*82/
	);
	await expect(detail.recordEditButtons).toHaveCount(0);
	await expect(detail.recordDeleteButtons).toHaveCount(0);
});

test.describe('一般ユーザー', () => {
	test.use({ storageState: NO_LOGIN });

	test('管理画面の入口が出ず、URL を直接開いてもメイン画面へ戻される', async ({
		page,
		throwawayUser: user
	}) => {
		const home = new HomePage(page);
		await home.open();
		await home.header.userMenuButton.click();
		await expect(home.header.menuItem(ja.settings_title)).toBeVisible();
		await expect(home.header.menuItem(ja.admin_users_menu_link)).toHaveCount(0);

		for (const path of ['/admin/users', `/admin/users/${user.id}`]) {
			await page.goto(path);
			await page.waitForURL('/');
			await expect(home.heading).toBeVisible();
		}
		expect((await page.request.get('/api/v1/admin/users')).status()).toBe(403);
	});
});
