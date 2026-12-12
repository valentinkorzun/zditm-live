/** The key the favourite stops are stored under in `localStorage`. */
export const FAVOURITES_KEY = 'favourite-stops';

/**
 * The names of the favourite stops in what `localStorage` holds: a JSON list of stop names.
 * Anything else, such as a text cut short or another kind of value, is no favourites: a stored
 * value the app cannot read is ignored, not an error. A name is listed once, where it is stored
 * first: the list has no use for a name twice, and no name at all is no stop.
 */
export function parseFavourites(text: string | null): string[] {
	if (text === null) return [];
	try {
		const value: unknown = JSON.parse(text);
		if (!Array.isArray(value)) return [];
		return [
			...new Set(value.filter((name): name is string => typeof name === 'string' && name !== ''))
		];
	} catch {
		return [];
	}
}

/** The names of the favourite stops as stored, in the order they were marked. */
export function readFavourites(storage: Pick<Storage, 'getItem'>): string[] {
	return parseFavourites(storage.getItem(FAVOURITES_KEY));
}

/** Stores the names of the favourite stops, in the order given. */
export function writeFavourites(storage: Pick<Storage, 'setItem'>, names: readonly string[]): void {
	storage.setItem(FAVOURITES_KEY, JSON.stringify(names));
}
