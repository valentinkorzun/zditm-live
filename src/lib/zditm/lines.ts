import type { Line } from './types';

/** A kind of lines the lines page lists together. */
export type LineGroupKind = 'trams' | 'dayBuses' | 'nightBuses';

/** The lines of `GET /lines` in three groups. */
export type LineGroups = Record<LineGroupKind, Line[]>;

const bySortOrder = (a: Line, b: Line) => a.sort_order - b.sort_order;

/**
 * Groups `lines` into trams, day buses and night buses, each in the sort order of the API
 * (`sort_order`), which is neither the order the API lists them in nor one by id: it puts tram 10
 * between 9 and 11, though the API lists it last. A tram that runs at night stays with the
 * trams; a line that is neither a tram nor a night bus is a day bus, fast ones such as A, B and C
 * included. `lines` is not changed.
 */
export function groupLines(lines: readonly Line[]): LineGroups {
	const groups: LineGroups = { trams: [], dayBuses: [], nightBuses: [] };

	for (const line of lines) {
		if (line.vehicle_type === 'TRAM') groups.trams.push(line);
		else if (line.type === 'NIGHT') groups.nightBuses.push(line);
		else groups.dayBuses.push(line);
	}

	for (const group of Object.values(groups)) group.sort(bySortOrder);

	return groups;
}

/** What kind of vehicle a line runs, as its chip is coloured: a tram, a bus, a night bus, a fast bus. */
export type LineKind = 'tram' | 'bus' | 'nightBus' | 'fastBus';

/** What of a line tells its kind: the same of a line of `GET /lines` and of a departure. */
export type LineKindSource = Pick<Line, 'type' | 'subtype' | 'vehicle_type'>;

/**
 * Says which of the four kinds `line` is. A tram is a tram whatever time it runs at; a bus that
 * runs at night is a night bus, even a fast one; a bus of the subtype "FAST" (A, B and C) is a
 * fast bus; any other line is a bus. `type` and `subtype` alone cannot tell a tram from a day bus
 * (tram 1 is "DAY" and "NORMAL", as bus 51 is), so the vehicle type is read first.
 */
export function lineKind(line: LineKindSource): LineKind {
	if (line.vehicle_type === 'TRAM') return 'tram';
	if (line.type === 'NIGHT') return 'nightBus';
	if (line.subtype === 'FAST') return 'fastBus';
	return 'bus';
}
