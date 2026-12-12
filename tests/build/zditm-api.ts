import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrowserContext } from 'playwright';

const API = 'https://www.zditm.szczecin.pl/api/v2';

/** The recorded answers of the API that a test can give, by endpoint: `tests/fixtures/zditm/`. */
const FIXTURES = ['/stops'];

/**
 * Stands in for the ZDiTM API for every page of `context`. The built app asks the API from the
 * browser, so without this a test that opens the home page would reach the live API. A request
 * for an endpoint a fixture covers gets the recorded answer, as the API lets any origin read
 * it; any other request to the API fails, so no test reaches the network.
 */
export async function answerZditmApiFromFixtures(context: BrowserContext): Promise<void> {
	await context.route(`${API}/**`, async (route) => {
		// The path after `/api/v2`, such as `/stops`.
		const endpoint = new URL(route.request().url()).pathname.slice('/api/v2'.length);
		if (!FIXTURES.includes(endpoint)) return route.abort('failed');

		const body = readFileSync(
			resolve(import.meta.dirname, `../fixtures/zditm${endpoint}.json`),
			'utf8'
		);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*' },
			body
		});
	});
}
