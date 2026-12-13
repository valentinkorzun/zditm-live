/**
 * Agent PR gate (design decision 4): for every open agent PR, read the facts from the GitHub REST
 * API, let `decide` pick one action, and carry it out. All judgement lives in the tested modules
 * (facts.ts, decide.ts, plan.ts); this file only reads and writes.
 *
 * Usage: node scripts/agent-gate/run.ts [--dry-run]
 * Env: GITHUB_TOKEN (reads; dispatch, comment, label, close), APP_TOKEN (merge, update-branch),
 * GITHUB_REPOSITORY (owner/name; locally taken from the `origin` remote).
 */
import { execFileSync } from 'node:child_process';
import { alarmCall } from './alarm.ts';
import { isAgentPr } from './decide.ts';
import { INLANG_SETTINGS } from './inlang.ts';
import { agentLabeller, LABEL_EVENTS_SELECTION, type LabelTrail } from './labeller.ts';
import {
	gateFixerRuns,
	gateReviewerRuns,
	VERIFY_CHECK,
	type Raw,
	type RawClosedPr,
	type RawClosingIssue,
	type RawComment,
	type RawJob as FactsJob,
	type RawRun
} from './facts.ts';
import type { Call } from './plan.ts';
import {
	classifyRun,
	footerRunId,
	rerunCandidates,
	stuckIssues,
	type Notice,
	type RawIssue,
	type RunOutcome,
	type WorkerRun
} from './retry.ts';
import { noPrNotes, prStep, rerunStep, type RunFacts } from './step.ts';

type OpenPr = Raw['pr'] & { user: { login: string } | null; labels: { name: string }[] };
type RestClosedPr = Omit<RawClosedPr, 'closingIssues'>;

const dryRun = process.argv.includes('--dry-run');
const repo = process.env.GITHUB_REPOSITORY || repoFromOrigin();
const tokens = { actions: process.env.GITHUB_TOKEN, app: process.env.APP_TOKEN };
if (!tokens.actions) throw new Error('GITHUB_TOKEN is not set');

function repoFromOrigin(): string {
	const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
	const match = /github\.com[:/](.+?)(?:\.git)?$/.exec(url);
	if (!match) throw new Error(`Cannot read owner/name from origin: ${url}`);
	return match[1];
}

