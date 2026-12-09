// `just lint` (pnpm run lint) から呼ばれる、利用者が読む日本語の文言 (画面の文言と使い方の本文) の
// 括弧の検査 (→ AGENTS.md「i18n (Paraglide)」)。半角で書き、外側の和文との間に半角の空白を入れる。
// 全角の括弧は、書く人や訳した AI の手元の表記に引かれて混ざりやすい。
// 規約類 (`src/lib/legal/`) は決まりの対象 (画面・マニュアル) の外なので見ない。

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

const FRONTEND_DIR = join(REPO_ROOT, 'frontend');
const HELP_DIR = join(FRONTEND_DIR, 'src', 'lib', 'help');

const FULL_WIDTH_RE = /[（）]/g;
// 和文の文字に半角の括弧が直に接しているもの。「」などの約物との間には空白を入れない。
const TIGHT_RE =
	/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]\(|\)[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]/gu;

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
		readFileSync(file, 'utf8')
			.split('\n')
			.forEach((text, index) => {
				// リンクの行き先 (`](/settings)`) と差し込み (`{m.xxx()}`) の括弧は文言ではない。
				const wording = text.replace(/\]\([^)]*\)/g, ']').replace(/\{[^}]*\}/g, '');
				lines.push({ file, line: index + 1, text: wording });
			});
	}
	return lines;
}

const violations: string[] = [];
for (const { file, line, text } of [...messageLines(), ...helpLines()]) {
	for (const match of [...text.matchAll(FULL_WIDTH_RE), ...text.matchAll(TIGHT_RE)]) {
		violations.push(`${relative(REPO_ROOT, file)}:${line}: ${match[0]}`);
	}
}

if (violations.length > 0) {
	console.error('括弧は半角で書き、外側の和文との間に半角の空白を入れてください:');
	for (const violation of violations) console.error(`  ${violation}`);
	process.exit(1);
}
