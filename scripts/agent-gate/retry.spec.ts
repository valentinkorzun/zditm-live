import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
	classifyRun,
	footerRunId,
	pickRerun,
	rerunCandidates,
	resetFromLog,
	resetFromNotice,
	resumeAt,
	type RawIssue,
	type WorkerRun
} from './retry.ts';

describe('reset times from the stopped run itself (design decision 4)', () => {
	const notice = (at: string) => ({
		title: 'z.ai quota',
		message: `5-hour quota 85% used, this agent stops at 80%; resets at ${at} UTC; run skipped`
	});

	test("the 429 of run 48799868941: z.ai's 22:45:30 is 14:45:30 UTC", () => {
		const log = readFileSync(new URL('fixtures/worker-logs/zai-429.log', import.meta.url), 'utf8');
		expect(resetFromLog(log)).toEqual(new Date('2026-12-11T14:45:30Z'));
	});

	test('a log without the 429 reset text gives no time', () => {
		const log = readFileSync(
			new URL('fixtures/worker-logs/other-failure.log', import.meta.url),
			'utf8'
		);
		expect(resetFromLog(log)).toBeNull();
	});

	test('the notice time on the day the run ended', () => {
		expect(resetFromNotice([notice('14:45')], new Date('2026-12-11T14:12:30Z'))).toEqual(
			new Date('2026-12-11T14:45:00Z')
		);
	});

	test('a notice time before the end of the run is on the next day', () => {
		expect(resetFromNotice([notice('02:10')], new Date('2026-12-11T23:50:00Z'))).toEqual(
			new Date('2026-12-12T02:10:00Z')
		);
	});

	test('a stale notice (its time already passed, the reading lags a reset): 30 minutes after the run', () => {
		expect(resetFromNotice([notice('14:45')], new Date('2026-12-11T14:50:00Z'))).toBeNull();
		expect(
			resumeAt({ notices: [notice('14:45')], log: '', endedAt: new Date('2026-12-11T14:50:00Z') })
		).toEqual(new Date('2026-12-11T15:20:00Z'));
	});

	// Since 2026-12-12 the notice carries the date (quota.ts resetTime), so a weekly reset days away
	// is a time to wait for, not a stale reading.
	const dated = (at: string) => ({
		title: 'z.ai quota',
		message: `z.ai quota 85% used (fullest of 2 limits), this agent stops at 80%; likely the weekly limit; resets ${at} UTC; run skipped`
	});

	test('a dated notice gives that date and time, even days after the run', () => {
		expect(
			resetFromNotice([dated('Thu 2026-12-17 09:33')], new Date('2026-12-12T03:10:00Z'))
		).toEqual(new Date('2026-12-17T09:33:00Z'));
		expect(
			resumeAt({
				notices: [dated('Thu 2026-12-17 09:33')],
				log: '',
				endedAt: new Date('2026-12-12T03:10:00Z')
			})
		).toEqual(new Date('2026-12-17T09:58:00Z'));
	});

	test('a dated notice whose time already passed is stale: 30 minutes after the run', () => {
		const endedAt = new Date('2026-12-13T14:50:00Z');
		expect(resetFromNotice([dated('Sun 2026-12-13 14:35')], endedAt)).toBeNull();
		expect(resumeAt({ notices: [dated('Sun 2026-12-13 14:35')], log: '', endedAt })).toEqual(
			new Date('2026-12-13T15:20:00Z')
		);
	});

	test('no quota notice gives no time', () => {
		const other = { title: 'Issue check', message: 'issue #14 is closed; run skipped' };
		expect(resetFromNotice([other], new Date('2026-12-11T14:12:30Z'))).toBeNull();
	});

	test('resumeAt: the notice, else the log, else 5 hours after the run; each plus 25 minutes', () => {
		const endedAt = new Date('2026-12-11T14:25:23Z');
		const log = readFileSync(new URL('fixtures/worker-logs/zai-429.log', import.meta.url), 'utf8');
		expect(resumeAt({ notices: [notice('14:50')], log, endedAt })).toEqual(
			new Date('2026-12-11T15:15:00Z')
		);
		expect(resumeAt({ notices: [], log, endedAt })).toEqual(new Date('2026-12-11T15:10:30Z'));
		expect(resumeAt({ notices: [], log: '', endedAt })).toEqual(new Date('2026-12-11T19:50:23Z'));
	});

	test('a stale notice gives way to a 429 time in the log', () => {
		const endedAt = new Date('2026-12-11T14:50:00Z');
		const log = readFileSync(new URL('fixtures/worker-logs/zai-429.log', import.meta.url), 'utf8');
		expect(resumeAt({ notices: [notice('14:45')], log, endedAt })).toEqual(
			new Date('2026-12-11T15:10:30Z')
		);
	});
});

