// 写真で記録の画面の単体テスト (ウェブ・アプリ) で、画面が使うモジュールに替えるもの
// (`vi.mock('$app/navigation', async () => (await import('./page.test-mocks.js')).navigation)`)。
import { vi } from 'vitest';

/** `$app/navigation` */
export const navigation = {
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	refreshAll: vi.fn(),
	preloadCode: vi.fn(async () => {})
};

/** `$app/state` */
export const state = {
	navigating: { to: null },
	page: {
		url: new URL('http://localhost/record/photo'),
		state: {},
		data: { user: { timezone: 'Asia/Tokyo' } }
	}
};

/** `#lib/auth.js` のうち、問い合わせるもの。 */
export const auth = { fetchContactUrl: vi.fn(async () => null) };

/** `#lib/photo-taken-at.js` */
export const photoTakenAt = { photoTakenAt: vi.fn(async () => null) };

/** ホーム画面で選んだ写真。 */
export function jpegPhoto(): File {
	return new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' });
}
