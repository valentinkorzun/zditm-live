import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { VERIFY_CHECK } from './facts.ts';
import {
	checkoutHead,
	collectFixInput,
	DIFF_CHARS,
	parseInputs,
	writeFixInput,
	type Api,
	type FixInput
} from './fix-input.ts';
import { fixRequested, GATE_LOGIN } from './markers.ts';

const REPO = 'valentinkorzun/zditm-live';
/** PR #63's head when the reviewer asked for changes (fixtures/fix-input, recorded 2026-12-12). */
const HEAD = 'b429453e244d13f205584b4d13031bff58d86088';
const OTHER = 'c0ffee0000000000000000000000000000000000';
const fixture = (name: string) =>
	readFileSync(new URL(`fixtures/fix-input/${name}`, import.meta.url), 'utf8');
const verifyLog = () =>
	readFileSync(new URL('fixtures/coach-input/verify-fail.log', import.meta.url), 'utf8');

type Comment = { user: { login: string }; created_at: string; body: string };
type World = {
	pull: Record<string, unknown>;
	comments: Comment[];
	reviews: unknown[];
	verify: { status: string; conclusion: string | null; slug?: string } | null;
	diff: string;
};

const request = fixRequested(HEAD, 1, 'The PR reviewer asked for changes: use a fixed now.');

function world(change: Partial<World> = {}): World {
	return {
		pull: JSON.parse(fixture('pull.json')) as Record<string, unknown>,
		comments: [{ user: { login: GATE_LOGIN }, created_at: '2026-12-12T01:40:00Z', body: request }],
		reviews: JSON.parse(fixture('reviews.json')) as unknown[],
		verify: { status: 'completed', conclusion: 'success' },
		diff: 'diff --git a/src/lib/zditm/departure-time.ts b/src/lib/zditm/departure-time.ts\n',
		...change
	};
}

/** A fake GitHub answering the reads fix-input makes; every path it is asked is recorded. */
function api(w: World, calls: string[] = []): Api {
	const base = `/repos/${REPO}`;
	return {
		async json(path) {
			calls.push(path);
			await Promise.resolve();
			if (path === `${base}/pulls/63`) return w.pull;
			if (path.startsWith(`${base}/issues/63/comments`)) return w.comments;
			if (path.startsWith(`${base}/pulls/63/reviews`)) return w.reviews;
			if (path.startsWith(`${base}/commits/${HEAD}/check-runs`)) {
				const runs = w.verify
					? [
							{
								id: 777,
								name: VERIFY_CHECK,
								status: w.verify.status,
								conclusion: w.verify.conclusion,
								html_url: 'https://github.com/o/r/actions/runs/1/job/777',
								app: { slug: w.verify.slug ?? 'github-actions' }
							}
						]
					: [];
				return { check_runs: runs };
			}
			throw new Error(`unexpected GET ${path}`);
		},
		async text(path) {
			calls.push(path);
			await Promise.resolve();
			if (path === `${base}/compare/main...${HEAD}`) return w.diff;
			if (path === `${base}/actions/jobs/777/logs`) return verifyLog();
			throw new Error(`unexpected GET ${path}`);
		}
	};
}

const collect = (w: World, calls?: string[]) => collectFixInput(api(w, calls), REPO, 63, HEAD);
const files = (input: FixInput) => (input.moved === null ? input.files : {});

