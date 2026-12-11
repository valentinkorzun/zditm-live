import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale, localStorageKey } from '#lib/paraglide/runtime.js';

function browserPrefers(...languages: string[]) {
	vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
}

describe('locale resolution', () => {
	beforeEach(() => {
		localStorage.clear(); // no stored language preference
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('uses English on a first visit', () => {
		browserPrefers('en-US', 'en');

		expect(getLocale()).toBe('en');
	});

	it('falls back to English when the browser prefers a language the app does not ship', () => {
		browserPrefers('de-DE', 'de');

		expect(getLocale()).toBe('en');
	});

	it.each(['pl', 'uk'])('uses %s when the browser prefers it', (locale) => {
		browserPrefers(locale);

		expect(getLocale()).toBe(locale);
	});

	it('keeps a locale chosen on an earlier visit, whatever the browser prefers', () => {
		browserPrefers('de-DE', 'de');
		localStorage.setItem(localStorageKey, 'pl'); // chosen on an earlier visit

		expect(getLocale()).toBe('pl');
	});
});
