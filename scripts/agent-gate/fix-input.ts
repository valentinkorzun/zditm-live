/**
 * What the PR fixer reads, prepared by code before the agent starts (change pr-fixer, design 5).
 * gh-aw's integrity filter hides bot reviews and job logs from the model's GitHub reads (the
 * coach's lesson, agent-coach design 6), so this step reads the gate's fix request, the reviewer's
 * verdict and the failed Verify log with the job token and writes them to /tmp/gh-aw/agent/fix/
 * as untrusted data. It checks that the PR is an open agent PR whose head is still the dispatched
 * one (else it writes only head-moved.txt and the agent calls noop), and checks out the PR's branch
 * at that head, with refs/remotes/origin/<branch> as the base gh-aw builds the push from.
 *
 * Usage (pr-fixer.md step `fix_input`): node scripts/agent-gate/fix-input.ts
 * Env: GH_TOKEN (the job token, read-only), GITHUB_REPOSITORY, PR, HEAD (the dispatch inputs),
 * FIX_DIR (default /tmp/gh-aw/agent/fix). Bad inputs or a failed read fail the step, so no model
 * runs on half an input; the fixer's wake_gate job still wakes the gate.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { excerpt } from './coach-input.ts';
import { AGENT_AUTHOR } from './decide.ts';
import { VERIFY_CHECK } from './facts.ts';
import { GATE_LOGIN, isFixRequested } from './markers.ts';

/** Characters of the PR diff the fixer gets; the rest it reads from the checkout. */
export const DIFF_CHARS = 200_000;

/** The only files the step writes. */
const NAMES = ['request.md', 'verdict.md', 'verify.txt', 'pr.json', 'pr.diff'] as const;
export type FixFile = (typeof NAMES)[number];

/** The GitHub reads the step needs; the real one is REST with the job token. */
export type Api = {
	/** JSON of a REST path (starting with /repos/). */
	json(path: string): Promise<unknown>;
	/** Text of a REST path: a diff for compare paths, a job log for log paths; null when none. */
	text(path: string): Promise<string | null>;
};

export type FixInput =
	{ moved: string } | { moved: null; branch: string; files: Partial<Record<FixFile, string>> };

type Pull = {
	number: number;
	state: string;
	title: string;
	body: string | null;
	user: { login: string } | null;
	labels: { name: string }[];
	head: { ref: string; sha: string; repo: { full_name: string } | null };
	base: { ref: string };
};
type Comment = { user: { login: string } | null; created_at: string; body: string | null };
type Review = {
	user: { login: string } | null;
	state: string;
	commit_id: string;
	submitted_at?: string;
	body: string | null;
};
type CheckRun = {
	id: number;
	name: string;
	status: string;
	conclusion: string | null;
	html_url: string;
	app: { slug: string } | null;
};

/** The dispatch inputs, or null when either is not what the gate sends. */
export function parseInputs(pr: string, head: string): { pr: number; head: string } | null {
	if (!/^[1-9][0-9]{0,8}$/.test(pr) || !/^[0-9a-f]{40}$/.test(head)) return null;
	return { pr: Number(pr), head };
}

/** Why the fixer must not work on this PR at `head`, or '' when it may. */
function notFixable(pull: Pull, repo: string, head: string): string {
	const n = pull.number;
	if (pull.state !== 'open') return `PR #${n} is closed.`;
	const labels = pull.labels.map((l) => l.name);
	if (pull.user?.login !== AGENT_AUTHOR || !labels.includes('agent')) {
		return `PR #${n} is not an agent PR (author and label agent).`;
	}
	if (pull.head.repo?.full_name !== repo) return `PR #${n} has its branch in a fork.`;
	if (pull.base.ref !== 'main') return `PR #${n} does not target main.`;
	if (pull.head.sha !== head) {
		return `The head of PR #${n} is now ${pull.head.sha}; this fix was asked for ${head}.`;
	}
	return '';
}

const newest = <T>(items: T[], at: (t: T) => string): T | undefined =>
	items.toSorted((a, b) => Date.parse(at(b)) - Date.parse(at(a)))[0];

