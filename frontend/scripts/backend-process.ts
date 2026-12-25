// 使い捨ての backend (既定は `target/debug/bp-carnet`) を起動・停止する。
// `just spec` (generate-spec.ts・shots.ts)、`just e2e-local`・`just ci`・`just help-shots` (run-e2e.ts)、
// `just app-e2e` (run-ios-e2e.ts) で共有する。
//
// 一時 BP_CARNET_HOME と空きポートで起動するので、開発用 DB にも、並行して動いている
// 開発サーバーにも影響しない (single_instance のロックも一時ディレクトリに置かれる)。
// 本番で必ず入る設定 (public_url・contact_url・[mail]) も入れる。メールは一緒に立てる受け口 (→ mail-sink.ts) で受ける。
// 呼び出し側は必ず `stop()` を呼ぶこと。

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startMailSink, type MailSink } from './mail-sink.ts';
import { REPO_ROOT } from './repo-paths.ts';

/** 片付けてから終える合図 (Ctrl-C・kill・端末を閉じたとき)。 */
export const INTERRUPT_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
/** 中断されたときの終了コード (SIGINT で終わったプロセスの慣習)。 */
export const INTERRUPTED_EXIT_CODE = 130;

/** 起動する実行ファイルのビルド。先に `cargo build` (release なら `--release`) を流しておく。 */
type BuildProfile = 'debug' | 'release';

function binPath(profile: BuildProfile): string {
	const name = process.platform === 'win32' ? 'bp-carnet.exe' : 'bp-carnet';
	return path.join(REPO_ROOT, 'target', profile, name);
}

/** 開発用の .env にある OCR の値を無効にし、使い捨ての backend の設定を使う。 */
export const EMPTY_OCR_ENV = {
	OCR_FREE_BUDGET_YEN: '',
	OCR_TOPUP_GRANT_YEN: '',
	OCR_INPUT_USD_PER_MILLION_TOKENS: '',
	OCR_OUTPUT_USD_PER_MILLION_TOKENS: '',
	OCR_JPY_PER_USD: ''
};

/** 開発用の .env にある LINE・Google・Apple の認証情報を無効にし、どれも使わない構成にする。 */
export const EMPTY_LOGIN_PROVIDER_ENV = {
	LINE_LOGIN_CHANNEL_ID: '',
	LINE_LOGIN_CHANNEL_SECRET: '',
	GOOGLE_OAUTH_CLIENT_ID: '',
	GOOGLE_OAUTH_CLIENT_SECRET: '',
	APPLE_TEAM_ID: '',
	APPLE_KEY_ID: '',
	APPLE_PRIVATE_KEY: ''
};

/** 写真の読み取りと買い足しを有効にするテスト用の価格設定。 */
export function ocrConfig(freeBudgetYen: number): string {
	return `[ocr]
free_budget_yen = ${freeBudgetYen}
topup_grant_yen = 100

[ocr.pricing]
input_usd_per_million_tokens = 1.0
output_usd_per_million_tokens = 4.0
jpy_per_usd = 100.0
`;
}

/** 使い捨ての backend に入れるユーザーのパスワード (frontend/scripts/seed.sql のユーザーとも同じ)。 */
export const SEED_PASSWORD = 'zxcvbnm1';
const SEED_PASSWORD_HASH =
	'$argon2id$v=19$m=19456,t=2,p=1$DVh8jbYfZupLwm4WFaKGYw$BSbp7sIUyZd4k5ClS8Rf8Z8hn+J20Fl5mwHt06+uaf8';

/** e2e がログインに使うユーザーを、`SEED_PASSWORD` のパスワードでテスト用 DB へ直接入れる。 */
export function seedUser(dbPath: string, username: string, role: 'admin' | 'user'): void {
	withDatabase(dbPath, (db) =>
		db
			.prepare(
				'INSERT INTO users (username, password_hash, role, email_verified) VALUES (?, ?, ?, 1)'
			)
			.run(username, SEED_PASSWORD_HASH, role)
	);
}

/**
 * 使い捨ての backend の DB を開いて `run` に渡し、終わったら閉じる。
 * sqlite3 の CLI ではなく node:sqlite を使うのは、Windows の実機に CLI を入れなくて済むようにするため。
 * backend が起動直後に期限切れセッションを消していることがあるので、ロックは待つ。
 */
export function withDatabase(dbPath: string, run: (db: DatabaseSync) => void): void {
	const db = new DatabaseSync(dbPath, { timeout: 5000 });
	try {
		run(db);
	} finally {
		db.close();
	}
}

interface Backend {
	baseURL: string;
	/** マイグレーション済みの DB ファイル。起動を待ってから返すので、すぐ書き込める。 */
	dbPath: string;
	/** 送ったメールを1通ずつ JSON で置く場所 (→ mail-sink.ts)。`stop()` で消える。 */
	mailDir: string;
	/** プロセスの終了を待ってから一時ディレクトリを消す。何度呼んでもよい。 */
	stop: () => Promise<void>;
}

// OSに空きポートを選ばせる。固定ポートだと、既に何かが同じポートで listen していた場合
// waitForPort がその別プロセスの応答を「起動成功」と誤判定してしまう
// (新規プロセス自身はbind失敗で終了しているのに、一時DBへの書き込みが無関係な別プロセスに
// 向かってしまう)。
async function getFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			if (address && typeof address === 'object') {
				const port = address.port;
				server.close(() => resolve(port));
			} else {
				server.close();
				reject(new Error('空きポートの確保に失敗しました'));
			}
		});
	});
}

