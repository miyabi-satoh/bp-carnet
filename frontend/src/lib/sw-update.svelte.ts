import { onDestroy } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

/** 新しい版の Service Worker が有効になり、画面を読み込み直す必要があるか。 */
let needReload = $state(false);

/** 読み込み直しを待たせる条件。どれかが真の間は読み込み直さない。 */
const holds = new SvelteSet<() => boolean>();

/** 入力・送信・読み取りの結果がある間、新しい版への読み込み直しを待たせる。コンポーネントの初期化の中で呼ぶ。
 * 条件は `$state` から求める (変わったときに読み込み直せるかを見直すため)。
 *
 * ADR: 新しい版が有効になったとき、登録のコードの既定は確認なしに `location.reload()` する。
 * 入力中の記録や、枠を使った読み取りの結果が消えるので、待たせる条件が外れるまで延ばす
 * (`+layout.svelte` の `registerSW`)。 */
export function holdReload(isHolding: () => boolean) {
	holds.add(isHolding);
	onDestroy(() => holds.delete(isHolding));
}

/** 新しい版が有効になったとき (`registerSW` の `onNeedReload`)。 */
export function requestReload() {
	needReload = true;
}

/** 読み込み直す必要があり、待たせる条件がどれも外れているか。 */
export function canReloadNow() {
	if (!needReload) return false;
	for (const isHolding of holds) if (isHolding()) return false;
	return true;
}