async function api<T>(
	path: string,
	init: { method?: string; body?: unknown; token?: string } = {}
): Promise<T> {
	const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
		method: init.method ?? 'GET',
		headers: {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${init.token ?? tokens.actions}`,
			'x-github-api-version': '2022-11-28',
			...(init.body ? { 'content-type': 'application/json' } : {})
		},
		body: init.body ? JSON.stringify(init.body) : undefined
	});
	if (!res.ok)
		throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`);
	return (res.status === 204 ? undefined : await res.json()) as T;
}

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
	const res = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: {
			authorization: `Bearer ${tokens.actions}`,
			'content-type': 'application/json'
		},
		body: JSON.stringify({ query, variables })
	});
	const json = (await res.json()) as { data?: T; errors?: unknown };
	if (!res.ok || json.errors || !json.data) {
		throw new Error(`GraphQL: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
	}
	return json.data;
}

const [owner, name] = repo.split('/');

/**
 * The issues GitHub closes when PR `number` merges: its closing references (design decision 5),
 * each with its label events (change agent-label-owner-only). `first: 10` is enough: more than one
 * already means no linked issue.
 */
async function closingIssues(number: number): Promise<RawClosingIssue[]> {
	type Data = {
		repository: { pullRequest: { closingIssuesReferences: { nodes: RawClosingIssue[] } } };
	};
	const data = await graphql<Data>(
		`
			query ($owner: String!, $name: String!, $number: Int!) {
				repository(owner: $owner, name: $name) {
					pullRequest(number: $number) {
						closingIssuesReferences(first: 10) {
							nodes {
								number
								state
								labels(first: 50) {
									nodes {
										name
									}
								}
								${LABEL_EVENTS_SELECTION}
							}
						}
					}
				}
			}
		`,
		{ owner, name, number }
	);
	return data.repository.pullRequest.closingIssuesReferences.nodes;
}

/** An issue's label events (change agent-label-owner-only), for the re-run pass. */
async function labelEvents(number: number): Promise<LabelTrail['timelineItems']> {
	type Data = { repository: { issue: Pick<Required<LabelTrail>, 'timelineItems'> } };
	const data = await graphql<Data>(
		`
			query ($owner: String!, $name: String!, $number: Int!) {
				repository(owner: $owner, name: $name) {
					issue(number: $number) {
						${LABEL_EVENTS_SELECTION}
					}
				}
			}
		`,
		{ owner, name, number }
	);
	return data.repository.issue.timelineItems;
}

/** Repository permissions read in this gate run, by login. */
const permissions = new Map<string, string>();

/**
 * The permission of the newest `agent` labeller of an issue, added to its trail: read only for a
 * `User` (a Bot is refused by its type), from `collaborators/{login}/permission`, which is what
 * gh-aw's own role check reads (`check_permissions_utils.cjs`).
 */
async function withLabellerPermission<T extends LabelTrail>(issue: T): Promise<T> {
	const actor = agentLabeller(issue.timelineItems?.nodes ?? []);
	if (actor?.__typename !== 'User') return issue;
	let permission = permissions.get(actor.login);
	if (permission === undefined) {
		permission = (
			await api<{ permission: string }>(
				`/collaborators/${encodeURIComponent(actor.login)}/permission`
			)
		).permission;
		permissions.set(actor.login, permission);
	}
	return { ...issue, labellerPermission: permission };
}

/** Closed unmerged agent PRs with the numbers of the issues each one would have closed. */
async function closedAgentPrs(): Promise<RawClosedPr[]> {
	const closed = (await all<RestClosedPr>('/pulls?state=closed')).filter(
		(p) =>
			p.merged_at === null &&
			isAgentPr(
				p.user?.login ?? '',
				p.labels.map((l) => l.name)
			)
	);
	const result: RawClosedPr[] = [];
	for (const p of closed) {
		const issues = await closingIssues(p.number);
		result.push({ ...p, closingIssues: issues.map((i) => i.number) });
	}
	return result;
}

/** Every page of a list endpoint (`per_page=100`). */
async function all<T>(path: string): Promise<T[]> {
	const items: T[] = [];
	for (let page = 1; ; page++) {
		const sep = path.includes('?') ? '&' : '?';
		const batch = await api<T[]>(`${path}${sep}per_page=100&page=${page}`);
		items.push(...batch);
		if (batch.length < 100) return items;
	}
}

/** `mergeable` is null while GitHub computes it; ask once more after a short pause. */
async function prDetail(number: number): Promise<Raw['pr']> {
	const first = await api<Raw['pr']>(`/pulls/${number}`);
	if (first.mergeable !== null) return first;
	await new Promise((resolve) => setTimeout(resolve, 3000));
	return api<Raw['pr']>(`/pulls/${number}`);
}

/** A file's text at a commit (contents API, raw), or null when it is not there. */
async function fileAt(path: string, ref: string): Promise<string | null> {
	const res = await fetch(
		`https://api.github.com/repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`,
		{
			headers: {
				accept: 'application/vnd.github.raw+json',
				authorization: `Bearer ${tokens.actions}`,
				'x-github-api-version': '2022-11-28'
			}
		}
	);
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`GET /contents/${path}@${ref}: ${res.status}`);
	return res.text();
}

async function carryOut(call: Call): Promise<void> {
	const token = tokens[call.token];
	if (!token) throw new Error(`${call.token === 'app' ? 'APP_TOKEN' : 'GITHUB_TOKEN'} is not set`);
	await api(call.path, { method: call.method, body: call.body, token });
}

async function main(): Promise<number> {
	const open = await all<OpenPr>('/pulls?state=open');
	const agentPrs = open.filter((p) =>
		isAgentPr(
			p.user?.login ?? '',
			p.labels.map((l) => l.name)
		)
	);
	console.log(`${repo}: ${open.length} open PRs, ${agentPrs.length} agent PRs.`);

	// The ends of the waits this pass knows (change gate-alarm-and-checks, item 1).
	const wakes: Date[] = [];
	let failed = agentPrs.length > 0 ? await prPass(agentPrs, wakes) : 0;
	try {
		await rerunPass(agentPrs, wakes);
	} catch (error) {
		failed++;
		console.error(`re-run: ${error instanceof Error ? error.message : String(error)}`);
	}
	try {
		await setAlarm(wakes);
	} catch (error) {
		failed++;
		console.error(`alarm: ${error instanceof Error ? error.message : String(error)}`);
	}
	return failed === 0 ? 0 : 1;
}

/**
 * One gate-timer dispatch for the earliest known wait end, so the gate comes back on time without
 * the cron (alarm.ts). The timer's concurrency group keeps only this newest alarm.
 */
