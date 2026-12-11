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
