import { m } from '#lib/paraglide/messages.js';
import type { Departure } from './types';

/** What the board shows for the time of one departure. */
export type DepartureTime = {
	/** Which text it shows: a canceled departure, one departing now, the minutes, or HH:MM. */
	kind: 'canceled' | 'now' | 'minutes' | 'time';
	/** The text of the board, from the messages of the active locale. */
	text: string;
	/** Which time the text tells: the vehicle's, when the API tracks it, or else the timetable's. */
	source: 'estimated' | 'scheduled';
};

const MINUTE = 60_000;

/** The time in Warsaw as HH:MM, in every UI locale the same. */
const warsawTime = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Europe/Warsaw',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/**
 * Turns the time of one departure into what the board shows at `now`. The API gives UTC; the board
 * shows Warsaw time.
 *
 * - A canceled departure shows as canceled.
 * - A departure with `departing_now` shows "now".
 * - Under 60 minutes away it shows the minutes, rounded to the nearest one; less than half a
 *   minute, or a time already passed, shows "now".
 * - An hour or more away it shows the time as HH:MM.
 *
 * The minutes and the time come from `estimated` when `real_time` is true, else from `scheduled`,
 * and `source` says which.
 */
export function departureTime(
	departure: Pick<Departure, 'departure_time'>,
	now: Date
): DepartureTime {
	const time = departure.departure_time;
	const source = time.real_time ? 'estimated' : 'scheduled';

	if (time.canceled) return { kind: 'canceled', text: m.departure_canceled(), source };
	if (time.departing_now) return { kind: 'now', text: m.departure_now(), source };

	const minutes = Math.round((Date.parse(time[source]) - now.getTime()) / MINUTE);
	if (minutes <= 0) return { kind: 'now', text: m.departure_now(), source };
	if (minutes < 60) {
		/**
		 * The count and the unit message are joined here, number first: a message with a parameter
		 * does not pass `scripts/i18n/compile.spec.ts`, which looks for each translation as a plain
		 * string literal.
		 */
		return { kind: 'minutes', text: `${minutes} ${m.departure_minutes_unit()}`, source };
	}
	return { kind: 'time', text: warsawTime.format(Date.parse(time[source])), source };
}
