import type { Vehicle } from './types';

/**
 * How often the line page loads the vehicles on the road again while it is visible.
 *
 * The API allows 100 requests a minute per IP. A load is one request, `GET /vehicles` for every
 * vehicle of every line, whatever the line the page shows: 6 a minute at one load every 10
 * seconds. The rest of the limit stays for the stop page (`./stop-board`) and the browser's HTTP
 * cache, which can send a conditional request for a board (`./client`).
 */
export const VEHICLES_REFRESH_MS = 10_000;

/**
 * The vehicles of the line with the id `lineId`, out of every vehicle on the road, in the order
 * the API lists them. The API names the line by its `id`, which is not the number shown for it
 * (`./lines`).
 */
export function vehiclesOfLine(vehicles: readonly Vehicle[], lineId: number): Vehicle[] {
	return vehicles.filter((vehicle) => vehicle.line.id === lineId);
}

/** The vehicles on a map: as many points as there are vehicles, each carrying the text of its delay. */
export type VehicleFeatures = {
	type: 'FeatureCollection';
	features: {
		type: 'Feature';
		geometry: {
			type: 'Point';
			/** `[longitude, latitude]`, as GeoJSON writes a point. */
			coordinates: [number, number];
		};
		properties: {
			/** The vehicle's id, so the map tells one vehicle from another between two loads. */
			id: number;
			/** What the map writes by the vehicle: its delay, as the UI says it. */
			delay: string;
		};
	}[];
};

/**
 * `vehicles` as GeoJSON for a map: a point where each vehicle is, carrying what `delayText` says
 * for its delay in minutes as the API gives it, in whole minutes (a vehicle 57 seconds late is 0
 * minutes late; one 95 seconds early is -1).
 */
export function vehicleFeatures(
	vehicles: readonly Vehicle[],
	delayText: (minutes: number) => string
): VehicleFeatures {
	return {
		type: 'FeatureCollection',
		features: vehicles.map((vehicle) => ({
			type: 'Feature',
			geometry: {
				type: 'Point',
				coordinates: [vehicle.position.longitude, vehicle.position.latitude]
			},
			properties: { id: vehicle.vehicle.id, delay: delayText(vehicle.delay.minutes) }
		}))
	};
}
