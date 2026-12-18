import vehicles from '../../../tests/fixtures/zditm/vehicles.json';
import { describe, expect, it } from 'vitest';
import type { Vehicle } from './types';
import { VEHICLES_REFRESH_MS, vehicleFeatures, vehiclesOfLine } from './vehicles';

/** Every vehicle the fixtures put on the road. */
const onTheRoad: Vehicle[] = vehicles.data;

/** What the app says for a delay, as the UI messages give it. */
const delayText = (minutes: number) => `${minutes} min`;

describe('the vehicles of a line', () => {
	it('are the ones whose line has the id of the line', () => {
		// Line 8 has two vehicles on the road in the fixtures.
		expect(vehiclesOfLine(onTheRoad, 8).map((vehicle) => vehicle.vehicle.number)).toEqual([
			'813',
			'821'
		]);
	});

	it('are told by the id of the line, not by its number', () => {
		// Line 73 is line 532, and line 35 has the number 73: the vehicles kept for 73 run on 532.
		expect(vehiclesOfLine(onTheRoad, 73).map((vehicle) => vehicle.line.number)).toEqual([
			'532',
			'532'
		]);
		expect(vehiclesOfLine(onTheRoad, 35)).toEqual([]);
	});

	it('are none when no vehicle of the line is on the road', () => {
		expect(vehiclesOfLine(onTheRoad, 1)).toEqual([]);
		expect(onTheRoad.length).toBeGreaterThan(0);
	});
});

describe('the vehicles as points on a map', () => {
	it('puts each vehicle where it is, with the text of its delay in minutes', () => {
		const points = vehicleFeatures(vehiclesOfLine(onTheRoad, 73), delayText);

		expect(points.type).toBe('FeatureCollection');
		expect(
			points.features.map((feature) => [feature.properties.delay, feature.geometry.coordinates])
		).toEqual([
			// 10907, 57 seconds late, so 0 minutes; 10891, 327 seconds late, so 5 minutes.
			['0 min', [14.55387020111084, 53.42966842651367]],
			['5 min', [14.56995964050293, 53.41508865356445]]
		]);
	});

	it('is an empty collection when no vehicle is on the road, so the map draws none', () => {
		expect(vehicleFeatures([], delayText)).toEqual({ type: 'FeatureCollection', features: [] });
	});
});

describe('how often the vehicles are loaded', () => {
	it('is every 10 seconds', () => {
		expect(VEHICLES_REFRESH_MS).toBe(10_000);
	});
});
