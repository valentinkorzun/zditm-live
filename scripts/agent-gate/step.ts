/**
 * One gate step as pure functions: the composition run.ts carries out, so the scenario replay
 * (scenarios.spec.ts, design decision 17) tests exactly what the gate runs. run.ts only reads
 * GitHub, calls these, and makes the writes they return.
 */
import { decide, type Action } from './decide.ts';
import { gatherFacts, type Raw } from './facts.ts';
import { plan, type Call } from './plan.ts';
import {
	classifyRun,
	pickRerun,
	rerunCandidates,
	resumeAt,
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
};

/** What the gate does with one agent PR at `now`, from the REST facts of its current head. */
export function prStep(raw: Raw, now: Date): PrStep {
	const { number } = raw.pr;
	const head = raw.pr.head.sha;
	const short = head.slice(0, 7);
	const gathered = gatherFacts(raw, now);
	if (gathered.kind === 'unknown') {
		return { line: `#${number} ${short}: wait (${gathered.reason})`, action: null, calls: [] };
	}
	const action = decide(gathered.facts);
	const { issue, earlierAttempts, lastReviewSkipped, fixHeads, lastFixSkipped } = gathered;
	const { reviewTries, ownerNotified, coach, fixAttempts } = gathered.facts;
	const calls = plan(action, {
		pr: number,
		head,
		issue,
		earlierAttempts,
		reviewTries,
		ownerNotified,
		previousSkipped: lastReviewSkipped,
		coach,
		fixAttempts,
		previousFixSkipped: lastFixSkipped,
		fixHeads
	});
	const why = 'reason' in action ? ` (${action.reason})` : '';
	return { line: `#${number} ${short}: ${action.kind}${why}`, action, calls };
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

export type RerunStep = { lines: string[]; call: Call | null };

/**
 * The re-run pass (change zai-quota-gate, decision 6): at most one issue-worker run to re-run, the
 * first candidate the z.ai quota stopped whose reset time, read from the run itself, has passed.
 */
export function rerunStep(input: RerunInput): RerunStep {
	const candidates = rerunCandidates(input);
	if (candidates.length === 0) return { lines: ['Re-run: no stuck agent issue.'], call: null };
	const lines: string[] = [];
	for (const candidate of candidates) {
		const facts = input.factsOf(candidate.run.id);
		const outcome = classifyRun(facts);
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
			const when = outcome === 'other' ? '' : `, reset ${at.toISOString()}`;
			lines.push(
				`Re-run: #${candidate.issue} run ${candidate.run.id} (${outcome}${when}): not now.`
			);
			continue;
		}
		lines.push(`Re-run: ${pick.reason}`);
		return {
			lines,
			call: {
				token: 'actions',
				method: 'POST',
				path: `/actions/runs/${pick.runId}/rerun`,
				body: {}
			}
		};
	}
	return { lines, call: null };
}