// 動的ポート確保だけでも大半の競合は防げるが、念のため子プロセスの早期終了(bind失敗等)も
// 監視し、health応答を待たずに検知できるようにする。
async function waitForPort(url: string, timeoutMs: number, proc: ChildProcess): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let exitInfo: string | null = null;
	proc.once('exit', (code, signal) => {
		exitInfo = `code=${code} signal=${signal}`;
	});
	// 実行ファイルが無い等で起動できないときは exit が来ず error だけが来る。
	proc.once('error', (err) => {
		exitInfo = err.message;
	});
	while (Date.now() < deadline) {
		if (exitInfo !== null) {
			throw new Error(`backendプロセスが起動前に終了しました(${exitInfo})`);
		}
		try {
			const res = await fetch(url);
			if (res.status < 500) return;
		} catch {
			// まだ起動していない。リトライする。
		}
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error(`backendが${timeoutMs}ms以内に起動しませんでした: ${url}`);
}

// SIGTERM送信後、プロセスが実際に終了するまで待つ(掴んでいるDBファイルを残したまま
// 一時ディレクトリを削除しないため)。無反応な場合に備えてタイムアウトでSIGKILLする。
async function killAndWait(proc: ChildProcess, timeoutMs = 5000): Promise<void> {
	// 起動できなかった (pid が無い) プロセスには exit が来ないので、待たずに返す。
	if (proc.pid === undefined || proc.exitCode !== null || proc.signalCode !== null) return;
	await new Promise<void>((resolve) => {
		const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
		proc.once('exit', () => {
			clearTimeout(timer);
			resolve();
		});
		proc.kill('SIGTERM');
	});
}

/**
 * backend を起動し、health が応答するまで待つ。起動に失敗したら、ログを出して片付けてから投げる。
 * `tmpPrefix` は一時 BP_CARNET_HOME の名前の頭 (どのスクリプトの残骸か分かるようにする)。
 * `env` は実行環境の環境変数に上書きして渡す。
 * `extraConfig` は config.toml の末尾にそのまま足す TOML の断片
 * (写真の読み取り・買い足しに要る `[ocr]` を差し込むのに使う)。
 * `serverConfig` は `[server]` の表の末尾に足す TOML の行。
 * `profile` は起動する実行ファイルのビルド。
 */
export async function startBackend(
	tmpPrefix: string,
	env: Record<string, string> = {},
	{
		extraConfig,
		serverConfig,
		profile = 'debug'
	}: { extraConfig?: string; serverConfig?: string; profile?: BuildProfile } = {}
): Promise<Backend> {
	const port = await getFreePort();
	const home = mkdtempSync(path.join(tmpdir(), tmpPrefix));
	const mailDir = path.join(home, 'mail');
	const baseURL = `http://127.0.0.1:${port}`;
	let mailSink: MailSink | undefined;
	let proc: ChildProcess;
	try {
		mkdirSync(mailDir);
		mailSink = await startMailSink(mailDir);
		writeFileSync(
			path.join(home, 'config.toml'),
			`[server]\nbind = "127.0.0.1"\nport = ${port}\npublic_url = "${baseURL}"\ncontact_url = "https://example.com/contact/"\n${serverConfig ? `${serverConfig}\n` : ''}\n[log]\nfilter = "info"\noutput = "stdout"\n\n[session]\nsecret = ""\nsecure_cookie = false\nexpiry_days = 14\n\n[mail]\nhost = "127.0.0.1"\nport = ${mailSink.port}\ntls = "none"\nfrom = "BP Carnet <noreply@example.com>"\n\n${extraConfig ?? ''}`
		);
		proc = spawn(binPath(profile), [], {
			env: { ...process.env, ...env, BP_CARNET_HOME: home },
			stdio: ['ignore', 'pipe', 'pipe']
		});
	} catch (err) {
		// ここで投げると呼び出し側は stop() を持たないので、ここで片付ける。
		await mailSink?.stop();
		rmSync(home, { recursive: true, force: true });
		throw err;
	}
	const sink = mailSink;
	let log = '';
	proc.stdout?.on('data', (d) => (log += d));
	proc.stderr?.on('data', (d) => (log += d));
	// 起動できなかったときの error を拾わないと、未処理のイベントで node ごと落ちて片付けに届かない。
	proc.on('error', (err) => (log += `\n起動できませんでした: ${err.message}\n`));

	// 受け口は2度閉じられないので、2度目以降は1度目の片付けを待つだけにする。
	let stopping: Promise<void> | undefined;
	const stop = () => (stopping ??= stopOnce());
	const stopOnce = async () => {
		await killAndWait(proc);
		await sink.stop();
		try {
			// Windows では終了の直後もウイルス対策ソフト等が DB を掴んでいることがあるので、やり直す。
			rmSync(home, { recursive: true, force: true, maxRetries: 5 });
		} catch (err) {
			// 片付けの失敗で、呼び出し側の結果 (テストの成否など) を覆さない。
			console.warn(`一時ディレクトリを消せませんでした (${home}):`, err);
		}
	};

	// 起動待ちの間は、呼び出し側がまだ片付けを持っていない。Ctrl-C・kill・端末を閉じても残さない。
	const onInterrupt = () => {
		void stop().finally(() => process.exit(INTERRUPTED_EXIT_CODE));
	};
	for (const signal of INTERRUPT_SIGNALS) process.once(signal, onInterrupt);

	try {
		// db::migrate() は bind より前に実行されるので、health が通れば DB は書き込める。
		await waitForPort(`${baseURL}/api/v1/health`, 10_000, proc);
	} catch (err) {
		console.error('--- backend log ---\n' + log);
		await stop();
		throw err;
	} finally {
		for (const signal of INTERRUPT_SIGNALS) process.off(signal, onInterrupt);
	}
	return { baseURL, dbPath: path.join(home, 'bp-carnet.db'), mailDir, stop };
}
