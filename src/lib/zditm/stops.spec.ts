import stops from '../../../tests/fixtures/zditm/stops.json';
import { describe, expect, it } from 'vitest';
import { groupStops } from './stops';
import type { StopPost } from './types';

// The 46 posts of the fixture: ten names, among them a technical name and a near-duplicate.
const stopPosts: StopPost[] = stops.data;

/**
 * The numbers of the fixture's posts with that name, technical ones included, as the API lists
 * them.
 */
const numbersOf = (name: string) =>
	stopPosts.filter((post) => post.name === name).map((post) => post.number);

describe('groupStops', () => {
	it('makes every post with the same name one stop, with its posts in the order of the answer', () => {
		const stop = groupStops(stopPosts).find((candidate) => candidate.name === 'Brama Portowa');

		expect(stop?.numbers).toEqual(numbersOf('Brama Portowa'));
		expect(stop?.numbers).toHaveLength(10);
	});

	it('puts a stop at the mean of its posts', () => {
		const stop = groupStops(stopPosts).find((candidate) => candidate.name === 'Brama Portowa');

		// The mean of the ten posts' coordinates in the fixture, each summed and divided by ten.
		expect(stop?.position.latitude).toBeCloseTo(53.4248873, 6);
		expect(stop?.position.longitude).toBeCloseTo(14.5509107, 6);
	});

	it('leaves technical posts out', () => {
		const stopsByName = groupStops(stopPosts);

		// The only post of that name is technical, so the name is no stop at all.
		expect(stopsByName.map((stop) => stop.name)).not.toContain('(tech.) Elektrownia');
		// Plac Rodła keeps its nine other posts and loses its two technical ones, 11525 and 11526.
		expect(stopsByName.find((stop) => stop.name === 'Plac Rodła')?.numbers).toEqual([
			'11511',
			'11524',
			'11532',
			'11534',
			'11535',
			'11541',
			'11542',
			'11512',
			'11527',
			'11528',
			'11529'
		]);
	});

	it('keeps names apart that differ only by a number', () => {
		const stopsByName = groupStops(stopPosts);

		expect(stopsByName.find((stop) => stop.name === 'Będargowo')?.numbers).toEqual(['93221']);
		expect(stopsByName.find((stop) => stop.name === 'Będargowo 12')?.numbers).toEqual(['69611']);
	});

	it('sorts the stops by name in Polish order', () => {
		const names = groupStops(stopPosts).map((stop) => stop.name);

		expect(names).toEqual([
			'Arkońska Szpital',
			'Bałtycka',
			'Basen Górniczy',
			'Będargowo',
			'Będargowo 12',
			'Brama Portowa',
			'Plac Rodła',
			'SKM Dworzec Główny (Kolumba)',
			'Turzyn Dworzec'
		]);
		// The code unit order of the same names puts Bałtycka after Basen and Będargowo after
		// Brama, so the expected order above is not what a plain sort gives.
		expect(names).not.toEqual([...names].sort());
	});
});
