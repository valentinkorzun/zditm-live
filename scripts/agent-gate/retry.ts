/**
 * Re-run of an issue-worker run that the z.ai quota stopped (change zai-quota-gate, decision 6).
 * Pure functions over what GitHub reports; run.ts reads the facts and makes the call.
 */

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
