// コミットする内容を整形する git フック (lefthook.yml の pre-commit と post-commit から呼ぶ)。
//
//   node scripts/format-staged.mjs pre-commit [--rustfmt <edition>[:<対象>,...]] [--prettier <フォルダ>[:<対象>,...]]
//   node scripts/format-staged.mjs post-commit
//
// - `--rustfmt`: 対象 (リポジトリのルートからのパス。省くと全体) の *.rs を rustfmt で整形する。設定はルートの rustfmt.toml。
// - `--prettier`: `<フォルダ>/node_modules` の prettier を、そこの設定と .prettierignore で使う。対象を省くと、そのフォルダの中。
//
// ADR: 作業フォルダのファイルを整形して `git add` する形 (lefthook の stage_fixed・lint-staged) にしない。
// 一部だけをステージしたファイルで、ステージしていない変更をいったん退避して戻すので、違う行に戻る・ぶつかって
// コミットが止まることがあるため。`git commit <ファイル>` では、整形する前の内容がステージに残り、次のコミットで整形が戻る。
// ここでは、ステージした内容だけを整形してステージに書き戻す。
//
// ADR: 作業フォルダへの反映は、コミットの後 (post-commit) にする。pre-commit の間は、一部だけをステージしたファイルの
// 変更を lefthook が退避していて、そこで書き換えると、戻す位置がずれるため。`git commit <ファイル>` のときの本物の
// インデックスも、コミットが終わるまで直せない。
//
// 整形できないとき (構文の誤り・rustfmt や prettier が入っていない) は、知らせて、そのままコミットする。途中の状態のコミットを
// 妨げないため。整形の崩れは push の前と CI の検査が止める。
//
// 整形の崩れだけをコミットすると、整形で差が消えて、空のコミットになる。`--amend`・`--allow-empty` と見分けられないので、
// 止めない。
//
// ほかのリポジトリにも同じファイルを置く。リポジトリごとの違いは、lefthook.yml で渡す引数だけにする。

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';

// git はフックを作業フォルダのルートで動かす
const root = process.cwd();

function git(args, input) {
	return execFileSync('git', args, {
		cwd: root,
		input,
		maxBuffer: Infinity,
		stdio: ['pipe', 'pipe', 'inherit']
	});
}

const lines = (buffer) => buffer.toString().split('\n').filter(Boolean);
const records = (buffer) => buffer.toString().split('\0').filter(Boolean);

// Windows ではプロセスの起動が遅いので、1回で全部を聞く。コミットがまだ無いリポジトリでは、HEAD だけが失敗する
const revParse = spawnSync(
	'git',
	['rev-parse', '--git-path', 'format-staged.json', '--git-path', 'MERGE_HEAD', 'HEAD'],
	{ cwd: root }
);
const hasHead = revParse.status === 0;
// notesFile は、整形したファイルの控え ({path, mode, from, to} の配列。from・to は整形の前と後の blob)。worktree ごとに分かれる
const [notesFile, mergeHeadFile] = lines(revParse.stdout).map((file) => path.resolve(root, file));

function readNotes() {
	return existsSync(notesFile) ? JSON.parse(readFileSync(notesFile, 'utf8')) : [];
}

function writeNotes(notes) {
	if (notes.length > 0) writeFileSync(notesFile, JSON.stringify(notes));
	else rmSync(notesFile, { force: true });
}

function updateIndex(entries) {
	if (entries.length === 0) return;
	const info = entries.map(({ mode, to, path }) => `${mode} ${to}\t${path}\0`).join('');
	git(['update-index', '-z', '--index-info'], info);
}

/** `tree` から変わった (増えた) ファイルの、ステージした内容。シンボリックリンクとサブモジュールは除く。
 * `git add -N` をしただけのファイルは、内容をステージしていないので含めない。 */
function stagedAgainst(tree) {
	const fields = records(
		git([
			'diff-index',
			'--cached',
			'--ita-invisible-in-index',
			'--raw',
			'-z',
			'--no-renames',
			'--diff-filter=AM',
			tree
		])
	);
	const entries = [];
	for (let i = 0; i < fields.length; i += 2) {
		const [, mode, , oid] = fields[i].split(' ');
		if (mode.startsWith('100')) entries.push({ path: fields[i + 1], mode, from: oid });
	}
	return entries;
}