/** Everything the fixer reads for PR `pr` at `head`, or why it must not work on it. */
export async function collectFixInput(
	api: Api,
	repo: string,
	pr: number,
	head: string
): Promise<FixInput> {
	const base = `/repos/${repo}`;
	const pull = (await api.json(`${base}/pulls/${pr}`)) as Pull;
	const why = notFixable(pull, repo, head);
	if (why) return { moved: `${why} Do not fix: call noop.` };

	const files: Partial<Record<FixFile, string>> = {};
	const comments = (await api.json(`${base}/issues/${pr}/comments?per_page=100`)) as Comment[];
	// Only the gate's own request for this head: anyone can write a comment that looks like one.
	const asked = newest(
		comments.filter((c) => c.user?.login === GATE_LOGIN && isFixRequested(c.body ?? '', head)),
		(c) => c.created_at
	);
	files['request.md'] =
		asked?.body ??
		`No fix request from the Agent PR gate was found for ${head}. Fix only what verdict.md or verify.txt names.`;

	const reviews = (await api.json(`${base}/pulls/${pr}/reviews?per_page=100`)) as Review[];
	const verdict = newest(
		reviews.filter(
			(r) => r.user?.login === GATE_LOGIN && r.commit_id === head && r.state === 'CHANGES_REQUESTED'
		),
		(r) => r.submitted_at ?? ''
	);
	if (verdict) {
		files['verdict.md'] =
			`The PR reviewer's review of ${head}: ${verdict.state}\n\n${verdict.body ?? ''}`;
	}

	const checks = (await api.json(
		`${base}/commits/${head}/check-runs?filter=latest&check_name=${encodeURIComponent(VERIFY_CHECK)}`
	)) as { check_runs: CheckRun[] };
	// As the gate: only GitHub Actions' own Verify counts (facts.ts verifyOf).
	const verify = checks.check_runs.find(
		(c) => c.name === VERIFY_CHECK && c.app?.slug === 'github-actions'
	);
	if (verify && verify.status === 'completed' && verify.conclusion !== 'success') {
		// An Actions check run's id is its job's id.
		const log = await api.text(`${base}/actions/jobs/${verify.id}/logs`);
		files['verify.txt'] =
			`Verify ${verify.conclusion} on ${head}: ${verify.html_url}\n\n${log === null ? '(the log has expired)' : excerpt(log)}`;
	}

	files['pr.json'] = JSON.stringify(
		{
			number: pull.number,
			title: pull.title,
			body: pull.body ?? '',
			head,
			branch: pull.head.ref,
			base: pull.base.ref,
			labels: pull.labels.map((l) => l.name)
		},
		null,
		2
	);
	const diff = (await api.text(`${base}/compare/${pull.base.ref}...${head}`)) ?? '';
	files['pr.diff'] = diff.length <= DIFF_CHARS ? diff : `${diff.slice(0, DIFF_CHARS)}\n[cut]`;
	return { moved: null, branch: pull.head.ref, files };
}

/** Writes the prepared files, or only head-moved.txt, under `dir`; refuses any other name. */
export function writeFixInput(dir: string, input: FixInput): void {
	mkdirSync(dir, { recursive: true });
	if (input.moved !== null) {
		writeFileSync(join(dir, 'head-moved.txt'), `${input.moved}\n`);
		return;
	}
	for (const [name, text] of Object.entries(input.files)) {
		if (!(NAMES as readonly string[]).includes(name)) {
			throw new Error(`unexpected file name ${JSON.stringify(name)}`);
		}
		writeFileSync(join(dir, name), text.endsWith('\n') ? text : `${text}\n`);
	}
}

/** A git command; returns its trimmed stdout and throws when git fails. */
export type Git = (args: readonly string[]) => string;

