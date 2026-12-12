const API = 'https://www.zditm.szczecin.pl/api/v2';

/** The `data` of an answer. A trajectory has none: it is its own answer. */
function dataOf<T>(body: unknown): T {
	return (typeof body === 'object' && body !== null && 'data' in body ? body.data : body) as T;
}

/**
 * GETs a path of the ZDiTM API v2, such as `/departure-boards/10812`, and resolves the parsed
 * `data` of the answer; a trajectory is GeoJSON without a `data` and is resolved whole. `T` is
 * the type of what is resolved, one of those in `./types`.
 *
 * The request carries no header of its own, so it stays a simple request that the browser sends
 * without a preflight. A header such as `If-None-Match` would put one before every GET, because
 * the API lets a browser reuse none (`access-control-max-age: 0`): each GET would count twice
 * against the limit of 100 requests a minute. The browser's HTTP cache sends the conditional
 * requests itself and honours `Cache-Control` and `ETag`. An answer that is not 2xx rejects with
 * an error that names the path and the status.
 */
export async function get<T>(path: string): Promise<T> {
	const response = await fetch(API + path);
	if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
	const body: unknown = await response.json();
	return dataOf<T>(body);
}