function stagedEntries() {
	const base = hasHead
		? 'HEAD'
		: git(['hash-object', '-t', 'tree', '--stdin'], '').toString().trim();
	const entries = stagedAgainst(base);
	if (!existsSync(mergeHeadFile)) return entries;
	// マージのコミットでは、相手から来ただけのファイルに触れず、どちらとも違うもの (衝突を解いたものなど) だけにする
	const changed = new Set(stagedAgainst('MERGE_HEAD').map((entry) => entry.path));
	return entries.filter((entry) => changed.has(entry.path));
}

function readBlobs(oids) {
	const output = git(['cat-file', '--batch'], oids.join('\n') + '\n');
	let offset = 0;
	return oids.map(() => {
		const headerEnd = output.indexOf('\n', offset);
		const size = Number(output.toString('utf8', offset, headerEnd).split(' ')[2]);
		const start = headerEnd + 1;
		offset = start + size + 1;
		return output.subarray(start, start + size);
	});
}

/** UTF-8 として読めないものは、書き戻すと壊れるので、エラーにする。 */
const decode = (blob) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(blob);

/** `<値>[:<対象>,...]` を読む。 */
function parseSpec(spec, defaultTargets) {
	const [value, targets] = spec.split(':');
	return { value, targets: targets ? targets.split(',') : defaultTargets(value) };
}

const isUnder = (file, targets) =>
	targets.some((target) => target === '.' || file === target || file.startsWith(`${target}/`));

function rustfmt(edition, text) {
	return new Promise((resolve, reject) => {
		// 標準入力で渡すと、`mod` でつながるほかのファイルまでは整形しない
		const child = spawn('rustfmt', ['--edition', edition], { cwd: root });
		const stdout = [];
		const stderr = [];
		child.stdout.on('data', (chunk) => stdout.push(chunk));
		child.stderr.on('data', (chunk) => stderr.push(chunk));
		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) resolve(Buffer.concat(stdout).toString());
			else reject(new Error(Buffer.concat(stderr).toString().trim() || `rustfmt: exit ${code}`));
		});
		// 読み終える前に rustfmt が終わったときのエラーは、終了コードで知らせる
		child.stdin.on('error', () => {});
		child.stdin.end(text);
	});
}

function loadPrettier(folder) {
	const base = path.join(root, folder);
	const prettier = createRequire(path.join(base, 'package.json'))('prettier');
	// prettier は、設定に名前で書いたプラグインを、今のフォルダから探す
	process.chdir(base);
	const ignorePath = [
		path.join(root, '.gitignore'),
		path.join(base, '.gitignore'),
		path.join(base, '.prettierignore')
	];
	return async (file, blob) => {
		const filepath = path.join(root, file);
		const { ignored, inferredParser } = await prettier.getFileInfo(filepath, { ignorePath });
		// 画像などもここで抜ける
		if (ignored || !inferredParser) return undefined;
		// フォルダの外の対象には、フォルダの設定を使う
		const config =
			(await prettier.resolveConfigFile(filepath)) ??
			(await prettier.resolveConfigFile(path.join(base, 'package.json')));
		const options = await prettier.resolveConfig(filepath, {
			...(config && { config }),
			editorconfig: true
		});
		return prettier.format(decode(blob), { ...options, filepath });
	};
}

/** 引数から、ファイルごとの整形の関数 (対象でなければ undefined) を返すものを作る。
 * 整形の関数は、整形しないファイル (.prettierignore など) に undefined を返す。 */
function formatters(args) {
	const rules = [];
	for (let i = 0; i < args.length; i += 2) {
		if (args[i] === '--rustfmt') {
			const { value: edition, targets } = parseSpec(args[i + 1], () => ['.']);
			rules.push({
				matches: (file) => file.endsWith('.rs') && isUnder(file, targets),
				format: (_, blob) => rustfmt(edition, decode(blob))
			});
		} else if (args[i] === '--prettier') {
			const { value: folder, targets } = parseSpec(args[i + 1], (value) => [value]);
			let prettier;
			rules.push({
				matches: (file) => !file.endsWith('.rs') && isUnder(file, targets),
				format: (file, blob) => (prettier ??= loadPrettier(folder))(file, blob)
			});
		} else {
			throw new Error(`知らない引数です: ${args[i]}`);
		}
	}
	return (file) => rules.find((rule) => rule.matches(file))?.format;
}

/** 並べて実行する数を CPU の数までにして、全部に `run` を実行する。 */
async function runAll(items, run) {
	const queue = [...items];
	const worker = async () => {
		for (let item = queue.shift(); item; item = queue.shift()) await run(item);
	};
	await Promise.all(Array.from({ length: availableParallelism() }, worker));
}

