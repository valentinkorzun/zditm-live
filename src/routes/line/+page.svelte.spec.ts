import lines from '../../../tests/fixtures/zditm/lines.json';
import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import { trajectoryBounds } from '#lib/zditm/trajectory.js';
import type { Trajectory } from '#lib/zditm/types.js';
import LinePage from './+page.svelte';

/**
 * A map as MapLibre would build it from the options, without WebGL: it only remembers what it
 * was asked to do. It is made here, above every import, because the mock below needs it as soon
 * as the page imports MapLibre.
 */
const { FakeMap, setWorkerUrl } = vi.hoisted(() => {
	/** The options of a map as this page hands them to MapLibre. */
	type MapOptions = { container: HTMLElement; style: unknown; bounds: unknown };

	const setWorkerUrl = vi.fn<(url: string) => void>();

	class FakeMap {
		/** Every map built so far, in order. */
		static built: FakeMap[] = [];

		readonly options: MapOptions;
		/** What the map does when an event fires, by event name. */
		readonly handlers = new Map<string, () => void>();
		/** Every source added, as `[id, source]`. */
		readonly sources: [string, { type: string; data: unknown }][] = [];
		/** Every layer added. */
		readonly layers: { id: string; type: string; source: string }[] = [];
		removed = false;
		/** Whether the worker's URL was already set when this map was built. */
		builtAfterWorkerUrl: boolean;

		constructor(options: MapOptions) {
			this.options = options;
			this.builtAfterWorkerUrl = setWorkerUrl.mock.calls.length > 0;
			FakeMap.built.push(this);
		}

		on(event: string, handler: () => void) {
			this.handlers.set(event, handler);
			return this;
		}

		addSource(id: string, source: { type: string; data: unknown }) {
			this.sources.push([id, source]);
		}

		addLayer(layer: { id: string; type: string; source: string }) {
			this.layers.push(layer);
		}

		remove() {
			this.removed = true;
		}
	}

	return { FakeMap, setWorkerUrl };
});

// The page and the map component run as they do in the app; only MapLibre is stood in for, so
// no test needs WebGL or map tiles.
vi.mock('maplibre-gl', () => ({ Map: FakeMap, setWorkerUrl }));

const API = 'https://www.zditm.szczecin.pl/api/v2';

const fetchMock = vi.fn<typeof fetch>();

