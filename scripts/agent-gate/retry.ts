import { agentLabelProblem, type LabelTrail } from './labeller.ts';

/**
 * Re-run of an issue-worker run that the z.ai quota stopped (change zai-quota-gate, decision 6).
 * Pure functions over what GitHub reports; run.ts reads the facts and makes the call.
 */
/** GitHub's own attempt count caps the re-runs: the first run and two more. */
export const MAX_RUN_ATTEMPTS = 3;

/** z.ai's 5-hour window: the wait when a stopped run names no reset time. */
export const QUOTA_WINDOW_MS = 5 * 60 * 60 * 1000;

/** Added to every reset time: alerty measured the quota reading lagging a reset by 11–23 min. */
export const RESET_MARGIN_MS = 25 * 60 * 1000;

/** The wait after a run whose notice named a reset that had already passed (a stale reading). */
export const STALE_NOTICE_WAIT_MS = 30 * 60 * 1000;

/**
 * The quota step's notice: `… resets Sat 2026-12-12 15:52 UTC; run skipped` since 2026-12-12, or
 * `… resets at HH:MM UTC; run skipped` before. A dated reset is that instant, `stale` when it had
 * already passed at the end of the run. An undated one is the first such time at or after the run
 * ended, `stale` when that is more than the 5-hour window after the end (the reading still showed
 * a reset that had passed). Null without the notice.
 */
