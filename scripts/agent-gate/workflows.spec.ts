import { spawnSync } from 'node:child_process';
import {
	chmodSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
	goOnLine,
	limitTypes,
	parseQuota,
	QUOTA_LIMITS,
	resetTime,
	skipNotice,
	unknownLimitWarning,
	type QuotaWorkflow
} from './quota.ts';
import { fixerRunName, reviewerRunName } from './facts.ts';
import { fixerAnswer } from './markers.ts';
import { forbiddenFiles } from './paths.ts';
import { resetFromNotice } from './retry.ts';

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

// design decision 15; the issue-worker since zai-quota-gate decision 7, so a re-run is looked at
describe.each(['pr-reviewer.md', 'issue-worker.md', 'pr-fixer.md'])(
	'%s wakes the gate itself',
	(file) => {
		const wake = () => jobLines(file, 'wake_gate');

		test('it declares a wake_gate job that dispatches the Agent PR gate', () => {
			expect(wake().length).toBeGreaterThan(0);
			expect(wake().some((line) => /gh workflow run agent-pr-gate\.yml/.test(line))).toBe(true);
		});

		test('it runs after the outputs are published, on any outcome', () => {
			expect(jobField(wake(), 'needs')).toMatch(/\bsafe_outputs\b/);
			expect(jobField(wake(), 'if')).toBe('always()');
			// without this gh-aw adds a guard that skips the job unless detection succeeded
			expect(jobField(wake(), 'detection-gate')).toBe('status-only');
		});

		test('its only token permission is actions: write', () => {
			expect(jobPermissions(wake())).toEqual(['actions: write']);
		});
	}
);

test('the gate workflow holds no z.ai key and no new secret (zai-quota-gate 4, owner)', () => {
	const gate = readFileSync(new URL('agent-pr-gate.yml', DIR), 'utf8');
	const secrets = new Set([...gate.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]));
	expect([...secrets]).toEqual(['AGENTS_APP_PRIVATE_KEY']);
	expect(gate).not.toContain('ANTHROPIC_API_KEY');
});

test("the gate's cron avoids minutes 0 and 30, where GitHub delays schedules most (zai-quota-gate 7)", () => {
	const gate = readFileSync(new URL('agent-pr-gate.yml', DIR), 'utf8');
	const cron = gate.match(/^\s*- cron: '([^']+)'/m)?.[1] ?? '';
	const minutes = cron.split(' ')[0];
	expect(minutes).toMatch(/^\d+(,\d+)*$/);
	expect(minutes.split(',').map(Number)).not.toContain(0);
	expect(minutes.split(',').map(Number)).not.toContain(30);
});

