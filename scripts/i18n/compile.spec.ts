import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileTranslations, PROJECT_PATH } from './compile.ts';

const LOCALES = ['en', 'pl', 'uk'] as const;

function messages(locale: string): Record<string, string> {
	const text = readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), 'utf8');
	const { $schema: _schema, ...rest } = JSON.parse(text) as Record<string, string>;
	return rest;
}

describe('compileTranslations (i18n spec: translations build from pinned local code only)', () => {
	it('compiles every message key of en, pl and uk from the real project', async () => {
		const output = await compileTranslations({ project: PROJECT_PATH });

		const keys = Object.keys(messages('en'));
		expect(keys.length).toBeGreaterThan(0);
		for (const key of keys) {
			const file = output[`messages/${key}.js`];
			expect(file, `messages/${key}.js`).toBeTypeOf('string');
			for (const locale of LOCALES) {
				// Paraglide writes each translation as a JSON string literal.
				expect(file, `${key} in ${locale}`).toContain(JSON.stringify(messages(locale)[key]));
			}
		}
		expect(output['runtime.js']).toContain('["en","pl","uk"]');
	});
});
