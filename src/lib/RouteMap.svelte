<script lang="ts">
	import { onMount } from 'svelte';
	import { Map, setWorkerUrl } from 'maplibre-gl';
	import type { GeoJSONSource } from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// The build gives the worker script its own file; without this MapLibre looks for it beside
	// its own file, where the built app has none.
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
	import { m } from '#lib/paraglide/messages.js';
	import type { Bounds } from './zditm/trajectory';
	import type { Trajectory, Vehicle } from './zditm/types';
	import { vehicleFeatures } from './zditm/vehicles';

	/** The style of OpenFreeMap, vector tiles that need no key. */
	const STYLE = 'https://tiles.openfreemap.org/styles/liberty';

	/** How much of the map stays free around the route when the view is fitted to it, in pixels. */
	const PADDING = 24;

	/** The names the sources and their layers go by in the style. */
	const ROUTE = 'route';
	const VEHICLES = 'vehicles';
	const DELAYS = 'vehicle-delays';

	let {
		trajectory,
		bounds,
		label,
		vehicles = []
	}: {
		trajectory: Trajectory;
		bounds: Bounds | null;
		label: string;
		vehicles?: Vehicle[];
	} = $props();

	/** The vehicles as the map takes them: a point where each is, carrying the text of its delay. */
	const vehicleData = $derived(
		vehicleFeatures(vehicles, (minutes) => `${minutes} ${m.vehicle_delay_minutes_unit()}`)
	);

	/** The map, once it is built in onMount. */
	let map: Map | undefined;

	let container: HTMLDivElement;

	// In onMount: the map needs WebGL, a size and a browser, none of which the prerendered page
	// has. It is built once the page is open in the browser, and goes with the page.
	onMount(() => {
		setWorkerUrl(workerUrl);
		const built = new Map({
			container,
			style: STYLE,
			// With no point to fit, the map keeps the view of its style.
			...(bounds && { bounds, fitBoundsOptions: { padding: PADDING } })
		});
		map = built;

		// A source and a layer need the style, so they are added once the map has loaded it.
		built.on('load', () => {
			built.addSource(ROUTE, {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: trajectory.features }
			});
			built.addLayer({
				id: ROUTE,
				type: 'line',
				source: ROUTE,
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: { 'line-color': '#0b5fa5', 'line-width': 4 }
			});

			// A marker where each vehicle is, with its delay written above it. The vehicles loaded
			// so far are drawn from the start; those of a later load replace them where they are.
			built.addSource(VEHICLES, { type: 'geojson', data: vehicleData });
			built.addLayer({
				id: VEHICLES,
				type: 'circle',
				source: VEHICLES,
				paint: {
					'circle-radius': 8,
					'circle-color': '#d1425b',
					'circle-stroke-color': '#ffffff',
					'circle-stroke-width': 2
				}
			});
			built.addLayer({
				id: DELAYS,
				type: 'symbol',
				source: VEHICLES,
				// Written come what may: two vehicles of a line can be close, and both delays count.
				layout: {
					'text-field': ['get', 'delay'],
					// A font the style's server has: with none named, the map asks for a stack the
					// OpenFreeMap style does not serve, and writes no delay.
					'text-font': ['Noto Sans Regular'],
					'text-offset': [0, -1.1],
					'text-allow-overlap': true
				}
			});
		});

		return () => built.remove();
	});

	// The vehicles of each load take the place of those shown before, in the source the map has.
	// Before the map has its style there is no source yet: the load handler draws what is loaded.
	$effect(() => {
		const data = vehicleData;
		void map?.getSource<GeoJSONSource>(VEHICLES)?.setData(data);
	});
</script>

<div bind:this={container} class="map" role="region" aria-label={label}></div>

<style>
	.map {
		height: 60vh;
		min-height: 20rem;
	}
</style>
