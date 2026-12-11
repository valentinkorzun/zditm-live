import { describe, expect, test } from 'vitest';
import { AGENT_AUTHOR, decide, isAgentPr, type PrFacts } from './decide.ts';

function facts(overrides: Partial<PrFacts>): PrFacts {
	return {
		files: ['src/routes/+page.svelte'],
		verify: 'success',
		verifyUrl: 'https://github.com/o/r/actions/runs/1',
		behindMain: false,
		conflicts: false,
		verdict: 'approve',
		verdictReason: '',
		reviewInProgress: false,
		reviewerRefused: false,
		reviewerRetryAt: '',
		closedAttempts: 0,
		issueProblem: '',
		reviewTries: 0,
		ownerNotified: false,
		quotaHold: '',
		coach: false,
		learnedProblem: '',
		...overrides
	};
}

describe('isAgentPr', () => {
	test('a PR by the agents App with the label agent is an agent PR', () => {
		expect(isAgentPr(AGENT_AUTHOR, ['agent'])).toBe(true);
	});

	test('a PR opened by a person is left alone, even with the label', () => {
		expect(isAgentPr('valentinkorzun', ['agent'])).toBe(false);
	});

	test('a PR by the App without the label is left alone', () => {
		expect(isAgentPr(AGENT_AUTHOR, [])).toBe(false);
	});
});

describe('decide: gate merges only fully checked agent pull requests', () => {
	test('all checks hold: merge', () => {
		expect(decide(facts({}))).toEqual({ kind: 'merge' });
	});

	test('pull request closes an issue the owner did not label: close it, never merge', () => {
		const issueProblem =
			'It closes #12, which has no label agent; an agent PR must close exactly one open issue labelled agent.';
		expect(decide(facts({ issueProblem }))).toEqual({ kind: 'send-back', reason: issueProblem });
	});

	test('an unchecked linked issue closes the PR before any other check', () => {
		const issueProblem =
			'It closes no issue; an agent PR must close exactly one open issue labelled agent.';
		const f = facts({ issueProblem, verify: 'pending', verdict: 'none', closedAttempts: 1 });
		expect(decide(f)).toEqual({ kind: 'send-back', reason: issueProblem });
	});

	test('no verdict on the current head: start the reviewer', () => {
		expect(decide(facts({ verdict: 'none' }))).toEqual({ kind: 'dispatch-review' });
	});

	test('no verdict and the reviewer refused: wait, naming the time of the next try', () => {
		expect(
			decide(facts({ verdict: 'none', reviewerRefused: true, reviewerRetryAt: '12:40' }))
		).toEqual({
			kind: 'wait',
			reason: 'The PR reviewer failed twice in a row within minutes; next try at 12:40 UTC.'
		});
	});

	test('a refused reviewer does not hold back a PR it already approved', () => {
		const f = facts({ verdict: 'approve', reviewerRefused: true, reviewerRetryAt: '12:40' });
		expect(decide(f)).toEqual({ kind: 'merge' });
	});

	test('no verdict on the current head while the reviewer runs: wait', () => {
		expect(decide(facts({ verdict: 'none', reviewInProgress: true })).kind).toBe('wait');
	});

	test('branch behind main: update it before anything is reviewed or merged', () => {
		expect(decide(facts({ behindMain: true }))).toEqual({ kind: 'update-branch' });
		expect(decide(facts({ behindMain: true, verdict: 'none' }))).toEqual({
			kind: 'update-branch'
		});
	});

	test.each(['pending', 'missing'] as const)('Verify %s: wait', (verify) => {
		expect(decide(facts({ verify })).kind).toBe('wait');
	});
});

describe('decide: failed agent pull requests go back to the issue-worker', () => {
	test('reviewer asks for changes: send back with its reason', () => {
		expect(decide(facts({ verdict: 'changes', verdictReason: 'Missing test.' }))).toEqual({
			kind: 'send-back',
			reason: 'The PR reviewer asked for changes: Missing test.'
		});
	});

	test('Verify fails: send back with a link to the run', () => {
		expect(decide(facts({ verify: 'failure' }))).toEqual({
			kind: 'send-back',
			reason: 'Verify failed: https://github.com/o/r/actions/runs/1'
		});
	});

	test('forbidden paths: send back with the list, even when everything else holds', () => {
		expect(decide(facts({ files: ['src/a.ts', 'package.json', 'AGENTS.md'] }))).toEqual({
			kind: 'send-back',
			reason: 'It changes files agents may not change: package.json, AGENTS.md'
		});
	});

	test('conflict with main: send back', () => {
		expect(decide(facts({ conflicts: true }))).toEqual({
			kind: 'send-back',
			reason: 'It conflicts with main.'
		});
	});
});

describe('decide: agents give up instead of looping', () => {
	test('reviewer rejects: give up with its reason', () => {
		expect(decide(facts({ verdict: 'reject', verdictReason: 'Reject: wrong approach.' }))).toEqual({
			kind: 'give-up',
			reason: 'The PR reviewer rejected it: Reject: wrong approach.'
		});
	});

	test('the second PR of an issue to be closed: give up instead of sending back', () => {
		expect(decide(facts({ verify: 'failure', closedAttempts: 1 }))).toEqual({
			kind: 'give-up',
			reason: 'Verify failed: https://github.com/o/r/actions/runs/1'
		});
	});

	test('the first PR of an issue to be closed: send back', () => {
		expect(decide(facts({ verify: 'failure', closedAttempts: 0 })).kind).toBe('send-back');
	});
});

