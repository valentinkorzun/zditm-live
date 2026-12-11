import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import lines from '../../../tests/fixtures/zditm/lines.json';
import stops from '../../../tests/fixtures/zditm/stops.json';
import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import vehicles from '../../../tests/fixtures/zditm/vehicles.json';
import { describe, expect, it } from 'vitest';
import type { DepartureBoard, Line, StopPost, Trajectory, Vehicle } from './types';

// Every fixture's data with its type. These five assignments are the proof that the types fit
// every fixture file: a type that names a field the real answers lack, or gives one the wrong
// type or no null, does not compile here. `npm run check` reports it, so `npm run verify` fails.
const stopPosts: StopPost[] = stops.data;
const allLines: Line[] = lines.data;
const departureBoards: DepartureBoard[] = [board10812.data, board10813.data];
const allVehicles: Vehicle[] = vehicles.data;
const trajectory: Trajectory = trajectoryLine1;

const departures = departureBoards.flatMap((board) => board.departures);

// The assignments above prove that each value fits. They cannot show that a string field takes
// only the values its type names (a JSON import types it `string`), that a coordinate is a pair
// (`number[]`), or that both shapes of a nullable field occur in the fixtures. The values do.
describe('ZDiTM types', () => {
	it.each([
		['Line.type', allLines.map((line) => line.type), ['DAY', 'NIGHT']],
		['Line.subtype', allLines.map((line) => line.subtype), ['FAST', 'NORMAL']],
		['Line.vehicle_type', allLines.map((line) => line.vehicle_type), ['BUS', 'TRAM']],
		[
			'Departure.trip.accessibility',
			departures.map((departure) => departure.trip.accessibility),
			['HIGH_FLOOR', 'LOW_FLOOR']
		],
		['Vehicle.vehicle.type', allVehicles.map((vehicle) => vehicle.vehicle.type), ['BUS', 'TRAM']],
		[
			'Vehicle.occupancy_status',
			allVehicles.map((vehicle) => vehicle.occupancy_status),
			['MANY_SEATS_AVAILABLE', 'NO_DATA_AVAILABLE']
		]
	])('%s takes in the fixtures the values its type names', (_field, values, named) => {
		expect([...new Set(values)].sort()).toEqual(named);
	});

	it('gives every coordinate of a trajectory as a [longitude, latitude] pair', () => {
		const positions = trajectory.features.flatMap((feature) => feature.geometry.coordinates);

		expect(positions.filter((position) => position.length !== 2)).toEqual([]);
	});

	it.each([
		['StopPost.railway_station_name', stopPosts.map((post) => post.railway_station_name)],
		['Departure.trip.note', departures.map((departure) => departure.trip.note)],
		['Departure.vehicle', departures.map((departure) => departure.vehicle)],
		[
			'Vehicle.vehicle.ticket_machine',
			allVehicles.map((vehicle) => vehicle.vehicle.ticket_machine)
		],
		['Vehicle.trip.gtfs_id', allVehicles.map((vehicle) => vehicle.trip.gtfs_id)],
		[
			'Vehicle.trip.current_stop_sequence',
			allVehicles.map((vehicle) => vehicle.trip.current_stop_sequence)
		],
		['Vehicle.position.bearing', allVehicles.map((vehicle) => vehicle.position.bearing)]
	])('%s is null in some answers and set in others, so both its shapes fit', (_field, values) => {
		expect(values.some((value) => value === null)).toBe(true);
		expect(values.some((value) => value !== null)).toBe(true);
	});
});