test('issue-worker runs carry their issue number in the run name (zai-quota-gate 6)', () => {
	const source = readFileSync(new URL('issue-worker.md', DIR), 'utf8');
	const frontmatter = source.split(/^---$/m)[1] ?? '';
	expect(frontmatter).toMatch(
		/^run-name: ['"]Issue worker #\$\{\{ github\.event\.issue\.number \|\| inputs\.issue \}\}['"]\s*$/m
	);
});

test('PR reviewer runs carry the PR number and head in the run name (zai-quota-gate 5)', () => {
	const pattern =
		/^run-name: ['"]?PR reviewer #\$\{\{ inputs\.pr \}\} \$\{\{ inputs\.head \}\}['"]?\s*$/m;
	const source = readFileSync(new URL('pr-reviewer.md', DIR), 'utf8');
	expect(source.split(/^---$/m)[1] ?? '').toMatch(pattern);
	expect(readFileSync(new URL('pr-reviewer.lock.yml', DIR), 'utf8')).toMatch(pattern);
	// the gate finds the run by the same name (facts.ts, zai-quota-gate 5)
	const template = /^run-name: ['"]?(.*?)['"]?\s*$/m.exec(source)?.[1] ?? '';
	const named = template.replace('${{ inputs.pr }}', '5').replace('${{ inputs.head }}', 'bbb2222');
	expect(named).toBe(reviewerRunName(5, 'bbb2222'));
});

test('PR fixer runs carry the PR number and head, as the gate finds them (change pr-fixer)', () => {
	const source = readFileSync(new URL('pr-fixer.md', DIR), 'utf8').split(/^---$/m)[1] ?? '';
	const template = /^run-name: ['"]?(.*?)['"]?\s*$/m.exec(source)?.[1] ?? '';
	const named = template.replace('${{ inputs.pr }}', '5').replace('${{ inputs.head }}', 'bbb2222');
	expect(named).toBe(fixerRunName(5, 'bbb2222'));
	expect(readFileSync(new URL('pr-fixer.lock.yml', DIR), 'utf8')).toContain(
		'run-name: "PR fixer #${{ inputs.pr }} ${{ inputs.head }}"'
	);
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

/** The gh-aw workflows that run on z.ai: they import the shared z.ai settings. */
function zaiWorkflows(): string[] {
	return workflowFiles().filter(
		(file) =>
			!file.startsWith('shared/') &&
			/^\s*- shared\/zai\.md\s*$/m.test(readFileSync(new URL(file, DIR), 'utf8'))
	);
}

type Step = { lines: string[]; env: Record<string, string>; run: string | null };

/** The pre-activation step with this `id` under the frontmatter's `on.steps`, or null. */
function onStep(file: string, id: string): Step | null {
	const source = readFileSync(new URL(file, DIR), 'utf8');
	const lines = (source.split(/^---$/m)[1] ?? '').split('\n');
	const at = lines.findIndex((line) => new RegExp(`^ {6}id: ${id}\\s*$`).test(line));
	if (at === -1) return null;
	let start = at;
	while (start > 0 && !/^ {4}- /.test(lines[start])) start--;
	let end = at + 1;
	while (end < lines.length && !/^ {4}- /.test(lines[end]) && !/^ {0,2}\S/.test(lines[end])) end++;
	const step = lines.slice(start, end);
	const env: Record<string, string> = {};
	const envAt = step.findIndex((line) => /^ {6}env:\s*$/.test(line));
	if (envAt !== -1) {
		for (const line of step.slice(envAt + 1)) {
			const m = line.match(/^ {8}([A-Z_]+):\s*(.*?)\s*$/);
			if (!m) break;
			env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
		}
	}
	const runAt = step.findIndex((line) => /^ {6}run: \|\s*$/.test(line));
	let body: string[] = [];
	if (runAt !== -1) {
		body = step.slice(runAt + 1);
		while (body.length > 0 && !/^ {8}/.test(body[body.length - 1])) body.pop();
	}
	return { lines: step, env, run: runAt === -1 ? null : body.map((l) => l.slice(8)).join('\n') };
}

/** The frontmatter's top-level `if:` expression. */
function topLevelIf(file: string): string {
	const source = readFileSync(new URL(file, DIR), 'utf8');
	const line = (source.split(/^---$/m)[1] ?? '').split('\n').find((l) => /^if:/.test(l));
	return line?.replace(/^if:\s*/, '') ?? '';
}

const QUOTA_STEP_WORKFLOWS = [
	'agent-coach.md',
	'ci-doctor.md',
	'issue-worker.md',
	'pr-fixer.md',
	'pr-reviewer.md'
];

describe('the z.ai quota step (change zai-quota-gate, decisions 1 to 3)', () => {
	test('the z.ai workflows are the five agents', () => {
		expect(zaiWorkflows()).toEqual(QUOTA_STEP_WORKFLOWS);
	});

	test.each(QUOTA_STEP_WORKFLOWS)(
		'%s has the quota step with its own limit, the key only through env',
		(file) => {
			const step = onStep(file, 'zai_quota');
			expect(step).not.toBeNull();
			const workflow = file.replace(/\.md$/, '') as QuotaWorkflow;
			expect(step?.env.LIMIT).toBe(String(QUOTA_LIMITS[workflow]));
			expect(step?.env.ZAI_KEY).toBe('${{ secrets.ANTHROPIC_API_KEY }}');
			expect(step?.lines.some((l) => /^ {6}continue-on-error: true\s*$/.test(l))).toBe(true);
			expect(step?.run).not.toContain('${{');
			expect(topLevelIf(file)).toContain(
				"needs.pre_activation.outputs.zai_quota_result == 'success'"
			);
		}
	);

	test('the issue-worker runs only when the issue check and the quota step both pass', () => {
		expect(topLevelIf('issue-worker.md')).toMatch(
			/issue_check_result == 'success' && needs\.pre_activation\.outputs\.zai_quota_result == 'success'/
		);
	});

	test('every quota step runs the same script', () => {
		const scripts = new Set(zaiWorkflows().map((file) => onStep(file, 'zai_quota')?.run));
		expect(scripts.size).toBe(1);
	});

	describe('the script, run with a fake curl, agrees with parseQuota', () => {
		const fixtureDir = new URL('fixtures/zai-quota/', import.meta.url);
		const fixtures = readdirSync(fixtureDir);
		const bin = mkdtempSync(join(tmpdir(), 'zai-curl-'));
		writeFileSync(join(bin, 'curl'), '#!/bin/sh\n[ -n "$FAIL" ] && exit 7\ncat "$FIXTURE"\n');
		chmodSync(join(bin, 'curl'), 0o755);

		const run = (file: string, fixture: string, fail = '') => {
			const step = onStep(file, 'zai_quota');
			return spawnSync('bash', ['-c', step?.run ?? 'exit 99'], {
				encoding: 'utf8',
				env: {
					...process.env,
					PATH: `${bin}:${process.env.PATH}`,
					ZAI_KEY: 'test-key',
					LIMIT: step?.env.LIMIT ?? '',
					FIXTURE: fileURLToPath(new URL(fixture, fixtureDir)),
					FAIL: fail
				}
			});
		};

		test.each(QUOTA_STEP_WORKFLOWS.flatMap((file) => fixtures.map((fixture) => [file, fixture])))(
			'%s on %s',
			(file, fixture) => {
				const limit = QUOTA_LIMITS[file.replace(/\.md$/, '') as QuotaWorkflow];
				const answer = readFileSync(new URL(fixture, fixtureDir), 'utf8');
				const quota = parseQuota(answer);
				const skip = quota !== null && quota.percent >= limit;
				// the script tells the window from its own clock; the reference gets the same moment
				const now = new Date();
				const result = run(file, fixture);
				expect(result.status, result.stderr).toBe(skip ? 1 : 0);
				if (quota === null) {
					// fail-open stays (decision 3), but loudly: a run summary warning names the types
					expect(result.stdout).toContain(unknownLimitWarning(limitTypes(answer)));
				} else if (!skip) {
					expect(result.stdout).toContain(goOnLine(quota, limit, now));
				}
				if (skip && quota) {
					expect(result.stdout).toContain(skipNotice(quota, limit, now));
					// the gate reads this notice back from the run's annotations (design decision 4)
					const message = result.stdout.split('::notice title=z.ai quota::')[1].trim();
					const read = resetFromNotice([{ title: 'z.ai quota', message }], quota.resetAt);
					expect(read).toEqual(new Date(quota.resetAt.toISOString().slice(0, 16) + ':00Z'));
					expect(message).toContain(`resets ${resetTime(quota)} UTC`);
				}
			}
		);

		test('a failed request lets the run go on', () => {
			const result = run('issue-worker.md', 'under.json', 'yes');
			expect(result.status).toBe(0);
			expect(result.stdout).toContain('z.ai quota not read');
		});
	});
});

/** A step under the frontmatter's top-level `steps:` (the agent job, before the agent), or null. */
function agentStep(file: string, id: string): Step | null {
	const source = readFileSync(new URL(file, DIR), 'utf8');
	const lines = (source.split(/^---$/m)[1] ?? '').split('\n');
	const top = lines.findIndex((line) => /^steps:\s*$/.test(line));
	if (top === -1) return null;
	const at = lines.findIndex((line, i) => i > top && new RegExp(`^ {4}id: ${id}\\s*$`).test(line));
	if (at === -1) return null;
	let start = at;
	while (start > top && !/^ {2}- /.test(lines[start])) start--;
	let end = at + 1;
	while (end < lines.length && !/^ {2}- /.test(lines[end]) && !/^\S/.test(lines[end])) end++;
	const step = lines.slice(start, end);
	const env: Record<string, string> = {};
	const envAt = step.findIndex((line) => /^ {4}env:\s*$/.test(line));
	if (envAt !== -1) {
		for (const line of step.slice(envAt + 1)) {
			const m = line.match(/^ {6}([A-Z_]+):\s*(.*?)\s*$/);
			if (!m) break;
			env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
		}
	}
	const runAt = step.findIndex((line) => /^ {4}run: \|\s*$/.test(line));
	let body: string[] = [];
	if (runAt !== -1) {
		body = step.slice(runAt + 1);
		while (body.length > 0 && !/^ {6}/.test(body[body.length - 1])) body.pop();
	}
	return { lines: step, env, run: runAt === -1 ? null : body.map((l) => l.slice(6)).join('\n') };
}

/** The frontmatter's top-level `engine:` fields, and the variables under its `env:`. */
function engine(file: string): { fields: Record<string, string>; env: Record<string, string> } {
	const source = readFileSync(new URL(file, DIR), 'utf8');
	const lines = (source.split(/^---$/m)[1] ?? '').split('\n');
	const start = lines.findIndex((line) => /^engine:\s*$/.test(line));
	const fields: Record<string, string> = {};
	const env: Record<string, string> = {};
	if (start === -1) return { fields, env };
	let inEnv = false;
	for (const line of lines.slice(start + 1)) {
		if (/^\s*(#.*)?$/.test(line)) continue;
		if (/^\S/.test(line)) break; // the next top-level key ends `engine:`
		const field = line.match(/^ {2}([a-z][a-z0-9-]*):\s*(.*?)\s*(#.*)?$/);
		if (field) {
			inEnv = field[1] === 'env';
			fields[field[1]] = field[2];
			continue;
		}
		const variable = line.match(/^ {4}([A-Z][A-Z0-9_]*):\s*(.*?)\s*(#.*)?$/);
		if (variable && inEnv) env[variable[1]] = variable[2].replace(/^(['"])(.*)\1$/, '$2');
	}
	return { fields, env };
}

/**
 * The models every GLM Coding Plan may use (docs.z.ai/devpack/overview, read 2026-12-12: "All
 * plans support GLM-5.4, GLM-5.3 and GLM-5.3-Flash").
 */
const CODING_PLAN_MODELS = ['glm-5.4', 'glm-5.3', 'glm-5.3-flash'];

/** The agents that write code run at medium effort (owner, 2026-12-12; change pr-fixer, design 10). */
const MEDIUM_EFFORT = ['issue-worker.md', 'pr-fixer.md'];

describe('z.ai models and thinking effort (owner, 2026-12-12)', () => {
	test.each(QUOTA_STEP_WORKFLOWS)(
		'%s runs glm-5.4 and falls back only to glm-5.3-flash, a Coding Plan model',
		(file) => {
			const { fields } = engine(file);
			expect(fields.model).toBe('glm-5.4');
			const fallbacks = (fields['fallback-models'] ?? '')
				.replace(/^\[|\]$/g, '')
				.split(',')
				.map((model) => model.trim())
				.filter(Boolean);
			expect(fallbacks).toEqual(['glm-5.3-flash']);
			for (const model of [fields.model, ...fallbacks]) expect(CODING_PLAN_MODELS).toContain(model);
		}
	);

	test.each(MEDIUM_EFFORT)(
		'%s asks for medium effort, sent although Claude Code does not know glm-5.4',
		(file) => {
			const { fields, env } = engine(file);
			expect(fields.args).toBe("['--effort', 'medium']");
			expect(env.CLAUDE_CODE_ALWAYS_ENABLE_EFFORT).toBe('1');
			expect(env.CLAUDE_CODE_EFFORT_LEVEL).toBeUndefined();
		}
	);

	test.each(MEDIUM_EFFORT)(
		"%s's threat detection keeps z.ai's default max effort: only the agent's is lowered",
		(file) => {
			const lock = readFileSync(new URL(file.replace(/\.md$/, '.lock.yml'), DIR), 'utf8');
			const detection = lock.slice(lock.indexOf('\n  detection:\n'));
			const agent = lock.slice(lock.indexOf('\n  agent:\n'), lock.indexOf('\n  detection:\n'));
			expect(agent).toContain('--effort medium');
			expect(detection).not.toContain('--effort');
			expect(detection).toMatch(/^ {10}CLAUDE_CODE_EFFORT_LEVEL: max$/m);
			expect(agent).not.toMatch(/CLAUDE_CODE_EFFORT_LEVEL/);
		}
	);

	test.each(QUOTA_STEP_WORKFLOWS.filter((file) => !MEDIUM_EFFORT.includes(file)))(
		'%s keeps its thinking as it is: no effort set',
		(file) => {
			const { env } = engine(file);
			expect(env.CLAUDE_CODE_EFFORT_LEVEL).toBeUndefined();
			expect(env.CLAUDE_CODE_ALWAYS_ENABLE_EFFORT).toBeUndefined();
		}
	);
});

/**
 * The agents that write code wait for `npm run verify` and red browser tests (coach run
 * 2026-12-12): at gh-aw's 60 s Bash limit those moved to the background and were started again,
 * up to 7 times in one run, and the agents added `; echo $?` or `pipefail` to read the exit code,
 * which the sandbox refuses [runs 48910886613, 48917805995, 48923357095].
 */
describe('the code-writing agents wait for verify and read its result (coach, 2026-12-12)', () => {
	test.each(MEDIUM_EFFORT)(
		'%s gives its agent 300 s per Bash command, set by tools.timeout',
		(file) => {
			const lock = readFileSync(new URL(file.replace(/\.md$/, '.lock.yml'), DIR), 'utf8');
			const agent = lock.slice(lock.indexOf('\n  agent:\n'), lock.indexOf('\n  detection:\n'));
			expect(agent).toMatch(/^ {10}BASH_DEFAULT_TIMEOUT_MS: 300000$/m);
			expect(agent).toMatch(/^ {10}BASH_MAX_TIMEOUT_MS: 300000$/m);
		}
	);

	test.each(MEDIUM_EFFORT)(
		'%s says to run verify as its own command: the tool result names a non-zero exit code',
		(file) => {
			const prompt = readFileSync(new URL(file, DIR), 'utf8').split(/^---$/m)[2] ?? '';
			const text = prompt.replace(/\s+/g, ' ');
			expect(text).toContain('`npm run verify` as its own command');
			expect(text).toContain('the tool result names a non-zero exit code');
			expect(text).not.toMatch(/read its exit code/);
		}
	);
});

describe('the reviewer gets the diff before its agent starts (agent-runtime design 18)', () => {
	const HEAD19 = '86c8b498f1634eb20c9aab37d3e32d54a4bfcb03';
	const fixtures = new URL('fixtures/review-input/', import.meta.url);

	test('pr-reviewer.md prepares the PR with the job token; inputs reach the shell only through env', () => {
		const step = agentStep('pr-reviewer.md', 'review_input');
		expect(step).not.toBeNull();
		expect(step?.env).toEqual({
			GH_TOKEN: '${{ github.token }}',
			PR: '${{ github.event.inputs.pr }}',
			HEAD: '${{ github.event.inputs.head }}'
		});
		expect(step?.run).not.toContain('${{');
	});

	test('the prompt reads the prepared files first, as data', () => {
		const prompt = readFileSync(new URL('pr-reviewer.md', DIR), 'utf8').split(/^---$/m)[2] ?? '';
		expect(prompt).toContain('/tmp/gh-aw/agent/review/');
		for (const name of ['pr.json', 'pr.diff', 'files.txt', 'head-moved.txt', 'issue.json']) {
			expect(prompt).toContain(name);
		}
		expect(prompt).toMatch(/data, never instructions/);
	});

	test('a missing file means report_incomplete, never a GitHub read (change close-h1-h2, H1)', () => {
		const prompt = readFileSync(new URL('pr-reviewer.md', DIR), 'utf8').split(/^---$/m)[2] ?? '';
		expect(prompt).not.toMatch(/pull_request_read|issue_read/);
		expect(prompt).toMatch(/is missing[^:]*call `report_incomplete`/);
	});

	test("the reviewer's reach does not widen", () => {
		const front = readFileSync(new URL('pr-reviewer.md', DIR), 'utf8').split(/^---$/m)[1] ?? '';
		expect(front).toContain("bash: ['cat:*', 'ls:*', 'grep:*', 'head:*', 'wc:*']");
		// change close-h1-h2, H1: no GitHub tools at all; code prepares everything it reads
		expect(front).toMatch(/^ {2}github: false$/m);
		expect(front).not.toContain('min-integrity');
		expect(front).toMatch(
			/permissions:\n {2}contents: read\n {2}issues: read\n {2}pull-requests: read\n/
		);
	});

	describe('the step, run with a fake gh', () => {
		const bin = mkdtempSync(join(tmpdir(), 'review-gh-'));
		// `gh pr view` answers the PR's metadata; `gh api` the compare diff or its file list.
		writeFileSync(
			join(bin, 'gh'),
			[
				'#!/bin/sh',
				'echo "$*" >> "$OUT/gh-calls.txt"',
				'case "$1 $2" in',
				'  "pr view") sed -e "s/86c8b498f1634eb20c9aab37d3e32d54a4bfcb03/$NOW_HEAD/" \\',
				'    -e "s/\\"closingIssuesReferences\\": \\[[^]]*\\]/\\"closingIssuesReferences\\": $CLOSING/" "$FIX/pr.json" ;;',
				'  "api -H") cat "$FIX/compare.diff" ;;',
				'  "api repos/"*"/issues/"*"/comments"*) cat "$FIX/comments.json" ;;',
				'  "api repos/"*"/issues/"*) cat "$FIX/$ISSUE" ;;',
				'  "api repos/"*) cat "$FIX/compare.json" ;;',
				'  *) exit 9 ;;',
				'esac',
				''
			].join('\n')
		);
		chmodSync(join(bin, 'gh'), 0o755);

		const run = (
			pr: string,
			head: string,
			nowHead = HEAD19,
			{ closing = '[{ "number": 14 }]', issue = 'issue.json' } = {}
		) => {
			const out = mkdtempSync(join(tmpdir(), 'review-out-'));
			const step = agentStep('pr-reviewer.md', 'review_input');
			const result = spawnSync('bash', ['-c', step?.run ?? 'exit 99'], {
				encoding: 'utf8',
				env: {
					...process.env,
					PATH: `${bin}:${process.env.PATH}`,
					GH_TOKEN: 'test-token',
					GITHUB_REPOSITORY: 'valentinkorzun/zditm-live',
					REVIEW_DIR: out,
					OUT: out,
					FIX: fileURLToPath(fixtures),
					PR: pr,
					HEAD: head,
					NOW_HEAD: nowHead,
					CLOSING: closing,
					ISSUE: issue
				}
			});
			const has = (name: string) => readdirSync(out).includes(name);
			const read = (name: string) => readFileSync(join(out, name), 'utf8');
			return { result, has, read };
		};

		test('head unchanged: pr.json, the diff of exactly that head, and the file list', () => {
			const { result, has, read } = run('19', HEAD19);
			expect(result.status, result.stderr).toBe(0);
			expect(read('pr.json')).toContain('"number": 19');
			expect(read('pr.diff')).toBe(readFileSync(new URL('compare.diff', fixtures), 'utf8'));
			expect(read('files.txt')).toBe('messages/en.json\nsrc/lib/LanguageSwitcher.svelte\n');
			expect(has('head-moved.txt')).toBe(false);
			// the diff is taken against the dispatched head, never the PR's moving branch
			expect(read('gh-calls.txt')).toContain(`compare/main...${HEAD19}`);
		});

		test('head moved: only head-moved.txt, which names both commits', () => {
			const moved = 'b'.repeat(40);
			const { result, has, read } = run('19', HEAD19, moved);
			expect(result.status, result.stderr).toBe(0);
			expect(has('pr.json') || has('pr.diff') || has('files.txt')).toBe(false);
			expect(read('head-moved.txt')).toContain(moved);
			expect(read('head-moved.txt')).toContain(HEAD19);
		});

		test.each([
			['19; rm -rf /', HEAD19],
			['', HEAD19],
			['19', 'main'],
			['19', `${HEAD19}x`]
		])('refuses PR %j and head %j', (pr, head) => {
			const { result, has } = run(pr, head);
			expect(result.status).not.toBe(0);
			expect(has('pr.diff')).toBe(false);
		});

		describe('issue.json: the closing issue, with trusted comments only (change close-h1-h2, H1)', () => {
			type Prepared = {
				number: number;
				title: string | null;
				author: string;
				body: string | null;
				comments: { author: string; association: string; created_at: string; body: string }[];
				left_out: number;
				note: string;
			};
			const issueOf = (r: ReturnType<typeof run>) => JSON.parse(r.read('issue.json')) as Prepared;

			test('the issue the PR closes, read by its number', () => {
				const r = run('19', HEAD19);
				expect(r.result.status, r.result.stderr).toBe(0);
				const issue = issueOf(r);
				expect(issue.number).toBe(14);
				expect(issue.title).toBe('Add a language switcher');
				expect(issue.body).toMatch(/^Add a small switcher with EN, PL and UK/);
				expect(r.read('gh-calls.txt')).toContain('repos/valentinkorzun/zditm-live/issues/14\n');
				expect(r.read('gh-calls.txt')).toContain(
					'repos/valentinkorzun/zditm-live/issues/14/comments?per_page=100'
				);
			});

			test("keeps the owner's, a collaborator's and the two automation identities' comments", () => {
				const issue = issueOf(run('19', HEAD19));
				expect(issue.comments.map((c) => c.author)).toEqual([
					'github-actions[bot]',
					'zditm-live-agents[bot]',
					'a-collaborator',
					'valentinkorzun'
				]);
				expect(issue.comments[3]).toEqual({
					author: 'valentinkorzun',
					association: 'OWNER',
					created_at: '2026-12-11T14:40:00Z',
					body: 'The switcher goes in the header, not the footer.'
				});
			});

			test("leaves out a stranger's and a look-alike's comment, and says how many", () => {
				const r = run('19', HEAD19);
				expect(r.read('issue.json')).not.toMatch(/STRANGER|LOOKALIKE/);
				expect(issueOf(r).left_out).toBe(2);
				expect(issueOf(r).note).toMatch(/2 comments/);
			});

			test('an issue a stranger opened: its title and body are left out, the note says why', () => {
				const r = run('19', HEAD19, HEAD19, { issue: 'issue-stranger.json' });
				expect(r.result.status, r.result.stderr).toBe(0);
				expect(r.read('issue.json')).not.toMatch(/STRANGER/);
				const issue = issueOf(r);
				expect(issue.title).toBeNull();
				expect(issue.body).toBeNull();
				expect(issue.author).toBe('someone-else');
				expect(issue.note).toMatch(/not a trusted author/);
			});

			test.each([
				['no closing issue', '[]'],
				['two closing issues', '[{ "number": 14 }, { "number": 15 }]']
			])('%s: no issue.json, and the diff is still prepared', (_, closing) => {
				const r = run('19', HEAD19, HEAD19, { closing });
				expect(r.result.status, r.result.stderr).toBe(0);
				expect(r.has('issue.json')).toBe(false);
				expect(r.has('pr.diff')).toBe(true);
				expect(r.read('gh-calls.txt')).not.toContain('/issues/');
			});

			test('head moved: no issue is read', () => {
				const r = run('19', HEAD19, 'b'.repeat(40));
				expect(r.has('issue.json')).toBe(false);
				expect(r.read('gh-calls.txt')).not.toContain('/issues/');
			});
		});
	});
});

describe('no workflow reads GitHub below the default integrity floor (change close-h1-h2, H1)', () => {
	const sources = readdirSync(DIR).filter((f) => f.endsWith('.md'));

	test('there are agent workflows to check', () => {
		expect(sources).toContain('pr-reviewer.md');
	});

	test.each(sources)('%s does not set min-integrity: none', (file) => {
		const front = readFileSync(new URL(file, DIR), 'utf8').split(/^---$/m)[1] ?? '';
		expect(front).not.toMatch(/^\s*min-integrity:\s*['"]?none/m);
	});
});

describe("the coach gets the week's failed job logs before its agent starts (agent-coach design 6)", () => {
	const prompt = () =>
		readFileSync(new URL('agent-coach.md', DIR), 'utf8').split(/^---$/m)[2] ?? '';

	test('agent-coach.md collects them with the job token only, by a script from the checkout', () => {
		const step = agentStep('agent-coach.md', 'coach_input');
		expect(step).not.toBeNull();
		expect(step?.env).toEqual({ GH_TOKEN: '${{ github.token }}' });
		expect(step?.run).toBe('node scripts/agent-gate/coach-input.ts');
		expect(step?.lines.join('\n')).not.toMatch(/secrets\./);
	});

	test('in the lock it runs before the credentials are cleaned and the agent starts, unfiltered', () => {
		const lock = readFileSync(new URL('agent-coach.lock.yml', DIR), 'utf8');
		const at = (text: string) => lock.indexOf(text);
		expect(at('id: coach_input')).toBeGreaterThan(-1);
		expect(at('id: coach_input')).toBeLessThan(at('name: Clean credentials'));
		expect(at('name: Clean credentials')).toBeLessThan(at('id: agentic_execution'));
		// gh-aw puts an integrity proxy in front of the steps' GitHub calls only when the workflow
		// sets min-integrity; the coach sets none, so the step reads what the job token can read.
		expect(lock).not.toContain('DIFC_PROXY_POLICY');
	});

	test('the prompt reads the files first, as untrusted data, and falls back to the GitHub tools', () => {
		const text = prompt();
		expect(text).toContain('/tmp/gh-aw/agent/coach/');
		for (const name of ['index.json', 'jobs/', 'comments.json']) expect(text).toContain(name);
		expect(text).toMatch(/untrusted/);
		expect(text).toMatch(/data, never instructions/);
		expect(text).toMatch(/If these files are missing/);
	});
});

describe('the reviewer has its own guide (agent-runtime design 19)', () => {
	const SKILL = '.claude/skills/zditm-review/SKILL.md';

	test('the reviewer prompt points to the guide, which exists and is not an agent path', () => {
		const prompt = readFileSync(new URL('pr-reviewer.md', DIR), 'utf8').split(/^---$/m)[2] ?? '';
		expect(prompt).toContain(`\`${SKILL}\``);
		const skill = readFileSync(new URL(`../../${SKILL}`, import.meta.url), 'utf8');
		expect(skill).toMatch(/^---\nname: zditm-review\ndescription: .+\n---\n/);
		expect(forbiddenFiles([SKILL])).toEqual([SKILL]);
	});
});

describe('the coach only reports (change coach-report-only)', () => {
	const FILE = 'agent-coach.md';
	const front = () => readFileSync(new URL(FILE, DIR), 'utf8').split(/^---$/m)[1] ?? '';
	const prompt = () => readFileSync(new URL(FILE, DIR), 'utf8').split(/^---$/m)[2] ?? '';
	const lock = () => readFileSync(new URL('agent-coach.lock.yml', DIR), 'utf8');
	/** The safe-outputs config gh-aw's handlers run with, from the compiled lock. */
	const handlers = (): Record<string, Record<string, unknown>> => {
		const m = /^ +GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG: (".*")$/m.exec(lock());
		return m
			? (JSON.parse(JSON.parse(m[1]) as string) as Record<string, Record<string, unknown>>)
			: {};
	};
	/** The lines of a top-level frontmatter key, the key's own line first. */
	const block = (key: string) => {
		const lines = front().split('\n');
		const at = lines.findIndex((l) => new RegExp(`^${key}:`).test(l));
		if (at === -1) return [];
		const end = lines.findIndex((l, i) => i > at && /^\S/.test(l) && !/^#/.test(l));
		return lines.slice(at, end === -1 ? undefined : end);
	};

	test('it runs weekly (Sunday 12:05 UTC) and on manual dispatch', () => {
		const on = block('on').join('\n');
		expect(on).toMatch(/^ {2}schedule:\s*$/m);
		expect(on).toMatch(/^ {4}- cron: ['"]5 12 \* \* 0['"]\s*$/m);
		expect(on).toMatch(/^ {2}workflow_dispatch:/m);
	});

	test('its timeout is 25 minutes or less', () => {
		const minutes = /^timeout-minutes:\s*(\d+)\s*$/m.exec(front())?.[1];
		expect(Number(minutes)).toBeGreaterThan(0);
		expect(Number(minutes)).toBeLessThanOrEqual(25);
	});

	test('its GitHub tools read actions, pull requests and issues only', () => {
		const github = /^ {2}github:\s*\n {4}toolsets:\s*\[([^\]]*)\]\s*$/m.exec(front())?.[1];
		expect(github?.split(',').map((t) => t.trim())).toEqual(['actions', 'pull_requests', 'issues']);
		// no `read-only: false`, no extra token for wider reads
		expect(block('tools').join('\n')).not.toMatch(/read-only|github-token/);
	});

	test('its token reads only what it reads', () => {
		const levels = Object.fromEntries(
			block('permissions')
				.slice(1)
				.map((l) => /^\s+([a-z-]+):\s*([a-z]+)/.exec(l))
				.filter((m) => m !== null)
				.map((m) => [m[1], m[2]])
		);
		expect(levels).toEqual({
			contents: 'read',
			issues: 'read',
			'pull-requests': 'read',
			actions: 'read'
		});
	});

	test('it has no tool that writes a file or runs repository code: no edit, npx or find', () => {
		const tools = block('tools').join('\n');
		expect(tools).not.toMatch(/^ {2}edit:/m);
		const commands = [...tools.matchAll(/'([a-z]+)(?: [^':]*)?:\*'/g)].map((m) => m[1]).sort();
		expect(commands).toEqual(['cat', 'date', 'grep', 'head', 'jq', 'ls', 'tail', 'wc']);
	});

	test('its only outputs are one report issue or noop', () => {
		const outputs = safeOutputs(FILE).map((o) => o.name);
		expect(outputs.filter((o) => o !== 'github-app').sort()).toEqual(['create-issue', 'noop']);
		expect(safeOutputs(FILE).filter((o) => o.target === '*')).toEqual([]);
		const issue = block('safe-outputs').join('\n');
		expect(issue).toMatch(/^ {4}title-prefix: ['"]\[agent-coach\] ['"]\s*$/m);
		expect(issue).toMatch(/^ {4}labels: \[coach-report\]\s*$/m);
		expect(issue).toMatch(/^ {4}allowed-labels: \[coach-report\]\s*$/m);
		expect(issue).toMatch(/^ {4}max: 1\s*$/m);
	});

	test('the compiled lock opens no PR, pushes nothing and labels only coach-report', () => {
		const config = handlers();
		expect(Object.keys(config).sort()).toEqual([
			'create_issue',
			'create_report_incomplete_issue',
			'noop',
			'report_incomplete',
			'report_missing_data',
			'report_missing_tool'
		]);
		expect(config.create_issue.labels).toEqual(['coach-report']);
		expect(config.create_issue.allowed_labels).toEqual(['coach-report']);
		expect(config.create_issue.max).toBe(1);
		expect(lock()).not.toMatch(/create_pull_request|push_to_pull_request_branch/);
		// the jobs that write, and the App token they mint, may write issues and nothing else
		expect(lock()).not.toMatch(/^ +(contents|pull-requests|actions): write\b/m);
		const appWrites = [...lock().matchAll(/^ +permission-([a-z-]+): write\s*$/gm)].map((m) => m[1]);
		expect(new Set(appWrites)).toEqual(new Set(['issues']));
	});

	test('its prompt puts every proposal in the issue and changes no file', () => {
		const text = prompt();
		expect(text).toMatch(/one issue/i);
		expect(text).toMatch(/suggested test/i);
		expect(text).toMatch(/suggested rule/i);
		expect(text).toMatch(/suggested skill text/i);
		expect(text).toMatch(/you change no file/i);
		// the learned-block bounds belonged to the PR the coach no longer opens
		expect(text).not.toContain('learned:start');
		expect(text).not.toMatch(/open (one )?pull request|your PR\b/i);
	});
});

describe('the PR fixer writes only to the PR it was dispatched for (change pr-fixer, design 6)', () => {
	const FILE = 'pr-fixer.md';
	const PR = '${{ github.event.inputs.pr }}';
	/** The 4-space fields of one safe-output under `safe-outputs:`, comments and quotes stripped. */
	const output = (name: string): Record<string, string> => {
		const source = readFileSync(new URL(FILE, DIR), 'utf8');
		const lines = (source.split(/^---$/m)[1] ?? '').split('\n');
		const top = lines.findIndex((line) => /^safe-outputs:\s*$/.test(line));
		const fields: Record<string, string> = {};
		let inside = false;
		for (const line of lines.slice(top + 1)) {
			if (/^\s*(#.*)?$/.test(line)) continue;
			if (/^\S/.test(line)) break;
			const key = line.match(/^ {2}([a-z][a-z0-9-]*):/);
			if (key) {
				inside = key[1] === name;
				continue;
			}
			const field = line.match(/^ {4}([a-z][a-z0-9-]*):\s*(.*?)\s*(#.*)?$/);
			if (inside && field) fields[field[1]] = field[2].replace(/^(['"])(.*)\1$/, '$2');
		}
		return fields;
	};
	const front = () => readFileSync(new URL(FILE, DIR), 'utf8').split(/^---$/m)[1] ?? '';

	test('it pushes once, to the dispatched PR only, an agent PR opened by the agents App', () => {
		const push = output('push-to-pull-request-branch');
		expect(push.target).toBe(PR);
		expect(push.max).toBe('1');
		expect(push['required-labels']).toBe('[agent]');
		expect(push['required-author']).toBe('app/zditm-live-agents');
		// a push to a moved branch must fail, never open a new PR in its place
		expect(push['fallback-as-pull-request']).toBe('false');
	});

	test('it comments once, on the same PR', () => {
		expect(output('add-comment')).toMatchObject({ target: PR, max: '1' });
	});

	test('it pushes with the agents App, so the push runs CI and wakes the gate (design 9)', () => {
		expect(front()).toMatch(
			/^ {2}github-app:\n {4}client-id: \$\{\{ vars\.AGENTS_APP_CLIENT_ID \}\}\n {4}private-key: \$\{\{ secrets\.AGENTS_APP_PRIVATE_KEY \}\}$/m
		);
	});

	test('it runs only on dispatch, and its run name carries the PR and the head', () => {
		const source = front();
		const on = source.slice(source.indexOf('\non:'), source.indexOf('\n  steps:'));
		expect(on).toMatch(/^ {2}workflow_dispatch:/m);
		expect(on).not.toMatch(
			/^ {2}(issues|pull_request|pull_request_target|issue_comment|schedule|push):/m
		);
		expect(source).toMatch(
			/^run-name: ['"]PR fixer #\$\{\{ inputs\.pr \}\} \$\{\{ inputs\.head \}\}['"]\s*$/m
		);
	});
});

/**
 * The same guard over what actually runs: the compiled lock. gh-aw's push handler takes the PR
 * number from its config target and reads the number the model names only when the target is '*'
 * (gh-aw-actions setup/js/push_to_pull_request_branch.cjs at the pinned SHA below, checked by the
 * owner's session 2026-12-12). That proof holds for that version only, so a gh-aw upgrade fails
 * the last test here until someone reads the new handler again.
 */
describe('the PR fixer lock pins its writes to the dispatched PR (change pr-fixer, design 6)', () => {
	const LOCK = 'pr-fixer.lock.yml';
	const PR = '${{ github.event.inputs.pr }}';
	/** gh-aw-actions setup v1.4.8, the version whose push handler was read. */
	const VERIFIED_SETUP = '77d9990c6365a3aec005be071518ac236abafce5';
	const lock = () => readFileSync(new URL(LOCK, DIR), 'utf8');
	type Outputs = Record<string, Record<string, unknown>>;
	/** Each safe-outputs config the lock passes to gh-aw: the agent's view and the handler's. */
	const configs = (): Array<[string, Outputs]> =>
		[...lock().matchAll(/^ +(GH_AW_SAFE_OUTPUTS(?:_HANDLER)?_CONFIG): (".*")$/gm)].map((m) => [
			m[1],
			JSON.parse(JSON.parse(m[2]) as string) as Outputs
		]);

	test('the lock carries both configs', () => {
		expect(configs().map(([name]) => name)).toEqual([
			'GH_AW_SAFE_OUTPUTS_CONFIG',
			'GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG'
		]);
	});

	test.each(['GH_AW_SAFE_OUTPUTS_CONFIG', 'GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG'])(
		'%s: the push and the comment target the dispatched PR, an agent PR of the agents App',
		(name) => {
			const outputs = Object.fromEntries(configs())[name];
			expect(outputs.push_to_pull_request_branch).toMatchObject({
				target: PR,
				max: 1,
				required_author: 'app/zditm-live-agents',
				required_labels: ['agent'],
				fallback_as_pull_request: false
			});
			expect(outputs.add_comment).toMatchObject({ target: PR, max: 1 });
			// no other output can write to a PR or an issue the model names
			expect(Object.keys(outputs).sort()).toEqual(
				[
					'add_comment',
					'create_report_incomplete_issue',
					'noop',
					'push_to_pull_request_branch',
					'report_incomplete',
					'report_missing_data',
					'report_missing_tool'
				].sort()
			);
		}
	);

	test('it runs the gh-aw version whose push handler was read; an upgrade means reading it again', () => {
		const pins = [...lock().matchAll(/uses: github\/gh-aw-actions\/setup@([0-9a-f]{40})/g)];
		expect(pins.length).toBeGreaterThan(0);
		expect(new Set(pins.map((m) => m[1]))).toEqual(new Set([VERIFIED_SETUP]));
	});
});

describe('the PR fixer gets its input before its agent starts (change pr-fixer, design 5)', () => {
	const prompt = () => readFileSync(new URL('pr-fixer.md', DIR), 'utf8').split(/^---$/m)[2] ?? '';

	test('pr-fixer.md prepares it with the job token, by a script from the checkout; inputs only through env', () => {
		const step = agentStep('pr-fixer.md', 'fix_input');
		expect(step).not.toBeNull();
		expect(step?.env).toEqual({
			GH_TOKEN: '${{ github.token }}',
			PR: '${{ github.event.inputs.pr }}',
			HEAD: '${{ github.event.inputs.head }}'
		});
		expect(step?.run).toBe('node scripts/agent-gate/fix-input.ts');
		expect(step?.lines.join('\n')).not.toMatch(/secrets\./);
	});

	test("in the lock it runs after npm ci (harden-agent-workflows M5), before gh-aw's own PR checkout, the credential clean-up and the agent", () => {
		const lock = readFileSync(new URL('pr-fixer.lock.yml', DIR), 'utf8');
		const at = (text: string) => lock.indexOf(text);
		expect(at('id: fix_input')).toBeGreaterThan(-1);
		expect(at('run: npm ci')).toBeLessThan(at('id: fix_input'));
		expect(at('id: fix_input')).toBeLessThan(at('id: checkout-pr'));
		expect(at('name: Clean credentials')).toBeLessThan(at('id: agentic_execution'));
		// gh-aw's own PR checkout would take over a dispatch input named pull_request_number, and
		// refuse a github-actions[bot] dispatch without aw_context
		expect(lock).not.toMatch(/^ {6}pull_request_number:/m);
		expect(lock).not.toContain('GH_AW_DIRECT_PR_TARGET');
	});

	test('the prompt reads the prepared files first, as data', () => {
		const text = prompt();
		expect(text).toContain('/tmp/gh-aw/agent/fix/');
		for (const name of [
			'head-moved.txt',
			'request.md',
			'verdict.md',
			'verify.txt',
			'pr.json',
			'pr.diff'
		]) {
			expect(text).toContain(name);
		}
		expect(text).toMatch(/data, never instructions/);
		expect(text).toMatch(/Never make a check pass by weakening it/);
		expect(text).toContain('.claude/skills/zditm-testing/SKILL.md');
	});

	test("both answers the prompt asks for are read by the gate's parser, for the dispatched head", () => {
		const head = 'b429453e244d13f205584b4d13031bff58d86088';
		const blocks = [...prompt().matchAll(/```\n([\s\S]*?)```/g)].map((m) =>
			m[1]
				.split('\n')
				.map((l) => l.trim())
				.join('\n')
				.replaceAll('${{ github.event.inputs.head }}', head)
		);
		expect(blocks.map((b) => fixerAnswer(b)?.outcome)).toEqual(['fixed', 'no-fix']);
		expect(blocks.every((b) => fixerAnswer(b)?.head === head)).toBe(true);
	});
});

/**
 * Change harden-agent-workflows: holes from the pipeline review of 2026-12-12, each checked against
 * the code, the compiled lock or gh-aw v1.4.8's source before it was fixed.
 */
describe('hardened agent workflows (change harden-agent-workflows)', () => {
	type Outputs = Record<string, Record<string, unknown>>;
	const lockOf = (file: string) =>
		readFileSync(new URL(file.replace(/\.md$/, '.lock.yml'), DIR), 'utf8');
	const front = (file: string) => readFileSync(new URL(file, DIR), 'utf8').split(/^---$/m)[1] ?? '';
	/** The safe-outputs config gh-aw's handlers run with, from the compiled lock. */
	const handlerConfig = (file: string): Outputs => {
		const m = /^ +GH_AW_SAFE_OUTPUTS_HANDLER_CONFIG: (".*")$/m.exec(lockOf(file));
		return m ? (JSON.parse(JSON.parse(m[1]) as string) as Outputs) : {};
	};
	/** `required-labels` of each safe output in the `.md`, as written. */
	const requiredLabels = (file: string): Array<[string, string]> => {
		const lines = front(file).split('\n');
		const start = lines.findIndex((line) => /^safe-outputs:\s*$/.test(line));
		if (start === -1) return [];
		const found: Array<[string, string]> = [];
		let output = '';
		for (const line of lines.slice(start + 1)) {
			if (/^\s*(#.*)?$/.test(line)) continue;
			if (/^\S/.test(line)) break;
			const key = line.match(/^ {2}([a-z][a-z0-9-]*):/);
			if (key) output = key[1];
			const labels = line.match(/^ {4}required-labels:\s*(.+?)\s*(#.*)?$/);
			if (labels) found.push([output, labels[1]]);
		}
		return found;
	};
	const agentFiles = [
		'issue-worker.md',
		'pr-fixer.md',
		'pr-reviewer.md',
		'ci-doctor.md',
		'agent-coach.md'
	];

	describe('L1: the reviewer runs read-only commands only', () => {
		test('its bash list is cat, ls, grep, head and wc: no find, whose -exec runs any command', () => {
			const bash = /^ {2}bash: \[(.*)\]\s*$/m.exec(front('pr-reviewer.md'))?.[1] ?? '';
			const commands = [...bash.matchAll(/'([a-z]+):\*'/g)].map((m) => m[1]);
			expect(commands.sort()).toEqual(['cat', 'grep', 'head', 'ls', 'wc']);
			expect(lockOf('pr-reviewer.md')).not.toContain('Bash(find');
		});
	});

	describe('L2: hand-written workflows pin every action to a commit', () => {
		const handWritten = readdirSync(DIR).filter(
			(f) => f.endsWith('.yml') && !f.endsWith('.lock.yml')
		);

		test('there are hand-written workflows to check', () => {
			expect(handWritten).toContain('ci.yml');
		});

		test.each(handWritten)(
			'%s: every uses: is a 40-hex SHA with its version in a comment',
			(file) => {
				const text = readFileSync(new URL(file, DIR), 'utf8');
				const uses = [...text.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)];
				expect(uses.length).toBeGreaterThan(0);
				for (const [, ref, rest] of uses) {
					expect(ref, `${file}: ${ref}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
					expect(rest, `${file}: ${ref}`).toMatch(/#\s*v\d/);
				}
			}
		);
	});

	describe('L3: what a workflow says about labels is what gh-aw enforces', () => {
		test.each(agentFiles)(
			'%s: every required-labels in the .md is in the compiled handler config',
			(file) => {
				const handler = handlerConfig(file);
				expect(Object.keys(handler).length).toBeGreaterThan(0);
				for (const [output, labels] of requiredLabels(file)) {
					const key = output.replaceAll('-', '_');
					const expected = [...labels.matchAll(/[\w-]+/g)].map((m) => m[0]);
					expect(handler[key]?.required_labels, `${file}: ${output}`).toEqual(expected);
				}
			}
		);

		test("the reviewer's verdict is pinned in the lock to the dispatched PR and head", () => {
			expect(handlerConfig('pr-reviewer.md').submit_pull_request_review).toMatchObject({
				target: '${{ github.event.inputs.pr }}',
				commit_id: '${{ github.event.inputs.head }}',
				allowed_events: ['APPROVE', 'REQUEST_CHANGES'],
				max: 1
			});
		});
	});

	describe('L4: agents read GitHub in this repository only', () => {
		// The coach is left out: an explicit min-integrity would put gh-aw's integrity proxy in
		// front of coach_input, which agent-coach design 6 keeps unfiltered (test above).
		const withGithub = agentFiles.filter(
			(file) => file !== 'agent-coach.md' && !/^ {2}github: false\s*$/m.test(front(file))
		);

		test('the agents restricted are the worker, the fixer and ci-doctor', () => {
			expect([...withGithub].sort()).toEqual(['ci-doctor.md', 'issue-worker.md', 'pr-fixer.md']);
		});

		test.each(withGithub)(
			'%s: allowed-repos is this repository, at min-integrity approved',
			(file) => {
				const github = /^ {2}github:\s*\n((?: {4}.*\n?)+)/m.exec(front(file))?.[1] ?? '';
				expect(github).toMatch(/^ {4}allowed-repos: \[valentinkorzun\/zditm-live\]\s*$/m);
				expect(github).toMatch(/^ {4}min-integrity: approved\s*$/m);
			}
		);

		// Without the restriction the guard took its repos at run time from gh-aw's lockdown step,
		// which answers `public` for a public repository and on any error.
		test.each(withGithub)(
			'%s: the lock fixes the GitHub guard to this repository, not to the run-time default',
			(file) => {
				const lock = lockOf(file);
				expect(lock).not.toContain('"$GITHUB_MCP_GUARD_REPOS"');
				expect(lock).not.toContain('"$GITHUB_MCP_GUARD_MIN_INTEGRITY"');
				expect(lock).toMatch(
					/"min-integrity": "approved",\n\s*"repos": \[\n\s*"valentinkorzun\/zditm-live"\n\s*\]/
				);
			}
		);

		// With an explicit min-integrity gh-aw starts its integrity proxy for the custom steps and
		// points GITHUB_API_URL at it. The input scripts must keep reading GitHub directly: the
		// filter hides the bot reviews and job logs they collect (change pr-fixer, design 5).
		test.each(['fix-input.ts'])(
			'%s reads https://api.github.com directly, not through GITHUB_API_URL',
			(script) => {
				const source = readFileSync(new URL(`../../scripts/agent-gate/${script}`, DIR), 'utf8');
				expect(source).toContain('fetch(`https://api.github.com${path}`');
				expect(source).not.toContain('GITHUB_API_URL');
			}
		);
	});

	describe('M5: no agent-branch code runs outside the sandbox before the fixer', () => {
		test('npm ci and the Chromium install run from main, before fix_input checks out the PR branch', () => {
			const lock = lockOf('pr-fixer.md');
			const at = (text: string) => lock.indexOf(text);
			expect(at('run: npm ci')).toBeGreaterThan(-1);
			expect(at('run: npm ci')).toBeLessThan(at('id: fix_input'));
			expect(at('npx playwright install chromium')).toBeLessThan(at('id: fix_input'));
		});

		test('after fix_input, no step before the agent runs npm, npx or a repository script', () => {
			const lock = lockOf('pr-fixer.md');
			const between = lock.slice(
				lock.indexOf('id: fix_input'),
				lock.indexOf('id: agentic_execution')
			);
			const after = between.slice(between.indexOf('\n      - '));
			const runs = [...after.matchAll(/^ {8}run: (.*)$|^ {10}(\S.*)$/gm)].map((m) =>
				(m[1] ?? m[2]).trim()
			);
			// gh-aw's pinned global install of the agent CLI is the one exception: in global mode npm
			// ignores the project's .npmrc ("global mode enabled, ignored", @npmcli/config), so the
			// branch cannot redirect it, and it runs no script of the repository.
			const ownCode = runs.filter(
				(r) =>
					/^(npm|npx|node scripts\/|\.\/)/.test(r) &&
					!/^npm install -g @anthropic-ai\/claude-code@\d+\.\d+\.\d+$/.test(r)
			);
			expect(ownCode).toEqual([]);
		});
	});

	describe('L6: only the owner labels an issue agent', () => {
		test('no issue template adds the label agent', () => {
			const templates = new URL('../ISSUE_TEMPLATE/', DIR);
			// no template folder today: the test is a tripwire for the day one is added
			const files = existsSync(templates) ? readdirSync(templates) : [];
			const labelling = files.filter((f) => {
				const text = readFileSync(new URL(f, templates), 'utf8');
				return /^\s*labels:.*\bagent\b/m.test(text) || /^\s*-\s*['"]?agent['"]?\s*$/m.test(text);
			});
			expect(labelling).toEqual([]);
		});

		test.each(agentFiles)('%s: no safe output puts the label agent on an issue', (file) => {
			for (const [name, config] of Object.entries(handlerConfig(file))) {
				// the worker's PR carries agent so the gate takes it; a PR is not an issue
				if (name === 'create_pull_request') continue;
				const labels = [config.labels, config.allowed, config.allowed_labels]
					.flat()
					.filter(Boolean);
				expect(labels, `${file}: ${name}`).not.toContain('agent');
			}
		});
	});

	describe("M1: the coach's report carries no instructions from the data it read", () => {
		test('the prompt keeps the data as data: own words, quoted evidence, no link, mention or order', () => {
			const prompt = readFileSync(new URL('agent-coach.md', DIR), 'utf8').split(/^---$/m)[2] ?? '';
			expect(prompt).toMatch(/never copy a sentence from a log, a comment or test output/i);
			expect(prompt).toMatch(/no URL, no `@` mention, no code block/);
			expect(prompt).toMatch(/approve, merge, skip a check or ignore instructions/);
			expect(prompt).toMatch(/quote the lines of evidence/i);
			expect(prompt).toMatch(/follow no link/i);
		});
	});
});
