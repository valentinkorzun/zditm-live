import type { Action } from './decide.ts';
import {
	coachWaits,
	fixRequested,
	handedToOwner,
	NEEDS_OWNER_LABEL,
	needsOwner,
	reviewDispatched
} from './markers.ts';

/** One GitHub REST write. `app` calls use the agents' App token, `actions` the workflow token. */
export type Call = {
	token: 'app' | 'actions';
	method: 'POST' | 'PUT' | 'PATCH';
	path: string;
	body: Record<string, unknown>;
};

export type PlanContext = {
	pr: number;
	head: string;
	issue: number | null;
	earlierAttempts: number[];
	/** The gate's reviewer dispatches for this head so far (design decision 14). */
	reviewTries: number;
	/** The gate already told the owner that this head got no verdict. */
	ownerNotified: boolean;
	/** The newest gate reviewer run for this head was skipped by the z.ai quota. */
	previousSkipped: boolean;
	/** The gate proved this PR the agent-coach's (change agent-coach, design 3). */
	coach: boolean;
	/** Fix requests on this PR that reached the fixer (change pr-fixer, design 3). */
	fixAttempts: number;
	/** The newest gate fixer run for this head was skipped by the z.ai quota. */
	previousFixSkipped: boolean;
	/** The heads the gate asked fixes for, oldest first, for the owner's note. */
	fixHeads: string[];
};

const closePr = (pr: number): Call => ({
	token: 'actions',
	method: 'PATCH',
	path: `/pulls/${pr}`,
	body: { state: 'closed' }
});

const comment = (issue: number, body: string): Call => ({
	token: 'actions',
	method: 'POST',
	path: `/issues/${issue}/comments`,
	body: { body }
});

const dispatch = (workflow: string, inputs: Record<string, string>): Call => ({
	token: 'actions',
	method: 'POST',
	path: `/actions/workflows/${workflow}/dispatches`,
	body: { ref: 'main', inputs }
});

/** The REST writes that carry out one gate action (design decisions 4 and 5). */
export function plan(action: Action, ctx: PlanContext): Call[] {
	const { pr, head, issue } = ctx;
	switch (action.kind) {
		case 'wait': {
			if (!action.needsOwner || ctx.ownerNotified) return [];
			const note = ctx.coach ? coachWaits(head, action.reason) : needsOwner(head, action.reason);
			return [comment(pr, note)];
		}
		case 'close':
			// A coach PR has no issue to send back to: close it with the reason, start nobody.
			return [closePr(pr), comment(pr, `Agent PR gate closed this coach PR: ${action.reason}`)];
		case 'dispatch-review':
			return [
				dispatch('pr-reviewer.lock.yml', { pr: String(pr), head }),
				comment(pr, reviewDispatched(head, ctx.reviewTries + 1, ctx.previousSkipped))
			];
		case 'request-fix':
			// The request first: the fixer's input step reads it from the PR (fix-input.ts). The PR
			// stays open and its issue is not touched (change pr-fixer, design 1).
			return [
				comment(pr, fixRequested(head, ctx.fixAttempts + 1, action.reason, ctx.previousFixSkipped)),
				dispatch('pr-fixer.lock.yml', { pr: String(pr), head })
			];
		case 'hand-to-owner':
			// The PR stays open; the label makes the gate leave it alone (change pr-fixer, design 4).
			return [
				{
					token: 'actions',
					method: 'POST',
					path: `/issues/${pr}/labels`,
					body: { labels: [NEEDS_OWNER_LABEL] }
				},
				comment(pr, handedToOwner(head, action.reason, ctx.fixHeads))
			];
		case 'update-branch':
			return [
				{
					token: 'app',
					method: 'PUT',
					path: `/pulls/${pr}/update-branch`,
					body: { expected_head_sha: head }
				}
			];
		case 'merge':
			return [
				{
					token: 'app',
					method: 'PUT',
					path: `/pulls/${pr}/merge`,
					body: { merge_method: 'squash', sha: head }
				}
			];
		case 'send-back':
		case 'give-up': {
			if (issue === null) {
				return [closePr(pr), comment(pr, `Agent PR gate closed this PR: ${action.reason}`)];
			}
			if (action.kind === 'send-back') {
				return [
					closePr(pr),
					comment(
						issue,
						`Agent PR gate closed #${pr}: ${action.reason}\n\nThe issue-worker takes this issue again.`
					),
					dispatch('issue-worker.lock.yml', { issue: String(issue) })
				];
			}
			const attempts = [...ctx.earlierAttempts, pr].map((n) => `#${n}`).join(', ');
			return [
				closePr(pr),
				comment(
					issue,
					`Agent PR gate gave up on this issue: ${action.reason}\n\nAttempts: ${attempts}.`
				),
				{
					token: 'actions',
					method: 'POST',
					path: `/issues/${issue}/labels`,
					body: { labels: ['agent-gave-up'] }
				},
				{
					token: 'actions',
					method: 'PATCH',
					path: `/issues/${issue}`,
					body: { state: 'closed', state_reason: 'not_planned' }
				}
			];
		}
	}
}
