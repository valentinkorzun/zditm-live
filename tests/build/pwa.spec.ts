import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const buildDir = resolve(import.meta.dirname, '../../build');
const readBuildFile = (path: string) => readFileSync(join(buildDir, path), 'utf8');

type ManifestIcon = { src: string; sizes: string; purpose?: string };
type Manifest = Record<string, unknown> & { icons: ManifestIcon[] };

const readLinkedManifest = () => JSON.parse(readBuildFile(linkedManifestPath())) as Manifest;

function linkedManifestPath(): string {
	const linkTag = readBuildFile('index.html').match(/<link\b[^>]*\brel="manifest"[^>]*>/)?.[0];
	expect(linkTag, 'index.html should link a web app manifest').toBeDefined();

	const href = linkTag!.match(/\bhref="([^"]+)"/)?.[1];
	expect(href, 'manifest link should have an href').toBeDefined();
	return href!.replace(/^\//, '');
}

/** Reads the `{ url, revision }` entries Workbox precaches, whatever quotes the bundler used. */
function precacheEntries(serviceWorker: string): Map<string, string | null> {
	const entry = /url:\s*(["'`])(.*?)\1\s*,\s*revision:\s*(?:(["'`])(.*?)\3|null)/g;
	return new Map([...serviceWorker.matchAll(entry)].map((match) => [match[2], match[4] ?? null]));
}

function filesUnder(dir: string): string[] {
	return readdirSync(join(buildDir, dir), { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => relative(buildDir, join(entry.parentPath, entry.name)));
}

describe('web app manifest', () => {
	it('is linked from index.html and describes an installable app', () => {
		const manifest = readLinkedManifest();

		expect(manifest.name).toBeTypeOf('string');
		expect(manifest.short_name).toBeTypeOf('string');
		expect(manifest).toMatchObject({ start_url: '/', display: 'standalone' });
		expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
	});

	it('lists 192px and 512px icons, one of them maskable, and ships the files', () => {
		const { icons } = readLinkedManifest();
		const sizes = icons.map((icon) => icon.sizes);

		expect(sizes).toContain('192x192');
		expect(sizes).toContain('512x512');
		expect(icons.some((icon) => icon.purpose?.split(' ').includes('maskable'))).toBe(true);
		for (const icon of icons) {
			expect(existsSync(join(buildDir, icon.src)), `${icon.src} should exist`).toBe(true);
		}
	});
});

describe('service worker', () => {
	it('precaches the current index.html and every JS and CSS asset of the app', () => {
		expect(existsSync(join(buildDir, 'sw.js')), 'build/sw.js should exist').toBe(true);
		const precached = precacheEntries(readBuildFile('sw.js'));

		// Workbox may list the home page as `index.html` or as its clean URL `./`;
		// its revision is the MD5 of the file, so this proves it is today's index.html.
		const indexMd5 = createHash('md5').update(readBuildFile('index.html')).digest('hex');
		const homeRevision = precached.get('index.html') ?? precached.get('./');
		expect(homeRevision, 'home page should be precached with its current revision').toBe(indexMd5);

		const assets = filesUnder('_app/immutable').filter((file) => /\.(js|css)$/.test(file));
		expect(assets.some((file) => file.endsWith('.js'))).toBe(true);
		for (const asset of assets) {
			expect(precached.has(asset), `${asset} should be precached`).toBe(true);
		}
	});
});
