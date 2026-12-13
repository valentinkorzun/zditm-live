import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import stops from '../../../tests/fixtures/zditm/stops.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { FAVOURITES_KEY } from '#lib/favourites.js';
import { m } from '#lib/paraglide/messages.js';
import HomePage from '../+page.svelte';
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
	return render(StopPage);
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

/** The posts of Brama Portowa, the ten the fixtures give it. */
const POSTS = [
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
];

/**
 * How many boards were asked for since the page opened: one request a post and a load. A refresh
 * asks for them a few at a time, each after an answer, so a test that moves the clock waits for a
 * count to grow with `expect.poll`: moving the clock does not wait for the answers.
 */
const boardRequests = () =>
	askedFor().filter((path) => path.startsWith('/departure-boards/')).length;

// The night of the fixtures, 23:50 in Warsaw (22:50 UTC in December), and the clock is in the
// hands of the test.
const START = new Date('2026-12-11T22:50:00Z');

/** What the page says for departures loaded at that time of the clock: "23:50:00". */
const updatedAt = (clock: string) => `${m.stop_departures_updated()} ${clock}`;

/**
 * Opens the page on Brama Portowa with a clock the test moves and a page the app sees as
 * visible, and waits until the departures are shown.
 */
async function openShownBoard() {
	vi.useFakeTimers();
	vi.setSystemTime(START);
	answerApi();
	await openStopPage('Brama Portowa');
	await expect.element(departures()).toBeInTheDocument();
}

/** What the app sees of the page: hidden, as a tab in the background, or visible. */
let visibility: DocumentVisibilityState = 'visible';

/** Shows the page to the app as `next`, as a browser does when its tab goes to the back or comes back. */
function setPageVisibility(next: 'hidden' | 'visible') {
	visibility = next;
	document.dispatchEvent(new Event('visibilitychange'));
}

