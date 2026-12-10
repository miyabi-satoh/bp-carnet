// `just lint` (pnpm run lint) から呼ばれる、画面の組み方の検査 (→ AGENTS.md「画面」)。
// どれも `ui-preferences` skill の決まりで、部品の取得し直しや書き足しで戻りやすいものを見る。
// - 折り返し: 日本語の文に `text-wrap: balance`・`pretty` を使わない。この画面は日本語の文が主なので、
//   使う所を残さない。shadcn-svelte の部品が既定で付けるので、`components/ui/` も見る。
// - `word-break: auto-phrase`: `html`・`body`・`:root`・`:lang()`・`*` の全体に当てない。
// - `placeholder`: 使わない。例外にする欄は ALLOWED_PLACEHOLDERS に、理由を AGENTS.md に書く。

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

const SRC_DIR = join(REPO_ROOT, 'frontend', 'src');
const IGNORED_PREFIXES = ['lib/paraglide/', 'lib/api/schema.d.ts'];

// `placeholder=` を置いてよいファイル (src/ からのパス)。今は無い。
const ALLOWED_PLACEHOLDERS: string[] = [];

const TEXT_WRAP_RE = /\btext-(?:balance|pretty)\b|text-wrap:\s*(?:balance|pretty)/g;
const PLACEHOLDER_RE = /\bplaceholder=/g;
// CSS の規則のうち、宣言に auto-phrase を含むもの。1つ目の組が選択子。
const AUTO_PHRASE_RULE_RE = /([^{}]+)\{[^{}]*auto-phrase[^{}]*\}/g;
const GLOBAL_SELECTOR_RE = /(?:^|[\s,>+~])(?:html|body|:root|\*)(?![\w-])|:lang\(/;

/** コメントを、行の番号を保ったまま空白にする。ADR などのコメントが決まりの語に触れるため。 */
function stripComments(source: string): string {
	const blank = (comment: string) => comment.replace(/[^\n]/g, ' ');
	return source
		.replace(/<!--[\s\S]*?-->/g, blank)
		.replace(/\/\*[\s\S]*?\*\//g, blank)
		.replace(
			/(^|[^:"'`])\/\/.*$/gm,
			(comment, before: string) => before + blank(comment.slice(before.length))
		);
}

function lineOf(source: string, index: number): number {
	return source.slice(0, index).split('\n').length;
}

const violations: string[] = [];
for (const entry of readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })) {
	const path = entry.split(sep).join('/');
	if (!/\.(svelte|ts|js|css)$/.test(path)) continue;
	if (IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;

	const file = relative(REPO_ROOT, join(SRC_DIR, entry));
	const source = stripComments(readFileSync(join(SRC_DIR, entry), 'utf8'));
	for (const match of source.matchAll(TEXT_WRAP_RE)) {
		violations.push(
			`${file}:${lineOf(source, match.index)}: ${match[0]} (日本語の文に使わない。部品の既定なら外す)`
		);
	}
	if (!ALLOWED_PLACEHOLDERS.includes(path)) {
		for (const match of source.matchAll(PLACEHOLDER_RE)) {
			violations.push(
				`${file}:${lineOf(source, match.index)}: placeholder (欄の外の補足に書く。例外なら ALLOWED_PLACEHOLDERS と AGENTS.md に足す)`
			);
		}
	}
	for (const match of source.matchAll(AUTO_PHRASE_RULE_RE)) {
		if (!GLOBAL_SELECTOR_RE.test(match[1])) continue;
		// 選択子の前に別の規則の残り (`<style>` など) が付くことがあるので、選択子の最後の行を指す。
		const selectorLine = lineOf(source, match.index + match[1].lastIndexOf('\n') + 1);
		violations.push(
			`${file}:${selectorLine}: auto-phrase (全体に当てず、題・ボタン・ラベルなどの短い文の要素に当てる)`
		);
	}
}

if (violations.length > 0) {
	console.error('画面の組み方の決まり (ui-preferences) に合わない所があります:');
	for (const violation of violations) console.error(`  ${violation}`);
	process.exit(1);
}