function noticeReset(notices: readonly Notice[], endedAt: Date): Date | 'stale' | null {
	for (const n of notices) {
		if (n.title !== 'z.ai quota') continue;
		const dated = /resets [A-Z][a-z]{2} (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC; run skipped$/.exec(
			n.message
		);
		if (dated) {
			const at = new Date(`${dated[1]}T${dated[2]}:00Z`);
			if (Number.isNaN(at.getTime())) continue;
			return at.getTime() < endedAt.getTime() - 60_000 ? 'stale' : at;
		}
		const m = /resets at (\d{2}):(\d{2}) UTC; run skipped$/.exec(n.message);
		if (!m) continue;
		const at = new Date(endedAt);
		at.setUTCHours(Number(m[1]), Number(m[2]), 0, 0);
		if (at.getTime() < endedAt.getTime() - 60_000) at.setUTCDate(at.getUTCDate() + 1);
		return at.getTime() - endedAt.getTime() <= QUOTA_WINDOW_MS ? at : 'stale';
	}
	return null;
}

/** The reset the quota step's notice names, or null without a notice or for a stale one. */
export function resetFromNotice(notices: readonly Notice[], endedAt: Date): Date | null {
	const reset = noticeReset(notices, endedAt);
	return reset instanceof Date ? reset : null;
}

/**
 * The reset in z.ai's 429 text in the agent log (`Your limit will reset at YYYY-MM-DD HH:MM:SS`).
 * That time is z.ai's, UTC+8 (design decision 4, run 48799868941). Null without the text.
 */
export function resetFromLog(log: string): Date | null {
	const m = /Your limit will reset at (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(log);
	return m ? new Date(`${m[1]}T${m[2]}+08:00`) : null;
}

/**
 * When the gate may act on a run the quota stopped (design decision 4): the notice's reset, else
 * the 429's reset, else 5 hours after the run, each plus RESET_MARGIN_MS; but after a stale notice
 * with no 429 time, STALE_NOTICE_WAIT_MS after the run.
 */
export function resumeAt(run: { notices: readonly Notice[]; log: string; endedAt: Date }): Date {
	const end = run.endedAt.getTime();
	const notice = noticeReset(run.notices, run.endedAt);
	const reset =
		(notice instanceof Date ? notice : null) ??
		resetFromLog(run.log) ??
		(notice === 'stale' ? null : new Date(end + QUOTA_WINDOW_MS));
	if (reset === null) return new Date(end + STALE_NOTICE_WAIT_MS);
	return new Date(reset.getTime() + RESET_MARGIN_MS);
}

/**
 * An issue as `GET issues?state=open&labels=agent` lists it; pull requests carry `pull_request`.
 * run.ts adds who labelled it `agent` (change agent-label-owner-only).
 */
export type RawIssue = LabelTrail & {
	number: number;
	created_at: string;
	labels: { name: string }[];
	pull_request?: unknown;
};

/** An issue-worker run as `GET actions/workflows/issue-worker.lock.yml/runs` lists it. */
export type WorkerRun = {
	id: number;
	/** The run name: `Issue worker #<issue>` (issue-worker.md `run-name`). */
	display_title: string;
	status: string;
	run_attempt: number;
	created_at: string;
	/** For a completed run, about when it ended: the time a missing reset is counted from. */
	updated_at: string;
};

export type Candidate = { issue: number; run: WorkerRun };

/** The issue number in a worker run's name, or null for runs from before the run name. */
export function issueOfRun(run: WorkerRun): number | null {
	const match = /^Issue worker #(\d+)$/.exec(run.display_title);
	return match ? Number(match[1]) : null;
}

/**
 * The run id in the gh-aw footer of an agent PR body (`<!-- gh-aw-agentic-workflow: … id: N, …`),
 * the last one when there are several, or null. Used only to leave a run that sent a PR alone, so
 * a forged footer can at most stop a re-run.
 */
export function footerRunId(body: string | null): number | null {
	const ids = [...(body ?? '').matchAll(/<!-- gh-aw-agentic-workflow:[^>]*?\bid: (\d+),/g)];
	return ids.length > 0 ? Number(ids[ids.length - 1][1]) : null;
}

type StuckInput = {
	issues: readonly RawIssue[];
	/** Issues that open agent PRs close (GitHub's closing references). */
	openPrIssues: readonly number[];
	runs: readonly WorkerRun[];
};

/**
 * The newest worker run of each open `agent` issue that no open agent PR closes, oldest issue
 * first. None while any worker run is queued or in progress: that run may be the issue's next try.
 * A run on its last attempt is left out.
 */
export function rerunCandidates(input: StuckInput): Candidate[] {
	return stuckIssues(input).filter((c) => c.run.run_attempt < MAX_RUN_ATTEMPTS);
}

/** The open `agent` issues (not pull requests) that no open agent PR closes. */
function waitingIssues(input: Omit<StuckInput, 'runs'>): RawIssue[] {
	return input.issues
		.filter((i) => i.pull_request === undefined && i.labels.some((l) => l.name === 'agent'))
		.filter((i) => !input.openPrIssues.includes(i.number));
}

/**
 * The open `agent` issues that no open agent PR closes and whose label the owner did not add, each
 * with the reason (change agent-label-owner-only): the gate starts no agent on them.
 */
export function untrustedIssues(
	input: Omit<StuckInput, 'runs'>
): { issue: number; problem: string }[] {
	return waitingIssues(input).flatMap((i) => {
		const problem = agentLabelProblem(i);
		return problem ? [{ issue: i.number, problem }] : [];
	});
}

/**
 * The newest worker run of each open `agent` issue that no open agent PR closes and whose label the
 * owner added, oldest issue first, any attempt; none while any worker run is queued or in progress.
 */
export function stuckIssues(input: StuckInput): Candidate[] {
	if (input.runs.some((r) => r.status !== 'completed')) return [];
	const candidates: Candidate[] = [];
	const issues = waitingIssues(input)
		.filter((i) => agentLabelProblem(i) === '')
		.toSorted((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
	for (const { number } of issues) {
		const newest = input.runs
			.filter((r) => issueOfRun(r) === number)
			.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
		if (newest) candidates.push({ issue: number, run: newest });
	}
	return candidates;
}

/**
 * The one run to re-run this pass, or null: the first candidate the quota stopped that sent no PR,
 * once its reset time (`resumeAt`, read from the run itself) has passed (design decisions 4, 6).
 */
export function pickRerun(input: {
	candidates: readonly (Candidate & { outcome: RunOutcome; resumeAt: Date })[];
	/** Run ids named in agent PR footers (`gh-aw-agentic-workflow … id: N`): they sent a PR. */
	footerRunIds: readonly number[];
	now: Date;
}): { issue: number; runId: number; reason: string } | null {
	for (const c of input.candidates) {
		if (c.outcome === 'other' || input.footerRunIds.includes(c.run.id)) continue;
		if (c.resumeAt.getTime() > input.now.getTime()) continue;
		const reset = c.resumeAt.toISOString().slice(0, 16).replace('T', ' ');
		return {
			issue: c.issue,
			runId: c.run.id,
			reason: `${c.run.display_title} (run ${c.run.id}, attempt ${c.run.run_attempt}) stopped on the z.ai quota (${c.outcome}); it could run again from ${reset} UTC (reset plus margin).`
		};
	}
	return null;
}

/** A check annotation of the run's pre-activation job (`GET check-runs/{id}/annotations`). */
export type Notice = { title: string; message: string };

export type RunOutcome = 'quota-skipped' | 'zai-429' | 'other';

/**
 * Why a worker run ended without its work:
 * - `quota-skipped`: the agent job was skipped and the pre-activation quota step said so;
 * - `zai-429`: the agent job failed, and Claude's final record ended on an API error with z.ai's
 *   429 text (`"terminal_reason":"api_error"` and `Request rejected (429)`, as in run 48799868941);
 * - `other`: anything else, which the gate leaves to the owner.
 */
export function classifyRun(run: {
	/** The `agent` job's conclusion, or null while it has none. */
	agentJob: string | null;
	notices: readonly Notice[];
	agentLog: string;
}): RunOutcome {
	if (run.agentJob === 'skipped') {
		const skipped = run.notices.some(
			(n) => n.title === 'z.ai quota' && n.message.endsWith('; run skipped')
		);
		return skipped ? 'quota-skipped' : 'other';
	}
	if (run.agentJob === 'failure') {
		const apiError = run.agentLog.includes('"terminal_reason":"api_error"');
		return apiError && run.agentLog.includes('Request rejected (429)') ? 'zai-429' : 'other';
	}
	return 'other';
}
