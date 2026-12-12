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
		inlangProblem: '',
		ownerHold: false,
		fixAttempts: 0,
		fixPending: false,
		fixAnswer: null,
		fixerRefused: false,
		fixerRetryAt: '',
		fixerQuotaHold: '',
		threatProblem: '',
		filesProblem: '',
		testsProblem: '',
		wakeTimes: {},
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

describe('decide: fixable agent pull requests are fixed in their own branch (change pr-fixer)', () => {
	test('reviewer asks for changes: keep the PR, ask the fixer with its reason', () => {
		expect(decide(facts({ verdict: 'changes', verdictReason: 'Missing test.' }))).toEqual({
			kind: 'request-fix',
			reason: 'The PR reviewer asked for changes: Missing test.'
		});
	});

	test('Verify fails: ask the fixer with a link to the run', () => {
		expect(decide(facts({ verify: 'failure' }))).toEqual({
			kind: 'request-fix',
			reason: 'Verify failed: https://github.com/o/r/actions/runs/1'
		});
	});

	test('conflict with main: ask the fixer to merge main', () => {
		expect(decide(facts({ conflicts: true }))).toEqual({
			kind: 'request-fix',
			reason: 'It conflicts with main.'
		});
	});

	test('one attempt spent: the second one is asked for', () => {
		expect(decide(facts({ verify: 'failure', fixAttempts: 1 })).kind).toBe('request-fix');
	});

	test("the issue's earlier closed PRs do not spend fix attempts", () => {
		expect(decide(facts({ verify: 'failure', closedAttempts: 1 })).kind).toBe('request-fix');
	});

	test('a request for this head is still worked on: wait, no second fixer', () => {
		expect(decide(facts({ verdict: 'changes', fixAttempts: 1, fixPending: true }))).toEqual({
			kind: 'wait',
			reason: 'The PR fixer is working on this head.'
		});
	});

	test('the fixer is refused: wait, naming the time of the next try', () => {
		const f = facts({ verify: 'failure', fixerRefused: true, fixerRetryAt: '12:50' });
		expect(decide(f)).toEqual({
			kind: 'wait',
			reason: 'The PR fixer failed twice in a row within minutes; next try at 12:50 UTC.'
		});
	});

	test('a quota hole holds the fixer, so it spends no attempt', () => {
		const fixerQuotaHold =
			'The z.ai quota skipped the PR fixer for x (run 21); the gate asks again after 15:10 UTC.';
		expect(decide(facts({ verify: 'failure', fixerQuotaHold }))).toEqual({
			kind: 'wait',
			reason: fixerQuotaHold
		});
	});

	test('forbidden paths still close and redo: a fix would touch the forbidden file', () => {
		expect(decide(facts({ files: ['src/a.ts', 'package.json', 'AGENTS.md'] }))).toEqual({
			kind: 'send-back',
			reason: 'It changes files agents may not change: package.json, AGENTS.md'
		});
	});
});

describe('decide: the inlang settings are checked in code (change close-h1-h2, H2)', () => {
	const problem =
		'project.inlang/settings.json has a "modules" key: the inlang SDK would fetch and run that code.';

	test('settings with a module go back as a forbidden file does, even when approved and green', () => {
		const f = facts({ files: ['project.inlang/settings.json'], inlangProblem: problem });
		expect(decide(f)).toEqual({ kind: 'send-back', reason: problem });
	});

	test("on the issue's last attempt they give the issue up", () => {
		const f = facts({ inlangProblem: problem, closedAttempts: 1 });
		expect(decide(f)).toEqual({ kind: 'give-up', reason: problem });
	});

	test('it comes before the fix path: a fixer would not be asked to edit the settings', () => {
		const f = facts({ inlangProblem: problem, verdict: 'changes', verdictReason: 'x' });
		expect(decide(f).kind).toBe('send-back');
	});
});

