import { describe, expect, test } from 'vitest';
import { REVIEWER, verdictFor, type Review } from './verdict.ts';

const HEAD = 'head000';

function review(overrides: Partial<Review>): Review {
	return {
		author: REVIEWER,
		state: 'APPROVED',
		commitId: HEAD,
		body: 'Looks right.',
		submittedAt: '2026-12-09T10:00:00Z',
		...overrides
	};
}

describe('verdictFor', () => {
	test('no reviews: none', () => {
		expect(verdictFor([], HEAD)).toBe('none');
	});

	test('reviewer approved the head: approve', () => {
		expect(verdictFor([review({})], HEAD)).toBe('approve');
	});

	test('reviewer requested changes on the head: changes', () => {
		expect(verdictFor([review({ state: 'CHANGES_REQUESTED', body: 'Missing test.' })], HEAD)).toBe(
			'changes'
		);
	});

	test('changes requested with a body starting "Reject:": reject', () => {
		expect(
			verdictFor([review({ state: 'CHANGES_REQUESTED', body: 'Reject: wrong approach.' })], HEAD)
		).toBe('reject');
	});

	test('an approval of an older head does not count', () => {
		expect(verdictFor([review({ commitId: 'old111' })], HEAD)).toBe('none');
	});

	test('a review by a person does not count', () => {
		expect(verdictFor([review({ author: 'valentinkorzun' })], HEAD)).toBe('none');
	});

	test('a review by the agents App does not count', () => {
		expect(verdictFor([review({ author: 'zditm-live-agents[bot]' })], HEAD)).toBe('none');
	});

	test('a plain comment review is not a verdict and does not hide one', () => {
		expect(
			verdictFor(
				[
					review({ submittedAt: '2026-12-09T10:00:00Z' }),
					review({ state: 'COMMENTED', body: 'Note.', submittedAt: '2026-12-09T11:00:00Z' })
				],
				HEAD
			)
		).toBe('approve');
	});

	test('the newest verdict on the head wins, whatever the list order', () => {
		expect(
			verdictFor(
				[
					review({ state: 'APPROVED', submittedAt: '2026-12-09T12:00:00Z' }),
					review({ state: 'CHANGES_REQUESTED', submittedAt: '2026-12-09T09:00:00Z' })
				],
				HEAD
			)
		).toBe('approve');
		expect(
			verdictFor(
				[
					review({ state: 'APPROVED', submittedAt: '2026-12-09T09:00:00Z' }),
					review({ state: 'CHANGES_REQUESTED', submittedAt: '2026-12-09T12:00:00Z' })
				],
				HEAD
			)
		).toBe('changes');
	});
});
