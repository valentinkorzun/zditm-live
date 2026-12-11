import { page, type Locator } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import {
	locales,
	localStorageKey,
	overwriteSetLocale,
	setLocale as switchLocale
} from '#lib/paraglide/runtime.js';
import LanguageSwitcher from './LanguageSwitcher.svelte';

/** The text of each button in `scope`, in document order. */
function buttonTexts(scope: Locator): (string | undefined)[] {
	return scope
		.getByRole('button')
		.elements()
		.map((button) => button.textContent?.trim());
}

describe('language switcher', () => {
	beforeEach(() => {
		localStorage.clear(); // no stored language preference
	});

	afterEach(() => {
		localStorage.clear(); // leave nothing behind for the next test
		overwriteSetLocale(switchLocale); // drop the stand-in of the "switches" test
	});

	it('offers a button for each shipped locale, named by its code in capitals', async () => {
		await render(LanguageSwitcher);

		expect(buttonTexts(page.getByRole('group'))).toEqual(
			locales.map((locale) => locale.toUpperCase())
		);
	});

	it('groups the buttons under a name taken from the messages of the active locale', async () => {
		localStorage.setItem(localStorageKey, 'pl');
		await render(LanguageSwitcher);

		const group = page.getByRole('group', { name: m.language_label() });
		await expect.element(group).toBeInTheDocument();
		expect(buttonTexts(group)).toEqual(['EN', 'PL', 'UK']);
	});

	it('marks the active locale as the pressed button and the others as not pressed', async () => {
		localStorage.setItem(localStorageKey, 'uk');
		await render(LanguageSwitcher);

		await expect
			.element(page.getByRole('button', { name: 'UK', pressed: true }))
			.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'EN', pressed: false }))
			.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'PL', pressed: false }))
			.toBeInTheDocument();
	});

	it('switches to the locale of the button that was chosen', async () => {
		// Paraglide's own setLocale() loads the page again, which would end this test.
		const setLocale = vi.fn();
		overwriteSetLocale(setLocale);
		await render(LanguageSwitcher);

		await page.getByRole('button', { name: 'PL' }).click();

		expect(setLocale).toHaveBeenLastCalledWith('pl');
	});
});
