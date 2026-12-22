// 単体テストで `#lib/password.js` の問い合わせに替えるもの。ほかの項目は本物を使う。
import type { fetchPasswordPolicy as original } from '#lib/password.js';

/** 8文字以上だけを求めるポリシーを返す。 */
export const fetchPasswordPolicy: typeof original = async () => ({
	ok: true,
	data: { minLength: 8, requiredClasses: [] }
});
