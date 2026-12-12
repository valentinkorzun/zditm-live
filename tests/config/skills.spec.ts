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

/**
 * Why a skill folder may not sit in `.claude/skills/`. Every skill is one of three kinds: ours
 * (`zditm-*`), written by the OpenSpec CLI (`openspec-*` whose SKILL.md says `author: openspec` and
 * `generatedBy`), or a copy of a general skill, which carries a `SOURCE.md` naming the repository,
 * the full commit it was copied from and its license, beside that license's `LICENSE` text.
 * `read` gives a file of the folder, or null when it is missing.
 */
function provenanceProblems(name: string, read: (file: string) => string | null): string[] {
	if (name.startsWith('zditm-')) return [];
	const skill = read('SKILL.md') ?? '';
	const generated = /^\s+author:\s*openspec\s*$/m.test(skill) && /^\s+generatedBy:/m.test(skill);
	if (name.startsWith('openspec-') && generated) return [];
	const source = read('SOURCE.md');
	if (source === null) {
		return [`${name} is not ours (zditm-*), not written by OpenSpec, and has no SOURCE.md`];
	}
	const problems: string[] = [];
	if (!/https:\/\/github\.com\/[\w.-]+\/[\w.-]+/.test(source)) {
		problems.push(`${name}/SOURCE.md names no repository URL`);
	}
	if (!/\b[0-9a-f]{40}\b/.test(source)) problems.push(`${name}/SOURCE.md names no full commit SHA`);
	if (!/^License:\s*\S+/m.test(source)) problems.push(`${name}/SOURCE.md names no license`);
	if (read('LICENSE') === null) problems.push(`${name} has no LICENSE`);
	return problems;
}

/**
 * The lines of a skill that tell the agent to fetch code and run it: a package runner that
 * downloads (`pnpx`, `bunx`, `pnpm dlx`, `yarn dlx`), any `@latest`, a package install, and an
 * `npx` that may download (`-y`/`--yes`, a version, or a tool that is not installed here, which
 * npx in CI fetches without asking). `npx` of an installed tool, such as `npx vitest`, is fine.
 */
function fetchLines(skill: string, installed: (tool: string) => boolean): string[] {
	return skill.split('\n').filter((line) => {
		if (/\b(pnpx|bunx)\b|\b(pnpm|yarn) dlx\b|@latest\b|\bnpm (install|i|add)\b/.test(line)) {
			return true;
		}
		return [...line.matchAll(/\bnpx((?:\s+--?[\w-]+)*)\s+([\w@][^\s`'"]*)/g)].some(
			([, flags, tool]) => /(^|\s)(-y|--yes)\b/.test(flags) || /.@/.test(tool) || !installed(tool)
		);
	});
}

const skillsDir = join(root, '.claude/skills');
const readIn = (name: string) => (file: string) => {
	const path = join(skillsDir, name, file);
	return existsSync(path) ? readFileSync(path, 'utf8') : null;
};
const installedTool = (tool: string) =>
	existsSync(join(root, 'node_modules/.bin', tool)) ||
	existsSync(join(root, 'node_modules', tool, 'package.json'));

describe('provenanceProblems', () => {
	const files =
		(given: Record<string, string>) =>
		(file: string): string | null =>
			given[file] ?? null;
	const source =
		'Repository: https://github.com/owner/repo\nCommit: ' + 'a'.repeat(40) + '\nLicense: MIT\n';

	it('accepts our own skills and skills OpenSpec wrote', () => {
		expect(provenanceProblems('zditm-testing', files({}))).toEqual([]);
		const generated = '---\nmetadata:\n  author: openspec\n  generatedBy: "1.7.0"\n---\n';
		expect(provenanceProblems('openspec-explore', files({ 'SKILL.md': generated }))).toEqual([]);
	});

	it('refuses a skill of unknown origin, even one named openspec-*', () => {
		expect(provenanceProblems('helper', files({ 'SKILL.md': '# Helper' }))).toEqual([
			'helper is not ours (zditm-*), not written by OpenSpec, and has no SOURCE.md'
		]);
		expect(provenanceProblems('openspec-x', files({ 'SKILL.md': '# Not generated' }))).toHaveLength(
			1
		);
	});

	it('accepts a copy with a full SOURCE.md and a LICENSE', () => {
		expect(provenanceProblems('web', files({ 'SOURCE.md': source, LICENSE: 'MIT' }))).toEqual([]);
	});

	it('names each part a copy lacks', () => {
		expect(provenanceProblems('web', files({ 'SOURCE.md': 'Commit: main\n' }))).toEqual([
			'web/SOURCE.md names no repository URL',
			'web/SOURCE.md names no full commit SHA',
			'web/SOURCE.md names no license',
			'web has no LICENSE'
		]);
	});
});

describe('fetchLines', () => {
	const installed = (tool: string) => ['vitest', 'vite', 'playwright'].includes(tool);

	it('flags commands that download code', () => {
		const skill = [
			'npx -y modern-web-guidance@latest search "dialog"',
			'npx --yes some-tool',
			'npx cowsay hello',
			'npx vitest@5 run',
			'pnpx tool',
			'pnpm dlx tool',
			'npm install left-pad',
			'npm i left-pad',
			'use the @latest version'
		];
		expect(fetchLines(skill.join('\n'), installed)).toEqual(skill);
	});

	it('accepts npx of an installed tool and prose that only names npx', () => {
		const skill = [
			'npx vitest run --project client src/routes/page.svelte.spec.ts',
			'npx vite build && npx vitest run --project build',
			'The first browser run needs `npx playwright install chromium`.',
			'Never run a command that downloads code (npx, a package install).'
		].join('\n');
		expect(fetchLines(skill, installed)).toEqual([]);
	});
});

describe('.claude/skills', () => {
	const skills = readdirSync(skillsDir);

	it.each(skills)('%s names only repository paths that exist', (name) => {
		const skill = readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8');
		expect(missingPaths(skill, topLevel, inRepo), `.claude/skills/${name}/SKILL.md`).toEqual([]);
	});

	it.each(skills)('%s is ours, written by OpenSpec, or a copy with its source', (name) => {
		expect(provenanceProblems(name, readIn(name))).toEqual([]);
	});

	it.each(skills)('%s tells the agent to fetch and run no code', (name) => {
		const skill = readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8');
		expect(fetchLines(skill, installedTool), `.claude/skills/${name}/SKILL.md`).toEqual([]);
	});
});
