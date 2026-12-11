import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

type Route = { pattern: string; custom_domain?: boolean; previews_enabled?: boolean };
type WranglerConfig = { previews?: unknown; preview_urls?: boolean; routes?: Route[] };

// wrangler.jsonc has comments; TypeScript's tsconfig reader parses JSONC and is already a dependency.
function readWranglerConfig(): WranglerConfig {
	const text = readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
	const parsed: { config?: unknown; error?: ts.Diagnostic } = ts.parseConfigFileTextToJson(
		'wrangler.jsonc',
		text
	);
	if (parsed.error)
		throw new Error(ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n'));
	return parsed.config as WranglerConfig;
}

describe('wrangler.jsonc (deployment spec)', () => {
	const config = readWranglerConfig();

	it('has a previews block, so Workers Builds can deploy each pull request branch as a Preview', () => {
		expect(config.previews).toBeTypeOf('object');
		expect(config.previews).not.toBeNull();
	});

	it('turns on workers.dev Preview URLs, so a pull request links its Preview', () => {
		expect(config.preview_urls).toBe(true);
	});

	it('keeps every route production-only: no route serves Previews', () => {
		const previewRoutes = (config.routes ?? []).filter(
			(route) => route.previews_enabled !== undefined
		);
		expect(previewRoutes).toEqual([]);
	});
});
