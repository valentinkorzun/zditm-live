import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { AGENT_AUTHOR } from './decide.ts';
import {
	gatherFacts,
	linkedIssue,
	VERIFY_CHECK,
	type Raw,
	type RawCheckRun,
	type RawClosedPr,
	type RawReview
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

function closedPr(overrides: Partial<RawClosedPr> = {}): RawClosedPr {
	return {
		number: 3,
		body: 'Closes #12',
		merged_at: null,
		user: { login: AGENT_AUTHOR },
		labels: [{ name: 'agent' }],
		...overrides
	};
}

function raw(overrides: Partial<Raw> = {}): Raw {
	return {
		pr: { number: 5, body: 'Adds Polish.\n\nCloses #12', head: { sha: HEAD }, mergeable: true },
		files: [{ filename: 'messages/pl.json' }],
		checkRuns: [verifyRun()],
		behindBy: 0,
		reviews: [review()],
		reviewerRuns: [],
		closedPrs: [],
		...overrides
	};
}

function factsOf(r: Raw) {
	const gathered = gatherFacts(r);
	if (gathered.kind !== 'facts') throw new Error(`expected facts, got: ${gathered.reason}`);
	return gathered;
}

describe('linkedIssue', () => {
	test('reads the issue from "Closes #N"', () => {
		expect(linkedIssue('Adds Polish.\n\nCloses #12')).toBe(12);
	});

	test('the keyword is case-insensitive', () => {
		expect(linkedIssue('closes #7')).toBe(7);
	});

	test('a bare mention is not a link', () => {
		expect(linkedIssue('See #12')).toBeNull();
	});

	test('an empty body has no issue', () => {
		expect(linkedIssue(null)).toBeNull();
	});
});

describe('gatherFacts', () => {
	test('a clean, approved, up-to-date PR', () => {
		expect(factsOf(raw())).toEqual({
			kind: 'facts',
			issue: 12,
			earlierAttempts: [],
			facts: {
				files: ['messages/pl.json'],
				verify: 'success',
				verifyUrl: RUN_URL,
				behindMain: false,
				conflicts: false,
				verdict: 'approve',
				verdictReason: 'Tests cover the change.',
				reviewInProgress: false,
				closedAttempts: 0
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
		const r = raw({ reviews: [], reviewerRuns: [{ status: 'completed' }, { status: 'queued' }] });
		expect(factsOf(r).facts.reviewInProgress).toBe(true);
	});

	test('all PR reviewer runs finished: no review in progress', () => {
		const r = raw({ reviews: [], reviewerRuns: [{ status: 'completed' }] });
		expect(factsOf(r).facts.reviewInProgress).toBe(false);
	});
});

describe('gatherFacts: earlier attempts', () => {
	test('counts the issue’s closed unmerged agent PRs', () => {
		const r = raw({
			closedPrs: [
				closedPr({ number: 3 }),
				closedPr({ number: 4, merged_at: '2026-12-10T00:00:00Z' }),
				closedPr({ number: 6, body: 'Closes #99' }),
				closedPr({ number: 7, user: { login: 'valentinkorzun' } }),
				closedPr({ number: 8, labels: [] }),
				closedPr({ number: 5 })
			]
		});
		const gathered = factsOf(r);
		expect([gathered.facts.closedAttempts, gathered.earlierAttempts]).toEqual([1, [3]]);
	});

	test('a PR with no linked issue has no earlier attempts', () => {
		const r = raw({ pr: { ...raw().pr, body: 'No link' }, closedPrs: [closedPr()] });
		const gathered = factsOf(r);
		expect([gathered.issue, gathered.facts.closedAttempts]).toEqual([null, 0]);
	});
});
