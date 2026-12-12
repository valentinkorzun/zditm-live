import lines from '../../../tests/fixtures/zditm/lines.json';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import LinesPage from './+page.svelte';

const fetchMock = vi.fn<typeof fetch>();

/** Stands in for the API: every request is answered from `fetchMock`, none reaches the network. */
beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

/** A 200 answer with that body. */
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

/** The paths `fetch` was asked for so far, in order: the part after the API. */
const askedFor = () =>
	fetchMock.mock.calls.map(([input]) =>
		new URL(new Request(input).url).pathname.slice('/api/v2'.length)
	);

/** The part of the page that lists one group of lines, found by the name of its heading. */
const group = (name: string) => page.getByRole('region', { name });

/** The links of a group, as `[text, href]`, in the order the page lists them. */
const links = (name: string) =>
	group(name)
		.getByRole('link')
		.all()
		.map((link) => [link.element().textContent, link.element().getAttribute('href')]);

describe('lines page', () => {
	it('says the lines load until they are loaded', async () => {
		let answer!: (response: Response) => void;
		fetchMock.mockReturnValue(new Promise<Response>((done) => (answer = done)));
		await render(LinesPage);

		await expect.element(page.getByRole('status')).toHaveTextContent(m.lines_loading());
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();

		answer(new Response(JSON.stringify(lines)));
		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent(m.lines_title());
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
	});

	it('names the page as the main heading', async () => {
		fetchMock.mockImplementation(() => json(lines));
		await render(LinesPage);

		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent(m.lines_title());
	});

	it('lists the trams, the day buses and the night buses, each under its own heading', async () => {
		fetchMock.mockImplementation(() => json(lines));
		await render(LinesPage);

		await expect
			.element(page.getByRole('heading', { level: 2, name: m.lines_trams() }))
			.toBeInTheDocument();
		await expect
			.element(page.getByRole('heading', { level: 2, name: m.lines_day_buses() }))
			.toBeInTheDocument();
		await expect
			.element(page.getByRole('heading', { level: 2, name: m.lines_night_buses() }))
			.toBeInTheDocument();

		const counts = await Promise.all(
			[m.lines_trams(), m.lines_day_buses(), m.lines_night_buses()].map(async (name) => {
				await expect.element(group(name).getByRole('link').first()).toBeInTheDocument();
				return links(name).length;
			})
		);
		expect(counts).toEqual([11, 67, 16]);
		// The fixtures have no other line.
		expect(counts.reduce((sum, count) => sum + count, 0)).toBe(lines.data.length);
	});

	it('lists the lines of a group in the sort order of the API', async () => {
		fetchMock.mockImplementation(() => json(lines));
		await render(LinesPage);

		await expect.element(group(m.lines_trams()).getByRole('link').first()).toBeInTheDocument();
		// Tram 10 comes after 9 by the sort order, though the API lists it last; the night bus
		// 535 comes before 536, though the API lists 536 first.
		expect(links(m.lines_trams()).map(([text]) => text)).toEqual([
			'1',
			'2',
			'3',
			'5',
			'6',
			'7',
			'8',
			'9',
			'10',
			'11',
			'12'
		]);
		expect(links(m.lines_night_buses()).map(([text]) => text)).toEqual([
			'521',
			'522',
			'523',
			'524',
			'525',
			'526',
			'527',
			'528',
			'529',
			'530',
			'531',
			'532',
			'533',
			'534',
			'535',
			'536'
		]);
		expect(
			links(m.lines_day_buses())
				.map(([text]) => text)
				.slice(-5)
		).toEqual(['904', '908', 'A', 'B', 'C']);
	});

	it('links each line by its id, not by its number', async () => {
		fetchMock.mockImplementation(() => json(lines));
		await render(LinesPage);

		await expect.element(group(m.lines_trams()).getByRole('link').first()).toBeInTheDocument();
		// Tram 10 has id 84, the night bus 535 has id 93 and 536 has id 88: ids are not numbers.
		expect(links(m.lines_trams()).slice(-4)).toEqual([
			['9', '/line?id=9'],
			['10', '/line?id=84'],
			['11', '/line?id=10'],
			['12', '/line?id=11']
		]);
		expect(links(m.lines_night_buses()).slice(-2)).toEqual([
			['535', '/line?id=93'],
			['536', '/line?id=88']
		]);
	});

	it('links the day buses by their id too', async () => {
		fetchMock.mockImplementation(() => json(lines));
		await render(LinesPage);

		await expect.element(group(m.lines_day_buses()).getByRole('link').first()).toBeInTheDocument();
		// Bus 51 has id 12, bus 85 has id 17, and the lettered lines have ids 55 to 57.
		expect(links(m.lines_day_buses()).slice(0, 4)).toEqual([
			['51', '/line?id=12'],
			['52', '/line?id=13'],
			['53', '/line?id=14'],
			['54', '/line?id=15']
		]);
		expect(links(m.lines_day_buses()).slice(-3)).toEqual([
			['A', '/line?id=55'],
			['B', '/line?id=56'],
			['C', '/line?id=57']
		]);
	});

	it('asks the API for the lines once, and for nothing else', async () => {
		fetchMock.mockImplementation(() => json(lines));
		await render(LinesPage);

		await expect.element(group(m.lines_trams()).getByRole('link').first()).toBeInTheDocument();
		expect(askedFor()).toEqual(['/lines']);
	});

	it('says the lines could not be loaded when loading them fails', async () => {
		fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 500 })));
		await render(LinesPage);

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.lines_failed());
		await expect.element(page.getByRole('status')).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('link', { name: m.back_home() }))
			.toHaveAttribute('href', '/');
		await expect.element(page.getByRole('link', { name: '1' })).not.toBeInTheDocument();
	});
});
