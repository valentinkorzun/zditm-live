import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const buildDir = resolve(import.meta.dirname, '../../build');

describe('static build', () => {
	it('prerenders index.html for /', () => {
		const indexPath = resolve(buildDir, 'index.html');

		expect(existsSync(indexPath), `${indexPath} should exist`).toBe(true);
		expect(readFileSync(indexPath, 'utf8')).toMatch(/<html\b[^>]*\blang="en"/);
	});

	it('prerenders the home page content, not an empty shell', () => {
		const html = readFileSync(resolve(buildDir, 'index.html'), 'utf8');

		expect(html).toMatch(/<h1\b[^>]*>zditm-live<\/h1>/);
	});
});
