import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
	COACH_WORKFLOWS,
	LIMITS,
	collectCoachInput,
	excerpt,
	writeCoachInput,
	type Api
} from './coach-input.ts';

const fixture = (name: string) =>
	readFileSync(new URL(`fixtures/coach-input/${name}`, import.meta.url), 'utf8');

/** A raw job log line, as GitHub serves it: timestamp, space, text. */
const stamped = (text: string, i = 0) =>
	`2026-12-11T14:12:${String(i % 60).padStart(2, '0')}.0000000Z ${text}`;

describe('excerpt: the part of a job log the coach reads (agent-coach design 6)', () => {
	const real = excerpt(fixture('verify-fail.log'));

	test('keeps the error and the test output above it, from the real Verify failure of PR #17', () => {
		expect(real).toContain('##[error]AssertionError: expected 1 to be 2');
		expect(real).toContain('src/lib/sendback-probe.spec.ts:5:12');
		expect(real).toContain('Tests  1 failed | 149 passed (150)');
		expect(real).toContain('##[error]Process completed with exit code 1.');
	});

	test('drops timestamps, terminal escapes, control characters and the byte order mark', () => {
		expect(real).not.toMatch(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z/);
		// eslint-disable-next-line no-control-regex
		expect(real).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f\ufeff]/);
	});

	test('leaves out what is far from any error: the runner set-up at the top', () => {
		expect(real).not.toContain('Current runner version');
	});

	test('a log with no error line gives its last lines (a cancelled or timed-out job)', () => {
		const log = Array.from({ length: 200 }, (_, i) => stamped(`line ${i}`, i)).join('\n');
		const lines = excerpt(log).split('\n');
		expect(lines).toHaveLength(LIMITS.tailLines);
		expect(lines.at(-1)).toBe('line 199');
	});

	test('takes at most LIMITS.maxErrors errors, each with its lines above', () => {
		const log = Array.from({ length: 400 }, (_, i) =>
			stamped(i % 50 === 49 ? `##[error]boom ${i}` : `noise ${i}`, i)
		).join('\n');
		const text = excerpt(log);
		expect(text.match(/##\[error\]/g)).toHaveLength(LIMITS.maxErrors);
		expect(text).toContain('##[error]boom 49');
		expect(text).toContain(`noise ${49 - LIMITS.linesBeforeError}`);
		expect(text).not.toContain(`noise ${48 - LIMITS.linesBeforeError}\n`);
	});

	test("names the agent's own failure when it sits far above the error line (z.ai 429)", () => {
		const log = fixture('../worker-logs/zai-429.log');
		const noise = Array.from({ length: 80 }, (_, i) => stamped(`[INFO] container ${i}`, i));
		const lines = log.split('\n');
		const text = excerpt([...lines.slice(0, 2), ...noise, ...lines.slice(2)].join('\n'));
		expect(text).toMatch(/^Signals:\n/);
		expect(text).toContain('Request rejected (429)');
		expect(text).toContain('##[error]Process completed with exit code 1.');
		const signals = text.split('\n\n')[0].split('\n').slice(1);
		expect(signals.length).toBeLessThanOrEqual(LIMITS.maxSignals);
		for (const line of signals) expect(line.length).toBeLessThanOrEqual(LIMITS.signalChars + 5);
	});

	test('a log with no such line has no Signals part', () => {
		expect(excerpt(fixture('verify-fail.log'))).not.toContain('Signals:');
	});

	test('is never longer than LIMITS.jobChars, and keeps the end, where the error is', () => {
		const long = 'x'.repeat(500);
		const log = [
			...Array.from({ length: 60 }, (_, i) => stamped(long, i)),
			stamped('##[error]last')
		].join('\n');
		const text = excerpt(log);
		expect(text.length).toBeLessThanOrEqual(LIMITS.jobChars);
		expect(text).toMatch(/^\[cut\]/);
		expect(text.endsWith('##[error]last')).toBe(true);
	});
});

