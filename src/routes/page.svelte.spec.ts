import stops from '../../tests/fixtures/zditm/stops.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import HomePage from './+page.svelte';

const fetchMock = vi.fn<typeof fetch>();

/** Stands in for the API: every request is answered from `fetchMock`, none reaches the network. */
beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('home page', () => {
	it('shows the app name as the main heading', async () => {
		await render(HomePage);

		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('zditm-live');
	});

	it('shows the tagline from the locale messages', async () => {
		await render(HomePage);

		await expect.element(page.getByText(m.app_tagline())).toBeInTheDocument();
	});

	it('has a field to search stops by, with a visible label', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(HomePage);

		await expect.element(page.getByText(m.stop_search_label(), { exact: true })).toBeVisible();
		await expect
			.element(page.getByRole('searchbox', { name: m.stop_search_label() }))
			.toBeEnabled();
	});

	it('lists Brama Portowa as a link to the stop page when "brama" is typed', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(HomePage);

		await page.getByRole('searchbox', { name: m.stop_search_label() }).fill('brama');

		const results = page.getByRole('list', { name: m.stop_search_results_label() });
		await expect.element(results.getByRole('link')).toHaveTextContent('Brama Portowa');
		await expect
			.element(results.getByRole('link'))
			.toHaveAttribute('href', '/stop?name=Brama%20Portowa');
		expect(results.getByRole('link').all()).toHaveLength(1);
	});

	it('links to the page that lists every line', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(HomePage);

		await expect
			.element(page.getByRole('link', { name: m.lines_link() }))
			.toHaveAttribute('href', '/lines');
	});

	it('says the stops could not be loaded when loading them fails', async () => {
		fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
		await render(HomePage);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_search_failed());
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});
});
