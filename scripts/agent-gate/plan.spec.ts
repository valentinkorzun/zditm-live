import { describe, expect, test } from 'vitest';
import {
	fixRequested,
	handedToOwner,
	isCoachWaits,
	isFixRequested,
	isReviewDispatched
} from './markers.ts';
import { plan, type PlanContext } from './plan.ts';

const ctx: PlanContext = {
	pr: 5,
	head: 'bbb2222',
	issue: 12,
	earlierAttempts: [],
	reviewTries: 0,
	ownerNotified: false,
	previousSkipped: false,
	coach: false,
	fixAttempts: 0,
	previousFixSkipped: false,
	fixHeads: []
};

describe('plan: the PR fixer (change pr-fixer, design 1, 3 and 4)', () => {
	const HEAD = 'bbb2222';
	const reason = 'The PR reviewer asked for changes: add a test.';

	test('request-fix marks the request on the PR first, then starts the fixer for this PR and head', () => {
		expect(plan({ kind: 'request-fix', reason }, { ...ctx, fixAttempts: 1 })).toEqual([
			{
				token: 'actions',
				method: 'POST',
				path: '/issues/5/comments',
				body: { body: fixRequested(HEAD, 2, reason) }
			},
			{
				token: 'actions',
				method: 'POST',
				path: '/actions/workflows/pr-fixer.lock.yml/dispatches',
				body: { ref: 'main', inputs: { pr: '5', head: HEAD } }
			}
		]);
	});

	test('after a quota skip the attempt is not new, and the marker says why', () => {
		const [note] = plan({ kind: 'request-fix', reason }, { ...ctx, previousFixSkipped: true });
		expect(note.body.body).toBe(fixRequested(HEAD, 1, reason, true));
		expect(isFixRequested(String(note.body.body), HEAD)).toBe(true);
	});

	test('request-fix never closes the PR or touches the issue', () => {
		const calls = plan({ kind: 'request-fix', reason }, ctx);
		expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
		expect(calls.some((c) => c.path.startsWith('/issues/12'))).toBe(false);
	});

	test('hand-to-owner labels the PR agent-needs-owner and tells why and which attempts, no close', () => {
		const calls = plan(
			{ kind: 'hand-to-owner', reason: 'The PR fixer found no fix: x' },
			{ ...ctx, fixHeads: ['aaa1111', HEAD] }
		);
		expect(calls).toEqual([
			{
				token: 'actions',
				method: 'POST',
				path: '/issues/5/labels',
				body: { labels: ['agent-needs-owner'] }
			},
			{
				token: 'actions',
				method: 'POST',
				path: '/issues/5/comments',
				body: { body: handedToOwner(HEAD, 'The PR fixer found no fix: x', ['aaa1111', HEAD]) }
			}
		]);
	});
});

