import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
	goOnLine,
	limitTypes,
	parseQuota,
	QUOTA_LIMITS,
	resetTime,
	skipNotice,
	unknownLimitWarning
} from './quota.ts';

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
	// "resets at 15:52 UTC" on run 48923357095 (71% used) was 12 h away: it could have meant today
	// or in five days. The date and the likely window say which (owner, 2026-12-12).
	const quota = { percent: 85, resetAt: new Date('2026-12-13T14:35:30Z'), limits: 2 };

	test('a skip notice names the fullest limit, its likely window and the dated reset the gate reads', () => {
		expect(skipNotice(quota, 80, new Date('2026-12-13T11:00:00Z'))).toBe(
			'::notice title=z.ai quota::z.ai quota 85% used (fullest of 2 limits), this agent stops at 80%; likely the 5-hour limit; resets Sun 2026-12-13 14:35 UTC; run skipped'
		);
	});

	test('a run that goes on says the same, more than 5 hours from the reset: the weekly limit', () => {
		expect(goOnLine({ ...quota, percent: 71 }, 80, new Date('2026-12-12T03:08:58Z'))).toBe(
			'z.ai quota 71% used (fullest of 2 limits, likely the weekly limit, resets Sun 2026-12-13 14:35 UTC); this agent stops at 80%; the run goes on'
		);
	});

	test('the window is told by the distance to the reset: up to 5 hours is the 5-hour limit', () => {
		const at = (iso: string) => goOnLine(quota, 90, new Date(iso));
		expect(at('2026-12-13T09:35:30Z')).toContain('likely the 5-hour limit');
		expect(at('2026-12-13T09:35:29Z')).toContain('likely the weekly limit');
	});

	test('a reset that already passed (a lagging reading) names no window', () => {
		expect(goOnLine(quota, 90, new Date('2026-12-13T15:00:00Z'))).toBe(
			'z.ai quota 85% used (fullest of 2 limits, resets Sun 2026-12-13 14:35 UTC); this agent stops at 90%; the run goes on'
		);
	});

	test('the reset carries its weekday and date in UTC, whatever the local time zone', () => {
		expect(resetTime({ ...quota, resetAt: new Date('2026-12-17T23:59:59Z') })).toBe(
			'Thu 2026-12-17 23:59'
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
	// TEMPORARY (owner, 2026-12-12): worker/fixer 80→95 and reviewer 90→97 to run MVP tasks before
	// the weekly z.ai reset on 2026-12-17; put back 80/90/80 after the reset.
	expect(QUOTA_LIMITS).toEqual({
		'issue-worker': 95,
		'pr-reviewer': 97,
		'ci-doctor': 70,
		'agent-coach': 60,
		// change pr-fixer, design 10: the worker's limit, as it does the worker's job on one PR
		'pr-fixer': 95
	});
});
