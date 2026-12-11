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

export function reviewDispatched(head: string, tryNumber: number): string {
	return `${DISPATCHED} ${head} (try ${tryNumber} of ${MAX_REVIEW_TRIES})`;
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
