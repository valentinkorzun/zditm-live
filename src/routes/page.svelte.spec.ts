import stops from '../../tests/fixtures/zditm/stops.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import HomePage from './+page.svelte';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	fetchMock.mockReset();
	// No test reaches the API: the browser's fetch answers from the fixture, until a test says otherwise.
	vi.stubGlobal('fetch', fetchMock);
	fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
});

afterEach(() => {
	vi.unstubAllGlobals();
	// Paraglide keeps the resolved locale in localStorage; leave nothing behind for the next test.
	localStorage.clear();
});

/** The links of the results list: where each goes and what it says. */
const results = async () => {
	const links = page.getByRole('list', { name: m.stop_search_results_label() }).getByRole('link');
	await expect.element(links.first()).toBeInTheDocument();
	return links.all().map((link) => ({
		href: link.element().getAttribute('href'),
		text: link.element().textContent
	}));
};

describe('home page', () => {
	it('shows the app name as the main heading', async () => {
		await render(HomePage);

		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('zditm-live');
	});

	it('shows the tagline from the locale messages', async () => {
		await render(HomePage);

		await expect.element(page.getByText(m.app_tagline())).toBeInTheDocument();
	});
});

describe('stop search on the home page', () => {
	it('has a field with a visible label', async () => {
		await render(HomePage);

		await expect.element(page.getByText(m.stop_search_label())).toBeVisible();
		await expect
			.element(page.getByRole('searchbox', { name: m.stop_search_label() }))
			.toBeVisible();
	});

	it('typing "brama" lists Brama Portowa with a link to its stop page', async () => {
		await render(HomePage);

		await page.getByRole('searchbox', { name: m.stop_search_label() }).fill('brama');

		expect(await results()).toEqual([
			{ text: 'Brama Portowa', href: '/stop?name=Brama%20Portowa' }
		]);
	});

	it('encodes the stop name in the link, spaces and Polish letters included', async () => {
		await render(HomePage);

		await page.getByRole('searchbox', { name: m.stop_search_label() }).fill('dworzec glowny');

		expect(await results()).toEqual([
			{
				text: 'SKM Dworzec Główny (Kolumba)',
				href: '/stop?name=SKM%20Dworzec%20G%C5%82%C3%B3wny%20(Kolumba)'
			}
		]);
	});

	it('shows a message when the stops could not be loaded', async () => {
		fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
		await render(HomePage);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_search_failed());
		await expect
			.element(page.getByRole('searchbox', { name: m.stop_search_label() }))
			.toBeDisabled();
	});
});
