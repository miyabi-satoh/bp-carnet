import { afterEach, describe, expect, it, vi } from 'vitest';
import { announceSignedOut, watchOtherTabs } from './session-tabs';

const stops: (() => void)[] = [];

/** `userId` でログイン中のタブ。ほかのタブで違うユーザーになったと知ると、返したモックが呼ばれる。 */
function openTab(userId: number) {
	const onChanged = vi.fn();
	stops.push(watchOtherTabs(userId, onChanged));
	return onChanged;
}

afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

describe('watchOtherTabs', () => {
	it('別のタブで違う人がログインしたら、残っているタブに知らせる', async () => {
		const first = openTab(1);
		const second = openTab(2);
		await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
		expect(second).not.toHaveBeenCalled();
	});

	it('ログアウトしたら、残っているタブにだけ知らせる。同じ人が別のタブを開いただけでは知らせない', async () => {
		const remaining = openTab(1);
		const signedOut = openTab(1);
		// 知らせは順に届くので、1回だけ呼ばれていれば、タブを開いた知らせでは呼ばれていない。
		announceSignedOut();
		await vi.waitFor(() => expect(remaining).toHaveBeenCalled());
		expect(remaining).toHaveBeenCalledOnce();
		expect(signedOut).not.toHaveBeenCalled();
	});
});
