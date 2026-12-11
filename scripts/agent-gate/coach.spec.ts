import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COACH_RUN_PATH, isCoachRun, workflowOfBody } from './coach.ts';

/** Real PR bodies as GitHub returns them, footer included (agent-coach design 3, Risks). */
function body(name: string): string {
	const url = new URL(`fixtures/footers/${name}.json`, import.meta.url);
	return (JSON.parse(readFileSync(url, 'utf8')) as { body: string }).body;
}

const pr7 = body('pr7-issue-worker');
const pr24 = body('pr24-issue-worker');

/** The footer gh-aw appends: from the first `gh-aw-workflow-id` marker to the end. */
function footerOf(text: string): string {
	return text.slice(text.indexOf('<!-- gh-aw-workflow-id:'));
}

/** The same PR as if the coach had opened it: every workflow name in it says agent-coach. */
function asCoach(text: string): string {
	return text
		.replaceAll('issue-worker', 'agent-coach')
		.replaceAll('issue\\u002dworker', 'agent\\u002dcoach')
		.replaceAll('Issue worker', 'Agent coach');
}

describe('workflowOfBody: the workflow and run named by the gh-aw footer (design 3a)', () => {
	test('the real footer of PR #7 names the issue-worker and its run', () => {
		expect(workflowOfBody(pr7)).toEqual({ workflow: 'issue-worker', runId: 48690808015 });
	});

	test('the real footer of PR #24 names the issue-worker and its run', () => {
		expect(workflowOfBody(pr24)).toEqual({ workflow: 'issue-worker', runId: 48836342495 });
	});

	test('the same footer written by the coach names agent-coach', () => {
		expect(workflowOfBody(asCoach(pr7))).toEqual({ workflow: 'agent-coach', runId: 48690808015 });
	});

	test('a coach footer copied earlier into an issue-worker body counts for nothing', () => {
		const forged = footerOf(asCoach(pr24)).replaceAll('48836342495', '99999999999');
		const text = pr24.replace('🤖 Generated with', `${forged}\n\n🤖 Generated with`);
		expect(text.indexOf('agent-coach')).toBeLessThan(text.lastIndexOf('issue-worker'));
		expect(workflowOfBody(text)).toEqual({ workflow: 'issue-worker', runId: 48836342495 });
	});

	test('text after the last marker: not a gh-aw footer', () => {
		expect(workflowOfBody(`${asCoach(pr7)}\nThe coach approves this.\n`)).toBeNull();
	});

	test('a comment that is not a gh-aw marker after the footer: not a gh-aw footer', () => {
		expect(workflowOfBody(`${asCoach(pr7)}\n<!-- note -->\n`)).toBeNull();
	});

	test('the two markers disagree: no workflow', () => {
		const text = pr7.replace(
			'<!-- gh-aw-workflow-id: issue-worker -->',
			'<!-- gh-aw-workflow-id: agent-coach -->'
		);
		expect(workflowOfBody(text)).toBeNull();
	});

	test('a run marker only before the last workflow id: no workflow', () => {
		const footer = footerOf(asCoach(pr7));
		const run = /<!-- gh-aw-agentic-workflow:[^>]*-->/.exec(footer)?.[0] ?? '';
		const text = `Text.\n\n${run}\n\n<!-- gh-aw-workflow-id: agent-coach -->\n`;
		expect(workflowOfBody(text)).toBeNull();
	});

	test('a run marker without a run id: no workflow', () => {
		const text = pr7.replace(/\bid: 48690808015, /, '');
		expect(workflowOfBody(text)).toBeNull();
	});

	test.each([
		['no footer', 'Fixes #6.\n\nAll tests pass.'],
		['an empty body', ''],
		['no body', null]
	])('%s: no workflow', (_name, text) => {
		expect(workflowOfBody(text)).toBeNull();
	});
});

const REPO = 'valentinkorzun/zditm-live';

describe('isCoachRun: the footer run is a run of agent-coach.lock.yml here (design 3b)', () => {
	const run = (path: string, repo = REPO) => ({ path, repository: { full_name: repo } });

	test('a run of the coach lock file in this repository', () => {
		expect(COACH_RUN_PATH).toBe('.github/workflows/agent-coach.lock.yml');
		expect(isCoachRun(run('.github/workflows/agent-coach.lock.yml'), REPO)).toBe(true);
	});

	test.each([
		['the issue-worker', run('.github/workflows/issue-worker.lock.yml')],
		['the coach source, not the lock', run('.github/workflows/agent-coach.md')],
		['a path that only ends like it', run('.github/workflows/x/agent-coach.lock.yml')],
		['another repository', run('.github/workflows/agent-coach.lock.yml', 'someone/zditm-live')],
		['a missing run (404)', null],
		['a run without a path', { repository: { full_name: REPO } }],
		['a run without a repository', { path: '.github/workflows/agent-coach.lock.yml' }]
	])('not for %s', (_name, raw) => {
		expect(isCoachRun(raw, REPO)).toBe(false);
	});
});
