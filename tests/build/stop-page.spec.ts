import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { answerZditmApiFromFixtures } from './zditm-api';

// The stop page as a user gets the built app: a link on the home page leads to it. `vite preview`
// serves build/ the way a static host does, and Chromium opens it. The API is answered from the
// fixtures: no test reaches the live API.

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
		preview: { port: 41733, strictPort: true }
	});
	origin = server.resolvedUrls?.local[0] ?? '';
	expect(origin).toMatch(/^http:/);
});

afterAll(async () => {
	if (!server) return;
	await new Promise<void>((done) => server?.httpServer.close(() => done()));
});

describe('stop page in the built app', () => {
	it('is prerendered, saying that the departures load', () => {
		// The page is built on a URL that names no stop, and reads the name only in the browser:
		// what it says before the app starts is that the departures load, and not that the stop
		// is unknown.
		const html = readFileSync(resolve(buildDir, 'stop.html'), 'utf8');

		expect(html).toMatch(new RegExp(`role="status"[^>]*>${english.stop_departures_loading}</p>`));
		expect(html).not.toContain(english.stop_unknown);
	});

	it(
		'lists the departures of both recorded posts of Brama Portowa in time order, reached from the home page',
		async () => {
			const browser = await chromium.launch();
			try {
				const context = await browser.newContext();
				await answerZditmApiFromFixtures(context);
				const visit = await context.newPage();
				await visit.goto(origin);

				// The prerendered page says the stops load; only the started app, with the stops
				// loaded, takes that away. Typing before that would be lost: no script hears it.
				await visit.getByRole('status').waitFor({ state: 'detached' });
				await visit.getByRole('searchbox', { name: english.stop_search_label }).fill('brama');

				const results = visit.getByRole('list', { name: english.stop_search_results_label });
				await results.waitFor();
				await visit.getByRole('link', { name: 'Brama Portowa' }).click();

				await visit.waitForURL('**/stop?name=Brama%20Portowa');
				await visit.getByRole('heading', { level: 1, name: 'Brama Portowa' }).waitFor();
				const board = visit.getByRole('list', { name: english.stop_departures_label });
				await board.waitFor();

				// The fixtures have a board of two of the stop's ten posts only; the other eight
				// fail to load here, and the rows of the two that load are still all there. Each
				// row ends with its time: "now", the minutes left or a clock time. What the time
				// says depends on when the test runs; the order of the rows does not.
				const TIME = / (now|\d+ min|\d\d:\d\d)$/;
				const rows = (await board.getByRole('listitem').allTextContents()).map((row) =>
					row.replace(/\s+/g, ' ').trim()
				);
				for (const row of rows) expect(row).toMatch(TIME);
				expect(rows.map((row) => row.replace(TIME, ''))).toEqual([
					'522 Osiedle Kasztanowe',
					'531 Osiedle Bukowe',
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
				expect(
					(await visit.getByRole('status').allTextContents()).map((text) => text.trim())
				).toEqual([english.stop_departures_partial]);

				// The page says when it loaded them: "Updated 23:50:00", a clock time in Warsaw.
				const updated = visit.locator('p.updated');
				await updated.waitFor();
				const line = (await updated.textContent())?.replace(/\s+/g, ' ').trim() ?? '';
				expect(line).toMatch(
					new RegExp(`^${english.stop_departures_updated} \\d\\d:\\d\\d:\\d\\d$`)
				);
				expect(await updated.locator('time').getAttribute('datetime')).toMatch(
					/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/
				);
			} finally {
				await browser.close();
			}
		},
		browserTest
	);
});
