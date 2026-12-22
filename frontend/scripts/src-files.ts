import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

const SRC_DIR = join(REPO_ROOT, 'frontend', 'src');

/** 除外の判定には区切りをそろえた src/ からのパス、報告にはリポジトリからの相対パスを使う。 */
export function* srcFiles(extensions: RegExp, ignoredPrefixes: readonly string[]) {
	for (const entry of readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })) {
		const path = entry.split(sep).join('/');
		if (!extensions.test(path)) continue;
		if (ignoredPrefixes.some((prefix) => path.startsWith(prefix))) continue;

		const absolute = join(SRC_DIR, entry);
		yield {
			path,
			absolute,
			file: relative(REPO_ROOT, absolute),
			source: readFileSync(absolute, 'utf8')
		};
	}
}

export function reportViolations(header: string, violations: readonly string[]): void {
	if (violations.length === 0) return;
	console.error(header);
	for (const violation of violations) console.error(`  ${violation}`);
	process.exit(1);
}

/** HTML コメントを空白に替え、行番号を保つ。 */
export function blankHtmlComments(source: string): string {
	return source.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
}
