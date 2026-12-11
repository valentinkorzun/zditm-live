/**
 * What the agent-coach reads, collected by code before the agent starts (change agent-coach,
 * design 6). gh-aw's integrity filter hides job logs and bot comments from the coach's GitHub tools
 * (run 48858358243, issue #29); this step reads them with the job token and writes bounded files to
 * /tmp/gh-aw/agent/coach/ as untrusted data. Code, not the model, picks the workflows, the week and
 * the jobs, and caps every file.
 *
 * Usage (agent-coach.md step `coach_input`): node scripts/agent-gate/coach-input.ts
 * Env: GH_TOKEN (the job token: actions, issues and pull-requests read), GITHUB_REPOSITORY,
 * COACH_DIR (default /tmp/gh-aw/agent/coach). It never fails the run: on any error it warns and
 * leaves the coach to its GitHub tools.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, normalize } from 'node:path';

/** The workflows whose failed jobs the coach reads, as the coach prompt names them. */
export const COACH_WORKFLOWS = [
	'ci.yml',
	'issue-worker.lock.yml',
	'pr-reviewer.lock.yml',
	'ci-doctor.lock.yml',
	'agent-pr-gate.yml'
] as const;

/** Job and run conclusions worth a look. */
const BAD = new Set(['failure', 'timed_out', 'cancelled']);

export const LIMITS = {
	/** How far back, in days. */
	days: 7,
	/** Lines kept above each `##[error]` line: the output that led to it. */
	linesBeforeError: 30,
	/** Lines without a timestamp kept after an error line: its continuation. */
	linesAfterError: 20,
	/** Error lines per job. */
	maxErrors: 5,
	/** Lines kept from a log with no error line (a cancelled or timed-out job). */
	tailLines: 40,
	/** Signal lines per job: the agent's own failure, often far above the error line. */
	maxSignals: 10,
	/** Characters kept of each signal line, around its match. */
	signalChars: 400,
	/** Characters per job excerpt. */
	jobChars: 6000,
	/** Characters of all excerpts together. */
	totalChars: 150_000,
	/** Jobs listed in the index. */
	maxJobs: 40,
	/** Characters per issue body, PR body, comment or review. */
	commentChars: 2000,
	/** Characters of all comments together. */
	commentsTotalChars: 100_000
} as const;

const CUT = '[cut]';
/**
 * Lines that say why an agent run ended, as Claude Code and gh-aw write them: the API error and the
 * final record's `terminal_reason` (retry.ts reads the same for z.ai's 429), and a job's time limit.
 */
const SIGNAL =
	/Request rejected \(\d{3}\)|API Error:|"terminal_reason":"[a-z_]+"|Usage limit reached|has exceeded the maximum execution time/;
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b[@-_]/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f\ufeff]/g;

/** Text the coach can `cat` safely: no terminal escapes, no control characters but \n and \t. */
function clean(text: string): string {
	return text.replace(/\r\n?/g, '\n').replace(ANSI, '').replace(CONTROL, '');
}

/** The first `max` characters of `text`, marked when cut. */
function head(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max)}${CUT}`;
}

/**
 * The part of a raw job log the coach reads: up to LIMITS.maxErrors `##[error]` lines, each with the
 * lines above it and its own continuation lines; with no error line, the last lines. Before them,
 * under `Signals:`, the last lines that say why an agent run ended, each cut around its match.
 * Timestamps, escapes and control characters are dropped; the result stays within LIMITS.jobChars,
 * and a cut keeps the end, where the error is.
 */
export function excerpt(log: string): string {
	const lines = clean(log)
		.split('\n')
		.map((line) => ({ stamped: STAMP.test(line), text: line.replace(STAMP, '') }));
	const errors = lines
		.map((line, i) => (line.stamped && line.text.startsWith('##[error]') ? i : -1))
		.filter((i) => i !== -1)
		.slice(0, LIMITS.maxErrors);
	let kept: string[];
	if (errors.length === 0) {
		kept = lines.slice(-LIMITS.tailLines).map((l) => l.text);
	} else {
		const keep = new Set<number>();
		for (const at of errors) {
			for (let i = Math.max(0, at - LIMITS.linesBeforeError); i <= at; i++) keep.add(i);
			for (let i = at + 1; i <= at + LIMITS.linesAfterError && i < lines.length; i++) {
				if (lines[i].stamped) break;
				keep.add(i);
			}
		}
		kept = [];
		let last = -1;
		for (const i of [...keep].toSorted((a, b) => a - b)) {
			if (last !== -1 && i !== last + 1) kept.push('[…]');
			kept.push(lines[i].text);
			last = i;
		}
	}
	while (kept.length > 0 && kept.at(-1)?.trim() === '') kept.pop();
	const signals = lines
		.map((l) => l.text)
		.filter((t) => SIGNAL.test(t))
		.slice(-LIMITS.maxSignals)
		.map((t) => {
			const at = Math.max(0, (SIGNAL.exec(t)?.index ?? 0) - 100);
			const part = t.slice(at, at + LIMITS.signalChars);
			return `${at > 0 ? '…' : ''}${part}${at + LIMITS.signalChars < t.length ? '…' : ''}`;
		});
	const top = signals.length > 0 ? `Signals:\n${signals.join('\n')}\n\n` : '';
	const text = kept.join('\n');
	const room = LIMITS.jobChars - top.length;
	if (text.length <= room) return `${top}${text}`;
	return `${top}${CUT}\n${text.slice(text.length - (room - CUT.length - 1))}`;
}

