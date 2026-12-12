import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import { m } from '#lib/paraglide/messages.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from './client';
import { clockTime, departureTime } from './departure-time';
import type { Departure, DepartureBoard } from './types';

const fetchMock = vi.fn<typeof fetch>();

/** The departures of the fixture's board, as the client hands them out. */
let departures: Departure[];

beforeEach(async () => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	// The headers the README of the fixtures names for a departure board.
	fetchMock.mockResolvedValueOnce(
		new Response(JSON.stringify(board10813), {
			headers: { 'Cache-Control': 'max-age=10', ETag: '"board-10813"' }
		})
	);
	departures = (await get<DepartureBoard>('/departure-boards/10813')).departures;
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const at = (utc: string) => new Date(utc);

/**
 * A departure of the fixture's board, by its place in the board, with some of its
 * `departure_time` changed. The board has no canceled departure and none with `departing_now`,
 * and all its times are from a December night.
 */
function departureWith(
	index: number,
	change: Partial<Departure['departure_time']> = {}
): Departure {
	return {
		...departures[index],
		departure_time: { ...departures[index].departure_time, ...change }
	};
}

// Where the departures used below come in the fixture's board of post 10813:
const TRACKED_522 = 0; // real time: scheduled 22:54, estimated 22:55:44 UTC on 11 December
const TIMETABLE_531 = 1; // no real time: scheduled and estimated 23:04 UTC on 11 December
const AFTER_MIDNIGHT_532 = 5; // real time: 00:04 UTC on 12 December

describe('clockTime', () => {
	it.each([
		// An hour ahead of UTC in December; midnight is "00", not "24".
		['2026-12-11T22:50:30Z', '23:50:30'],
		['2026-12-11T23:00:00Z', '00:00:00']
	])('shows the clock time in Warsaw, with the seconds: %s', (now, text) => {
		expect(clockTime(at(now))).toBe(text);
	});

	it('shows a time in summer by Warsaw summer time, two hours ahead of UTC', () => {
		expect(clockTime(at('2026-07-11T22:50:30Z'))).toBe('00:50:30');
	});
});

describe('departureTime', () => {
	it('shows a departure with real time by its estimated time, and says the time is estimated', () => {
		// 5 min 44 s before the estimated time; the scheduled time would give "4 min".
		expect(departureTime(departureWith(TRACKED_522), at('2026-12-11T22:50:00Z'))).toEqual({
			kind: 'minutes',
			source: 'estimated',
			text: '5 min'
		});
	});

	it('shows a departure without real time by its scheduled time, whatever its estimated time says', () => {
		const departure = departureWith(TIMETABLE_531, { estimated: '2026-12-11T22:58:00.000000Z' });

		// 14 min before the scheduled time; the estimated time would give "8 min".
		expect(departureTime(departure, at('2026-12-11T22:50:00Z'))).toEqual({
			kind: 'minutes',
			source: 'scheduled',
			text: '14 min'
		});
	});

	it.each([
		// 5 min 44 s, 4 min 59 s and 44 s before the estimated time of the tracked 522.
		[TRACKED_522, '2026-12-11T22:50:00Z', '5 min'],
		[TRACKED_522, '2026-12-11T22:50:45Z', '4 min'],
		[TRACKED_522, '2026-12-11T22:55:00Z', 'now'],
		// 59 min 30 s before the scheduled time of the timetable-only 531.
		[TIMETABLE_531, '2026-12-11T22:04:30Z', '59 min']
	])('shows the minutes left, rounded down: departure $0 at $1 gives $2', (index, now, text) => {
		expect(departureTime(departureWith(index), at(now)).text).toBe(text);
	});

	it.each([
		// 23:04 UTC is 00:04 in Warsaw: exactly an hour after this now, and on the next day there.
		[TIMETABLE_531, '2026-12-11T22:04:00Z', '00:04'],
		[AFTER_MIDNIGHT_532, '2026-12-11T22:50:00Z', '01:04']
	])(
		'shows an hour or more away as the clock time in Warsaw, across midnight: departure $0 at $1 gives $2',
		(index, now, text) => {
			expect(departureTime(departureWith(index), at(now))).toMatchObject({ kind: 'time', text });
		}
	);

	it('shows a time in summer by Warsaw summer time, two hours ahead of UTC', () => {
		const july = departureWith(TIMETABLE_531, {
			scheduled: '2026-07-11T23:04:00.000000Z',
			estimated: '2026-07-11T23:04:00.000000Z'
		});

		expect(departureTime(july, at('2026-07-11T22:04:00Z'))).toMatchObject({
			kind: 'time',
			text: '01:04'
		});
	});

	it.each([
		[TRACKED_522, 'estimated'],
		[TIMETABLE_531, 'scheduled']
	])(
		'shows a departure that is departing now as now, whatever its time says: departure $0',
		(index, source) => {
			const leaving = departureWith(index, { departing_now: true });

			// Without the flag, both are minutes away at this now: "5 min" and "14 min".
			expect(departureTime(leaving, at('2026-12-11T22:50:00Z'))).toEqual({
				kind: 'now',
				source,
				text: 'now'
			});
		}
	);

	it('shows a canceled departure as canceled, before departing_now and its time', () => {
		const canceled = departureWith(TRACKED_522, { canceled: true, departing_now: true });

		expect(departureTime(canceled, at('2026-12-11T22:50:00Z'))).toEqual({
			kind: 'canceled',
			source: 'estimated',
			text: 'canceled'
		});
	});

	it('takes its texts from the English messages', () => {
		const now = at('2026-12-11T22:50:00Z');

		expect(departureTime(departureWith(TRACKED_522), now).text).toBe(
			`5 ${m.departure_minutes_unit()}`
		);
		expect(departureTime(departureWith(TRACKED_522, { departing_now: true }), now).text).toBe(
			m.departure_now()
		);
		expect(departureTime(departureWith(TRACKED_522, { canceled: true }), now).text).toBe(
			m.departure_canceled()
		);
	});
});
