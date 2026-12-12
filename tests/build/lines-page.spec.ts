import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { answerZditmApiFromFixtures } from './zditm-api';

// The lines page as a user gets the built app: a link on the home page leads to it. `vite
// preview` serves build/ the way a static host does, and Chromium opens it. The API is answered
// from the fixtures: no test reaches the live API.

const buildDir = resolve(import.meta.dirname, '../../build');

const english = JSON.parse(
	readFileSync(resolve(import.meta.dirname, '../../messages/en.json'), 'utf8')
) as Record<string, string>;

let server: PreviewServer | undefined;
let origin = '';

// Starting Chromium and loading the page can take longer than the default 5 seconds.
const browserTest = 20_000;

beforeAll(async () => {
	// Not the 4173 of `npm run preview`, so that running it does not get in the way.
	server = await preview({
		configFile: false,
		build: { outDir: buildDir },
		preview: { port: 41735, strictPort: true }
	});
	origin = server.resolvedUrls?.local[0] ?? '';
	expect(origin).toMatch(/^http:/);
});

afterAll(async () => {
	if (!server) return;
	await new Promise<void>((done) => server?.httpServer.close(() => done()));
});

describe('lines page in the built app', () => {
	it('is prerendered, saying that the lines load', () => {
		// The page is built without asking the API: what it says before the app starts is that the
		// lines are loading. The app then asks for them in the browser.
		const html = readFileSync(resolve(buildDir, 'lines.html'), 'utf8');

		expect(html).toMatch(new RegExp(`role="status"[^>]*>${english.lines_loading}</p>`));
		expect(html).not.toContain(english.lines_failed);
	});

	it(
		'lists the trams, day buses and night buses, reached from the home page, each a link by id',
		async () => {
			const browser = await chromium.launch();
			try {
				const context = await browser.newContext();
				await answerZditmApiFromFixtures(context);
				const visit = await context.newPage();
				await visit.goto(origin);

				// The prerendered home page says the stops load; only the started app, with the
				// stops loaded, takes that away. A click before that would start the app over.
				await visit.getByRole('status').waitFor({ state: 'detached' });
				await visit.getByRole('link', { name: english.lines_link }).click();

				await visit.waitForURL('**/lines');
				await visit.getByRole('heading', { level: 1, name: english.lines_title }).waitFor();

				/** The texts and hrefs of the links under a group's heading. */
				const linksOf = async (name: string) => {
					const region = visit.getByRole('region', { name });
					const links = region.getByRole('link');
					const [texts, hrefs] = await Promise.all([
						links.allTextContents(),
						links.evaluateAll((elements) => elements.map((link) => link.getAttribute('href')))
					]);
					return texts.map((text, at) => [text.trim(), hrefs[at]]);
				};

				// Every line of the fixtures is listed once, and only there.
				const fixtures = JSON.parse(
					readFileSync(resolve(import.meta.dirname, '../fixtures/zditm/lines.json'), 'utf8')
				) as { data: { id: number; number: string; sort_order: number }[] };
				const listed = (
					await Promise.all(
						[english.lines_trams, english.lines_day_buses, english.lines_night_buses].map(linksOf)
					)
				).flat();
				expect(listed).toHaveLength(fixtures.data.length);
				expect(listed).toEqual(
					[...fixtures.data]
						.sort((a, b) => a.sort_order - b.sort_order)
						.map((line) => [line.number, `/line?id=${line.id}`])
				);

				// The trams by sort order, tram 10 after 9 though the API lists it last, and each
				// linked by its id.
				expect(await linksOf(english.lines_trams)).toEqual([
					['1', '/line?id=1'],
					['2', '/line?id=2'],
					['3', '/line?id=3'],
					['5', '/line?id=5'],
					['6', '/line?id=6'],
					['7', '/line?id=7'],
					['8', '/line?id=8'],
					['9', '/line?id=9'],
					['10', '/line?id=84'],
					['11', '/line?id=10'],
					['12', '/line?id=11']
				]);
				expect((await linksOf(english.lines_night_buses)).slice(-2)).toEqual([
					['535', '/line?id=93'],
					['536', '/line?id=88']
				]);

				// The lines are loaded: the page no longer says they load.
				expect(await visit.getByRole('status').count()).toBe(0);
			} finally {
				await browser.close();
			}
		},
		browserTest
	);
});
