import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { m } from '#lib/paraglide/messages.js';
import { POSITION_TIMEOUT_MS, type PositionResult } from './geo';
import LocateButton from './LocateButton.svelte';

/** The two callbacks of one call of `getCurrentPosition`: what answers it. */
type Ask = [found: PositionCallback, failed: PositionErrorCallback];

const fetchMock = vi.fn<typeof fetch>();

/** The callbacks of the browser's last ask, to answer from. */
let asked: Ask;

/** Stands in for the browser's geolocation: it records each ask and answers only when told to. */
const geolocation = {
	getCurrentPosition: vi.fn<(found: PositionCallback, failed: PositionErrorCallback) => void>()
};

/** Opens the button with `onresult` recording how each ask ended. */
const onresult = vi.fn<(result: PositionResult) => void>();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	geolocation.getCurrentPosition.mockReset().mockImplementation((found, failed) => {
		asked = [found, failed];
	});
	onresult.mockClear();
	vi.spyOn(navigator, 'geolocation', 'get').mockReturnValue(geolocation as unknown as Geolocation);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** The button, found by the name a screen reader gives it. */
const button = () => page.getByRole('button', { name: m.locate_label() });

/** What the button says about the position: the only message of its kind on the page. */
const notice = () => page.getByRole('status');

/** Renders the button and waits until it can be tapped. */
async function openButton() {
	await render(LocateButton, { onresult });
	await expect.element(button()).toBeEnabled();
}

/** What a browser that knows the position answers. */
function answerPosition() {
	asked[0]({
		coords: {
			latitude: 53.43,
			longitude: 14.56,
			accuracy: 10,
			altitude: null,
			altitudeAccuracy: null,
			heading: null,
			speed: null
		},
		timestamp: 0
	} as GeolocationPosition);
}

/** What a browser that cannot give the position answers, with the error's own number. */
function answerError(code: number) {
	asked[1]({ code, message: 'no position' } as GeolocationPositionError);
}

describe('locate button', () => {
	it('asks for the position only once it is tapped', async () => {
		await openButton();

		// The button is up and can be tapped, and the browser was not asked.
		expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
		await expect.element(notice()).not.toBeInTheDocument();

		await button().click();

		expect(geolocation.getCurrentPosition).toHaveBeenCalledOnce();
		await expect.element(notice()).toHaveTextContent(m.locate_asking());
		// Not asked twice while the first ask waits.
		await expect.element(button()).toBeDisabled();
	});

	it('gives the position away, and says it was found, when the browser answers', async () => {
		await openButton();
		await button().click();
		answerPosition();

		await expect.element(notice()).toHaveTextContent(m.locate_found());
		await expect.element(button()).toBeEnabled();
		expect(onresult).toHaveBeenCalledExactlyOnceWith({
			status: 'granted',
			position: { latitude: 53.43, longitude: 14.56 }
		});
		// Found is no error.
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
	});

	it('says the location was denied, as a notice and not an error, when the user refuses', async () => {
		await openButton();
		await button().click();
		answerError(1); // GeolocationPositionError.PERMISSION_DENIED

		await expect.element(notice()).toHaveTextContent(m.locate_denied());
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
		expect(onresult).toHaveBeenCalledExactlyOnceWith({ status: 'denied' });
		// The question is over: the button can be tapped again.
		await expect.element(button()).toBeEnabled();
	});

	it('says the location could not be found when the browser knows none', async () => {
		await openButton();
		await button().click();
		answerError(2); // GeolocationPositionError.POSITION_UNAVAILABLE

		await expect.element(notice()).toHaveTextContent(m.locate_unavailable());
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
		expect(onresult).toHaveBeenCalledExactlyOnceWith({ status: 'unavailable' });
	});

	it('says the location took too long, once the browser has not answered in time', async () => {
		vi.useFakeTimers();
		await openButton();
		await button().click();
		await expect.element(notice()).toHaveTextContent(m.locate_asking());

		// A second short of the timeout the browser is still asked. The page is read as it stands
		// and not waited for: waiting for an element moves a clock the test holds, and when the
		// test runs beside others it moves it by more.
		await vi.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS - 1_000);
		expect(notice().element().textContent).toBe(m.locate_asking());
		expect(button().element().matches(':disabled')).toBe(true);
		expect(onresult).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1_000);

		await expect.element(notice()).toHaveTextContent(m.locate_timeout());
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
		expect(onresult).toHaveBeenCalledExactlyOnceWith({ status: 'timeout' });
		await expect.element(button()).toBeEnabled();

		// The answer comes after all: too late, it changes nothing.
		answerPosition();

		await expect.element(notice()).toHaveTextContent(m.locate_timeout());
		expect(onresult).toHaveBeenCalledOnce();
	});

	it('asks again when tapped again after a refusal', async () => {
		await openButton();
		await button().click();
		answerError(1);
		await expect.element(notice()).toHaveTextContent(m.locate_denied());

		await button().click();

		expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
		// The refusal of the last ask is gone while this one waits.
		await expect.element(notice()).toHaveTextContent(m.locate_asking());
	});

	it('stores nothing and sends nothing: the position stays in the page', async () => {
		await openButton();
		const stored = Object.keys(localStorage);

		await button().click();
		answerPosition();
		await expect.element(notice()).toHaveTextContent(m.locate_found());

		expect(fetchMock).not.toHaveBeenCalled();
		expect(Object.keys(localStorage)).toEqual(stored);
	});

	it('drops an answer that comes after the button is gone', async () => {
		const screen = await render(LocateButton, { onresult });
		await expect.element(button()).toBeEnabled();
		await button().click();

		await screen.unmount();
		answerPosition();
		// Give the answer's promise all the time it needs to reach the button.
		await new Promise((done) => setTimeout(done, 0));
		expect(onresult).not.toHaveBeenCalled();

		await expect.element(page.getByRole('button')).not.toBeInTheDocument();
	});

	it('says what the page asks it to', async () => {
		await render(LocateButton, { label: 'Near me' });

		await expect.element(page.getByRole('button', { name: 'Near me' })).toBeEnabled();
	});
});
