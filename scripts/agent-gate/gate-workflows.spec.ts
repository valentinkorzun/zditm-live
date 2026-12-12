/**
 * Guards over the gate's own plain workflows (change gate-alarm-and-checks): the Agent PR gate and
 * its timer. The gh-aw agent workflows have their guards in workflows.spec.ts.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ALARM_CAP_MS, TIMER_WORKFLOW } from './alarm.ts';

const DIR = new URL('../../.github/workflows/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, DIR), 'utf8');

/** The `run: |` script of the step named `name` (the block indented under it). */
function stepScript(text: string, name: string): string {
	const lines = text.split('\n');
	const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
	if (start < 0) throw new Error(`no step ${name}`);
	const run = lines.findIndex((l, i) => i > start && /^\s+run: \|$/.test(l));
	const indent = (lines[run + 1].match(/^\s*/) ?? [''])[0].length;
	const body: string[] = [];
	for (const line of lines.slice(run + 1)) {
		if (line.trim() !== '' && (line.match(/^\s*/) ?? [''])[0].length < indent) break;
		body.push(line.slice(indent));
	}
	return body.join('\n');
}

/** Runs `script` under bash with a fake `sleep` and `gh` that log their arguments. */
function runWithFakes(script: string, env: Record<string, string>, ghOutput = '') {
	const dir = mkdtempSync(join(tmpdir(), 'gate-timer-'));
	const log = join(dir, 'log');
	writeFileSync(log, '');
	for (const [tool, extra] of [
		['sleep', ''],
		['gh', ghOutput ? `printf '%s\\n' ${ghOutput}` : '']
	]) {
		const file = join(dir, tool);
		writeFileSync(file, `#!/bin/bash\necho "${tool} $*" >> "${log}"\n${extra}\n`);
		chmodSync(file, 0o755);
	}
	const res = spawnSync('bash', ['-c', script], {
		// FORCE_COLOR=1: the agent sandbox sets it, and node then colours a logged number (issue #50 run)
		env: { ...process.env, FORCE_COLOR: '1', ...env, PATH: `${dir}:${process.env.PATH}` },
		encoding: 'utf8'
	});
	return { status: res.status, out: res.stdout + res.stderr, calls: readFileSync(log, 'utf8') };
}

describe('gate-timer.yml: the alarm that wakes the gate (gate-alarm-and-checks, item 1)', () => {
	const timer = () => read(TIMER_WORKFLOW);

	test('started only by a dispatch with the time `at`; never by a pull request', () => {
		const on = timer().split('\nconcurrency:')[0];
		expect(on).toMatch(/^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}at:\n/m);
		expect(on).toContain('required: true');
		expect(on).not.toMatch(/pull_request|push:|schedule:|workflow_run/);
	});

	test('may only touch Actions, keeps only the newest alarm, and checks out nothing', () => {
		expect(timer()).toMatch(/\npermissions:\n {2}actions: write\n\n/);
		expect(timer()).toMatch(
			/\nconcurrency:\n {2}group: gate-timer\n {2}cancel-in-progress: true\n/
		);
		expect(timer()).not.toMatch(/actions\/checkout@|\$\{\{\s*secrets\./);
	});

	test('the input reaches the shell only through the environment', () => {
		const uses = timer().match(/\$\{\{\s*inputs\.at\s*\}\}/g) ?? [];
		expect(uses).toHaveLength(1);
		expect(timer()).toContain('AT: ${{ inputs.at }}');
	});

	test('the job outlives the longest sleep and stays under the 6-hour limit', () => {
		const minutes = Number(/timeout-minutes: (\d+)/.exec(timer())?.[1]);
		expect(minutes * 60_000).toBeGreaterThan(ALARM_CAP_MS);
		expect(minutes).toBeLessThanOrEqual(360);
	});

	describe('the sleep step, run with a fake sleep', () => {
		const sleep = () => stepScript(timer(), 'Sleep until the time');

		test('a time ahead: sleeps until it', () => {
			const at = new Date(Date.now() + 600_000).toISOString();
			const { status, calls } = runWithFakes(sleep(), { AT: at });
			expect(status).toBe(0);
			const seconds = Number(/^sleep (\d+)$/m.exec(calls)?.[1]);
			expect(seconds).toBeGreaterThan(590);
			expect(seconds).toBeLessThanOrEqual(600);
		});

		test('a time past the cap: sleeps 5 h 50 min', () => {
			const at = new Date(Date.now() + 24 * 3_600_000).toISOString();
			expect(runWithFakes(sleep(), { AT: at }).calls).toBe(`sleep ${ALARM_CAP_MS / 1000}\n`);
		});

		test('a time already passed: no wait', () => {
			expect(runWithFakes(sleep(), { AT: '2026-01-01T00:00:00Z' }).calls).toBe('sleep 0\n');
		});

		test('anything but an ISO UTC time fails before sleeping', () => {
			for (const at of ['tomorrow', '2026-12-12 15:10', '2026-12-12T15:10:00+01:00', '$(id)']) {
				const { status, calls } = runWithFakes(sleep(), { AT: at });
				expect(status, at).toBe(1);
				expect(calls, at).toBe('');
			}
		});
	});

	test('cancels gate runs queued for over 15 minutes, then wakes the gate on main', () => {
		const cancel = stepScript(timer(), 'Cancel gate runs stuck in the queue');
		const { status, calls } = runWithFakes(cancel, { GITHUB_REPOSITORY: 'o/r' }, '48952430254');
		expect(status).toBe(0);
		const lines = calls.trim().split('\n');
		expect(lines[0]).toContain('/actions/workflows/agent-pr-gate.yml/runs?status=queued');
		expect(lines[0]).toContain('select(.created_at < ');
		expect(lines[1]).toBe('gh api -X POST repos/o/r/actions/runs/48952430254/cancel');
		expect(timer()).toContain(
			'run: gh workflow run agent-pr-gate.yml --repo "$GITHUB_REPOSITORY" --ref main'
		);
	});
});

describe('agent-pr-gate.yml: what the alarm relies on', () => {
	/** The workflow without its comment lines. */
	const gate = () =>
		read('agent-pr-gate.yml')
			.split('\n')
			.filter((l) => !l.trim().startsWith('#'))
			.join('\n');

	test("the gate's token may dispatch the timer", () => {
		expect(gate()).toMatch(/\npermissions:\n {2}actions: write\n/);
	});

	test('the cron stays as the backup, and no pull request event ever starts the gate', () => {
		expect(gate()).toMatch(/schedule:\n\s+- cron: /);
		expect(gate()).not.toMatch(/pull_request/);
	});
});
