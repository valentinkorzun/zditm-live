import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { answerZditmApiFromFixtures } from './zditm-api';

// The favourite stops as a user gets the built app: a stop is marked on its stop page, and the
// home page lists it. `vite preview` serves build/ the way a static host does, and Chromium
// opens it. The API is answered from the fixtures: no test reaches the live API.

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
		preview: { port: 41734, strictPort: true }
	});
	origin = server.resolvedUrls?.local[0] ?? '';
	expect(origin).toMatch(/^http:/);
});

afterAll(async () => {
	if (!server) return;
	await new Promise<void>((done) => server?.httpServer.close(() => done()));
});

describe('favourite stops in the built app', () => {
	it(
		'lists on the home page a stop marked on its stop page, until it is unmarked',
		async () => {
			const browser = await chromium.launch();
			try {
				// A new browser profile stores no favourite.
				const context = await browser.newContext();
				await answerZditmApiFromFixtures(context);
				const visit = await context.newPage();
				const favourites = visit.getByRole('navigation', { name: english.favourites_label });
				const button = visit.getByRole('button', { name: english.stop_favourite_label });
				/** Opens the home page and waits until the app has started and the stops are loaded. */
				const openHomePage = async () => {
					// The prerendered home page says the stops load; only the started app, with the
					// stops loaded, takes that away.
					await visit.getByRole('status').waitFor({ state: 'detached' });
				};

				await visit.goto(origin);
				await openHomePage();
				expect(await favourites.count()).toBe(0);

				// The stop page, as a link on the home page leads to it.
				await visit.getByRole('searchbox', { name: english.stop_search_label }).fill('brama');
				const results = visit.getByRole('list', { name: english.stop_search_results_label });
				await results.waitFor();
				await visit.getByRole('link', { name: 'Brama Portowa' }).click();
				await visit.waitForURL('**/stop?name=Brama%20Portowa');
				await visit.getByRole('list', { name: english.stop_departures_label }).waitFor();

				// Marked on the stop page.
				expect(await button.getAttribute('aria-pressed')).toBe('false');
				await button.click();
				expect(await button.getAttribute('aria-pressed')).toBe('true');

				// Back on the home page, the favourite is listed as a link to its stop page.
				await visit.goBack();
				await openHomePage();
				const link = favourites.getByRole('link');
				expect((await link.allTextContents()).map((text) => text.trim())).toEqual([
					'Brama Portowa'
				]);
				expect(await link.getAttribute('href')).toBe('/stop?name=Brama%20Portowa');

				// The home page opened anew lists it too, and from there the stop page says the
				// stop is a favourite.
				await visit.goto(origin);
				await openHomePage();
				await link.click();
				await visit.waitForURL('**/stop?name=Brama%20Portowa');
				await visit.getByRole('list', { name: english.stop_departures_label }).waitFor();
				expect(await button.getAttribute('aria-pressed')).toBe('true');

				// Unmarked on the stop page: the home page lists it no more.
				await button.click();
				expect(await button.getAttribute('aria-pressed')).toBe('false');
				await visit.goBack();
				await openHomePage();
				expect(await favourites.count()).toBe(0);
			} finally {
				await browser.close();
			}
		},
		browserTest
	);
});
