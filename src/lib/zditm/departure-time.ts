import { m } from '#lib/paraglide/messages.js';
import type { Departure } from './types';

const MINUTE = 60_000;

/** Which of a departure's two times the board shows: `estimated` or `scheduled`. */
export type DepartureTimeSource = 'estimated' | 'scheduled';

/** What the board shows for one departure. */
export type DepartureTime = {
	/**
	 * `canceled`; `now` for `departing_now` and for less than a minute left; `minutes` under an
	 * hour away; `time` from an hour on.
	 */
	kind: 'canceled' | 'now' | 'minutes' | 'time';
	/** The time the text comes from. */
	source: DepartureTimeSource;
	/** The text, in the UI language: "canceled", "now", "5 min" or "00:04". */
	text: string;
};

// HH:MM in Warsaw, in every UI language. `h23` keeps midnight "00:04", not "24:04".
const warsawClock = new Intl.DateTimeFormat('en-GB', {
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
	timeZone: 'Europe/Warsaw'
});

// HH:MM:SS in Warsaw, in every UI language, for when a board was loaded.
const warsawClockWithSeconds = new Intl.DateTimeFormat('en-GB', {
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23',
	timeZone: 'Europe/Warsaw'
});

/**
 * The clock time of `at` in Warsaw, HH:MM:SS: what the stop page says for when it loaded its
 * departures. Reads no clock and makes no request.
 */
export function clockTime(at: Date): string {
	return warsawClockWithSeconds.format(at);
}

/**
 * What the board shows for the time of one departure at `now`: a canceled departure, "now", the
 * minutes left ("5 min") or the clock time in Warsaw ("00:04") an hour or more away. The time is
 * `estimated` when the API has real time for the departure, else `scheduled`; `source` says
 * which. Reads no clock and makes no request.
 */
export function departureTime(departure: Departure, now: Date): DepartureTime {
	const { scheduled, estimated, real_time, departing_now, canceled } = departure.departure_time;
	const source: DepartureTimeSource = real_time ? 'estimated' : 'scheduled';

	if (canceled) return { kind: 'canceled', source, text: m.departure_canceled() };
	if (departing_now) return { kind: 'now', source, text: m.departure_now() };

	// Rounded down: the board never shows more time than is left, so "60 min" never stands beside
	// a clock time. Less than a minute left, a time already passed included, is "now".
	const time = Date.parse(real_time ? estimated : scheduled);
	const minutes = Math.floor((time - now.getTime()) / MINUTE);
	if (minutes < 1) return { kind: 'now', source, text: m.departure_now() };
	if (minutes < 60) {
		return { kind: 'minutes', source, text: `${minutes} ${m.departure_minutes_unit()}` };
	}
	return { kind: 'time', source, text: warsawClock.format(time) };
}
