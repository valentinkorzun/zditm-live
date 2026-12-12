<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { get } from '../../lib/zditm/client';
	import { departureTime } from '../../lib/zditm/departure-time';
	import { loadStopDepartures, type StopDeparture } from '../../lib/zditm/stop-board';
	import { groupStops } from '../../lib/zditm/stops';
	import type { StopPost } from '../../lib/zditm/types';

	/**
	 * Where the page stands. The page is prerendered, on a URL that names no stop, so it starts
	 * as loading and reads the URL in the browser.
	 */
	let status: 'loading' | 'unknown' | 'failed' | 'ready' = $state('loading');
	let name = $state('');
	/** One row: a departure and what the board shows for its time. */
	let rows: (StopDeparture & { time: string })[] = $state([]);
	/** How many of the stop's posts did not load. */
	let failedPosts = $state(0);

	// In onMount, so the name is read from the URL and the API is asked in the browser once the
	// page is open, not at build time.
	onMount(async () => {
		name = new URL(window.location.href).searchParams.get('name') ?? '';
		if (!name) {
			status = 'unknown';
			return;
		}

		let posts: StopPost[];
		try {
			posts = await get<StopPost[]>('/stops');
		} catch {
			status = 'failed';
			return;
		}

		const stop = groupStops(posts).find((candidate) => candidate.name === name);
		if (!stop) {
			status = 'unknown';
			return;
		}

		const board = await loadStopDepartures(stop.numbers);
		if (board.departures.length === 0 && board.failedPosts === stop.numbers.length) {
			status = 'failed';
			return;
		}

		// One clock reading for the whole board, so the rows are as the board showed them at one
		// moment.
		const now = new Date();
		rows = board.departures.map((row) => ({
			...row,
			time: departureTime(row.departure, now).text
		}));
		failedPosts = board.failedPosts;
		status = 'ready';
	});
</script>

<svelte:head>
	<title>{name ? `${name} – zditm-live` : 'zditm-live'}</title>
</svelte:head>

{#if status === 'loading'}
	<p role="status">{m.stop_departures_loading()}</p>
{:else if status === 'unknown'}
	<p role="alert">{m.stop_unknown()}</p>
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- as the links to this page on the home page: the app has no base path, so the plain path is the right link -->
	<a href="/">{m.back_home()}</a>
{:else if status === 'failed'}
	<p role="alert">{m.stop_departures_failed()}</p>
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the same link back home as above -->
	<a href="/">{m.back_home()}</a>
{:else}
	<h1>{name}</h1>
	{#if rows.length === 0}
		<p>{m.stop_departures_none()}</p>
	{:else}
		<ul aria-label={m.stop_departures_label()} class="board">
			{#each rows as row (row.post + row.departure.trip.service + row.departure.departure_time.scheduled)}
				<li>
					<span class="line">{row.departure.line.number}</span>
					<span class="direction">{row.departure.trip.headsign.short}</span>
					<span class="time">{row.time}</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if failedPosts > 0}
		<p role="status">{m.stop_departures_partial()}</p>
	{/if}
{/if}

<style>
	.board {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.board li {
		display: grid;
		grid-template-columns: 3.5rem 1fr auto;
		gap: 0.75rem;
		padding: 0.25rem 0;
	}

	.line {
		font-weight: 700;
	}

	.time {
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
</style>
