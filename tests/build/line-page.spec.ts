import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The line page as a user gets the built app. The map needs WebGL and map tiles, so what it draws
// has its component test, with MapLibre stood in for; this checks what is built, which that test
// cannot see.

const buildDir = resolve(import.meta.dirname, '../../build');
const immutable = resolve(buildDir, '_app/immutable');

const english = JSON.parse(
	readFileSync(resolve(import.meta.dirname, '../../messages/en.json'), 'utf8')
) as Record<string, string>;

/** The files of a folder of the build. */
const filesOf = (folder: string) => readdirSync(resolve(immutable, folder));

describe('line page in the built app', () => {
	it('is prerendered, saying that the route loads', () => {
		// The page is built on a URL that names no line, and reads the id only in the browser:
		// what it says before the app starts is that the route loads, and not that the line is
		// unknown or that the route could not be loaded.
		const html = readFileSync(resolve(buildDir, 'line.html'), 'utf8');

		expect(html).toMatch(new RegExp(`role="status"[^>]*>${english.line_loading}</p>`));
		expect(html).not.toContain(english.line_unknown);
		expect(html).not.toContain(english.line_failed);
	});

	it('ships the worker script of MapLibre, and map code that names it', () => {
		// Left alone, MapLibre looks for its worker beside its own file, where the built app has
		// none: without both of these the map fails on every load of the page.
		const worker = filesOf('assets').find((file) => /^maplibre-gl-worker.*\.mjs$/.test(file));
		expect(worker, 'the worker script among the assets').toBeTypeOf('string');

		const mapCode = filesOf('nodes')
			.map((file) => readFileSync(resolve(immutable, 'nodes', file), 'utf8'))
			.find((code) => code.includes('https://tiles.openfreemap.org/styles/liberty'));
		expect(mapCode, 'the code of the line page, with the map').toBeTypeOf('string');
		expect(mapCode).toContain(worker);
	});
});
