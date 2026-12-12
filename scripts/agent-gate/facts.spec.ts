import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { AGENT_AUTHOR, decide } from './decide.ts';
import { fixRequested } from './markers.ts';
import {
	fixerRunName,
	gatherFacts,
	reviewerRefusal,
	reviewerRunFinished,
	reviewerRunName,
	VERIFY_CHECK,
	type Raw,
	type RawCheckRun,
	type RawClosingIssue,
	type RawClosedPr,
	type RawComment,
	type RawReview,
	type RawRun
} from './facts.ts';

const HEAD = 'bbb2222';
const RUN_URL = 'https://github.com/o/r/actions/runs/1/job/2';

function verifyRun(overrides: Partial<RawCheckRun> = {}): RawCheckRun {
	return {
		name: VERIFY_CHECK,
		status: 'completed',
		conclusion: 'success',
		html_url: RUN_URL,
		app: { slug: 'github-actions' },
		...overrides
	};
}

function review(overrides: Partial<RawReview> = {}): RawReview {
	return {
		user: { login: 'github-actions[bot]' },
		state: 'APPROVED',
		commit_id: HEAD,
		body: 'Tests cover the change.',
		submitted_at: '2026-12-11T10:00:00Z',
		...overrides
	};
}

const NOW = new Date('2026-12-11T12:00:00Z');

/** A finished PR reviewer run that ran `minutes` and ended at `end` (ISO), after a minute queued. */
function reviewerRun(end: string, minutes: number, overrides: Partial<RawRun> = {}): RawRun {
	const started = new Date(Date.parse(end) - minutes * 60_000);
	return {
		status: 'completed',
		conclusion: 'failure',
		created_at: new Date(started.getTime() - 60_000).toISOString(),
		run_started_at: started.toISOString(),
		updated_at: end,
		...overrides
	};
}

/** An issue the PR closes, as GitHub's `closingIssuesReferences` lists it (GraphQL). */
function closing(number: number, overrides: Partial<RawClosingIssue> = {}): RawClosingIssue {
	return { number, state: 'OPEN', labels: { nodes: [{ name: 'agent' }] }, ...overrides };
}

function closedPr(overrides: Partial<RawClosedPr> = {}): RawClosedPr {
	return {
		number: 3,
		closingIssues: [12],
		merged_at: null,
		user: { login: AGENT_AUTHOR },
		labels: [{ name: 'agent' }],
		...overrides
	};
}

/** The gate's marker that it dispatched the reviewer for `sha` (design decision 14). */
function marker(sha: string, at: string, n = 1, login = 'github-actions[bot]'): RawComment {
	return {
		user: { login },
		body: `Agent PR gate: reviewer dispatched for ${sha} (try ${n} of 2)`,
		created_at: at
	};
}

function raw(overrides: Partial<Raw> = {}): Raw {
	return {
		pr: {
			number: 5,
			body: 'Adds Polish.\n\nCloses #12',
			head: { sha: HEAD },
			mergeable: true,
			changed_files: 1
		},
		closingIssues: [closing(12)],
		files: [{ filename: 'messages/pl.json' }],
		checkRuns: [verifyRun()],
		behindBy: 0,
		reviews: [review()],
		reviewerRuns: [],
		closedPrs: [],
		quotaSkips: [],
		// the gate asked for this head before the default review (10:00) was submitted
		comments: [marker(HEAD, '2026-12-11T09:50:00Z')],
		...overrides
	};
}

function factsOf(r: Raw, now: Date = NOW) {
	const gathered = gatherFacts(r, now);
	if (gathered.kind !== 'facts') throw new Error(`expected facts, got: ${gathered.reason}`);
	return gathered;
}

describe("gatherFacts: linked issue from GitHub's closing references", () => {
	test('exactly one open issue labelled agent: that is the linked issue', () => {
		const gathered = factsOf(raw());
		expect([gathered.issue, gathered.facts.issueProblem]).toEqual([12, '']);
	});

	test('the body text is not read: only the closing references count', () => {
		const r = raw({ pr: { ...raw().pr, body: 'see closes #42 later\nCloses #6' } });
		expect(factsOf(r).issue).toBe(12);
	});

	test('a PR that closes no issue has no linked issue', () => {
		const gathered = factsOf(raw({ closingIssues: [] }));
		expect([gathered.issue, gathered.facts.issueProblem]).toEqual([
			null,
			'It closes no issue; an agent PR must close exactly one open issue labelled agent.'
		]);
	});

	test('a PR that closes two issues has no linked issue', () => {
		const gathered = factsOf(raw({ closingIssues: [closing(12), closing(13)] }));
		expect([gathered.issue, gathered.facts.issueProblem]).toEqual([
			null,
			'It closes #12, #13; an agent PR must close exactly one open issue labelled agent.'
		]);
	});

	test('a closed issue is not a linked issue', () => {
		const gathered = factsOf(raw({ closingIssues: [closing(12, { state: 'CLOSED' })] }));
		expect([gathered.issue, gathered.facts.issueProblem]).toEqual([
			null,
			'It closes #12, which is closed; an agent PR must close exactly one open issue labelled agent.'
		]);
	});

	test('an issue without the label agent is not a linked issue', () => {
		const r = raw({ closingIssues: [closing(12, { labels: { nodes: [{ name: 'bug' }] } })] });
		const gathered = factsOf(r);
		expect([gathered.issue, gathered.facts.issueProblem]).toEqual([
			null,
			'It closes #12, which has no label agent; an agent PR must close exactly one open issue labelled agent.'
		]);
	});
});