describe('footerRunId: the run that opened an agent PR', () => {
	test("reads the id from gh-aw's footer (PR #7)", () => {
		const body =
			'Adds Polish.\n\nCloses #6\n\n<!-- gh-aw-agentic-workflow: Issue worker, engine: claude, model: glm-5.4, id: 48690808015, workflow_id: issue-worker, run: https://github.com/valentinkorzun/zditm-live/actions/runs/48690808015 -->';
		expect(footerRunId(body)).toBe(48690808015);
	});

	test('a body without the footer names no run', () => {
		expect(footerRunId('Closes #6')).toBeNull();
		expect(footerRunId(null)).toBeNull();
	});
});

/** An issue the owner labelled agent (run.ts reads the labeller and their permission). */
const issue = (number: number, created = '2026-12-11T10:00:00Z', labels = ['agent']): RawIssue => ({
	number,
	created_at: created,
	labels: labels.map((name) => ({ name })),
	timelineItems: {
		nodes: [
			{
				createdAt: created,
				actor: { __typename: 'User', login: 'valentinkorzun' },
				label: { name: 'agent' }
			}
		]
	},
	labellerPermission: 'admin'
});

const run = (id: number, issueNumber: number, over: Partial<WorkerRun> = {}): WorkerRun => ({
	id,
	display_title: `Issue worker #${issueNumber}`,
	status: 'completed',
	run_attempt: 1,
	created_at: '2026-12-11T14:12:00Z',
	updated_at: '2026-12-11T14:25:23Z',
	...over
});

describe('rerunCandidates: the newest run of each stuck agent issue', () => {
	test('an open agent issue without an open PR: its newest run', () => {
		const runs = [run(1, 14, { created_at: '2026-12-11T13:43:00Z' }), run(2, 14)];
		expect(rerunCandidates({ issues: [issue(14)], openPrIssues: [], runs })).toEqual([
			{ issue: 14, run: runs[1] }
		]);
	});

	test('any worker run queued or in progress: no candidates at all', () => {
		const runs = [run(2, 14), run(3, 15, { status: 'in_progress' })];
		expect(rerunCandidates({ issues: [issue(14)], openPrIssues: [], runs })).toEqual([]);
	});

	test('an issue an open agent PR closes is not stuck', () => {
		expect(
			rerunCandidates({ issues: [issue(14)], openPrIssues: [14], runs: [run(2, 14)] })
		).toEqual([]);
	});

	test('an issue without the label agent, or a pull request, is left alone', () => {
		const pr = { ...issue(16), pull_request: {} };
		const runs = [run(2, 15), run(3, 16)];
		expect(
			rerunCandidates({ issues: [issue(15, undefined, ['ci']), pr], openPrIssues: [], runs })
		).toEqual([]);
	});

	test('an issue a bot labelled agent is not stuck: only the owner starts agent work', () => {
		const byApp: RawIssue = {
			...issue(14),
			timelineItems: {
				nodes: [
					{
						createdAt: '2026-12-11T10:00:00Z',
						actor: { __typename: 'Bot', login: 'zditm-live-agents' },
						label: { name: 'agent' }
					}
				]
			},
			labellerPermission: undefined
		};
		const unread: RawIssue = { ...issue(15), timelineItems: undefined };
		const runs = [run(2, 14), run(3, 15)];
		expect(rerunCandidates({ issues: [byApp, unread], openPrIssues: [], runs })).toEqual([]);
	});

	test('a run on its third attempt is not re-run again', () => {
		expect(
			rerunCandidates({
				issues: [issue(14)],
				openPrIssues: [],
				runs: [run(2, 14, { run_attempt: 3 })]
			})
		).toEqual([]);
	});

	test('an issue with no worker run has nothing to re-run', () => {
		expect(rerunCandidates({ issues: [issue(14)], openPrIssues: [], runs: [] })).toEqual([]);
	});

	test('the oldest issue comes first', () => {
		const runs = [run(2, 14), run(3, 9)];
		const issues = [issue(14, '2026-12-11T12:00:00Z'), issue(9, '2026-12-10T12:00:00Z')];
		expect(rerunCandidates({ issues, openPrIssues: [], runs }).map((c) => c.issue)).toEqual([
			9, 14
		]);
	});
});

