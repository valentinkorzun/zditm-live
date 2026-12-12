<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { readFavourites } from './favourites';
	import { m } from '#lib/paraglide/messages.js';

	/** The names of the favourite stops. The page is prerendered, so they are read in the browser. */
	let favourites: string[] = $state([]);

	// In onMount: `localStorage` holds what this browser marked, which a build knows nothing of.
	onMount(() => {
		favourites = readFavourites(localStorage);
	});
</script>

{#if favourites.length > 0}
	<nav aria-label={m.favourites_label()}>
		<ul>
			{#each favourites as name (name)}
				<li><a href="{resolve('/stop')}?name={encodeURIComponent(name)}">{name}</a></li>
			{/each}
		</ul>
	</nav>
{/if}
