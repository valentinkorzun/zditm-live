import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARD_REQUESTS_AT_ONCE, loadStopDepartures } from './stop-board';
import type { DepartureBoard } from './types';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const API = 'https://www.zditm.szczecin.pl/api/v2';

/** A 200 answer with that body. */
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

/** A 500 answer. */
const failing = () => Promise.resolve(new Response(null, { status: 500 }));

/** The board the API answers for a post, by post number. A post that is not in it answers 500. */
const boards: Record<string, unknown> = {
	'10812': board10812,
	'10813': board10813
};

/** The posts `fetch` was asked for so far, in order: the path after the API. */
const postsAskedFor = () =>
	fetchMock.mock.calls.map(([input]) => new Request(input).url.slice(API.length));

describe('loadStopDepartures', () => {
	it('asks for the board of every post', async () => {
		fetchMock.mockImplementation((input) => {
			const number = new Request(input).url.slice(API.length + '/departure-boards/'.length);
			return json(boards[number] ?? { data: { departures: [] } });
		});

		await loadStopDepartures(['10812', '10813', '10821']);

		expect(postsAskedFor()).toEqual([
			'/departure-boards/10812',
			'/departure-boards/10813',
			'/departure-boards/10821'
		]);
	});

	it('merges the departures of both boards of Brama Portowa, in the order of the time the board shows', async () => {
		fetchMock.mockImplementation((input) => {
			const number = new Request(input).url.slice(API.length + '/departure-boards/'.length);
			return json(boards[number]);
		});

		const { departures, failedPosts } = await loadStopDepartures(['10812', '10813']);

		expect(failedPosts).toBe(0);
		expect(departures).toHaveLength(20);
		// The departures of the two posts interleave, by the estimated time where the board has
		// real time and by the scheduled time elsewhere. Line, direction and post.
		expect(
			departures.map(({ post, departure }) => [
				post,
				departure.line.number,
				departure.trip.headsign.short
			])
		).toEqual([
			['10813', '522', 'Osiedle Kasztanowe'], // real time: 22:55:44 UTC
			['10813', '531', 'Osiedle Bukowe'],
			['10812', '529', 'Zawadzkiego'],
			['10813', '532', 'Osiedle Bukowe'],
			['10813', '531', 'Osiedle Bukowe'],
			['10813', '522', 'Dąbie Osiedle'],
			['10813', '532', 'Osiedle Bukowe'],
			['10812', '529', 'Zawadzkiego'],
			['10813', '531', 'Osiedle Bukowe'],
			['10813', '532', 'Osiedle Bukowe'],
			['10813', '522', 'Dąbie Osiedle'],
			['10813', '531', 'Osiedle Bukowe'],
			['10812', '529', 'Zawadzkiego'],
			['10812', '529', 'Jaworowa'],
			['10812', '529', 'Jaworowa'],
			['10812', '8', 'Gumieńce'],
			['10812', '3', 'Pomorzany'],
			['10812', '7', 'Osiedle Zawadzkiego'],
			['10812', '8', 'Gumieńce'],
			['10812', '1', 'Potulicka']
		]);
	});

	it('asks for at most 4 boards at a time, however many posts the stop has', async () => {
		// The ten posts of Brama Portowa. Every answer waits until the test gives it, so the test
		// sees how many requests are open at once.
		const numbers = [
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
		let open = 0;
		let mostOpen = 0;
		const answers: ((response: Response) => void)[] = [];
		fetchMock.mockImplementation(
			() =>
				new Promise<Response>((done) => {
					open += 1;
					mostOpen = Math.max(mostOpen, open);
					answers.push((response) => {
						open -= 1;
						done(response);
					});
				})
		);

		const loaded = loadStopDepartures(numbers);

		const answerOpen = () => answers.splice(0).forEach((answer) => answer(emptyBoard()));
		// It takes a moment from an answer to the request it frees.
		const askedSoFar = (count: number) =>
			vi.waitFor(() => expect(postsAskedFor()).toHaveLength(count));

		// The first round takes the first four posts.
		await askedSoFar(BOARD_REQUESTS_AT_ONCE);
		answerOpen();

		// Each round of answers frees a request, which goes to the next post.
		await askedSoFar(BOARD_REQUESTS_AT_ONCE * 2);
		answerOpen();

		// Ten posts and four requests: the last round finds two posts left.
		await askedSoFar(numbers.length);
		answerOpen();

		const { failedPosts } = await loaded;

		expect(mostOpen).toBe(BOARD_REQUESTS_AT_ONCE);
		expect(postsAskedFor()).toHaveLength(numbers.length);
		expect(new Set(postsAskedFor()).size).toBe(numbers.length);
		expect(failedPosts).toBe(0);
	});

	it('keeps the departures of the posts that load when a post fails to load', async () => {
		fetchMock.mockImplementation((input) => {
			const number = new Request(input).url.slice(API.length + '/departure-boards/'.length);
			return number === '10812' ? failing() : json(boards[number]);
		});

		const { departures, failedPosts } = await loadStopDepartures(['10812', '10813']);

		expect(failedPosts).toBe(1);
		expect(departures).toHaveLength(10);
		expect(departures.map(({ post }) => post)).toEqual(Array<string>(10).fill('10813'));
	});

	it('keeps the departures of the posts that load when a request itself fails', async () => {
		fetchMock.mockImplementation((input) =>
			new Request(input).url.endsWith('/10812')
				? Promise.reject(new TypeError('Failed to fetch'))
				: json(boards['10813'])
		);

		const { departures, failedPosts } = await loadStopDepartures(['10812', '10813']);

		expect(failedPosts).toBe(1);
		expect(departures).toHaveLength(10);
	});

	it('resolves no departures and every post as failed when every post fails', async () => {
		fetchMock.mockResolvedValue(new Response(null, { status: 429 }));

		await expect(loadStopDepartures(['10812', '10813'])).resolves.toEqual({
			departures: [],
			failedPosts: 2
		});
	});

	it('resolves nothing for a stop without posts, asking for nothing', async () => {
		await expect(loadStopDepartures([])).resolves.toEqual({ departures: [], failedPosts: 0 });

		expect(fetchMock).not.toHaveBeenCalled();
	});
});

/** A board with no departure, for a post the fixtures have no board of. */
function emptyBoard(): Response {
	const board: DepartureBoard = {
		stop: { name: 'Brama Portowa', number: '0' },
		departures: [],
		messages: [],
		updated_at: '2026-12-11T22:53:44.267551Z'
	};
	return new Response(JSON.stringify({ data: board }));
}
