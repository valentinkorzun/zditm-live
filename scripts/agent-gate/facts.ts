import { COACH_WORKFLOW, isCoachRun, workflowOfBody, type RawActionsRun } from './coach.ts';
import { AGENT_AUTHOR, isAgentPr, type PrFacts, type WakeTimes } from './decide.ts';
import { learnedBlockProblem } from './learned.ts';
import { INLANG_SETTINGS, inlangSettingsProblem } from './inlang.ts';
import {
	fixerAnswer,
	fixRequestHead,
	GATE_LOGIN,
	isCoachWaits,
	isFixRequested,
	isNeedsOwner,
	isReviewDispatched,
	NEEDS_OWNER_LABEL
} from './markers.ts';
import { resumeAt, type Notice } from './retry.ts';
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
	/** The PR's labels; agent-needs-owner hands it to the owner (change pr-fixer, design 4). */
	labels?: { name: string }[];
	/**
	 * How many files the PR changes, by GitHub's count (`GET pulls/{n}`). The files list stops at
	 * 3000 entries, so the gate checks the list is whole (change gate-alarm-and-checks, L5).
	 */
	changed_files: number;
};
/** A file of the PR (`GET pulls/{n}/files`): `status` is added, removed, modified, renamed, … */
export type RawFile = {
	filename: string;
	previous_filename?: string;
	status?: string;
	deletions?: number;
};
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
	id?: number;
	/** The run name: `PR reviewer #<pr> <head>` (pr-reviewer.md `run-name`, zai-quota-gate 5). */
	display_title?: string;
	/** Who started this attempt: `github-actions[bot]` for the gate's dispatches. */
	triggering_actor?: { login: string } | null;
	status: string;
	conclusion: string | null;
	created_at: string;
	/** Start of the run's latest attempt; after queueing, so queue time does not count. */
	run_started_at?: string;
	updated_at: string;
	/**
	 * The run's jobs (`GET actions/runs/{id}/jobs`), read by run.ts only for runs GitHub does not
	 * list as completed (design decision 16).
	 */
	jobs?: RawJob[];
};
/** A job of a workflow run, as `GET actions/runs/{id}/jobs` lists it. */
export type RawJob = {
	name: string;
	status: string;
	conclusion: string | null;
	started_at?: string | null;
	completed_at?: string | null;
};
/** An issue a PR closes, as GitHub lists it in GraphQL `closingIssuesReferences`. */
export type RawClosingIssue = {
	number: number;
	/** `OPEN` or `CLOSED`. */
	state: string;
	labels: { nodes: { name: string }[] };
};
export type RawClosedPr = {
	number: number;
	/** Numbers of the issues GitHub lists as this PR's closing references. */
	closingIssues: number[];
	merged_at: string | null;
	user: { login: string } | null;
	labels: { name: string }[];
};

/** A comment on the PR (`GET issues/{n}/comments`). */
export type RawComment = {
	user: { login: string } | null;
	body: string | null;
	created_at: string;
};

export type Raw = {
	pr: RawPr;
	/** The issues GitHub closes when this PR merges (design decision 5). */
	closingIssues: RawClosingIssue[];
	files: RawFile[];
	checkRuns: RawCheckRun[];
	/** Commits on `main` that the head does not have (`GET compare/main...head`). */
	behindBy: number;
	reviews: RawReview[];
	reviewerRuns: RawRun[];
	closedPrs: RawClosedPr[];
	comments: RawComment[];
	/**
	 * Reviewer runs that the quota step skipped (retry.ts `classifyRun`), with their pre-activation
	 * notices; run.ts classifies only the runs `gateReviewerRuns` picks (zai-quota-gate 5).
	 */
	quotaSkips: { runId: number; notices: Notice[] }[];
	/**
	 * The Actions run the PR's gh-aw footer names, read by run.ts only when that footer says
	 * agent-coach (change agent-coach, design 3b); `run` is null when GitHub has no such run.
	 */
	coachRun?: { repo: string; run: RawActionsRun };
	/**
	 * AGENTS.md at the PR's merge base and at its head (contents API; null when the file is not
	 * there), read by run.ts only for a coach PR that changes it (change agent-coach, design 4).
	 */
	agentsMd?: { base: string | null; head: string | null };
	/**
	 * `project.inlang/settings.json` at the PR's head (null when the head has no such file), read by
	 * run.ts only when the PR changes or renames that file (change close-h1-h2, H2).
	 */
	inlangSettings?: string | null;
	/**
	 * The PR fixer's recent runs (`actions/workflows/pr-fixer.lock.yml/runs`), any PR; run.ts reads
	 * the jobs of the unfinished ones, as for the reviewer (change pr-fixer).
	 */
	fixerRuns?: RawRun[];
	/** The gate's fixer runs for this PR that the quota step skipped, with their notices. */
	fixerQuotaSkips?: { runId: number; notices: Notice[] }[];
};

