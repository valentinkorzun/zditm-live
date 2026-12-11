import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { withPwa } from '@vite-pwa/sveltekit';

export default defineConfig({
	plugins: [
		// withPwa runs the sveltekit() plugin itself and adds the PWA plugins around it.
		...withPwa(
			{
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},
				adapter: adapter()
			},
			{
				strategies: 'generateSW',
				registerType: 'autoUpdate',
				// Icons are generated into static/ by `npm run generate-pwa-assets`;
				// everything in static/ is precached already.
				manifest: {
					name: 'zditm-live',
					short_name: 'zditm-live',
					description: 'Live departures and vehicles for Szczecin buses and trams',
					start_url: '/',
					scope: '/',
					display: 'standalone',
					theme_color: '#0b5fa5',
					background_color: '#ffffff',
					icons: [
						{ src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
						{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
						{ src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
						{
							src: 'maskable-icon-512x512.png',
							sizes: '512x512',
							type: 'image/png',
							purpose: 'maskable'
						}
					]
				}
			}
		),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitTsDeclarations: true,
			// No locale in the URL: one static index.html serves every language.
			strategy: ['localStorage', 'preferredLanguage', 'baseLocale']
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: [
						'src/**/*.{test,spec}.{js,ts}',
						'scripts/**/*.{test,spec}.ts',
						'tests/config/**/*.spec.ts'
					],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			},

			{
				// Asserts facts about the production output in build/; run via `npm run test:build`.
				test: {
					name: 'build',
					environment: 'node',
					include: ['tests/build/**/*.spec.ts']
				}
			}
		]
	}
});
