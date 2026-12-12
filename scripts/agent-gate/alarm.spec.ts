import { describe, expect, test } from 'vitest';
import { ALARM_CAP_MS, alarmCall, TIMER_WORKFLOW } from './alarm.ts';

const NOW = new Date('2026-12-12T12:00:00Z');
const at = (iso: string) => new Date(iso);

describe('alarmCall (change gate-alarm-and-checks, item 1)', () => {
	test('no known time: no alarm', () => {
		expect(alarmCall([], NOW)).toBeNull();
		expect(alarmCall([undefined, null], NOW)).toBeNull();
	});

	test('one dispatch of the timer for the earliest future time', () => {
		const call = alarmCall(
			[at('2026-12-12T14:00:00Z'), at('2026-12-12T12:40:00Z'), at('2026-12-12T13:05:00Z')],
			NOW
		);
		expect(call).toEqual({
			token: 'actions',
			method: 'POST',
			path: `/actions/workflows/${TIMER_WORKFLOW}/dispatches`,
			body: { ref: 'main', inputs: { at: '2026-12-12T12:40:00.000Z' } }
		});
	});

	test('a time at or before now sets no alarm: the pass that sees it acts on it', () => {
		expect(alarmCall([at('2026-12-12T12:00:00Z'), at('2026-12-12T11:00:00Z')], NOW)).toBeNull();
		const call = alarmCall([at('2026-12-12T11:00:00Z'), at('2026-12-12T13:00:00Z')], NOW);
		expect(call?.body.inputs).toEqual({ at: '2026-12-12T13:00:00.000Z' });
	});

	test('a time past the cap gets an alarm at the cap (a job lives at most 6 h)', () => {
		expect(ALARM_CAP_MS).toBe((5 * 60 + 50) * 60 * 1000);
		const call = alarmCall([at('2026-12-13T03:00:00Z')], NOW);
		expect(call?.body.inputs).toEqual({ at: '2026-12-12T17:50:00.000Z' });
	});
});
