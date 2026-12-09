import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const wranglerPath = join(root, 'wrangler.jsonc');

type WranglerConfig = {
	name?: string;
	main?: string;
	assets?: { directory?: string };
	routes?: { pattern: string; custom_domain?: boolean }[];
};

/** wrangler.jsonc allows comments; strip whole-line `//` comments before parsing. */
function readWranglerConfig(): WranglerConfig {
	expect(existsSync(wranglerPath), 'wrangler.jsonc should exist').toBe(true);
	const json = readFileSync(wranglerPath, 'utf8').replace(/^\s*\/\/.*$/gm, '');
	return JSON.parse(json) as WranglerConfig;
}

describe('Cloudflare deploy config', () => {
	it('deploys the build output as static assets of the zditm-live Worker, with no Worker code', () => {
		const config = readWranglerConfig();

		expect(config.name).toBe('zditm-live');
		expect(config.main, 'no Worker script: static files only').toBeUndefined();
		expect(config.assets?.directory).toBeDefined();
		expect(
			existsSync(join(root, config.assets!.directory!, 'index.html')),
			'assets.directory should hold the built index.html'
		).toBe(true);
	});

	it('serves the app on its own subdomain', () => {
		const routes = readWranglerConfig().routes ?? [];

		expect(routes).toContainEqual({
			pattern: 'zditm-live.valentynkorzun.dev',
			custom_domain: true
		});
	});
});
