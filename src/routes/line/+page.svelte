<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import RouteMap from '../../lib/RouteMap.svelte';
	import { get } from '../../lib/zditm/client';
	import { trajectoryBounds, type Bounds } from '../../lib/zditm/trajectory';
	import type { Trajectory, Vehicle } from '../../lib/zditm/types';
	import { VEHICLES_REFRESH_MS, vehiclesOfLine } from '../../lib/zditm/vehicles';

	/** A line's route, ready to be shown: its number, its trajectory and the box around it. */
	type Route = { number: string; trajectory: Trajectory; bounds: Bounds | null };

	/**
	 * Where the page stands. The page is prerendered, on a URL that names no line, so it starts
	 * as loading and reads the URL in the browser.
	 */
	let status = $state<'loading' | 'unknown' | 'failed' | 'ready'>('loading');
	let route = $state<Route | null>(null);
	/** The vehicles of the line on the road, as loaded last. */
	let vehicles = $state<Vehicle[]>([]);

	onMount(() => {
		let timer: ReturnType<typeof setInterval> | undefined;
		/** Whether a load is on its way: then a refresh asked for is that one. */
		let loading = false;
		let gone = false;
		/** The id of the line shown, by which the API names its vehicles. */
		let lineId = 0;

		/**
		 * Loads the vehicles on the road and shows those of the line. When the load gets no answer,
		 * what was shown stays as it was: a route with the vehicles of a moment ago is better than one
		 * with none, and the next load comes in seconds.
		 */
		async function showVehicles() {
			try {
				const onTheRoad = await get<Vehicle[]>('/vehicles');
				if (!gone) vehicles = vehiclesOfLine(onTheRoad, lineId);
			} catch {
				// What is shown stays shown.
			}
		}

		async function refreshVehicles() {
			if (loading || gone) return;
			loading = true;
			try {
				await showVehicles();
			} finally {
				loading = false;
			}
		}

		const stopRefreshing = () => {
			clearInterval(timer);
			timer = undefined;
		};
		const startRefreshing = () => {
			if (gone || timer !== undefined) return;
			timer = setInterval(() => void refreshVehicles(), VEHICLES_REFRESH_MS);
		};
		// Hidden: the timer stops, as nobody looks. Visible again: one load at once, as the vehicles
		// may have moved by now, and the timer starts again.
		const onVisibilityChange = () => {
			stopRefreshing();
			if (document.visibilityState === 'hidden') return;
			void refreshVehicles();
			startRefreshing();
		};

		void (async () => {
			// The id is read from the URL and the API is asked in the browser once the page is open,
			// not at build time. With no id there is nothing to look for.
			const id = new URL(window.location.href).searchParams.get('id');
			if (id === null) {
				status = 'unknown';
				return;
			}

			let lines: { id: number; number: string }[];
			try {
				lines = await get('/lines');
			} catch {
				status = 'failed';
				return;
			}

			// The lines say whether there is such a line: the trajectory of an id they do not know
			// is not asked for. An id is a number, and not the number of the line.
			const line = lines.find((candidate) => candidate.id === Number(id));
			if (!line) {
				status = 'unknown';
				return;
			}

			try {
				const trajectory = await get<Trajectory>(`/trajectories/${line.id}`);
				lineId = line.id;
				route = { number: line.number, trajectory, bounds: trajectoryBounds(trajectory) };
				status = 'ready';
			} catch {
				status = 'failed';
				return;
			}

			// The vehicles are loaded from then on while the page is seen, not for a page that was
			// left while its route loaded.
			if (gone) return;
			document.addEventListener('visibilitychange', onVisibilityChange);
			// The first load is made whatever the page: the vehicles are there when the user comes
			// to it.
			void refreshVehicles();
			// A page opened in a background tab waits to be seen to load again.
			if (document.visibilityState !== 'hidden') startRefreshing();
		})();

		return () => {
			gone = true;
			stopRefreshing();
			document.removeEventListener('visibilitychange', onVisibilityChange);
		};
	});
</script>

<svelte:head>
	<title>{route ? `${m.line_title()} ${route.number} – zditm-live` : 'zditm-live'}</title>
</svelte:head>

{#if status === 'loading'}
	<p role="status">{m.line_loading()}</p>
{:else if status === 'unknown'}
	<p role="alert">{m.line_unknown()}</p>
	<a href={resolve('/')}>{m.back_home()}</a>
{:else if status === 'failed'}
	<p role="alert">{m.line_failed()}</p>
	<a href={resolve('/')}>{m.back_home()}</a>
{:else if route}
	<h1>{`${m.line_title()} ${route.number}`}</h1>
	<RouteMap
		trajectory={route.trajectory}
		bounds={route.bounds}
		label={`${m.line_map_label()} ${route.number}`}
		{vehicles}
	/>
{/if}
