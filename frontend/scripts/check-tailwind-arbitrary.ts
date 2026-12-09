// `just lint` (pnpm run lint) から呼ばれる、Tailwind の任意値クラス (`text-[13px]`・`h-(--x)`・
// `[mask-type:luminance]` など) の検査 (→ AGENTS.md「Frontend (Svelte)」)。
// `data-[state=open]:` のような任意値の variant と、定義済みクラスで表せない値 (calc()・dvh/vh・
// inherit) は対象外。env() は layout.css のユーティリティを使う決まりなので通さない。

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

const SRC_DIR = join(REPO_ROOT, 'frontend', 'src');

// shadcn-svelte の部品と生成物は対象外 (eslint.config.js の ignores と揃える)。
const IGNORED_PREFIXES = ['lib/components/ui/', 'lib/paraglide/', 'lib/api/schema.d.ts'];

// 1つ目が任意値 (`text-[13px]`・`h-(--x)`)、2つ目が任意プロパティ (`[mask-type:luminance]`)。
// 直後が `:` (または `/名前:`) なら variant なので除く。直前が英数字や `-` なら、より長いクラスの途中。
const ARBITRARY_RE =
	/(?<![\w-])!?(?:-?[a-z][\w-]*-(?:\[[^\]\s]+\]|\([^)\s]+\))|\[-?[a-z-]+:[^\]\s]+\])(?![\w:\]-])(?!\/[\w-]+:)/g;
// 修飾子の任意値 (`bg-black/[0.5]`・`text-sm/[1.2]`・`bg-black/(--o)`)。クラスの途中に付くので、上とは別に探す。
// 角括弧の値は数か var() に限る。ルートのパス (`/help/[slug]`・`/docs/[...rest]`) と見分けるため。
const ARBITRARY_MODIFIER_RE =
	/(?<=[\w\])])\/(?:\[(?:\d|\.\d|var\()[^\]\s]*\]|\(--[\w-]+\))(?![\w:\]-])/g;

// 定義済みクラスで表せない値。AGENTS.md の例外と揃える。
const ALLOWED_VALUE_RE = /calc\(|\d[dsl]?vh\b|\[inherit\]/;

const violations: string[] = [];
for (const entry of readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })) {
	const path = entry.split(sep).join('/');
	if (!/\.(svelte|ts|js)$/.test(path)) continue;
	if (IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;

	const lines = readFileSync(join(SRC_DIR, entry), 'utf8').split('\n');
	lines.forEach((line, index) => {
		for (const match of [...line.matchAll(ARBITRARY_RE), ...line.matchAll(ARBITRARY_MODIFIER_RE)]) {
			if (ALLOWED_VALUE_RE.test(match[0])) continue;
			violations.push(`${relative(REPO_ROOT, join(SRC_DIR, entry))}:${index + 1}: ${match[0]}`);
		}
	});
}

if (violations.length > 0) {
	console.error('Tailwind の任意値クラスは使わず、定義済みクラスの近いものを選んでください:');
	for (const violation of violations) console.error(`  ${violation}`);
	process.exit(1);
}