async function setAlarm(wakes: readonly Date[]): Promise<void> {
	const call = alarmCall(wakes, new Date());
	if (!call) return;
	console.log(
		`Alarm: ${dryRun ? 'would ' : ''}${call.method} ${call.path} at ${String((call.body.inputs as { at: string }).at)}`
	);
	if (!dryRun) await carryOut(call);
}

/** What GitHub lists for a job of a run (`GET actions/runs/{id}/jobs`). */
type RawJob = FactsJob & { id: number; check_run_url: string };

/** The agent job's log as text (`GET actions/jobs/{id}/logs` answers with a redirect to it). */
async function jobLog(jobId: number): Promise<string> {
	const res = await fetch(`https://api.github.com/repos/${repo}/actions/jobs/${jobId}/logs`, {
		headers: { authorization: `Bearer ${tokens.actions}`, accept: 'application/vnd.github+json' }
	});
	if (!res.ok) throw new Error(`GET job ${jobId} logs: ${res.status}`);
	return res.text();
}

/** The facts a stopped run is judged on (retry.ts `classifyRun`), read from GitHub. */
async function runFacts(runId: number): Promise<RunFacts> {
	const { jobs } = await api<{ jobs: RawJob[] }>(`/actions/runs/${runId}/jobs?per_page=100`);
	const agent = jobs.find((j) => j.name === 'agent');
	const pre = jobs.find((j) => j.name === 'pre_activation');
	const notices = pre
		? await api<Notice[]>(`/check-runs/${pre.check_run_url.split('/').pop()}/annotations`)
		: [];
	const agentLog = agent?.conclusion === 'failure' ? await jobLog(agent.id) : '';
	return { agentJob: agent?.conclusion ?? null, notices, agentLog };
}

/** Why one agent run ended without its work (retry.ts `classifyRun`). */
async function outcomeOf(runId: number): Promise<{ outcome: RunOutcome; notices: Notice[] }> {
	const facts = await runFacts(runId);
	return { outcome: classifyRun(facts), notices: facts.notices };
}

/**
 * Re-run one issue-worker run that the z.ai quota stopped, once its reset time has passed (change
 * zai-quota-gate, decision 6). Runs on every pass, also without open agent PRs.
 */
async function rerunPass(agentPrs: readonly OpenPr[], wakes: Date[]): Promise<void> {
	const openPrIssues = (await Promise.all(agentPrs.map((p) => closingIssues(p.number))))
		.flat()
		.map((i) => i.number);
	// Who labelled each issue the pass may start an agent on (change agent-label-owner-only).
	const issues: RawIssue[] = [];
	for (const issue of await all<RawIssue>('/issues?state=open&labels=agent')) {
		const waiting = issue.pull_request === undefined && !openPrIssues.includes(issue.number);
		issues.push(
			waiting
				? await withLabellerPermission({ ...issue, timelineItems: await labelEvents(issue.number) })
				: issue
		);
	}
	const runs = (
		await api<{ workflow_runs: WorkerRun[] }>(
			'/actions/workflows/issue-worker.lock.yml/runs?per_page=30'
		)
	).workflow_runs;
	// Read the facts only for the runs the pass may look at: the candidates.
	const facts = new Map<number, RunFacts>();
	const candidates = rerunCandidates({ issues, openPrIssues, runs });
	const footerRunIds =
		stuckIssues({ issues, openPrIssues, runs }).length === 0
			? []
			: (await all<{ body: string | null } & OpenPr>('/pulls?state=all'))
					.filter((p) =>
						isAgentPr(
							p.user?.login ?? '',
							p.labels.map((l) => l.name)
						)
					)
					.map((p) => footerRunId(p.body))
					.filter((id) => id !== null);
	for (const c of candidates) facts.set(c.run.id, await runFacts(c.run.id));
	const step = rerunStep({
		issues,
		openPrIssues,
		runs,
		footerRunIds,
		factsOf: (id) => facts.get(id) ?? { agentJob: null, notices: [], agentLog: '' },
		now: new Date()
	});
	for (const line of step.lines) console.log(line);
	if (step.wakeAt) wakes.push(step.wakeAt);
	// Runs that ended without a PR: one note on the issue each (gate-alarm-and-checks, reliability 4).
	const comments = new Map<number, RawComment[]>();
	for (const { issue } of step.noPr) {
		comments.set(issue, await all<RawComment>(`/issues/${issue}/comments`));
	}
	const notes = noPrNotes(step.noPr, (issue) => comments.get(issue) ?? [], repo);
	for (const call of [...(step.call ? [step.call] : []), ...notes]) {
		console.log(`  ${dryRun ? 'would ' : ''}${call.method} ${call.path} [${call.token}]`);
		if (!dryRun) await carryOut(call);
	}
}