/** The run name pr-fixer.md gives a dispatch for `pr` and `head`; workflows.spec.ts pins it. */
export function fixerRunName(pr: number, head: string): string {
	return `PR fixer #${pr} ${head}`;
}

/**
 * The finished PR fixer runs the gate itself dispatched for PR `pr`, any head: the run name says
 * which PR, and the actor says the gate's token started it. A hand dispatch never matches.
 */
export function gateFixerRuns(runs: readonly RawRun[], pr: number): (RawRun & { id: number })[] {
	return runs.filter(
		(r): r is RawRun & { id: number } =>
			r.id !== undefined &&
			reviewerRunFinished(r) &&
			(r.display_title ?? '').startsWith(`PR fixer #${pr} `) &&
			r.triggering_actor?.login === GATE_LOGIN
	);
}

/** A fix request with no answer stays in flight this long after the gate made it (design 11). */
export const FIX_PENDING_MS = 60 * 60 * 1000;

/** The run name pr-reviewer.md gives a dispatch for `pr` and `head`; workflows.spec.ts pins it. */
export function reviewerRunName(pr: number, head: string): string {
	return `PR reviewer #${pr} ${head}`;
}

/** The reviewer's jobs that publish its verdict; gh-aw's `wake_gate` needs all three. */
const VERDICT_JOBS = ['agent', 'detection', 'safe_outputs'];

/**
 * Whether a PR reviewer run is done for the gate (design decision 16): GitHub lists it as
 * completed, or the jobs that publish its verdict are done: `agent`, `detection` and
 * `safe_outputs` completed, or `wake_gate` (which needs those three) has started. The run's own
 * status stays `in_progress` while `wake_gate` and gh-aw's `conclusion` job run, and `wake_gate`
 * is what starts the gate, so the status alone would make the gate wait for the run that woke it.
 * The `agent` job alone is not enough: the verdict is posted by `safe_outputs` after it.
 */
export function reviewerRunFinished(run: RawRun): boolean {
	if (run.status === 'completed') return true;
	const jobs = run.jobs ?? [];
	const wake = jobs.find((j) => j.name === 'wake_gate');
	if (wake && (wake.status === 'in_progress' || wake.status === 'completed')) return true;
	return VERDICT_JOBS.every((name) =>
		jobs.some((j) => j.name === name && j.status === 'completed')
	);
}

/**
 * How a finished reviewer run ended, for the refused-reviewer check (design decision 11): the
 * run's conclusion and last update once GitHub lists it as completed; before that, its `agent`
 * job's conclusion and end, since the run's own conclusion is not set yet.
 */
function endOf(run: RawRun): { conclusion: string | null; end: string } {
	if (run.status === 'completed' || !reviewerRunFinished(run)) {
		return { conclusion: run.conclusion, end: run.updated_at };
	}
	const agent = run.jobs?.find((j) => j.name === 'agent');
	return { conclusion: agent?.conclusion ?? null, end: agent?.completed_at ?? run.updated_at };
}

/**
 * The finished reviewer runs the gate itself dispatched for this PR and head: the run name says
 * which, and the actor says the gate's token started it. A hand dispatch never matches.
 */
export function gateReviewerRuns(
	runs: readonly RawRun[],
	pr: number,
	head: string
): (RawRun & { id: number })[] {
	return runs.filter(
		(r): r is RawRun & { id: number } =>
			r.id !== undefined &&
			reviewerRunFinished(r) &&
			r.display_title === reviewerRunName(pr, head) &&
			r.triggering_actor?.login === GATE_LOGIN
	);
}

/**
 * Review tries (design decision 14, zai-quota-gate 5): the gate's markers for the head, minus its
 * runs for that head that the quota skipped, never below 0. Each marker comes with one gate
 * dispatch, and each such skipped run is one of them, so the difference is the dispatches that
 * reached a review. `hold` names when the gate may dispatch again (the newest skip's reset plus
 * the margin, retry.ts `resumeAt`) while that is still ahead. `lastSkipped`: the newest of the
 * gate's runs for the head was a quota skip, so the next marker notes it.
 */