/** Stands in for the API: every request is answered from `fetchMock`, none reaches the network. */
beforeEach(() => {
	fetchMock.mockReset();
	setWorkerUrl.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	FakeMap.built = [];
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/** A 200 answer with that body. */
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

/** A 500 answer. */
const failing = () => Promise.resolve(new Response(null, { status: 500 }));

/**
 * How the API answers: the lines, and the trajectory asked for, which is the recorded one of tram 1
 * whatever line it is asked for.
 */
function answerApi({ linesFail = false, trajectoryFail = false } = {}) {
	fetchMock.mockImplementation((input) => {
		const url = new Request(input).url;
		if (url === `${API}/lines`) return linesFail ? failing() : json(lines);
		if (url.startsWith(`${API}/trajectories/`)) {
			return trajectoryFail ? failing() : json(trajectoryLine1);
		}
		throw new Error(`No answer was prepared for ${url}`);
	});
}

/** The paths `fetch` was asked for so far, in order: the part after the API. */
const askedFor = () =>
	fetchMock.mock.calls.map(([input]) => new Request(input).url.slice(API.length));

/**
 * Opens the page on a URL that names that line by its id, as a link from the lines page does. No
 * id is a URL without `id`, such as the one the page is prerendered on.
 */
async function openLinePage(id: number | null) {
	const url = new URL(window.location.href);
	if (id === null) url.searchParams.delete('id');
	else url.searchParams.set('id', String(id));
	window.history.replaceState(window.history.state, '', url);
	return render(LinePage);
}

/** Waits until the route is shown, with its heading, and opens it that way. */
async function openShownRoute(id: number) {
	const screen = await openLinePage(id);
	await expect.element(page.getByRole('heading', { level: 1 })).toBeInTheDocument();
	return screen;
}

/** How the page names a line: the word for a line, then its number. */
const lineName = (number: string) => `${m.line_title()} ${number}`;

/** The heading of the page: the line it shows. */
const heading = (number: string) => page.getByRole('heading', { level: 1, name: lineName(number) });

/** The one map the page built. */
const map = () => {
	expect(FakeMap.built).toHaveLength(1);
	return FakeMap.built[0];
};

const trajectoryLine: Trajectory = trajectoryLine1;

describe('line page', () => {
	it('says the route loads until it is loaded', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockReturnValue(new Promise<Response>((done) => (answer = done)));
		await openLinePage(1);

		await expect.element(page.getByRole('status')).toHaveTextContent(m.line_loading());
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
		expect(FakeMap.built).toEqual([]);

		// From here the API answers.
		answerApi();
		answer(new Response(JSON.stringify(lines)));
		await expect.element(heading('1')).toBeInTheDocument();
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});

	it('names the line as the main heading', async () => {
		answerApi();
		await openLinePage(1);

		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent(lineName('1'));
	});

	it('asks the API for the lines and for the trajectory of that line once, and for nothing else', async () => {
		answerApi();
		await openShownRoute(1);

		expect(askedFor()).toEqual(['/lines', '/trajectories/1']);
	});

	it('asks for the trajectory by the id in the URL, which is not the number of the line', async () => {
		answerApi();
		// An id is not the number of its line: tram 10 has id 84.
		await openShownRoute(84);

		expect(askedFor()).toEqual(['/lines', '/trajectories/84']);
		await expect.element(heading('10')).toBeInTheDocument();
	});

	it('gives the map the trajectory and the bounds of its route, on the OpenFreeMap style', async () => {
		answerApi();
		await openShownRoute(1);

		const { options } = map();
		expect(options.style).toBe('https://tiles.openfreemap.org/styles/liberty');
		// The box the page computed around the trajectory, as the map takes it to fit the view.
		expect(options.bounds).toEqual(trajectoryBounds(trajectoryLine));
		// The map is built in the page, once the route is loaded.
		expect(options.container).toBeInstanceOf(HTMLElement);
		expect(options.container.isConnected).toBe(true);
		// A screen reader learns what the map shows, though it cannot read the route.
		await expect
			.element(page.getByRole('region', { name: `${m.line_map_label()} 1` }))
			.toBe(options.container);
	});

	it('tells MapLibre where its worker script is, before any map is built', async () => {
		// Left alone, MapLibre looks for the worker beside its own file, where the built app has
		// none: the map would fail on every load of the page.
		answerApi();
		await openShownRoute(1);

		expect(setWorkerUrl).toHaveBeenCalledTimes(1);
		const [url] = setWorkerUrl.mock.calls[0];
		expect(url).toMatch(/maplibre-gl-worker(-[\w-]+)?\.mjs(\?|$)/);
		// Before the map: a map built first would look where MapLibre put the worker.
		expect(map().builtAfterWorkerUrl).toBe(true);
	});

	it('draws the trajectory as one line once the map has loaded', async () => {
		answerApi();
		await openShownRoute(1);

		const { handlers, sources, layers } = map();
		// Nothing is drawn before the map has its style: a source needs the style.
		expect(sources).toEqual([]);
		expect(handlers.has('load')).toBe(true);

		handlers.get('load')!();
		expect(sources).toEqual([
			[
				'route',
				{ type: 'geojson', data: { type: 'FeatureCollection', features: trajectoryLine1.features } }
			]
		]);
		expect(layers).toHaveLength(1);
		expect(layers[0]).toMatchObject({ id: 'route', type: 'line', source: 'route' });
	});

	it('removes the map when the page is gone', async () => {
		answerApi();
		const screen = await openShownRoute(1);
		expect(map().removed).toBe(false);

		await screen.unmount();

		expect(map().removed).toBe(true);
	});

	it('says that there is no such line, with a link back home, when the id is unknown', async () => {
		answerApi();
		await openLinePage(999);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.line_unknown());
		await expect
			.element(page.getByRole('link', { name: m.back_home() }))
			.toHaveAttribute('href', '/');
		await expect.element(page.getByRole('heading', { level: 1 })).not.toBeInTheDocument();
		expect(FakeMap.built).toEqual([]);

		// The lines say there is no such line, so no trajectory is asked for.
		expect(askedFor()).toEqual(['/lines']);
	});

	it('says that there is no such line when the URL names no line', async () => {
		answerApi();
		await openLinePage(null);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.line_unknown());
		await expect.element(page.getByRole('heading', { level: 1 })).not.toBeInTheDocument();

		// With no id there is nothing to look for.
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('says that there is no such line when the id is not a number', async () => {
		answerApi();
		const url = new URL(window.location.href);
		url.searchParams.set('id', 'tram');
		window.history.replaceState(window.history.state, '', url);
		await render(LinePage);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.line_unknown());
		expect(askedFor()).toEqual(['/lines']);
	});

	it('says the route could not be loaded when loading the lines fails', async () => {
		answerApi({ linesFail: true });
		await openLinePage(1);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.line_failed());
		await expect.element(page.getByRole('heading', { level: 1 })).not.toBeInTheDocument();
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		expect(FakeMap.built).toEqual([]);
	});

	it('says the route could not be loaded when loading the trajectory fails', async () => {
		answerApi({ trajectoryFail: true });
		await openLinePage(1);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.line_failed());
		await expect.element(page.getByRole('heading', { level: 1 })).not.toBeInTheDocument();
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		expect(FakeMap.built).toEqual([]);
	});
});