describe('decide: fix attempts are bounded, then the owner has the PR (change pr-fixer)', () => {
	test('the defect is still there after two attempts: hand it to the owner, no third', () => {
		const f = facts({ verdict: 'changes', verdictReason: 'Still no test.', fixAttempts: 2 });
		expect(decide(f)).toEqual({
			kind: 'hand-to-owner',
			reason:
				'The PR reviewer asked for changes: Still no test. It is still there after 2 fix attempts.'
		});
	});

	test("the fixer's no fix for this head: hand it to the owner with the fixer's reason", () => {
		const fixAnswer = { outcome: 'no-fix' as const, head: 'x', cause: 'it changes the purpose' };
		expect(decide(facts({ verdict: 'changes', fixAttempts: 1, fixAnswer }))).toEqual({
			kind: 'hand-to-owner',
			reason: 'The PR fixer found no fix: it changes the purpose'
		});
	});

	test('a pushed fix that did not move the head counts as spent, not as no fix', () => {
		const fixAnswer = { outcome: 'fixed' as const, head: 'x', cause: 'c' };
		expect(decide(facts({ verify: 'failure', fixAttempts: 1, fixAnswer })).kind).toBe(
			'request-fix'
		);
	});

	test('a labelled PR is left alone: no merge, update, review, fix or close', () => {
		const variants: Partial<PrFacts>[] = [
			{},
			{ verdict: 'none' },
			{ behindMain: true },
			{ verify: 'failure' },
			{ verdict: 'reject' },
			{ files: ['package.json'] },
			{ issueProblem: 'It closes no issue.' }
		];
		for (const v of variants) {
			expect(decide(facts({ ...v, ownerHold: true }))).toEqual({
				kind: 'wait',
				reason: 'The owner has this PR (label agent-needs-owner).'
			});
		}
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
		expect(decide(facts({ files: ['package.json'], closedAttempts: 1 }))).toEqual({
			kind: 'give-up',
			reason: 'It changes files agents may not change: package.json'
		});
	});

	test('the first PR of an issue to be closed: send back', () => {
		expect(decide(facts({ files: ['package.json'], closedAttempts: 0 })).kind).toBe('send-back');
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

	test("the reviewer's hold does not hold the fixer: a failed Verify still goes to it", () => {
		expect(decide(facts({ verify: 'failure', verdict: 'none', quotaHold })).kind).toBe(
			'request-fix'
		);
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

describe('decide: a wait with a known end carries it, for the alarm (gate-alarm-and-checks, 1)', () => {
	const T = new Date('2026-12-12T12:40:00Z');

	test('a refused reviewer waits until its retry time', () => {
		const f = facts({
			verdict: 'none',
			reviewerRefused: true,
			reviewerRetryAt: '12:40',
			wakeTimes: { reviewerRetry: T }
		});
		expect(decide(f)).toMatchObject({ kind: 'wait', until: T });
	});

	test('a quota hold on the reviewer waits until the reset plus margin', () => {
		const f = facts({ verdict: 'none', quotaHold: 'held', wakeTimes: { quota: T } });
		expect(decide(f)).toEqual({ kind: 'wait', reason: 'held', until: T });
	});

	test('a pending fix waits until the request expires', () => {
		const f = facts({
			verdict: 'changes',
			fixAttempts: 1,
			fixPending: true,
			wakeTimes: { fixPending: T }
		});
		expect(decide(f)).toMatchObject({ kind: 'wait', until: T });
	});

	test('a refused fixer and a quota hold on the fixer wait until their times', () => {
		const refused = facts({
			verify: 'failure',
			fixerRefused: true,
			fixerRetryAt: '12:40',
			wakeTimes: { fixerRetry: T }
		});
		expect(decide(refused)).toMatchObject({ kind: 'wait', until: T });
		const held = facts({
			verify: 'failure',
			fixerQuotaHold: 'held',
			wakeTimes: { fixerQuota: T }
		});
		expect(decide(held)).toEqual({ kind: 'wait', reason: 'held', until: T });
	});

	test('a wait without a known end has no time', () => {
		expect(decide(facts({ verify: 'pending' }))).toEqual({
			kind: 'wait',
			reason: 'Verify is pending.'
		});
		expect(decide(facts({ verdict: 'none', reviewInProgress: true }))).not.toHaveProperty('until');
	});
});

describe('decide: what code cannot clear goes to the owner (gate-alarm-and-checks, 3 to 5)', () => {
	test('a threat-detection marker hands the PR to the owner, before any other check', () => {
		const f = facts({
			threatProblem: 'gh-aw threat detection could not finish.',
			issueProblem: 'x'
		});
		expect(decide(f)).toEqual({
			kind: 'hand-to-owner',
			reason: 'gh-aw threat detection could not finish.'
		});
	});

	test('a file list shorter than the PR hands it to the owner', () => {
		const f = facts({ filesProblem: 'GitHub lists 3000 of 3100 changed files.' });
		expect(decide(f)).toEqual({
			kind: 'hand-to-owner',
			reason: 'GitHub lists 3000 of 3100 changed files.'
		});
	});

	test('a PR that removes or renames tests goes to the owner, never merged', () => {
		const f = facts({ testsProblem: 'It removes tests: tests/config/a.spec.ts' });
		expect(decide(f)).toEqual({
			kind: 'hand-to-owner',
			reason: 'It removes tests: tests/config/a.spec.ts'
		});
	});

	test('a forbidden file still sends the PR back first', () => {
		const f = facts({ files: ['package.json'], testsProblem: 'It removes tests: x.spec.ts' });
		expect(decide(f).kind).toBe('send-back');
	});

	test('the owner label still wins: the PR waits', () => {
		const f = facts({ ownerHold: true, threatProblem: 'x' });
		expect(decide(f).kind).toBe('wait');
	});
});
