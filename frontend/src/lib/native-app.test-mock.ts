// 単体テストで、ウェブで開いたときの `#lib/native-app.js` に替えるもの
// (`vi.mock('#lib/native-app.js', () => import('#lib/native-app.test-mock.js'))`)。

export const isNativeApp = false;

/** Node には相対 URL の基点が無いので、呼び先のオリジンを与える。 */
export const API_ORIGIN = 'http://localhost';

export function appToken(): Promise<string | null> {
	return Promise.resolve(null);
}
