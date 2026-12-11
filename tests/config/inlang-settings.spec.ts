import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// i18n spec "Translations build from pinned local code only": the inlang SDK fetches and runs every
// entry of `modules`, so the settings must name no module and no remote or inline code. Agents may
// edit this file (to add a locale); this test keeps them from pointing the build at their own code.
const settings: unknown = JSON.parse(
	readFileSync(new URL('../../project.inlang/settings.json', import.meta.url), 'utf8')
);

function strings(value: unknown): string[] {
	if (typeof value === 'string') return [value];
	if (Array.isArray(value)) return value.flatMap(strings);
	if (value !== null && typeof value === 'object') return Object.values(value).flatMap(strings);
	return [];
}

describe('project.inlang/settings.json (i18n spec)', () => {
	it('lists no modules, so the inlang SDK fetches no plugin code', () => {
		expect(settings).toBeTypeOf('object');
		expect(Object.keys(settings as object)).not.toContain('modules');
	});

	it('contains no http, https or data URL', () => {
		const remote = strings(settings).filter((s) => /^\s*(https?:|data:)/i.test(s));
		expect(remote).toEqual([]);
	});
});
