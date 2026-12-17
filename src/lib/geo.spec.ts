import stops from '../../tests/fixtures/zditm/stops.json';
import { describe, expect, it } from 'vitest';
import { distanceMetres, formatDistance, nearestStops } from './geo';
import type { StopPost } from './zditm/types';

const posts: StopPost[] = stops.data;

/** The fixture's post with that number. */
function post(number: string): StopPost {
	const found = posts.find((candidate) => candidate.number === number);
	if (!found) throw new Error(`The fixture has no post ${number}`);
	return found;
}

/** The point `degrees` north or east of `from`. */
function northOf(from: StopPost, degrees: number) {
	return { latitude: from.latitude + degrees, longitude: from.longitude };
}
function eastOf(from: StopPost, degrees: number) {
	return { latitude: from.latitude, longitude: from.longitude + degrees };
}

// The reference distances below were computed from the coordinates of the fixture by two other
// formulas than the one under test, the law of cosines and a flat projection around the mean
// latitude, which agree to the millimetre.

describe('distanceMetres', () => {
	it('gives the distance between two real posts of stops.json', () => {
		// Two posts of Turzyn Dworzec, 10111 and 10112.
		expect(distanceMetres(post('10111'), post('10112'))).toBeCloseTo(163.5, 1);
		// Two posts of Brama Portowa, 10812 and 10813.
		expect(distanceMetres(post('10812'), post('10813'))).toBeCloseTo(8.9, 1);
		// Turzyn Dworzec (10111) to Będargowo (93221).
		expect(distanceMetres(post('10111'), post('93221'))).toBeCloseTo(7051.5, 0);
	});

	it('is the same both ways, and nothing between a post and itself', () => {
		expect(distanceMetres(post('10112'), post('10111'))).toBeCloseTo(163.5, 1);
		expect(distanceMetres(post('10111'), post('10111'))).toBe(0);
	});

	it('counts 111.2 km for a degree of latitude at Szczecin, and less for one of longitude', () => {
		// A degree of latitude is about 111.2 km everywhere; a degree of longitude is that times
		// the cosine of the latitude, about 0.6 at Szczecin.
		expect(distanceMetres(post('10111'), northOf(post('10111'), 0.01))).toBeCloseTo(1112, 0);
		expect(distanceMetres(post('10111'), eastOf(post('10111'), 0.01))).toBeCloseTo(662.5, 0);
	});
});

describe('nearestStops', () => {
	/** The numbers of the nearest posts, in the order the function gives them. */
	const nearest = (at: StopPost, n: number) =>
		nearestStops(at, posts, n).map((stop) => stop.number);

	it('gives the nearest posts first, from where a post of Brama Portowa stands', () => {
		expect(nearest(post('10812'), 5)).toEqual(['10812', '10813', '10821', '10822', '10843']);
	});

	it('orders every post by its distance', () => {
		expect(nearest(post('10812'), posts.length)).toEqual([
			'10812',
			'10813',
			'10821',
			'10822',
			'10843',
			'10842',
			'10823',
			'10832',
			'10831',
			'10833',
			'11532',
			'11535',
			'11529',
			'11534',
			'11528',
			'11541',
			'22512',
			'11527',
			'11542',
			'11525',
			'22524',
			'22525',
			'11524',
			'11526',
			'22523',
			'11511',
			'11512',
			'10112',
			'10111',
			'60003',
			'35911',
			'35912',
			'60531',
			'60551',
			'60541',
			'60521',
			'60522',
			'60523',
			'60524',
			'60525',
			'60526',
			'60542',
			'69611',
			'93221',
			'73311',
			'73312'
		]);
	});

	it('gives at most the number asked for', () => {
		expect(nearest(post('10812'), 1)).toEqual(['10812']);
		expect(nearest(post('10812'), 3)).toHaveLength(3);
		// More than there are: every one, once.
		expect(nearest(post('10812'), posts.length + 10)).toHaveLength(posts.length);
		expect(nearest(post('10812'), 0)).toEqual([]);
	});

	it('gives the stops themselves, unchanged, as the API lists them', () => {
		const found = nearestStops(post('10812'), posts, 2);

		expect(found[0]).toBe(post('10812'));
		expect(found[1]).toBe(post('10813'));
		expect(found[0]).toEqual(posts[2]);
	});

	it('keeps the order of the stops for two at the same distance', () => {
		// As far east as west: the same distance, to the last digit (a quarter of a degree each).
		const at = { latitude: 53.43, longitude: 0.5 };
		const near = { latitude: 53.43, longitude: 0.75 };
		const otherNear = { latitude: 53.43, longitude: 0.25 };
		const far = { latitude: 54, longitude: 0.5 };

		expect(nearestStops(at, [far, otherNear, near], 3)).toEqual([otherNear, near, far]);
		expect(nearestStops(at, [far, near, otherNear], 3)).toEqual([near, otherNear, far]);
	});
});

describe('formatDistance', () => {
	it('shows metres below one kilometre, in the page language', () => {
		expect(formatDistance(850, 'en')).toBe('850 m');
		expect(formatDistance(850, 'pl')).toBe('850 m');
		expect(formatDistance(850, 'uk')).toBe('850 м');
	});

	it('shows kilometres from one kilometre on, with the decimal sign of the page language', () => {
		expect(formatDistance(1234, 'en')).toBe('1.2 km');
		expect(formatDistance(1234, 'pl')).toBe('1,2 km');
		expect(formatDistance(1234, 'uk')).toBe('1,2 км');
	});

	it('rounds: whole metres, and one decimal of a kilometre only when it matters', () => {
		expect(formatDistance(0, 'en')).toBe('0 m');
		expect(formatDistance(999, 'en')).toBe('999 m');
		expect(formatDistance(12_340, 'en')).toBe('12.3 km');
		// A kilometre exactly.
		expect(formatDistance(1000, 'en')).toBe('1 km');
		// Rounds up to a thousand metres: that is a kilometre, not "1000 m".
		expect(formatDistance(999.6, 'en')).toBe('1 km');
	});
});
