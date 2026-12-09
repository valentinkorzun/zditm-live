import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

export default defineConfig({
	preset: {
		...minimal2023Preset,
		// static/icon.svg already fills the canvas and keeps its content inside the safe zone,
		// so maskable and Apple icons need no extra (white) padding.
		maskable: { ...minimal2023Preset.maskable, padding: 0 },
		apple: { ...minimal2023Preset.apple, padding: 0 }
	},
	images: ['static/icon.svg']
});
