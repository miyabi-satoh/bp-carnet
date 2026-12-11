// `just app-e2e` から呼ばれる。使い捨ての backend につなぐアプリを作り、iOS のシミュレーターで
// UI テスト (mobile/ios/App/AppUITests) を流して片付ける (docs/mobile-app.md「シミュレーターでの自動テスト」)。
//
// - アプリの画面は backend の URL を埋め込んでビルドし直し、`cap sync ios` で写す。終わったら (落ちても、
//   Ctrl-C で止めても)、公開版の画面 (`just app-sync` と同じ) に作り直す。テストの URL のままアーカイブしないため。
//   作り直しの途中の Ctrl-C で作り直しも止まる。作り直せなかったとき (知らせが出る) と、端末を閉じて止めた
//   ときは、`just app-sync` で作り直す。
// - Google・LINE・Apple のログインとアプリ内課金は、ボタンが出るよう仮の値で有効にする。テストは外の画面が
//   出るところまでで、承認や支払いはしない (仮の値は外へ送られる前に止まる)。
// - シミュレーターは `IOS_SIMULATOR_ID` で選べる。無ければ、入っている中でいちばん新しい iOS の iPhone を使う。
//   テストは iOS の画面 (通知のボタンなど) を日本語の名前で探すので、シミュレーターの言語を日本語にする。
// - 結果は frontend/test-results/ios.xcresult に置く。

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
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

/** 受けた中断の合図の数。合図では node を落とさず、動いている子を止めて片付けへ進む。 */
let signals = 0;
/** 作り直しを始めた時点の `signals`。これより多ければ、作り直しの途中で止められた。 */
let signalsAtRestore: number | undefined;
/** 動いている子。合図を受けたら止める。 */
let current: ChildProcess | undefined;

/** 手順を打ち切るか。作り直しの間は、作り直しを始めてから届いた合図だけを見る。 */
function stopRequested(): boolean {
	return signals > (signalsAtRestore ?? 0);
}

/** 中断で手順を打ち切ったことを示す。中断は落ちたのではないので、スタックを出さない。 */
class Interrupted extends Error {}

/**
 * 子を流して待ち、終了コードを返す。同期で待つと、待つ間に届いた合図を受け取れないため、非同期で待つ。
 * `capture` なら標準出力を返す。止められていれば、子を起こさずに打ち切る。
 */
function exec(
	command: string,
	args: string[],
	options: { env?: NodeJS.ProcessEnv; capture?: boolean } = {}
): Promise<{ code: number; stdout: string }> {
	if (stopRequested()) return Promise.reject(new Interrupted());
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			stdio: ['inherit', options.capture ? 'pipe' : 'inherit', 'inherit'],
			env: options.env ?? process.env
		});
		current = child;
		let stdout = '';
		child.stdout?.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
		child.on('error', (err) => {
			current = undefined;
			reject(err);
		});
		// exit でなく close で待つ。exit の時点では、取り込む標準出力がまだ読み終わっていないことがある。
		child.on('close', (code) => {
			current = undefined;
			resolve({ code: code ?? 1, stdout });
		});
	});
}

/** 子を流し、中断されていたら打ち切る。失敗したら例外にする。 */
async function run(command: string, args: string[], env?: NodeJS.ProcessEnv): Promise<void> {
	const { code } = await exec(command, args, { env });
	if (stopRequested()) throw new Interrupted();
	if (code !== 0) throw new Error(`${command} ${args.join(' ')} が ${code} で終わった`);
}

