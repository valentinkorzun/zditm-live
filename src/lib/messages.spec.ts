import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const projectUrl = new URL('../../', import.meta.url);
const { locales } = JSON.parse(
	readFileSync(new URL('project.inlang/settings.json', projectUrl), 'utf8')
) as { locales: string[] };

/** The message keys of `messages/<locale>.json`, sorted. A missing file is an error. */
function messageKeys(locale: string): string[] {
	const file = new URL(`messages/${locale}.json`, projectUrl);
	if (!existsSync(file)) throw new Error(`messages/${locale}.json does not exist`);
	return Object.keys(JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>).sort();
}

const englishKeys = messageKeys('en');

describe('locale message files', () => {
	it.each(locales.filter((locale) => locale !== 'en'))(
		'%s has exactly the same keys as messages/en.json',
		(locale) => {
			expect(messageKeys(locale)).toEqual(englishKeys);
		}
	);
});
