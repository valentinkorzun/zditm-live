import type { Trajectory } from './types';

/** A box around a route on a map: its south-west and north-east corners, each `[longitude, latitude]`. */
export type Bounds = [[number, number], [number, number]];

/**
 * The smallest box around every point of every way of `trajectory`, which a map takes to fit the
 * view to the route. The ways of a line are listed in no geographical order, and each way goes
 * only one way, so every point counts. Null when the trajectory has no point: there is nothing to
 * fit then.
 */
export function trajectoryBounds(trajectory: Trajectory): Bounds | null {
	let west = Infinity;
	let south = Infinity;
	let east = -Infinity;
	let north = -Infinity;

	for (const { geometry } of trajectory.features) {
		for (const [longitude, latitude] of geometry.coordinates) {
			west = Math.min(west, longitude);
			south = Math.min(south, latitude);
			east = Math.max(east, longitude);
			north = Math.max(north, latitude);
		}
	}

	// No point was seen: no longitude was ever smaller than Infinity.
	if (west === Infinity) return null;

	return [
		[west, south],
		[east, north]
	];
}
