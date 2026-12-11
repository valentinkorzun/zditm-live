/**
 * The PR reviewer agent posts its verdict as a review by `github-actions[bot]` (design decision 3):
 * APPROVED = approve, CHANGES_REQUESTED = changes, CHANGES_REQUESTED whose body starts `Reject:` =
 * reject. Only verdicts on the current head commit count; facts.ts also drops any submitted before
 * the gate asked for a review of that head (design decision 3).
 */
export const REVIEWER = 'github-actions[bot]';

export type Review = {
	author: string;
	state: string;
	commitId: string;
	body: string;
	submittedAt: string;
};

export type Verdict = 'approve' | 'changes' | 'reject' | 'none';

const VERDICT_STATES = new Set(['APPROVED', 'CHANGES_REQUESTED']);

/** The newest verdict review by the PR reviewer on the head commit, if any. */
export function verdictReview(reviews: readonly Review[], headSha: string): Review | undefined {
	return reviews
		.filter((r) => r.author === REVIEWER && r.commitId === headSha && VERDICT_STATES.has(r.state))
		.toSorted((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))[0];
}

export function verdictFor(reviews: readonly Review[], headSha: string): Verdict {
	const newest = verdictReview(reviews, headSha);
	if (!newest) return 'none';
	if (newest.state === 'APPROVED') return 'approve';
	return newest.body.trimStart().startsWith('Reject:') ? 'reject' : 'changes';
}
