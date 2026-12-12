import stops from '../../tests/fixtures/zditm/stops.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import StopSearch from './StopSearch.svelte';

const API = 'https://www.zditm.szczecin.pl/api/v2';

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

/** A promise the test settles itself, for a load that is still on its way. */
function pending<T>() {
	let settle!: (value: T) => void;
	const promise = new Promise<T>((resolve) => {
		settle = resolve;
	});
	return { promise, settle };
}

const field = () => page.getByRole('searchbox', { name: m.stop_search_label() });
const resultList = () => page.getByRole('list', { name: m.stop_search_results_label() });

describe('stop search', () => {
	it('has a visible label', async () => {
		await render(StopSearch);

		await expect.element(page.getByText(m.stop_search_label())).toBeVisible();
		await expect.element(field()).toBeVisible();
	});

	it('asks the API for the stops once, not again for what is typed', async () => {
		await render(StopSearch);
		await expect.element(field()).toBeEnabled();

		await field().fill('brama');
		await field().fill('bałtycka');

		// The URL of the request the browser builds from each call, as the client's own test reads it.
		expect(fetchMock.mock.calls.map(([input, init]) => new Request(input, init).url)).toEqual([
			`${API}/stops`
		]);
	});

	it('says in the field that the stops are loading, until they are there', async () => {
		const answer = pending<Response>();
		fetchMock.mockReturnValueOnce(answer.promise);
		await render(StopSearch);

		await expect.element(field()).toHaveAttribute('placeholder', m.stop_search_loading());
		await expect.element(field()).toBeEnabled();

		answer.settle(new Response(JSON.stringify(stops)));

		await expect.element(field()).not.toHaveAttribute('placeholder', m.stop_search_loading());
	});

	it('lists no stop until something is typed, nor for a blank query', async () => {
		await render(StopSearch);
		await expect.element(field()).toBeEnabled();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		await expect.element(resultList()).not.toBeInTheDocument();

		await field().fill('   ');

		await expect.element(resultList()).not.toBeInTheDocument();
	});

	it('lists the matching stops as a list a screen reader can read, best first', async () => {
		await render(StopSearch);
		await expect.element(field()).toBeEnabled();

		await field().fill('bedarg');

		const list = resultList();
		await expect.element(list).toBeInTheDocument();
		const items = list.getByRole('listitem');
		expect(items.all().map((item) => item.element().textContent)).toEqual([
			'Będargowo',
			'Będargowo 12'
		]);
		await expect
			.element(list.getByRole('link', { name: 'Będargowo' }))
			.toHaveAttribute('href', '/stop?name=B%C4%99dargowo');
	});

	it('lists nothing for a stop that is not there, technical posts included', async () => {
		await render(StopSearch);
		await expect.element(field()).toBeEnabled();

		await field().fill('elektrownia');

		await expect.element(resultList()).not.toBeInTheDocument();
	});
});
