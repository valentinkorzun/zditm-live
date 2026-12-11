/**
 * Vite plugin that replaces `paraglideVitePlugin` (i18n-no-cdn, design 3). Paraglide's plugin
 * loads the inlang project without `providePlugins`, so it can only fetch the plugins from a URL.
 * This one compiles with `syncTranslations` (pinned npm plugins, no network) into plain files under
 * `src/lib/paraglide/`, which dev, build and Vitest import like any other module.
 */
import path from 'node:path';
import type { Plugin } from 'vite';
import { OUTDIR, PROJECT_PATH, syncTranslations } from './compile.ts';

/** True for a file whose change must recompile: a `messages/*.json` file or the inlang settings. */
export function isTranslationSource(file: string, root: string): boolean {
	const relative = path.relative(root, file).split(path.sep).join('/');
	if (relative === 'project.inlang/settings.json') return true;
	return /^messages\/[^/]+\.json$/.test(relative);
}

// One compile at a time: Vitest runs several projects with this plugin in one process.
let queue: Promise<void> = Promise.resolve();
function compile(): Promise<void> {
	queue = queue
		.catch(() => {})
		.then(() => syncTranslations({ project: PROJECT_PATH, outdir: OUTDIR }));
	return queue;
}

export function translations(): Plugin {
	const root = path.dirname(PROJECT_PATH);
	return {
		name: 'zditm-live:translations',
		async buildStart() {
			await compile();
		},
		configureServer(server) {
			server.watcher.add([path.join(root, 'messages'), PROJECT_PATH]);
			server.watcher.on('all', (_event, file) => {
				if (!isTranslationSource(file, root)) return;
				compile().catch((error: unknown) => {
					server.config.logger.error(`[translations] ${String(error)}`);
				});
			});
		}
	};
}
