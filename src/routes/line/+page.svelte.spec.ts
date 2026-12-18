import lines from '../../../tests/fixtures/zditm/lines.json';
import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import vehicles from '../../../tests/fixtures/zditm/vehicles.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import { trajectoryBounds } from '#lib/zditm/trajectory.js';
import type { Trajectory } from '#lib/zditm/types.js';
import type { VehicleFeatures } from '#lib/zditm/vehicles.js';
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
		/** Every layer added, with what it lays out. */
		readonly layers: {
			id: string;
			type: string;
			source: string;
			layout?: Record<string, unknown>;
		}[] = [];
		/** Every data set on a source since it was added, as `[id, data]`, in order. */
		readonly setDataCalls: [string, unknown][] = [];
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

		addLayer(layer: {
			id: string;
			type: string;
			source: string;
			layout?: Record<string, unknown>;
		}) {
			this.layers.push(layer);
		}

		getSource(id: string) {
			return {
				setData: (data: unknown) => {
					this.setDataCalls.push([id, data]);
					return Promise.resolve();
				}
			};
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
	// The clock is in the hands of the test: the page loads the vehicles again on a timer.
	vi.useFakeTimers();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

/** A 200 answer with that body. */
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

/** A 500 answer. */
const failing = () => Promise.resolve(new Response(null, { status: 500 }));

/**
 * How the API answers: the lines, the trajectory asked for, which is the recorded one of tram 1
 * whatever line it is asked for, and the vehicles on the road, which are the recorded ones unless
 * others are given.
 */
function answerApi({
	linesFail = false,
	trajectoryFail = false,
	vehiclesFail = false,
	onTheRoad = vehicles
}: {
	linesFail?: boolean;
	trajectoryFail?: boolean;
	vehiclesFail?: boolean;
	onTheRoad?: unknown;
} = {}) {
	fetchMock.mockImplementation((input) => {
		const url = new Request(input).url;
		if (url === `${API}/lines`) return linesFail ? failing() : json(lines);
		if (url.startsWith(`${API}/trajectories/`)) {
			return trajectoryFail ? failing() : json(trajectoryLine1);
		}
		if (url === `${API}/vehicles`) return vehiclesFail ? failing() : json(onTheRoad);
		throw new Error(`No answer was prepared for ${url}`);
	});
}

/** The paths `fetch` was asked for so far, in order: the part after the API. */
const askedFor = () =>
	fetchMock.mock.calls.map(([input]) => new Request(input).url.slice(API.length));

/** How many times the vehicles on the road were asked for since the page opened. */
const vehicleRequests = () => askedFor().filter((path) => path === '/vehicles').length;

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

/**
 * Waits until the route is shown, with its heading, and the vehicles on the road are loaded for
 * the first time, and opens it that way.
 */
async function openShownRoute(id: number) {
	const screen = await openLinePage(id);
	await expect.element(page.getByRole('heading', { level: 1 })).toBeInTheDocument();
	// The first load comes as soon as the route is shown; moving the clock by nothing lets its
	// answer reach the page.
	await expect.poll(vehicleRequests).toBe(1);
	await vi.advanceTimersByTimeAsync(0);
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

/**
 * The vehicles the map was last given in the source `vehicles`: `[delay, [longitude, latitude]]`
 * for each.
 */
const vehiclesShown = () => {
	const source = map().sources.find(([id]) => id === 'vehicles');
	if (source === undefined) throw new Error('the map has no source of the vehicles');
	const { features } = source[1].data as {
		features: { properties: { delay: string }; geometry: { coordinates: number[] } }[];
	};
	return features.map((feature) => [feature.properties.delay, feature.geometry.coordinates]);
};

/** Fires the map's `load` event, as MapLibre does once it has its style. */
const mapLoaded = () => map().handlers.get('load')!();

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

	it('asks the API for the lines, the trajectory of that line and its vehicles once each, and for nothing else', async () => {
		answerApi();
		await openShownRoute(1);

		expect(askedFor()).toEqual(['/lines', '/trajectories/1', '/vehicles']);
	});

	it('asks for the trajectory by the id in the URL, which is not the number of the line', async () => {
		answerApi();
		// An id is not the number of its line: tram 10 has id 84.
		await openShownRoute(84);

		expect(askedFor()).toEqual(['/lines', '/trajectories/84', '/vehicles']);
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

		mapLoaded();
		// The route, as it was given, and beside it the source of the vehicles (its own test).
		expect(sources.filter(([id]) => id === 'route')).toEqual([
			[
				'route',
				{ type: 'geojson', data: { type: 'FeatureCollection', features: trajectoryLine1.features } }
			]
		]);
		expect(sources.map(([id]) => id)).toEqual(['route', 'vehicles']);
		// One layer draws the route, the other two the vehicles.
		expect(layers.filter((layer) => layer.source === 'route')).toMatchObject([
			{ id: 'route', type: 'line' }
		]);
		expect(layers).toHaveLength(3);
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

/** The vehicles on the road in a later answer: one of line 73's two is left, moved and 2 minutes late. */
const laterVehicles = {
	data: [
		{
			...vehicles.data[15],
			position: { ...vehicles.data[15].position, longitude: 14.5, latitude: 53.4 },
			delay: { seconds: 120, minutes: 2 }
		}
	]
};

/** What the app sees of the page: hidden, as a tab in the background, or visible. */
let visibility: DocumentVisibilityState = 'visible';

/** Shows the page to the app as `next`, as a browser does when its tab goes to the back or comes back. */
function setPageVisibility(next: 'hidden' | 'visible') {
	visibility = next;
	document.dispatchEvent(new Event('visibilitychange'));
}

/**
 * Waits until the vehicles were asked for `times` times since the page opened, and the last answer
 * reached the page. A refresh asks after a tick, and its answer comes after more, so moving the
 * clock does not wait for them.
 */
async function vehiclesLoaded(times: number) {
	await expect.poll(vehicleRequests).toBe(times);
	await vi.advanceTimersByTimeAsync(0);
}

describe('line page showing the vehicles of the line', () => {
	beforeEach(() => {
		visibility = 'visible';
		vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('shows each vehicle of the line where it is, with its delay in minutes, once the map has loaded', async () => {
		// Line 73 is line 532, with two vehicles on the road in the fixtures.
		answerApi();
		await openShownRoute(73);
		await expect.element(heading('532')).toBeInTheDocument();

		// Nothing is drawn before the map has its style.
		expect(map().sources).toEqual([]);
		mapLoaded();

		expect(vehiclesShown()).toEqual([
			['0 min', [14.55387020111084, 53.42966842651367]],
			['5 min', [14.56995964050293, 53.41508865356445]]
		]);
		// A marker per vehicle, and over it the delay that each point carries, in a font the style
		// serves (with no font named, nothing is written).
		const vehicleLayers = map().layers.filter((layer) => layer.source === 'vehicles');
		expect(vehicleLayers.map((layer) => layer.type)).toEqual(['circle', 'symbol']);
		expect(vehicleLayers[1].layout).toMatchObject({
			'text-field': ['get', 'delay'],
			'text-font': ['Noto Sans Regular']
		});
	});

	it('shows no vehicle for a line that has none on the road', async () => {
		answerApi();
		await openShownRoute(1);
		mapLoaded();

		expect(vehiclesShown()).toEqual([]);
	});

	it('loads the vehicles again every 10 seconds while the page is visible', async () => {
		answerApi();
		await openShownRoute(73);
		expect(vehicleRequests()).toBe(1);

		await vi.advanceTimersByTimeAsync(9_999);
		expect(vehicleRequests()).toBe(1);

		await vi.advanceTimersByTimeAsync(1);
		await vehiclesLoaded(2);

		await vi.advanceTimersByTimeAsync(10_000);
		await vehiclesLoaded(3);
	});

	it('moves the vehicles to where the next answer puts them, without adding a source', async () => {
		answerApi();
		await openShownRoute(73);
		mapLoaded();
		map().setDataCalls.length = 0;

		answerApi({ onTheRoad: laterVehicles });
		await vi.advanceTimersByTimeAsync(10_000);
		await vehiclesLoaded(2);

		// The vehicles left are the one of the answer, at its new position.
		expect(map().setDataCalls).toHaveLength(1);
		const [id, data] = map().setDataCalls[0];
		const { features } = data as VehicleFeatures;
		expect(id).toBe('vehicles');
		expect(features).toHaveLength(1);
		expect(features[0].geometry).toEqual({ type: 'Point', coordinates: [14.5, 53.4] });
		expect(features[0].properties).toMatchObject({ delay: '2 min' });
		// The data of the source is replaced in place: no second source is added.
		expect(map().sources).toHaveLength(2);
	});

	it('keeps the vehicles shown when a load gets no answer', async () => {
		answerApi();
		await openShownRoute(73);
		mapLoaded();
		map().setDataCalls.length = 0;

		answerApi({ vehiclesFail: true });
		await vi.advanceTimersByTimeAsync(10_000);
		await vehiclesLoaded(2);

		expect(map().setDataCalls).toEqual([]);
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
		await expect.element(heading('532')).toBeInTheDocument();

		// The next load gets the vehicles, and shows them where they are now.
		answerApi({ onTheRoad: laterVehicles });
		await vi.advanceTimersByTimeAsync(10_000);
		await vehiclesLoaded(3);
		expect(map().setDataCalls).toHaveLength(1);
	});

	it('loads none while the page is hidden', async () => {
		answerApi();
		await openShownRoute(73);
		setPageVisibility('hidden');

		await vi.advanceTimersByTimeAsync(120_000);

		expect(vehicleRequests()).toBe(1);
	});

	it('loads none while the page is hidden from the start, until it is seen', async () => {
		visibility = 'hidden';
		answerApi();
		await openShownRoute(73);
		// The first load is made whatever the page: the vehicles are there when the user comes to it.
		expect(vehicleRequests()).toBe(1);

		await vi.advanceTimersByTimeAsync(90_000);
		expect(vehicleRequests()).toBe(1);

		setPageVisibility('visible');
		await vehiclesLoaded(2);

		// Seen from then on: the timer runs again.
		await vi.advanceTimersByTimeAsync(10_000);
		await vehiclesLoaded(3);
	});

	it('loads none once the page is gone', async () => {
		answerApi();
		const screen = await openShownRoute(73);
		expect(vehicleRequests()).toBe(1);

		await screen.unmount();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(vehicleRequests()).toBe(1);
	});
});