/** Branch names gh-aw's agents use; no option-like, path-escaping or ref-breaking names. */
function checkBranch(name: string): void {
	const ok =
		/^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/.test(name) &&
		!name.includes('..') &&
		!name.includes('//') &&
		!name.endsWith('/') &&
		!name.endsWith('.lock') &&
		!name.endsWith('.');
	if (!ok) throw new Error(`unexpected branch name ${JSON.stringify(name)}`);
}

/**
 * Checks out `branch` at `head`: fetches it and main with full history (a conflict is fixed by
 * merging main, design 8), so refs/remotes/origin/<branch> is the base gh-aw's push patch is built
 * from. `auth` are git options that carry the job token for this command only. Returns why the
 * fixer must not work when the branch no longer points at `head`, else null.
 */
export function checkoutHead(
	git: Git,
	branch: string,
	head: string,
	auth: readonly string[]
): string | null {
	checkBranch(branch);
	const remote = `refs/remotes/origin/${branch}`;
	const shallow = git(['rev-parse', '--is-shallow-repository']) === 'true';
	git([
		...auth,
		'fetch',
		'--no-tags',
		...(shallow ? ['--unshallow'] : []),
		'origin',
		`+refs/heads/${branch}:${remote}`,
		'+refs/heads/main:refs/remotes/origin/main'
	]);
	const now = git(['rev-parse', remote]);
	if (now !== head) {
		return `The branch ${branch} is now at ${now}; this fix was asked for ${head}. Do not fix: call noop.`;
	}
	git(['checkout', '-B', branch, remote]);
	const local = git(['rev-parse', 'HEAD']);
	if (local !== head) throw new Error(`checked out ${local}, expected ${head}`);
	return null;
}

/** REST with the job token. Job logs answer with a redirect to storage, which fetch follows. */
function restApi(token: string): Api {
	const get = (path: string, accept: string) =>
		fetch(`https://api.github.com${path}`, {
			headers: { accept, authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' }
		});
	return {
		async json(path) {
			const res = await get(path, 'application/vnd.github+json');
			if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
			return (await res.json()) as unknown;
		},
		async text(path) {
			const accept = path.includes('/compare/')
				? 'application/vnd.github.diff'
				: 'application/vnd.github+json';
			const res = await get(path, accept);
			if (res.status === 404 || res.status === 410) return null;
			if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
			return res.text();
		}
	};
}

async function main(): Promise<number> {
	const dir = process.env.FIX_DIR || '/tmp/gh-aw/agent/fix';
	const token = process.env.GH_TOKEN ?? '';
	const repo = process.env.GITHUB_REPOSITORY ?? '';
	const inputs = parseInputs(process.env.PR ?? '', process.env.HEAD ?? '');
	if (!inputs) {
		console.log('::error::pr input is not a PR number or head input is not a commit SHA');
		return 1;
	}
	if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
		console.log('::error::no job token or repository');
		return 1;
	}
	try {
		let input = await collectFixInput(restApi(token), repo, inputs.pr, inputs.head);
		if (input.moved === null) {
			// The token reaches git only as a header of this one command, never in .git/config.
			const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
			const auth = ['-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`];
			const git: Git = (args) => {
				try {
					return execFileSync('git', args, {
						encoding: 'utf8',
						stdio: ['ignore', 'pipe', 'pipe']
					}).trim();
				} catch {
					// execFileSync's message holds the whole command line, auth header included, and the
					// log masks the token but not its base64: name only the git subcommand.
					const command = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-c');
					throw new Error(`git ${command ?? ''} failed`);
				}
			};
			const moved = checkoutHead(git, input.branch, inputs.head, auth);
			if (moved !== null) input = { moved };
		}
		writeFixInput(dir, input);
		// Names only: PR text never reaches the step's output, where a workflow command could act.
		console.log(
			input.moved === null
				? `PR #${inputs.pr} at ${inputs.head}: ${Object.keys(input.files).join(', ')}`
				: `PR #${inputs.pr}: not fixable now, head-moved.txt written`
		);
		return 0;
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		console.log(`::error::fix input not prepared (${reason.replace(/[\r\n:]+/g, ' ')})`);
		return 1;
	}
}

if (import.meta.main) process.exitCode = await main();
