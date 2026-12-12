import stops from '../../../tests/fixtures/zditm/stops.json';
import { describe, expect, it } from 'vitest';
import { searchStops } from './stop-search';
import { groupStops } from './stops';
import type { Stop } from './stops';

/** The nine stops of the fixture, as `groupStops` hands them out: sorted in Polish order. */
const fixtureStops: Stop[] = groupStops(stops.data);

const names = (query: string) => searchStops(fixtureStops, query).map((stop) => stop.name);

describe('searchStops', () => {
	it.each(['baltycka', 'BAŁTYCKA', 'Bałtycka', 'bałtycka', 'BaLtYcKa'])(
		'finds the same stop whatever the case and the Polish letters: %s',
		(query) => {
			expect(names(query)).toEqual(['Bałtycka']);
		}
	);

	it('finds a stop whose name has an ł, and one whose name starts with Ł', () => {
		const lodz: Stop = { ...fixtureStops[0], name: 'Łódź', numbers: ['1'] };

		expect(names('rodla')).toEqual(['Plac Rodła']);
		expect(searchStops([...fixtureStops, lodz], 'lodz').map((stop) => stop.name)).toEqual(['Łódź']);
	});

	it('hands out the stops themselves, with their posts', () => {
		expect(searchStops(fixtureStops, 'brama')[0].numbers).toHaveLength(10);
	});

	it('finds a stop the query only a word of whose name starts with', () => {
		expect(names('dworzec')).toEqual(['SKM Dworzec Główny (Kolumba)', 'Turzyn Dworzec']);
	});

	it('ranks a stop whose name or word starts with the query before one that only contains it', () => {
		// Only a word of "Górniczy" and "Główny" starts with the query; "Będargowo" only contains
		// it, and in Polish order it comes before "SKM Dworzec Główny".
		expect(names('g')).toEqual([
			'Basen Górniczy',
			'SKM Dworzec Główny (Kolumba)',
			'Będargowo',
			'Będargowo 12'
		]);
		// The same the other way round: "Dworzec" starts with the query, and in Polish order both
		// stops with the word come after the three that only contain it (Będargowo, Rodła).
		expect(names('d')).toEqual([
			'SKM Dworzec Główny (Kolumba)',
			'Turzyn Dworzec',
			'Będargowo',
			'Będargowo 12',
			'Plac Rodła'
		]);
	});

	it('keeps the Polish order among stops of the same rank', () => {
		// All four only contain the query, inside a word: Bałtycka, Górniczy, Główny, Turzyn.
		expect(names('y')).toEqual([
			'Bałtycka',
			'Basen Górniczy',
			'SKM Dworzec Główny (Kolumba)',
			'Turzyn Dworzec'
		]);
	});

	it.each(['', ' ', '\t\n'])('returns nothing for a blank query: %j', (query) => {
		expect(searchStops(fixtureStops, query)).toEqual([]);
	});

	it('returns nothing when no stop matches', () => {
		expect(names('unikatowa')).toEqual([]);
	});

	it('ignores the spaces around the query and between its words', () => {
		expect(names('  basen  ')).toEqual(['Basen Górniczy']);
		expect(names('turzyn   dworzec')).toEqual(['Turzyn Dworzec']);
	});

	it('returns at most 20 stops, the first in order', () => {
		// Bałtycka and 21 stops named after it, in the order given: "Bałtycka" first.
		const many: Stop[] = [
			...fixtureStops,
			...'ABCDEFGHIJKLMNOPQRSTUV'.split('').map((letter) => ({
				...fixtureStops[0],
				name: `Bałtycka ${letter}`,
				numbers: ['1']
			}))
		];

		expect(searchStops(many, 'bałtycka').map((stop) => stop.name)).toEqual([
			'Bałtycka',
			...'ABCDEFGHIJKLMNOPQRS'.split('').map((letter) => `Bałtycka ${letter}`)
		]);
	});
});