function reviewTriesOf(
	raw: Raw,
	markers: number,
	now: Date
): { tries: number; hold: string; holdUntil: Date | null; lastSkipped: boolean } {
	const head = raw.pr.head.sha;
	const runs = gateReviewerRuns(raw.reviewerRuns, raw.pr.number, head).toSorted(
		(a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)
	);
	const skips = runs.flatMap((r) => {
		const skip = raw.quotaSkips.find((s) => s.runId === r.id);
		return skip ? [{ run: r, notices: skip.notices }] : [];
	});
	const tries = Math.max(0, markers - skips.length);
	const [newest] = skips;
	const lastSkipped = newest !== undefined && runs[0] === newest.run;
	if (!newest) return { tries, hold: '', holdUntil: null, lastSkipped };
	const at = resumeAt({
		notices: newest.notices,
		log: '',
		endedAt: new Date(newest.run.updated_at)
	});
	if (at.getTime() <= now.getTime()) return { tries, hold: '', holdUntil: null, lastSkipped };
	const hhmm = at.toISOString().slice(11, 16);
	return {
		tries,
		holdUntil: at,
		hold: `The z.ai quota skipped the PR reviewer for ${head} (run ${newest.run.id}); the gate dispatches again after ${hhmm} UTC.`,
		lastSkipped
	};
}

/** A PR reviewer run that fails faster than this died on the provider, not on the review. */
export const REFUSED_RUN_MS = 8 * 60 * 1000;
/** How long the gate stops dispatching a refused reviewer (design decision 11). */
export const REFUSAL_PAUSE_MS = 60 * 60 * 1000;

/** `at`: the retry time as a Date, for the gate's alarm; null when not refused. */
export type Refusal = { refused: boolean; retryAt: string; at: Date | null };

/**
 * Whether the PR reviewer counts as refused (design decision 11): its two newest runs each failed
 * in under REFUSED_RUN_MS, and the newer ended less than REFUSAL_PAUSE_MS before `now`.
 * `retryAt` is the UTC time (HH:MM) the gate dispatches it again.
 */
export function reviewerRefusal(runs: readonly RawRun[], now: Date): Refusal {
	const newest = runs
		.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
		.slice(0, 2);
	const diedFast = (r: RawRun) => {
		const { conclusion, end } = endOf(r);
		return (
			conclusion === 'failure' &&
			Date.parse(end) - Date.parse(r.run_started_at ?? r.created_at) < REFUSED_RUN_MS
		);
	};
	const no: Refusal = { refused: false, retryAt: '', at: null };
	if (newest.length < 2 || !newest.every(diedFast)) return no;
	const retry = Date.parse(endOf(newest[0]).end) + REFUSAL_PAUSE_MS;
	if (retry <= now.getTime()) return no;
	const at = new Date(retry);
	return { refused: true, retryAt: at.toISOString().slice(11, 16), at };
}

export type Gathered =
	| {
			kind: 'facts';
			facts: PrFacts;
			issue: number | null;
			earlierAttempts: number[];
			/** The newest gate reviewer run for this head was skipped by the z.ai quota. */
			lastReviewSkipped: boolean;
			/** The heads the gate asked fixes for, oldest first (change pr-fixer). */
			fixHeads: string[];
			/** The newest gate fixer run for this head was skipped by the z.ai quota. */
			lastFixSkipped: boolean;
	  }
	| { kind: 'unknown'; reason: string };

const ONE_ISSUE = 'an agent PR must close exactly one open issue labelled agent.';

/**
 * The issue an agent PR is linked to (design decision 5): GitHub's own closing references, the
 * issues GitHub closes on merge, never a parse of the agent-written body. It counts only when there
 * is exactly one, open and labelled `agent`; otherwise `problem` says why there is none.
 */
