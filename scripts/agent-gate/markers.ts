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

/** Fix requests per agent PR, over all its heads, before the gate hands it to the owner (pr-fixer 3). */
export const MAX_FIX_ATTEMPTS = 2;

const FIX_REQUESTED = 'Agent PR gate: fix requested for';

/**
 * The gate's fix request for `head` (change pr-fixer, design 3): the attempt number, then the
 * reason. `afterSkip`: the previous fixer run was skipped by the z.ai quota and not counted, so the
 * attempt number repeats (as the reviewer's `afterSkip`). fix-input.ts hands the comment to the
 * fixer as its `request.md`.
 */
export function fixRequested(
	head: string,
	attempt: number,
	reason: string,
	afterSkip = false
): string {
	const note = afterSkip ? '; the previous run was skipped by the z.ai quota' : '';
	return `${FIX_REQUESTED} ${head} (attempt ${attempt} of ${MAX_FIX_ATTEMPTS}${note})\n\n${reason}`;
}

/** A fix request for `head`, or for any head when `head` is not given. */
export function isFixRequested(body: string, head?: string): boolean {
	return body.startsWith(head === undefined ? `${FIX_REQUESTED} ` : `${FIX_REQUESTED} ${head} (`);
}

/** The head a fix request names, or null when the body is not one. */
export function fixRequestHead(body: string): string | null {
	if (!isFixRequested(body)) return null;
	const head = body.slice(FIX_REQUESTED.length + 1).split(' ')[0];
	return head || null;
}

/** The label that hands an agent PR to the owner; the gate leaves a labelled PR alone (pr-fixer 4). */
export const NEEDS_OWNER_LABEL = 'agent-needs-owner';

const HANDED = 'Agent PR gate: handed to the owner at';

/** The note on a PR the gate stops working on: the reason and the heads it asked fixes for. */
export function handedToOwner(head: string, reason: string, fixHeads: readonly string[]): string {
	const attempts = fixHeads.length > 0 ? fixHeads.join(', ') : 'none';
	return `${HANDED} ${head}. ${reason}\n\nFix attempts: ${attempts}. The gate leaves this PR alone while it has the label ${NEEDS_OWNER_LABEL}.`;
}

export function isHandedToOwner(body: string, head: string): boolean {
	return body.startsWith(`${HANDED} ${head}. `);
}

const WORKER_NO_PR = 'Agent PR gate: issue-worker run';

/**
 * The gate's note on an `agent` issue whose newest worker run ended without a pull request and will
 * not be re-run (change gate-alarm-and-checks, reliability 4). One per run id.
 */
export function workerNoPr(runId: number, repo: string): string {
	return `${WORKER_NO_PR} ${runId} ended without a pull request, and the gate will not re-run it. The owner decides what next: https://github.com/${repo}/actions/runs/${runId}`;
}

export function isWorkerNoPr(body: string, runId: number): boolean {
	return body.startsWith(`${WORKER_NO_PR} ${runId} ended without a pull request`);
}

/** What the PR fixer answered for one head (pr-fixer.md: `PR fixer: …`, then `Head:` and `Cause:`). */
export type FixerAnswer = { outcome: 'fixed' | 'no-fix'; head: string; cause: string };

/**
 * The fixer's answer in a PR comment, or null when the comment is not one: its first line is
 * `PR fixer: pushed a fix` or `PR fixer: no fix`, and a `Head:` line names a full commit SHA.
 * gh-aw's footer below the answer is ignored. Only comments by the agents' App count (facts.ts).
 */
export function fixerAnswer(body: string | null): FixerAnswer | null {
	const lines = (body ?? '').replace(/\r\n?/g, '\n').split('\n');
	const first = lines[0]?.trim();
	const outcome =
		first === 'PR fixer: pushed a fix' ? 'fixed' : first === 'PR fixer: no fix' ? 'no-fix' : null;
	if (outcome === null) return null;
	const field = (name: string) =>
		lines
			.find((l) => l.startsWith(`${name}:`))
			?.slice(name.length + 1)
			.trim() ?? '';
	const head = field('Head');
	if (!/^[0-9a-f]{40}$/.test(head)) return null;
	return { outcome, head, cause: field('Cause') };
}
