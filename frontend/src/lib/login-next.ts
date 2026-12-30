import { resolve } from '$app/paths';

/** ログインの後に開く画面を渡すクエリの名前 (サーバーの外部ログインの開始の `next` と同じ、src/api/auth.rs)。 */
const NEXT_PARAM = 'next';

/** `next` の長さの上限。サーバーの `MAX_NEXT_LEN` (src/api/auth.rs) と同じ。 */
const MAX_NEXT_LEN = 1024;

/** ログインの後に開いてよい、サイトの中のパス (クエリを含む)。サーバーの `safe_next` (src/api/auth.rs) と同じ判定で、
 * 別のサイト (`//`・`\`)・API・ログイン画面へは送らない。 */
export function safeNext(next: string | null): string | null {
	if (next === null || next.length > MAX_NEXT_LEN) return null;
	if (!next.startsWith('/') || next.startsWith('//')) return null;
	// ASCII の表示できる文字だけ (パーセントエンコード済みのパス)。
	if (!/^[\x21-\x7e]+$/.test(next) || next.includes('\\')) return null;
	const path = next.split(/[?#]/, 1)[0];
	if (['/api', '/login'].some((prefix) => path === prefix || path.startsWith(`${prefix}/`)))
		return null;
	return next;
}

/** ログイン画面の URL。`from` (開こうとしていた画面) を `next` に入れ、ログインの後にそこへ戻す。
 * ホームなら付けない (ログインの後はもともとホームを開く)。 */
export function loginUrlFrom(from: { pathname: string; search: string }): string {
	const login = resolve('login');
	const next = safeNext(from.pathname + from.search);
	if (next === null || next === resolve('/')) return login;
	return `${login}?${new URLSearchParams({ [NEXT_PARAM]: next })}`;
}

/** ログイン画面の URL の `next` のうち、開いてよいもの。 */
export function nextFrom(url: {
	searchParams: { get(name: string): string | null };
}): string | null {
	return safeNext(url.searchParams.get(NEXT_PARAM));
}

/** 外部のログインを始める API の URL。`next` があれば渡し、ログインの後にサーバーがそこへ戻す。
 * `disableAutoLogin` は LINE だけで使う (LINE の自動ログインに失敗した後のやり直し、docs/authentication.md)。 */
export function externalLoginUrl(
	provider: string,
	next: string | null,
	{ disableAutoLogin = false }: { disableAutoLogin?: boolean } = {}
): string {
	const params = new URLSearchParams({
		...(next !== null && { [NEXT_PARAM]: next }),
		...(disableAutoLogin && { disableAutoLogin: 'true' })
	});
	const start = `/api/v1/auth/${provider}/login`;
	return params.size === 0 ? start : `${start}?${params}`;
}
