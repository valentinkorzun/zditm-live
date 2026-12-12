import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import lines from '../../../tests/fixtures/zditm/lines.json';
import stops from '../../../tests/fixtures/zditm/stops.json';
import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import vehicles from '../../../tests/fixtures/zditm/vehicles.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from './client';

const API = 'https://www.zditm.szczecin.pl/api/v2';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/**
 * What the client asked `fetch` for so far, in order: the method, the URL and the headers of the
 * request the browser builds from each call. A header set on a `Request` passed as the input and
 * one passed in `init` both end up on it.
 */
const requests = () =>
	fetchMock.mock.calls.map(([input, init]) => {
		const request = new Request(input, init);
		return { method: request.method, url: request.url, headers: [...request.headers] };
	});

/** What `get(path)` must ask `fetch` for: the API and the path, as a plain GET. */
const plainGet = (path: string) => ({ method: 'GET', url: API + path, headers: [] });

describe('ZDiTM client', () => {
	it.each([
		['/stops', stops],
		['/lines', lines],
		['/vehicles', vehicles],
		['/departure-boards/10812', board10812],
		['/departure-boards/10813', board10813]
	])('GET %s resolves the parsed data of a 200 answer', async (path, answer) => {
		fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(answer)));

		await expect(get(path)).resolves.toEqual(answer.data);
	});

	it('GET /trajectories/{id} resolves the whole answer: a trajectory has no data', async () => {
		fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(trajectoryLine1)));

		await expect(get('/trajectories/1')).resolves.toEqual(trajectoryLine1);
	});

	it.each([
		['/stops', stops],
		['/lines', lines],
		['/vehicles', vehicles],
		['/departure-boards/10812', board10812],
		['/trajectories/1', trajectoryLine1]
	])('GET %s asks fetch for API + path, as a GET with no request header', async (path, answer) => {
		fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(answer)));

		await get(path);

		expect(requests()).toEqual([plainGet(path)]);
	});

	it('asks fetch again with no request header for a path whose answer came with an ETag', async () => {
		// A header such as If-None-Match is not CORS-safelisted: the browser sends a preflight
		// before the GET, the API lets no browser reuse a preflight, and every GET would count
		// twice against the rate limit. The browser's HTTP cache sends the conditional request.
		const path = '/departure-boards/10812';
		const answer = () =>
			new Response(JSON.stringify(board10812), { headers: { ETag: '"board-10812"' } });
		fetchMock.mockResolvedValueOnce(answer()).mockResolvedValueOnce(answer());

		await get(path);
		await get(path);

		expect(requests()).toEqual([plainGet(path), plainGet(path)]);
	});

	it.each([304, 404, 429, 500])(
		'rejects with an error that names the path and the status for a %s',
		async (status) => {
			fetchMock.mockResolvedValueOnce(new Response(null, { status }));

			await expect(get('/departure-boards/10812')).rejects.toThrow(
				`GET /departure-boards/10812 answered ${status}`
			);
		}
	);
});
