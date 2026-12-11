import { describe, expect, test } from 'vitest';
import { plan, type PlanContext } from './plan.ts';

const ctx: PlanContext = { pr: 5, head: 'bbb2222', issue: 12, earlierAttempts: [] };

describe('plan', () => {
	test('wait writes nothing', () => {
		expect(plan({ kind: 'wait', reason: 'Verify is pending.' }, ctx)).toEqual([]);
	});

	test('dispatch-review starts the PR reviewer for this PR and head', () => {
		expect(plan({ kind: 'dispatch-review' }, ctx)).toEqual([
			{
				token: 'actions',
				method: 'POST',
				path: '/actions/workflows/pr-reviewer.lock.yml/dispatches',
				body: { ref: 'main', inputs: { pr: '5', head: 'bbb2222' } }
			}
		]);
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