/** The GitHub reads the collection needs; the real one is REST with the job token. */
export type Api = {
	/** JSON of a REST path (starting with /repos/). */
	json(path: string): Promise<unknown>;
	/** Text of a REST path, or null when GitHub has none (a job log that expired, say). */
	text(path: string): Promise<string | null>;
};

type Run = {
	id: number;
	conclusion: string | null;
	event: string;
	head_branch: string | null;
	created_at: string;
	html_url: string;
};
type Job = {
	id: number;
	name: string;
	conclusion: string | null;
	html_url: string;
	steps?: { name: string; conclusion: string | null }[];
};
type User = { login: string } | null;
type Issue = {
	number: number;
	title: string;
	state: string;
	body: string | null;
	user: User;
	pull_request?: unknown;
};
type Comment = { user: User; created_at: string; body: string | null };
type Review = { user: User; state: string; submitted_at: string; body: string | null };

export type IndexEntry = {
	workflow: string;
	run_id: number;
	run_url: string;
	event: string;
	head_branch: string | null;
	created_at: string;
	job_id: number;
	job: string;
	conclusion: string;
	/** The first step that ended with the job's conclusion, if GitHub names one. */
	failed_step: string | null;
	url: string;
	/** The excerpt, relative to the output folder, or null with a note. */
	file: string | null;
	note?: string;
};

export type ThreadEntry = {
	number: number;
	kind: 'pr' | 'issue';
	title: string;
	state: string;
	author: string | null;
	body: string;
	comments: { author: string | null; created_at: string; body: string }[];
	reviews: { author: string | null; state: string; submitted_at: string; body: string }[];
};

export type CoachInput = {
	index: IndexEntry[];
	files: Record<string, string>;
	comments: ThreadEntry[];
};

/** Everything the coach reads from the week before `now`, within LIMITS. */
export async function collectCoachInput(api: Api, repo: string, now: Date): Promise<CoachInput> {
	const since = new Date(now.getTime() - LIMITS.days * 24 * 60 * 60 * 1000);
	const day = since.toISOString().slice(0, 10);

	const failedRuns: { workflow: string; run: Run }[] = [];
	for (const workflow of COACH_WORKFLOWS) {
		const page = (await api.json(
			`/repos/${repo}/actions/workflows/${workflow}/runs?created=${encodeURIComponent(`>=${day}`)}&per_page=100`
		)) as { workflow_runs: Run[] };
		for (const run of page.workflow_runs) {
			if (run.conclusion !== null && BAD.has(run.conclusion)) failedRuns.push({ workflow, run });
		}
	}
	failedRuns.sort((a, b) => b.run.created_at.localeCompare(a.run.created_at));

	const index: IndexEntry[] = [];
	const files: Record<string, string> = {};
	let total = 0;
	for (const { workflow, run } of failedRuns) {
		if (index.length >= LIMITS.maxJobs) break;
		const { jobs } = (await api.json(
			`/repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`
		)) as {
			jobs: Job[];
		};
		for (const job of jobs) {
			if (index.length >= LIMITS.maxJobs) break;
			if (job.conclusion === null || !BAD.has(job.conclusion)) continue;
			const entry: IndexEntry = {
				workflow,
				run_id: run.id,
				run_url: run.html_url,
				event: run.event,
				head_branch: run.head_branch,
				created_at: run.created_at,
				job_id: job.id,
				job: job.name,
				conclusion: job.conclusion,
				failed_step: job.steps?.find((s) => s.conclusion === job.conclusion)?.name ?? null,
				url: job.html_url,
				file: null
			};
			index.push(entry);
			if (total >= LIMITS.totalChars) {
				entry.note = 'total cap reached';
				continue;
			}
			const log = await api.text(`/repos/${repo}/actions/jobs/${job.id}/logs`);
			if (log === null) {
				entry.note = 'log not available';
				continue;
			}
			const text = excerpt(log);
			if (total + text.length > LIMITS.totalChars) {
				entry.note = 'total cap reached';
				total = LIMITS.totalChars;
				continue;
			}
			total += text.length;
			entry.file = `jobs/${job.id}.txt`;
			files[entry.file] = text;
		}
	}

	return { index, files, comments: await collectThreads(api, repo, since) };
}

