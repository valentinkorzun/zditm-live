<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { lineKind } from './zditm/lines';
	import type { Line } from './zditm/types';

	/** The line whose number the chip shows. */
	let { line }: { line: Pick<Line, 'number' | 'type' | 'subtype' | 'vehicle_type'> } = $props();

	const kind = $derived(lineKind(line));

	/** What names each kind of line: the message of the active locale. */
	const wordFor = {
		tram: m.line_chip_tram,
		bus: m.line_chip_bus,
		nightBus: m.line_chip_night_bus,
		fastBus: m.line_chip_fast_bus
	};
</script>

<!-- The name of the line is what a screen reader reads; the number on the chip is for the eyes,
	 which see the kind in its colour. -->
<span class="line-chip" data-kind={kind}>
	<span class="number" aria-hidden="true">{line.number}</span>
	<span class="name">{wordFor[kind]()} {line.number}</span>
</span>

<style>
	.line-chip {
		--chip-color: var(--color-line-bus);
		--chip-ink: var(--color-background);

		display: inline-flex;
		box-sizing: border-box;
		min-width: 2.25rem;
		padding-block: 0.125rem;
		padding-inline: 0.4rem;
		border: 1px solid transparent;
		border-radius: 999px;
		background-color: var(--chip-color);
		color: var(--chip-ink);
		font-weight: 700;
		line-height: 1.25rem;
	}

	.line-chip[data-kind='tram'] {
		--chip-color: var(--color-line-tram);
	}

	.line-chip[data-kind='nightBus'] {
		--chip-color: var(--color-line-night);
	}

	.line-chip[data-kind='fastBus'] {
		--chip-color: var(--color-line-fast);
	}

	/* The blue and the green are light, so the dark background colour reads on them; the black
	 * and the red are dark, so the text colour of the app does. */
	.line-chip[data-kind='nightBus'],
	.line-chip[data-kind='fastBus'] {
		--chip-ink: var(--color-text);
	}

	/* Black is close to the background of the app: an edge shows where the chip ends. */
	.line-chip[data-kind='nightBus'] {
		border-color: var(--color-muted);
	}

	.number {
		margin-inline: auto;
	}

	/* The name is for screen readers only: it takes no room and does not scroll the page. */
	.name {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
