import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ALLOWED_PATHS } from './paths.ts';

/** The `allowed-files` list under `create-pull-request` in the issue-worker's frontmatter. */
function issueWorkerAllowedFiles(): string[] {
	const source = readFileSync(
		new URL('../../.github/workflows/issue-worker.md', import.meta.url),
		'utf8'
	);
	const frontmatter = source.split(/^---$/m)[1] ?? '';
	const lines = frontmatter.split('\n');
	const start = lines.findIndex((line) => /^\s+allowed-files:\s*$/.test(line));
	if (start === -1) throw new Error('issue-worker.md has no allowed-files list');
	const indent = (lines[start].match(/^\s*/) ?? [''])[0].length;
	const items: string[] = [];
	for (const line of lines.slice(start + 1)) {
		if (/^\s*#/.test(line)) continue;
		const item = line.match(/^(\s*)-\s+['"]?([^'"]+?)['"]?\s*$/);
		if (!item || item[1].length <= indent) break;
		items.push(item[2]);
	}
	return items;
}

test('the issue-worker may create PRs only on the paths the gate allows', () => {
	expect(issueWorkerAllowedFiles()).toEqual([...ALLOWED_PATHS]);
});
