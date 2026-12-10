// `just lint` (pnpm run lint) から呼ばれる、利用者が読む日本語の文言 (画面の文言と使い方の本文) の表記の検査
// (→ AGENTS.md「画面」)。どれも `ui-preferences` skill の `decided.md` の決まりで、書く人や訳した AI の
// 手元の表記に引かれて戻りやすいものを見る。
// - 括弧: 半角で書き、外側の和文との間に半角の空白を入れる。
// - 外来語の語末の長音: -er・-or・-ar の語は付ける。決まりは機械で見分けられないので、取り違えやすい語だけを並べる。
// - 数字と単位: 間に空白を置くならノーブレークスペースにする。普通の空白だと「10／件」のように折り返す。
// 規約類 (`src/lib/legal/`) は決まりの対象 (画面・マニュアル) の外なので見ない。

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

const FRONTEND_DIR = join(REPO_ROOT, 'frontend');
const HELP_DIR = join(FRONTEND_DIR, 'src', 'lib', 'help');

const KANA_HAN = String.raw`\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー`;

const LONG_VOWEL_WORDS = [
	'フォルダ',
	'ブラウザ',
	'ビューア',
	'サーバ',
	'ユーザ',
	'フィルタ',
	'ヘッダ',
	'フッタ',
	'コンピュータ',
	'エディタ',
	'プリンタ',
	'モニタ',
	'パラメータ',
	'メンバ',
	'カレンダ',
	'マネージャ',
	'コントローラ'
];
// 上の語で始まる別の語。後ろのカタカナで一律に除くと「サーバレス」のような複合語の抜けを見逃すので、1語ずつ並べる。
const LONG_VOWEL_EXCEPTIONS = ['ユーザビリティ', 'フィルタリング', 'モニタリング'];

// 単位として数の後に来る語。プレースホルダーは名前で数かどうかを決めず、後ろの語で見る。
const UNIT = String.raw`(?:秒|分|時間|日|週|か月|年|件|回|人|円|文字|行|個|つ|[KMGT]B|mmHg|%)`;

const CHECKS: { message: string; pattern: RegExp }[] = [
	{
		message: '括弧は半角で書き、外側の和文との間に半角の空白を入れてください',
		pattern: new RegExp(`[（）]|[${KANA_HAN}]\\(|\\)[${KANA_HAN}]`, 'gu')
	},
	{
		message:
			'外来語の語末の長音を付けてください (長音の無い別の語なら LONG_VOWEL_EXCEPTIONS に足す)',
		pattern: new RegExp(
			`(?!${LONG_VOWEL_EXCEPTIONS.join('|')})(?:${LONG_VOWEL_WORDS.join('|')})(?!ー)`,
			'g'
		)
	},
	{
		message: '数字と単位の間の空白は、ノーブレークスペース (U+00A0) にしてください',
		pattern: new RegExp(String.raw`\d (?=[${KANA_HAN}]|${UNIT})|\{\w+\} (?=${UNIT})`, 'gu')
	}
];

type Line = { file: string; line: number; text: string };

function messageLines(): Line[] {
	const file = join(FRONTEND_DIR, 'messages', 'ja.json');
	return readFileSync(file, 'utf8')
		.split('\n')
		.map((text, index) => ({ file, line: index + 1, text }));
}

function helpLines(): Line[] {
	const lines: Line[] = [];
	for (const entry of readdirSync(HELP_DIR, { recursive: true, encoding: 'utf8' })) {
		if (!entry.endsWith('.md')) continue;
		const file = join(HELP_DIR, entry);
		// HTML のコメント (`<!-- -->`) は画面に出ないので、空白に置き換えて行の番号を保つ。
		const source = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, (comment) =>
			comment.replace(/[^\n]/g, ' ')
		);
		source.split('\n').forEach((text, index) => {
			// リンクの行き先 (`](/settings)`) と差し込み (`{m.xxx()}`) は文言ではない。
			const wording = text.replace(/\]\([^)]*\)/g, ']').replace(/\{[^}]*\}/g, '');
			lines.push({ file, line: index + 1, text: wording });
		});
	}
	return lines;
}

let failed = false;
const lines = [...messageLines(), ...helpLines()];
for (const { message, pattern } of CHECKS) {
	const violations = lines.flatMap(({ file, line, text }) =>
		[...text.matchAll(pattern)].map(
			(match) => `${relative(REPO_ROOT, file)}:${line}: ${JSON.stringify(match[0])}`
		)
	);
	if (violations.length === 0) continue;
	failed = true;
	console.error(`${message}:`);
	for (const violation of violations) console.error(`  ${violation}`);
}
if (failed) process.exit(1);
