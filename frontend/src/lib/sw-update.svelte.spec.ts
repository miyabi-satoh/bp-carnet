import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { canReloadNow, requestReload } from './sw-update.svelte.js';
import Harness from './sw-update.test-harness.svelte';

describe('holdReload', () => {
	it('新しい版が有効になっても、待たせる条件が外れるまで読み込み直さない', async () => {
		const screen = await render(Harness);
		expect(canReloadNow()).toBe(false);

		requestReload();
		await expect.element(page.getByTestId('can-reload')).toHaveTextContent('false');

		await userEvent.click(page.getByRole('checkbox', { name: '待たせる' }));
		await expect.element(page.getByTestId('can-reload')).toHaveTextContent('true');

		await userEvent.click(page.getByRole('checkbox', { name: '待たせる' }));
		await expect.element(page.getByTestId('can-reload')).toHaveTextContent('false');

		// 画面を離れた (部品を壊した) ら、その条件では待たせない。
		screen.unmount();
		expect(canReloadNow()).toBe(true);
	});
});
