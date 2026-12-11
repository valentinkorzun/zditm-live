/**
 * Compiles the translations into `src/lib/paraglide/` with no network (i18n-no-cdn, design 2).
 *
 * The inlang SDK fetches every plugin URL listed in `settings.modules`; Paraglide's own CLI and
 * Vite plugin offer no way around that. Here the two plugins come from `node_modules` (exact pins,
 * checked by the lockfile hash) and are passed in with `providePlugins`, and the settings list no
 * modules. The output is the same as `paraglide-js compile` with the options below (design 3).
 *
 * Run: `node scripts/i18n/compile.ts` (`npm run i18n:compile`). The Vite plugin in
 * `scripts/i18n/vite.ts` calls `writeTranslations` on start and when a message changes.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadProjectFromDirectory } from '@inlang/sdk';
import { compileProject, writeOutput } from '@inlang/paraglide-js';
import messageFormat from '@inlang/plugin-message-format';
import mFunctionMatcher from '@inlang/plugin-m-function-matcher';

/** Absolute, as the Paraglide CLI resolves it: the generated README names this path. */
export const PROJECT_PATH = fileURLToPath(new URL('../../project.inlang', import.meta.url));
export const OUTDIR = fileURLToPath(new URL('../../src/lib/paraglide', import.meta.url));

/** The options `npm run i18n:compile` used with the Paraglide CLI before this change. */
const COMPILER_OPTIONS = {
	// No locale in the URL: one static index.html serves every language.
	strategy: ['localStorage', 'preferredLanguage', 'baseLocale'],
	outputStructure: 'message-modules',
	emitTsDeclarations: true
} as const;

/** Compiles the project into file contents keyed by path, without writing them. */
export async function compileTranslations(args: { project: string }): Promise<Record<string, string>> {
	const project = await loadProjectFromDirectory({
		path: args.project,
		fs,
		providePlugins: [messageFormat, mFunctionMatcher]
	});
	try {
		const errors = await project.errors.get();
		if (errors.length > 0) {
			throw new Error(`inlang project has errors:\n${errors.map(String).join('\n')}`);
		}
		return await compileProject({
			project,
			projectPath: args.project,
			compilerOptions: COMPILER_OPTIONS
		});
	} finally {
		await project.close();
	}
}

/** Compiles the project and replaces `outdir` with the result. */
export async function writeTranslations(args: { project: string; outdir: string }): Promise<void> {
	const output = await compileTranslations({ project: args.project });
	await writeOutput({ directory: args.outdir, output, cleanDirectory: true, fs: fs.promises });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await writeTranslations({ project: PROJECT_PATH, outdir: OUTDIR });
}
