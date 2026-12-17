import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import { describe, expect, it } from 'vitest';
import type { Trajectory } from './types';
import { trajectoryBounds } from './trajectory';

describe('bounds of a trajectory', () => {
	it('is the smallest box around every point of every way of the line', () => {
		// Over all eight ways of tram 1 (1022 points): the smallest longitude and latitude, then
		// the largest, as [longitude, latitude].
		expect(trajectoryBounds(trajectoryLine1)).toEqual([
			[14.486668682882472, 53.41423115219646],
			[14.557825614196965, 53.458515755995755]
		]);
	});

	it('does not follow the order of the points: the first way ends where the last starts', () => {
		const first = trajectoryLine1.features[0].geometry.coordinates[0];
		const box = trajectoryBounds(trajectoryLine1);
		// The first point is neither corner of the box: the line runs west and south of it too.
		expect(box).not.toContainEqual(first);
	});

	it('is null when the trajectory has no point, so there is nothing to fit', () => {
		const empty: Trajectory = { ...trajectoryLine1, features: [] };

		expect(trajectoryBounds(empty)).toBeNull();
	});

	it('is the point itself, twice, when the trajectory has one point', () => {
		const one: Trajectory = {
			...trajectoryLine1,
			features: [
				{
					...trajectoryLine1.features[0],
					geometry: { type: 'LineString', coordinates: [[14.5, 53.4]] }
				}
			]
		};

		expect(trajectoryBounds(one)).toEqual([
			[14.5, 53.4],
			[14.5, 53.4]
		]);
	});
});
