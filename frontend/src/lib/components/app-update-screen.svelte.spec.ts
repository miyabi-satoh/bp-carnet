import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { APP_STORE_URL } from '#lib/app-store-link.js';
import * as m from '#lib/paraglide/messages.js';
import AppUpdateScreen from './app-update-screen.svelte';

describe('AppUpdateScreen', () => {
	it('App Store の BP Carnet のページへのリンクを出す', async () => {
		render(AppUpdateScreen);

		await expect
			.element(page.getByRole('link', { name: m.common_app_store_link() }))
			.toHaveAttribute('href', APP_STORE_URL);
	});
});
