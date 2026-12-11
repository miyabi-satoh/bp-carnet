// `just app-e2e` から呼ばれる。使い捨ての backend につなぐアプリを作り、iOS のシミュレーターで
// UI テスト (mobile/ios/App/AppUITests) を流して片付ける (docs/mobile-app.md「シミュレーターでの自動テスト」)。
//
// - アプリの画面は backend の URL を埋め込んでビルドし直し、`cap sync ios` で写す。終わったら (落ちても)、
//   公開版の画面 (`just app-sync` と同じ) に作り直す。テストの URL のままアーカイブしないため。
// - Google・LINE・Apple のログインとアプリ内課金は、ボタンが出るよう仮の値で有効にする。テストは外の画面が
//   出るところまでで、承認や支払いはしない (仮の値は外へ送られる前に止まる)。
// - シミュレーターは `IOS_SIMULATOR_ID` で選べる。無ければ、入っている中でいちばん新しい iOS の iPhone を使う。
//   テストは iOS の画面 (通知のボタンなど) を日本語の名前で探すので、シミュレーターの言語を日本語にする。
// - 結果は frontend/test-results/ios.xcresult に置く。

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startBackend } from './backend-process.ts';
import { REPO_ROOT } from './repo-paths.ts';

const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend');
const PROJECT = path.join(REPO_ROOT, 'mobile', 'ios', 'App', 'App.xcodeproj');
const RESULT_BUNDLE = path.join(FRONTEND_DIR, 'test-results', 'ios.xcresult');

const USERNAME = 'ios-e2e';
// run-e2e.ts の管理者と同じパスワード (zxcvbnm1) のハッシュ。
const PASSWORD = 'zxcvbnm1';
const PASSWORD_HASH =
	'$argon2id$v=19$m=19456,t=2,p=1$DVh8jbYfZupLwm4WFaKGYw$BSbp7sIUyZd4k5ClS8Rf8Z8hn+J20Fl5mwHt06+uaf8';

/**
 * 写真の読み取りと買い足しを有効にするのに要る値 (実際の価格ではない)。無料枠は有限にする。
 * 無制限だと、画面に「読み取りを購入...」が出ない。
 */
const OCR_CONFIG = `[ocr]
free_budget_yen = 10
topup_grant_yen = 100

[ocr.pricing]
input_usd_per_million_tokens = 1.0
output_usd_per_million_tokens = 4.0
jpy_per_usd = 100.0
`;

interface SimDevice {
	udid: string;
	name: string;
	isAvailable: boolean;
}

/** 入っている中でいちばん新しい iOS の、最初の iPhone。 */
function pickSimulator(): string {
	if (process.env.IOS_SIMULATOR_ID) return process.env.IOS_SIMULATOR_ID;
	const list = JSON.parse(
		execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })
	) as { devices: Record<string, SimDevice[]> };
	const version = (runtime: string) =>
		(runtime.match(/iOS-(\d+)-(\d+)/) ?? []).slice(1).map(Number);
	const runtimes = Object.keys(list.devices)
		// 機種ごとのランタイム (`iOS-27-2-iPhone19-4` など) は外し、ふつうのものから選ぶ。
		.filter((runtime) => /\.iOS-\d+-\d+$/.test(runtime))
		.sort((a, b) => {
			const [am, an] = version(a);
			const [bm, bn] = version(b);
			return bm - am || bn - an;
		});
	for (const runtime of runtimes) {
		const iphone = list.devices[runtime].find((d) => d.isAvailable && d.name.startsWith('iPhone'));
		if (iphone) return iphone.udid;
	}
	throw new Error('iPhone のシミュレーターがありません (xcodebuild -downloadPlatform iOS)');
}

/** 使い捨ての仮の秘密鍵 (P-256)。アプリ内課金・Sign in with Apple を有効にするためだけに使う。 */
function throwawayKey(): string {
	return execFileSync(
		'openssl',
		['genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256'],
		{ encoding: 'utf8' }
	);
}

function seedUser(dbPath: string): void {
	const db = new DatabaseSync(dbPath, { timeout: 5000 });
	try {
		db.prepare(
			"INSERT INTO users (username, password_hash, role, email_verified) VALUES (?, ?, 'user', 1)"
		).run(USERNAME, PASSWORD_HASH);
	} finally {
		db.close();
	}
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): void {
	execFileSync(command, args, { stdio: 'inherit', env });
}

/** 中断されたか。合図を受けても node は落とさず、子 (同じ合図を受けて終わる) の後に片付けへ進む。 */
let interrupted = false;
/** 公開版の画面に作り直している間か。このときの合図では、作り直しを諦めて終わる。 */
let restoring = false;

/**
 * 中断されていれば、次の手順へ進まずに片付けへ移る。同期で子を待つ間に届いた合図は、イベントループに
 * 戻るまで受け取られないので、先に一度戻る。
 */
async function stopIfInterrupted(): Promise<void> {
	await new Promise((resolve) => setImmediate(resolve));
	if (!interrupted) return;
	console.error('中断したので、残りの手順を飛ばして片付ける');
	throw new Error('中断しました');
}

