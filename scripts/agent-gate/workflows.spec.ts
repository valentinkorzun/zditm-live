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
