import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import lines from '../../../tests/fixtures/zditm/lines.json';
import stops from '../../../tests/fixtures/zditm/stops.json';
import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import vehicles from '../../../tests/fixtures/zditm/vehicles.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from './client';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/**
 * The headers of every request so far, in order, as `[name, value]` pairs. The `Request` is what
 * `fetch` would send, so a header counts however the call carried it.
 */
const requestHeaders = () =>
	fetchMock.mock.calls.map(([input, init]) => [...new Request(input, init).headers]);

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

	// Twice: a client that sent an ETag back as `If-None-Match` would do so from the second on.
	it.each([
		['with an ETag', '/departure-boards/10812', board10812, { ETag: '"board-10812"' }],
		['without an ETag', '/lines', lines, undefined]
	])(
		'sends no request header for a path that answered %s, so that no GET needs a preflight',
		async (_answer, path, body, headers) => {
			fetchMock
				.mockResolvedValueOnce(new Response(JSON.stringify(body), { headers }))
				.mockResolvedValueOnce(new Response(JSON.stringify(body), { headers }));

			await get(path);
			await get(path);

			expect(requestHeaders()).toEqual([[], []]);
		}
	);

	it.each([404, 429, 500])(
		'rejects with an error that names the path and the status for a %s',
		async (status) => {
			fetchMock.mockResolvedValueOnce(new Response(null, { status }));

			await expect(get('/departure-boards/10812')).rejects.toThrow(
				`GET /departure-boards/10812 answered ${status}`
			);
		}
	);
});