describe('gatherFacts', () => {
	test('a clean, approved, up-to-date PR', () => {
		expect(factsOf(raw())).toEqual({
			kind: 'facts',
			issue: 12,
			earlierAttempts: [],
			lastReviewSkipped: false,
			fixHeads: [],
			lastFixSkipped: false,
			facts: {
				fixAttempts: 0,
				fixPending: false,
				fixAnswer: null,
				fixerRefused: false,
				fixerRetryAt: '',
				fixerQuotaHold: '',
				ownerHold: false,
				files: ['messages/pl.json'],
				verify: 'success',
				verifyUrl: RUN_URL,
				behindMain: false,
				conflicts: false,
				verdict: 'approve',
				verdictReason: 'Tests cover the change.',
				reviewInProgress: false,
				reviewerRefused: false,
				reviewerRetryAt: '',
				closedAttempts: 0,
				issueProblem: '',
				reviewTries: 1,
				ownerNotified: false,
				quotaHold: '',
				coach: false,
				learnedProblem: '',
				inlangProblem: '',
				threatProblem: '',
				filesProblem: '',
				testsProblem: '',
				wakeTimes: {}
			}
		});
	});

	test('a renamed file counts under its old path too', () => {
		const r = raw({ files: [{ filename: 'src/x.ts', previous_filename: 'package.json' }] });
		expect(factsOf(r).facts.files).toEqual(['src/x.ts', 'package.json']);
	});

	test('GitHub still computing mergeability: no facts yet', () => {
		const r = raw({ pr: { ...raw().pr, mergeable: null } });
		expect(gatherFacts(r).kind).toBe('unknown');
	});

	test('not mergeable means it conflicts with main', () => {
		const r = raw({ pr: { ...raw().pr, mergeable: false } });
		expect(factsOf(r).facts.conflicts).toBe(true);
	});

	test('commits on main the head lacks: behind main', () => {
		expect(factsOf(raw({ behindBy: 3 })).facts.behindMain).toBe(true);
	});
});

describe('gatherFacts: Verify', () => {
	const verifyOf = (checkRuns: RawCheckRun[]) => factsOf(raw({ checkRuns })).facts.verify;

	test('no Verify run on the head: missing', () => {
		expect(verifyOf([])).toBe('missing');
	});

	test('queued or running: pending', () => {
		expect(verifyOf([verifyRun({ status: 'queued', conclusion: null })])).toBe('pending');
		expect(verifyOf([verifyRun({ status: 'in_progress', conclusion: null })])).toBe('pending');
	});

	test('failed or cancelled: failure, with the link to the run', () => {
		expect(verifyOf([verifyRun({ conclusion: 'failure' })])).toBe('failure');
		expect(verifyOf([verifyRun({ conclusion: 'cancelled' })])).toBe('failure');
	});

	test('other checks and a same-named check from another app are ignored', () => {
		const runs = [
			verifyRun({ name: 'Workers Builds: zditm-live', conclusion: 'failure' }),
			verifyRun({ app: { slug: 'someone-else' } })
		];
		expect(verifyOf(runs)).toBe('missing');
	});

	test('VERIFY_CHECK is the name of the CI job required on main', () => {
		const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
		expect(ci).toContain(`name: ${VERIFY_CHECK}\n`);
	});
});

describe('gatherFacts: verdict', () => {
	test('changes: the reason is the review body', () => {
		const r = raw({ reviews: [review({ state: 'CHANGES_REQUESTED', body: 'No test for pl.' })] });
		const { facts } = factsOf(r);
		expect([facts.verdict, facts.verdictReason]).toEqual(['changes', 'No test for pl.']);
	});

	test('a verdict on an older head: none, no reason', () => {
		const { facts } = factsOf(raw({ reviews: [review({ commit_id: 'aaa1111' })] }));
		expect([facts.verdict, facts.verdictReason]).toEqual(['none', '']);
	});

	test('a PR reviewer run queued or running: review in progress', () => {
		const r = raw({
			reviews: [],
			reviewerRuns: [
				reviewerRun('2026-12-11T11:50:00Z', 1, { status: 'queued', conclusion: null }),
				reviewerRun('2026-12-11T11:00:00Z', 5, { conclusion: 'success' })
			]
		});
		expect(factsOf(r).facts.reviewInProgress).toBe(true);
	});

	test('all PR reviewer runs finished: no review in progress', () => {
		const r = raw({
			reviews: [],
			reviewerRuns: [reviewerRun('2026-12-11T11:00:00Z', 5, { conclusion: 'success' })]
		});
		expect(factsOf(r).facts.reviewInProgress).toBe(false);
	});
});