function linkedIssue(closing: readonly RawClosingIssue[]): {
	issue: number | null;
	problem: string;
} {
	if (closing.length === 0) return { issue: null, problem: `It closes no issue; ${ONE_ISSUE}` };
	const list = closing.map((i) => `#${i.number}`).join(', ');
	if (closing.length > 1) return { issue: null, problem: `It closes ${list}; ${ONE_ISSUE}` };
	const [only] = closing;
	if (only.state !== 'OPEN') {
		return { issue: null, problem: `It closes ${list}, which is closed; ${ONE_ISSUE}` };
	}
	if (!only.labels.nodes.some((l) => l.name === 'agent')) {
		return { issue: null, problem: `It closes ${list}, which has no label agent; ${ONE_ISSUE}` };
	}
	return { issue: only.number, problem: '' };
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
				p.closingIssues.includes(issue)
		)
		.map((p) => p.number)
		.toSorted((a, b) => a - b);
}

/**
 * When the gate last asked for a review of `head`: its newest marker for that head, or null.
 * A review's `commit_id` is not a record of what the reviewer read (GitHub moved PR #7's approval
 * to the head that `update-branch` made later), so a verdict counts only when it was submitted
 * after the gate asked for that exact head (design decision 3).
 */
function reviewAskedAt(comments: readonly RawComment[], head: string): number | null {
	const times = comments
		.filter((c) => c.user?.login === GATE_LOGIN && isReviewDispatched(c.body ?? '', head))
		.map((c) => Date.parse(c.created_at));
	return times.length === 0 ? null : Math.max(...times);
}

/**
 * Whether the PR came from the agent-coach (change agent-coach, design 3): its gh-aw footer names
 * agent-coach, and the run read for that footer is the footer's own run of the coach's lock file
 * in this repository. Anything missing means no.
 */
function isCoachPr(raw: Raw): boolean {
	const footer = workflowOfBody(raw.pr.body);
	if (footer?.workflow !== COACH_WORKFLOW || raw.coachRun === undefined) return false;
	const { run, repo } = raw.coachRun;
	return run?.id === footer.runId && isCoachRun(run, repo);
}

type FixFacts = Pick<
	PrFacts,
	'fixAttempts' | 'fixPending' | 'fixAnswer' | 'fixerRefused' | 'fixerRetryAt' | 'fixerQuotaHold'
> & {
	fixHeads: string[];
	lastFixSkipped: boolean;
	wake: Pick<WakeTimes, 'fixerRetry' | 'fixerQuota' | 'fixPending'>;
};

/**
 * What the gate knows about the PR fixer on this PR (change pr-fixer, design 3, 10 and 11). The
 * attempts are the gate's own fix requests (by GATE_LOGIN) over all heads, minus its fixer runs for
 * this PR that the quota skipped; the answer counts only from the agents' App, for the current
 * head, after the newest request for it. A request is in flight while it has no answer and the
 * fixer runs for this head or the request is under FIX_PENDING_MS old, unless the gate's newest
 * fixer run for the head was a quota skip (then `fixerQuotaHold` decides when to ask again).
 */
