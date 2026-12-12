import {
	MAX_FIX_ATTEMPTS,
	MAX_REVIEW_TRIES,
	NEEDS_OWNER_LABEL,
	type FixerAnswer
} from './markers.ts';
import { COACH_PATHS, forbiddenFiles } from './paths.ts';
import type { Verdict } from './verdict.ts';

/** Agent PRs are opened by the agents' GitHub App (design decision 2). */
export const AGENT_AUTHOR = 'zditm-live-agents[bot]';

/** Closed unmerged agent PRs per issue before it is given up (spec "Agents give up…"). */
export const MAX_ATTEMPTS = 2;

/** What the gate knows about one agent PR's current head. */
export type PrFacts = {
	files: string[];
	verify: 'success' | 'failure' | 'pending' | 'missing';
	verifyUrl: string;
	behindMain: boolean;
	conflicts: boolean;
	verdict: Verdict;
	verdictReason: string;
	reviewInProgress: boolean;
	/** The PR reviewer's last two runs died fast (design decision 11); retry at `reviewerRetryAt`. */
	reviewerRefused: boolean;
	/** UTC HH:MM of the next dispatch while the reviewer is refused; '' otherwise. */
	reviewerRetryAt: string;
	/** Closed unmerged agent PRs of the linked issue, not counting this one. */
	closedAttempts: number;
	/** Why the PR has no checked linked issue (design decision 5); '' when it has one. */
	issueProblem: string;
	/** The gate's reviewer dispatches for the current head, from its own PR comments (design 14). */
	reviewTries: number;
	/** The gate already told the owner that this head got no verdict. */
	ownerNotified: boolean;
	/**
	 * Why the reviewer must not start now: the z.ai quota is at the reviewer's limit (change
	 * zai-quota-gate, decision 5). '' when there is quota or no reading.
	 */
	quotaHold: string;
	/**
	 * The gate proved this PR came from the agent-coach: its gh-aw footer and the Actions run it
	 * names (change agent-coach, design 3).
	 */
	coach: boolean;
	/**
	 * Why a coach PR's AGENTS.md edit breaks the learned-block bounds (change agent-coach, design
	 * 4); '' when it keeps them, leaves AGENTS.md alone, or the PR is not the coach's.
	 */
	learnedProblem: string;
	/**
	 * Why the PR's `project.inlang/settings.json` must not be merged (change close-h1-h2, H2): a
	 * `modules` key or a URL; '' when the PR leaves the file alone or the file is clean.
	 */
	inlangProblem: string;
	/** The PR has the label agent-needs-owner: the gate leaves it alone (change pr-fixer, 4). */
	ownerHold: boolean;
	/**
	 * The gate's fix requests on this PR, over all its heads, minus those whose fixer run the z.ai
	 * quota skipped (change pr-fixer, design 3).
	 */
	fixAttempts: number;
	/**
	 * A fix request for the current head has no fixer answer, and the fixer runs or the request is
	 * under an hour old (design 11).
	 */
	fixPending: boolean;
	/** The PR fixer's answer for the current head, or null. */
	fixAnswer: FixerAnswer | null;
	/** The PR fixer's last two runs died fast; retry at `fixerRetryAt` (as the reviewer's). */
	fixerRefused: boolean;
	/** UTC HH:MM of the next fix request while the fixer is refused; '' otherwise. */
	fixerRetryAt: string;
	/** Why the fixer must not start now: the z.ai quota skipped its last run; '' otherwise. */
	fixerQuotaHold: string;
	/**
	 * Why gh-aw's threat detection leaves the PR to the owner: its body carries the engine-error or
	 * threat-detected marker (change gate-alarm-and-checks, M6); '' otherwise.
	 */
	threatProblem: string;
	/** Why the gate cannot trust the PR's file list: GitHub lists fewer files than the PR has (L5). */
	filesProblem: string;
	/** Why the PR goes to the owner for its tests: it removes or renames a test, or cuts tests/config (M2). */
	testsProblem: string;
	/** When each known wait ends, for the gate's alarm (change gate-alarm-and-checks, item 1). */
	wakeTimes: WakeTimes;
};

