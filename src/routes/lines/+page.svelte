<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { get } from '../../lib/zditm/client';
	import { groupLines, type LineGroupKind, type LineGroups } from '../../lib/zditm/lines';
	import type { Line } from '../../lib/zditm/types';

	/** Where loading the lines stands. The page is prerendered, so it starts as loading. */
	let status = $state<'loading' | 'failed' | 'ready'>('loading');
	let groups = $state<LineGroups>({ trams: [], dayBuses: [], nightBuses: [] });

	/**
	 * The groups in the order the page lists them, with what names each: the id of its heading,
	 * which its part of the page is named by, and the message of its heading.
	 */
	const sections: { kind: LineGroupKind; id: string; name: () => string }[] = [
		{ kind: 'trams', id: 'lines-trams', name: m.lines_trams },
		{ kind: 'dayBuses', id: 'lines-day-buses', name: m.lines_day_buses },
		{ kind: 'nightBuses', id: 'lines-night-buses', name: m.lines_night_buses }
	];

	// In onMount, so the page asks for the lines in the browser once it is open, not at build
	// time. The lines are asked for once: they change rarely.
	onMount(async () => {
		try {
			groups = groupLines(await get<Line[]>('/lines'));
			status = 'ready';
		} catch {
			status = 'failed';
		}
	});
</script>

<svelte:head>
	<title>{m.lines_title()} – zditm-live</title>
</svelte:head>

{#if status === 'loading'}
	<p role="status">{m.lines_loading()}</p>
{:else if status === 'failed'}
	<p role="alert">{m.lines_failed()}</p>
	<a href={resolve('/')}>{m.back_home()}</a>
{:else}
	<h1>{m.lines_title()}</h1>
	{#each sections as section (section.kind)}
		{@const lines = groups[section.kind]}
		{#if lines.length > 0}
			<section aria-labelledby={section.id}>
				<h2 id={section.id}>{section.name()}</h2>
				<ul>
					{#each lines as line (line.id)}
						<li>
							<!-- A line is linked by its id, which the trajectories endpoint takes, not by its number. -->
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() takes only the pathnames of routes that exist, and the line page's route does not yet. The app has no base path, so the plain path is the right link. -->
							<a href="/line?id={line.id}">{line.number}</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/each}
{/if}

<style>
	ul {
		margin: 0 0 1rem;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(3.5rem, 1fr));
		gap: 0.25rem 0.5rem;
	}

	a {
		display: block;
		padding: 0.25rem 0.5rem;
		text-align: center;
		font-weight: 700;
	}
</style>
