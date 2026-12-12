import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import { m } from '#lib/paraglide/messages.js';
import { describe, expect, it } from 'vitest';
import { departureTime } from './departure-time';
import type { Departure } from './types';

// The board of post 10813, recorded at 22:54:31 UTC on 2026-12-11: a night in winter time, when
// Warsaw is one hour ahead of UTC. None of its departures is canceled or departing now.
const departures: Departure[] = board10813.data.departures;

/** The first fixture departure that meets the test's condition; the board is known to have one. */
function departureWhere(predicate: (departure: Departure) => boolean): Departure {
	const departure = departures.find(predicate);
	if (!departure) throw new Error('no such departure in the fixture');
	return departure;
}

// Line 522 at 22:55:44 UTC is tracked: its estimated time is 1 min 44 s later than its scheduled
// 22:54:00. Line 531 at 23:04:00 UTC is timetable only: estimated equals scheduled.
const tracked = departureWhere((departure) => departure.departure_time.real_time);
const timetableOnly = departureWhere((departure) => !departure.departure_time.real_time);

/** A fixture departure with some fields of its `departure_time` changed. */
function withTime(departure: Departure, changes: Partial<Departure['departure_time']>): Departure {
	return { ...departure, departure_time: { ...departure.departure_time, ...changes } };
}

/** The same departure at another time, scheduled and estimated alike. */
function atTime(departure: Departure, time: string): Departure {
	return withTime(departure, { scheduled: time, estimated: time });
}

/** The minutes message of the board, as `departureTime` builds it: the count, then the unit. */
const minutes = (count: number) => `${count} ${m.departure_minutes_unit()}`;

describe('departureTime', () => {
	it('shows a tracked departure by its estimated time, as the rounded minutes', () => {
		// 22:55:44 is 5 min 44 s after 22:50:00, which rounds to 6. The scheduled 22:54:00 would
		// give 4.
		expect(departureTime(tracked, new Date('2026-12-11T22:50:00Z'))).toEqual({
			kind: 'minutes',
			text: minutes(6),
			source: 'estimated'
		});
	});

	it('shows a departure without real time by its scheduled time, whatever the estimated one says', () => {
		const departure = withTime(timetableOnly, { estimated: '2026-12-11T23:20:00.000000Z' });

		expect(departureTime(departure, new Date('2026-12-11T22:50:00Z'))).toEqual({
			kind: 'minutes',
			text: minutes(14),
			source: 'scheduled'
		});
	});

	it('takes its texts from the English messages', () => {
		// messages/en.json: departure_minutes_unit is "min", departure_now "now", departure_canceled
		// "canceled".
		expect(departureTime(timetableOnly, new Date('2026-12-11T22:50:00Z')).text).toBe('14 min');
		expect(departureTime(withTime(timetableOnly, { departing_now: true }), new Date()).text).toBe(
			'now'
		);
		expect(departureTime(withTime(timetableOnly, { canceled: true }), new Date()).text).toBe(
			'canceled'
		);
	});

	it('shows an hour or more away as the time in Warsaw, also after midnight', () => {
		// 23:04 UTC is 00:04 on 12 December in Warsaw; 21:30 UTC is 94 minutes earlier.
		expect(departureTime(timetableOnly, new Date('2026-12-11T21:30:00Z'))).toEqual({
			kind: 'time',
			text: '00:04',
			source: 'scheduled'
		});
		// Half a minute later it is 59 min away, and half a minute later still 60, so 00:04 again.
		expect(departureTime(timetableOnly, new Date('2026-12-11T22:05:00Z')).text).toBe(minutes(59));
		expect(departureTime(timetableOnly, new Date('2026-12-11T22:04:30Z')).text).toBe('00:04');
	});

	it('shows the same departure at the same local time in summer time', () => {
		// In July Warsaw is two hours ahead of UTC, so 23:04 UTC is 01:04 there, the next day.
		const summer = atTime(timetableOnly, '2026-07-11T23:04:00.000000Z');

		expect(departureTime(summer, new Date('2026-07-11T21:30:00Z'))).toEqual({
			kind: 'time',
			text: '01:04',
			source: 'scheduled'
		});
		expect(departureTime(summer, new Date('2026-07-11T22:50:00Z')).text).toBe(minutes(14));
	});

	it('shows a departure that is departing now as now, whatever its time says', () => {
		expect(departureTime(withTime(tracked, { departing_now: true }), new Date())).toEqual({
			kind: 'now',
			text: m.departure_now(),
			source: 'estimated'
		});
	});

	it('shows less than half a minute away as now', () => {
		// 20 seconds round to 0 minutes, as does a time that has already passed.
		expect(departureTime(timetableOnly, new Date('2026-12-11T23:03:40Z')).kind).toBe('now');
		expect(departureTime(timetableOnly, new Date('2026-12-11T23:06:00Z')).kind).toBe('now');
	});

	it('shows a canceled departure as canceled, before anything else', () => {
		const canceled = withTime(tracked, { canceled: true, departing_now: true });

		expect(departureTime(canceled, new Date('2026-12-11T22:50:00Z'))).toEqual({
			kind: 'canceled',
			text: m.departure_canceled(),
			source: 'estimated'
		});
	});
});