/** The ends of the waits the gate can time; each is set only while that wait is ahead. */
export type WakeTimes = {
	/** The refused reviewer may be dispatched again. */
	reviewerRetry?: Date;
	/** The z.ai quota reset plus margin after the reviewer's last skip. */
	quota?: Date;
	/** The refused fixer may be asked again. */
	fixerRetry?: Date;
	/** The z.ai quota reset plus margin after the fixer's last skip. */
	fixerQuota?: Date;
	/** A fix request with no answer stops counting as in flight. */
	fixPending?: Date;
};

export type Action =
	/** `until`: when the wait ends, if the gate knows; the alarm wakes the gate then (item 1). */
	| { kind: 'wait'; reason: string; needsOwner?: true; until?: Date }
	| { kind: 'dispatch-review' }
	| { kind: 'update-branch' }
	| { kind: 'merge' }
	| { kind: 'send-back'; reason: string }
	| { kind: 'give-up'; reason: string }
	/** Close a coach PR with the reason; it has no issue, so no agent is started. */
	| { kind: 'close'; reason: string }
	/** Keep the PR open and start the PR fixer on its head (change pr-fixer). */
	| { kind: 'request-fix'; reason: string }
	/** Keep the PR open, label it agent-needs-owner and stop working on it (change pr-fixer, 4). */
	| { kind: 'hand-to-owner'; reason: string };

/** The gate takes only PRs the App opened with the label `agent`; people's PRs are left alone. */
export function isAgentPr(author: string, labels: readonly string[]): boolean {
	return author === AGENT_AUTHOR && labels.includes('agent');
}

/** A wait that ends at `until` when that is known; no `until` key otherwise. */
function waitUntil(reason: string, until: Date | undefined): Action {
	return until ? { kind: 'wait', reason, until } : { kind: 'wait', reason };
}

/** Closing this PR would be the issue's last allowed attempt: give up instead of sending back. */
function sendBack(f: PrFacts, reason: string): Action {
	return f.closedAttempts + 1 >= MAX_ATTEMPTS
		? { kind: 'give-up', reason }
		: { kind: 'send-back', reason };
}

/**
 * A defect the fixer can fix in the PR's own branch (change pr-fixer, design 2 to 4 and 11): ask
 * for a fix while attempts remain and none is in flight; a "no fix" or the last attempt spent hands
 * the PR to the owner. A pushed fix moves the head, so a "fixed" answer for the current head means
 * the push did not land: that attempt is spent like one without an answer.
 */
function fix(f: PrFacts, reason: string): Action {
	if (f.fixAnswer?.outcome === 'no-fix') {
		return { kind: 'hand-to-owner', reason: `The PR fixer found no fix: ${f.fixAnswer.cause}` };
	}
	if (f.fixPending) {
		return waitUntil('The PR fixer is working on this head.', f.wakeTimes.fixPending);
	}
	if (f.fixAttempts >= MAX_FIX_ATTEMPTS) {
		return {
			kind: 'hand-to-owner',
			reason: `${reason} It is still there after ${MAX_FIX_ATTEMPTS} fix attempts.`
		};
	}
	if (f.fixerRefused) {
		return waitUntil(
			`The PR fixer failed twice in a row within minutes; next try at ${f.fixerRetryAt} UTC.`,
			f.wakeTimes.fixerRetry
		);
	}
	// A fixer started in a quota hole skips itself; the wait posts no request, so spends no attempt.
	if (f.fixerQuotaHold) return waitUntil(f.fixerQuotaHold, f.wakeTimes.fixerQuota);
	return { kind: 'request-fix', reason };
}

/**
 * A PR the gate proved the coach's (change agent-coach, design 5). It links no issue and gets no
 * reviewer: the coach paths, the learned-block bounds and Verify are checked, a failure closes it,
 * and a pass waits for the owner. The gate never merges, updates or reviews it.
 */
