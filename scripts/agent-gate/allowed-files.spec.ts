import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ALLOWED_PATHS, COACH_PATHS } from './paths.ts';

/** The `allowed-files` list under `create-pull-request` in a workflow's frontmatter. */
function allowedFiles(workflow: string): string[] {
	const source = readFileSync(
		new URL(`../../.github/workflows/${workflow}`, import.meta.url),
		'utf8'
	);
	const frontmatter = source.split(/^---$/m)[1] ?? '';
	const lines = frontmatter.split('\n');
	const start = lines.findIndex((line) => /^\s+allowed-files:\s*$/.test(line));
	if (start === -1) throw new Error(`${workflow} has no allowed-files list`);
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
	expect(allowedFiles('issue-worker.md')).toEqual([...ALLOWED_PATHS]);
});

test('the coach may create PRs only on the coach paths (change agent-coach, design 2 and 5)', () => {
	expect(allowedFiles('agent-coach.md')).toEqual([...COACH_PATHS]);
});

test('the PR fixer may push only on the paths the gate allows (change pr-fixer, design 7)', () => {
	expect(allowedFiles('pr-fixer.md')).toEqual([...ALLOWED_PATHS]);
});
