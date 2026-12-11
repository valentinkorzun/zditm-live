import { isAgentPr, type PrFacts } from './decide.ts';
import { verdictFor, verdictReview, type Review } from './verdict.ts';

/** The CI job required on `main` (branch protection); a test keeps it equal to ci.yml. */
export const VERIFY_CHECK = 'Verify (types, lint, tests, build tests)';

/** Subsets of the GitHub REST responses the gate reads. */
export type RawPr = {
	number: number;
	body: string | null;
	head: { sha: string };
	/** `null` while GitHub is still computing it. */
	mergeable: boolean | null;
};
export type RawFile = { filename: string; previous_filename?: string };
export type RawCheckRun = {
	name: string;
	status: string;
	conclusion: string | null;
	html_url: string;
	app: { slug: string } | null;
};
export type RawReview = {
	user: { login: string } | null;
	state: string;
	commit_id: string;
	body: string | null;
	submitted_at?: string;
};
export type RawRun = {
	status: string;
	conclusion: string | null;
	created_at: string;
	/** Start of the run's latest attempt; after queueing, so queue time does not count. */
	run_started_at?: string;
	updated_at: string;
};
export type RawClosedPr = {
	number: number;
	body: string | null;
	merged_at: string | null;
	user: { login: string } | null;
	labels: { name: string }[];
};

export type Raw = {
	pr: RawPr;
	files: RawFile[];
	checkRuns: RawCheckRun[];
	/** Commits on `main` that the head does not have (`GET compare/main...head`). */
	behindBy: number;
	reviews: RawReview[];
	reviewerRuns: RawRun[];
	closedPrs: RawClosedPr[];
};

/** A PR reviewer run that fails faster than this died on the provider, not on the review. */
export const REFUSED_RUN_MS = 8 * 60 * 1000;
/** How long the gate stops dispatching a refused reviewer (design decision 11). */
export const REFUSAL_PAUSE_MS = 60 * 60 * 1000;

export type Refusal = { refused: boolean; retryAt: string };

/**
 * Whether the PR reviewer counts as refused (design decision 11): its two newest runs each failed
 * in under REFUSED_RUN_MS, and the newer ended less than REFUSAL_PAUSE_MS before `now`.
 * `retryAt` is the UTC time (HH:MM) the gate dispatches it again.
 */
export function reviewerRefusal(runs: readonly RawRun[], now: Date): Refusal {
	const newest = runs
		.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
		.slice(0, 2);
	const diedFast = (r: RawRun) =>
		r.conclusion === 'failure' &&
		Date.parse(r.updated_at) - Date.parse(r.run_started_at ?? r.created_at) < REFUSED_RUN_MS;
	if (newest.length < 2 || !newest.every(diedFast)) return { refused: false, retryAt: '' };
	const retry = Date.parse(newest[0].updated_at) + REFUSAL_PAUSE_MS;
	if (retry <= now.getTime()) return { refused: false, retryAt: '' };
	return { refused: true, retryAt: new Date(retry).toISOString().slice(11, 16) };
}

export type Gathered =
	| { kind: 'facts'; facts: PrFacts; issue: number | null; earlierAttempts: number[] }
	| { kind: 'unknown'; reason: string };

/** The issue an agent PR closes, from `Closes #N` in its body (design decision 5). */
export function linkedIssue(body: string | null): number | null {
	const match = /\bcloses #(\d+)/i.exec(body ?? '');
	return match ? Number(match[1]) : null;
}

function verifyOf(checkRuns: readonly RawCheckRun[]): Pick<PrFacts, 'verify' | 'verifyUrl'> {
	// Only GitHub Actions' own run counts: the agents' App has no Checks permission, but a
	// same-named check from any other app must not stand in for Verify.
	const run = checkRuns.find((c) => c.name === VERIFY_CHECK && c.app?.slug === 'github-actions');
	if (!run) return { verify: 'missing', verifyUrl: '' };
	if (run.status !== 'completed') return { verify: 'pending', verifyUrl: run.html_url };
	// Anything but success (failure, cancelled, timed out) sends the PR back instead of waiting forever.
	return { verify: run.conclusion === 'success' ? 'success' : 'failure', verifyUrl: run.html_url };
}

function toReview(r: RawReview): Review {
	return {
		author: r.user?.login ?? '',
		state: r.state,
		commitId: r.commit_id,
		body: r.body ?? '',
		submittedAt: r.submitted_at ?? ''
	};
}

/** Closed unmerged agent PRs that link the same issue, oldest first (design decision 5). */
function earlierAttemptsOf(closedPrs: readonly RawClosedPr[], issue: number, self: number) {
	return closedPrs
		.filter(
			(p) =>
				p.number !== self &&
				p.merged_at === null &&
				isAgentPr(
					p.user?.login ?? '',
					p.labels.map((l) => l.name)
				) &&
				linkedIssue(p.body) === issue
		)
		.map((p) => p.number)
		.toSorted((a, b) => a - b);
}

/** What the gate knows about one agent PR, from the REST responses for its current head. */
export function gatherFacts(raw: Raw, now: Date = new Date()): Gathered {
	const { pr } = raw;
	if (pr.mergeable === null) {
		return { kind: 'unknown', reason: 'GitHub is still checking whether it merges cleanly.' };
	}
	const head = pr.head.sha;
	const reviews = raw.reviews.map(toReview);
	const issue = linkedIssue(pr.body);
	const refusal = reviewerRefusal(raw.reviewerRuns, now);
	const earlierAttempts = issue === null ? [] : earlierAttemptsOf(raw.closedPrs, issue, pr.number);
	return {
		kind: 'facts',
		issue,
		earlierAttempts,
		facts: {
			files: raw.files.flatMap((f) =>
				f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]
			),
			...verifyOf(raw.checkRuns),
			behindMain: raw.behindBy > 0,
			conflicts: pr.mergeable === false,
			verdict: verdictFor(reviews, head),
			verdictReason: verdictReview(reviews, head)?.body ?? '',
			// Dispatch runs carry no PR number (run-name is the workflow name), so any unfinished
			// PR reviewer run counts, as in alerty-pl's gate: reviews then run one at a time.
			reviewInProgress: raw.reviewerRuns.some((r) => r.status !== 'completed'),
			reviewerRefused: refusal.refused,
			reviewerRetryAt: refusal.retryAt,
			closedAttempts: earlierAttempts.length
		}
	};
}