function fixFactsOf(raw: Raw, now: Date): FixFacts {
	const { number: pr } = raw.pr;
	const head = raw.pr.head.sha;
	const runs = raw.fixerRuns ?? [];
	const requests = raw.comments
		.filter((c) => c.user?.login === GATE_LOGIN && isFixRequested(c.body ?? ''))
		.toSorted((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
	const fixHeads = requests.map((c) => fixRequestHead(c.body ?? '') ?? '');
	const gateRuns = gateFixerRuns(runs, pr).toSorted(
		(a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)
	);
	const skipped = new Map((raw.fixerQuotaSkips ?? []).map((s) => [s.runId, s.notices]));
	const skips = gateRuns.filter((r) => skipped.has(r.id));
	const fixAttempts = Math.max(0, requests.length - skips.length);
	const newestForHead = gateRuns.find((r) => r.display_title === fixerRunName(pr, head));
	const lastFixSkipped = newestForHead !== undefined && skipped.has(newestForHead.id);

	let fixerQuotaHold = '';
	const wake: FixFacts['wake'] = {};
	const [newestSkip] = skips;
	if (newestSkip) {
		const at = resumeAt({
			notices: skipped.get(newestSkip.id) ?? [],
			log: '',
			endedAt: new Date(newestSkip.updated_at)
		});
		if (at.getTime() > now.getTime()) {
			wake.fixerQuota = at;
			fixerQuotaHold = `The z.ai quota skipped the PR fixer for ${head} (run ${newestSkip.id}); the gate asks again after ${at.toISOString().slice(11, 16)} UTC.`;
		}
	}

	const asked = requests.filter((c) => isFixRequested(c.body ?? '', head)).at(-1);
	const askedAt = asked ? Date.parse(asked.created_at) : null;
	const fixAnswer =
		raw.comments
			.filter((c) => c.user?.login === AGENT_AUTHOR)
			.filter((c) => askedAt === null || Date.parse(c.created_at) > askedAt)
			.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
			.map((c) => fixerAnswer(c.body))
			.find((a) => a !== null && a.head === head) ?? null;
	const running = runs.some(
		(r) => !reviewerRunFinished(r) && r.display_title === fixerRunName(pr, head)
	);
	const fixPending =
		askedAt !== null &&
		fixAnswer === null &&
		!lastFixSkipped &&
		(running || now.getTime() - askedAt < FIX_PENDING_MS);
	const refusal = reviewerRefusal(runs, now);
	if (refusal.at) wake.fixerRetry = refusal.at;
	if (fixPending && askedAt !== null) wake.fixPending = new Date(askedAt + FIX_PENDING_MS);
	return {
		wake,
		fixAttempts,
		fixPending,
		fixAnswer,
		fixerRefused: refusal.refused,
		fixerRetryAt: refusal.retryAt,
		fixerQuotaHold,
		fixHeads,
		lastFixSkipped
	};
}

/** The file a coach PR may change only inside its learned block. */
export const AGENTS_MD = 'AGENTS.md';

/**
 * Why a coach PR's AGENTS.md edit is out of bounds (change agent-coach, design 4), or ''. Only a
 * proven coach PR that changes AGENTS.md is checked here; for any other PR the file is forbidden.
 * A file that was not read, or is missing on either side, is a reason, never a pass.
 */
function learnedProblemOf(raw: Raw, coach: boolean, files: readonly string[]): string {
	if (!coach || !files.includes(AGENTS_MD)) return '';
	if (raw.agentsMd === undefined) return 'AGENTS.md could not be read at the base and the head.';
	const { base, head } = raw.agentsMd;
	if (base === null || head === null) {
		return `AGENTS.md is missing on the ${base === null ? 'base' : 'head'}.`;
	}
	return learnedBlockProblem(base, head);
}

/**
 * Why the inlang settings at the head must not be merged (change close-h1-h2, H2), or ''. Checked
 * only when the PR changes or renames the file; a file that was not read is a reason, never a pass.
 */
function inlangProblemOf(raw: Raw, files: readonly string[]): string {
	if (!files.includes(INLANG_SETTINGS)) return '';
	if (raw.inlangSettings === undefined) return `${INLANG_SETTINGS} could not be read at the head.`;
	return inlangSettingsProblem(raw.inlangSettings);
}

/**
 * gh-aw's markers for a run whose threat detection did not clear the output: the engine failed
 * (`threat_detection_warning.cjs` `getThreatEngineErrorMarker`, seen on PRs #7 and #61) or it found a
 * threat. gh-aw still opens the PR with a warning on top, so code hands it to the owner (M6). A
 * forged marker in an agent-written body can only stop the gate sooner.
 */
export const THREAT_MARKERS = [
	'<!-- gh-aw-threat-engine-error -->',
	'<!-- gh-aw-threat-detected -->'
];

/** The label gh-aw's safe outputs put on a PR whose threat detection did not pass (PR #61). */
export const THREAT_LABEL = 'agentic-threat-detected';

function threatProblemOf(pr: RawPr): string {
	const found = THREAT_MARKERS.filter((m) => (pr.body ?? '').includes(m));
	if ((pr.labels ?? []).some((l) => l.name === THREAT_LABEL)) found.push(`label ${THREAT_LABEL}`);
	if (found.length === 0) return '';
	return `gh-aw threat detection did not clear this PR (${found.join(', ')}); only the owner may accept it.`;
}

/** Why the files list cannot be trusted whole (L5): GitHub counts more files than it lists. */
function filesProblemOf(raw: Raw): string {
	const count = raw.pr.changed_files;
	if (typeof count !== 'number') return "GitHub's count of the PR's changed files was not read.";
	if (count === raw.files.length) return '';
	return `GitHub lists ${raw.files.length} of the ${count} files this PR changes, so the gate cannot check them all.`;
}

/** A test file: anything under tests/, or a *.spec / *.test script anywhere. */
export function isTestPath(path: string): boolean {
	return path.startsWith('tests/') || /\.(spec|test)\.[cm]?[jt]sx?$/.test(path);
}

/** The guard tests of the repository's own configuration (skills, inlang, workflows). */
const GUARD_DIR = 'tests/config/';

/**
 * Why the PR's change to the tests needs the owner (M2): it removes a test, renames one (a moved
 * test may leave the test run), or removes lines from a guard test under tests/config/. Adding and
 * editing tests stays the agents' job; only taking checks away is the owner's.
 */
function testsProblemOf(files: readonly RawFile[]): string {
	const found = files.flatMap((f) => {
		if (f.status === 'removed' && isTestPath(f.filename)) return [`${f.filename} (removed)`];
		if (f.status === 'renamed' && f.previous_filename && isTestPath(f.previous_filename)) {
			return [`${f.previous_filename} (renamed to ${f.filename})`];
		}
		if (f.status !== 'removed' && f.filename.startsWith(GUARD_DIR) && (f.deletions ?? 0) > 0) {
			return [`${f.filename} (${f.deletions} lines removed)`];
		}
		return [];
	});
	if (found.length === 0) return '';
	return `It removes or renames tests, which only the owner accepts: ${found.join(', ')}.`;
}

/** What the gate knows about one agent PR, from the REST responses for its current head. */
export function gatherFacts(raw: Raw, now: Date = new Date()): Gathered {
	const { pr } = raw;
	if (pr.mergeable === null) {
		return { kind: 'unknown', reason: 'GitHub is still checking whether it merges cleanly.' };
	}
	const head = pr.head.sha;
	const askedAt = reviewAskedAt(raw.comments, head);
	const reviews = raw.reviews
		.map(toReview)
		.filter((r) => askedAt !== null && Date.parse(r.submittedAt) > askedAt);
	const { issue, problem } = linkedIssue(raw.closingIssues);
	// Only the gate's own markers count; a forged one can only stop the gate sooner (design 14).
	const gateNotes = raw.comments
		.filter((c) => c.user?.login === GATE_LOGIN)
		.map((c) => c.body ?? '');
	const refusal = reviewerRefusal(raw.reviewerRuns, now);
	const markers = gateNotes.filter((b) => isReviewDispatched(b, head)).length;
	const { tries, hold, holdUntil, lastSkipped } = reviewTriesOf(raw, markers, now);
	const earlierAttempts = issue === null ? [] : earlierAttemptsOf(raw.closedPrs, issue, pr.number);
	const files = raw.files.flatMap((f) =>
		f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]
	);
	const coach = isCoachPr(raw);
	const { fixHeads, lastFixSkipped, wake, ...fixFacts } = fixFactsOf(raw, now);
	const wakeTimes: WakeTimes = { ...wake };
	if (refusal.at) wakeTimes.reviewerRetry = refusal.at;
	if (holdUntil) wakeTimes.quota = holdUntil;
	return {
		kind: 'facts',
		issue,
		earlierAttempts,
		lastReviewSkipped: lastSkipped,
		fixHeads,
		lastFixSkipped,
		facts: {
			...fixFacts,
			ownerHold: (pr.labels ?? []).some((l) => l.name === NEEDS_OWNER_LABEL),
			files,
			...verifyOf(raw.checkRuns),
			behindMain: raw.behindBy > 0,
			conflicts: pr.mergeable === false,
			verdict: verdictFor(reviews, head),
			verdictReason: verdictReview(reviews, head)?.body ?? '',
			// Any unfinished PR reviewer run counts, whatever its PR, as in alerty-pl's gate: reviews
			// then run one at a time (older runs carry no PR in their name). Unfinished means its
			// verdict is not published yet, not GitHub's run status (design decision 16).
			reviewInProgress: raw.reviewerRuns.some((r) => !reviewerRunFinished(r)),
			reviewerRefused: refusal.refused,
			reviewerRetryAt: refusal.retryAt,
			closedAttempts: earlierAttempts.length,
			issueProblem: problem,
			reviewTries: tries,
			ownerNotified: gateNotes.some((b) => isNeedsOwner(b, head) || isCoachWaits(b, head)),
			quotaHold: hold,
			coach,
			learnedProblem: learnedProblemOf(raw, coach, files),
			inlangProblem: inlangProblemOf(raw, files),
			threatProblem: threatProblemOf(pr),
			filesProblem: filesProblemOf(raw),
			testsProblem: testsProblemOf(raw.files),
			wakeTimes
		}
	};
}
