import type { Stop } from './stops';

/** How many stops a search gives at most. */
export const STOP_SEARCH_LIMIT = 20;

/**
 * A name or a query as the search compares them: lower case, without Polish letters (ł becomes
 * l, a letter with a mark loses it) and with single spaces only.
 */
function fold(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/ł/g, 'l')
		.split(/\s+/)
		.filter(Boolean)
		.join(' ');
}

/**
 * The stops whose name matches `query`, at most `STOP_SEARCH_LIMIT` of them, best first. Case,
 * Polish letters and the amount of space do not matter: "baltycka", "BAŁTYCKA" and "Bałtycka"
 * find the same stop, "lodz" finds "Łódź". A stop whose name, or one of the words of its name,
 * starts with the query comes before a stop whose name only contains it; among those of the same
 * rank the order of `stops` stays, so the stops as `groupStops` sorts them stay in Polish order.
 * A blank query gives nothing. Reads no clock and makes no request.
 */
export function searchStops(stops: readonly Stop[], query: string): Stop[] {
	const needle = fold(query);
	if (!needle) return [];

	const starting: Stop[] = [];
	const containing: Stop[] = [];

	for (const stop of stops) {
		const name = fold(stop.name);
		if (!name.includes(needle)) continue;
		if (name.startsWith(needle) || name.split(' ').some((word) => word.startsWith(needle))) {
			starting.push(stop);
		} else {
			containing.push(stop);
		}
	}

	return [...starting, ...containing].slice(0, STOP_SEARCH_LIMIT);
}
