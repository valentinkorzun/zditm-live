import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import HomePage from './+page.svelte';

describe('home page', () => {
	it('shows the app name as the main heading', async () => {
		await render(HomePage);

		await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('broken-on-purpose');
	});

	it('shows the tagline from the locale messages', async () => {
		await render(HomePage);

		await expect.element(page.getByText(m.app_tagline())).toBeInTheDocument();
	});
});
