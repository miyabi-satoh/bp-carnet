// `just lint` (pnpm run lint) から呼ばれる、Tailwind の任意値クラス (`text-[13px]`・`h-(--x)`・
// `[mask-type:luminance]` など) の検査 (→ AGENTS.md「Frontend (Svelte)」)。
// `data-[state=open]:` のような任意値の variant と、定義済みクラスで表せない値 (calc()・dvh/vh・
// inherit) は対象外。env() は layout.css のユーティリティを使う決まりなので通さない。

import { reportViolations, srcFiles } from './src-files.ts';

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
for (const { file, source } of srcFiles(/\.(svelte|ts|js)$/, IGNORED_PREFIXES)) {
	const lines = source.split('\n');
	lines.forEach((line, index) => {
		for (const match of [...line.matchAll(ARBITRARY_RE), ...line.matchAll(ARBITRARY_MODIFIER_RE)]) {
			if (ALLOWED_VALUE_RE.test(match[0])) continue;
			violations.push(`${file}:${index + 1}: ${match[0]}`);
		}
	});
}

reportViolations(
	'Tailwind の任意値クラスは使わず、定義済みクラスの近いものを選んでください:',
	violations
);