/** シミュレーターを起動し、言語が日本語でなければ日本語にして起動し直す。 */
async function bootInJapanese(simulator: string): Promise<void> {
	await run('xcrun', ['simctl', 'bootstatus', simulator, '-b']);
	// まだ一度も言語を決めていないシミュレーターには値が無く、失敗で返る。
	const { stdout } = await exec(
		'xcrun',
		['simctl', 'spawn', simulator, 'defaults', 'read', '-g', 'AppleLanguages'],
		{ capture: true }
	);
	if (stopRequested()) throw new Interrupted();
	if (/^\(\s*"?ja/.test(stdout.trim())) return;
	const write = (key: string, ...value: string[]) =>
		run('xcrun', ['simctl', 'spawn', simulator, 'defaults', 'write', '-g', key, ...value]);
	await write('AppleLanguages', '-array', 'ja-JP');
	await write('AppleLocale', 'ja_JP');
	await run('xcrun', ['simctl', 'shutdown', simulator]);
	await run('xcrun', ['simctl', 'bootstatus', simulator, '-b']);
}

/** 公開版の画面に作り直す (`just app-sync` と同じ)。途中で合図を受けたら、作り直しを止めて失敗にする。 */
async function restorePublicBuild(): Promise<void> {
	const env = { ...process.env };
	delete env.VITE_APP_API_ORIGIN;
	for (const args of [
		['run', 'build'],
		['exec', 'cap', 'sync', 'ios']
	]) {
		const { code } = await exec('pnpm', args, { env });
		if (stopRequested()) throw new Interrupted();
		if (code !== 0) throw new Error(`pnpm ${args.join(' ')} が ${code} で終わった`);
	}
}

/** xcodebuild を流し、終了コードを返す。中断して止めたら 130。 */
async function runXcodebuild(args: string[]): Promise<number> {
	const { code } = await exec('xcodebuild', args, {
		env: {
			...process.env,
			// TEST_RUNNER_ の付いた環境変数は、頭を外してテストに渡る。
			TEST_RUNNER_E2E_USERNAME: USERNAME,
			TEST_RUNNER_E2E_PASSWORD: PASSWORD
		}
	});
	return stopRequested() ? 130 : code;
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
	let code = 1;
	try {
		seedUser(backend.dbPath);
		// アプリの Google・LINE の設定は、公開版と同じ値のまま (承認の画面まで進まないので変えなくてよい)。
		await run('pnpm', ['run', 'build'], { ...process.env, VITE_APP_API_ORIGIN: backend.baseURL });
		await run('pnpm', ['exec', 'cap', 'sync', 'ios']);
		await bootInJapanese(simulator);
		rmSync(RESULT_BUNDLE, { recursive: true, force: true });
		mkdirSync(path.dirname(RESULT_BUNDLE), { recursive: true });
		code = await runXcodebuild([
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
		if (code !== 0 && !stopRequested()) {
			console.error(
				'落ちたのがアプリの起動 (does not have a process ID) なら、初めて起動したシミュレーターで起きることがある。' +
					'もう一度流す (docs/mobile-app.md「シミュレーターでの自動テスト」)。'
			);
		}
	} catch (err) {
		if (!(err instanceof Interrupted)) throw err;
		console.error('中断したので、残りの手順を飛ばして片付ける');
		code = 130;
	} finally {
		// ADR: 片付けは、前の手順が落ちても中断されても、それぞれ試す。作り直しの途中の合図では、作り直しを止める。
		try {
			await backend.stop();
		} catch (err) {
			console.error('使い捨ての backend を止められなかった', err);
		}
		signalsAtRestore = signals;
		try {
			await restorePublicBuild();
		} catch (err) {
			// テストの URL のままアーカイブしないよう、テストが通っていても失敗で終わる。
			console.error(
				'公開版の画面に戻せなかった。アーカイブの前に just app-sync で作り直す',
				...(err instanceof Interrupted ? [] : [err])
			);
			if (code === 0) code = signals > 0 ? 130 : 1;
		}
	}
	// 中断したら、テストが通っていても 130 にする (落ちたテストの終了コードは残す)。
	if (signals > 0 && code === 0) code = 130;
	return code;
}

process.chdir(FRONTEND_DIR);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		signals += 1;
		// ADR: 止め方は、端末の Ctrl-C と SIGTERM を扱う。端末を閉じたとき (SIGHUP) は、片付けの出力を見る先が
		// 無いので扱わず、既定どおり落ちる。端末の Ctrl-C は子にも届くので、送り直さない (二度届くと、xcodebuild
		// は片付けずに止まる)。
		if (signal === 'SIGTERM') current?.kill('SIGINT');
	});
}
main().then(
	(code) => {
		process.exitCode = code;
	},
	(err) => {
		console.error(err);
		process.exitCode = signals > 0 ? 130 : 1;
	}
);
