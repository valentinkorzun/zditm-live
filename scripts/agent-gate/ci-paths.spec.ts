/**
 * The agent path lock in CI Verify (change ci-agent-paths): a step in ci.yml that fails Verify when
 * a pull request of the agents App changes a path outside a list written in ci.yml itself. The gate
 * checks the same list in code (paths.ts); this step holds even when the gate does not run.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ALLOWED_PATHS } from './paths.ts';

const DIR = new URL('../../.github/workflows/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, DIR), 'utf8');
const STEP = 'Agent PRs change allowed paths only';

/** The lines of the step named `name`, up to the next step. */
function stepLines(text: string, name: string): string[] {
	const lines = text.split('\n');
	const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
	if (start < 0) throw new Error(`no step ${name}`);
	const end = lines.findIndex((l, i) => i > start && /^\s+- (name|uses|run):/.test(l));
	return lines.slice(start, end < 0 ? undefined : end);
}

/** The `run: |` script of the step (the block indented under `run: |`). */
function stepScript(name: string): string {
	const lines = stepLines(read('ci.yml'), name);
	const run = lines.findIndex((l) => /^\s+run: \|$/.test(l));
	const indent = (lines[run + 1].match(/^\s*/) ?? [''])[0].length;
	return lines
		.slice(run + 1)
		.map((l) => l.slice(indent))
		.join('\n');
}

/** The allow patterns of the script's `case`, as gate patterns (`src/*` → `src/**`). */
function ciPatterns(): string[] {
	const line = stepScript(STEP)
		.split('\n')
		.find((l) => /\) ok=yes ;;$/.test(l.trim()));
	if (!line) throw new Error('no allow line in the case');
	return line
		.trim()
		.replace(/\) ok=yes ;;$/, '')
		.split('|')
		.map((p) => p.replace(/\/\*$/, '/**'));
}

const git = (cwd: string, ...args: string[]) => {
	const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
};

const write = (root: string, path: string) => {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), `${path}\n`);
};

/**
 * Runs the step's script on a real repo whose HEAD^1 holds `base` and HEAD changes it with
 * `change` (as in the merge commit a pull_request run checks out).
 */
function runStep(change: (root: string) => void, base: string[] = ['README.md']) {
	const root = mkdtempSync(join(tmpdir(), 'ci-paths-'));
	git(root, 'init', '-q', '-b', 'main');
	git(root, 'config', 'user.email', 't@example.com');
	git(root, 'config', 'user.name', 't');
	for (const path of base) write(root, path);
	git(root, 'add', '-A');
	git(root, 'commit', '-q', '-m', 'base');
	change(root);
	git(root, 'add', '-A');
	git(root, 'commit', '-q', '-m', 'pr');
	const r = spawnSync('bash', ['-eo', 'pipefail', '-c', stepScript(STEP)], {
		cwd: root,
		encoding: 'utf8',
		env: { PATH: process.env.PATH ?? '', RUNNER_TEMP: root }
	});
	return { status: r.status, out: r.stdout + r.stderr };
}

const adding =
	(...paths: string[]) =>
	(root: string) =>
		paths.forEach((p) => write(root, p));

describe('CI Verify agent path lock', () => {
	test('the ci.yml list is ALLOWED_PATHS', () => {
		expect(ciPatterns()).toEqual([...ALLOWED_PATHS]);
	});

	test.each(['issue-worker.lock.yml', 'pr-fixer.lock.yml'])(
		'the allowed_files of %s are ALLOWED_PATHS',
		(lock) => {
			const m = read(lock).match(/allowed_files\\":\[([^\]]*)\]/);
			expect(m).not.toBeNull();
			expect(JSON.parse(`[${m![1].replaceAll('\\"', '"')}]`)).toEqual([...ALLOWED_PATHS]);
		}
	);

	test('the step runs only on pull requests of the agents App', () => {
		const ifLine = stepLines(read('ci.yml'), STEP).find((l) => /^\s+if:/.test(l));
		expect(ifLine?.trim()).toBe(
			"if: github.event_name == 'pull_request' && github.event.pull_request.user.login == 'zditm-live-agents[bot]'"
		);
	});

	test('the step comes before any other step that runs repo code, and checkout fetches the base', () => {
		const ci = read('ci.yml');
		expect(ci.indexOf(`- name: ${STEP}`)).toBeGreaterThan(ci.indexOf('actions/checkout@'));
		expect(ci.indexOf(`- name: ${STEP}`)).toBeLessThan(ci.indexOf('setup-cli@'));
		expect(ci).toMatch(
			/actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}fetch-depth: 2\n/
		);
	});

	test('the step reads no PR text in the shell', () => {
		expect(stepScript(STEP)).not.toContain('${{');
	});

	test.each([
		'.claude/skills/x/SKILL.md',
		'.github/workflows/x.yml',
		'scripts/x.ts',
		'AGENTS.md',
		'package.json',
		'new-root-file.txt',
		'openspec/specs/x/spec.md',
		'project.inlang/other.json'
	])('fails on %s and names it', (path) => {
		const r = runStep(adding('src/ok.ts', path));
		expect(r.status).toBe(1);
		expect(r.out).toContain(`::error::Agent PRs may not change: ${path}`);
		expect(r.out).not.toContain('src/ok.ts');
	});

	test('fails on a rename from .github into src, naming the old path', () => {
		const r = runStep(
			(root) => git(root, 'mv', '.github/x.yml', 'src/x.yml'),
			['src/keep.ts', '.github/x.yml']
		);
		expect(r.status).toBe(1);
		expect(r.out).toContain('.github/x.yml');
	});

	test('fails on a deleted forbidden file', () => {
		const r = runStep((root) => git(root, 'rm', '-q', 'AGENTS.md'), ['README.md', 'AGENTS.md']);
		expect(r.status).toBe(1);
	});

	test('a file name with a newline cannot start a second workflow command', () => {
		const r = runStep(adding('x\n::warning::y'));
		expect(r.status).toBe(1);
		expect(r.out.split('\n').filter((l) => l.startsWith('::'))).toHaveLength(1);
	});

	test('passes on allowed paths, deep ones and renames inside them', () => {
		const r = runStep(
			(root) => {
				adding(
					'src/lib/a/b.ts',
					'messages/pl.json',
					'tests/e2e/x.spec.ts',
					'project.inlang/settings.json'
				)(root);
				write(root, 'README.md');
				git(root, 'mv', 'src/old.ts', 'src/new.ts');
			},
			['README.md', 'src/old.ts']
		);
		expect(r).toEqual({ status: 0, out: '' });
	});
});
