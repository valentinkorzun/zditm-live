import { get } from './client';
import type { StopPost } from './types';

/** A stop as a user means it: every post that shares one name, as one place on the map. */
export type Stop = {
	name: string;
	/** The numbers of the stop's posts, technical ones left out, in the order the API lists them. */
	numbers: string[];
	/** The mean of the posts' coordinates: one point to put the stop on the map. */
	position: {
		latitude: number;
		longitude: number;
	};
};

const byPolishName = new Intl.Collator('pl');

/**
 * Groups the posts of `GET /stops` into stops: every post with the same `name` is one stop. A
 * technical post (`technical: true`, such as "(tech.) Elektrownia") belongs to none, so a name
 * with no other post is no stop. The stops come sorted by name in Polish order.
 */
export function groupStops(posts: StopPost[]): Stop[] {
	const postsByName = new Map<string, StopPost[]>();

	for (const post of posts) {
		if (post.technical) continue;
		const postsOfName = postsByName.get(post.name);
		if (postsOfName) postsOfName.push(post);
		else postsByName.set(post.name, [post]);
	}

	const stops = [...postsByName].map(([name, postsOfName]) => ({
		name,
		numbers: postsOfName.map((post) => post.number),
		position: {
			latitude: mean(postsOfName.map((post) => post.latitude)),
			longitude: mean(postsOfName.map((post) => post.longitude))
		}
	}));

	return stops.sort((a, b) => byPolishName.compare(a.name, b.name));
}

function mean(values: number[]): number {
	return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * The stops of `GET /stops`, grouped by `groupStops`, as one promise. It rejects with the
 * client's error when the API gives no answer. Call it in the browser only: the pages are
 * prerendered, and a search loads the stops once and then reads what was typed.
 */
export function loadStops(): Promise<Stop[]> {
	return get<StopPost[]>('/stops').then(groupStops);
}