function decideCoach(f: PrFacts): Action {
	const forbidden = forbiddenFiles(f.files, COACH_PATHS);
	if (forbidden.length > 0) {
		return {
			kind: 'close',
			reason: `It changes files the coach may not change: ${forbidden.join(', ')}`
		};
	}
	if (f.learnedProblem) return { kind: 'close', reason: f.learnedProblem };
	if (f.verify === 'failure') return { kind: 'close', reason: `Verify failed: ${f.verifyUrl}` };
	if (f.verify !== 'success') return { kind: 'wait', reason: `Verify is ${f.verify}.` };
	return {
		kind: 'wait',
		reason:
			'It passed the origin, path, learned-block and Verify checks; only the owner merges a coach PR.',
		needsOwner: true
	};
}

/**
 * One action for one agent PR (spec agent-pipeline: "Gate merges only fully checked…",
 * "Failed agent pull requests go back…", "Agents give up…"; change agent-coach for coach PRs).
 */
export function decide(f: PrFacts): Action {
	// The owner took the PR (change pr-fixer, design 4): no merge, update, review, fix or close.
	if (f.ownerHold) {
		return { kind: 'wait', reason: `The owner has this PR (label ${NEEDS_OWNER_LABEL}).` };
	}
	// gh-aw's threat detection did not clear the PR, or GitHub's file list is cut short: code cannot
	// check what it cannot see, so the owner has it (change gate-alarm-and-checks, M6 and L5).
	if (f.threatProblem) return { kind: 'hand-to-owner', reason: f.threatProblem };
	if (f.filesProblem) return { kind: 'hand-to-owner', reason: f.filesProblem };
	if (f.coach) return decideCoach(f);
	// No checked linked issue: close the PR and start no agent (plan dispatches nobody without one).
	if (f.issueProblem) return { kind: 'send-back', reason: f.issueProblem };
	// A fix in the same branch would itself change the forbidden file: close and redo, as before.
	const forbidden = forbiddenFiles(f.files);
	if (forbidden.length > 0) {
		return sendBack(f, `It changes files agents may not change: ${forbidden.join(', ')}`);
	}
	// Checked in code, not only by a test the same PR could delete; a fix would edit it again.
	if (f.inlangProblem) return sendBack(f, f.inlangProblem);
	// Removing a test is the cheapest way to a green Verify; only the owner accepts that (M2).
	if (f.testsProblem) return { kind: 'hand-to-owner', reason: f.testsProblem };
	if (f.conflicts) return fix(f, 'It conflicts with main.');
	if (f.verify === 'failure') return fix(f, `Verify failed: ${f.verifyUrl}`);
	if (f.verify !== 'success') return { kind: 'wait', reason: `Verify is ${f.verify}.` };
	if (f.verdict === 'reject') {
		return { kind: 'give-up', reason: `The PR reviewer rejected it: ${f.verdictReason}` };
	}
	if (f.verdict === 'changes') {
		return fix(f, `The PR reviewer asked for changes: ${f.verdictReason}`);
	}
	if (f.behindMain) return { kind: 'update-branch' };
	if (f.verdict === 'none') {
		if (f.reviewInProgress) return { kind: 'wait', reason: 'The PR reviewer is running.' };
		if (f.reviewTries >= MAX_REVIEW_TRIES) {
			return {
				kind: 'wait',
				reason: `The PR reviewer gave no verdict on this head in ${MAX_REVIEW_TRIES} tries; the owner decides.`,
				needsOwner: true
			};
		}
		if (f.reviewerRefused) {
			return waitUntil(
				`The PR reviewer failed twice in a row within minutes; next try at ${f.reviewerRetryAt} UTC.`,
				f.wakeTimes.reviewerRetry
			);
		}
		// A reviewer started in a quota hole skips itself, and that would spend one of the head's
		// two tries; the wait posts no try marker.
		if (f.quotaHold) return waitUntil(f.quotaHold, f.wakeTimes.quota);
		return { kind: 'dispatch-review' };
	}
	return { kind: 'merge' };
}
