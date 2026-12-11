import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const buildDir = resolve(import.meta.dirname, '../../build');

/** The text of one message, as the shipped message file of a locale has it. */
function message(locale: string, key: string): string {
	const messages = JSON.parse(
		readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), 'utf8')
	) as Record<string, string>;
	return messages[key];
}

describe('language switcher of the built app', () => {
	it('is part of the prerendered home page, with a button per shipped locale', () => {
		const html = readFileSync(resolve(buildDir, 'index.html'), 'utf8');

		for (const code of ['EN', 'PL', 'UK']) {
			expect(html).toMatch(new RegExp(`<button\\b[^>]*>${code}</button>`));
		}
	});

	describe('in a real browser', () => {
		let server: PreviewServer;
		let browser: Browser;

		beforeAll(async () => {
			server = await preview({ preview: { port: 0, host: '127.0.0.1', open: false } });
			browser = await chromium.launch();
		}, 60_000);

		afterAll(async () => {
			await browser?.close();
			if (server) await new Promise<void>((done) => server.httpServer.close(() => done()));
		});

		/**
		 * Runs `run` on the built app in a fresh browser profile, where `browserLanguage` is what
		 * the browser prefers and nothing is remembered from an earlier visit. The service worker
		 * is blocked: updating the app shell is not what these tests are about.
		 */
		async function withApp(browserLanguage: string, run: (page: Page) => Promise<void>) {
			const context = await browser.newContext({
				locale: browserLanguage,
				serviceWorkers: 'block'
			});
			try {
				const page = await context.newPage();
				await page.goto(server.resolvedUrls?.local[0] ?? '');
				await run(page);
			} finally {
				await context.close();
			}
		}

		/** Resolves once the page is shown in `locale`: its tagline, document language and switcher. */
		async function shownIn(page: Page, locale: string): Promise<void> {
			await page.getByText(message(locale, 'app_tagline')).waitFor();
			await expect
				.poll(() => page.evaluate(() => document.documentElement.lang), { timeout: 5_000 })
				.toBe(locale);
			await page.getByRole('group', { name: message(locale, 'language_label') }).waitFor();
			await page.getByRole('button', { name: locale.toUpperCase(), pressed: true }).waitFor();
		}

		it('switches the UI language at once and remembers the choice on the next visit', async () => {
			// The browser prefers a language the app does not ship, so the first visit is in English.
			await withApp('de-DE', async (page) => {
				await shownIn(page, 'en');

				await page.getByRole('button', { name: 'PL' }).click();
				await shownIn(page, 'pl');

				// Next visit: the same browser profile, a new tab.
				const nextVisit = await page.context().newPage();
				await nextVisit.goto(page.url());
				await shownIn(nextVisit, 'pl');

				await nextVisit.getByRole('button', { name: 'UK' }).click();
				await shownIn(nextVisit, 'uk');
			});
		}, 30_000);

		it('marks the language the browser prefers as the active one on a first visit', async () => {
			await withApp('uk-UA', (page) => shownIn(page, 'uk'));
		}, 30_000);
	});
});
