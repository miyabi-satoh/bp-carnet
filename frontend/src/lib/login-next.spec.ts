import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/paths', () => import('#lib/app-paths.test-mock.js'));
import { externalLoginUrl, loginUrlFrom, nextFrom, safeNext } from './login-next';

describe('safeNext', () => {
	it('サイトの中のパスは、クエリごと通す', () => {
		expect(safeNext('/report?from=2026-12-01')).toBe('/report?from=2026-12-01');
		expect(safeNext('/settings')).toBe('/settings');
	});

	it.each([
		null,
		'',
		'https://evil.example/',
		'//evil.example/',
		'/\\evil.example',
		'/api/v1/records/export',
		'/api',
		'/api?x=1',
		'/login',
		'/login?next=/settings',
		'/記録',
		`/${'a'.repeat(1024)}`
	])('%s は通さない', (next) => {
		expect(safeNext(next)).toBeNull();
	});
});

describe('loginUrlFrom', () => {
	it('開こうとしていた画面を next に入れ、ログイン画面の URL から取り出せる', () => {
		const login = loginUrlFrom({ pathname: '/report', search: '?from=2026-12-01' });

		expect(nextFrom(new URL(login, 'https://bp.example'))).toBe('/report?from=2026-12-01');
	});

	it('ホームとログイン画面からは next を付けない', () => {
		expect(loginUrlFrom({ pathname: '/', search: '' })).toBe('/login');
		expect(loginUrlFrom({ pathname: '/login', search: '' })).toBe('/login');
	});
});

describe('externalLoginUrl', () => {
	it('next があれば、外部のログインの開始に渡す', () => {
		expect(externalLoginUrl('google', '/report?from=2026-12-01')).toBe(
			'/api/v1/auth/google/login?next=%2Freport%3Ffrom%3D2026-12-01'
		);
		expect(externalLoginUrl('line', null)).toBe('/api/v1/auth/line/login');
	});

	it('LINE の自動ログインを使わないやり直しを、next と一緒に渡せる', () => {
		expect(externalLoginUrl('line', '/report', { disableAutoLogin: true })).toBe(
			'/api/v1/auth/line/login?next=%2Freport&disableAutoLogin=true'
		);
	});
});