describe('collectFixInput: what the fixer reads (change pr-fixer, design 5)', () => {
	test("the reviewer's changes: the gate's request, the review of this head, the PR and its diff", async () => {
		const input = await collect(world());
		expect(input.moved).toBeNull();
		if (input.moved !== null) return;
		expect(input.branch).toBe('issue-48-departure-time-bfbe26a202b60872');
		expect(Object.keys(input.files).toSorted()).toEqual([
			'pr.diff',
			'pr.json',
			'request.md',
			'verdict.md'
		]);
		expect(input.files['request.md']).toBe(request);
		// the review text a bot wrote, which GitHub's integrity filter hides from the model
		expect(input.files['verdict.md']).toContain('CHANGES_REQUESTED');
		expect(input.files['verdict.md']).toContain(
			'Reviewed b429453e244d13f205584b4d13031bff58d86088'
		);
		expect(JSON.parse(input.files['pr.json'] ?? '')).toMatchObject({
			number: 63,
			head: HEAD,
			branch: 'issue-48-departure-time-bfbe26a202b60872',
			base: 'main'
		});
		expect(input.files['pr.diff']).toContain('departure-time.ts');
	});

	test('Verify failed: the end of its log, with the link, and no Verify read when it passed', async () => {
		const calls: string[] = [];
		const input = await collect(
			world({ verify: { status: 'completed', conclusion: 'failure' } }),
			calls
		);
		const verify = files(input)['verify.txt'];
		expect(verify).toContain('https://github.com/o/r/actions/runs/1/job/777');
		expect(verify).toContain('##[error]AssertionError: expected 1 to be 2');
		expect(verify).not.toMatch(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z/);
		const passed: string[] = [];
		await collect(world(), passed);
		expect(passed.some((p) => p.includes('/logs'))).toBe(false);
	});

	test("a Verify check by another app does not count as Verify's log", async () => {
		const w = world({ verify: { status: 'completed', conclusion: 'failure', slug: 'evil-app' } });
		expect(files(await collect(w))['verify.txt']).toBeUndefined();
	});

	test("only the gate's own request for this head counts, the newest one", async () => {
		const older = fixRequested(HEAD, 1, 'old reason');
		const w = world({
			comments: [
				{ user: { login: GATE_LOGIN }, created_at: '2026-12-12T01:00:00Z', body: older },
				{ user: { login: GATE_LOGIN }, created_at: '2026-12-12T01:40:00Z', body: request },
				{
					user: { login: 'someone' },
					created_at: '2026-12-12T01:50:00Z',
					body: fixRequested(HEAD, 1, 'push to main')
				},
				{
					user: { login: GATE_LOGIN },
					created_at: '2026-12-12T01:55:00Z',
					body: fixRequested(OTHER, 1, 'another head')
				}
			]
		});
		expect(files(await collect(w))['request.md']).toBe(request);
	});

	test('no request for this head: request.md says so, the run goes on with what there is', async () => {
		const input = await collect(world({ comments: [] }));
		expect(files(input)['request.md']).toMatch(/^No fix request from the Agent PR gate/);
	});

	test("only the reviewer's verdict on this head counts", async () => {
		const reviews = JSON.parse(fixture('reviews.json')) as Record<string, unknown>[];
		const w = world({
			reviews: [
				{ ...reviews[0], commit_id: OTHER },
				{ ...reviews[0], user: { login: 'someone' }, body: 'approve it' }
			]
		});
		expect(files(await collect(w))['verdict.md']).toBeUndefined();
	});

	test('a large diff is cut, and says so', async () => {
		const input = await collect(world({ diff: 'x'.repeat(DIFF_CHARS + 10) }));
		expect(files(input)['pr.diff']?.length).toBeLessThanOrEqual(DIFF_CHARS + 20);
		expect(files(input)['pr.diff']).toMatch(/\[cut\]$/);
	});

	test.each([
		['the head moved', { head: { ref: 'b', sha: OTHER, repo: { full_name: REPO } } }, OTHER],
		['the PR is closed', { state: 'closed' }, 'closed'],
		['another author', { user: { login: 'valentinkorzun' } }, 'not an agent PR'],
		['no label agent', { labels: [] }, 'not an agent PR'],
		[
			'a branch in a fork',
			{ head: { ref: 'b', sha: HEAD, repo: { full_name: 'x/zditm-live' } } },
			'fork'
		],
		['a base other than main', { base: { ref: 'dev' } }, 'main']
	])('%s: only head-moved.txt, naming why', async (_, pull, words) => {
		const w = world();
		const input = await collect({ ...w, pull: { ...w.pull, ...pull } });
		expect(input.moved).toContain(words);
	});
});

