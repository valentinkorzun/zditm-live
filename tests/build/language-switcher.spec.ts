import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { answerZditmApiFromFixtures } from './zditm-api';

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

/** Whether the switcher button named `code` on `target` takes a click. */
function enabled(target: Page, code: string): Promise<boolean> {
	return target.getByRole('button', { name: code, exact: true }).isEnabled();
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
 * Holds the app's scripts back until the function it returns is called. Until then the app cannot
 * start, however busy the runner is, and the page is the prerendered one a user gets while the
 * scripts load. A delay, as `slowAppScripts` uses, could run out while a check is still running.
 *
 * The stylesheet is let through, as it is part of the prerendered page: the page a user gets
 * while the scripts load is the styled one. It is also what `goto` waits for.
 */
async function holdAppScripts(context: BrowserContext): Promise<() => void> {
	let letTheAppStart!: () => void;
	const held = new Promise<void>((done) => {
		letTheAppStart = done;
	});
	await context.route('**/_app/immutable/**/*.js', async (route) => {
		await held;
		await route.continue();
	});
	return letTheAppStart;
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
				// The home page asks the API for its stops when the app starts: answer from a fixture.
				await answerZditmApiFromFixtures(context);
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
		'does not lose a click made before the app has started',
		async () => {
			const browser = await chromium.launch();
			try {
				// The browser prefers a language the app does not ship, so the visit starts in English.
				const context = await browser.newContext({ locale: 'de-DE' });
				await answerZditmApiFromFixtures(context);
				const letTheAppStart = await holdAppScripts(context);
				const visit = await context.newPage();
				await visit.goto(origin);

				// The prerendered page is up and the app has not started: no script could switch
				// the language yet, and each button says that it cannot be pressed.
				for (const code of ['EN', 'PL', 'UK']) {
					expect(await enabled(visit, code), code).toBe(false);
				}

				// PL is clicked now, before the app has started. Playwright presses an enabled button
				// at once and keeps trying a disabled one, so this click waits, as the buttons do, and
				// the app starts right after.
				const clickPl = visit.getByRole('button', { name: 'PL', exact: true }).click();
				letTheAppStart();
				await clickPl;

				// The click reached the button as soon as the app had started, and switched the page.
				await untilPageIsIn(visit, 'pl');
				expect(await pressed(visit, 'PL')).toBe('true');
				expect(await pressed(visit, 'EN')).toBe('false');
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
				await answerZditmApiFromFixtures(context);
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
