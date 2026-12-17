<script lang="ts">
	import { onDestroy } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { requestPosition, type PositionResult } from './geo';

	type Props = {
		/** What the button says. A page names what it wants the position for. */
		label?: string;
		/**
		 * Gets how each tap ended: the position, or why there is none. The position is in no other
		 * place: this button keeps it for nobody.
		 */
		onresult?: (result: PositionResult) => void;
	};

	let { label = m.locate_label(), onresult }: Props = $props();

	/** How the last tap stands: nothing was tapped, the browser is asked, or it ended somehow. */
	let outcome: 'asking' | PositionResult['status'] | undefined = $state();
	/**
	 * Counts the taps. An answer to a tap before the last, or one that comes to a page that is
	 * gone, is dropped.
	 */
	let taps = 0;

	// Only from a tap: a browser asks the user for permission, so the app asks for the position
	// when the user wants it, never as a page loads.
	async function locate() {
		if (outcome === 'asking') return;
		const tap = ++taps;
		outcome = 'asking';
		const result = await requestPosition();
		if (tap !== taps) return;
		outcome = result.status;
		onresult?.(result);
	}

	// Gone: an answer on its way is not given away, and no message is shown.
	onDestroy(() => {
		taps++;
	});

	/** What the page says for how a tap ended. */
	function noticeOf(status: PositionResult['status']): string {
		switch (status) {
			case 'granted':
				return m.locate_found();
			case 'denied':
				return m.locate_denied();
			case 'unavailable':
				return m.locate_unavailable();
			case 'timeout':
				return m.locate_timeout();
		}
	}
</script>

<!-- Disabled while asked, so the browser is not asked twice. -->
<button type="button" onclick={locate} disabled={outcome === 'asking'}>{label}</button>

<!-- A status, not an alert: a refusal is an answer like any other. -->
{#if outcome}
	<p role="status">{outcome === 'asking' ? m.locate_asking() : noticeOf(outcome)}</p>
{/if}