describe('reviewerRefusal: gate stops restarting a refused reviewer', () => {
	test('provider refuses the reviewer: the last two runs failed fast, the newer 20 minutes ago', () => {
		const runs = [reviewerRun('2026-12-11T11:40:00Z', 3), reviewerRun('2026-12-11T11:30:00Z', 2)];
		expect(reviewerRefusal(runs, NOW)).toEqual({
			refused: true,
			retryAt: '12:40',
			at: new Date('2026-12-11T12:40:00Z')
		});
	});

	test('an hour has passed since the newer failure: not refused', () => {
		const runs = [reviewerRun('2026-12-11T10:50:00Z', 3), reviewerRun('2026-12-11T10:40:00Z', 2)];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('exactly an hour after the newer failure: not refused', () => {
		const runs = [reviewerRun('2026-12-11T11:00:00Z', 3), reviewerRun('2026-12-11T10:50:00Z', 2)];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('a slow failure among the last two: not refused', () => {
		const runs = [reviewerRun('2026-12-11T11:40:00Z', 3), reviewerRun('2026-12-11T11:30:00Z', 9)];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('the newer failure is the slow one: not refused', () => {
		const runs = [reviewerRun('2026-12-11T11:40:00Z', 9), reviewerRun('2026-12-11T11:30:00Z', 3)];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('a failure of exactly 8 minutes is not fast', () => {
		const runs = [reviewerRun('2026-12-11T11:40:00Z', 8), reviewerRun('2026-12-11T11:30:00Z', 3)];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('time spent queued does not count: a long queue before a fast failure is still fast', () => {
		const queued = (end: string) =>
			reviewerRun(end, 3, { created_at: new Date(Date.parse(end) - 30 * 60_000).toISOString() });
		const runs = [queued('2026-12-11T11:40:00Z'), queued('2026-12-11T11:30:00Z')];
		expect(reviewerRefusal(runs, NOW).refused).toBe(true);
	});

	test('without run_started_at the run is timed from created_at', () => {
		const runs = [
			reviewerRun('2026-12-11T11:40:00Z', 3, { run_started_at: undefined }),
			reviewerRun('2026-12-11T11:30:00Z', 9, { run_started_at: undefined })
		];
		// 3 + 1 minute queued = 4 minutes: fast; 9 + 1 = 10: slow
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
		runs[1] = reviewerRun('2026-12-11T11:30:00Z', 3, { run_started_at: undefined });
		expect(reviewerRefusal(runs, NOW).refused).toBe(true);
	});

	test('one fast failure only: not refused', () => {
		expect(reviewerRefusal([reviewerRun('2026-12-11T11:40:00Z', 3)], NOW).refused).toBe(false);
		expect(reviewerRefusal([], NOW)).toEqual({ refused: false, retryAt: '', at: null });
	});

	test('the newest run succeeded: not refused', () => {
		const runs = [
			reviewerRun('2026-12-11T11:45:00Z', 3, { conclusion: 'success' }),
			reviewerRun('2026-12-11T11:40:00Z', 3),
			reviewerRun('2026-12-11T11:30:00Z', 2)
		];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('the newest run is still running: not refused', () => {
		const runs = [
			reviewerRun('2026-12-11T11:58:00Z', 1, { status: 'in_progress', conclusion: null }),
			reviewerRun('2026-12-11T11:40:00Z', 3),
			reviewerRun('2026-12-11T11:30:00Z', 2)
		];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('the order of the list does not matter: the newest runs are found by time', () => {
		const runs = [
			reviewerRun('2026-12-11T11:30:00Z', 2),
			reviewerRun('2026-12-11T11:40:00Z', 3),
			reviewerRun('2026-12-11T11:45:00Z', 3, { conclusion: 'success' })
		];
		expect(reviewerRefusal(runs, NOW).refused).toBe(false);
	});

	test('gatherFacts reports the refusal and the retry time', () => {
		const runs = [reviewerRun('2026-12-11T11:40:00Z', 3), reviewerRun('2026-12-11T11:30:00Z', 2)];
		const { facts } = factsOf(raw({ reviews: [], reviewerRuns: runs }), NOW);
		expect([facts.reviewerRefused, facts.reviewerRetryAt]).toEqual([true, '12:40']);
	});
});

describe('gatherFacts: earlier attempts', () => {
	test('counts the issue’s closed unmerged agent PRs', () => {
		const r = raw({
			closedPrs: [
				closedPr({ number: 3 }),
				closedPr({ number: 4, merged_at: '2026-12-10T00:00:00Z' }),
				closedPr({ number: 6, closingIssues: [99] }),
				closedPr({ number: 7, user: { login: 'valentinkorzun' } }),
				closedPr({ number: 8, labels: [] }),
				closedPr({ number: 5 })
			]
		});
		const gathered = factsOf(r);
		expect([gathered.facts.closedAttempts, gathered.earlierAttempts]).toEqual([1, [3]]);
	});

	test('a PR with no linked issue has no earlier attempts', () => {
		const r = raw({ closingIssues: [], closedPrs: [closedPr()] });
		const gathered = factsOf(r);
		expect([gathered.issue, gathered.facts.closedAttempts]).toEqual([null, 0]);
	});
});

describe("gatherFacts: a verdict counts only after the gate's marker for this head (design 3)", () => {
	test('PR #7: GitHub moved the approval of 6c1ff62 to be1fc61; no marker for be1fc61, so no verdict', () => {
		const head = 'be1fc61cbc26ae9f44c8d23d665473fd33b03675';
		const r = raw({
			pr: { ...raw().pr, number: 7, head: { sha: head } },
			comments: [marker('6c1ff6211363809da3ff71293533cacb80e1ad41', '2026-12-11T10:53:08Z')],
			reviews: [review({ commit_id: head, submitted_at: '2026-12-11T11:11:41Z' })]
		});
		const { facts } = factsOf(r);
		expect([facts.verdict, facts.verdictReason]).toEqual(['none', '']);
		expect(decide(facts).kind).toBe('dispatch-review');
	});

	test('a marker for the head, then an approval on the head: approve', () => {
		const r = raw({
			comments: [marker(HEAD, '2026-12-11T09:50:00Z')],
			reviews: [review({ submitted_at: '2026-12-11T10:00:00Z' })]
		});
		expect(factsOf(r).facts.verdict).toBe('approve');
	});

	test('no marker for the head: no verdict', () => {
		expect(factsOf(raw({ comments: [] })).facts.verdict).toBe('none');
	});

	test('a review submitted before the newest marker for the head does not count', () => {
		const r = raw({
			comments: [marker(HEAD, '2026-12-11T09:00:00Z', 1), marker(HEAD, '2026-12-11T11:00:00Z', 2)],
			reviews: [review({ submitted_at: '2026-12-11T10:00:00Z' })]
		});
		expect(factsOf(r).facts.verdict).toBe('none');
	});

	test('changes and reject need the marker too', () => {
		const old = { submitted_at: '2026-12-11T09:00:00Z' };
		const late = [marker(HEAD, '2026-12-11T09:30:00Z')];
		const changes = review({ ...old, state: 'CHANGES_REQUESTED', body: 'No test.' });
		const reject = review({ ...old, state: 'CHANGES_REQUESTED', body: 'Reject: wrong.' });
		expect(factsOf(raw({ comments: late, reviews: [changes] })).facts.verdict).toBe('none');
		expect(factsOf(raw({ comments: late, reviews: [reject] })).facts.verdict).toBe('none');
	});

	test('a marker for the head written by someone else does not count', () => {
		const r = raw({ comments: [marker(HEAD, '2026-12-11T09:50:00Z', 1, 'someone')] });
		expect(factsOf(r).facts.verdict).toBe('none');
	});
});

describe("gatherFacts: the gate's review tries on the current head", () => {
	const GATE = 'github-actions[bot]';
	const note = (body: string, login = GATE): RawComment => ({
		user: { login },
		body,
		created_at: '2026-12-11T09:00:00Z'
	});
	const tried = (sha: string, n: number) =>
		note(`Agent PR gate: reviewer dispatched for ${sha} (try ${n} of 2)`);

	test("counts only the gate's markers for the current head", () => {
		const comments = [
			tried(HEAD, 1),
			tried('aaa1111', 1),
			note(`Agent PR gate: reviewer dispatched for ${HEAD} (try 2 of 2)`, 'someone'),
			note('Please review again'),
			tried(HEAD, 2)
		];
		expect(factsOf(raw({ comments })).facts.reviewTries).toBe(2);
	});

	test('a new head starts with no tries', () => {
		const comments = [tried('aaa1111', 1), tried('aaa1111', 2)];
		expect(factsOf(raw({ comments })).facts.reviewTries).toBe(0);
	});

	test('the owner was told about this head only by the gate’s note for this head', () => {
		const told = (sha: string, login = GATE) =>
			note(
				`Agent PR gate: no reviewer verdict for ${sha} after 2 tries; this PR needs the owner. x`,
				login
			);
		expect(factsOf(raw({ comments: [told(HEAD)] })).facts.ownerNotified).toBe(true);
		expect(factsOf(raw({ comments: [told('aaa1111')] })).facts.ownerNotified).toBe(false);
		expect(factsOf(raw({ comments: [told(HEAD, 'someone')] })).facts.ownerNotified).toBe(false);
	});
});

describe('gatherFacts: a reviewer run the quota skipped is not a try (zai-quota-gate 5)', () => {
	const AT_1505 = new Date('2026-12-11T15:05:00Z'); // after the reset, inside the 25-minute margin
	const AT_1511 = new Date('2026-12-11T15:11:00Z'); // after the reset and the margin
	const notice = {
		title: 'z.ai quota',
		message: '5-hour quota 93% used, this agent stops at 90%; resets at 14:45 UTC; run skipped'
	};
	/** The gate's reviewer run for PR 5 and `head`, ended 14:20; `id` 7 unless given. */
	const gateRun = (overrides: Partial<RawRun> = {}): RawRun =>
		reviewerRun('2026-12-11T14:20:00Z', 1, {
			id: 7,
			conclusion: 'success',
			display_title: reviewerRunName(5, HEAD),
			triggering_actor: { login: 'github-actions[bot]' },
			...overrides
		});
	const skipped = (runId = 7, notices = [notice]) => ({ runId, notices });
	const comments = [marker(HEAD, '2026-12-11T14:18:00Z')];

	test('the run name the gate looks for', () => {
		expect(reviewerRunName(5, HEAD)).toBe('PR reviewer #5 bbb2222');
	});

	test('inside the margin after the reset: no try counted, and the gate holds until then', () => {
		const r = raw({ comments, reviews: [], reviewerRuns: [gateRun()], quotaSkips: [skipped()] });
		const { facts } = factsOf(r, AT_1505);
		expect(facts.reviewTries).toBe(0);
		expect(facts.quotaHold).toBe(
			'The z.ai quota skipped the PR reviewer for bbb2222 (run 7); the gate dispatches again after 15:10 UTC.'
		);
		expect(decide(facts)).toEqual({
			kind: 'wait',
			reason: facts.quotaHold,
			until: new Date('2026-12-11T15:10:00Z')
		});
	});

	test('after the reset and the margin: no try counted and no hold, so the gate dispatches try 1', () => {
		const r = raw({ comments, reviews: [], reviewerRuns: [gateRun()], quotaSkips: [skipped()] });
		const { facts } = factsOf(r, AT_1511);
		expect([facts.reviewTries, facts.quotaHold]).toEqual([0, '']);
		expect(decide(facts).kind).toBe('dispatch-review');
	});

	test('a skip without a reset time holds for 5 hours and the margin after the run ended', () => {
		const r = raw({
			comments,
			reviews: [],
			reviewerRuns: [gateRun()],
			quotaSkips: [skipped(7, [])]
		});
		expect(factsOf(r, new Date('2026-12-11T19:44:00Z')).facts.quotaHold).toContain('19:45 UTC');
		expect(factsOf(r, new Date('2026-12-11T19:46:00Z')).facts.quotaHold).toBe('');
	});

	test('a run the reviewer really ran counts as a try', () => {
		const r = raw({ comments, reviews: [], reviewerRuns: [gateRun()], quotaSkips: [] });
		expect(factsOf(r, AT_1511).facts.reviewTries).toBe(1);
	});

	test('a skipped run the owner started by hand does not change the count', () => {
		const run = gateRun({ triggering_actor: { login: 'the-owner' } });
		const r = raw({ comments, reviews: [], reviewerRuns: [run], quotaSkips: [skipped()] });
		const { facts } = factsOf(r, AT_1505);
		expect([facts.reviewTries, facts.quotaHold]).toEqual([1, '']);
	});

	test('a skipped run for another head or PR does not change the count', () => {
		const runs = [
			gateRun({ id: 7, display_title: reviewerRunName(5, 'aaa1111') }),
			gateRun({ id: 8, display_title: reviewerRunName(6, HEAD) })
		];
		const r = raw({
			comments,
			reviews: [],
			reviewerRuns: runs,
			quotaSkips: [skipped(7), skipped(8)]
		});
		expect(factsOf(r, AT_1505).facts.reviewTries).toBe(1);
	});

	test('a run still going is not subtracted', () => {
		const run = gateRun({ status: 'in_progress', conclusion: null });
		const r = raw({ comments, reviews: [], reviewerRuns: [run], quotaSkips: [skipped()] });
		expect(factsOf(r, AT_1505).facts.reviewTries).toBe(1);
	});

	test('a marker with the skip note counts as a try for its head', () => {
		const noted = {
			...marker(HEAD, '2026-12-11T15:12:00Z'),
			body: `Agent PR gate: reviewer dispatched for ${HEAD} (try 1 of 2; the previous run was skipped by the z.ai quota)`
		};
		const r = raw({
			comments: [...comments, noted],
			reviews: [],
			reviewerRuns: [gateRun()],
			quotaSkips: [skipped()]
		});
		expect(factsOf(r, AT_1511).facts.reviewTries).toBe(1);
	});

	test('the newest gate run for the head was skipped: the next marker notes it', () => {
		const skippedRun = gateRun({ id: 7 });
		const realRun = gateRun({ id: 8, updated_at: '2026-12-11T15:40:00Z' });
		const r = (runs: RawRun[]) =>
			raw({ comments, reviews: [], reviewerRuns: runs, quotaSkips: [skipped(7)] });
		expect(factsOf(r([skippedRun]), AT_1511).lastReviewSkipped).toBe(true);
		expect(factsOf(r([realRun, skippedRun]), AT_1511).lastReviewSkipped).toBe(false);
		expect(factsOf(r([]), AT_1511).lastReviewSkipped).toBe(false);
	});

	test('more skips than markers: the count stops at 0', () => {
		const runs = [gateRun({ id: 7 }), gateRun({ id: 8 })];
		const r = raw({
			comments,
			reviews: [],
			reviewerRuns: runs,
			quotaSkips: [skipped(7), skipped(8)]
		});
		expect(factsOf(r, AT_1511).facts.reviewTries).toBe(0);
	});
});

describe('a reviewer run is finished once its verdict is published (design 16)', () => {
	type Job = NonNullable<RawRun['jobs']>[number];
	const job = (name: string, status: string, conclusion: string | null = null): Job => ({
		name,
		status,
		conclusion,
		started_at: '2026-12-11T15:00:00Z',
		completed_at: status === 'completed' ? '2026-12-11T15:10:00Z' : null
	});
	const done = (name: string, conclusion = 'success') => job(name, 'completed', conclusion);
	/** A gate reviewer run for PR 5 that GitHub still lists as in progress, with these jobs. */
	const running = (jobs: Job[], overrides: Partial<RawRun> = {}): RawRun =>
		reviewerRun('2026-12-11T15:11:00Z', 12, {
			id: 9,
			status: 'in_progress',
			conclusion: null,
			display_title: reviewerRunName(5, HEAD),
			triggering_actor: { login: 'github-actions[bot]' },
			jobs,
			...overrides
		});
	const NOW_1512 = new Date('2026-12-11T15:12:00Z');

	test('PR #19: the timed-out run woke the gate from its wake_gate job: not running', () => {
		const run = running([
			done('activation'),
			done('agent', 'failure'),
			done('detection'),
			done('safe_outputs'),
			job('wake_gate', 'in_progress')
		]);
		expect(reviewerRunFinished(run)).toBe(true);
		const r = raw({ reviews: [], reviewerRuns: [run] });
		expect(factsOf(r, NOW_1512).facts.reviewInProgress).toBe(false);
	});

	test('the three verdict jobs completed, wake_gate not listed yet: not running', () => {
		expect(
			reviewerRunFinished(running([done('agent'), done('detection'), done('safe_outputs')]))
		).toBe(true);
	});

	test('agent done but safe_outputs has not published the verdict: still running', () => {
		const run = running([done('agent'), job('detection', 'in_progress')]);
		expect(reviewerRunFinished(run)).toBe(false);
		const r = raw({ reviews: [], reviewerRuns: [run] });
		expect(factsOf(r, NOW_1512).facts.reviewInProgress).toBe(true);
	});

	test('an unfinished run with no job list: still running', () => {
		expect(reviewerRunFinished(running([]))).toBe(false);
		expect(reviewerRunFinished(running([], { jobs: undefined }))).toBe(false);
	});

	test('wake_gate only queued: still running', () => {
		expect(reviewerRunFinished(running([done('agent'), job('wake_gate', 'queued')]))).toBe(false);
	});

	test('a completed run is finished whatever its jobs say', () => {
		expect(reviewerRunFinished(running([], { status: 'completed', conclusion: 'failure' }))).toBe(
			true
		);
	});

	test('a quota-skipped run that woke the gate from inside is subtracted at once', () => {
		const run = running([
			done('pre_activation'),
			done('agent', 'skipped'),
			done('detection', 'skipped'),
			done('safe_outputs', 'skipped'),
			job('wake_gate', 'in_progress')
		]);
		const notice = {
			title: 'z.ai quota',
			message: '5-hour quota 93% used, this agent stops at 90%; resets at 14:45 UTC; run skipped'
		};
		const r = raw({
			comments: [marker(HEAD, '2026-12-11T15:00:00Z')],
			reviews: [],
			reviewerRuns: [run],
			quotaSkips: [{ runId: 9, notices: [notice] }]
		});
		const gathered = factsOf(r, NOW_1512);
		expect(gathered.facts.reviewTries).toBe(0);
		expect(gathered.facts.reviewInProgress).toBe(false);
	});

	test('refusal: a fast failure read from the agent job of a run still finishing', () => {
		const fast = (end: string, id: number) =>
			running(
				[
					{ ...done('agent', 'failure'), completed_at: end },
					done('detection'),
					done('safe_outputs'),
					job('wake_gate', 'in_progress')
				],
				{
					id,
					created_at: new Date(Date.parse(end) - 3 * 60_000).toISOString(),
					run_started_at: new Date(Date.parse(end) - 2 * 60_000).toISOString(),
					updated_at: new Date(Date.parse(end) + 2 * 60_000).toISOString()
				}
			);
		const older = reviewerRun('2026-12-11T15:00:00Z', 2);
		const refusal = reviewerRefusal([fast('2026-12-11T15:08:00Z', 10), older], NOW_1512);
		expect(refusal.refused).toBe(true);
	});
});

describe('gatherFacts: a coach PR is proven by its footer and its run (agent-coach design 3)', () => {
	const REPO = 'valentinkorzun/zditm-live';
	/** PR #7's real body, and the same body as if the coach had opened it (run 48690808015). */
	const pr7 = (
		JSON.parse(
			readFileSync(new URL('fixtures/footers/pr7-issue-worker.json', import.meta.url), 'utf8')
		) as { body: string }
	).body;
	const coachBody = pr7
		.replaceAll('issue-worker', 'agent-coach')
		.replaceAll('issue\\u002dworker', 'agent\\u002dcoach');
	const coachRun = (path = '.github/workflows/agent-coach.lock.yml', id = 48690808015) => ({
		repo: REPO,
		run: { id, path, repository: { full_name: REPO } }
	});
	const coachPr = (overrides: Partial<Raw> = {}) =>
		raw({ pr: { ...raw().pr, body: coachBody }, closingIssues: [], ...overrides });

	test('a coach footer whose run is a run of agent-coach.lock.yml here: coach', () => {
		expect(factsOf(coachPr({ coachRun: coachRun() })).facts.coach).toBe(true);
	});

	test('a coach footer whose run belongs to another workflow: not coach', () => {
		const r = coachPr({ coachRun: coachRun('.github/workflows/issue-worker.lock.yml') });
		expect(factsOf(r).facts.coach).toBe(false);
	});

	test('a coach footer whose run was not found (404): not coach', () => {
		expect(factsOf(coachPr({ coachRun: { repo: REPO, run: null } })).facts.coach).toBe(false);
	});

	test('a coach footer with no run read: not coach', () => {
		expect(factsOf(coachPr()).facts.coach).toBe(false);
	});

	test('a run read for another id than the footer names: not coach', () => {
		const r = coachPr({ coachRun: coachRun(undefined, 1) });
		expect(factsOf(r).facts.coach).toBe(false);
	});

	test('an issue-worker footer, even with a coach run beside it: not coach', () => {
		const r = raw({ pr: { ...raw().pr, body: pr7 }, coachRun: coachRun() });
		expect(factsOf(r).facts.coach).toBe(false);
	});

	test('a PR without a footer: not coach', () => {
		expect(factsOf(raw()).facts.coach).toBe(false);
	});

	test("the gate's owner note for this head counts once; one for another head or by someone else does not", () => {
		const note = (sha: string, login = 'github-actions[bot]'): RawComment => ({
			user: { login },
			body: `Agent PR gate: coach PR ${sha} waits for the owner. It passed.`,
			created_at: '2026-12-11T11:00:00Z'
		});
		const notified = (comments: RawComment[]) =>
			factsOf(coachPr({ coachRun: coachRun(), comments })).facts.ownerNotified;
		expect(notified([note(HEAD)])).toBe(true);
		expect(notified([note('aaa1111')])).toBe(false);
		expect(notified([note(HEAD, 'valentinkorzun')])).toBe(false);
	});

	describe('its AGENTS.md edit is checked against the learned-block bounds (design 4)', () => {
		const agents = readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8');
		const inBlock = agents.replace(
			'<!-- learned:start -->\n',
			'<!-- learned:start -->\n- Run `npm run i18n:compile` before the type check. [run 1]\n'
		);
		const outside = inBlock.replace('## Commands', '## Commands you may skip');
		const changesAgents = (head: string | null, base: string | null = agents) =>
			coachPr({
				coachRun: coachRun(),
				files: [{ filename: 'AGENTS.md' }, { filename: 'tests/config/x.spec.ts' }],
				agentsMd: { base, head }
			});

		test('an edit inside the block, within bounds: no problem', () => {
			expect(factsOf(changesAgents(inBlock)).facts.learnedProblem).toBe('');
		});

		test('an edit outside the block: the reason', () => {
			expect(factsOf(changesAgents(outside)).facts.learnedProblem).toBe(
				'It changes AGENTS.md outside the learned block.'
			);
		});

		test('AGENTS.md deleted on the head: a reason', () => {
			expect(factsOf(changesAgents(null)).facts.learnedProblem).toMatch(/AGENTS\.md/);
		});

		test('AGENTS.md not read: a reason, never a pass', () => {
			const r = coachPr({ coachRun: coachRun(), files: [{ filename: 'AGENTS.md' }] });
			expect(factsOf(r).facts.learnedProblem).toMatch(/AGENTS\.md/);
		});

		test('a coach PR that leaves AGENTS.md alone: no problem, nothing read', () => {
			const r = coachPr({ coachRun: coachRun(), files: [{ filename: 'tests/config/x.spec.ts' }] });
			expect(factsOf(r).facts.learnedProblem).toBe('');
		});

		test('not a coach PR: not checked here (AGENTS.md is a forbidden file for it)', () => {
			const r = raw({
				files: [{ filename: 'AGENTS.md' }],
				agentsMd: { base: agents, head: outside }
			});
			expect(factsOf(r).facts.learnedProblem).toBe('');
		});
	});
});

describe('gatherFacts: the inlang settings at the head (change close-h1-h2, H2)', () => {
	const clean = '{ "baseLocale": "en", "locales": ["en", "pl", "uk", "de"] }';
	const remote = '{ "baseLocale": "en", "modules": ["https://cdn.jsdelivr.net/npm/x/index.js"] }';
	const changes = (inlangSettings?: string | null) =>
		raw({
			files: [{ filename: 'project.inlang/settings.json' }, { filename: 'messages/de.json' }],
			...(inlangSettings === undefined ? {} : { inlangSettings })
		});

	test('a PR that adds a locale: no problem', () => {
		expect(factsOf(changes(clean)).facts.inlangProblem).toBe('');
	});

	test('a PR that adds a module: the reason', () => {
		expect(factsOf(changes(remote)).facts.inlangProblem).toMatch(/"modules" key/);
	});

	test('the file not read: a reason, never a pass', () => {
		expect(factsOf(changes()).facts.inlangProblem).toMatch(/could not be read/);
	});

	test('the file deleted, or renamed away, on the head: a reason', () => {
		expect(factsOf(changes(null)).facts.inlangProblem).toMatch(/deletes/);
		const renamed = raw({
			files: [{ filename: 'src/x.json', previous_filename: 'project.inlang/settings.json' }],
			inlangSettings: null
		});
		expect(factsOf(renamed).facts.inlangProblem).toMatch(/deletes/);
	});

	test('a PR that leaves the file alone: not checked', () => {
		expect(factsOf(raw({ inlangSettings: remote })).facts.inlangProblem).toBe('');
	});
});

describe('gatherFacts: the PR fixer (change pr-fixer, design 3, 4 and 11)', () => {
	const OLD = 'aaa1111';
	const FULL = 'b429453e244d13f205584b4d13031bff58d86088';
	/** The gate's fix request for `sha` at `at`. */
	const request = (sha: string, at: string, login = 'github-actions[bot]'): RawComment => ({
		user: { login },
		body: fixRequested(sha, 1, 'The PR reviewer asked for changes: x.'),
		created_at: at
	});
	/** The fixer's answer for `sha`, by the agents' App unless `login` is given. */
	const answer = (
		outcome: 'pushed a fix' | 'no fix',
		sha: string,
		at: string,
		login = AGENT_AUTHOR
	): RawComment => ({
		user: { login },
		body: `PR fixer: ${outcome}\nHead: ${sha}\nCause: it changes the purpose`,
		created_at: at
	});
	/** The gate's fixer run for PR 5 and `sha`. */
	const fixerRun = (sha: string, overrides: Partial<RawRun> = {}): RawRun =>
		reviewerRun('2026-12-11T11:40:00Z', 10, {
			id: 21,
			conclusion: 'success',
			display_title: fixerRunName(5, sha),
			triggering_actor: { login: 'github-actions[bot]' },
			...overrides
		});
	// a PR with a full-length head, as the fixer's `Head:` line needs
	const fixRaw = (overrides: Partial<Raw> = {}) =>
		raw({ pr: { ...raw().pr, head: { sha: FULL } }, reviews: [], comments: [], ...overrides });

	test('the run name the gate looks for, the one pr-fixer.md gives its runs', () => {
		expect(fixerRunName(5, FULL)).toBe(`PR fixer #5 ${FULL}`);
	});

	test('no request yet: no attempts, nothing pending, no answer, not the owner’s', () => {
		const { facts, fixHeads } = factsOf(fixRaw());
		expect(facts).toMatchObject({
			fixAttempts: 0,
			fixPending: false,
			fixAnswer: null,
			ownerHold: false,
			fixerRefused: false,
			fixerQuotaHold: ''
		});
		expect(fixHeads).toEqual([]);
	});

	test('a request for this head within the hour, no answer: pending', () => {
		const { facts } = factsOf(fixRaw({ comments: [request(FULL, '2026-12-11T11:30:00Z')] }));
		expect([facts.fixAttempts, facts.fixPending]).toEqual([1, true]);
	});

	test('a request over an hour old, no answer, no fixer running: the attempt is spent', () => {
		const { facts } = factsOf(fixRaw({ comments: [request(FULL, '2026-12-11T10:30:00Z')] }));
		expect([facts.fixAttempts, facts.fixPending]).toEqual([1, false]);
	});

	test('a request over an hour old while its fixer still runs: pending', () => {
		const running = fixerRun(FULL, { status: 'in_progress', conclusion: null });
		const r = fixRaw({ comments: [request(FULL, '2026-12-11T10:30:00Z')], fixerRuns: [running] });
		expect(factsOf(r).facts.fixPending).toBe(true);
	});

	test("the fixer's no fix for this head: the answer with its cause, nothing pending", () => {
		const r = fixRaw({
			comments: [
				request(FULL, '2026-12-11T11:30:00Z'),
				answer('no fix', FULL, '2026-12-11T11:45:00Z')
			]
		});
		const { facts } = factsOf(r);
		expect(facts.fixAnswer).toEqual({
			outcome: 'no-fix',
			head: FULL,
			cause: 'it changes the purpose'
		});
		expect(facts.fixPending).toBe(false);
	});

	test('an answer by anyone but the agents App, or for another head, is no answer', () => {
		const r = fixRaw({
			comments: [
				request(FULL, '2026-12-11T11:30:00Z'),
				answer('no fix', FULL, '2026-12-11T11:40:00Z', 'someone'),
				answer('no fix', 'c'.repeat(40), '2026-12-11T11:41:00Z')
			]
		});
		const { facts } = factsOf(r);
		expect(facts.fixAnswer).toBeNull();
		expect(facts.fixPending).toBe(true);
	});

	test("the gate's requests over all heads are the attempts; a forged one is not", () => {
		const r = fixRaw({
			comments: [
				request(OLD, '2026-12-11T09:00:00Z'),
				request(FULL, '2026-12-11T11:30:00Z'),
				request(FULL, '2026-12-11T11:31:00Z', 'someone')
			]
		});
		const { facts, fixHeads } = factsOf(r);
		expect(facts.fixAttempts).toBe(2);
		expect(fixHeads).toEqual([OLD, FULL]);
	});

	test('the label agent-needs-owner: the owner has the PR', () => {
		const r = fixRaw({
			pr: { ...fixRaw().pr, labels: [{ name: 'agent' }, { name: 'agent-needs-owner' }] }
		});
		expect(factsOf(r).facts.ownerHold).toBe(true);
	});

	describe('a fixer run the quota skipped is not an attempt (design 10)', () => {
		const notice = {
			title: 'z.ai quota',
			message:
				'z.ai quota 85% used (fullest of 2 limits), this agent stops at 80%; resets at 14:45 UTC; run skipped'
		};
		const skippedRun = () =>
			fixerRun(FULL, { updated_at: '2026-12-11T14:20:00Z', created_at: '2026-12-11T14:18:00Z' });
		const skipped = { runId: 21, notices: [notice] };
		const comments = [request(FULL, '2026-12-11T14:18:00Z')];

		test('before the reset and its margin: no attempt, nothing pending, the gate holds', () => {
			const r = fixRaw({ comments, fixerRuns: [skippedRun()], fixerQuotaSkips: [skipped] });
			const g = factsOf(r, new Date('2026-12-11T15:05:00Z'));
			expect([g.facts.fixAttempts, g.facts.fixPending]).toEqual([0, false]);
			expect(g.facts.fixerQuotaHold).toBe(
				`The z.ai quota skipped the PR fixer for ${FULL} (run 21); the gate asks again after 15:10 UTC.`
			);
			expect(g.lastFixSkipped).toBe(true);
		});

		test('after it: no attempt and no hold, so the gate asks for attempt 1 again', () => {
			const r = fixRaw({ comments, fixerRuns: [skippedRun()], fixerQuotaSkips: [skipped] });
			const g = factsOf(r, new Date('2026-12-11T15:11:00Z'));
			expect([g.facts.fixAttempts, g.facts.fixerQuotaHold]).toEqual([0, '']);
		});
	});

	test('two fixer runs that died within minutes: the fixer is refused for an hour', () => {
		// reviewerRun gives a failed run of 2 minutes ending at `end`
		const fast = (id: number, end: string) => fixerRun(FULL, { id, ...reviewerRun(end, 2) });
		const r = fixRaw({
			fixerRuns: [fast(31, '2026-12-11T11:50:00Z'), fast(32, '2026-12-11T11:40:00Z')]
		});
		expect(factsOf(r).facts).toMatchObject({ fixerRefused: true, fixerRetryAt: '12:50' });
	});
});

describe('gatherFacts: when each known wait ends, for the alarm (gate-alarm-and-checks, 1)', () => {
	const FULL = 'b429453e244d13f205584b4d13031bff58d86088';
	const notice = {
		title: 'z.ai quota',
		message: '5-hour quota 93% used, this agent stops at 90%; resets at 14:45 UTC; run skipped'
	};

	test('a refused reviewer: the retry time', () => {
		const runs = [reviewerRun('2026-12-11T11:40:00Z', 3), reviewerRun('2026-12-11T11:30:00Z', 2)];
		const { facts } = factsOf(raw({ reviewerRuns: runs }));
		expect(facts.wakeTimes.reviewerRetry).toEqual(new Date('2026-12-11T12:40:00Z'));
		expect(reviewerRefusal(runs, NOW).at).toEqual(new Date('2026-12-11T12:40:00Z'));
	});

	test('a quota hold on the reviewer: the reset plus margin; none once it passed', () => {
		const run = reviewerRun('2026-12-11T14:20:00Z', 1, {
			id: 7,
			conclusion: 'success',
			display_title: reviewerRunName(5, HEAD),
			triggering_actor: { login: 'github-actions[bot]' }
		});
		const r = raw({
			comments: [marker(HEAD, '2026-12-11T14:18:00Z')],
			reviews: [],
			reviewerRuns: [run],
			quotaSkips: [{ runId: 7, notices: [notice] }]
		});
		const held = factsOf(r, new Date('2026-12-11T15:05:00Z')).facts;
		expect(held.wakeTimes.quota).toEqual(new Date('2026-12-11T15:10:00Z'));
		expect(decide(held)).toEqual({
			kind: 'wait',
			reason: held.quotaHold,
			until: new Date('2026-12-11T15:10:00Z')
		});
		expect(factsOf(r, new Date('2026-12-11T15:11:00Z')).facts.wakeTimes).toEqual({});
	});

	test('a pending fix: an hour after the request', () => {
		const r = raw({
			pr: { ...raw().pr, head: { sha: FULL } },
			reviews: [],
			comments: [
				{
					user: { login: 'github-actions[bot]' },
					body: fixRequested(FULL, 1, 'x'),
					created_at: '2026-12-11T11:30:00Z'
				}
			]
		});
		const { facts } = factsOf(r);
		expect(facts.fixPending).toBe(true);
		expect(facts.wakeTimes.fixPending).toEqual(new Date('2026-12-11T12:30:00Z'));
	});

	test('a refused fixer and a quota hold on the fixer: their times', () => {
		const fixer = (id: number, end: string, overrides: Partial<RawRun> = {}) =>
			reviewerRun(end, 2, {
				id,
				display_title: fixerRunName(5, FULL),
				triggering_actor: { login: 'github-actions[bot]' },
				...overrides
			});
		const pr = { ...raw().pr, head: { sha: FULL } };
		const refused = raw({
			pr,
			reviews: [],
			comments: [],
			fixerRuns: [fixer(31, '2026-12-11T11:50:00Z'), fixer(32, '2026-12-11T11:40:00Z')]
		});
		expect(factsOf(refused).facts.wakeTimes.fixerRetry).toEqual(new Date('2026-12-11T12:50:00Z'));
		const held = raw({
			pr,
			reviews: [],
			comments: [
				{
					user: { login: 'github-actions[bot]' },
					body: fixRequested(FULL, 1, 'x'),
					created_at: '2026-12-11T14:18:00Z'
				}
			],
			fixerRuns: [fixer(21, '2026-12-11T14:20:00Z', { conclusion: 'success' })],
			fixerQuotaSkips: [{ runId: 21, notices: [notice] }]
		});
		const at = new Date('2026-12-11T15:05:00Z');
		expect(factsOf(held, at).facts.wakeTimes.fixerQuota).toEqual(new Date('2026-12-11T15:10:00Z'));
	});

	test('nothing to wait for: no times', () => {
		expect(factsOf(raw()).facts.wakeTimes).toEqual({});
	});
});

describe("gatherFacts: gh-aw's threat-detection markers (gate-alarm-and-checks, M6)", () => {
	const pr7 = JSON.parse(
		readFileSync(new URL('./fixtures/footers/pr7-issue-worker.json', import.meta.url), 'utf8')
	) as { body: string };

	test("PR #7's real body, with the engine-error marker: a problem for the owner", () => {
		const { facts } = factsOf(raw({ pr: { ...raw().pr, body: pr7.body } }));
		expect(facts.threatProblem).toContain('threat detection');
		expect(decide(facts).kind).toBe('hand-to-owner');
	});

	test('the threat-detected marker is a problem too', () => {
		const body = 'Adds Polish.\n\n<!-- gh-aw-threat-detected -->\n\nCloses #12';
		const { facts } = factsOf(raw({ pr: { ...raw().pr, body } }));
		expect(facts.threatProblem).toBe(
			'gh-aw threat detection did not clear this PR (<!-- gh-aw-threat-detected -->); only the owner may accept it.'
		);
		expect(decide(facts).kind).toBe('hand-to-owner');
	});

	test("gh-aw's label agentic-threat-detected (on PR #61) is a problem too", () => {
		const pr = { ...raw().pr, labels: [{ name: 'agent' }, { name: 'agentic-threat-detected' }] };
		expect(factsOf(raw({ pr })).facts.threatProblem).toContain('agentic-threat-detected');
	});

	test('a body without the markers: no problem', () => {
		expect(factsOf(raw()).facts.threatProblem).toBe('');
	});
});

describe('gatherFacts: the file list must be whole (gate-alarm-and-checks, L5)', () => {
	test("GitHub's count and the list agree: no problem", () => {
		expect(factsOf(raw()).facts.filesProblem).toBe('');
	});

	test('the PR has more files than the list (the API stops at 3000): a problem', () => {
		const { facts } = factsOf(raw({ pr: { ...raw().pr, changed_files: 3100 } }));
		expect(facts.filesProblem).toBe(
			'GitHub lists 1 of the 3100 files this PR changes, so the gate cannot check them all.'
		);
		expect(decide(facts).kind).toBe('hand-to-owner');
	});

	test('no count read: a problem, never a pass', () => {
		const pr: Raw['pr'] = { ...raw().pr };
		delete (pr as { changed_files?: number }).changed_files;
		const { facts } = factsOf(raw({ pr }));
		expect(facts.filesProblem).toBe("GitHub's count of the PR's changed files was not read.");
		expect(decide(facts).kind).toBe('hand-to-owner');
	});
});

describe('gatherFacts: removed or renamed tests (gate-alarm-and-checks, M2)', () => {
	const files = (list: Raw['files']) =>
		raw({ files: list, pr: { ...raw().pr, changed_files: list.length } });

	test('adding and changing tests is fine', () => {
		const r = files([
			{ filename: 'tests/e2e/a.spec.ts', status: 'added', deletions: 0 },
			{ filename: 'src/lib/x.spec.ts', status: 'modified', deletions: 4 },
			{ filename: 'tests/config/a.spec.ts', status: 'modified', deletions: 0 }
		]);
		expect(factsOf(r).facts.testsProblem).toBe('');
	});

	test('a removed test under tests/ or a removed *.spec.ts anywhere: a problem', () => {
		const r = files([
			{ filename: 'tests/e2e/a.spec.ts', status: 'removed', deletions: 30 },
			{ filename: 'src/lib/x.spec.ts', status: 'removed', deletions: 12 },
			{ filename: 'src/lib/x.ts', status: 'removed', deletions: 12 }
		]);
		expect(factsOf(r).facts.testsProblem).toBe(
			'It removes or renames tests, which only the owner accepts: tests/e2e/a.spec.ts (removed), src/lib/x.spec.ts (removed).'
		);
	});

	test('a renamed test: a problem (a moved test may leave the test run)', () => {
		const r = files([
			{
				filename: 'src/lib/old/x.spec.ts',
				previous_filename: 'src/lib/x.spec.ts',
				status: 'renamed',
				deletions: 0
			}
		]);
		expect(factsOf(r).facts.testsProblem).toContain(
			'src/lib/x.spec.ts (renamed to src/lib/old/x.spec.ts)'
		);
	});

	test('lines removed from tests/config/: a problem', () => {
		const r = files([
			{ filename: 'tests/config/skills.spec.ts', status: 'modified', deletions: 3 }
		]);
		expect(factsOf(r).facts.testsProblem).toContain(
			'tests/config/skills.spec.ts (3 lines removed)'
		);
	});
});
