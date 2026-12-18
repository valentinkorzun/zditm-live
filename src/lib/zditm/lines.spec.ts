import lines from '../../../tests/fixtures/zditm/lines.json';
import { describe, expect, it } from 'vitest';
import { groupLines, lineKind, type LineKind } from './lines';
import type { Line } from './types';

const fixture = lines.data as Line[];

/** The numbers of `lines`, in the order they are given. */
const numbers = (lines: readonly Line[]) => lines.map((line) => line.number);

/** The lines of the fixtures sorted by their sort order, as the API sorts them. */
const bySortOrder = [...fixture].sort((a, b) => a.sort_order - b.sort_order);

/** The numbers of the trams in the order of the sort order: 10 comes after 9. */
const TRAMS = ['1', '2', '3', '5', '6', '7', '8', '9', '10', '11', '12'];

describe('grouping the lines', () => {
	it('puts every line in exactly one of trams, day buses and night buses', () => {
		const groups = groupLines(fixture);
		const grouped = [...groups.trams, ...groups.dayBuses, ...groups.nightBuses];

		expect(grouped).toHaveLength(fixture.length);
		expect(new Set(grouped.map((line) => line.id)).size).toBe(fixture.length);
	});

	it('lists the trams, day buses and night buses of the fixtures', () => {
		const groups = groupLines(fixture);

		expect(groups.trams).toHaveLength(11);
		expect(groups.trams.every((line) => line.vehicle_type === 'TRAM')).toBe(true);
		expect(groups.dayBuses).toHaveLength(67);
		expect(groups.nightBuses).toHaveLength(16);
		// The night buses are the 521 to 534, 535 and 536: no day bus is among them.
		expect(numbers(groups.nightBuses).every((number) => /^5[23]\d$/.test(number))).toBe(true);
	});

	it('sorts each group by the sort order of the API', () => {
		const groups = groupLines(fixture);

		expect(numbers(groups.trams)).toEqual([
			...bySortOrder.filter((line) => line.vehicle_type === 'TRAM').map((line) => line.number)
		]);
		expect(numbers(groups.trams)).toEqual(TRAMS);
		expect(numbers(groups.dayBuses)).toEqual(
			bySortOrder
				.filter((line) => line.type === 'DAY' && line.vehicle_type === 'BUS')
				.map((line) => line.number)
		);
		expect(numbers(groups.nightBuses)).toEqual(
			bySortOrder.filter((line) => line.type === 'NIGHT').map((line) => line.number)
		);
	});

	it('sorts by the sort order, not as the API lists the lines nor by their id', () => {
		const groups = groupLines(fixture);
		const listed = numbers(fixture);

		// The API lists tram 10 last and 536 before 535; the ids of 536 (88) and 535 (93) run
		// the same way.
		expect(listed.indexOf('12')).toBeLessThan(listed.indexOf('10'));
		expect(listed.indexOf('536')).toBeLessThan(listed.indexOf('535'));
		expect(numbers(groups.trams)).toEqual(TRAMS);
		expect(numbers(groups.nightBuses).slice(-2)).toEqual(['535', '536']);

		// The API lists A before 72, as its id (55 before 94) does. The sort order says 72 first:
		// 36 before 85.
		expect(listed.indexOf('A')).toBeLessThan(listed.indexOf('72'));
		const dayBuses = numbers(groups.dayBuses);
		expect(dayBuses.indexOf('72')).toBeLessThan(dayBuses.indexOf('A'));
		// By the sort order the letters come last, after the suburb express lines 904 and 908.
		expect(dayBuses.slice(-5)).toEqual(['904', '908', 'A', 'B', 'C']);
	});

	it('sorts by the sort order whatever order the lines come in', () => {
		const groups = groupLines([...fixture].reverse());

		expect(numbers(groups.trams)).toEqual(TRAMS);
		expect(numbers(groups.dayBuses)).toEqual(numbers(groupLines(fixture).dayBuses));
		expect(numbers(groups.nightBuses)).toEqual(numbers(groupLines(fixture).nightBuses));
	});

	it('puts a tram that runs at night with the trams and a fast day bus with the day buses', () => {
		const line = (number: string): Line => {
			const found = fixture.find((candidate) => candidate.number === number);
			if (!found) throw new Error(`No line ${number} in the fixtures`);
			return found;
		};

		const nightTram: Line = { ...line('1'), type: 'NIGHT' };
		const fastBus: Line = line('A');

		expect(fastBus.subtype).toBe('FAST');
		const groups = groupLines([nightTram, fastBus]);

		expect(numbers(groups.trams)).toEqual(['1']);
		expect(numbers(groups.dayBuses)).toEqual(['A']);
		expect(groups.nightBuses).toEqual([]);
	});

	it('changes neither the lines nor their order', () => {
		const copy = [...fixture];

		groupLines(copy);

		expect(copy).toEqual(fixture);
	});
});

