import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { answerZditmApiFromFixtures } from './zditm-api';

// The stop search of the home page as a user gets the built app. `vite preview` serves build/
// the way a static host does, and Chromium opens it. The API is answered from the fixtures:
// no test reaches the live API.

const buildDir = resolve(import.meta.dirname, '../../build');

const english = JSON.parse(
	readFileSync(resolve(import.meta.dirname, '../../messages/en.json'), 'utf8')
) as Record<string, string>;

/** Opens the home page of the built app in a browser that answers the API as given. */
async function openHomePage(
	answerApi: (context: import('playwright').BrowserContext) => Promise<void>
): Promise<{ browser: import('playwright').Browser; visit: import('playwright').Page }> {
	const browser = await chromium.launch();
	const context = await browser.newContext();
	await answerApi(context);
	const visit = await context.newPage();
	await visit.goto(origin);
	return { browser, visit };
}

let server: PreviewServer | undefined;
let origin = '';

// Starting Chromium and loading the page can take longer than the default 5 seconds.
const browserTest = 20_000;

beforeAll(async () => {
	// Not the 4173 of `npm run preview`, so that running it does not get in the way.
	server = await preview({
		configFile: false,
		build: { outDir: buildDir },
		preview: { port: 41732, strictPort: true }
	});
	origin = server.resolvedUrls?.local[0] ?? '';
	expect(origin).toMatch(/^http:/);
});

afterAll(async () => {
	if (!server) return;
	await new Promise<void>((done) => server?.httpServer.close(() => done()));
});

describe('stop search in the built app', () => {
	it('is on the prerendered home page, saying that the stops load', () => {
		// The page is built without asking the API: what it says before the app starts is that
		// the stops are loading. The app then asks for them in the browser.
		const html = readFileSync(resolve(buildDir, 'index.html'), 'utf8');

		expect(html).toMatch(new RegExp(`<label\\b[^>]*>${english.stop_search_label}</label>`));
		expect(html).toMatch(new RegExp(`role="status"[^>]*>${english.stop_search_loading}</p>`));
	});

	it(
		'lists Brama Portowa as a link to the stop page when "brama" is typed',
		async () => {
			const { browser, visit } = await openHomePage(answerZditmApiFromFixtures);
			try {
				// The prerendered page says the stops load; only the started app, with the stops
				// loaded, takes that away. Typing before that would be lost: no script hears it.
				await visit.getByRole('status').waitFor({ state: 'detached' });

				await visit.getByRole('searchbox', { name: english.stop_search_label }).fill('brama');

				// The list comes once something is typed for.
				const results = visit.getByRole('list', { name: english.stop_search_results_label });
				await results.waitFor();

				expect(await results.getByRole('link').allTextContents()).toEqual(['Brama Portowa']);
				expect(await results.getByRole('link').getAttribute('href')).toBe(
					'/stop?name=Brama%20Portowa'
				);
			} finally {
				await browser.close();
			}
		},
		browserTest
	);

	it(
		'says the stops could not be loaded when the API answers with an error',
		async () => {
			const { browser, visit } = await openHomePage(async (context) => {
				await context.route('https://www.zditm.szczecin.pl/api/v2/**', (route) =>
					route.fulfill({ status: 500 })
				);
			});
			try {
				const alert = visit.getByRole('alert');
				await alert.waitFor();
				expect(await alert.textContent()).toBe(english.stop_search_failed);

				// The message replaces the one about loading: the page does not say both.
				expect(await visit.getByRole('status').count()).toBe(0);

				const field = visit.getByRole('searchbox', { name: english.stop_search_label });
				expect(await field.isDisabled()).toBe(true);
			} finally {
				await browser.close();
			}
		},
		browserTest
	);
});
