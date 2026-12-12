import stops from '../../tests/fixtures/zditm/stops.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import StopSearch from './StopSearch.svelte';

const fetchMock = vi.fn<typeof fetch>();

/** Stands in for the API: every request is answered from `fetchMock`, none reaches the network. */
beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/** The search field, found by the label a screen reader gives it. */
const field = () => page.getByRole('searchbox', { name: m.stop_search_label() });

/** The list of the stops that match. */
const results = () => page.getByRole('list', { name: m.stop_search_results_label() });

/** The links of the results list, as `[text, href]`. */
const links = () =>
	results()
		.getByRole('link')
		.all()
		.map((link) => [link.element().textContent, link.element().getAttribute('href')]);

describe('stop search', () => {
	it('has a visible label', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(StopSearch);

		await expect.element(page.getByText(m.stop_search_label(), { exact: true })).toBeVisible();
		await expect.element(field()).toBeInTheDocument();
	});

	it('says the stops load until the answer comes', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockReturnValue(new Promise<Response>((done) => (answer = done)));
		await render(StopSearch);

		await expect.element(page.getByRole('status')).toHaveTextContent(m.stop_search_loading());

		answer(new Response(JSON.stringify(stops)));

		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});

	it('asks for the stops once, and not again for what is typed', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(StopSearch);

		await field().fill('brama');
		await field().fill('bałtycka');
		await expect.element(results().getByRole('link')).toHaveTextContent('Bałtycka');

		expect(fetchMock.mock.calls.map(([input]) => new Request(input).url)).toEqual([
			'https://www.zditm.szczecin.pl/api/v2/stops'
		]);
	});

	it('lists no stop until something is typed, nor for a blank query', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(StopSearch);

		// Nothing is typed while the stops load; wait for them, or the lists are empty for that.
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		await expect.element(field()).toBeEnabled();

		expect(results().all()).toHaveLength(0);

		await field().fill('   ');
		expect(results().all()).toHaveLength(0);

		await field().fill('brama');
		await expect.element(results().getByRole('link')).toHaveTextContent('Brama Portowa');

		// The query is blank again: the list is gone.
		await field().fill('   ');
		await expect.element(results()).not.toBeInTheDocument();
	});

	it('lists the matching stops as links to the stop page, best first and with the name encoded', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(StopSearch);
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();

		await field().fill('bedarg');
		await expect.element(results()).toBeInTheDocument();
		expect(links()).toEqual([
			['Będargowo', '/stop?name=B%C4%99dargowo'],
			['Będargowo 12', '/stop?name=B%C4%99dargowo%2012']
		]);

		await field().fill('dworzec glowny');
		await expect
			.element(results().getByRole('link'))
			.toHaveTextContent('SKM Dworzec Główny (Kolumba)');
		expect(links()).toEqual([
			['SKM Dworzec Główny (Kolumba)', '/stop?name=SKM%20Dworzec%20G%C5%82%C3%B3wny%20(Kolumba)']
		]);
	});

	it('lists nothing for a stop that is not there, technical posts included', async () => {
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(StopSearch);
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();

		await field().fill('elektrownia');
		expect(results().all()).toHaveLength(0);

		await field().fill('unikatowa');
		expect(results().all()).toHaveLength(0);
	});

	it('says the stops could not be loaded, and no longer that they load', async () => {
		fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
		await render(StopSearch);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_search_failed());

		// The message replaces the one about loading: the page cannot say both.
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		expect(page.getByText(m.stop_search_loading()).all()).toHaveLength(0);

		// Nothing can come of typing: the field does not take it.
		await expect.element(field()).toBeDisabled();
	});

	it('says the stops could not be loaded when the request itself fails', async () => {
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
		await render(StopSearch);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_search_failed());
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});
});