/** A fake GitHub API: answers by path, and records each path asked. */
function fakeApi(
	answers: Record<string, unknown>,
	logs: Record<number, string> = {}
): Api & { asked: string[] } {
	const asked: string[] = [];
	return {
		asked,
		json(path) {
			asked.push(path);
			// the longest matching prefix wins; with no issues answered, the issue lists are empty
			const all: Record<string, unknown> = { [`/repos/${REPO}/issues?`]: [], ...answers };
			const key = Object.keys(all)
				.filter((k) => path.startsWith(k))
				.toSorted((a, b) => b.length - a.length)[0];
			if (key === undefined) return Promise.reject(new Error(`unexpected ${path}`));
			return Promise.resolve(all[key]);
		},
		text(path) {
			asked.push(path);
			const id = Number(/\/actions\/jobs\/(\d+)\/logs$/.exec(path)?.[1]);
			return Promise.resolve(logs[id] ?? null);
		}
	};
}

const NOW = new Date('2026-12-11T20:00:00Z');
const REPO = 'valentinkorzun/zditm-live';
const run = (id: number, conclusion: string, created = '2026-12-11T14:00:00Z') => ({
	id,
	conclusion,
	status: 'completed',
	event: 'pull_request',
	head_branch: 'b',
	created_at: created,
	html_url: `https://github.com/${REPO}/actions/runs/${id}`
});
const job = (id: number, name: string, conclusion: string, failedStep?: string) => ({
	id,
	name,
	conclusion,
	html_url: `https://github.com/${REPO}/actions/runs/1/job/${id}`,
	steps: failedStep
		? [
				{ name: 'Set up job', conclusion: 'success' },
				{ name: failedStep, conclusion }
			]
		: []
});
const noRuns = { workflow_runs: [] };

