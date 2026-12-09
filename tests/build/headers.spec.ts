import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const headersPath = resolve(import.meta.dirname, '../../build/_headers');

/** Parses the Cloudflare Pages `_headers` format into `path → { header → value }`. */
function parseHeaders(text: string): Map<string, Record<string, string>> {
	const rules = new Map<string, Record<string, string>>();
	let current: Record<string, string> | undefined;

	for (const line of text.split('\n')) {
		if (!line.trim() || line.trimStart().startsWith('#')) continue;
		if (!/^\s/.test(line)) {
			current = {};
			rules.set(line.trim(), current);
			continue;
		}
		const [name, ...value] = line.trim().split(':');
		if (current) current[name.trim().toLowerCase()] = value.join(':').trim();
	}
	return rules;
}

describe('Cloudflare Pages headers', () => {
	const rules = () => {
		expect(existsSync(headersPath), 'build/_headers should exist').toBe(true);
		return parseHeaders(readFileSync(headersPath, 'utf8'));
	};

	it.each(['/sw.js', '/manifest.webmanifest'])('never lets browsers serve %s stale', (path) => {
		expect(rules().get(path)?.['cache-control']).toBe('no-cache');
	});

	it('caches hashed app assets for good', () => {
		expect(rules().get('/_app/immutable/*')?.['cache-control']).toContain('immutable');
	});
});