/** シミュレーターを起動し、言語が日本語でなければ日本語にして起動し直す。 */
function bootInJapanese(simulator: string): void {
	run('xcrun', ['simctl', 'bootstatus', simulator, '-b']);
	let languages = '';
	try {
		languages = execFileSync(
			'xcrun',
			['simctl', 'spawn', simulator, 'defaults', 'read', '-g', 'AppleLanguages'],
			{ encoding: 'utf8' }
		);
	} catch {
		// まだ一度も言語を決めていないシミュレーターには、値が無い。
	}
	if (/^\(\s*"?ja/.test(languages.trim())) return;
	const write = (key: string, ...value: string[]) =>
		run('xcrun', ['simctl', 'spawn', simulator, 'defaults', 'write', '-g', key, ...value]);
	write('AppleLanguages', '-array', 'ja-JP');
	write('AppleLocale', 'ja_JP');
	run('xcrun', ['simctl', 'shutdown', simulator]);
	run('xcrun', ['simctl', 'bootstatus', simulator, '-b']);
}

/** 公開版の画面に作り直す (`just app-sync` と同じ)。 */
function restorePublicBuild(): void {
	const env = { ...process.env };
	delete env.VITE_APP_API_ORIGIN;
	run('pnpm', ['run', 'build'], env);
	run('pnpm', ['exec', 'cap', 'sync', 'ios'], env);
}

/** xcodebuild を流し、終了コードを返す。中断されて止めたら 130。 */
function runXcodebuild(args: string[]): Promise<number> {
	return new Promise((resolve, reject) => {
		const child = spawn('xcodebuild', args, {
			stdio: 'inherit',
			env: {
				...process.env,
				// TEST_RUNNER_ の付いた環境変数は、頭を外してテストに渡る。
				TEST_RUNNER_E2E_USERNAME: USERNAME,
				TEST_RUNNER_E2E_PASSWORD: PASSWORD
			}
		});
		let stopped = false;
		const stop = () => {
			stopped = true;
			child.kill('SIGINT');
		};
		for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop);
		child.on('error', reject);
		child.on('exit', (code) => {
			for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.off(signal, stop);
			resolve(stopped ? 130 : (code ?? 1));
		});
	});
}

async function main(): Promise<number> {
	if (process.platform !== 'darwin') {
		console.error('iOS のシミュレーターのテストは macOS でだけ流せます');
		return 1;
	}
	const simulator = pickSimulator();
	const key = throwawayKey();
	const backend = await startBackend(
		'bp-carnet-ios-e2e-',
		{
			// 仮の値。backend はリポジトリの .env も読むが、既にある環境変数は上書きしない。
			GEMINI_API_KEY: 'unused',
			GOOGLE_OAUTH_CLIENT_ID: 'unused.apps.googleusercontent.com',
			GOOGLE_OAUTH_CLIENT_SECRET: 'unused',
			LINE_LOGIN_CHANNEL_ID: '1000000000',
			LINE_LOGIN_CHANNEL_SECRET: 'unused',
			APPLE_TEAM_ID: 'UNUSED',
			APPLE_KEY_ID: 'UNUSED',
			APPLE_PRIVATE_KEY: key,
			APPLE_SERVICE_ID: '',
			APPLE_APP_BUNDLE_ID: 'com.amiiby.bpcarnet',
			APP_STORE_ISSUER_ID: 'unused',
			APP_STORE_KEY_ID: 'UNUSED',
			APP_STORE_PRIVATE_KEY: key,
			OCR_FREE_BUDGET_YEN: '',
			OCR_TOPUP_GRANT_YEN: '',
			OCR_INPUT_USD_PER_MILLION_TOKENS: '',
			OCR_OUTPUT_USD_PER_MILLION_TOKENS: '',
			OCR_JPY_PER_USD: ''
		},
		{ extraConfig: OCR_CONFIG }
	);
	try {
		seedUser(backend.dbPath);
		await stopIfInterrupted();
		// アプリの Google・LINE の設定は、公開版と同じ値のまま (承認の画面まで進まないので変えなくてよい)。
		run('pnpm', ['run', 'build'], { ...process.env, VITE_APP_API_ORIGIN: backend.baseURL });
		await stopIfInterrupted();
		run('pnpm', ['exec', 'cap', 'sync', 'ios']);
		await stopIfInterrupted();
		bootInJapanese(simulator);
		await stopIfInterrupted();
		rmSync(RESULT_BUNDLE, { recursive: true, force: true });
		mkdirSync(path.dirname(RESULT_BUNDLE), { recursive: true });
		const code = await runXcodebuild([
			'test',
			'-project',
			PROJECT,
			'-scheme',
			'App',
			'-destination',
			`id=${simulator}`,
			'-resultBundlePath',
			RESULT_BUNDLE,
			// `just app-e2e -only-testing:AppUITests/AppUITests/<テスト>` のように、xcodebuild の引数を足せる。
			...process.argv.slice(2)
		]);
		if (code !== 0 && !interrupted) {
			console.error(
				'落ちたのがアプリの起動 (does not have a process ID) なら、初めて起動したシミュレーターで起きることがある。' +
					'もう一度流す (docs/mobile-app.md「シミュレーターでの自動テスト」)。'
			);
		}
		return code;
	} finally {
		// 片付けの失敗で、テストの結果を上書きしない。
		try {
			await backend.stop();
		} catch (err) {
			console.error('使い捨ての backend を止められなかった', err);
		}
		restoring = true;
		try {
			restorePublicBuild();
		} catch (err) {
			console.error('公開版の画面に戻せなかった。just app-sync で作り直す', err);
		}
	}
}

process.chdir(FRONTEND_DIR);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
	process.on(signal, () => {
		if (restoring) {
			console.error('作り直しを途中で止めた。アーカイブの前に just app-sync で作り直す');
			process.exit(130);
		}
		interrupted = true;
	});
}
main().then(
	(code) => {
		process.exitCode = code;
	},
	(err) => {
		console.error(err);
		process.exitCode = interrupted ? 130 : 1;
	}
);