async function preCommit(args) {
	const formatterOf = formatters(args);
	const entries = stagedEntries()
		.map((entry) => ({ ...entry, format: formatterOf(entry.path) }))
		.filter((entry) => entry.format);
	if (entries.length === 0) return;

	const blobs = readBlobs(entries.map((entry) => entry.from));
	entries.forEach((entry, i) => (entry.blob = blobs[i]));

	const formatted = [];
	await runAll(entries, async (entry) => {
		try {
			const result = await entry.format(entry.path, entry.blob);
			if (result === undefined || entry.blob.equals(Buffer.from(result))) return;
			if (!result) throw new Error('整形した結果が空です');
			const to = git(['hash-object', '-w', '--stdin'], result).toString().trim();
			formatted.push({ path: entry.path, mode: entry.mode, from: entry.from, to });
		} catch (error) {
			console.error(`整形できないので、そのままコミットします: ${entry.path}\n${error.message}`);
		}
	});
	if (formatted.length === 0) return;

	// 前のコミットが途中で止まったときの控えは、まだ作業フォルダに反映していないので残す
	const paths = new Set(formatted.map((note) => note.path));
	writeNotes([...readNotes().filter((note) => !paths.has(note.path)), ...formatted]);
	updateIndex(formatted);
	for (const { path } of formatted) console.log(`整形しました: ${path}`);
}

function blobsByPath(buffer) {
	return new Map(
		records(buffer).map((record) => {
			const tab = record.indexOf('\t');
			return [record.slice(tab + 1), record.slice(0, tab).split(' ')];
		})
	);
}

/** 整形の結果を作業フォルダのファイルに重ねる。ステージしていない変更は、ステージしていない変更のまま残す。 */
function syncWorktreeFile({ path: file, from, to }) {
	const target = path.join(root, file);
	if (!lstatSync(target, { throwIfNoEntry: false })?.isFile()) return;
	const current = git(['hash-object', '--', file]).toString().trim();
	if (current === to) return;
	// 改行などを、作業フォルダに出すときの形にする
	const checkedOut = (oid) => git(['cat-file', '--filters', `--path=${file}`, oid]);
	if (current === from) {
		// checkout-index で出し直すと、ステージしていない実行権限の変更が消えるので、中身だけを書く
		writeFileSync(target, checkedOut(to));
		return;
	}
	const temp = mkdtempSync(path.join(tmpdir(), 'format-staged-'));
	try {
		const [fromFile, toFile] = [from, to].map((oid) => {
			const name = path.join(temp, oid);
			writeFileSync(name, checkedOut(oid));
			return name;
		});
		const merged = spawnSync('git', ['merge-file', '-p', '-q', target, fromFile, toFile], {
			cwd: root,
			maxBuffer: Infinity
		});
		if (merged.status === 0) writeFileSync(target, merged.stdout);
		else
			console.error(
				`ステージしていない変更と重なるので、作業フォルダのファイルは整形していません (コミットは整形済み): ${file}`
			);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

function postCommit() {
	const notes = readNotes();
	if (notes.length === 0) return;
	const head = blobsByPath(git(['ls-tree', '-r', '-z', 'HEAD']));
	const index = blobsByPath(git(['ls-files', '-s', '-z']));
	const headOid = ({ path }) => head.get(path)?.[2];
	const indexOid = ({ path }) => index.get(path)?.[1];

	const committed = notes.filter((note) => headOid(note) === note.to);
	// `git commit <ファイル>` は一時的なインデックスでコミットし、本物には整形する前の内容を入れる
	updateIndex(committed.filter((note) => indexOid(note) === note.from));
	for (const note of committed) {
		if (![note.from, note.to].includes(indexOid(note))) continue;
		try {
			syncWorktreeFile(note);
		} catch (error) {
			// 書き込めないファイル (読み取り専用・ほかのアプリが開いている) があっても、残りは揃える
			console.error(
				`作業フォルダのファイルを整形できませんでした (コミットは整形済み): ${note.path}\n${error.message}`
			);
		}
	}
	// 止まったコミットの分は、ステージに残っている間、次のコミットを待つ
	writeNotes(notes.filter((note) => headOid(note) !== note.to && indexOid(note) === note.to));
}

const [hook, ...args] = process.argv.slice(2);
if (hook === 'pre-commit') await preCommit(args);
else if (hook === 'post-commit') postCommit();
else throw new Error(`pre-commit か post-commit を渡してください: ${hook}`);
