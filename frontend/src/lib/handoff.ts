/** 画面から、次に開く画面へ一度だけ値を渡す入れ物。 */
export interface Handoff<T> {
	set(value: T): void;
	/** `set` で渡した値を取り出して消す。無ければ `null`。 */
	take(): T | null;
}

/** ADR: モジュールの変数で渡す (SPA で、画面の移動ではモジュールが読み直されない)。URL・履歴・sessionStorage に
 * 残さずに済み、`File` のように置けないものも渡せる。ページの読み込み直しで消えるので、受け取る側は、無いときも
 * 使えるようにする。 */
export function createHandoff<T>(): Handoff<T> {
	let pending: T | null = null;
	return {
		set(value) {
			pending = value;
		},
		take() {
			const value = pending;
			pending = null;
			return value;
		}
	};
}
