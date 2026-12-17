<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import RouteMap from '../../lib/RouteMap.svelte';
	import { get } from '../../lib/zditm/client';
	import { trajectoryBounds, type Bounds } from '../../lib/zditm/trajectory';
	import type { Trajectory } from '../../lib/zditm/types';

	/** A line's route, ready to be shown: its number, its trajectory and the box around it. */
	type Route = { number: string; trajectory: Trajectory; bounds: Bounds | null };

	/**
	 * Where the page stands. The page is prerendered, on a URL that names no line, so it starts
	 * as loading and reads the URL in the browser.
	 */
	let status = $state<'loading' | 'unknown' | 'failed' | 'ready'>('loading');
	let route = $state<Route | null>(null);

	onMount(async () => {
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
			route = { number: line.number, trajectory, bounds: trajectoryBounds(trajectory) };
			status = 'ready';
		} catch {
			status = 'failed';
		}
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
	/>
{/if}
