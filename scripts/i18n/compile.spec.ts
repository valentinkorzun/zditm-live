import {
	cpSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compileTranslations, PROJECT_PATH, syncTranslations } from './compile.ts';

const LOCALES = ['en', 'pl', 'uk'] as const;

function messages(locale: string): Record<string, string> {
	const text = readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), 'utf8');
	const parsed = JSON.parse(text) as Record<string, string>;
	delete parsed.$schema;
	return parsed;
}

describe('compileTranslations (i18n spec: translations build from pinned local code only)', () => {
	it('compiles every message key of en, pl and uk from the real project', async () => {
		const output = await compileTranslations({ project: PROJECT_PATH });

		const keys = Object.keys(messages('en'));
		expect(keys.length).toBeGreaterThan(0);
		for (const key of keys) {
			const file = output[`messages/${key}.js`];
			expect(file, `messages/${key}.js`).toBeTypeOf('string');
			for (const locale of LOCALES) {
				// Paraglide writes each translation as a JSON string literal.
				expect(file, `${key} in ${locale}`).toContain(JSON.stringify(messages(locale)[key]));
			}
		}
		expect(output['runtime.js']).toContain('["en","pl","uk"]');
	});

	it('writes nothing into project.inlang, so agent-edited settings stay byte for byte', async () => {
		// A copy: the Vite plugin in this very test run compiles the real project at start.
		const root = mkdtempSync(join(tmpdir(), 'inlang-'));
		try {
			// Only the tracked file, as in a fresh checkout (the rest of project.inlang is gitignored).
			cpSync(join(PROJECT_PATH, 'settings.json'), join(root, 'project.inlang/settings.json'));
			cpSync(join(PROJECT_PATH, '../messages'), join(root, 'messages'), { recursive: true });
			const project = join(root, 'project.inlang');
			const snapshot = () =>
				readdirSync(project, { recursive: true, withFileTypes: true })
					.filter((entry) => entry.isFile())
					.map((entry) => {
						const file = join(entry.parentPath, entry.name);
						return `${file} ${statSync(file).mtimeMs}`;
					})
					.sort();
			const before = snapshot();
			await new Promise((r) => setTimeout(r, 20));

			const output = await compileTranslations({ project });

			expect(Object.keys(output)).toContain('runtime.js');
			expect(snapshot()).toEqual(before);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it('makes no network request', async () => {
		const fetch = vi.fn((input: unknown) =>
			Promise.reject(new Error(`network is off in this test: ${String(input)}`))
		);
		vi.stubGlobal('fetch', fetch);
		try {
			const output = await compileTranslations({ project: PROJECT_PATH });
			expect(Object.keys(output).length).toBeGreaterThan(0);
		} finally {
			vi.unstubAllGlobals();
		}
		expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([]);
	});
});

describe('syncTranslations: the Vite path rewrites only what changed', () => {
	it('keeps an up-to-date file, rewrites a stale one, removes a file no longer compiled', async () => {
		const outdir = mkdtempSync(join(tmpdir(), 'paraglide-'));
		try {
			await syncTranslations({ project: PROJECT_PATH, outdir });
			const kept = join(outdir, 'runtime.js');
			const stale = join(outdir, 'messages/app_tagline.js');
			const removed = join(outdir, 'messages/no_longer_a_message.js');
			const keptBefore = statSync(kept).mtimeMs;
			const staleContent = readFileSync(stale, 'utf8');
			writeFileSync(stale, '// stale');
			writeFileSync(removed, '// removed');
			await new Promise((r) => setTimeout(r, 20));

			await syncTranslations({ project: PROJECT_PATH, outdir });

			expect(statSync(kept).mtimeMs).toBe(keptBefore);
			expect(readFileSync(stale, 'utf8')).toBe(staleContent);
			expect(existsSync(removed)).toBe(false);
		} finally {
			rmSync(outdir, { recursive: true, force: true });
		}
	});
});
