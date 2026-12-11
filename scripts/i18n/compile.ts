/**
 * Compiles the translations into `src/lib/paraglide/` with no network (i18n-no-cdn, design 2).
 *
 * The inlang SDK fetches every plugin URL listed in `settings.modules`; Paraglide's own CLI and
 * Vite plugin offer no way around that. Here the two plugins come from `node_modules` (exact pins,
 * checked by the lockfile hash) and are passed in with `providePlugins`, and the settings list no
 * modules. The output is the same as `paraglide-js compile` with the options below (design 3).
 *
 * Run: `node scripts/i18n/compile.ts` (`npm run i18n:compile`). The Vite plugin in
 * `scripts/i18n/vite.ts` calls `syncTranslations` on start and when a message changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InlangPlugin } from '@inlang/sdk';
import { createCatalogLoader } from '@inlang/sdk/catalog';
import { compileCatalog, type CompilerOptions } from '@inlang/paraglide-js';
import messageFormat from '@inlang/plugin-message-format';
import mFunctionMatcher from '@inlang/plugin-m-function-matcher';

/** Absolute, as the Paraglide CLI resolves it: the generated README names this path. */
export const PROJECT_PATH = fileURLToPath(new URL('../../project.inlang', import.meta.url));
export const OUTDIR = fileURLToPath(new URL('../../src/lib/paraglide', import.meta.url));

/** The options `npm run i18n:compile` used with the Paraglide CLI before this change. */
const COMPILER_OPTIONS: Omit<CompilerOptions, 'fs' | 'project' | 'outdir'> = {
	// No locale in the URL: one static index.html serves every language.
	strategy: ['localStorage', 'preferredLanguage', 'baseLocale'],
	outputStructure: 'message-modules',
	emitTsDeclarations: true
};

// Each plugin is typed `InlangPlugin<its own settings>`, which TypeScript will not assign to the
// SDK's `InlangPlugin` (settings: unknown). The SDK passes the whole project settings, which hold
// `plugin.inlang.messageFormat`, so widening here is safe.
const PLUGINS = [messageFormat as InlangPlugin, mFunctionMatcher as InlangPlugin];

/**
 * Compiles the project into file contents keyed by path, without writing them. The SDK's
 * read-only catalog loader (the one Paraglide's own compile uses) writes nothing into
 * `project.inlang`; `loadProjectFromDirectory` would add metadata files and resave the settings.
 */
export async function compileTranslations(args: {
	project: string;
}): Promise<Record<string, string>> {
	const loaded = await createCatalogLoader({
		path: args.project,
		fs,
		providePlugins: PLUGINS
	}).load();
	if (loaded.type !== 'reset') throw new Error('a new catalog loader must start with a reset');
	if (loaded.diagnostics.length > 0) {
		throw new Error(`inlang project has errors:\n${loaded.diagnostics.map(String).join('\n')}`);
	}
	return await compileCatalog({
		catalog: { settings: loaded.settings, bundles: [...loaded.bundles] },
		projectPath: args.project,
		compilerOptions: COMPILER_OPTIONS
	});
}

/**
 * Compiles the project and makes `outdir` hold exactly that output. Unlike Paraglide's
 * `writeOutput` with `cleanDirectory`, an unchanged file is not rewritten, so a Vite start or a
 * message edit does not touch every generated file that dev servers and test runners watch.
 */
export async function syncTranslations(args: { project: string; outdir: string }): Promise<void> {
	const output = await compileTranslations({ project: args.project });
	for (const [file, content] of Object.entries(output)) {
		const target = path.join(args.outdir, file);
		if (readOrNull(target) === content) continue;
		await fs.promises.mkdir(path.dirname(target), { recursive: true });
		await fs.promises.writeFile(target, content);
	}
	for (const file of listFiles(args.outdir)) {
		if (!(file in output)) await fs.promises.rm(path.join(args.outdir, file));
	}
}

function readOrNull(file: string): string | null {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

/** Files under `dir`, as `/`-separated paths relative to it (the keys Paraglide uses). */
function listFiles(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) =>
			path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')
		);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await syncTranslations({ project: PROJECT_PATH, outdir: OUTDIR });
}
