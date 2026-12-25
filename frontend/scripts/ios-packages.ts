// iPhone アプリの Swift のパッケージの置き場と、固定した版の読み方 (check-ios-packages.ts・generate-ios-licenses.ts)。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

export const CAP_APP_SPM = join(REPO_ROOT, 'mobile/ios/App/CapApp-SPM');
const RESOLVED = join(
	REPO_ROOT,
	'mobile/ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved'
);

/** `Package.resolved` の1件。 */
export interface Pin {
	identity: string;
	kind: string;
	location: string;
	state: { revision: string; version?: string };
}

/** `CapApp-SPM/Package.swift` の、パスで指すパッケージ。1つ目の組がパス。 */
const LOCAL_PACKAGE_RE = /\.package\(name:\s*"[^"]+",\s*path:\s*"([^"]+)"/g;

/** `Package.resolved` の固定。 */
export function readPins(): Pin[] {
	return (JSON.parse(readFileSync(RESOLVED, 'utf8')) as { pins: Pin[] }).pins;
}

/** `CapApp-SPM/Package.swift` に書いてあるままのパス。`CAP_APP_SPM` からの相対で、OS によらず `/` で区切る。 */
export function localPackagePaths(): string[] {
	const manifest = readFileSync(join(CAP_APP_SPM, 'Package.swift'), 'utf8');
	return [...manifest.matchAll(LOCAL_PACKAGE_RE)].map((match) => match[1]);
}