describe('plan', () => {
	test('wait writes nothing', () => {
		expect(plan({ kind: 'wait', reason: 'Verify is pending.' }, ctx)).toEqual([]);
	});

	test('dispatch-review starts the PR reviewer for this PR and head, and marks the try on the PR', () => {
		expect(plan({ kind: 'dispatch-review' }, { ...ctx, reviewTries: 1 })).toEqual([
			{
				token: 'actions',
				method: 'POST',
				path: '/actions/workflows/pr-reviewer.lock.yml/dispatches',
				body: { ref: 'main', inputs: { pr: '5', head: 'bbb2222' } }
			},
			{
				token: 'actions',
				method: 'POST',
				path: '/issues/5/comments',
				body: { body: 'Agent PR gate: reviewer dispatched for bbb2222 (try 2 of 2)' }
			}
		]);
	});

	test('after a quota skip the marker says so, and the reader still counts it (zai-quota-gate 5)', () => {
		const calls = plan({ kind: 'dispatch-review' }, { ...ctx, previousSkipped: true });
		const text =
			'Agent PR gate: reviewer dispatched for bbb2222 (try 1 of 2; the previous run was skipped by the z.ai quota)';
		expect(calls[1]).toEqual({
			token: 'actions',
			method: 'POST',
			path: '/issues/5/comments',
			body: { body: text }
		});
		expect(isReviewDispatched(text, 'bbb2222')).toBe(true);
		expect(isReviewDispatched(text, 'aaa1111')).toBe(false);
	});

	test('waiting for the owner: say so once on the PR', () => {
		const action = {
			kind: 'wait',
			reason: 'The PR reviewer gave no verdict on this head in 2 tries; the owner decides.',
			needsOwner: true
		} as const;
		const calls = plan(action, ctx);
		expect(calls.map((c) => [c.token, c.method, c.path])).toEqual([
			['actions', 'POST', '/issues/5/comments']
		]);
		expect(calls[0].body.body).toBe(
			'Agent PR gate: no reviewer verdict for bbb2222 after 2 tries; this PR needs the owner. ' +
				'The PR reviewer gave no verdict on this head in 2 tries; the owner decides.'
		);
		expect(plan(action, { ...ctx, ownerNotified: true })).toEqual([]);
	});

	test('update-branch uses the App token, so Verify runs on the new head', () => {
		expect(plan({ kind: 'update-branch' }, ctx)).toEqual([
			{
				token: 'app',
				method: 'PUT',
				path: '/pulls/5/update-branch',
				body: { expected_head_sha: 'bbb2222' }
			}
		]);
	});

	test('merge squashes the checked head with the App token, so CI runs on main', () => {
		expect(plan({ kind: 'merge' }, ctx)).toEqual([
			{
				token: 'app',
				method: 'PUT',
				path: '/pulls/5/merge',
				body: { merge_method: 'squash', sha: 'bbb2222' }
			}
		]);
	});

	test('send-back closes the PR, posts the reason on the issue, starts the issue-worker', () => {
		const calls = plan({ kind: 'send-back', reason: 'It conflicts with main.' }, ctx);
		expect(calls.map((c) => [c.method, c.path])).toEqual([
			['PATCH', '/pulls/5'],
			['POST', '/issues/12/comments'],
			['POST', '/actions/workflows/issue-worker.lock.yml/dispatches']
		]);
		expect(calls[0].body).toEqual({ state: 'closed' });
		expect(calls[1].body.body).toContain('It conflicts with main.');
		expect(calls[2].body).toEqual({ ref: 'main', inputs: { issue: '12' } });
		expect(calls.every((c) => c.token === 'actions')).toBe(true);
	});

	test('give-up closes the PR, labels and closes the issue with a summary of all attempts', () => {
		const calls = plan(
			{ kind: 'give-up', reason: 'Verify failed: https://x/runs/9' },
			{ ...ctx, earlierAttempts: [3] }
		);
		expect(calls.map((c) => [c.method, c.path])).toEqual([
			['PATCH', '/pulls/5'],
			['POST', '/issues/12/comments'],
			['POST', '/issues/12/labels'],
			['PATCH', '/issues/12']
		]);
		expect(calls[1].body.body).toContain('Verify failed: https://x/runs/9');
		expect(calls[1].body.body).toContain('#3, #5');
		expect(calls[2].body).toEqual({ labels: ['agent-gave-up'] });
		expect(calls[3].body).toEqual({ state: 'closed', state_reason: 'not_planned' });
	});

	test('with no linked issue, send-back and give-up close the PR with the reason on it', () => {
		for (const kind of ['send-back', 'give-up'] as const) {
			const calls = plan({ kind, reason: 'It conflicts with main.' }, { ...ctx, issue: null });
			expect(calls.map((c) => [c.method, c.path])).toEqual([
				['PATCH', '/pulls/5'],
				['POST', '/issues/5/comments']
			]);
			expect(calls[1].body.body).toContain('It conflicts with main.');
		}
	});
});

describe('plan: a coach PR (agent-coach design 5)', () => {
	const coachCtx: PlanContext = { ...ctx, issue: null, coach: true };
	const reason = 'It changes AGENTS.md outside the learned block.';

	test('close closes the PR with the reason on it and starts nobody', () => {
		// even if the coach PR named an issue, closing it starts no agent
		for (const issue of [null, 12]) {
			const calls = plan({ kind: 'close', reason }, { ...coachCtx, issue });
			expect(calls).toEqual([
				{ token: 'actions', method: 'PATCH', path: '/pulls/5', body: { state: 'closed' } },
				{
					token: 'actions',
					method: 'POST',
					path: '/issues/5/comments',
					body: { body: `Agent PR gate closed this coach PR: ${reason}` }
				}
			]);
		}
	});

	test('waiting for the owner: one note per head, which the reader finds again', () => {
		const action = {
			kind: 'wait',
			reason:
				'It passed the origin, path, learned-block and Verify checks; only the owner merges a coach PR.',
			needsOwner: true
		} as const;
		const calls = plan(action, coachCtx);
		expect(calls.map((c) => [c.token, c.method, c.path])).toEqual([
			['actions', 'POST', '/issues/5/comments']
		]);
		const text = String(calls[0].body.body);
		expect(text).toBe(`Agent PR gate: coach PR bbb2222 waits for the owner. ${action.reason}`);
		expect(isCoachWaits(text, 'bbb2222')).toBe(true);
		expect(isCoachWaits(text, 'aaa1111')).toBe(false);
		expect(plan(action, { ...coachCtx, ownerNotified: true })).toEqual([]);
	});
});
