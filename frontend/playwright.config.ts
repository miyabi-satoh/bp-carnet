import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { ADMIN_STORAGE_STATE } from './e2e/auth';
import { KEEP_DATA } from './e2e/kept-data';
import { HELP_SHOTS_ENABLED } from './e2e/help-shots';
import { isStaging } from './e2e/purge-staging-users';

// e2eはSvelteKitのSPAビルド単体ではなく、backend(/api/v1)込みのbp-carnetに対して行う。
// backendの起動方法は複数ある(release exe・`just dev-backend`・`just e2e-local`の一時起動・
// 検証用の app など)ためここでは決め打てず、webServerでの自動起動はしない。呼び出し側が起動済みのURLを渡す。
const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) {
	throw new Error(
		'E2E_BASE_URL が未設定です。backendを起動してからそのURLを設定して実行する: ' +
			'E2E_BASE_URL=http://127.0.0.1:3010 E2E_ADMIN_PASSWORD=... pnpm run test:e2e'
	);
}

// ADR: 機械と対象ごとに測った数。機械の名前の形・測った結果・測り直す条件は DEVELOPMENT.md「e2e の並列の数」。測っていない機械は 2
const MEASURED_WORKERS: Record<string, { remote?: number; local?: number }> = {
	ci: { local: 2 },
	'mac-mini-2020': { local: 4 }
};
const machine = process.env.CI ? 'ci' : os.hostname().split('.')[0].toLowerCase();
// URL は手元のときも渡す (`just e2e-local` の使い捨ての backend) ので、宛先が手元の機械かで分ける
const target = ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseURL).hostname)
	? 'local'
	: 'remote';
const override = process.env.E2E_WORKERS;
if (override && !/^[1-9]\d*$/.test(override)) {
	throw new Error(`E2E_WORKERS は 1 以上の整数で指定してください: ${override}`);
}
const workers = override ? Number(override) : (MEASURED_WORKERS[machine]?.[target] ?? 2);

/** 証明書の検証を省くか。自己署名の証明書の環境に当てるときに `E2E_IGNORE_HTTPS_ERRORS=1` で明示する。 */
function ignoreHTTPSErrors(): boolean {
	return process.env.E2E_IGNORE_HTTPS_ERRORS === '1';
}

/**
 * ブラウザーの project ごとに名乗る接続元 (文書用のアドレス、RFC 5737)。backend は接続元ごとにメールの送信などの
 * 回数を数えるので、project が同じ backend に並んで当たると、合わせた回数で上限に届く。使い捨ての backend
 * (`just e2e-local`) は 127.0.0.1 を信頼済みのプロキシとして `X-Forwarded-For` を読み、project ごとに分けて数える。
 * 起動済みのサーバー (`just e2e`) は読まないので、上限に当たるときは `--project` で1つずつ流す。
 */
const CLIENT_IPS = { chromium: '192.0.2.1', firefox: '192.0.2.2' } as const;

/**
 * FIX: macOS 27 は、ターミナルから起動した Firefox に `~/Library/Application Support/Firefox` を読ませず、
 * Playwright の Firefox が「Could not find profile folder.」で起動しない (Playwright 1.66.1 でも同じ。
 * https://github.com/microsoft/playwright/issues/42768)。アプリのデータの置き場を一時フォルダーに変える。
 */
function firefoxEnv(): Record<string, string | undefined> {
	const dir = path.join(os.tmpdir(), 'bp-carnet-e2e-firefox');
	return {
		...process.env,
		MOZ_APP_DATA: path.join(dir, 'app-data'),
		MOZ_LOCAL_APP_DATA: path.join(dir, 'local-app-data')
	};
}

