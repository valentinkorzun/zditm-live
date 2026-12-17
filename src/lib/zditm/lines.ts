import type { Line } from './types';

/** A kind of lines the lines page lists together. */
export type LineGroupKind = 'trams' | 'dayBuses' | 'nightBuses';

/** The lines of `GET /lines` in three groups. */
export type LineGroups = Record<LineGroupKind, Line[]>;

const bySortOrder = (a: Line, b: Line) => a.sort_order - b.sort_order;

/** What a line is for its chip: a tram, a day bus, a night bus or a fast bus. */
export type LineKind = 'tram' | 'bus' | 'nightBus' | 'fastBus';

/**
 * Says which kind of line `line` is, from what the API tells about it. A tram is a tram whatever
 * the time it runs at, as on the lines page. A bus that runs at night is a night bus, even a fast
 * one; a day bus is fast when its subtype is `FAST` (the lines A, B and C), and an ordinary bus
 * otherwise. `vehicle_type` is read beside the `type` and the `subtype` the API gives: those two
 * are the same for tram 1 and bus 51, so they cannot tell a tram from a bus on their own.
 */
export function lineKind(line: Pick<Line, 'type' | 'subtype' | 'vehicle_type'>): LineKind {
	if (line.vehicle_type === 'TRAM') return 'tram';
	if (line.type === 'NIGHT') return 'nightBus';
	if (line.subtype === 'FAST') return 'fastBus';
	return 'bus';
}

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
