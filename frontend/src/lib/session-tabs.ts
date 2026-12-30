/** ログイン中のユーザーを、同じブラウザのほかのタブと揃える。
 *
 * ADR: セッションの Cookie はタブで共有するので、別のタブで違う人がログインし直すと、前の人の画面が残ったタブからの
 * 保存は、今ログインしている人の記録になる。ログイン中のユーザーが変わったことを知らせ、残ったタブを読み込み直させる。 */
const CHANNEL_NAME = 'bp-carnet-session';

/** このタブのチャンネル。送ったチャンネル自身には届かないので、ログアウトの知らせも同じものから送る
 * (別に作って送ると、ログアウトしたタブも読み込み直してしまう)。 */
let ownChannel: BroadcastChannel | null = null;

/** このタブのログイン中のユーザーをほかのタブに知らせ、ほかのタブで違うユーザーになったら (ログアウトも含む)
 * `onChanged` を呼ぶ。返した関数で止める。 */
export function watchOtherTabs(userId: number, onChanged: () => void): () => void {
	const channel = new BroadcastChannel(CHANNEL_NAME);
	channel.onmessage = ({ data }: MessageEvent<number | null>) => {
		if (data !== userId) onChanged();
	};
	channel.postMessage(userId);
	ownChannel = channel;
	return () => {
		channel.close();
		if (ownChannel === channel) ownChannel = null;
	};
}

/** ログアウトしたことを、ほかのタブに知らせる。 */
export function announceSignedOut(): void {
	ownChannel?.postMessage(null);
}
