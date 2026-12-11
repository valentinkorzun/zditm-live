/**
 * Proof that an agent PR came from the agent-coach (change agent-coach, design 3). Two facts, both
 * needed: (a) the gh-aw footer at the very end of the body names `agent-coach`, and (b) GitHub
 * Actions reports the footer's run as a run of the coach's lock file in this repository. The title,
 * the labels and any text the agent writes count for nothing.
 */

/** The workflow id of the coach in gh-aw's footer. */
export const COACH_WORKFLOW = 'agent-coach';

/** The file every coach run runs, as the Actions API reports it in a run's `path`. */
export const COACH_RUN_PATH = '.github/workflows/agent-coach.lock.yml';

const WORKFLOW_ID = /<!-- gh-aw-workflow-id: *([a-z0-9-]+) *-->/g;
const RUN_MARKER = /<!-- gh-aw-agentic-workflow:[^>]*?-->/g;
/** Any gh-aw marker comment: the only text allowed after the last workflow id. */
const GH_AW_MARKER = /<!-- gh-aw-[a-z-]+:[\s\S]*?-->/g;

/**
 * The workflow and run the gh-aw footer names, or null (design 3a, as alerty-pl's `workflow_of`):
 * - the last `gh-aw-workflow-id` marker and the `workflow_id` of the last `gh-aw-agentic-workflow`
 *   marker agree;
 * - that run marker comes after the last workflow id, so both are part of the footer;
 * - nothing but gh-aw markers and whitespace follows the last workflow id.
 * gh-aw appends the footer after the agent's text, so a footer the agent copies into its text is
 * never the last one.
 */
export function workflowOfBody(
	body: string | null
): { workflow: string; runId: number } | null {
	const text = body ?? '';
	const ids = [...text.matchAll(WORKFLOW_ID)];
	const lastId = ids.at(-1);
	if (lastId === undefined) return null;
	const tail = text.slice(lastId.index);
	if (tail.replace(GH_AW_MARKER, '').trim() !== '') return null;
	const run = [...tail.matchAll(RUN_MARKER)].at(-1)?.[0];
	if (run === undefined) return null;
	const workflow = /\bworkflow_id: *([a-z0-9-]+)/.exec(run)?.[1];
	const runId = /\bid: (\d+),/.exec(run)?.[1];
	if (workflow !== lastId[1] || runId === undefined) return null;
	return { workflow, runId: Number(runId) };
}

/** The fields of `GET /repos/{repo}/actions/runs/{id}` the proof reads; null when there is none. */
export type RawActionsRun = {
	id?: number;
	path?: string;
	repository?: { full_name?: string };
} | null;

/**
 * Whether a run, as the Actions API returned it, is a run of the coach's lock file in `repo`
 * (design 3b). A missing run (404) is null and never the coach's.
 */
export function isCoachRun(run: RawActionsRun, repo: string): boolean {
	return run?.path === COACH_RUN_PATH && run.repository?.full_name === repo;
}
