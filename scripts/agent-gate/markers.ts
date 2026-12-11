/**
 * The comments the gate leaves on an agent PR and later counts (design decision 14). The writer
 * (plan.ts) and the reader (facts.ts) share these, so the texts cannot drift apart.
 */

/** The gate comments with GITHUB_TOKEN, so its comments are by this login. */
export const GATE_LOGIN = 'github-actions[bot]';

/** Reviewer dispatches per head commit before the gate waits for the owner. */
export const MAX_REVIEW_TRIES = 2;

const DISPATCHED = 'Agent PR gate: reviewer dispatched for';
const NEEDS_OWNER = 'Agent PR gate: no reviewer verdict for';

/**
 * The marker for one reviewer dispatch. `afterSkip`: the previous gate run for this head was
 * skipped by the z.ai quota and not counted, so the try number repeats (zai-quota-gate 5).
 */
export function reviewDispatched(head: string, tryNumber: number, afterSkip = false): string {
	const note = afterSkip ? '; the previous run was skipped by the z.ai quota' : '';
	return `${DISPATCHED} ${head} (try ${tryNumber} of ${MAX_REVIEW_TRIES}${note})`;
}

export function isReviewDispatched(body: string, head: string): boolean {
	return body.startsWith(`${DISPATCHED} ${head} (try `);
}

export function needsOwner(head: string, reason: string): string {
	return `${NEEDS_OWNER} ${head} after ${MAX_REVIEW_TRIES} tries; this PR needs the owner. ${reason}`;
}

export function isNeedsOwner(body: string, head: string): boolean {
	return body.startsWith(`${NEEDS_OWNER} ${head} after `);
}

const COACH_WAITS = 'Agent PR gate: coach PR';

/** The note that a coach PR's head passed every check and waits for the owner (agent-coach 5). */
export function coachWaits(head: string, reason: string): string {
	return `${COACH_WAITS} ${head} waits for the owner. ${reason}`;
}

export function isCoachWaits(body: string, head: string): boolean {
	return body.startsWith(`${COACH_WAITS} ${head} waits for the owner.`);
}
