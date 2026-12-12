/**
 * The only paths an agent pull request may change (spec agent-pipeline, "Agent pull requests
 * change allowed paths only"). `dir/**` allows everything under `dir/`; any other entry is one file.
 * The issue-worker's `allowed-files` in `.github/workflows/issue-worker.md` must list the same
 * patterns; a test compares the two.
 */
export const ALLOWED_PATHS = [
	'src/**',
	'messages/**',
	'tests/**',
	'project.inlang/settings.json',
	'README.md'
] as const;

/**
 * A repo-relative path in normal form: no leading `/`, no empty, `.` or `..` segment. Git refuses
 * such paths today; the gate does not rely on that (design decision 6).
 */
function isNormal(file: string): boolean {
	return file.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function isAllowed(file: string, paths: readonly string[]): boolean {
	if (!isNormal(file)) return false;
	return paths.some((pattern) =>
		pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : file === pattern
	);
}

/**
 * The files of a change that lie outside `paths` (ALLOWED_PATHS for every agent PR), in their
 * original order. No agent PR may change AGENTS.md (change coach-report-only).
 */
export function forbiddenFiles(
	files: readonly string[],
	paths: readonly string[] = ALLOWED_PATHS
): string[] {
	return files.filter((file) => !isAllowed(file, paths));
}
