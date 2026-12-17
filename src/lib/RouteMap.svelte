<script lang="ts">
	import { onMount } from 'svelte';
	import { Map, setWorkerUrl } from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	// The build gives the worker script its own file; without this MapLibre looks for it beside
	// its own file, where the built app has none.
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
	import type { Bounds } from './zditm/trajectory';
	import type { Trajectory } from './zditm/types';

	/** The style of OpenFreeMap, vector tiles that need no key. */
	const STYLE = 'https://tiles.openfreemap.org/styles/liberty';

	/** How much of the map stays free around the route when the view is fitted to it, in pixels. */
	const PADDING = 24;

	/** The name the source and its layer go by in the style. */
	const ROUTE = 'route';

	let {
		trajectory,
		bounds,
		label
	}: { trajectory: Trajectory; bounds: Bounds | null; label: string } = $props();

	let container: HTMLDivElement;

	// In onMount: the map needs WebGL, a size and a browser, none of which the prerendered page
	// has. It is built once the page is open in the browser, and goes with the page.
	onMount(() => {
		setWorkerUrl(workerUrl);
		const map = new Map({
			container,
			style: STYLE,
			// With no point to fit, the map keeps the view of its style.
			...(bounds && { bounds, fitBoundsOptions: { padding: PADDING } })
		});

		// A source and a layer need the style, so they are added once the map has loaded it.
		map.on('load', () => {
			map.addSource(ROUTE, {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: trajectory.features }
			});
			map.addLayer({
				id: ROUTE,
				type: 'line',
				source: ROUTE,
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: { 'line-color': '#0b5fa5', 'line-width': 4 }
			});
		});

		return () => map.remove();
	});
</script>

<div bind:this={container} class="map" role="region" aria-label={label}></div>

<style>
	.map {
		height: 60vh;
		min-height: 20rem;
	}
</style>
