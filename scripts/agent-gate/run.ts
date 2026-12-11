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
import { decide, isAgentPr } from './decide.ts';
import {
	gateReviewerRuns,
	gatherFacts,
	VERIFY_CHECK,
	type Raw,
	type RawClosedPr,
	type RawClosingIssue,
	type RawRun
} from './facts.ts';
import { plan, type Call } from './plan.ts';
import {
	classifyRun,
	footerRunId,
	pickRerun,
	rerunCandidates,
	resumeAt,
	type Notice,
	type RawIssue,
	type RunOutcome,
	type WorkerRun
} from './retry.ts';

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
 * The issues GitHub closes when PR `number` merges: its closing references (design decision 5).
 * `first: 10` is enough: more than one already means no linked issue.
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

	let failed = agentPrs.length > 0 ? await prPass(agentPrs) : 0;
	try {
		await rerunPass(agentPrs);
	} catch (error) {
		failed++;
		console.error(`re-run: ${error instanceof Error ? error.message : String(error)}`);
	}
	return failed === 0 ? 0 : 1;
}

/** What GitHub lists for a job of a run (`GET actions/runs/{id}/jobs`). */
type RawJob = { id: number; name: string; conclusion: string | null; check_run_url: string };

/** The agent job's log as text (`GET actions/jobs/{id}/logs` answers with a redirect to it). */
async function jobLog(jobId: number): Promise<string> {
	const res = await fetch(`https://api.github.com/repos/${repo}/actions/jobs/${jobId}/logs`, {
		headers: { authorization: `Bearer ${tokens.actions}`, accept: 'application/vnd.github+json' }
	});
	if (!res.ok) throw new Error(`GET job ${jobId} logs: ${res.status}`);
	return res.text();
}

/**
 * Why one agent run ended without its work (retry.ts `classifyRun`), and the facts its reset time
 * is read from: the pre-activation notices and, for a failed agent job, its log. Read from GitHub.
 */
async function outcomeOf(
	runId: number
): Promise<{ outcome: RunOutcome; notices: Notice[]; agentLog: string }> {
	const { jobs } = await api<{ jobs: RawJob[] }>(`/actions/runs/${runId}/jobs?per_page=100`);
	const agent = jobs.find((j) => j.name === 'agent');
	const pre = jobs.find((j) => j.name === 'pre_activation');
	const notices = pre
		? await api<Notice[]>(`/check-runs/${pre.check_run_url.split('/').pop()}/annotations`)
		: [];
	const agentLog = agent?.conclusion === 'failure' ? await jobLog(agent.id) : '';
	const outcome = classifyRun({ agentJob: agent?.conclusion ?? null, notices, agentLog });
	return { outcome, notices, agentLog };
}

/**
 * Re-run one issue-worker run that the z.ai quota stopped, once its reset time has passed (change
 * zai-quota-gate, decision 6). Runs on every pass, also without open agent PRs.
 */
async function rerunPass(agentPrs: readonly OpenPr[]): Promise<void> {
	const issues = await all<RawIssue>('/issues?state=open&labels=agent');
	const openPrIssues = (await Promise.all(agentPrs.map((p) => closingIssues(p.number))))
		.flat()
		.map((i) => i.number);
	const runs = (
		await api<{ workflow_runs: WorkerRun[] }>(
			'/actions/workflows/issue-worker.lock.yml/runs?per_page=30'
		)
	).workflow_runs;
	const candidates = rerunCandidates({ issues, openPrIssues, runs });
	if (candidates.length === 0) {
		console.log('Re-run: no stuck agent issue.');
		return;
	}
	const footerRunIds = (await all<{ body: string | null } & OpenPr>('/pulls?state=all'))
		.filter((p) =>
			isAgentPr(
				p.user?.login ?? '',
				p.labels.map((l) => l.name)
			)
		)
		.map((p) => footerRunId(p.body))
		.filter((id) => id !== null);
	for (const candidate of candidates) {
		const { outcome, notices, agentLog } = await outcomeOf(candidate.run.id);
		const at = resumeAt({ notices, log: agentLog, endedAt: new Date(candidate.run.updated_at) });
		const pick = pickRerun({
			candidates: [{ ...candidate, outcome, resumeAt: at }],
			footerRunIds,
			now: new Date()
		});
		if (pick === null) {
			const when = outcome === 'other' ? '' : `, reset ${at.toISOString()}`;
			console.log(
				`Re-run: #${candidate.issue} run ${candidate.run.id} (${outcome}${when}): not now.`
			);
			continue;
		}
		console.log(`Re-run: ${pick.reason}`);
		const call: Call = {
			token: 'actions',
			method: 'POST',
			path: `/actions/runs/${pick.runId}/rerun`,
			body: {}
		};
		console.log(`  ${dryRun ? 'would ' : ''}${call.method} ${call.path} [${call.token}]`);
		if (!dryRun) await carryOut(call);
		return;
	}
}

/** One action for each open agent PR; returns how many PRs failed. */
async function prPass(agentPrs: readonly OpenPr[]): Promise<number> {
	const reviewerRuns = (
		await api<{ workflow_runs: RawRun[] }>(
			'/actions/workflows/pr-reviewer.lock.yml/runs?per_page=20'
		)
	).workflow_runs;
	const closedPrs = await closedAgentPrs();

	let failed = 0;
	for (const { number } of agentPrs) {
		try {
			const pr = await prDetail(number);
			const head = pr.head.sha;
			const [closing, comments, files, checks, compare, reviews] = await Promise.all([
				closingIssues(number),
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
			const gathered = gatherFacts({
				pr,
				closingIssues: closing,
				files,
				checkRuns: checks.check_runs,
				behindBy: compare.behind_by,
				reviews,
				reviewerRuns,
				closedPrs,
				comments,
				quotaSkips
			});
			if (gathered.kind === 'unknown') {
				console.log(`#${number} ${head.slice(0, 7)}: wait (${gathered.reason})`);
				continue;
			}
			const action = decide(gathered.facts);
			const { issue, earlierAttempts, lastReviewSkipped } = gathered;
			const { reviewTries, ownerNotified } = gathered.facts;
			const calls = plan(action, {
				pr: number,
				head,
				issue,
				earlierAttempts,
				reviewTries,
				ownerNotified,
				previousSkipped: lastReviewSkipped
			});
			const why = 'reason' in action ? ` (${action.reason})` : '';
			console.log(`#${number} ${head.slice(0, 7)}: ${action.kind}${why}`);
			for (const call of calls) {
				console.log(`  ${dryRun ? 'would ' : ''}${call.method} ${call.path} [${call.token}]`);
				if (!dryRun) await carryOut(call);
			}
			// The run list was read once; count this dispatch so later PRs wait their turn.
			if (action.kind === 'dispatch-review') {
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
