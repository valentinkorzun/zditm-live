import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale } from '#lib/paraglide/runtime.js';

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
});