/**
 * The recent runs of an agent workflow. A run GitHub still lists as running may have published its
 * output and be the one that woke this gate run; its jobs say so (design decision 16), so they are
 * read for every unfinished run.
 */
async function agentRuns(workflow: string): Promise<RawRun[]> {
	const runs = (
		await api<{ workflow_runs: RawRun[] }>(`/actions/workflows/${workflow}/runs?per_page=20`)
	).workflow_runs;
	for (const run of runs) {
		if (run.status === 'completed' || run.id === undefined) continue;
		run.jobs = (
			await api<{ jobs: RawJob[] }>(`/actions/runs/${run.id}/jobs?per_page=100`)
		).jobs.map(({ name, status, conclusion, started_at, completed_at }) => ({
			name,
			status,
			conclusion,
			started_at,
			completed_at
		}));
	}
	return runs;
}

/** One action for each open agent PR; returns how many PRs failed. */
async function prPass(agentPrs: readonly OpenPr[], wakes: Date[]): Promise<number> {
	const reviewerRuns = await agentRuns('pr-reviewer.lock.yml');
	const fixerRuns = await agentRuns('pr-fixer.lock.yml');
	const closedPrs = await closedAgentPrs();

	let failed = 0;
	for (const { number } of agentPrs) {
		try {
			const pr = await prDetail(number);
			const head = pr.head.sha;
			const [closing, comments, files, checks, compare, reviews] = await Promise.all([
				closingIssues(number).then((list) => Promise.all(list.map(withLabellerPermission))),
				all<Raw['comments'][number]>(`/issues/${number}/comments`),
				all<Raw['files'][number]>(`/pulls/${number}/files`),
				api<{ check_runs: Raw['checkRuns'] }>(
					`/commits/${head}/check-runs?filter=latest&check_name=${encodeURIComponent(VERIFY_CHECK)}`
				),
				api<{ behind_by: number }>(`/compare/main...${head}`),
				all<Raw['reviews'][number]>(`/pulls/${number}/reviews`)
			]);
			// Classify only the gate's own finished reviewer runs for this head (zai-quota-gate 5).
			const quotaSkips: Raw['quotaSkips'] = [];
			for (const run of gateReviewerRuns(reviewerRuns, number, head)) {
				const { outcome, notices } = await outcomeOf(run.id);
				if (outcome === 'quota-skipped') quotaSkips.push({ runId: run.id, notices });
			}
			// The same for the gate's own finished fixer runs on this PR, any head (change pr-fixer).
			const fixerQuotaSkips: Raw['quotaSkips'] = [];
			for (const run of gateFixerRuns(fixerRuns, number)) {
				const { outcome, notices } = await outcomeOf(run.id);
				if (outcome === 'quota-skipped') fixerQuotaSkips.push({ runId: run.id, notices });
			}
			const raw: Raw = {
				pr,
				closingIssues: closing,
				files,
				checkRuns: checks.check_runs,
				behindBy: compare.behind_by,
				reviews,
				reviewerRuns,
				closedPrs,
				comments,
				quotaSkips,
				fixerRuns,
				fixerQuotaSkips
			};
			const touched = files.flatMap((f) => [f.filename, f.previous_filename]);
			// The inlang settings at the head, checked in code whenever the PR changes or renames
			// them: a test under tests/ could be deleted by the same PR (change close-h1-h2, H2).
			if (touched.includes(INLANG_SETTINGS))
				raw.inlangSettings = await fileAt(INLANG_SETTINGS, head);
			const step = prStep(raw, new Date());
			console.log(step.line);
			if (step.wakeAt) wakes.push(step.wakeAt);
			for (const call of step.calls) {
				console.log(`  ${dryRun ? 'would ' : ''}${call.method} ${call.path} [${call.token}]`);
				if (!dryRun) await carryOut(call);
			}
			// The run list was read once; count this dispatch so later PRs wait their turn.
			if (step.action?.kind === 'dispatch-review') {
				const at = new Date().toISOString();
				reviewerRuns.unshift({
					status: 'queued',
					conclusion: null,
					created_at: at,
					updated_at: at
				});
			}
		} catch (error) {
			failed++;
			console.error(`#${number}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	return failed;
}

process.exitCode = await main();
