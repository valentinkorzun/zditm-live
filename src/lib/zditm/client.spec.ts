import board10812 from '../../../tests/fixtures/zditm/departure-board-10812.json';
import board10813 from '../../../tests/fixtures/zditm/departure-board-10813.json';
import lines from '../../../tests/fixtures/zditm/lines.json';
import stops from '../../../tests/fixtures/zditm/stops.json';
import trajectoryLine1 from '../../../tests/fixtures/zditm/trajectory-line-1.json';
import vehicles from '../../../tests/fixtures/zditm/vehicles.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepartureBoard } from './types';

const API = 'https://www.zditm.szczecin.pl/api/v2';

const fetchMock = vi.fn<typeof fetch>();
let get: (typeof import('./client'))['get'];

beforeEach(async () => {
	// A fresh client for each test, so nothing one test remembers reaches the next.
	vi.resetModules();
	({ get } = await import('./client'));
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/** The headers of every request so far, in order. */
const requestHeaders = () => fetchMock.mock.calls.map(([, init]) => init?.headers);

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

	it('resolves the same data for a 304 as for the 200 before it, from one remembered body', async () => {
		const path = '/departure-boards/10812';
		fetchMock
			.mockResolvedValueOnce(
				new Response(JSON.stringify(board10812), { headers: { ETag: '"board-10812"' } })
			)
			.mockResolvedValueOnce(new Response(null, { status: 304 }));

		const first = await get<DepartureBoard>(path);
		const second = await get<DepartureBoard>(path);

		expect(second).toBe(first);
		expect(first).toEqual(board10812.data);
		expect(fetchMock.mock.calls).toEqual([
			[API + path, undefined],
			[API + path, { headers: { 'If-None-Match': '"board-10812"' } }]
		]);
	});

	it('remembers the ETag of each path on its own', async () => {
		fetchMock
			.mockResolvedValueOnce(new Response(JSON.stringify(stops), { headers: { ETag: '"stops"' } }))
			.mockResolvedValueOnce(new Response(JSON.stringify(lines), { headers: { ETag: '"lines"' } }))
			.mockResolvedValueOnce(new Response(null, { status: 304 }))
			.mockResolvedValueOnce(new Response(null, { status: 304 }));

		await get('/stops');
		await get('/lines');
		await expect(get('/stops')).resolves.toEqual(stops.data);
		await expect(get('/lines')).resolves.toEqual(lines.data);

		expect(requestHeaders()).toEqual([
			undefined,
			undefined,
			{ 'If-None-Match': '"stops"' },
			{ 'If-None-Match': '"lines"' }
		]);
	});

	it('remembers the newest answer of a path in place of an older one', async () => {
		fetchMock
			.mockResolvedValueOnce(
				new Response(JSON.stringify(stops), { headers: { ETag: '"stops-1"' } })
			)
			.mockResolvedValueOnce(
				new Response(JSON.stringify(stops), { headers: { ETag: '"stops-2"' } })
			)
			.mockResolvedValueOnce(new Response(null, { status: 304 }));

		const older = await get('/stops');
		const newer = await get('/stops');
		await expect(get('/stops')).resolves.toBe(newer);

		expect(newer).not.toBe(older);
		expect(requestHeaders()).toEqual([
			undefined,
			{ 'If-None-Match': '"stops-1"' },
			{ 'If-None-Match': '"stops-2"' }
		]);
	});

	it('sends no If-None-Match while a path has answered without an ETag', async () => {
		fetchMock
			.mockResolvedValueOnce(new Response(JSON.stringify(lines)))
			.mockResolvedValueOnce(new Response(JSON.stringify(lines)));

		await get('/lines');
		await get('/lines');

		expect(requestHeaders()).toEqual([undefined, undefined]);
	});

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
