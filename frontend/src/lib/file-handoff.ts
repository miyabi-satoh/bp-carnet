import { preloadCode } from '$app/navigation';
import type { RouteId } from '$app/types';
import { createHandoff, type Handoff } from '#lib/handoff.js';

/** 画面で選んだファイルを、移った先のページへ渡す (ホーム → 写真で記録、設定 → 取り込み)。
 * ページの読み込み直しで消えるので、受け取る側は、その画面のファイルを選ぶ操作から始め直せるようにする。 */
interface FileHandoff extends Handoff<File> {
	/** 移る先のページのコードを先に読み込む。移るときにコードを取れない (サーバーが止まっている・起動中、
	 * デプロイで版が変わった) と、SvelteKit がページを読み込み直してファイルが消え、もう一度選ばせることに
	 * なるため。渡す側の画面を開いたときと、ファイルの選択を開いたときに呼ぶ。失敗しても、移るときに取り直す。 */
	preload(): void;
}

/** `route` は移る先のページ。 */
export function createFileHandoff(route: RouteId): FileHandoff {
	return {
		...createHandoff<File>(),
		preload() {
			preloadCode(route).catch(() => {});
		}
	};
}
