/**
 * The PR reviewer agent posts its verdict as a review by `github-actions[bot]` (design decision 3):
 * APPROVED = approve, CHANGES_REQUESTED = changes, CHANGES_REQUESTED whose body starts `Reject:` =
 * reject. Only verdicts on the current head commit count.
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

export function verdictFor(reviews: readonly Review[], headSha: string): Verdict {
	const newest = reviews
		.filter((r) => r.author === REVIEWER && r.commitId === headSha && VERDICT_STATES.has(r.state))
		.toSorted((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt))[0];
	if (!newest) return 'none';
	if (newest.state === 'APPROVED') return 'approve';
	return newest.body.trimStart().startsWith('Reject:') ? 'reject' : 'changes';
}
