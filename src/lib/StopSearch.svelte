<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { get } from './zditm/client';
	import { searchStops } from './zditm/stop-search';
	import { groupStops, type Stop } from './zditm/stops';
	import type { StopPost } from './zditm/types';

	/** Where loading the stops stands. The page is prerendered, so it starts as loading. */
	let status: 'loading' | 'ready' | 'failed' = $state('loading');
	let stops: Stop[] = $state([]);
	let query = $state('');

	const results = $derived(searchStops(stops, query));

	// In onMount, so the page asks for the stops in the browser once it is open, not at build
	// time. The stops are asked for once; every keystroke searches what was loaded.
	onMount(async () => {
		try {
			stops = groupStops(await get<StopPost[]>('/stops'));
			status = 'ready';
		} catch {
			status = 'failed';
		}
	});
</script>

<search>
	<label for="stop-search">{m.stop_search_label()}</label>
	<input id="stop-search" type="search" bind:value={query} disabled={status === 'failed'} />

	{#if status === 'loading'}
		<p role="status">{m.stop_search_loading()}</p>
	{:else if status === 'failed'}
		<p role="alert">{m.stop_search_failed()}</p>
	{/if}

	{#if results.length > 0}
		<ul aria-label={m.stop_search_results_label()}>
			{#each results as stop (stop.name)}
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() takes only the pathnames of routes that exist, and the stop page's route does not yet (#49). The app has no base path, so the plain path is the right link. -->
					<a href="/stop?name={encodeURIComponent(stop.name)}">{stop.name}</a>
				</li>
			{/each}
		</ul>
	{/if}
</search>
