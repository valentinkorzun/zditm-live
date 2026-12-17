import lines from '../../tests/fixtures/zditm/lines.json';
import { page } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import { localStorageKey } from '#lib/paraglide/runtime.js';
import { lineKind, type LineKind } from './zditm/lines';
import type { Line } from './zditm/types';
import '../app.css';
import LineChip from './LineChip.svelte';

const fixture = lines.data as Line[];

/** A line of the fixtures by its number, as the API describes it. */
function fixtureLine(number: string): Line {
	const found = fixture.find((candidate) => candidate.number === number);
	if (!found) throw new Error(`No line ${number} in the fixtures`);
	return found;
}

/** What names a kind of line, the word of the chip: the message of that kind. */
const kindWord: Record<LineKind, () => string> = {
	tram: m.line_chip_tram,
	bus: m.line_chip_bus,
	nightBus: m.line_chip_night_bus,
	fastBus: m.line_chip_fast_bus
};

/** What the chip of `line` says: the word for its kind, then its number. */
const nameOfLine = (line: Line) => `${kindWord[lineKind(line)]()} ${line.number}`;

/** The colour token a chip of each kind is painted in. */
const colourOf: Record<LineKind, string> = {
	tram: '--color-line-tram',
	bus: '--color-line-bus',
	nightBus: '--color-line-night',
	fastBus: '--color-line-fast'
};

/** One real line of each kind. */
const ofEachKind: { kind: LineKind; line: Line }[] = [
	{ kind: 'tram', line: fixtureLine('1') },
	{ kind: 'bus', line: fixtureLine('61') },
	{ kind: 'nightBus', line: fixtureLine('521') },
	{ kind: 'fastBus', line: fixtureLine('A') }
];

/** The chip that shows `line`: the element whose text names the line. */
const chipOf = (line: Line) => page.getByText(nameOfLine(line), { exact: true });

/** The number a chip shows: the only text on the page that is exactly the line's number. */
const numberOf = (line: Line) => page.getByText(line.number, { exact: true });

/**
 * The colour the browser computes for an empty element whose background is the custom property
 * `token`, so a token and a colour can be compared as the browser resolves them.
 */
function paintedBy(token: string): string {
	const probe = document.createElement('div');
	probe.style.backgroundColor = token;
	document.body.append(probe);
	const colour = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return colour;
}

/** The contrast of two colours as the browser writes them, `rgb(r, g, b)`. */
function contrast(a: string, b: string): number {
	const luminance = (colour: string) => {
		const [r, g, blue] = colour.match(/\d+/g)!.map(Number);
		const channel = (value: number) => {
			const s = value / 255;
			return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
		};
		return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(blue);
	};
	const [first, second] = [luminance(a), luminance(b)];
	return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** The links the chips were rendered in, so they can be removed after each test. */
const links: HTMLAnchorElement[] = [];

/**
 * Renders the chip of `line` where the pages put it, inside a link. A link is named by what it
 * holds, so the name the browser gives the link is what a screen reader reads for the chip.
 */
async function renderInLink(line: Line) {
	const link = document.createElement('a');
	link.href = '#';
	document.body.append(link);
	links.push(link);
	await render(LineChip, { line }, { baseElement: link });
	return page.getByRole('link');
}

describe('line chip', () => {
	// Paraglide keeps the resolved locale in localStorage; leave nothing behind for the next test.
	afterEach(() => {
		localStorage.clear();
		links.splice(0).forEach((link) => link.remove());
	});

	it('renders four chips of the four kinds, each showing the number of its line', async () => {
		for (const { line } of ofEachKind) await render(LineChip, { line });

		for (const { line } of ofEachKind) {
			const number = numberOf(line);
			// The chip shows the number, and the name of the line stands next to it.
			await expect.element(number).toBeVisible();
			await expect.element(chipOf(line)).toBeInTheDocument();
			expect(number.element().closest('.line-chip')).toBe(
				chipOf(line).element().closest('.line-chip')
			);
		}
	});

	it.each(ofEachKind)(
		'names the chip of a $kind line for screen readers, in the words of the messages',
		async ({ line }) => {
			const link = await renderInLink(line);
			// Exactly the name: the number is read once, in it, and not again.
			await expect
				.element(page.getByRole('link', { name: nameOfLine(line), exact: true }))
				.toBe(link.element());
		}
	);

	it('names the line in the active locale', async () => {
		localStorage.setItem(localStorageKey, 'pl');
		const line = fixtureLine('521');
		const link = await renderInLink(line);

		expect(m.line_chip_night_bus()).toBe('Autobus nocny');
		await expect
			.element(page.getByRole('link', { name: 'Autobus nocny 521', exact: true }))
			.toBe(link.element());
		await expect.element(numberOf(line)).toBeVisible();
	});

	it.each(ofEachKind)(
		'paints the chip of a $kind line with the colour of its kind',
		async ({ kind, line }) => {
			await render(LineChip, { line });

			const chip = chipOf(line).element().closest('.line-chip')!;
			expect(getComputedStyle(chip).backgroundColor).toBe(paintedBy(`var(${colourOf[kind]})`));
		}
	);

	it.each(ofEachKind)('keeps the number of a $kind line readable on its chip', async ({ line }) => {
		await render(LineChip, { line });

		const chip = chipOf(line).element().closest('.line-chip')!;
		const painted = getComputedStyle(chip).backgroundColor;
		const ink = getComputedStyle(numberOf(line).element()).color;
		expect(contrast(painted, ink)).toBeGreaterThanOrEqual(4.5);
	});
});
