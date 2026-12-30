import { beforeNavigate, goto, type BeforeNavigate } from '$app/navigation';
import { isShallowGoto } from '#lib/shallow-history.js';
import { holdReload } from '#lib/sw-update.svelte.js';

/** `gotoIgnoringBusy` で移っている間か。 */
let ignoringBusy = false;

/** 送信中でも止めずに移る (入力していれば確認は出す)。送信の応答でログインが切れていたと分かり、
 * 送り直しても同じく断られるときに使う。送信中は移動を止めるので、そのままでは画面を移れないため。 */
export async function gotoIgnoringBusy(...args: Parameters<typeof goto>): Promise<void> {
	ignoringBusy = true;
	try {
		// 呼び出し側が resolve() 済みのパスを渡す。
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		await goto(...args);
	} finally {
		ignoringBusy = false;
	}
}

/** 確認を出さずに読み込み直しているか。 */
let ignoringInput = false;

/** 入力の途中でも、確認を出さずに読み込み直す。別のタブで違う人がログインし、この画面の入力を保存すると
 * 違う人の記録になるときに使う。確認を出すと、とどまって保存できてしまうため。 */
export function reloadIgnoringInput(): void {
	ignoringInput = true;
	window.location.reload();
}

/** 入力の途中でページを離れる前に確認する。コンポーネントの script で1つ作り、
 * `LeaveConfirmDialog` に渡す。
 *
 * - アプリの中の移動 (戻る操作・リンク・`goto`) は止めて、アプリのダイアログで聞く。
 * - 再読み込み・タブを閉じるときは、ブラウザ標準の確認に任せる (SvelteKit は `leave` を止めると出す)。
 * - shallow routing で積むときと、積んだ履歴の行き来は、止めない (行き来は `beforeNavigate` を通らない)。
 * - 入力・送信の間は、新しい版への読み込み直しも待たせる (`holdReload`)。 */
export class LeaveGuard {
	/** 確認のダイアログを開いているか。 */
	dialogOpen = $state(false);

	#isDirty: () => boolean;
	#isBusy: () => boolean;
	/** 確認なしで離れてよくなったか (確認で「離れる」を選んだ・取り込みが済んだ)。 */
	#allowed = false;
	#pending: BeforeNavigate | null = null;
	/** `confirm` で止めた、ページの中で入力を捨てる操作。 */
	#pendingAction: (() => void) | null = null;

	/** `isBusy` の間は、確認も出さずに移動を止める (送信中に離れると、結果を伝えられないうえ、
	 * 離れた先で始めた次の操作を、後から終わった送信が上書きしうるため)。 */
	constructor(isDirty: () => boolean, isBusy: () => boolean = () => false) {
		this.#isDirty = isDirty;
		this.#isBusy = isBusy;
		holdReload(() => !this.#allowed && (this.#isDirty() || this.#isBusy()));
		beforeNavigate((navigation) => {
			if (isShallowGoto(navigation)) return;
			if (this.#allowed || ignoringInput) return;
			if (this.#isBusy() && !ignoringBusy) {
				navigation.cancel();
				return;
			}
			if (!this.#isDirty()) return;
			navigation.cancel();
			if (navigation.type === 'leave') return;
			this.#pending = navigation;
			this.dialogOpen = true;
		});
	}

	/** 以降は確認せずに離れられるようにする。 */
	allow() {
		this.#allowed = true;
	}

	/** ページの中で入力を捨てる操作 (シートを閉じるなど) の前に確認する。直していなければすぐ `action` を呼び、
	 * 送信中なら何もしない。 */
	confirm(action: () => void) {
		if (this.#isBusy()) return;
		if (!this.#isDirty()) {
			action();
			return;
		}
		this.#pendingAction = action;
		this.dialogOpen = true;
	}

	/** 確認で「離れる」を選んだとき。止めた移動・操作をやり直す。 */
	leave() {
		const action = this.#pendingAction;
		const navigation = this.#pending;
		this.#pendingAction = null;
		this.#pending = null;
		this.dialogOpen = false;
		if (action) {
			action();
			return;
		}
		if (!navigation?.to) return;
		this.#allowed = true;
		if (navigation.type === 'popstate' && navigation.delta !== undefined) {
			// 止めた戻る操作は、SvelteKit が元の履歴へ進め直している。同じだけ動かしてやり直す。
			history.go(navigation.delta);
		} else {
			// `to.url` は移動先として解決済みの URL。
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			goto(navigation.to.url);
		}
	}

	/** 確認でとどまったとき (ダイアログを閉じたときも)。 */
	stay() {
		this.#pendingAction = null;
		this.#pending = null;
		this.dialogOpen = false;
	}
}