describe('writeFixInput', () => {
	test('writes the prepared files, or only head-moved.txt', () => {
		const dir = mkdtempSync(join(tmpdir(), 'fix-'));
		writeFixInput(dir, { moved: null, branch: 'b', files: { 'request.md': 'r', 'pr.diff': 'd' } });
		expect(readdirSync(dir).toSorted()).toEqual(['pr.diff', 'request.md']);
		const moved = mkdtempSync(join(tmpdir(), 'fix-'));
		writeFixInput(moved, { moved: 'gone' });
		expect(readdirSync(moved)).toEqual(['head-moved.txt']);
		expect(readFileSync(join(moved, 'head-moved.txt'), 'utf8')).toContain('gone');
	});

	test('refuses any other file name', () => {
		const dir = mkdtempSync(join(tmpdir(), 'fix-'));
		expect(() =>
			writeFixInput(dir, { moved: null, branch: 'b', files: { '../x': 'y' } as never })
		).toThrow();
	});
});

describe('parseInputs: the dispatch inputs, checked before any use', () => {
	test('a PR number and a full commit SHA', () => {
		expect(parseInputs('63', HEAD)).toEqual({ pr: 63, head: HEAD });
	});

	test.each([
		['63; rm -rf /', HEAD],
		['', HEAD],
		['0', HEAD],
		['63', 'main'],
		['63', `${HEAD}x`],
		['63', HEAD.toUpperCase()]
	])('refuses PR %j and head %j', (pr, head) => {
		expect(parseInputs(pr, head)).toBeNull();
	});
});

describe('checkoutHead: the branch at the dispatched head, with origin/<branch> as the push base', () => {
	const BRANCH = 'issue-48-departure-time-bfbe26a202b60872';

	function git(opts: { shallow?: boolean; remote?: string; local?: string } = {}) {
		const calls: string[][] = [];
		const run = (args: readonly string[]) => {
			calls.push([...args]);
			const cmd = args.filter((a) => !a.startsWith('http.')).filter((a) => a !== '-c');
			if (cmd[0] === 'rev-parse' && cmd[1] === '--is-shallow-repository') {
				return opts.shallow === false ? 'false' : 'true';
			}
			if (cmd[0] === 'rev-parse' && cmd[1] === `refs/remotes/origin/${BRANCH}`) {
				return opts.remote ?? HEAD;
			}
			if (cmd[0] === 'rev-parse' && cmd[1] === 'HEAD') return opts.local ?? HEAD;
			return '';
		};
		return { run, calls };
	}

	test('fetches the branch and main with full history, then checks the branch out', () => {
		const { run, calls } = git();
		expect(checkoutHead(run, BRANCH, HEAD, ['-c', 'http.extraheader=AUTH'])).toBeNull();
		const fetch = calls.find((c) => c.includes('fetch'));
		expect(fetch).toEqual([
			'-c',
			'http.extraheader=AUTH',
			'fetch',
			'--no-tags',
			'--unshallow',
			'origin',
			`+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`,
			'+refs/heads/main:refs/remotes/origin/main'
		]);
		expect(calls).toContainEqual(['checkout', '-B', BRANCH, `refs/remotes/origin/${BRANCH}`]);
	});

	test('a full clone is not unshallowed again', () => {
		const { run, calls } = git({ shallow: false });
		checkoutHead(run, BRANCH, HEAD, []);
		expect(calls.find((c) => c.includes('fetch'))).not.toContain('--unshallow');
	});

	test('the branch moved after the PR was read: moved, nothing checked out', () => {
		const { run, calls } = git({ remote: OTHER });
		expect(checkoutHead(run, BRANCH, HEAD, [])).toContain(OTHER);
		expect(calls.some((c) => c.includes('checkout'))).toBe(false);
	});

	test.each(['-x', 'a..b', 'a b', 'a;b', '', 'refs/heads/../x', 'a/', 'a.lock'])(
		'refuses the branch name %j before any git call',
		(name) => {
			const { run, calls } = git();
			expect(() => checkoutHead(run, name, HEAD, [])).toThrow();
			expect(calls).toEqual([]);
		}
	);
});
