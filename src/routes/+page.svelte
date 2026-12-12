<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import StopSearch from '#lib/StopSearch.svelte';
</script>

<svelte:head>
	<title>zditm-live</title>
</svelte:head>

<h1>zditm-live</h1>
<p>{m.app_tagline()}</p>

<StopSearch />
