// `just lint` (pnpm run lint) から呼ばれる、画面の組み方の検査 (→ AGENTS.md「画面」)。
// どれも `ui-preferences` skill の決まりで、部品の取得し直しや書き足しで戻りやすいものを見る。
// - 折り返し: 日本語の文に `text-wrap: balance`・`pretty` を使わない。この画面は日本語の文が主なので、
//   使う所を残さない。shadcn-svelte の部品が既定で付けるので、`components/ui/` も見る。
// - `word-break: auto-phrase`: 題・ボタン・ラベルなどの短い文の要素にだけ当てる。当たる要素は選択子から
//   機械では決めきれないので、使う所を ALLOWED_AUTO_PHRASE に挙げ、足すときに人が確かめる。
//   同じ指定のユーティリティ `break-phrase` (layout.css) も、付けた所を同じリストで見る。
// - `placeholder`: 使わない。例外にする欄は ALLOWED_PLACEHOLDERS に、理由を AGENTS.md に書く。

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

const SRC_DIR = join(REPO_ROOT, 'frontend', 'src');
const IGNORED_PREFIXES = ['lib/paraglide/', 'lib/api/schema.d.ts'];

// `auto-phrase`・`break-phrase` を置いてよいファイル (src/ からのパス)。
// - routes/layout.css: 見出し・ボタン・ラベル・メニューの項目などの要素と、`break-phrase` の定義。
// - lib/styles.ts: 一覧の行 (LIST_ROW_CLASS)。行の文言は設定の項目名と使い方の題で、短い文だけ。
const ALLOWED_AUTO_PHRASE: string[] = ['routes/layout.css', 'lib/styles.ts'];
// `placeholder` を置いてよいファイル (src/ からのパス)。今は無い。
const ALLOWED_PLACEHOLDERS: string[] = [];

const TEXT_WRAP_RE = /\btext-(?:balance|pretty)\b|text-wrap(?:-style)?:\s*(?:balance|pretty)/g;
const AUTO_PHRASE_RE = /auto-phrase|\bbreak-phrase\b/g;
// 要素の属性の `placeholder` (値の有無・引用符の有無・Svelte の省略形 `{placeholder}` を問わない)。
// Tailwind の `placeholder:`・`data-[placeholder]:` と `data-placeholder` は除く。`<script>`・`<style>` の中は見ない (下で空白にする)。
const PLACEHOLDER_RE = /(?<![\w$:.[-])placeholder(?![\w:\]-])/g;

/** 行の頭から始まるコメントを、行の番号を保ったまま空白にする。ADR などのコメントが決まりの語に触れるため。
 * 行の途中のコメントは、文字列の中の `//`・`/*` (URL・`'image/*'`) と見分けにくいので外さない。 */
function stripComments(source: string): string {
	const blank = (comment: string) => comment.replace(/[^\n]/g, ' ');
	return source
		.replace(/<!--[\s\S]*?-->/g, blank)
		.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, blank)
		.replace(/^[ \t]*\/\/.*$/gm, blank);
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
	const report = (pattern: RegExp, note: (match: string) => string, text = source) => {
		for (const match of text.matchAll(pattern)) {
			violations.push(`${file}:${lineOf(text, match.index)}: ${note(match[0])}`);
		}
	};
	report(TEXT_WRAP_RE, (match) => `${match} (日本語の文に使わない。部品の既定なら外す)`);
	if (!ALLOWED_AUTO_PHRASE.includes(path)) {
		report(
			AUTO_PHRASE_RE,
			(match) =>
				`${match} (短い文の要素だけに当たるか確かめ、ALLOWED_AUTO_PHRASE に足す。全体や説明文には当てない)`
		);
	}
	if (/\.(svelte|html)$/.test(path) && !ALLOWED_PLACEHOLDERS.includes(path)) {
		report(
			PLACEHOLDER_RE,
			() => 'placeholder (欄の外の補足に書く。例外なら ALLOWED_PLACEHOLDERS と AGENTS.md に足す)',
			// 属性だけを見るので、`<script>`・`<style>` の中 (`let { placeholder = '' } = $props()`・`::placeholder`) は外す。
			source.replace(
				/(<(script|style)[^>]*>)([\s\S]*?)(<\/\2>)/g,
				(_, open: string, _tag: string, body: string, close: string) =>
					open + body.replace(/[^\n]/g, ' ') + close
			)
		);
	}
}

if (violations.length > 0) {
	console.error('画面の組み方の決まり (ui-preferences) に合わない所があります:');
	for (const violation of violations) console.error(`  ${violation}`);
	process.exit(1);
}