describe('decide: gate stops after two reviews of one head without a verdict', () => {
	test('one try without a verdict: dispatch the reviewer again', () => {
		expect(decide(facts({ verdict: 'none', reviewTries: 1 }))).toEqual({ kind: 'dispatch-review' });
	});

	test('reviewer ends twice without a verdict: wait for the owner, no third dispatch', () => {
		expect(decide(facts({ verdict: 'none', reviewTries: 2 }))).toEqual({
			kind: 'wait',
			reason: 'The PR reviewer gave no verdict on this head in 2 tries; the owner decides.',
			needsOwner: true
		});
	});

	test('a verdict on the head lifts the stop', () => {
		expect(decide(facts({ verdict: 'approve', reviewTries: 2 }))).toEqual({ kind: 'merge' });
	});

	test('a running reviewer is still waited for, not reported to the owner', () => {
		const f = facts({ verdict: 'none', reviewTries: 2, reviewInProgress: true });
		expect(decide(f)).toEqual({ kind: 'wait', reason: 'The PR reviewer is running.' });
	});
});

describe('decide: the gate holds the reviewer during a quota hole (zai-quota-gate 5)', () => {
	const quotaHold =
		'The z.ai quota is 95% used; the reviewer stops at 90%. It resets at 14:45 UTC.';

	test('where it would dispatch the reviewer, it waits with the quota reason', () => {
		expect(decide(facts({ verdict: 'none', quotaHold }))).toEqual({
			kind: 'wait',
			reason: quotaHold
		});
	});

	test('a second try is held too, so the hole does not spend it', () => {
		expect(decide(facts({ verdict: 'none', reviewTries: 1, quotaHold }))).toEqual({
			kind: 'wait',
			reason: quotaHold
		});
	});

	test('the hold changes nothing else: a PR with a verdict still merges', () => {
		expect(decide(facts({ verdict: 'approve', quotaHold }))).toEqual({ kind: 'merge' });
	});

	test('a failed Verify still goes back to the worker', () => {
		expect(decide(facts({ verify: 'failure', verdict: 'none', quotaHold })).kind).toBe('send-back');
	});
});

describe('decide: a proven coach PR is checked and left to the owner (agent-coach design 5)', () => {
	/** A coach PR: no linked issue, no reviewer verdict, a test and a learned rule. */
	const coach = (overrides: Partial<PrFacts> = {}) =>
		facts({
			coach: true,
			files: ['tests/config/x.spec.ts', 'AGENTS.md'],
			issueProblem:
				'It closes no issue; an agent PR must close exactly one open issue labelled agent.',
			verdict: 'none',
			...overrides
		});

	test('no linked issue does not refuse it', () => {
		expect(['send-back', 'close', 'give-up']).not.toContain(decide(coach()).kind);
	});

	test('a forbidden file closes it with the reason', () => {
		const files = ['AGENTS.md', 'src/x.ts', '.claude/skills/x/SKILL.md'];
		expect(decide(coach({ files }))).toEqual({
			kind: 'close',
			reason: 'It changes files the coach may not change: src/x.ts, .claude/skills/x/SKILL.md'
		});
	});

	test('a learned-block problem closes it with the reason', () => {
		const learnedProblem = 'It changes AGENTS.md outside the learned block.';
		expect(decide(coach({ learnedProblem }))).toEqual({ kind: 'close', reason: learnedProblem });
	});

	test('a failed Verify closes it', () => {
		expect(decide(coach({ verify: 'failure' }))).toEqual({
			kind: 'close',
			reason: 'Verify failed: https://github.com/o/r/actions/runs/1'
		});
	});

	test.each(['pending', 'missing'] as const)('Verify %s: wait', (verify) => {
		expect(decide(coach({ verify }))).toEqual({ kind: 'wait', reason: `Verify is ${verify}.` });
	});

	test('all checks hold: wait for the owner, never merge and never a reviewer', () => {
		expect(decide(coach())).toEqual({
			kind: 'wait',
			reason:
				'It passed the origin, path, learned-block and Verify checks; only the owner merges a coach PR.',
			needsOwner: true
		});
	});

	test('nothing a coach PR can carry makes the gate merge, update or dispatch a review', () => {
		const variants: Partial<PrFacts>[] = [
			{ verdict: 'approve' },
			{ verdict: 'approve', issueProblem: '' },
			{ behindMain: true },
			{ conflicts: true },
			{ reviewTries: 2 },
			{ files: ['tests/a.spec.ts'] }
		];
		for (const v of variants) {
			expect(['merge', 'dispatch-review', 'update-branch']).not.toContain(decide(coach(v)).kind);
		}
	});

	test("a PR not proven the coach's that changes AGENTS.md gets the forbidden-files path", () => {
		expect(decide(facts({ files: ['src/a.ts', 'AGENTS.md'] }))).toEqual({
			kind: 'send-back',
			reason: 'It changes files agents may not change: AGENTS.md'
		});
	});
});
