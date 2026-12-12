import { get } from './client';
import type { Departure, DepartureBoard } from './types';

/** How many departure boards the app asks for at once, whatever the number of the stop's posts. */
export const BOARD_REQUESTS_AT_ONCE = 4;

/**
 * How often the stop page loads the boards of a stop's posts again while it is visible.
 *
 * The API allows 100 requests a minute per IP. One load asks for the board of each post of the
 * stop, so a stop with 10 posts, the most in the fixtures (Brama Portowa), makes 10 requests a
 * load: 20 a minute at one load every 30 seconds, a fifth of the limit. The rest stays for the
 * browser's HTTP cache, which can send a conditional request for a board (`./client`), and for
 * the other pages of the app: a stop would need 50 posts to reach the limit by itself.
 */
export const REFRESH_MS = 30_000;

/** One row of a stop's board: a departure, and the number of the post it leaves from. */
export type StopDeparture = { post: string; departure: Departure };

/** What loading the boards of a stop's posts gives. */
export type StopBoard = {
	/** The departures of every post that loaded, soonest first. */
	departures: StopDeparture[];
	/** How many posts did not load. */
	failedPosts: number;
};

/**
 * The moment a departure leaves as the board shows it: `estimated` when the API has real time
 * for the departure, else `scheduled`.
 */
export function boardTime(departure: Departure): number {
	const { scheduled, estimated, real_time } = departure.departure_time;
	return Date.parse(real_time ? estimated : scheduled);
}

/**
 * Loads the departure board of each of `numbers` (a stop's posts), at most
 * `BOARD_REQUESTS_AT_ONCE` requests at a time, and gives the departures of all of them as one
 * board, sorted by the time the board shows them. A post whose board fails to load is counted in
 * `failedPosts` and keeps none of the others from the board; the result rejects only never.
 */
export async function loadStopDepartures(numbers: readonly string[]): Promise<StopBoard> {
	// By the post's place in `numbers`, so that departures with one time keep the order of the
	// posts, whatever order the answers come in.
	const boards: (DepartureBoard | undefined)[] = [];
	let next = 0;

	await Promise.all(
		Array.from({ length: Math.min(BOARD_REQUESTS_AT_ONCE, numbers.length) }, async () => {
			// Each request takes the next post as soon as the one before it is answered, so no
			// more than `BOARD_REQUESTS_AT_ONCE` are open at once.
			while (next < numbers.length) {
				const at = next++;
				try {
					boards[at] = await get<DepartureBoard>(`/departure-boards/${numbers[at]}`);
				} catch {
					// The post's board stays missing: it is counted below.
				}
			}
		})
	);

	const departures = boards.flatMap((board, at) =>
		board ? board.departures.map((departure) => ({ post: numbers[at], departure })) : []
	);

	return {
		departures: departures.sort((a, b) => boardTime(a.departure) - boardTime(b.departure)),
		failedPosts: numbers.length - boards.filter(Boolean).length
	};
}
