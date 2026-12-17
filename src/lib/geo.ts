import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

/** A point on the map: a post of `GET /stops` has these two fields, as a position has. */
export type Position = {
	latitude: number;
	longitude: number;
};

// The mean radius of the Earth, as the sphere every distance here is measured on.
const EARTH_RADIUS_METRES = 6_371_008.8;
const DEGREE = Math.PI / 180;

/**
 * How far `b` is from `a` in metres, as the crow flies: the shortest way over a sphere, with
 * the radius of the Earth. Reads no clock and makes no request.
 */
export function distanceMetres(a: Position, b: Position): number {
	const dLatitude = (b.latitude - a.latitude) * DEGREE;
	const dLongitude = (b.longitude - a.longitude) * DEGREE;
	const h =
		Math.sin(dLatitude / 2) ** 2 +
		Math.cos(a.latitude * DEGREE) * Math.cos(b.latitude * DEGREE) * Math.sin(dLongitude / 2) ** 2;
	return 2 * EARTH_RADIUS_METRES * Math.asin(Math.sqrt(h));
}

/**
 * The `n` stops of `stops` nearest to `position`, nearest first. A stop is anything with the
 * `latitude` and `longitude` of a post of `GET /stops`. Two stops equally far stay in the order
 * of `stops`. Reads no clock and makes no request.
 */
export function nearestStops<T extends Position>(
	position: Position,
	stops: readonly T[],
	n: number
): T[] {
	if (n <= 0) return [];
	return stops
		.map((stop) => ({ stop, distance: distanceMetres(position, stop) }))
		.sort((one, other) => one.distance - other.distance)
		.slice(0, Math.floor(n))
		.map(({ stop }) => stop);
}

const METRES_PER_KILOMETRE = 1000;

/** A language the app ships in, as the page language is one. */
type Locale = ReturnType<typeof getLocale>;

/**
 * A distance in metres as the page shows it: whole metres below one kilometre ("850 m") and
 * kilometres with at most one decimal from one on ("1.2 km"), with the decimal sign and the unit
 * of `locale`, the page language when none is given. Reads no clock and makes no request.
 */
export function formatDistance(metres: number, locale: Locale = getLocale()): string {
	const whole = Math.round(metres);
	// The unit is a message too, so it is in the language of the number.
	const language = { locale };
	if (whole < METRES_PER_KILOMETRE) {
		const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(whole);
		return `${number} ${m.distance_metres_unit({}, language)}`;
	}
	const kilometres = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
		whole / METRES_PER_KILOMETRE
	);
	return `${kilometres} ${m.distance_kilometres_unit({}, language)}`;
}

/** How long the browser gets to find the position before the app gives up. */
export const POSITION_TIMEOUT_MS = 10_000;

/**
 * How asking for the position ended. `granted` is the only one with a position: the browser
 * found it and the user allowed it. Every other status is a normal result, not an error.
 */
export type PositionResult =
	| { status: 'granted'; position: Position }
	/** The user refused: the page never learns the position. */
	| { status: 'denied' }
	/** The browser cannot give a position, because it has none or no geolocation at all. */
	| { status: 'unavailable' }
	| { status: 'timeout' };

/** The three ways an ask ends without a position. */
type Refusal = Exclude<PositionResult, { status: 'granted' }>;

/**
 * Asks the browser where the user is, once, and resolves with how that ended: the position, or
 * why there is none. It never rejects: a refusal is a result like any other. When the browser has
 * not answered in `timeoutMs`, the result is `timeout`, and an answer after that changes nothing.
 * Nothing is stored and nothing is sent anywhere: the position goes to the caller and no further.
 * Call it only after a user's tap, as a browser asks the user for permission.
 */
export function requestPosition(
	geolocation: Geolocation | undefined = navigator.geolocation,
	timeoutMs: number = POSITION_TIMEOUT_MS
): Promise<PositionResult> {
	return new Promise((resolve) => {
		if (!geolocation) {
			resolve({ status: 'unavailable' });
			return;
		}

		const timer = setTimeout(() => done({ status: 'timeout' }), timeoutMs);
		/** Ends the ask: the timer stops, and a second ending is ignored, as a promise settles once. */
		function done(result: PositionResult) {
			clearTimeout(timer);
			resolve(result);
		}

		geolocation.getCurrentPosition(
			(found) =>
				done({
					status: 'granted',
					position: { latitude: found.coords.latitude, longitude: found.coords.longitude }
				}),
			(error) => done({ status: statusOf(error.code) })
		);
	});
}

/** Why an ask the browser gave up on ended without a position, by the number of its error. */
function statusOf(code: number): Refusal['status'] {
	switch (code) {
		case 1: // GeolocationPositionError.PERMISSION_DENIED
			return 'denied';
		case 3: // GeolocationPositionError.TIMEOUT
			return 'timeout';
		default:
			return 'unavailable';
	}
}
