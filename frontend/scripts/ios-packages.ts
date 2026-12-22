// iPhone アプリの Swift のパッケージの置き場と、固定した版の読み方 (check-ios-packages.ts・generate-ios-licenses.ts)。
import { join } from 'node:path';
import { REPO_ROOT } from './repo-paths.ts';

export const CAP_APP_SPM = join(REPO_ROOT, 'mobile/ios/App/CapApp-SPM');
export const RESOLVED = join(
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
export const LOCAL_PACKAGE_RE = /\.package\(name:\s*"[^"]+",\s*path:\s*"([^"]+)"/g;
