/**
 * One gate step as pure functions: the composition run.ts carries out, so the scenario replay
 * (scenarios.spec.ts, design decision 17) tests exactly what the gate runs. run.ts only reads
 * GitHub, calls these, and makes the writes they return.
 */
import { decide, type Action } from './decide.ts';
import { gatherFacts, type Raw, type RawComment } from './facts.ts';
import { GATE_LOGIN, isWorkerNoPr, workerNoPr } from './markers.ts';
import { plan, type Call } from './plan.ts';
import {
	classifyRun,
	MAX_RUN_ATTEMPTS,
	pickRerun,
	resumeAt,
	stuckIssues,
	untrustedIssues,
	type Notice,
	type RawIssue,
	type WorkerRun
} from './retry.ts';

export type PrStep = {
	/** The line run.ts logs for this PR. */
	line: string;
	/** null while GitHub has not said whether the PR merges cleanly. */
	action: Action | null;
	calls: Call[];
	/** When the wait this step chose ends, if known: the gate's alarm (gate-alarm-and-checks, 1). */
	wakeAt: Date | null;
};

/** What the gate does with one agent PR at `now`, from the REST facts of its current head. */
export function prStep(raw: Raw, now: Date): PrStep {
	const { number } = raw.pr;
	const head = raw.pr.head.sha;
	const short = head.slice(0, 7);
	const gathered = gatherFacts(raw, now);
	if (gathered.kind === 'unknown') {
		return {
			line: `#${number} ${short}: wait (${gathered.reason})`,
			action: null,
			calls: [],
			wakeAt: null
		};
	}
	const action = decide(gathered.facts);
	const { issue, earlierAttempts, lastReviewSkipped, fixHeads, lastFixSkipped } = gathered;
	const { reviewTries, ownerNotified, fixAttempts } = gathered.facts;
	const calls = plan(action, {
		pr: number,
		head,
		issue,
		earlierAttempts,
		reviewTries,
		ownerNotified,
		previousSkipped: lastReviewSkipped,
		fixAttempts,
		previousFixSkipped: lastFixSkipped,
		fixHeads
	});
	const why = 'reason' in action ? ` (${action.reason})` : '';
	const wakeAt = action.kind === 'wait' ? (action.until ?? null) : null;
	return { line: `#${number} ${short}: ${action.kind}${why}`, action, calls, wakeAt };
}

/** What GitHub says about one worker run that ended without its work. */
export type RunFacts = {
	/** The `agent` job's conclusion, or null while it has none. */
	agentJob: string | null;
	/** The pre-activation job's annotations. */
	notices: Notice[];
	/** The agent job's log, read only when that job failed. */
	agentLog: string;
};

export type RerunInput = {
	issues: readonly RawIssue[];
	/** Issues that open agent PRs close (GitHub's closing references). */
	openPrIssues: readonly number[];
	runs: readonly WorkerRun[];
	/** Run ids named in agent PR footers: those runs sent a PR. */
	footerRunIds: readonly number[];
	/** The facts of each candidate run; run.ts reads them only for candidates. */
	factsOf: (runId: number) => RunFacts;
	now: Date;
};

export type RerunStep = {
	lines: string[];
	call: Call | null;
	/** The earliest time a quota-stopped run may be re-run, still ahead: the alarm (item 1). */
	wakeAt: Date | null;
	/** Newest worker runs that ended without a PR and will not be re-run (reliability 4). */
	noPr: { issue: number; runId: number }[];
};

/**
 * The re-run pass (change zai-quota-gate, decision 6): at most one issue-worker run to re-run, the
 * first candidate the z.ai quota stopped whose reset time, read from the run itself, has passed.
 */
export function rerunStep(input: RerunInput): RerunStep {
	// The owner did not add these issues' label agent: no re-run and no note (agent-label-owner-only).
	const skipped = untrustedIssues(input).map((u) => `Re-run: skipped: ${u.problem}`);
	const stuck = stuckIssues(input).filter((c) => !input.footerRunIds.includes(c.run.id));
	if (stuck.length === 0) {
		return {
			lines: [...skipped, 'Re-run: no stuck agent issue.'],
			call: null,
			wakeAt: null,
			noPr: []
		};
	}
	const lines: string[] = [...skipped];
	const noPr: RerunStep['noPr'] = [];
	let wakeAt: Date | null = null;
	let call: Call | null = null;
	for (const candidate of stuck) {
		if (candidate.run.run_attempt >= MAX_RUN_ATTEMPTS) {
			noPr.push({ issue: candidate.issue, runId: candidate.run.id });
			continue;
		}
		const facts = input.factsOf(candidate.run.id);
		const outcome = classifyRun(facts);
		if (outcome === 'other') {
			noPr.push({ issue: candidate.issue, runId: candidate.run.id });
			lines.push(`Re-run: #${candidate.issue} run ${candidate.run.id} (other): not now.`);
			continue;
		}
		const at = resumeAt({
			notices: facts.notices,
			log: facts.agentLog,
			endedAt: new Date(candidate.run.updated_at)
		});
		const pick = pickRerun({
			candidates: [{ ...candidate, outcome, resumeAt: at }],
			footerRunIds: input.footerRunIds,
			now: input.now
		});
		if (pick === null) {
			lines.push(
				`Re-run: #${candidate.issue} run ${candidate.run.id} (${outcome}, reset ${at.toISOString()}): not now.`
			);
			if (wakeAt === null || at.getTime() < wakeAt.getTime()) wakeAt = at;
			continue;
		}
		// One re-run per pass; another one already due waits for a later pass (a PR's CI, the cron).
		if (call !== null) continue;
		lines.push(`Re-run: ${pick.reason}`);
		call = {
			token: 'actions',
			method: 'POST',
			path: `/actions/runs/${pick.runId}/rerun`,
			body: {}
		};
	}
	return { lines, call, wakeAt, noPr };
}

/**
 * One comment on each issue whose worker run ended without a PR (reliability 4), unless the gate
 * already left one for that run; only the gate's own comments count.
 */
export function noPrNotes(
	noPr: RerunStep['noPr'],
	commentsOf: (issue: number) => readonly RawComment[],
	repo: string
): Call[] {
	return noPr
		.filter(
			({ issue, runId }) =>
				!commentsOf(issue).some(
					(c) => c.user?.login === GATE_LOGIN && isWorkerNoPr(c.body ?? '', runId)
				)
		)
		.map(({ issue, runId }) => ({
			token: 'actions',
			method: 'POST',
			path: `/issues/${issue}/comments`,
			body: { body: workerNoPr(runId, repo) }
		}));
}
