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

const TEXT_WRAP_RE = /\btext-(?:balance|pretty)\b|text-wrap(?:-style)?:\s*(?:balance|pretty)/g;
// 欄の属性の `placeholder=` と、Svelte の省略形 `{placeholder}`。スクリプトの変数 (`placeholder === x`・
// `${placeholder}`) を拾わないよう、`.svelte`・`.html` だけで、属性の形に限って見る。
const PLACEHOLDER_RE = /(?<![\w.$])placeholder=(?!=)|(?<!\$)\{placeholder\}(?=[\s/>])/g;
// CSS の規則のうち、宣言に auto-phrase を含むもの。1つ目の組が選択子の並び。
const AUTO_PHRASE_RULE_RE = /([^{}]+)\{[^{}]*auto-phrase[^{}]*\}/g;
// ページ全体を指す要素。`html[lang]` のように後ろに条件が付いても全体とみなす。`*` は、選択子が
// それだけのときに限る (`.prose > *` は要素の中だけ)。
const GLOBAL_TARGET_RE = /^(?:html|body|:root)(?![\w-])/;
const UNIVERSAL_RE = /^\*(?![\w-])/;

/** 選択子の最後の複合 (結合子の後ろ。規則が当たる要素) を返す。括弧の中の空白や結合子では切らない。 */
function lastCompound(selector: string): string {
	let depth = 0;
	let start = 0;
	for (let i = 0; i < selector.length; i++) {
		const char = selector[i];
		if (char === '(') depth++;
		else if (char === ')') depth--;
		else if (depth === 0 && /[\s>+~]/.test(char)) start = i + 1;
	}
	return selector.slice(start);
}

/** `:global(X)`・`:where(X)`・`:is(X)` で丸ごと包んだものを、中身にする。 */
function unwrap(compound: string): string {
	const wrapped = /^:(?:global|where|is)\((.*)\)$/.exec(compound);
	return wrapped ? unwrap(lastCompound(wrapped[1].trim())) : compound;
}

/** 選択子の並びのどれかが、ページ全体 (`html`・`body`・`:root`・`*`) か `:lang()` で当たるか。
 * `.prose > *` の `*` は要素の中だけなので全体ではなく、`.dark body` は body に当たるので全体。 */
function isGlobalSelector(selectorList: string): boolean {
	return selectorList.split(',').some((selector) => {
		const whole = unwrap(selector.trim());
		const last = unwrap(lastCompound(whole));
		return (
			whole.includes(':lang(') ||
			GLOBAL_TARGET_RE.test(last) ||
			(last === whole && UNIVERSAL_RE.test(last))
		);
	});
}

/** コメントを、行の番号を保ったまま空白にする。ADR などのコメントが決まりの語に触れるため。 */
function stripComments(source: string): string {
	const blank = (comment: string) => comment.replace(/[^\n]/g, ' ');
	return (
		source
			.replace(/<!--[\s\S]*?-->/g, blank)
			// `/*` は、行の頭・空白・`;{}` の後ろのものだけをコメントとみなす。文字列の中
			// (`'image/*'`・glob の `./help/*/*.md`) を拾わないため。
			.replace(
				/(^|[\s;{}])\/\*[\s\S]*?\*\//g,
				(comment, before: string) => before + blank(comment.slice(before.length))
			)
			.replace(
				/(^|[^:"'`])\/\/.*$/gm,
				(comment, before: string) => before + blank(comment.slice(before.length))
			)
	);
}

function lineOf(source: string, index: number): number {
	return source.slice(0, index).split('\n').length;
}

const violations: string[] = [];
for (const entry of readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })) {
	const path = entry.split(sep).join('/');
	if (!/\.(svelte|ts|js|css|html)$/.test(path)) continue;
	if (IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;

	const file = relative(REPO_ROOT, join(SRC_DIR, entry));
	const source = stripComments(readFileSync(join(SRC_DIR, entry), 'utf8'));
	for (const match of source.matchAll(TEXT_WRAP_RE)) {
		violations.push(
			`${file}:${lineOf(source, match.index)}: ${match[0]} (日本語の文に使わない。部品の既定なら外す)`
		);
	}
	if (/\.(svelte|html)$/.test(path) && !ALLOWED_PLACEHOLDERS.includes(path)) {
		for (const match of source.matchAll(PLACEHOLDER_RE)) {
			violations.push(
				`${file}:${lineOf(source, match.index)}: placeholder (欄の外の補足に書く。例外なら ALLOWED_PLACEHOLDERS と AGENTS.md に足す)`
			);
		}
	}
	for (const match of source.matchAll(AUTO_PHRASE_RULE_RE)) {
		// 選択子の並びの前に、`<style>` の開きタグが付くことがあるので外す。
		const tag = /<style[^>]*>/.exec(match[1]);
		const tagEnd = tag ? tag.index + tag[0].length : 0;
		const selectorList = match[1].slice(tagEnd);
		if (!isGlobalSelector(selectorList)) continue;
		const selectorStart = match.index + tagEnd + selectorList.search(/\S/);
		const selectorLine = lineOf(source, selectorStart);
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
