<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { searchStops } from '#lib/zditm/stop-search.js';
	import { loadStops, type Stop } from '#lib/zditm/stops.js';

	/** The grouped stops once they are loaded; null while they load or when they could not be. */
	let stops = $state<Stop[] | null>(null);
	let failed = $state(false);
	let query = $state('');

	// The page is prerendered, so the request goes out in the browser only, and once: the results
	// are read from the loaded stops at every keystroke, with no request of their own.
	onMount(() => {
		loadStops().then(
			(loaded) => {
				stops = loaded;
			},
			() => {
				failed = true;
			}
		);
	});

	const results = $derived(searchStops(stops ?? [], query));
</script>

<search>
	<label for="stop-search">{m.stop_search_label()}</label>
	<input
		id="stop-search"
		type="search"
		bind:value={query}
		disabled={failed}
		placeholder={stops ? undefined : m.stop_search_loading()}
		autocomplete="off"
	/>

	{#if failed}
		<!-- An alert: nothing else on the page says that searching cannot work. -->
		<p role="alert">{m.stop_search_failed()}</p>
	{/if}

	{#if results.length > 0}
		<ul aria-label={m.stop_search_results_label()}>
			{#each results as stop (stop.name)}
				<li>
					<!--
						No resolve(): it takes only a route that exists, and the stop page's is not built
						yet (#49). The app has no base path, so the link is right as it stands.
					-->
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href="/stop?name={encodeURIComponent(stop.name)}">{stop.name}</a>
				</li>
			{/each}
		</ul>
	{/if}
</search>
