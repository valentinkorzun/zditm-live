import { page } from 'vitest/browser';
import { createRawSnippet } from 'svelte';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Layout from './+layout.svelte';

const pageContent = createRawSnippet(() => ({ render: () => '<p>page content</p>' }));
// The root layout has no load function and no route params.
const props = { children: pageContent, params: {}, data: {} };

describe('root layout', () => {
	it('credits ZDiTM Szczecin as the data source with a link to its developer page', async () => {
		await render(Layout, props);

		const footer = page.getByRole('contentinfo');
		const link = footer.getByRole('link', { name: 'ZDiTM Szczecin' });

		await expect
			.element(link)
			.toHaveAttribute('href', 'https://www.zditm.szczecin.pl/en/zditm/for-developers');
	});

	it('renders the page content', async () => {
		await render(Layout, props);

		await expect.element(page.getByText('page content')).toBeInTheDocument();
	});
});
