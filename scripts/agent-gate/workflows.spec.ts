import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

/**
 * Guards over the agent workflows' frontmatter (design decision 13: write targets are set by
 * code). Every gh-aw `.md` under `.github/workflows/` (shared imports included) is read.
 */
const DIR = new URL('../../.github/workflows/', import.meta.url);

function workflowFiles(): string[] {
	const top = readdirSync(DIR).filter((f) => f.endsWith('.md'));
	const shared = readdirSync(new URL('shared/', DIR))
		.filter((f) => f.endsWith('.md'))
		.map((f) => `shared/${f}`);
	return [...top, ...shared];
}

type SafeOutput = { name: string; target: string | null };

/** The safe-outputs a workflow declares, each with its `target` value (null when unset). */
function safeOutputs(file: string): SafeOutput[] {
	const source = readFileSync(new URL(file, DIR), 'utf8');
	const lines = (source.split(/^---$/m)[1] ?? '').split('\n');
	const start = lines.findIndex((line) => /^safe-outputs:\s*$/.test(line));
	if (start === -1) return [];
	const outputs: SafeOutput[] = [];
	for (const line of lines.slice(start + 1)) {
		if (/^\s*(#.*)?$/.test(line)) continue;
		if (/^\S/.test(line)) break; // the next top-level key ends the block
		const key = line.match(/^ {2}([a-z][a-z0-9-]*):/);
		if (key) {
			outputs.push({ name: key[1], target: null });
			continue;
		}
		const target = line.match(/^ {4}target:\s*(.+?)\s*(#.*)?$/);
		if (target && outputs.length > 0) {
			outputs[outputs.length - 1].target = target[1].replace(/^(['"])(.*)\1$/, '$2');
		}
	}
	return outputs;
}

/** The lines of one custom job under the frontmatter's top-level `jobs:`, or [] when absent. */
function jobLines(file: string, job: string): string[] {
	const source = readFileSync(new URL(file, DIR), 'utf8');
	const lines = (source.split(/^---$/m)[1] ?? '').split('\n');
	const jobs = lines.findIndex((line) => /^jobs:\s*$/.test(line));
	if (jobs === -1) return [];
	const block: string[] = [];
	let inside = false;
	for (const line of lines.slice(jobs + 1)) {
		if (/^\S/.test(line)) break; // the next top-level key ends `jobs:`
		const key = line.match(/^ {2}([a-z][a-z0-9_-]*):/);
		if (key) inside = key[1] === job;
		else if (inside) block.push(line);
	}
	return block;
}

/** `key: value` of a job's own fields (4-space keys), comments and quotes stripped. */
function jobField(block: string[], key: string): string | null {
	for (const line of block) {
		const m = line.match(new RegExp(`^ {4}${key}:\\s*(.*?)\\s*(#.*)?$`));
		if (m) return m[1].replace(/^(['"])(.*)\1$/, '$2');
	}
	return null;
}

/** The job's `permissions:` entries as `scope: level`. */
function jobPermissions(block: string[]): string[] {
	const start = block.findIndex((line) => /^ {4}permissions:\s*$/.test(line));
	if (start === -1) return [];
	const entries: string[] = [];
	for (const line of block.slice(start + 1)) {
		if (/^\s*(#.*)?$/.test(line)) continue;
		const m = line.match(/^ {6}([a-z-]+):\s*([a-z]+)/);
		if (!m) break;
		entries.push(`${m[1]}: ${m[2]}`);
	}
	return entries;
}

describe('the PR reviewer wakes the gate itself (design decision 15)', () => {
	const wake = () => jobLines('pr-reviewer.md', 'wake_gate');

	test('pr-reviewer.md declares a wake_gate job that dispatches the Agent PR gate', () => {
		expect(wake().length).toBeGreaterThan(0);
		expect(wake().some((line) => /gh workflow run agent-pr-gate\.yml/.test(line))).toBe(true);
	});

	test('it runs after the verdict is published, on any outcome', () => {
		expect(jobField(wake(), 'needs')).toMatch(/\bsafe_outputs\b/);
		expect(jobField(wake(), 'if')).toBe('always()');
		// without this gh-aw adds a guard that skips the job unless detection succeeded
		expect(jobField(wake(), 'detection-gate')).toBe('status-only');
	});

	test('its only token permission is actions: write', () => {
		expect(jobPermissions(wake())).toEqual(['actions: write']);
	});
});

describe('agent workflows: write targets are set by code', () => {
	test("the reader finds the reviewer's review, pinned to the dispatched PR", () => {
		expect(safeOutputs('pr-reviewer.md')).toContainEqual({
			name: 'submit-pull-request-review',
			target: '${{ github.event.inputs.pr }}'
		});
	});

	test('only pr-reviewer.md can submit a PR review, the verdict the gate reads', () => {
		const reviewers = workflowFiles().filter((file) =>
			safeOutputs(file).some((o) => o.name === 'submit-pull-request-review')
		);
		expect(reviewers).toEqual(['pr-reviewer.md']);
	});

	test('no agent workflow lets the model choose its write target (target: "*")', () => {
		const anyTarget = workflowFiles().flatMap((file) =>
			safeOutputs(file)
				.filter((o) => o.target === '*')
				.map((o) => `${file}: ${o.name}`)
		);
		expect(anyTarget).toEqual([]);
	});
});
