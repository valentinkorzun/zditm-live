<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { get } from '../../lib/zditm/client';
	import { readFavourites, writeFavourites } from '../../lib/favourites';
	import { clockTime, departureTime } from '../../lib/zditm/departure-time';
	import { loadStopDepartures, REFRESH_MS, type StopDeparture } from '../../lib/zditm/stop-board';
	import { groupStops } from '../../lib/zditm/stops';
	import type { StopPost } from '../../lib/zditm/types';

	/**
	 * Where the page stands. The page is prerendered, on a URL that names no stop, so it starts
	 * as loading and reads the URL in the browser.
	 */
	let status = $state<'loading' | 'unknown' | 'failed' | 'ready'>('loading');
	let name = $state('');
	/** One row: a departure and what the board shows for its time. */
	let rows: (StopDeparture & { time: string })[] = $state([]);
	/** How many of the stop's posts did not load. */
	let failedPosts = $state(0);
	/** When the departures shown were loaded. */
	let updated = $state(new Date());
	/** Whether the stop is a favourite of this browser. */
	let favourite = $state(false);

	/**
	 * Marks the stop as a favourite, or unmarks it. What is stored is read as it stands, so a
	 * stop marked in another tab is not lost. A stop that another tab marked already stays as it
	 * is stored: it is not stored twice.
	 */
	function toggleFavourite() {
		const stored = readFavourites(localStorage);
		if (favourite) {
			writeFavourites(
				localStorage,
				stored.filter((other) => other !== name)
			);
		} else if (!stored.includes(name)) {
			writeFavourites(localStorage, [...stored, name]);
		}
		favourite = !favourite;
	}

	/**
	 * Loads the boards of the stop's posts and shows them, with the time they were loaded. When
	 * not one board loads, what was shown stays as it was, with its time: the page then does not
	 * say that departures of a moment ago are of now. Says whether something was shown.
	 */
	async function showBoard(numbers: readonly string[]): Promise<boolean> {
		const board = await loadStopDepartures(numbers);
		if (board.failedPosts === numbers.length) return false;

		// One clock reading for the whole board, so the rows are as the board showed them at one
		// moment, and for the time it says.
		const now = new Date();
		rows = board.departures.map((row) => ({
			...row,
			time: departureTime(row.departure, now).text
		}));
		failedPosts = board.failedPosts;
		updated = now;
		return true;
	}

	onMount(() => {
		// The name is read from the URL and the API is asked in the browser once the page is
		// open, not at build time.
		let timer: ReturnType<typeof setInterval> | undefined;
		/** Whether a load is on its way: then a refresh asked for is that one. */
		let loading = false;
		let gone = false;

		async function refresh() {
			if (loading) return;
			loading = true;
			try {
				await showBoard(numbers);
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
			timer = setInterval(() => void refresh(), REFRESH_MS);
		};
		// Hidden: the timer stops, as nobody looks. Visible again: one load at once, as the
		// departures may be old by now, and the timer starts again.
		const onVisibilityChange = () => {
			stopRefreshing();
			if (document.visibilityState === 'hidden') return;
			void refresh();
			startRefreshing();
		};

		let numbers: readonly string[] = [];
		void (async () => {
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

			numbers = stop.numbers;
			favourite = readFavourites(localStorage).includes(name);
			const shown = await showBoard(numbers);
			if (!shown) {
				status = 'failed';
				return;
			}
			status = 'ready';

			if (gone) return;
			document.addEventListener('visibilitychange', onVisibilityChange);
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
	<title>{name ? `${name} – zditm-live` : 'zditm-live'}</title>
</svelte:head>

{#if status === 'loading'}
	<p role="status">{m.stop_departures_loading()}</p>
{:else if status === 'unknown'}
	<p role="alert">{m.stop_unknown()}</p>
	<a href={resolve('/')}>{m.back_home()}</a>
{:else if status === 'failed'}
	<p role="alert">{m.stop_departures_failed()}</p>
	<a href={resolve('/')}>{m.back_home()}</a>
{:else}
	<div class="stop">
		<h1>{name}</h1>
		<!-- A toggle button: the name stays, and aria-pressed says whether the stop is a favourite. -->
		<button type="button" aria-pressed={favourite} onclick={toggleFavourite}>
			{m.stop_favourite_label()}
		</button>
	</div>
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
	<!-- Not a live region: it changes every half a minute, and nobody needs it read out. -->
	<p class="updated">
		{m.stop_departures_updated()}
		<time datetime={updated.toISOString()}>{clockTime(updated)}</time>
	</p>
{/if}

<style>
	.stop {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1rem;
	}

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

	.updated time {
		font-variant-numeric: tabular-nums;
	}
</style>
