import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Spec agent-coach, "Project skills are owner-only and point to real files": a skill is the
// agents' map of this repository, so a path it names that no longer exists teaches a wrong fact.

const root = new URL('../../', import.meta.url).pathname;

/**
 * The repository paths a skill names in backticks that do not exist. A word inside a backticked span
 * counts as a path when its first segment is a tracked top-level entry (`src`, `tests`,
 * `vite.config.ts`, …); words with a placeholder or a glob (`<`, `*`, `{`) are not checked.
 */
function missingPaths(
	skill: string,
	topLevel: ReadonlySet<string>,
	exists: (path: string) => boolean
): string[] {
	const words = [...skill.matchAll(/`([^`\n]+)`/g)].flatMap((m) => m[1].split(/\s+/));
	const paths = words
		.map((word) => word.replace(/[),.:;]+$/, ''))
		.filter((word) => !/[<>*{}]/.test(word))
		.filter((word) => topLevel.has(word.split('/')[0]));
	return [...new Set(paths)].filter((path) => !exists(path));
}

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' });
const topLevel = new Set(
	tracked
		.split('\n')
		.map((file) => file.split('/')[0])
		.filter(Boolean)
);
const inRepo = (path: string) => existsSync(join(root, path));

describe('missingPaths', () => {
	const top = new Set(['src', 'tests', 'vite.config.ts']);
	const real = new Set(['src/lib/a.ts', 'tests/build/', 'vite.config.ts']);
	const exists = (path: string) => real.has(path);

	it('names a backticked path under a top-level entry that does not exist', () => {
		expect(missingPaths('See `src/lib/missing.ts`.', top, exists)).toEqual(['src/lib/missing.ts']);
	});

	it('checks each word of a command and drops trailing punctuation', () => {
		expect(
			missingPaths(
				'Run `npx vitest run src/lib/a.ts src/lib/gone.ts`, then `tests/build/`.',
				top,
				exists
			)
		).toEqual(['src/lib/gone.ts']);
	});

	it('accepts existing paths and a top-level file', () => {
		expect(missingPaths('`src/lib/a.ts` and `vite.config.ts`', top, exists)).toEqual([]);
	});

	it('skips words that are not repository paths, placeholders and globs', () => {
		expect(
			missingPaths('`npm test` `--project client` `src/**/*.spec.ts` `src/<name>.ts`', top, exists)
		).toEqual([]);
	});
});

describe('.claude/skills', () => {
	const skills = readdirSync(join(root, '.claude/skills'));

	it.each(skills)('%s names only repository paths that exist', (name) => {
		const skill = readFileSync(join(root, '.claude/skills', name, 'SKILL.md'), 'utf8');
		expect(missingPaths(skill, topLevel, inRepo), `.claude/skills/${name}/SKILL.md`).toEqual([]);
	});
});
