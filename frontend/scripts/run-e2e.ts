// `just e2e-local` と `just ci` から呼ばれる。使い捨ての backend を立てて e2e を流し、片付ける。
//
// 起動済みのサーバーに当てる `just e2e` と違い、開発用 DB を使わない。e2e が作ったものは
// 後片付けするが、途中で落ちたときに開発用 DB を汚さないで済む。
// 管理者は、backend 起動後にテスト用 DB へ直接入れる (→ seedUser)。
// 記録やユーザーは各テストが自分で作る前提 (→ frontend/e2e/api-helpers.ts)。
// メールは backend と一緒に立てる SMTP の受け口で受け取り、テストはそれを読む (→ backend-process.ts・e2e/mail-helpers.ts)。
// `--help-shots` を付けると、使い方のページのシナリオだけを流し、手順の画像を撮る (`just help-shots`、→ frontend/e2e/help-shots.ts)。
// `--release` を付けると、debug でなく release の実行ファイルに当てる (`just ci`)。

import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import path from 'node:path';
import { KEEP_DATA } from '../e2e/kept-data.ts';
import {
	EMPTY_LOGIN_PROVIDER_ENV,
	EMPTY_OCR_ENV,
	ocrConfig,
	SEED_PASSWORD,
	seedUser,
	startBackend,
	INTERRUPT_SIGNALS
} from './backend-process.ts';

const ADMIN_USERNAME = 'admin';

/** 中断されたときの終了コード (SIGINT で終わったプロセスの慣習)。 */
const INTERRUPTED_EXIT_CODE = 130;
/** 止める合図を送ってから、強制的に止めて片付けへ進むまで待つ時間。Playwright が後始末を終えるのに足りる長さ。 */
const PLAYWRIGHT_STOP_TIMEOUT_MS = 10_000;

const IS_WINDOWS = process.platform === 'win32';
const HELP_SHOTS = process.argv.includes('--help-shots');
const RELEASE = process.argv.includes('--release');
/** ほかの引数は、そのまま Playwright に渡す (`--workers=2`・`--project=e2e` など)。 */
const PLAYWRIGHT_ARGS = process.argv
	.slice(2)
	.filter((arg) => arg !== '--help-shots' && arg !== '--release');
// Windows では引数を1本のコマンドにつないでシェルに渡す (下の spawn) ので、シェルが分けたり読んだりする文字を含む引数は断る。
const UNSAFE_ARG = PLAYWRIGHT_ARGS.find((arg) => !/^[\w=.,:/\\@+-]+$/.test(arg));
if (IS_WINDOWS && UNSAFE_ARG !== undefined) {
	console.error(`空白や記号を含む引数は Windows では渡せません: ${UNSAFE_ARG}`);
	process.exit(2);
}

let interrupted = false;
/** 実行中の Playwright を止める。`runPlaywright` の間だけ入る。 */
let stopRunningPlaywright: (() => void) | undefined;

/**
 * 子と、その下の pnpm・Playwright をまとめて止める。
 * Windows では shell 経由の子が cmd.exe なので、`kill` では下が残る。`taskkill /T` で木ごと止め、
 * それが使えなければ子だけでも止める。それ以外では、子を別のプロセスグループで起動しているので、
 * グループへ送る。
 */
function signalTree(child: ChildProcess, force: boolean): void {
	const pid = child.pid;
	if (pid === undefined) return;
	if (IS_WINDOWS) {
		const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
		killer.on('error', () => child.kill());
		killer.on('exit', (code) => {
			if (code !== 0) child.kill();
		});
		return;
	}
	try {
		process.kill(-pid, force ? 'SIGKILL' : 'SIGINT');
	} catch {
		// グループが既に無い (終わった後) なら何もしなくてよい。
	}
}

/**
 * Playwright を、使い捨ての backend と管理者で流し、終了コードを返す。中断されたら 130 を返す。
 * `pnpm run test:e2e` を使わないのは、あちらが毎回 `playwright install` を走らせるため。
 * ブラウザは `just install` で入れる。
 */
