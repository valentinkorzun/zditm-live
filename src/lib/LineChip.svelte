<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { lineKind, type LineKind } from './zditm/lines';
	import type { Line } from './zditm/types';

	type Props = {
		/** The line to show: one of `GET /lines`, or the line of a departure. */
		line: Pick<Line, 'number' | 'type' | 'subtype' | 'vehicle_type'>;
	};

	let { line }: Props = $props();

	const kind: LineKind = $derived(lineKind(line));

	/** What a screen reader calls the line before its number: the colour says it, and a colour is not read. */
	const KIND_NAMES: Record<LineKind, () => string> = {
		tram: m.line_chip_tram,
		bus: m.line_chip_bus,
		nightBus: m.line_chip_night_bus,
		fastBus: m.line_chip_fast_bus
	};
</script>

<!-- The word of the kind is read and not shown; the number follows it, once. -->
<span class="line-chip" data-kind={kind}>
	<span class="kind">{KIND_NAMES[kind]()}</span>
	{line.number}
</span>

<style>
	.line-chip {
		display: inline-block;
		min-width: 2.5em;
		padding-inline: 0.5em;
		border-radius: 999px;
		/* An edge in the colour of the number, which is all that shows the black chip on the page. */
		box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 35%, transparent);
		background-color: var(--chip);
		color: var(--color-text);
		font-weight: 700;
		text-align: center;
		white-space: nowrap;
	}

	/* A light chip takes the dark of the page for its number. */
	.line-chip[data-kind='tram'],
	.line-chip[data-kind='bus'] {
		color: var(--color-background);
	}

	.line-chip[data-kind='tram'] {
		--chip: var(--color-line-tram);
	}

	.line-chip[data-kind='bus'] {
		--chip: var(--color-line-bus);
	}

	.line-chip[data-kind='nightBus'] {
		--chip: var(--color-line-night);
	}

	.line-chip[data-kind='fastBus'] {
		--chip: var(--color-line-fast);
	}

	/* Read by a screen reader, on one pixel that no eye makes out. */
	.kind {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