describe('the kind of a line', () => {
	const KINDS: readonly LineKind[] = ['tram', 'bus', 'nightBus', 'fastBus'];

	/** The line of the fixtures with the number `number`. */
	function line(number: string): Line {
		const found = fixture.find((candidate) => candidate.number === number);
		if (!found) throw new Error(`No line ${number} in the fixtures`);
		return found;
	}

	it('gives every line in lines.json one of the four kinds', () => {
		const kinds = fixture.map((line) => lineKind(line));

		expect(kinds.length).toBe(fixture.length);
		for (const [index, kind] of kinds.entries()) {
			expect(KINDS, `line ${fixture[index].number}`).toContain(kind);
		}
		// Nothing falls through to an undefined kind.
		expect(kinds.filter((kind) => kind === undefined)).toEqual([]);
	});

	it('takes line 1, and every tram, for a tram', () => {
		expect(lineKind(line('1'))).toBe('tram');
		expect(numbers(bySortOrder.filter((line) => lineKind(line) === 'tram'))).toEqual(TRAMS);
	});

	it('takes line A, B and C, the fast buses, for fast buses', () => {
		expect(line('A').subtype).toBe('FAST');

		expect(lineKind(line('A'))).toBe('fastBus');
		expect(['B', 'C'].map((number) => lineKind(line(number)))).toEqual(['fastBus', 'fastBus']);
	});

	it('takes a night bus for a night bus and a day bus for a bus', () => {
		expect(lineKind(line('521'))).toBe('nightBus');
		expect(lineKind(line('51'))).toBe('bus');
		expect(fixture.filter((line) => lineKind(line) === 'nightBus')).toHaveLength(16);
		expect(fixture.filter((line) => lineKind(line) === 'bus')).toHaveLength(64);
	});

	it('agrees with the groups of the lines page', () => {
		const groups = groupLines(fixture);

		// A tram is a tram and a night bus is a night bus; the buses and the fast buses are the
		// day buses between them. The groups are in the sort order of the API.
		const ofLines = (lines: readonly Line[]) => lines.map((line) => line.number);
		expect(ofLines(bySortOrder.filter((line) => lineKind(line) === 'tram'))).toEqual(
			ofLines(groups.trams)
		);
		expect(ofLines(bySortOrder.filter((line) => lineKind(line) === 'nightBus'))).toEqual(
			ofLines(groups.nightBuses)
		);
		expect(
			ofLines(bySortOrder.filter((line) => ['bus', 'fastBus'].includes(lineKind(line))))
		).toEqual(ofLines(groups.dayBuses));
	});

	it('keeps a tram that runs at night a tram, and a fast bus that runs at night a night bus', () => {
		const nightTram: Line = { ...line('1'), type: 'NIGHT' };
		const nightFastBus: Line = { ...line('A'), type: 'NIGHT' };

		expect(lineKind(nightTram)).toBe('tram');
		expect(lineKind(nightFastBus)).toBe('nightBus');
	});
});