export default defineConfig({
	workers,
	// 落ちたテストを2回まで流し直す (`npm init playwright` のひな形が CI で使う回数)。手元の検査もエージェントが流すので CI と分けない。
	// 流し直して通ったテストは、list の最後の集計に `N flaky` と出る。GitHub Actions では github の reporter が注記にする
	retries: 2,
	reporter: process.env.GITHUB_ACTIONS === 'true' ? [['list'], ['github']] : 'list',
	use: {
		baseURL,
		// 流し直して通ったテストも、落ちた回の trace と画面を残す (CI では test-results/ を成果物に上げる)
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		ignoreHTTPSErrors: ignoreHTTPSErrors(),
		// PWA の service worker (vite.config.ts、skipWaiting + clientsClaim) は、新しいコンテキストで初めて
		// 入った直後にページを読み込み直させ、送信中の操作を途中で打ち切ることがある。PWA 自体を
		// 確かめるテストでだけ `test.use({ serviceWorkers: 'allow' })` にする。
		serviceWorkers: 'block',
		// 日時の入力欄などブラウザが書式を決める部分を、利用者の環境 (日本語) と同じにする。
		locale: 'ja-JP',
		// ブラウザのタイムゾーン。自動設定のユーザーはこれに揃うため、実行するマシンによらず固定する。
		timezoneId: 'Asia/Tokyo',
		// 使い方の手順の画像 (→ e2e/help-shots.ts) はライトテーマで撮る。グラフは
		// 「視差効果を減らす」が無効だと描画をアニメーションするため、途中の状態を撮らないよう有効にする。
		// 日時の入力欄の書式は `locale` ではなくブラウザ自体の表示言語で決まるため、起動時に日本語にする。
		...(HELP_SHOTS_ENABLED
			? {
					colorScheme: 'light' as const,
					reducedMotion: 'reduce' as const,
					launchOptions: { args: ['--lang=ja-JP'] }
				}
			: {})
	},
	// 写真の読み取り (Gemini) のシナリオは利用回数を消費し、API キーの無い環境では流せないため、
	// `@ocr` タグを付けて普段の実行から外す。`E2E_OCR=1` のときだけ流す。
	grepInvert: process.env.E2E_OCR === '1' ? undefined : /@ocr/,
	// テストが作ったものを残すとき (`E2E_KEEP_DATA=1`、→ e2e/kept-data.ts) だけ、始めに前回の控えを消し、終わりに一覧を出す。
	globalSetup: KEEP_DATA ? ['./e2e/kept-data-reset.ts'] : [],
	// 検証用に当てたときだけ、終わりに使い捨てユーザーを DB から消す (→ e2e/purge-staging-users.ts)。
	globalTeardown: [
		...(KEEP_DATA ? ['./e2e/kept-data-report.ts'] : []),
		...(isStaging(baseURL) ? ['./e2e/purge-staging-users.ts'] : [])
	],
	// 管理者ログインをテストごとにUI操作からやり直さない
	// (公式ベストプラクティス、認証状態の使い回し: https://playwright.dev/docs/auth)。
	// setupプロジェクトが一度だけログインしてstorageStateを保存し、e2eプロジェクトはそれを使い回す
	// (未ログイン状態が要るテストはファイル側でstorageStateを空に上書きする、→ auth.e2e.ts)。
	projects: [
		{
			name: 'setup',
			testMatch: '**/*.setup.ts',
			use: { extraHTTPHeaders: { 'X-Forwarded-For': CLIENT_IPS.chromium } }
		},
		{
			name: 'e2e',
			testMatch: '**/*.e2e.{ts,js}',
			// ADR: 主な利用者はスマートフォンで使うため、スマホの幅を既定にする。Pixel なのは、iPhone の端末定義が
			// WebKit を要し、WebKit の project を足さずにスマホの幅で流せるため。
			use: {
				...devices['Pixel 7'],
				storageState: ADMIN_STORAGE_STATE,
				extraHTTPHeaders: { 'X-Forwarded-For': CLIENT_IPS.chromium }
			},
			dependencies: ['setup']
		},
		{
			// ADR: 載せるブラウザーのうち Firefox は、Chromium・WebKit とエンジン (Gecko) が違うため、同じ e2e を通す
			// (docs/supported-environments.md「現在の動作環境」)。Playwright の Firefox はスマホの端末定義
			// (`isMobile`) を持たないので、デスクトップの定義に Pixel 7 の画面の大きさとタッチを重ねて、上と同じ幅で流す。
			name: 'e2e-firefox',
			testMatch: '**/*.e2e.{ts,js}',
			use: {
				...devices['Desktop Firefox'],
				viewport: devices['Pixel 7'].viewport,
				deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
				hasTouch: true,
				...(process.platform === 'darwin' ? { launchOptions: { env: firefoxEnv() } } : {}),
				storageState: ADMIN_STORAGE_STATE,
				extraHTTPHeaders: { 'X-Forwarded-For': CLIENT_IPS.firefox }
			},
			dependencies: ['setup']
		}
	]
});
