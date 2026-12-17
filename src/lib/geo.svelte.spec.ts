import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale } from '#lib/paraglide/runtime.js';
import { POSITION_TIMEOUT_MS, formatDistance, requestPosition, type PositionResult } from './geo';

/** The two callbacks of one call of `getCurrentPosition`: what answers it. */
type Ask = [found: PositionCallback, failed: PositionErrorCallback];

/** The callbacks of the browser's last ask, to answer from. */
let asked: Ask;

/** Stands in for the browser's geolocation: it records each ask and answers only when told to. */
const geolocation = {
	getCurrentPosition: vi.fn<(found: PositionCallback, failed: PositionErrorCallback) => void>()
};

beforeEach(() => {
	geolocation.getCurrentPosition.mockReset().mockImplementation((found, failed) => {
		asked = [found, failed];
	});
	vi.spyOn(navigator, 'geolocation', 'get').mockReturnValue(geolocation as unknown as Geolocation);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** What a browser that knows the position answers: 100 m north and 100 m east of Szczecin's. */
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

/** The request's result once it has one, or undefined while the browser has not answered. */
async function resultOf(pending: Promise<PositionResult>) {
	let result: PositionResult | undefined;
	void pending.then((outcome) => (result = outcome));
	await vi.advanceTimersByTimeAsync(0);
	return result;
}

describe('requestPosition', () => {
	beforeEach(() => {
		// The clock is the test's: a timeout must not make the test wait for real.
		vi.useFakeTimers();
	});

	it('resolves the latitude and longitude the browser gives', async () => {
		const pending = requestPosition();

		// Asked the browser, and not settled before it answers.
		expect(geolocation.getCurrentPosition).toHaveBeenCalledOnce();
		expect(await resultOf(pending)).toBeUndefined();

		answerPosition();

		await expect(pending).resolves.toEqual({
			status: 'granted',
			position: { latitude: 53.43, longitude: 14.56 }
		});
	});

	it('resolves denied, as a result and not an error, when the user refuses', async () => {
		const pending = requestPosition();
		answerError(1); // GeolocationPositionError.PERMISSION_DENIED

		await expect(pending).resolves.toEqual({ status: 'denied' });
	});

	it('resolves unavailable when the browser knows no position', async () => {
		const pending = requestPosition();
		answerError(2); // GeolocationPositionError.POSITION_UNAVAILABLE

		await expect(pending).resolves.toEqual({ status: 'unavailable' });
	});

	it('resolves unavailable without asking when the browser has no geolocation', async () => {
		vi.spyOn(navigator, 'geolocation', 'get').mockReturnValue(undefined as unknown as Geolocation);

		await expect(requestPosition()).resolves.toEqual({ status: 'unavailable' });
		expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
	});

	it('resolves timeout when the browser does not answer in time', async () => {
		const pending = requestPosition();
		let result: PositionResult | undefined;
		void pending.then((outcome) => (result = outcome));

		await vi.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS - 1);
		expect(result).toBeUndefined();

		await vi.advanceTimersByTimeAsync(1);
		expect(result).toEqual({ status: 'timeout' });
	});

	it('takes the timeout it is given', async () => {
		const pending = requestPosition(undefined, 500);
		let result: PositionResult | undefined;
		void pending.then((outcome) => (result = outcome));

		await vi.advanceTimersByTimeAsync(499);
		expect(result).toBeUndefined();

		await vi.advanceTimersByTimeAsync(1);
		expect(result).toEqual({ status: 'timeout' });
	});

	it('resolves timeout when the browser itself gives up', async () => {
		const pending = requestPosition();
		answerError(3); // GeolocationPositionError.TIMEOUT

		await expect(pending).resolves.toEqual({ status: 'timeout' });
	});

	it('keeps the timeout when the browser answers after it', async () => {
		const pending = requestPosition();
		await vi.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS);

		answerPosition();

		await expect(pending).resolves.toEqual({ status: 'timeout' });
	});

	it('ends its wait once the browser answered, so nothing is left to fire', async () => {
		const pending = requestPosition();
		answerPosition();
		await pending;

		expect(vi.getTimerCount()).toBe(0);
	});

	it('asks the browser again for a second request', async () => {
		const first = requestPosition();
		answerPosition();
		await first;

		const second = requestPosition();
		asked[0]({
			coords: { latitude: 53.44, longitude: 14.57 }
		} as GeolocationPosition);

		// The second answer, not the first.
		await expect(second).resolves.toEqual({
			status: 'granted',
			position: { latitude: 53.44, longitude: 14.57 }
		});
		expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
	});
});

describe('formatDistance', () => {
	it('formats for the page language when none is given', () => {
		expect(formatDistance(1234)).toBe(formatDistance(1234, getLocale()));
	});
});
