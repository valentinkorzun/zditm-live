import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// On ubuntu-latest runners Chromium's system libraries are already installed. Passing `--with-deps`
// runs apt on every job, adding 1.5 to 4 minutes (CI runs 48775818279, 48810695730, 48857259823;
// issue-worker run 48790190025). PR #30 removed the flag; this check keeps it out of workflows.

const WORKFLOWS_DIR = new URL('../../.github/workflows/', import.meta.url);

/** Lines of a workflow snippet that run `playwright install` with `--with-deps`. */
function withDepsLines(source: string): string[] {
	const joined = source.replace(/\s*\\\r?\n\s*/g, ' ');
	return joined
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line !== '' && !line.startsWith('#'))
		.map((line) => line.replace(/\s+#.*$/, '').trim())
		.filter((line) => /\bplaywright\s+install\b/.test(line) && /(?:^|\s)--with-deps\b/.test(line));
}

/** Workflow source files under `.github/workflows/` (`.yml`/`.yaml` except `.lock.yml`, plus `.md`). */
function workflowSources(): string[] {
	const top = readdirSync(WORKFLOWS_DIR)
		.filter((f) => !f.endsWith('.lock.yml') && /\.(ya?ml|md)$/.test(f))
		.sort();
	const shared = readdirSync(new URL('shared/', WORKFLOWS_DIR))
		.filter((f) => f.endsWith('.md'))
		.sort()
		.map((f) => `shared/${f}`);
	return [...top, ...shared];
}

/** For gh-aw `.md` workflows, only the YAML frontmatter defines runner steps. */
function stepSource(file: string): string {
	const text = readFileSync(new URL(file, WORKFLOWS_DIR), 'utf8');
	return file.endsWith('.md') ? (text.split(/^---$/m)[1] ?? '') : text;
}

describe('withDepsLines', () => {
	it('flags playwright install with --with-deps in either flag order', () => {
		const snippet = [
			'      - run: npx playwright install --with-deps chromium',
			'        run: npx playwright install chromium --with-deps'
		].join('\n');

		expect(withDepsLines(snippet)).toEqual([
			'- run: npx playwright install --with-deps chromium',
			'run: npx playwright install chromium --with-deps'
		]);
	});

	it('flags --with-deps across a shell line continuation', () => {
		const snippet = [
			'      - run: |',
			'          npx playwright install \\',
			'            --with-deps chromium'
		].join('\n');

		expect(withDepsLines(snippet)).toEqual(['npx playwright install --with-deps chromium']);
	});

	it('allows plain playwright install and comments that mention --with-deps', () => {
		const snippet = [
			'      # No --with-deps: runner already has Chromium libraries',
			'      - run: npx playwright install chromium # avoid --with-deps'
		].join('\n');

		expect(withDepsLines(snippet)).toEqual([]);
	});
});

describe('.github/workflows (playwright install)', () => {
	const files = workflowSources();

	it('checks ci.yml and issue-worker.md', () => {
		expect(files).toContain('ci.yml');
		expect(files).toContain('issue-worker.md');
	});

	it.each(files)('%s does not pass --with-deps to playwright install', (file) => {
		expect(withDepsLines(stepSource(file)), `.github/workflows/${file}`).toEqual([]);
	});
});
