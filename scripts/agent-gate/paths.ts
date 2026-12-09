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

function isAllowed(file: string): boolean {
	return ALLOWED_PATHS.some((pattern) =>
		pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : file === pattern
	);
}

/** The files of a change that lie outside the allowed paths, in their original order. */
export function forbiddenFiles(files: readonly string[]): string[] {
	return files.filter((file) => !isAllowed(file));
}
