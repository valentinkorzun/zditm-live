import { describe, expect, test } from 'vitest';
import type { RawComment } from './facts.ts';
import { workerNoPr } from './markers.ts';
import type { RawIssue, WorkerRun } from './retry.ts';
import { noPrNotes, rerunStep, type RerunInput, type RunFacts } from './step.ts';

const ownerLabelled = {
	createdAt: '2026-12-11T10:00:00Z',
	actor: { __typename: 'User', login: 'valentinkorzun' },
	label: { name: 'agent' }
};
const issue = (number: number): RawIssue => ({
	number,
	created_at: '2026-12-11T10:00:00Z',
	labels: [{ name: 'agent' }],
	timelineItems: { nodes: [ownerLabelled] },
	labellerPermission: 'admin'
});
const run = (id: number, issueNumber: number, over: Partial<WorkerRun> = {}): WorkerRun => ({
	id,
	display_title: `Issue worker #${issueNumber}`,
	status: 'completed',
	run_attempt: 1,
	created_at: '2026-12-11T14:12:00Z',
	updated_at: '2026-12-11T14:20:00Z',
	...over
});
const quota: RunFacts = {
	agentJob: 'skipped',
	notices: [
		{
			title: 'z.ai quota',
			message: '5-hour quota 93% used, this agent stops at 90%; resets at 14:45 UTC; run skipped'
		}
	],
	agentLog: ''
};
const other: RunFacts = { agentJob: 'success', notices: [], agentLog: '' };

function input(over: Partial<RerunInput> & { facts?: Record<number, RunFacts> }): RerunInput {
	const { facts = {}, ...rest } = over;
	return {
		issues: [issue(14)],
		openPrIssues: [],
		runs: [run(2, 14)],
		footerRunIds: [],
		factsOf: (id) => facts[id] ?? other,
		now: new Date('2026-12-11T14:30:00Z'),
		...rest
	};
}

describe('rerunStep: the time the next re-run may start, for the alarm (gate-alarm-and-checks, 1)', () => {
	test('a quota-stopped run before its reset: no re-run, and the reset plus margin', () => {
		const step = rerunStep(input({ facts: { 2: quota } }));
		expect(step.call).toBeNull();
		expect(step.wakeAt).toEqual(new Date('2026-12-11T15:10:00Z'));
	});

	test('the earliest of several stopped runs', () => {
		const later: RunFacts = {
			...quota,
			notices: [{ title: 'z.ai quota', message: 'x; resets at 16:00 UTC; run skipped' }]
		};
		const step = rerunStep(
			input({
				issues: [issue(14), issue(15)],
				runs: [run(2, 14), run(3, 15)],
				facts: { 2: later, 3: quota }
			})
		);
		expect(step.wakeAt).toEqual(new Date('2026-12-11T15:10:00Z'));
	});

	test('a run that sent a PR, or ended for another reason, sets no time', () => {
		expect(rerunStep(input({ facts: { 2: quota }, footerRunIds: [2] })).wakeAt).toBeNull();
		expect(rerunStep(input({})).wakeAt).toBeNull();
	});
});

describe('rerunStep: worker runs that ended without a PR (gate-alarm-and-checks, reliability 4)', () => {
	test('a finished run with no PR and no quota stop is reported', () => {
		expect(rerunStep(input({})).noPr).toEqual([{ issue: 14, runId: 2 }]);
	});

	test('a run on its last attempt is reported, whatever stopped it', () => {
		const step = rerunStep(input({ runs: [run(2, 14, { run_attempt: 3 })], facts: { 2: quota } }));
		expect(step.noPr).toEqual([{ issue: 14, runId: 2 }]);
	});

	test('not reported: a quota stop the gate will re-run, a run that sent a PR, a run in progress', () => {
		expect(rerunStep(input({ facts: { 2: quota } })).noPr).toEqual([]);
		expect(rerunStep(input({ footerRunIds: [2] })).noPr).toEqual([]);
		expect(rerunStep(input({ runs: [run(2, 14, { status: 'in_progress' })] })).noPr).toEqual([]);
		expect(rerunStep(input({ openPrIssues: [14] })).noPr).toEqual([]);
	});
});

describe('rerunStep: only an issue the owner labelled agent is re-run (agent-label-owner-only)', () => {
	const byBot: RawIssue = {
		...issue(14),
		timelineItems: {
			nodes: [
				ownerLabelled,
				{
					createdAt: '2026-12-11T11:00:00Z',
					actor: { __typename: 'Bot', login: 'github-actions' },
					label: { name: 'agent' }
				}
			]
		}
	};

	test('a quota-stopped run of an issue a bot labelled: no re-run, no note, one line', () => {
		const step = rerunStep(
			input({ issues: [byBot], facts: { 2: quota }, now: new Date('2026-12-11T16:00:00Z') })
		);
		expect([step.call, step.noPr, step.wakeAt]).toEqual([null, [], null]);
		expect(step.lines).toContain(
			'Re-run: skipped: The label agent on #14 was added by github-actions (Bot), not by a person with write access; only the owner starts agent work.'
		);
	});

	test('the same run of an issue the owner labelled is re-run', () => {
		const step = rerunStep(input({ facts: { 2: quota }, now: new Date('2026-12-11T16:00:00Z') }));
		expect(step.call?.path).toBe('/actions/runs/2/rerun');
	});
});

describe('noPrNotes: one note per run on its issue', () => {
	const gate = (body: string): RawComment => ({
		user: { login: 'github-actions[bot]' },
		body,
		created_at: '2026-12-11T14:31:00Z'
	});

	test('a comment with the marker for the run', () => {
		const calls = noPrNotes([{ issue: 14, runId: 2 }], () => [], 'o/r');
		expect(calls).toEqual([
			{
				token: 'actions',
				method: 'POST',
				path: '/issues/14/comments',
				body: { body: workerNoPr(2, 'o/r') }
			}
		]);
		expect(workerNoPr(2, 'o/r')).toContain('https://github.com/o/r/actions/runs/2');
	});

	test('no second note for the same run; a forged marker by someone else does not count', () => {
		expect(noPrNotes([{ issue: 14, runId: 2 }], () => [gate(workerNoPr(2, 'o/r'))], 'o/r')).toEqual(
			[]
		);
		const forged = { ...gate(workerNoPr(2, 'o/r')), user: { login: 'someone' } };
		expect(noPrNotes([{ issue: 14, runId: 2 }], () => [forged], 'o/r')).toHaveLength(1);
	});

	test('a note for an older run does not stop the note for a newer one', () => {
		expect(
			noPrNotes([{ issue: 14, runId: 3 }], () => [gate(workerNoPr(2, 'o/r'))], 'o/r')
		).toHaveLength(1);
	});
});