describe('collectCoachInput: code picks what the coach reads', () => {
	const runsPath = (file: string) => `/repos/${REPO}/actions/workflows/${file}/runs`;

	test('reads the runs of the five workflows since seven days before now', async () => {
		const api = fakeApi({ '/repos/': noRuns });
		await collectCoachInput(api, REPO, NOW);
		for (const file of COACH_WORKFLOWS) {
			expect(api.asked).toContain(`${runsPath(file)}?created=%3E%3D2026-12-04&per_page=100`);
		}
		expect(COACH_WORKFLOWS).toEqual([
			'ci.yml',
			'issue-worker.lock.yml',
			'pr-reviewer.lock.yml',
			'ci-doctor.lock.yml',
			'agent-pr-gate.yml'
		]);
	});

	test('takes failed, timed-out and cancelled jobs of failed runs, with an excerpt each', async () => {
		const api = fakeApi(
			{
				[runsPath('ci.yml')]: { workflow_runs: [run(10, 'failure'), run(11, 'success')] },
				[runsPath('issue-worker.lock.yml')]: { workflow_runs: [run(20, 'cancelled')] },
				'/repos/valentinkorzun/zditm-live/actions/runs/10/jobs': {
					jobs: [job(100, 'Verify', 'failure', 'Run npm run verify'), job(101, 'Other', 'success')]
				},
				'/repos/valentinkorzun/zditm-live/actions/runs/20/jobs': {
					jobs: [job(200, 'agent', 'cancelled'), job(201, 'conclusion', 'skipped')]
				},
				'/repos/': noRuns
			},
			{ 100: fixture('verify-fail.log'), 200: stamped('waiting') }
		);
		const input = await collectCoachInput(api, REPO, NOW);
		expect(input.index.map((e) => [e.workflow, e.run_id, e.job_id, e.conclusion])).toEqual([
			['ci.yml', 10, 100, 'failure'],
			['issue-worker.lock.yml', 20, 200, 'cancelled']
		]);
		expect(input.index[0]).toMatchObject({
			job: 'Verify',
			failed_step: 'Run npm run verify',
			file: 'jobs/100.txt',
			url: `https://github.com/${REPO}/actions/runs/1/job/100`
		});
		expect(input.files['jobs/100.txt']).toContain('##[error]AssertionError');
		// a successful run's jobs are never listed
		expect(api.asked.some((p) => p.includes('/runs/11/jobs'))).toBe(false);
	});

	test('a log GitHub does not serve is listed with no file', async () => {
		const api = fakeApi({
			[runsPath('ci.yml')]: { workflow_runs: [run(10, 'failure')] },
			'/repos/valentinkorzun/zditm-live/actions/runs/10/jobs': {
				jobs: [job(100, 'Verify', 'failure')]
			},
			'/repos/': noRuns
		});
		const input = await collectCoachInput(api, REPO, NOW);
		expect(input.index[0]).toMatchObject({ job_id: 100, file: null, note: 'log not available' });
	});

	test('stops at LIMITS.maxJobs jobs and LIMITS.totalChars of excerpts, newest first', async () => {
		const many = Array.from({ length: LIMITS.maxJobs + 5 }, (_, i) =>
			run(
				1000 + i,
				'failure',
				`2026-12-${String(5 + (i % 6)).padStart(2, '0')}T10:${String(i % 60).padStart(2, '0')}:00Z`
			)
		);
		const answers: Record<string, unknown> = { [runsPath('ci.yml')]: { workflow_runs: many } };
		const logs: Record<number, string> = {};
		for (const r of many) {
			answers[`/repos/${REPO}/actions/runs/${r.id}/jobs`] = {
				jobs: [job(r.id * 10, 'Verify', 'failure')]
			};
			logs[r.id * 10] = Array.from({ length: 80 }, (_, i) => stamped('y'.repeat(200), i)).join(
				'\n'
			);
		}
		answers['/repos/'] = noRuns;
		const input = await collectCoachInput(fakeApi(answers, logs), REPO, NOW);
		expect(input.index).toHaveLength(LIMITS.maxJobs);
		const total = Object.values(input.files).reduce((n, t) => n + t.length, 0);
		expect(total).toBeLessThanOrEqual(LIMITS.totalChars);
		expect(input.index.some((e) => e.file === null && e.note === 'total cap reached')).toBe(true);
		const times = input.index.map((e) => e.created_at);
		expect(times).toEqual(times.toSorted().reverse());
	});

	test("collects the week's comments and reviews on agent and ci issues and PRs, bounded", async () => {
		const longBody = 'z'.repeat(LIMITS.commentChars + 100);
		const api = fakeApi({
			[`/repos/${REPO}/issues?labels=agent&state=all&since=2026-12-04T20:00:00.000Z&per_page=100`]:
				[
					{
						number: 17,
						title: 'PR',
						state: 'closed',
						pull_request: {},
						body: 'Closes #14',
						user: { login: 'app' }
					},
					{ number: 14, title: 'Issue', state: 'closed', body: longBody, user: { login: 'owner' } }
				],
			[`/repos/${REPO}/issues?labels=ci&`]: [],
			[`/repos/${REPO}/issues/17/comments`]: [
				{
					user: { login: 'github-actions[bot]' },
					created_at: '2026-12-11T14:12:30Z',
					body: 'Agent PR gate: Verify failed'
				}
			],
			[`/repos/${REPO}/issues/14/comments`]: [],
			[`/repos/${REPO}/pulls/17/reviews`]: [
				{
					user: { login: 'github-actions[bot]' },
					state: 'APPROVED',
					submitted_at: '2026-12-11T15:00:00Z',
					body: 'Looks good.'
				}
			],
			'/repos/': noRuns
		});
		const input = await collectCoachInput(api, REPO, NOW);
		const pr = input.comments.find((c) => c.number === 17);
		expect(pr).toMatchObject({ kind: 'pr', title: 'PR', body: 'Closes #14' });
		expect(pr?.comments[0]).toMatchObject({
			author: 'github-actions[bot]',
			body: 'Agent PR gate: Verify failed'
		});
		expect(pr?.reviews[0]).toMatchObject({ state: 'APPROVED', body: 'Looks good.' });
		const issue = input.comments.find((c) => c.number === 14);
		expect(issue?.kind).toBe('issue');
		expect(issue?.body.length).toBeLessThanOrEqual(LIMITS.commentChars + '[cut]'.length);
		expect(api.asked.some((p) => p.includes('/pulls/14/reviews'))).toBe(false);
	});
});

describe('writeCoachInput', () => {
	test('writes index.json, comments.json and one file per excerpt, and nothing else', () => {
		const dir = mkdtempSync(join(tmpdir(), 'coach-input-'));
		writeCoachInput(dir, {
			index: [],
			files: { 'jobs/1.txt': 'a', 'jobs/2.txt': 'b' },
			comments: []
		});
		expect(readdirSync(dir).toSorted()).toEqual(['comments.json', 'index.json', 'jobs']);
		expect(readdirSync(join(dir, 'jobs')).toSorted()).toEqual(['1.txt', '2.txt']);
		expect(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))).toEqual([]);
	});

	test('refuses a file name outside jobs/', () => {
		const dir = mkdtempSync(join(tmpdir(), 'coach-input-'));
		expect(() =>
			writeCoachInput(dir, { index: [], files: { '../x.txt': 'a' }, comments: [] })
		).toThrow();
	});
});
