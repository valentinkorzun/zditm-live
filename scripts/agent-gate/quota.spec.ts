import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { limitTypes, parseQuota, QUOTA_LIMITS, skipNotice, unknownLimitWarning } from './quota.ts';

const fixture = (name: string) =>
	readFileSync(new URL(`fixtures/zai-quota/${name}`, import.meta.url), 'utf8');

describe('parseQuota', () => {
	test('reads the token limit and ignores other limit types', () => {
		expect(parseQuota(fixture('under.json'))).toEqual({
			percent: 10,
			resetAt: new Date('2026-12-13T14:35:30Z'),
			limits: 1
		});
	});

	test('takes the most used token limit and that limit’s reset', () => {
		expect(parseQuota(fixture('two-limits.json'))).toEqual({
			percent: 95,
			resetAt: new Date('2026-12-17T09:33:20Z'),
			limits: 2
		});
	});

	// z.ai renamed the type: on 2026-12-12 the owner's account answered two CREDIT_LIMIT entries
	// (0% and 59%) and no TOKENS_LIMIT, so every run from 2026-12-11 on read no quota at all.
	test('reads CREDIT_LIMIT, the type z.ai answers since late 2026, and takes the fullest', () => {
		expect(parseQuota(fixture('credit-under.json'))).toEqual({
			percent: 59,
			resetAt: new Date(1797500000000),
			limits: 2
		});
		expect(parseQuota(fixture('credit-over.json'))).toEqual({
			percent: 85,
			resetAt: new Date(1797172530000),
			limits: 2
		});
	});

	test('an answer with only unknown limit types is no reading', () => {
		expect(parseQuota(fixture('unknown-types.json'))).toBeNull();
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

describe('limitTypes', () => {
	test('names each limit type once, in order, and only as plain words', () => {
		// a type is printed in a workflow command, so anything but A-Z, 0-9 and _ becomes "?"
		expect(limitTypes(fixture('unknown-types.json'))).toEqual(['TIME_LIMIT', '?']);
	});

	test('an answer that is not JSON names no type', () => {
		expect(limitTypes(fixture('unreadable.txt'))).toEqual([]);
	});
});

describe('the quota step’s texts', () => {
	test('a skip notice names the fullest limit and ends with the reset the gate reads', () => {
		const quota = { percent: 85, resetAt: new Date('2026-12-13T14:35:30Z'), limits: 2 };
		expect(skipNotice(quota, 80)).toBe(
			'::notice title=z.ai quota::z.ai quota 85% used (fullest of 2 limits), this agent stops at 80%; resets at 14:35 UTC; run skipped'
		);
	});

	test('no known limit is a warning that names the types seen', () => {
		expect(unknownLimitWarning(['TIME_LIMIT', '?'])).toBe(
			'::warning title=z.ai quota::no known quota limit in the z.ai answer (types seen: TIME_LIMIT, ?); the run goes on'
		);
		expect(unknownLimitWarning([])).toBe(
			'::warning title=z.ai quota::no known quota limit in the z.ai answer (types seen: none); the run goes on'
		);
	});
});

test('each z.ai workflow has its limit (design decision 2)', () => {
	expect(QUOTA_LIMITS).toEqual({
		'issue-worker': 80,
		'pr-reviewer': 90,
		'ci-doctor': 70,
		'agent-coach': 60,
		// change pr-fixer, design 10: the worker's limit, as it does the worker's job on one PR
		'pr-fixer': 80
	});
});
