import { page } from 'vitest/browser';
import { afterEach, beforeEach, beforeAll, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import {
	getLocale,
	localStorageKey,
	overwriteSetLocale,
	setLocale
} from '#lib/paraglide/runtime.js';
import LanguageSwitcher from './LanguageSwitcher.svelte';

/** The locales the switcher asked Paraglide to switch to, in order. */
const askedFor: string[] = [];
const setLocaleWithoutLoadingAgain = setLocale;

beforeAll(() => {
	// Paraglide's setLocale() loads the page again in the new language, which would end the test.
	// This stand-in records the request and does the rest of its work: it stores the choice.
	overwriteSetLocale((locale) => {
		askedFor.push(locale);
		void setLocaleWithoutLoadingAgain(locale, { reload: false });
	});
});

describe('language switcher', () => {
	beforeEach(() => {
		localStorage.clear(); // no locale chosen on an earlier visit
		// Paraglide resolves the locale through setLocale() once per page; that is not a choice.
		askedFor.length = 0;
	});

	afterEach(() => {
		// Paraglide keeps the resolved locale in localStorage; leave nothing behind for the next test.
		localStorage.clear();
	});

	it('offers EN, PL and UK', async () => {
		await render(LanguageSwitcher);

		const buttons = page.getByRole('group', { name: 'Language' }).getByRole('button');
		const names = buttons.all().map((button) => button.element().textContent);

		expect(names).toEqual(['EN', 'PL', 'UK']);
	});

	it('names the group in the active locale', async () => {
		localStorage.setItem(localStorageKey, 'pl');
		await render(LanguageSwitcher);

		expect(m.language_label()).toBe('Język');
		await expect.element(page.getByRole('group', { name: 'Język' })).toBeInTheDocument();
	});

	it('marks the active locale as pressed', async () => {
		await render(LanguageSwitcher);
		const group = page.getByRole('group', { name: 'Language' });

		await expect
			.element(group.getByRole('button', { name: 'EN' }))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(group.getByRole('button', { name: 'PL' }))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(group.getByRole('button', { name: 'UK' }))
			.toHaveAttribute('aria-pressed', 'false');
	});

	it('switches to the locale of the chosen button', async () => {
		await render(LanguageSwitcher);

		await page.getByRole('button', { name: 'PL' }).click();

		expect(askedFor).toEqual(['pl']);
	});

	it('stores the choice, so the next visit starts in that locale', async () => {
		await render(LanguageSwitcher);

		await page.getByRole('button', { name: 'PL' }).click();

		expect(localStorage.getItem(localStorageKey)).toBe('pl');
		expect(getLocale()).toBe('pl');
	});
});