function runPlaywright(baseURL: string, storageState: string, mailDir: string): Promise<number> {
	return new Promise((resolve, reject) => {
		const options: SpawnOptions = {
			stdio: 'inherit',
			// 別のプロセスグループにして、中断時にグループごと止められるようにする (→ signalTree)。
			// 端末の Ctrl-C は親のグループにしか届かないが、親が受けて転送する。
			detached: !IS_WINDOWS,
			env: {
				...process.env,
				E2E_BASE_URL: baseURL,
				E2E_ADMIN_USER: ADMIN_USERNAME,
				E2E_ADMIN_PASSWORD: SEED_PASSWORD,
				// 手動の `just e2e` とログイン状態のファイルを取り合わないよう、使い捨ての場所に置く。
				E2E_ADMIN_STORAGE_STATE: storageState,
				E2E_MAIL_DIR: mailDir,
				// justfile から環境変数を渡すと Windows の cmd.exe で書き方が変わるため、引数で受ける。
				...(HELP_SHOTS ? { E2E_HELP_SHOTS: '1' } : {})
			}
		};
		// 使い方の画像は、既定の端末 (スマホの幅の Chromium) の e2e プロジェクトでだけ撮る。
		const args = [
			'exec',
			'playwright',
			'test',
			...(HELP_SHOTS ? ['e2e/help.e2e.ts', '--project=e2e'] : []),
			...PLAYWRIGHT_ARGS
		];
		// Windows の pnpm は pnpm.cmd なので、shell を通さないと解決できない。shell を通すときに
		// 引数を配列で渡すと Node が DEP0190 で警告するので、1本のコマンドにする (引数は固定か、呼び出し側が渡したもの)。
		const child = IS_WINDOWS
			? spawn(`pnpm ${args.join(' ')}`, { ...options, shell: true })
			: spawn('pnpm', args, options);

		let settled = false;
		const settle = (result: () => void) => {
			if (settled) return;
			settled = true;
			stopRunningPlaywright = undefined;
			result();
		};
		child.on('error', (err) => settle(() => reject(err)));
		// 中断した後は、子が 0 で終わっても成功にしない。
		child.on('exit', (code) =>
			settle(() => resolve(interrupted ? INTERRUPTED_EXIT_CODE : (code ?? 1)))
		);

		let stopping = false;
		stopRunningPlaywright = () => {
			if (stopping) return;
			stopping = true;
			signalTree(child, false);
			// 合図を無視されても、強制的に止めて片付けへ進む。子が残っても待ち続けない。
			setTimeout(() => {
				signalTree(child, true);
				settle(() => resolve(INTERRUPTED_EXIT_CODE));
			}, PLAYWRIGHT_STOP_TIMEOUT_MS).unref();
		};
		// spawn の直前に中断されていたら、起動した直後に止める。
		if (interrupted) stopRunningPlaywright();
	});
}

async function main(): Promise<number> {
	// 使い捨ての backend は終わると DB ごと消えるため、残しても後から確かめられない。
	if (KEEP_DATA) {
		console.error(
			'E2E_KEEP_DATA は just e2e-local では使えない。起動済みの環境に当てる just e2e で使う。'
		);
		return 1;
	}

	// 親まで落ちると finally の片付けが走らず、一時 BP_CARNET_HOME が残る。親は落とさずに、
	// Playwright を止めてから片付けへ進める。何度受けても止める処理は1回だけ。
	// Ctrl-C だけでなく、kill (SIGTERM) や端末を閉じたとき (SIGHUP) も同じにする。
	for (const signal of INTERRUPT_SIGNALS) {
		process.on(signal, () => {
			interrupted = true;
			stopRunningPlaywright?.();
		});
	}

	return await runWithBackend();
}

/**
 * 写真の読み取り (`E2E_OCR=1`)・アプリ内課金 (.env の鍵で有効になりうる) を有効にして起動するのに要る値。
 * 実際の価格ではない。無料枠は無制限にし、上限の表示は e2e 側で応答を差し替えて確かめる。
 */
const E2E_OCR_CONFIG = ocrConfig(-1);

async function runWithBackend(): Promise<number> {
	// 写真の読み取りは Gemini の利用回数を消費するため、明示したとき (`E2E_OCR=1`) だけ有効にする。
	// LINE・Google・Apple ログインは、public_url があるので .env の認証情報で有効になってしまう。
	// 使わない構成 (開発・テストの既定) にそろえる。出す構成は e2e 側で応答を差し替えて確かめる。
	// 空文字列は未設定扱い。backend はリポジトリの .env も読むが、既にある環境変数は上書きしない。
	const backend = await startBackend(
		'bp-carnet-e2e-',
		{
			...(process.env.E2E_OCR === '1' ? {} : { GEMINI_API_KEY: '' }),
			...EMPTY_LOGIN_PROVIDER_ENV,
			// 下の E2E_OCR_CONFIG を使わせる (.env の値は開発用で、E2E の前提と違いうる)。
			...EMPTY_OCR_ENV
		},
		{
			extraConfig: E2E_OCR_CONFIG,
			// ブラウザーの project ごとに接続元を分けて数えさせる (playwright.config.ts の CLIENT_IPS)。
			serverConfig: 'trusted_proxies = ["127.0.0.1"]',
			profile: RELEASE ? 'release' : 'debug'
		}
	);
	try {
		seedUser(backend.dbPath, ADMIN_USERNAME, 'admin');
		// 準備の途中で中断されたら、テストを始めずに片付ける。
		if (interrupted) return INTERRUPTED_EXIT_CODE;
		const storageState = path.join(path.dirname(backend.dbPath), 'e2e-admin.json');
		return await runPlaywright(backend.baseURL, storageState, backend.mailDir);
	} finally {
		await backend.stop();
	}
}

main().then(
	(code) => {
		process.exitCode = code;
	},
	(err) => {
		console.error(err);
		process.exitCode = 1;
	}
);
