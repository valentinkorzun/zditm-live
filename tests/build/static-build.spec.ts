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

describe('base styles in the built app', () => {
	const indexHtml = () => readFileSync(resolve(buildDir, 'index.html'), 'utf8');

	it('links the stylesheet with the colour tokens from the head of the home page', () => {
		const html = indexHtml();
		const link = html.match(/<link\b[^>]*>/g)?.find((tag) => /\brel="stylesheet"/.test(tag));
		expect(link, 'index.html should link a stylesheet').toBeDefined();
		// In the head: the page is not shown before its styles are there.
		expect(html.indexOf(link!)).toBeLessThan(html.indexOf('</head>'));

		const href = link!.match(/\bhref="([^"]+)"/)?.[1];
		expect(href).toBeDefined();
		const stylesheet = readFileSync(resolve(buildDir, href!.replace(/^\//, '')), 'utf8');
		for (const token of [
			'--color-background',
			'--color-surface',
			'--color-text',
			'--color-muted',
			'--color-accent',
			'--color-realtime',
			'--color-late'
		]) {
			expect(stylesheet, token).toMatch(new RegExp(`${token}:\\s*#`));
		}
	});

	it('declares the dark scheme and the whole screen before the stylesheet has loaded', () => {
		const html = indexHtml();

		expect(html).toMatch(/<meta\b[^>]*\bname="color-scheme"[^>]*\bcontent="dark"/);
		expect(html).toMatch(/<meta\b[^>]*\bname="viewport"[^>]*\bviewport-fit=cover/);
	});
});
