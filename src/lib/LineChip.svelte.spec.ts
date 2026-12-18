import lines from '../../tests/fixtures/zditm/lines.json';
import { page } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
// The chip is painted with the tokens of the base styles, which a page brings in with its layout.
import '../app.css';
import { m } from '#lib/paraglide/messages.js';
import { localStorageKey } from '#lib/paraglide/runtime.js';
import type { LineKind } from './zditm/lines';
import type { Line } from './zditm/types';
import LineChip from './LineChip.svelte';

const fixture = lines.data as Line[];

/** The line of the fixtures with the number `number`. */
function line(number: string): Line {
	const found = fixture.find((candidate) => candidate.number === number);
	if (!found) throw new Error(`No line ${number} in the fixtures`);
	return found;
}

/** One chip on screen for each kind, with the line it shows and the token that paints it. */
const CHIPS: {
	kind: LineKind;
	line: Line;
	token: string;
	/** The word of the kind in the language of the page. */
	name: () => string;
}[] = [
	{ kind: 'tram', line: line('1'), token: '--color-line-tram', name: () => m.line_chip_tram() },
	{ kind: 'bus', line: line('51'), token: '--color-line-bus', name: () => m.line_chip_bus() },
	{
		kind: 'nightBus',
		line: line('521'),
		token: '--color-line-night',
		name: () => m.line_chip_night_bus()
	},
	{
		kind: 'fastBus',
		line: line('A'),
		token: '--color-line-fast',
		name: () => m.line_chip_fast_bus()
	}
];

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

/** The red, green and blue of a colour as the browser writes it, such as "rgb(1, 2, 3)". */
function channels(colour: string): [red: number, green: number, blue: number] {
	const parts = colour.match(/[\d.]+/g)?.map(Number);
	if (parts?.length !== 3 && parts?.length !== 4) throw new Error(`Not a colour: ${colour}`);
	return [parts[0], parts[1], parts[2]];
}

/** How far apart two colours are for the eye: 1 is none, 21 is black on white. */
function contrast(first: string, second: string): number {
	const luminance = (colour: string) =>
		channels(colour)
			.map((value) => value / 255)
			.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
			.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
	const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
	return (lighter + 0.05) / (darker + 0.05);
}

/** Opens a chip for `line` inside a link, as a page lists a line, and waits until it is there. */
async function openChip(line: Line) {
	const screen = await render(LineChip, { line });
	const chip = page.elementLocator(screen.container.querySelector('[data-kind]')!);
	await expect.element(chip).toBeInTheDocument();
	expect(chip.element().textContent?.trim().endsWith(` ${line.number}`)).toBe(true);

	// The chip sits in a link on a page. The DOM holds it in one here: the chip is the link's
	// whole content, so the link's name is the name the chip gives.
	const link = document.createElement('a');
	link.href = '/line';
	screen.container.replaceWith(link);
	link.append(screen.container);
	return { link: page.elementLocator(link), chip };
}

describe('line chip', () => {
	// Paraglide keeps the resolved locale in localStorage; leave nothing behind for the next test.
	// So do the links made here: testing-library cleans up what it mounted, not these.
	afterEach(() => {
		localStorage.clear();
		for (const link of document.querySelectorAll('a')) link.remove();
	});

	it('renders four chips of four kinds, each showing the number of its line', async () => {
		for (const { line } of CHIPS) await openChip(line);

		const chips = [...document.querySelectorAll<HTMLElement>('[data-kind]')];
		expect(chips.map((chip) => chip.dataset.kind)).toEqual(CHIPS.map(({ kind }) => kind));
		// After the span that names the kind comes the number, and nothing else.
		expect(chips.map((chip) => chip.lastChild?.textContent?.trim())).toEqual([
			'1',
			'51',
			'521',
			'A'
		]);
		expect(chips.every((chip) => chip.querySelectorAll('span').length === 1)).toBe(true);
	});

	it('paints each chip with the colour of its kind', async () => {
		for (const { line } of CHIPS) await openChip(line);

		const chips = [...document.querySelectorAll<HTMLElement>('[data-kind]')];
		const painted = chips.map((chip) => getComputedStyle(chip).backgroundColor);
		expect(painted).toEqual(CHIPS.map(({ token }) => paintedBy(`var(${token})`)));

		// The tram is blue and the day bus green, as the base styles name them.
		expect(paintedBy('var(--color-line-tram)')).toBe(paintedBy('var(--color-accent)'));
		expect(paintedBy('var(--color-line-bus)')).toBe(paintedBy('var(--color-realtime)'));
		// The night bus is black and the fast bus red.
		expect(channels(paintedBy('var(--color-line-night)'))).toEqual([0, 0, 0]);
		const [red, green, blue] = channels(paintedBy('var(--color-line-fast)'));
		expect(red).toBeGreaterThan(green + 100);
		expect(red).toBeGreaterThan(blue + 100);
	});

	it('gives the number of every chip a contrast of at least 4.5:1 on the chip', async () => {
		for (const { line } of CHIPS) await openChip(line);

		for (const chip of document.querySelectorAll<HTMLElement>('[data-kind]')) {
			const style = getComputedStyle(chip);
			const ratio = contrast(style.backgroundColor, style.color);
			expect(ratio, `line ${chip.textContent}`).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('is rounded', async () => {
		for (const { line } of CHIPS) await openChip(line);

		for (const chip of document.querySelectorAll<HTMLElement>('[data-kind]')) {
			const radius = parseFloat(getComputedStyle(chip).borderTopLeftRadius);
			expect(radius).toBeGreaterThanOrEqual(chip.offsetHeight / 2);
		}
	});

	it('has an edge, so the black chip of a night bus shows on the dark page', async () => {
		const { chip } = await openChip(line('521'));

		const box = chip.element().getBoundingClientRect();
		// The chip lies on the page's own background, not on a surface.
		expect(box.height).toBeGreaterThan(0);
		expect(getComputedStyle(chip.element()).boxShadow).not.toBe('none');
	});

	it('names each chip by its kind and its number, for a screen reader', async () => {
		for (const { line } of CHIPS) await openChip(line);

		// Every link has a name and the number of a line, so every one of them is found by its name.
		expect(page.getByRole('link').all()).toHaveLength(CHIPS.length);
		for (const { line, name } of CHIPS) {
			const link = page.getByRole('link', { name: `${name()} ${line.number}` });
			// Exactly as a screen reader says it, and nothing more.
			await expect.element(link).toHaveAccessibleName(`${name()} ${line.number}`);
		}
		// The kind is said and not shown: its word takes no more room than the one pixel that
		// keeps it readable.
		for (const chip of document.querySelectorAll('[data-kind] > span')) {
			const box = chip.getBoundingClientRect();
			expect(box.width).toBeLessThanOrEqual(1);
			expect(box.height).toBeLessThanOrEqual(1);
		}
	});

	it('names the chip in the language of the page', async () => {
		localStorage.setItem(localStorageKey, 'pl');
		expect(m.line_chip_tram()).toBe('Tramwaj');

		await openChip(line('1'));

		await expect.element(page.getByRole('link')).toHaveAccessibleName('Tramwaj 1');
	});
});