describe('pickRerun: one run per pass, only after the run reset time', () => {
	const reset = new Date('2026-12-11T14:45:30Z');
	const after = new Date('2026-12-11T14:46:00Z');
	const stuck = (outcome: 'quota-skipped' | 'zai-429' | 'other', id = 2, n = 14, at = reset) => ({
		issue: n,
		run: run(id, n),
		outcome,
		resumeAt: at
	});

	test('a run that died on 429, after its reset: re-run it', () => {
		expect(pickRerun({ candidates: [stuck('zai-429')], footerRunIds: [], now: after })).toEqual({
			issue: 14,
			runId: 2,
			reason:
				'Issue worker #14 (run 2, attempt 1) stopped on the z.ai quota (zai-429); it could run again from 2026-12-11 14:45 UTC (reset plus margin).'
		});
	});

	test('a quota-skipped run is re-run too', () => {
		expect(
			pickRerun({ candidates: [stuck('quota-skipped')], footerRunIds: [], now: after })?.runId
		).toBe(2);
	});

	test('before the reset time: nothing', () => {
		const before = new Date('2026-12-11T14:45:00Z');
		expect(pickRerun({ candidates: [stuck('zai-429')], footerRunIds: [], now: before })).toBeNull();
	});

	test('a run that failed for another reason: nothing', () => {
		expect(pickRerun({ candidates: [stuck('other')], footerRunIds: [], now: after })).toBeNull();
	});

	test('a run named in an agent PR footer already sent its PR: nothing', () => {
		expect(pickRerun({ candidates: [stuck('zai-429')], footerRunIds: [2], now: after })).toBeNull();
	});

	test('the first qualifying candidate wins, the rest wait for the next pass', () => {
		const later = new Date('2026-12-11T16:00:00Z');
		const candidates = [
			stuck('other', 1, 9),
			stuck('quota-skipped', 2, 14, later),
			stuck('zai-429', 3, 15),
			stuck('zai-429', 4, 16)
		];
		expect(pickRerun({ candidates, footerRunIds: [], now: after })?.issue).toBe(15);
	});
});

const log = (name: string) =>
	readFileSync(new URL(`fixtures/worker-logs/${name}`, import.meta.url), 'utf8');

const quotaNotice = {
	title: 'z.ai quota',
	message: '5-hour quota 85% used, this agent stops at 80%; resets at 14:45 UTC; run skipped'
};

describe('classifyRun: why a worker run did not finish (zai-quota-gate 6)', () => {
	test('agent job skipped after the quota notice: quota-skipped', () => {
		expect(classifyRun({ agentJob: 'skipped', notices: [quotaNotice], agentLog: '' })).toBe(
			'quota-skipped'
		);
	});

	test('agent job skipped by the issue check: other', () => {
		const notice = { title: 'Issue check', message: 'issue #14 is closed; run skipped' };
		expect(classifyRun({ agentJob: 'skipped', notices: [notice], agentLog: '' })).toBe('other');
	});

	test('agent job failed on z.ai 429 (run 48799868941): zai-429', () => {
		expect(classifyRun({ agentJob: 'failure', notices: [], agentLog: log('zai-429.log') })).toBe(
			'zai-429'
		);
	});

	test('agent job failed for another reason: other', () => {
		expect(
			classifyRun({ agentJob: 'failure', notices: [], agentLog: log('other-failure.log') })
		).toBe('other');
	});

	test('agent job succeeded: other, even if a 429 appears in its log', () => {
		expect(classifyRun({ agentJob: 'success', notices: [], agentLog: log('zai-429.log') })).toBe(
			'other'
		);
	});

	test('a 429 notice text written by the agent itself does not make a skip', () => {
		expect(classifyRun({ agentJob: 'failure', notices: [quotaNotice], agentLog: '' })).toBe(
			'other'
		);
	});
});
