import { page } from 'vitest/browser';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { localStorageKey } from '#lib/paraglide/runtime.js';
import Layout from './+layout.svelte';

const pageContent = createRawSnippet(() => ({ render: () => '<p>page content</p>' }));
// The root layout has no load function and no route params.
const props = { children: pageContent, params: {}, data: {} };

describe('root layout', () => {
	// Paraglide keeps the resolved locale in localStorage; leave nothing behind for the next test.
	afterEach(() => {
		localStorage.clear();
	});

	it('credits ZDiTM Szczecin as the data source with a link to its developer page', async () => {
		await render(Layout, props);

		const footer = page.getByRole('contentinfo');
		const link = footer.getByRole('link', { name: 'ZDiTM Szczecin' });

		await expect
			.element(link)
			.toHaveAttribute('href', 'https://www.zditm.szczecin.pl/en/zditm/for-developers');
	});

	it('renders the page content', async () => {
		await render(Layout, props);

		await expect.element(page.getByText('page content')).toBeInTheDocument();
	});

	it('shows the language switcher with EN, PL and UK', async () => {
		await render(Layout, props);

		const switcher = page.getByRole('group', { name: 'Language' });

		await expect.element(switcher.getByRole('button', { name: 'EN' })).toBeInTheDocument();
		await expect.element(switcher.getByRole('button', { name: 'PL' })).toBeInTheDocument();
		await expect.element(switcher.getByRole('button', { name: 'UK' })).toBeInTheDocument();
	});

	it('declares the active locale in the lang attribute of <html>', async () => {
		localStorage.setItem(localStorageKey, 'pl');
		await render(Layout, props);

		expect(document.documentElement.lang).toBe('pl');
	});
});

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

describe('base styles', () => {
	// Paraglide keeps the resolved locale in localStorage; leave nothing behind for the next test.
	afterEach(() => {
		localStorage.clear();
	});

	const tokens = [
		'--color-background',
		'--color-surface',
		'--color-text',
		'--color-muted',
		'--color-accent',
		'--color-realtime',
		'--color-late'
	];

	it('defines a colour on :root for each role', async () => {
		await render(Layout, props);
		const root = getComputedStyle(document.documentElement);

		for (const token of tokens) {
			expect(root.getPropertyValue(token).trim(), token).not.toBe('');
			// An unknown property leaves the probe unpainted.
			expect(paintedBy(`var(${token})`), token).not.toBe('rgba(0, 0, 0, 0)');
		}
	});

	it('paints the body with the background token', async () => {
		await render(Layout, props);

		const painted = paintedBy('var(--color-background)');
		// Unpainted is transparent, and so is a body without a background.
		expect(painted).not.toBe('rgba(0, 0, 0, 0)');
		expect(getComputedStyle(document.body).backgroundColor).toBe(painted);
	});

	it('is dark, whatever the browser prefers', async () => {
		await render(Layout, props);

		expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark');
	});

	it('uses the system font at a 16 px base size', async () => {
		await render(Layout, props);

		expect(getComputedStyle(document.documentElement).fontSize).toBe('16px');
		expect(getComputedStyle(document.body).fontFamily).toContain('system-ui');
	});

	it('gives controls the font and the size of the text around them', async () => {
		await render(Layout, props);

		const button = page.getByRole('button', { name: 'EN' }).element();
		const control = getComputedStyle(button);
		const text = getComputedStyle(document.body);
		expect(control.fontFamily).toBe(text.fontFamily);
		expect(control.fontSize).toBe(text.fontSize);
	});

	/** Where the content lies on screen: its width and its distance to the left and right edges. */
	function contentBox(): { width: number; left: number; right: number } {
		const box = page.getByRole('main').element().getBoundingClientRect();
		return {
			width: box.width,
			left: box.left,
			right: document.documentElement.clientWidth - box.right
		};
	}

	it('keeps a gutter between the content and the edges of a phone screen', async () => {
		await page.viewport(390, 844);
		await render(Layout, props);
		await expect.element(page.getByRole('main')).toBeVisible();

		const box = contentBox();
		expect(box.left, 'left gutter').toBeGreaterThan(0);
		expect(box.right, 'right gutter').toBeGreaterThan(0);
		// A phone screen is all for the content: besides the two gutters, no margin is left.
		const screen = document.documentElement.clientWidth;
		expect(screen, 'a phone screen').toBeLessThan(500);
		expect(box.left + box.right).toBeLessThan(screen / 10);
	});

	it('centres the content in a column of a maximum width on a wide screen', async () => {
		await page.viewport(1200, 800);
		await render(Layout, props);
		await expect.element(page.getByRole('main')).toBeVisible();

		const box = contentBox();
		// A column as wide as a phone turned sideways: a line in it stays easy to read.
		expect(box.width, 'width of the column').toBeLessThan(800);
		expect(box.width).toBeGreaterThan(0);
		expect(box.left, 'same margin on both sides').toBeCloseTo(box.right, 1);
	});

	it('gives links the accent colour, which the dark background does not hide', async () => {
		await render(Layout, props);

		const link = page.getByRole('contentinfo').getByRole('link').element();
		expect(getComputedStyle(link).color).toBe(paintedBy('var(--color-accent)'));
	});
});
