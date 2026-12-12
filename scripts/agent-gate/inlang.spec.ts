import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { INLANG_SETTINGS, inlangSettingsProblem } from './inlang.ts';

const MAIN = readFileSync(new URL(`../../${INLANG_SETTINGS}`, import.meta.url), 'utf8');

describe('inlangSettingsProblem: the gate checks the inlang settings of an agent PR (close-h1-h2)', () => {
	test("main's settings pass", () => {
		expect(inlangSettingsProblem(MAIN)).toBe('');
	});

	test('a fourth locale passes', () => {
		const settings = JSON.parse(MAIN) as { locales: string[] };
		settings.locales.push('de');
		expect(inlangSettingsProblem(JSON.stringify(settings))).toBe('');
	});

	test.each([
		['a modules key', { ...JSON.parse(MAIN), modules: ['./plugin.js'] }, 'modules'],
		[
			'a remote module',
			{ ...JSON.parse(MAIN), modules: ['https://cdn.jsdelivr.net/npm/x@1/dist/index.js'] },
			'modules'
		],
		['a modules key deeper down', { ...JSON.parse(MAIN), plugin: { modules: [] } }, 'modules'],
		[
			'an https URL in a value',
			{ ...JSON.parse(MAIN), 'plugin.inlang.messageFormat': { pathPattern: 'https://x.dev/m' } },
			'https://x.dev/m'
		],
		['an http URL as a key', { ...JSON.parse(MAIN), 'http://x.dev': 1 }, 'http://x.dev'],
		['a data URL', { ...JSON.parse(MAIN), x: ['data:text/javascript,alert(1)'] }, 'data:'],
		['an upper-case scheme', { ...JSON.parse(MAIN), x: 'HTTPS://X.DEV' }, 'HTTPS://X.DEV']
	])('%s is refused, naming it', (_, settings, named) => {
		const problem = inlangSettingsProblem(JSON.stringify(settings));
		expect(problem).toContain(INLANG_SETTINGS);
		expect(problem).toContain(named);
	});

	test('a word that only contains "data" is no URL', () => {
		expect(inlangSettingsProblem(JSON.stringify({ ...JSON.parse(MAIN), x: 'metadata: y' }))).toBe(
			''
		);
	});

	test('a file that is not JSON, not an object, or deleted is refused, never passed', () => {
		expect(inlangSettingsProblem('{ "locales": [')).toContain('not valid JSON');
		expect(inlangSettingsProblem('["en"]')).toContain('not a JSON object');
		expect(inlangSettingsProblem(null)).toContain('deletes');
	});
});
