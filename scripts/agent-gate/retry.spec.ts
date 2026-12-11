import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { classifyRun } from './retry.ts';

const log = (name: string) =>
	readFileSync(new URL(`fixtures/worker-logs/${name}`, import.meta.url), 'utf8');

const quotaNotice = {
	title: 'z.ai quota',
	message: '5-hour quota 85% used, this agent stops at 80%; resets at 14:45 UTC; run skipped'
};

describe('classifyRun: why a worker run did not finish (zai-quota-gate 6)', () => {
	test('agent job skipped after the quota notice: quota-skipped', () => {
		expect(classifyRun({ agentJob: 'skipped', notices: [quotaNotice], agentLog: '' })).toBe(
			'quota-skipped'
		);
	});

	test('agent job skipped by the issue check: other', () => {
		const notice = { title: 'Issue check', message: 'issue #14 is closed; run skipped' };
		expect(classifyRun({ agentJob: 'skipped', notices: [notice], agentLog: '' })).toBe('other');
	});

	test('agent job failed on z.ai 429 (run 48799868941): zai-429', () => {
		expect(classifyRun({ agentJob: 'failure', notices: [], agentLog: log('zai-429.log') })).toBe(
			'zai-429'
		);
	});

	test('agent job failed for another reason: other', () => {
		expect(
			classifyRun({ agentJob: 'failure', notices: [], agentLog: log('other-failure.log') })
		).toBe('other');
	});

	test('agent job succeeded: other, even if a 429 appears in its log', () => {
		expect(classifyRun({ agentJob: 'success', notices: [], agentLog: log('zai-429.log') })).toBe(
			'other'
		);
	});

	test('a 429 notice text written by the agent itself does not make a skip', () => {
		expect(classifyRun({ agentJob: 'failure', notices: [quotaNotice], agentLog: '' })).toBe(
			'other'
		);
	});
});
