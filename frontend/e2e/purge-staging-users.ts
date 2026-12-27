// 検証用の app に当てた E2E の終わりに、使い捨てユーザーをその場で消す (Playwright の globalTeardown)。
//
// 管理者の API での削除は予約で、30日の猶予が過ぎるまで一覧に残る。検証用に当てるたびに100人以上たまり、
// 管理画面の一覧の描画が遅くなって、管理画面のテストが時間切れになるため。猶予はアプリの仕様なので変えず、
// 検証用の DB からだけ、後片付けで削除の予約まで済んだものを消す。前に当てた分が残っていれば、それも消える。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** 消してよいのは検証用だけなので、環境変数などで変えられるようにしない。 */
const STAGING_APP = 'bp-carnet-staging';
const DB_PATH = '/data/bp-tracker.db';

const DIGITS_13 = '[0-9]'.repeat(13);

/**
 * 消す使い捨てユーザーの条件。ユーザー ID がテストの作る形 (`uniqueId('e2e-…')`・`longUsername`、→ helpers.ts) で、
 * 管理者の削除の予約が済んだものだけにする。予約のないものは、`E2E_KEEP_DATA=1` で残したもののことがある。
 * テストの途中で予約するユーザー (admin.e2e.ts) も当たるので、検証用に当てる実行は重ねない (DEVELOPMENT.md「E2E を当てる」)。
 * 外部ログインと連携したものは、提供元との連携の取り消しが要るので、アプリの定期の削除に任せる。
 */
const PURGEABLE = `role = 'user' AND deletion_origin = 'admin' AND deletion_scheduled_at IS NOT NULL
AND (username GLOB 'e2e-[a-z]*-${DIGITS_13}-*' OR username GLOB 'e2e-long${DIGITS_13}*${'a'.repeat(80)}@example.com')
AND id NOT IN (SELECT user_id FROM oauth_identities)`;

/** 記録などは、アプリの削除と同じく外部キーの `ON DELETE CASCADE` で一緒に消える。消した人数を返す。 */
export const PURGE_SQL =
	`PRAGMA foreign_keys = ON; DELETE FROM users WHERE ${PURGEABLE}; SELECT changes();`.replaceAll(
		'\n',
		' '
	);

/** 失敗しても、テストの結果は変えずに警告する。残った分は、次に当てたときに消える。 */
export default async function purgeStagingUsers(): Promise<void> {
	// アプリと同じ UID で開く (root で書くと、アプリが DB の一時ファイルを読めなくなる。DEVELOPMENT.md「DB の中を見る」)。
	// アプリの書き込みとぶつかったら、`.timeout` の間は待つ。
	const command =
		'setpriv --reuid=10001 --regid=10001 --clear-groups ' +
		`sqlite3 -bail -cmd '.timeout 10000' ${DB_PATH} "${PURGE_SQL}"`;
	try {
		const { stdout } = await promisify(execFile)(
			'fly',
			['ssh', 'console', '--app', STAGING_APP, '-C', command],
			{ timeout: 120_000 }
		);
		console.log(`検証用の使い捨てユーザーを消しました: ${stdout.trim()} 人`);
	} catch (err) {
		console.warn('検証用の使い捨てユーザーを消せませんでした:', err);
	}
}

/** `baseURL` が検証用の app を指すか。 */
export function isStaging(baseURL: string): boolean {
	return new URL(baseURL).hostname === `${STAGING_APP}.fly.dev`;
}
