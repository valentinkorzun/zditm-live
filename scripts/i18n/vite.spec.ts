import { describe, expect, it } from 'vitest';
import { isTranslationSource } from './vite.ts';

const ROOT = '/repo';

describe('isTranslationSource: which changed files recompile the translations', () => {
	it.each([
		'/repo/messages/en.json',
		'/repo/messages/pl.json',
		'/repo/messages/uk.json',
		'/repo/project.inlang/settings.json'
	])('recompiles on %s', (file) => {
		expect(isTranslationSource(file, ROOT)).toBe(true);
	});

	it.each([
		'/repo/src/lib/paraglide/messages/app_tagline.js', // generated output: would loop
		'/repo/src/routes/+page.svelte',
		'/repo/messages/README.md',
		'/repo/project.inlang/cache/plugins/abc',
		'/elsewhere/messages/en.json',
		'/repo/node_modules/x/messages/en.json'
	])('ignores %s', (file) => {
		expect(isTranslationSource(file, ROOT)).toBe(false);
	});
});
