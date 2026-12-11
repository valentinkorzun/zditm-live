import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseQuota, QUOTA_LIMITS } from './quota.ts';

const fixture = (name: string) =>
	readFileSync(new URL(`fixtures/zai-quota/${name}`, import.meta.url), 'utf8');

describe('parseQuota', () => {
	test('reads the token limit and ignores other limit types', () => {
		expect(parseQuota(fixture('under.json'))).toEqual({
			percent: 10,
			resetAt: new Date('2026-12-13T14:35:30Z')
		});
	});

	test('takes the most used token limit and that limit’s reset', () => {
		expect(parseQuota(fixture('two-limits.json'))).toEqual({
			percent: 95,
			resetAt: new Date('2026-12-17T09:33:20Z')
		});
	});

	test('an answer without a token limit is no reading', () => {
		expect(parseQuota(fixture('no-tokens.json'))).toBeNull();
	});

	test('an answer that is not JSON is no reading', () => {
		expect(parseQuota(fixture('unreadable.txt'))).toBeNull();
	});

	test('a percentage that is not a number is no reading', () => {
		const odd = JSON.stringify({
			data: { limits: [{ type: 'TOKENS_LIMIT', percentage: 'lots', nextResetTime: 1 }] }
		});
		expect(parseQuota(odd)).toBeNull();
	});
});

test('each z.ai workflow has its limit (design decision 2)', () => {
	expect(QUOTA_LIMITS).toEqual({
		'issue-worker': 80,
		'pr-reviewer': 90,
		'ci-doctor': 70,
		'agent-coach': 60
	});
});
