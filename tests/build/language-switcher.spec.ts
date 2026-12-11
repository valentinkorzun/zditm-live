import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';

// The language switcher as a user gets it in the built app. `vite preview` serves build/ the way
// a static host does, and Chromium opens it: choosing a language switches the page to it, and the
// next visit starts in it.

const buildDir = resolve(import.meta.dirname, '../../build');

function messages(locale: string): Record<string, string> {
	const file = resolve(import.meta.dirname, `../../messages/${locale}.json`);
	return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
}

/** The `aria-pressed` of the switcher button named `code` on `target`. */
function pressed(target: Page, code: string): Promise<string | null> {
	return target.getByRole('button', { name: code, exact: true }).getAttribute('aria-pressed');
}

/** Waits until `target` is in `locale`: its tagline is on the page and <html> says so. */
async function untilPageIsIn(target: Page, locale: string): Promise<void> {
	const { app_tagline } = messages(locale);
	await target.waitForFunction(
		({ tagline, locale }) =>
			document.documentElement.lang === locale && document.body.innerText.includes(tagline),
		{ tagline: app_tagline, locale }
	);
}

/**
 * Delays the app's scripts, as a busy runner does. The prerendered page is complete before they
 * run: SvelteKit starts the app with a dynamic import(), which the `load` event does not wait for.
 * Without the delay, a click before the app has started passes or fails by chance (CI run
 * 48821260235 timed out on it).
 */
async function slowAppScripts(context: BrowserContext): Promise<void> {
	await context.route('**/_app/immutable/**', async (route) => {
		await new Promise((done) => setTimeout(done, 300));
		await route.continue();
	});
}

/**
 * Waits until the app has started on `target`, so a click reaches the switcher. The layout
 * registers the service worker in `onMount`, which runs after the switcher inside it is hydrated.
 * The check polls inside `evaluate`, which awaits promises: `waitForFunction` takes the promise an
 * async predicate returns as a truthy value and resolves at once.
 */
async function untilAppStarted(target: Page): Promise<void> {
	await target.evaluate(async () => {
		while ((await navigator.serviceWorker.getRegistration()) === undefined) {
			await new Promise((done) => setTimeout(done, 50));
		}
	});
}

let server: PreviewServer | undefined;
let origin = '';

// Starting Chromium and loading the page three times can take longer than the default 5 seconds.
const browserTest = 20_000;

beforeAll(async () => {
	// Not the 4173 of `npm run preview`, so that running it does not get in the way.
	server = await preview({
		configFile: false,
		build: { outDir: buildDir },
		preview: { port: 41731, strictPort: true }
	});
	origin = server.resolvedUrls?.local[0] ?? '';
	expect(origin).toMatch(/^http:/);
});

afterAll(async () => {
	if (!server) return;
	await new Promise<void>((done) => server?.httpServer.close(() => done()));
});

describe('language switcher in the built app', () => {
	it('has EN, PL and UK on the prerendered page', () => {
		const html = readFileSync(resolve(buildDir, 'index.html'), 'utf8');

		expect(html).toMatch(/<button\b[^>]*>\s*EN\s*<\/button>/);
		expect(html).toMatch(/<button\b[^>]*>\s*PL\s*<\/button>/);
		expect(html).toMatch(/<button\b[^>]*>\s*UK\s*<\/button>/);
	});

	it(
		'switches the page to the chosen language, and the next visit starts in it',
		async () => {
			const browser = await chromium.launch();
			try {
				// The browser prefers a language the app does not ship, so the visit starts in English.
				const context = await browser.newContext({ locale: 'de-DE' });
				await slowAppScripts(context);
				const firstVisit = await context.newPage();
				await firstVisit.goto(origin);
				await untilPageIsIn(firstVisit, 'en');
				expect(await pressed(firstVisit, 'EN')).toBe('true');

				// The prerendered page is English already; click only once the app can hear it.
				await untilAppStarted(firstVisit);
				await firstVisit.getByRole('button', { name: 'PL', exact: true }).click();

				await untilPageIsIn(firstVisit, 'pl');
				expect(await pressed(firstVisit, 'PL')).toBe('true');
				expect(await pressed(firstVisit, 'EN')).toBe('false');

				// A new tab keeps the browser profile, so it is the next visit.
				const nextVisit = await context.newPage();
				await nextVisit.goto(origin);

				await untilPageIsIn(nextVisit, 'pl');
				expect(await pressed(nextVisit, 'PL')).toBe('true');
			} finally {
				await browser.close();
			}
		},
		browserTest
	);

	it(
		'marks the language of the browser as the active one on a first visit',
		async () => {
			const browser = await chromium.launch();
			try {
				const context = await browser.newContext({ locale: 'uk-UA' });
				const firstVisit = await context.newPage();
				await firstVisit.goto(origin);

				await untilPageIsIn(firstVisit, 'uk');
				expect(await pressed(firstVisit, 'UK')).toBe('true');
				expect(await pressed(firstVisit, 'EN')).toBe('false');
			} finally {
				await browser.close();
			}
		},
		browserTest
	);
});