describe('stop page refreshing its departures', () => {
	beforeEach(() => {
		visibility = 'visible';
		vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('says when the departures were loaded, as a clock time in Warsaw', async () => {
		await openShownBoard();

		// Warsaw is an hour ahead of UTC in December: 22:50:00 UTC is 23:50:00 there.
		const time = page.getByText(updatedAt('23:50:00'));
		await expect.element(time).toBeInTheDocument();
		// Not an announcement: it changes every 30 seconds.
		await expect.element(page.getByRole('timer')).not.toBeInTheDocument();
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});

	it('loads the boards again every 30 seconds', async () => {
		await openShownBoard();
		expect(boardRequests()).toBe(POSTS.length);

		await vi.advanceTimersByTimeAsync(29_999);
		expect(boardRequests()).toBe(POSTS.length);

		await vi.advanceTimersByTimeAsync(1);
		await expect.poll(boardRequests).toBe(2 * POSTS.length);
		await expect.element(page.getByText(updatedAt('23:50:30'))).toBeInTheDocument();

		await vi.advanceTimersByTimeAsync(30_000);
		await expect.poll(boardRequests).toBe(3 * POSTS.length);
		await expect.element(page.getByText(updatedAt('23:51:00'))).toBeInTheDocument();
	});

	it('loads none while the page is hidden', async () => {
		await openShownBoard();
		setPageVisibility('hidden');

		await vi.advanceTimersByTimeAsync(120_000);

		expect(boardRequests()).toBe(POSTS.length);
		// The departures are those of the first load still.
		await expect.element(page.getByText(updatedAt('23:50:00'))).toBeInTheDocument();
	});

	it('loads none while the page is hidden from the start, until it is seen', async () => {
		visibility = 'hidden';
		await openShownBoard();
		// The first load is made whatever the page: the board is there when the user comes to it.
		expect(boardRequests()).toBe(POSTS.length);

		await vi.advanceTimersByTimeAsync(90_000);
		expect(boardRequests()).toBe(POSTS.length);

		setPageVisibility('visible');
		await expect.element(page.getByText(updatedAt('23:51:30'))).toBeInTheDocument();
		await expect.poll(boardRequests).toBe(2 * POSTS.length);
	});

	it('loads them once as soon as the page is visible again, then every 30 seconds', async () => {
		await openShownBoard();
		setPageVisibility('hidden');
		await vi.advanceTimersByTimeAsync(90_000);
		expect(boardRequests()).toBe(POSTS.length);

		setPageVisibility('visible');
		await expect.element(page.getByText(updatedAt('23:51:30'))).toBeInTheDocument();
		await expect.poll(boardRequests).toBe(2 * POSTS.length);

		await vi.advanceTimersByTimeAsync(30_000);
		await expect.poll(boardRequests).toBe(3 * POSTS.length);
	});

	it('keeps the departures and their time when a load gets no board', async () => {
		await openShownBoard();
		const shown = rows();

		answerApi({ failingPosts: POSTS });
		await vi.advanceTimersByTimeAsync(30_000);

		// The boards were asked for, and what was loaded before is still shown as it was.
		await expect.poll(boardRequests).toBe(2 * POSTS.length);
		expect(rows()).toEqual(shown);
		await expect.element(page.getByText(updatedAt('23:50:00'))).toBeInTheDocument();
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();

		// The next load gets the boards, and is shown.
		answerApi();
		await vi.advanceTimersByTimeAsync(30_000);
		await expect.element(page.getByText(updatedAt('23:51:00'))).toBeInTheDocument();
	});

	it('loads none once the page is gone', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(START);
		answerApi();
		const screen = await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();
		expect(boardRequests()).toBe(POSTS.length);

		await screen.unmount();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(boardRequests()).toBe(POSTS.length);
	});
});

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

/** The button that marks the stop as a favourite, found by the name a screen reader gives it. */
const favouriteButton = () => page.getByRole('button', { name: m.stop_favourite_label() });

/** The links to the favourite stops on the home page, as `[text, href]`. */
const favouriteLinks = () =>
	page
		.getByRole('navigation', { name: m.favourites_label() })
		.getByRole('link')
		.all()
		.map((link) => [link.element().textContent, link.element().getAttribute('href')]);

/** What is stored as the favourite stops, or null when nothing is. */
const storedFavourites = () => localStorage.getItem(FAVOURITES_KEY);

describe('favourite stops', () => {
	/** Only the favourites are the test's: the stored language is not touched. */
	afterEach(() => {
		localStorage.removeItem(FAVOURITES_KEY);
	});

	it('has a button on the stop page that says the stop is no favourite', async () => {
		answerApi();
		await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();

		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'false');
		expect(storedFavourites()).toBeNull();
	});

	it('lists a stop marked on the stop page on the home page, above the search', async () => {
		answerApi();
		const screen = await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();

		await favouriteButton().click();
		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'true');
		expect(storedFavourites()).toBe('["Brama Portowa"]');

		// The home page opened afterwards.
		await screen.unmount();
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(HomePage);
		const navigation = page.getByRole('navigation', { name: m.favourites_label() });
		await expect.element(navigation).toBeInTheDocument();
		expect(favouriteLinks()).toEqual([['Brama Portowa', '/stop?name=Brama%20Portowa']]);
		// Above the search.
		const search = page.getByRole('searchbox', { name: m.stop_search_label() });
		await expect.element(search).toBeEnabled();
		expect(
			navigation.element().compareDocumentPosition(search.element()) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();
	});

	it('removes a stop unmarked on the stop page from the home page', async () => {
		localStorage.setItem(FAVOURITES_KEY, '["Brama Portowa","Bałtycka"]');
		answerApi();
		const screen = await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();

		// The stop is a favourite: the button says so.
		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'true');
		await favouriteButton().click();
		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'false');
		// The other favourite stays.
		expect(storedFavourites()).toBe('["Bałtycka"]');

		// The home page opened afterwards.
		await screen.unmount();
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(HomePage);
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		expect(favouriteLinks()).toEqual([['Bałtycka', '/stop?name=Ba%C5%82tycka']]);
		await expect.element(page.getByRole('link', { name: 'Brama Portowa' })).not.toBeInTheDocument();
	});

	it('ignores a broken stored value: the stop is no favourite and the home page lists none', async () => {
		localStorage.setItem(FAVOURITES_KEY, '["Brama Portowa"');
		answerApi();
		const screen = await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();
		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'false');

		// The home page opened afterwards.
		await screen.unmount();
		fetchMock.mockResolvedValue(new Response(JSON.stringify(stops)));
		await render(HomePage);
		// The stops are loaded: the home page is up.
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('navigation', { name: m.favourites_label() }))
			.not.toBeInTheDocument();
	});

	it('replaces a broken stored value by marking the stop', async () => {
		localStorage.setItem(FAVOURITES_KEY, '{"stop":"Brama Portowa"}');
		answerApi();
		await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();

		await favouriteButton().click();

		expect(storedFavourites()).toBe('["Brama Portowa"]');
	});

	it('lists on the home page a stop that is stored more than once only once', async () => {
		localStorage.setItem(FAVOURITES_KEY, '["Brama Portowa","Bałtycka","Brama Portowa",""]');
		await render(HomePage);
		// The stops are loaded: the home page is up.
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();

		expect(favouriteLinks()).toEqual([
			['Brama Portowa', '/stop?name=Brama%20Portowa'],
			['Bałtycka', '/stop?name=Ba%C5%82tycka']
		]);
	});

	it('stores the stop once when another tab marked it before this page marks it', async () => {
		answerApi();
		await openStopPage('Brama Portowa');
		await expect.element(departures()).toBeInTheDocument();
		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'false');

		// Another tab marked the same stop after this page was opened.
		localStorage.setItem(FAVOURITES_KEY, '["Bałtycka","Brama Portowa"]');

		await favouriteButton().click();
		await expect.element(favouriteButton()).toHaveAttribute('aria-pressed', 'true');

		expect(storedFavourites()).toBe('["Bałtycka","Brama Portowa"]');
	});
});
