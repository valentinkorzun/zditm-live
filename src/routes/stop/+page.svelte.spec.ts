import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import stops from '../../../tests/fixtures/zditm/stops.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import StopPage from './+page.svelte';

const API = 'https://www.zditm.szczecin.pl/api/v2';
const BOARDS = `${API}/departure-boards/`;

const fetchMock = vi.fn<typeof fetch>();

/** Stands in for the API: every request is answered from the fixtures, none reaches the network. */
beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/** A 200 answer with that body. */
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

/** A 500 answer. */
const failing = () => Promise.resolve(new Response(null, { status: 500 }));

/** How the API answers: the stops, and the boards of the posts that are not said to fail. */
function answerApi({ stopsFail = false, failingPosts = [] as string[] } = {}) {
	fetchMock.mockImplementation((input) => {
		const url = new Request(input).url;
		if (url === `${API}/stops`) return stopsFail ? failing() : json(stops);
		const number = url.slice(BOARDS.length);
		// Brama Portowa has ten posts in the fixtures; only two of them have a recorded board.
		const recorded: Record<string, unknown> = { '10812': board10812, '10813': board10813 };
		if (failingPosts.includes(number)) return failing();
		if (number in recorded) return json(recorded[number]);
		return json({ data: { stop: { number }, departures: [], messages: [], updated_at: '' } });
	});
}

/** The paths `fetch` was asked for so far, in order: the part after the API. */
const askedFor = () =>
	fetchMock.mock.calls.map(([input]) => new Request(input).url.slice(API.length));

/**
 * Opens the page on a URL that names that stop, as a link from the home page does. No name is
 * a URL without `name`, such as the one the page is prerendered on.
 */
async function openStopPage(name: string | null) {
	const url = new URL(window.location.href);
	if (name === null) url.searchParams.delete('name');
	else url.searchParams.set('name', name);
	window.history.replaceState(window.history.state, '', url);
	await render(StopPage);
}

/** The list of the departures. */
const departures = () => page.getByRole('list', { name: m.stop_departures_label() });

/**
 * What each row says, as one line of text: the line, the direction and the time. The fixtures
 * were recorded in the past, so what the time says depends on when the test runs; the order of
 * the rows does not, and `departureTime` has its own test for the text.
 */
const rows = () =>
	departures()
		.getByRole('listitem')
		.all()
		.map((row) => row.element().textContent.replace(/\s+/g, ' ').trim());

describe('stop page', () => {
	it('says the departures load until the stops are loaded', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockReturnValue(new Promise<Response>((done) => (answer = done)));
		await openStopPage('Brama Portowa');

		await expect.element(page.getByRole('status')).toHaveTextContent(m.stop_departures_loading());

		// From here the API answers, the stops included.
		answerApi();
		answer(new Response(JSON.stringify(stops)));
		await expect.element(departures()).toBeInTheDocument();
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});

	it('names the stop as the main heading', async () => {
		answerApi();
		await openStopPage('Brama Portowa');

		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Brama Portowa');
	});

	it('lists the departures of both posts of Brama Portowa in time order, each with its line, direction and time', async () => {
		answerApi();
		await openStopPage('Brama Portowa');

		await expect.element(departures()).toBeInTheDocument();
		const texts = rows();
		// Line, direction and time: "now", the minutes left or a clock time.
		expect(texts[0]).toMatch(/^522 Osiedle Kasztanowe (now|\d+ min|\d\d:\d\d)$/);
		expect(texts.map((text) => text.replace(/ (now|\d+ min|\d\d:\d\d)$/, ''))).toEqual([
			// Post 10813 first, with real time: 22:55:44 UTC.
			'522 Osiedle Kasztanowe',
			'531 Osiedle Bukowe',
			// Post 10812 in between, by its scheduled time.
			'529 Zawadzkiego',
			'532 Osiedle Bukowe',
			'531 Osiedle Bukowe',
			'522 Dąbie Osiedle',
			'532 Osiedle Bukowe',
			'529 Zawadzkiego',
			'531 Osiedle Bukowe',
			'532 Osiedle Bukowe',
			'522 Dąbie Osiedle',
			'531 Osiedle Bukowe',
			'529 Zawadzkiego',
			'529 Jaworowa',
			'529 Jaworowa',
			'8 Gumieńce',
			'3 Pomorzany',
			'7 Osiedle Zawadzkiego',
			'8 Gumieńce',
			'1 Potulicka'
		]);
	});

	it('asks for the board of each of the stop, and of no other post', async () => {
		answerApi();
		await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();

		expect(askedFor()[0]).toBe('/stops');
		expect(askedFor().slice(1).sort()).toEqual(
			['10812', '10813', '10821', '10822', '10823', '10831', '10832', '10833', '10842', '10843']
				.map((number) => `/departure-boards/${number}`)
				.sort()
		);
	});

	it('keeps the rows of the post that loads when another post fails to load', async () => {
		answerApi({ failingPosts: ['10812'] });
		await openStopPage('Brama Portowa');

		await expect.element(departures()).toBeInTheDocument();
		const texts = rows();
		expect(texts).toHaveLength(10);
		// Only post 10813 is left: its first departure, and none of post 10812.
		expect(texts[0]).toMatch(/^522 Osiedle Kasztanowe /);
		expect(texts.join()).not.toContain('Zawadzkiego');
	});

	it('says that there is no such stop, with a link back home, when the name is unknown', async () => {
		answerApi();
		await openStopPage('Unikatowa');

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_unknown());
		const home = page.getByRole('link', { name: m.back_home() });
		await expect.element(home).toHaveAttribute('href', '/');
		await expect.element(departures()).not.toBeInTheDocument();

		// The stops say there is no such stop, so no board is asked for.
		expect(askedFor()).toEqual(['/stops']);
	});

	it('says that there is no such stop when the URL names none', async () => {
		answerApi();
		await openStopPage(null);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_unknown());
		await expect
			.element(page.getByRole('link', { name: m.back_home() }))
			.toHaveAttribute('href', '/');

		// With no name there is nothing to look for.
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('says the departures could not be loaded when loading the stops fails', async () => {
		answerApi({ stopsFail: true });
		await openStopPage('Brama Portowa');

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_departures_failed());
		await expect.element(departures()).not.toBeInTheDocument();
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});

	it('says the departures could not be loaded when every post fails to load', async () => {
		answerApi({
			failingPosts: [
				'10812',
				'10813',
				'10821',
				'10822',
				'10823',
				'10831',
				'10832',
				'10833',
				'10842',
				'10843'
			]
		});
		await openStopPage('Brama Portowa');

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.stop_departures_failed());
		await expect.element(departures()).not.toBeInTheDocument();
	});

	it('says that some departures could not be loaded when one post of the stop fails', async () => {
		answerApi({ failingPosts: ['10812'] });
		await openStopPage('Brama Portowa');

		// A note beside the rows, not the message that replaces them.
		await expect.element(page.getByRole('status')).toHaveTextContent(m.stop_departures_partial());
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
	});

	it('says that there are no departures when every board is empty', async () => {
		answerApi({ failingPosts: ['10812', '10813'] });
		await openStopPage('Brama Portowa');
		// The two recorded boards fail here, so what loads is empty.

		await expect.element(page.getByText(m.stop_departures_none())).toBeInTheDocument();
		await expect.element(departures()).not.toBeInTheDocument();
	});
});
