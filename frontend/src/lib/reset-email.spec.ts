import { expect, it } from 'vitest';
import { setResetEmail, takeResetEmail } from './reset-email';

it('渡したメールアドレスは、一度だけ取り出せる', () => {
	setResetEmail(' kyoko@example.com ');
	expect(takeResetEmail()).toBe('kyoko@example.com');
	expect(takeResetEmail()).toBe('');
});

it('メールアドレスでないユーザーIDは渡さず、前に渡したものも消す', () => {
	setResetEmail('kyoko@example.com');
	setResetEmail('sakura');
	expect(takeResetEmail()).toBe('');
});