/** The agent and ci issues and PRs active since `since`, with comments and reviews, bounded. */
async function collectThreads(api: Api, repo: string, since: Date): Promise<ThreadEntry[]> {
	const seen = new Set<number>();
	const threads: ThreadEntry[] = [];
	let total = 0;
	const take = (text: string | null) => {
		const t = head(clean(text ?? ''), LIMITS.commentChars);
		if (total + t.length > LIMITS.commentsTotalChars) return null;
		total += t.length;
		return t;
	};
	for (const label of ['agent', 'ci']) {
		const issues = (await api.json(
			`/repos/${repo}/issues?labels=${label}&state=all&since=${since.toISOString()}&per_page=100`
		)) as Issue[];
		for (const issue of issues) {
			if (seen.has(issue.number)) continue;
			seen.add(issue.number);
			const isPr = issue.pull_request !== undefined;
			const body = take(issue.body);
			if (body === null) return threads;
			const thread: ThreadEntry = {
				number: issue.number,
				kind: isPr ? 'pr' : 'issue',
				title: clean(issue.title),
				state: issue.state,
				author: issue.user?.login ?? null,
				body,
				comments: [],
				reviews: []
			};
			threads.push(thread);
			const comments = (await api.json(
				`/repos/${repo}/issues/${issue.number}/comments?per_page=100`
			)) as Comment[];
			for (const c of comments) {
				const text = take(c.body);
				if (text === null) return threads;
				thread.comments.push({
					author: c.user?.login ?? null,
					created_at: c.created_at,
					body: text
				});
			}
			if (!isPr) continue;
			const reviews = (await api.json(
				`/repos/${repo}/pulls/${issue.number}/reviews?per_page=100`
			)) as Review[];
			for (const r of reviews) {
				const text = take(r.body);
				if (text === null) return threads;
				thread.reviews.push({
					author: r.user?.login ?? null,
					state: r.state,
					submitted_at: r.submitted_at,
					body: text
				});
			}
		}
	}
	return threads;
}

/** Writes index.json, comments.json and jobs/<id>.txt under `dir`; refuses any other file name. */
export function writeCoachInput(dir: string, input: CoachInput): void {
	for (const name of Object.keys(input.files)) {
		if (!/^jobs\/\d+\.txt$/.test(name) || normalize(name) !== name) {
			throw new Error(`unexpected file name ${JSON.stringify(name)}`);
		}
	}
	mkdirSync(join(dir, 'jobs'), { recursive: true });
	writeFileSync(join(dir, 'index.json'), `${JSON.stringify(input.index, null, 2)}\n`);
	writeFileSync(join(dir, 'comments.json'), `${JSON.stringify(input.comments, null, 2)}\n`);
	for (const [name, text] of Object.entries(input.files))
		writeFileSync(join(dir, name), `${text}\n`);
}

/** REST with the job token. Job logs answer with a redirect to storage, which fetch follows. */
function restApi(token: string): Api {
	const get = (path: string, accept: string) =>
		fetch(`https://api.github.com${path}`, {
			headers: {
				accept,
				authorization: `Bearer ${token}`,
				'x-github-api-version': '2022-11-28'
			}
		});
	return {
		async json(path) {
			const res = await get(path, 'application/vnd.github+json');
			if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
			return (await res.json()) as unknown;
		},
		async text(path) {
			const res = await get(path, 'application/vnd.github+json');
			if (res.status === 404 || res.status === 410) return null;
			if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
			return res.text();
		}
	};
}

async function main(): Promise<void> {
	const dir = process.env.COACH_DIR || '/tmp/gh-aw/agent/coach';
	const token = process.env.GH_TOKEN;
	const repo = process.env.GITHUB_REPOSITORY;
	if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
		console.log('::warning::no job token or repository; the coach reads with its GitHub tools');
		return;
	}
	try {
		const input = await collectCoachInput(restApi(token), repo, new Date());
		writeCoachInput(dir, input);
		// Counts only: log and comment text never reaches the step's output, where a workflow
		// command in it could act on the runner.
		const excerpts = Object.keys(input.files).length;
		console.log(
			`${input.index.length} failed jobs listed, ${excerpts} excerpts, ${input.comments.length} issues and PRs with comments`
		);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		console.log(
			`::warning::coach input not collected (${reason.replace(/[\r\n:]+/g, ' ')}); the coach reads with its GitHub tools`
		);
	}
}

if (import.meta.main) await main();
